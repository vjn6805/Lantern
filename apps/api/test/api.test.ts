import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  authGet,
  authPatch,
  authPost,
  closeTestContext,
  createTestContext,
  drain,
  login,
  register,
  SAMPLE_SOURCE,
  sampleEssay,
  type Session,
  type TestContext,
} from "./helpers.ts";
import { verifyWebhookSignature } from "../src/services/events.ts";

let ctx: TestContext;
let admin: Session;
let instructor: Session;
let student: Session;
let outsider: Session;
let courseId: string;
let assignmentId: string;
let submissionId: string;
let sourceId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  admin = await register(ctx, { email: "admin@uni.test", displayName: "Ada Admin", institutionName: "Test University" });
  instructor = await register(ctx, { email: "prof@uni.test", displayName: "Prof Grace", institutionSlug: "test-university", joinRole: "instructor" });
  student = await register(ctx, { email: "student@uni.test", displayName: "Sam Student", institutionSlug: "test-university", joinRole: "student" });
  outsider = await register(ctx, { email: "admin@other.test", displayName: "Other Admin", institutionName: "Other College" });
}, 60000);

afterAll(async () => {
  await closeTestContext(ctx);
});

describe("auth and tenancy", () => {
  it("registers and logs in with a session cookie", async () => {
    expect(admin.user.role).toBe("admin");
    expect(instructor.user.role).toBe("instructor");
    expect(student.user.role).toBe("student");
    const me = await authGet(ctx, "/api/v1/auth/me", student);
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe("student@uni.test");
  });

  it("rejects unauthenticated requests", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/v1/courses" });
    expect(res.statusCode).toBe(401);
  });

  it("blocks students from creating courses", async () => {
    const res = await authPost(ctx, "/api/v1/courses", student, { name: "Nope" });
    expect(res.statusCode).toBe(403);
  });

  it("rejects a wrong password", async () => {
    const res = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "admin@uni.test", password: "wrong-password" } });
    expect(res.statusCode).toBe(401);
  });
});

describe("course, corpus and submission workflow", () => {
  it("creates a course, enrolls the student and creates an assignment", async () => {
    const c = await authPost(ctx, "/api/v1/courses", instructor, { name: "Reading and Research", code: "RR101", term: "2026" });
    expect(c.statusCode).toBe(201);
    courseId = c.json().course.id;
    const enr = await authPost(ctx, `/api/v1/courses/${courseId}/enroll`, instructor, { email: "student@uni.test", role: "student" });
    expect(enr.statusCode).toBe(201);
    const a = await authPost(ctx, `/api/v1/courses/${courseId}/assignments`, instructor, { title: "Essay on libraries", instructions: "Write 200 words." });
    expect(a.statusCode).toBe(201);
    assignmentId = a.json().assignment.id;
  });

  it("adds an institutional repository source and indexes it", async () => {
    const res = await authPost(ctx, "/api/v1/corpus/sources", instructor, {
      title: "Open Libraries Handbook",
      authors: "Test Authors",
      license: "CC BY 4.0",
      content: SAMPLE_SOURCE,
    });
    expect(res.statusCode).toBe(201);
    sourceId = res.json().source.id;
    expect(res.json().fingerprints).toBeGreaterThan(5);
    // duplicate is rejected
    const dup = await authPost(ctx, "/api/v1/corpus/sources", instructor, { title: "Copy", content: SAMPLE_SOURCE });
    expect(dup.statusCode).toBe(409);
  });

  it("accepts a text submission and processes it in the worker", async () => {
    const res = await authPost(ctx, `/api/v1/assignments/${assignmentId}/submissions`, student, {
      title: "Library essay",
      text: sampleEssay("This adds a few more original words to reach a reasonable length for matching."),
    });
    expect(res.statusCode).toBe(201);
    submissionId = res.json().id;
    const processed = await drain(ctx);
    expect(processed).toBeGreaterThan(0);
    const status = await authGet(ctx, `/api/v1/submissions/${submissionId}`, student);
    expect(status.statusCode).toBe(200);
    expect(status.json().submission.status).toBe("complete");
    expect(status.json().submission.words_total).toBeGreaterThan(30);
  });

  it("produces a similarity report with matches, groups and score", async () => {
    const res = await authGet(ctx, `/api/v1/submissions/${submissionId}/report`, instructor);
    expect(res.statusCode).toBe(200);
    const { view, text } = res.json();
    expect(view.score.matchedWords).toBeGreaterThanOrEqual(20);
    expect(view.score.pct).toBeGreaterThan(20);
    expect(view.score.pct).toBeLessThanOrEqual(100);
    expect(view.score.pct).toBe(Math.round((view.score.matchedWords / view.score.totalWords) * 100));
    expect(view.matches.length).toBeGreaterThan(0);
    expect(view.sources[0].id).toBe(sourceId);
    expect(view.matches[0].group).toBe("NOT_CITED_OR_QUOTED");
    expect(view.report.engineVersion).toContain("lantern-sim");
    // Offsets point at words of the submission text.
    const m = view.matches[0];
    expect(text.slice(m.start, m.end)).toContain("library");
    // Session-side source content is available for the comparison panel.
    const source = await authGet(ctx, `/api/v1/submissions/${submissionId}/source/${sourceId}`, instructor);
    expect(source.statusCode).toBe(200);
    expect(source.json().source.content).toContain("open stacks");
  });

  it("recomputes the score when exclusions change", async () => {
    const before = (await authGet(ctx, `/api/v1/submissions/${submissionId}/report`, instructor)).json().view;
    const res = await authPatch(ctx, `/api/v1/reports/${before.report.id}/settings`, instructor, { smallMatchWords: 200 });
    expect(res.statusCode).toBe(200);
    expect(res.json().view.score.pct).toBe(0);
    expect(res.json().view.score.includedMatches).toBe(0);
    // restore
    const restored = await authPatch(ctx, `/api/v1/reports/${before.report.id}/settings`, instructor, { smallMatchWords: 8 });
    expect(restored.json().view.score.pct).toBe(before.score.pct);
  });

  it("lets students change nothing but read their own report", async () => {
    const view = (await authGet(ctx, `/api/v1/submissions/${submissionId}/report`, student)).json().view;
    const forbidden = await authPatch(ctx, `/api/v1/reports/${view.report.id}/settings`, student, { excludeQuotes: true });
    expect(forbidden.statusCode).toBe(403);
  });

  it("returns an AI-likeness report or a clear not-eligible reason", async () => {
    const res = await authGet(ctx, `/api/v1/submissions/${submissionId}/ai`, instructor);
    expect(res.statusCode).toBe(200);
    const ai = res.json();
    expect(ai.modelVersion).toContain("lantern-stylometry");
    expect(["not_eligible", "none", "low", "detected"]).toContain(ai.band);
    expect(Array.isArray(ai.limitations)).toBe(true);
    if (ai.band === "not_eligible") expect(ai.eligible).toBe(false);
  });

  it("exports JSON, CSV and PDF", async () => {
    const json = await authGet(ctx, `/api/v1/submissions/${submissionId}/export?format=json`, instructor);
    expect(json.statusCode).toBe(200);
    expect(json.json().schema).toBe("lantern.report.v1");
    expect(json.json().score.matchedWords).toBeGreaterThan(0);
    const csv = await authGet(ctx, `/api/v1/submissions/${submissionId}/export?format=csv`, instructor);
    expect(csv.statusCode).toBe(200);
    expect(csv.body).toContain("similarity_pct");
    expect(csv.body).toContain("Open Libraries Handbook");
    const pdf = await authGet(ctx, `/api/v1/submissions/${submissionId}/export?format=pdf`, instructor);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toContain("application/pdf");
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("isolates tenants: another institution cannot read the submission", async () => {
    const res = await authGet(ctx, `/api/v1/submissions/${submissionId}`, outsider);
    expect(res.statusCode).toBe(404);
    const listing = await authGet(ctx, `/api/v1/corpus/sources`, outsider);
    expect(listing.json().sources.every((s: any) => s.title !== "Open Libraries Handbook")).toBe(true);
  });

  it("hides reports from students when the instructor turns visibility off", async () => {
    await authPatch(ctx, `/api/v1/assignments/${assignmentId}`, instructor, { settings: { studentsSeeReports: false } });
    const res = await authGet(ctx, `/api/v1/submissions/${submissionId}/report`, student);
    expect(res.statusCode).toBe(403);
    await authPatch(ctx, `/api/v1/assignments/${assignmentId}`, instructor, { settings: { studentsSeeReports: true } });
    const back = await authGet(ctx, `/api/v1/submissions/${submissionId}/report`, student);
    expect(back.statusCode).toBe(200);
  });

  it("marks a submission with fewer than 20 words as failed", async () => {
    const res = await authPost(ctx, `/api/v1/assignments/${assignmentId}/submissions`, student, { title: "Too short", text: "Only five words here now." });
    expect(res.statusCode).toBe(201);
    await drain(ctx);
    const st = await authGet(ctx, `/api/v1/submissions/${res.json().id}`, student);
    expect(st.json().submission.status).toBe("failed");
    expect(st.json().submission.failure_reason).toBe("too_few_words");
  });

  it("rejects unsupported file types", async () => {
    const boundary = "----lanternboundary";
    const body =
      `--${boundary}\r\nContent-Disposition: form-data; name="title"\r\n\r\nBad file\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="malware.exe"\r\nContent-Type: application/octet-stream\r\n\r\nMZbinary\r\n--${boundary}--\r\n`;
    const res = await ctx.app.inject({
      method: "POST",
      url: `/api/v1/assignments/${assignmentId}/submissions`,
      headers: { cookie: student.cookie, "content-type": `multipart/form-data; boundary=${boundary}` },
      payload: body,
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe("invalid_submission");
  });

  it("rejects an upload from a user who is not enrolled", async () => {
    const res = await authPost(ctx, `/api/v1/assignments/${assignmentId}/submissions`, outsider, { title: "x", text: sampleEssay() });
    expect(res.statusCode).toBe(404);
  });
});

describe("API keys, webhooks and audit", () => {
  it("creates an API key and lets it submit as the institution", async () => {
    const keyRes = await authPost(ctx, "/api/v1/api-keys", admin, { name: "integration", scopes: ["read", "write"] });
    expect(keyRes.statusCode).toBe(201);
    const key = keyRes.json().key;
    expect(key).toMatch(/^ltn_/);
    const list = await authGet(ctx, "/api/v1/api-keys", admin);
    expect(list.json().apiKeys[0].key_prefix).toBe(key.slice(0, 10));
    expect(JSON.stringify(list.json())).not.toContain(key);
    const features = await ctx.app.inject({ method: "GET", url: "/api/v1/features", headers: { "x-api-key": key } });
    expect(features.statusCode).toBe(200);
    expect(features.json().repositories).toContain("INSTITUTION");
    // API key can create a submission for the student
    const submit = await ctx.app.inject({
      method: "POST",
      url: "/api/v1/submissions",
      headers: { "x-api-key": key },
      payload: { assignmentId, studentId: student.user.id, title: "Via API", text: sampleEssay("api key submission words") },
    });
    expect(submit.statusCode).toBe(201);
    await drain(ctx);
    const sim = await ctx.app.inject({ method: "GET", url: `/api/v1/submissions/${submit.json().id}/similarity`, headers: { "x-api-key": key } });
    expect(sim.statusCode).toBe(200);
    expect(sim.json().score.pct).toBeGreaterThan(0);
  });

  it("delivers signed webhooks and retries failures", async () => {
    const received: Array<{ body: string; signature: string; event: string }> = [];
    let failFirst = true;
    const server = http.createServer((req, res) => {
      let data = "";
      req.on("data", (c) => (data += c));
      req.on("end", () => {
        received.push({ body: data, signature: String(req.headers["x-lantern-signature"] ?? ""), event: String(req.headers["x-lantern-event"] ?? "") });
        if (failFirst) {
          failFirst = false;
          res.statusCode = 500;
        } else {
          res.statusCode = 200;
        }
        res.end("ok");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    try {
      const wh = await authPost(ctx, "/api/v1/webhooks", admin, {
        url: `http://127.0.0.1:${port}/hook`,
        eventTypes: ["submission.complete", "similarity.complete"],
      });
      expect(wh.statusCode).toBe(201);
      const secret = wh.json().secret;
      const sub = await authPost(ctx, `/api/v1/assignments/${assignmentId}/submissions`, student, { title: "Webhook test", text: sampleEssay("webhook words") });
      expect(sub.statusCode).toBe(201);
      await drain(ctx);
      await drain(ctx); // second pass for retried delivery
      expect(received.length).toBeGreaterThanOrEqual(2);
      const ok = received[received.length - 1]!;
      expect(verifyWebhookSignature(secret, ok.signature, ok.body)).toBe(true);
      expect(verifyWebhookSignature("wrong-secret", ok.signature, ok.body)).toBe(false);
      const payload = JSON.parse(ok.body);
      expect(payload.schema_version).toBe("1.0");
      expect(["submission.complete", "similarity.complete"]).toContain(payload.type);
      // delivery state is recorded
      const deliveries = await ctx.db.query<{ status: string }>("select status from webhook_deliveries");
      expect(deliveries.some((d) => d.status === "delivered")).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("records audit entries for key actions", async () => {
    const res = await authGet(ctx, "/api/v1/audit?limit=200", admin);
    expect(res.statusCode).toBe(200);
    const actions = res.json().entries.map((e: any) => e.action);
    expect(actions).toContain("course.created");
    expect(actions).toContain("report.filters_updated");
    expect(actions).toContain("report.viewed");
    expect(actions).toContain("api_key.created");
  });

  it("forbids non-admins from the audit log", async () => {
    const res = await authGet(ctx, "/api/v1/audit", instructor);
    expect(res.statusCode).toBe(403);
  });

  it("returns feature discovery and system status", async () => {
    const status = await authGet(ctx, "/api/v1/system/status", admin);
    expect(status.statusCode).toBe(200);
    expect(status.json().engine.k).toBe(5);
    expect(status.json().corpus.length).toBeGreaterThan(0);
  });
});

describe("quotes, citations and bibliography exclusions", () => {
  let essayId: string;
  const sourceB = `A university that treats feedback as a dialogue helps students understand how knowledge is constructed. When a tutor explains why a paragraph needs a citation, the student is more likely to apply the same rule next time.`;
  beforeAll(async () => {
    await authPost(ctx, "/api/v1/corpus/sources", instructor, { title: "Feedback Dialogue Study", content: sourceB });
    const essay = [
      "Student writing often improves when assessment is framed as a conversation rather than a penalty.",
      `A university that treats feedback as a dialogue helps students understand how knowledge is constructed. When a tutor explains why a paragraph needs a citation, the student is more likely to apply the same rule next time.`,
      `As one study notes, "When a tutor explains why a paragraph needs a citation, the student is more likely to apply the same rule next time" (Smith, 2024).`,
      "Short copied phrase with citation appears here: A university that treats feedback as a dialogue helps students (Smith, 2024).",
      "This closing paragraph is entirely my own reflection on the reading week and the notes I made in the seminar.",
      "References",
      "Smith, J. (2024). Feedback as dialogue. Journal of Teaching, 3(1), 1-9.",
    ].join("\n\n");
    const res = await authPost(ctx, `/api/v1/assignments/${assignmentId}/submissions`, student, { title: "Feedback essay", text: essay });
    essayId = res.json().id;
    await drain(ctx);
  });

  it("classifies match groups by quotation and citation markers", async () => {
    const view = (await authGet(ctx, `/api/v1/submissions/${essayId}/report`, instructor)).json().view;
    const groups = new Set(view.matches.map((m: any) => m.group));
    expect(groups.has("NOT_CITED_OR_QUOTED")).toBe(true);
    expect(groups.has("CITED_AND_QUOTED")).toBe(true);
    expect(groups.has("MISSING_QUOTATIONS")).toBe(true);
    expect(view.report.analysis.bibliography).not.toBeNull();
  });

  it("reduces the score when quotes and bibliography are excluded", async () => {
    const before = (await authGet(ctx, `/api/v1/submissions/${essayId}/report`, instructor)).json().view;
    const after = await authPatch(ctx, `/api/v1/reports/${before.report.id}/settings`, instructor, { excludeQuotes: true, excludeBibliography: true });
    expect(after.statusCode).toBe(200);
    const v = after.json().view;
    expect(v.score.pct).toBeLessThan(before.score.pct);
    expect(v.score.excludedMatches).toBeGreaterThan(0);
    expect(v.matches.every((m: any) => !m.inQuotes)).toBe(true);
    expect(v.sources.some((s: any) => s.title === "Feedback Dialogue Study")).toBe(true);
  });
});
