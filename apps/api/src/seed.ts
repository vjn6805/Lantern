/**
 * Demo seed: one institution, three accounts, a small openly-attributed demo corpus,
 * one course, one assignment and one sample submission. All demo texts are written
 * for this project (CC0) so the repository contains no copied third-party content.
 */
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { getDb, type Db } from "./db.ts";
import { migrate } from "./migrate.ts";
import { hashPassword } from "./services/auth.ts";
import { upsertSource } from "./services/corpus-store.ts";
import { processSubmission, DEFAULT_ASSIGNMENT_SETTINGS } from "./services/submissions.ts";
import { createSubmission } from "./services/submissions.ts";
import { drainJobs } from "./worker.ts";

export const DEMO_PASSWORD = "lantern-demo-123";

export const DEMO_SOURCES = [
  {
    repository: "PUBLICATION",
    title: "Online Learning and the Verification of Student Work",
    authors: "Dr. Amara Okafor",
    url: "https://example.org/lantern-demo/online-learning",
    license: "CC BY 4.0 (demo text authored for Lantern)",
    attribution: "Demo source authored for the Lantern seed corpus",
    body: `The rapid expansion of online learning platforms has transformed how universities design and deliver courses. Instructors now combine recorded lectures, interactive exercises and continuous assessment to support students who study at a distance. However, this shift also raises important questions about how institutions verify that the work submitted by students is their own. A growing number of faculties therefore adopt text comparison tools that highlight passages shared with published sources. Students benefit when these tools are paired with clear guidance about quotation, citation and academic conventions. Teachers benefit when reports are easy to read and when scores are explained in plain language rather than presented as verdicts. A report that shows where words match also shows where a student has learned to synthesise material, provided the matching passages are read in context. The most useful systems therefore store their parameters openly so that a department can explain exactly how a percentage was produced.`,
  },
  {
    repository: "PUBLICATION",
    title: "Citation Practice and Academic Integrity in Distance Education",
    authors: "Dr. Helena Brandt",
    url: "https://example.org/lantern-demo/citation-practice",
    license: "CC BY 4.0 (demo text authored for Lantern)",
    attribution: "Demo source authored for the Lantern seed corpus",
    body: `Academic integrity depends less on surveillance than on a shared understanding of how knowledge is built. When students quote a source, they must mark the exact words with quotation marks and add a citation that lets the reader find the original. Paraphrasing means restating an idea in your own words while still crediting the author. Many misconduct cases begin as careless note-taking rather than deliberate deception, because students copy sentences into a draft and later forget where the words came from. Reference managers reduce this risk when students record the page number at the moment of reading. Departments that teach citation as a practice, with examples and feedback, see fewer accidental overlaps than departments that rely on penalties alone. Transparent reporting supports this teaching goal because it separates quoted material from unacknowledged copying.`,
  },
  {
    repository: "INSTITUTION",
    title: "University Policy on Academic Integrity (Excerpt)",
    authors: "Lantern Demo University",
    url: "https://example.org/lantern-demo/integrity-policy",
    license: "Institution repository contribution",
    attribution: "Demo institution policy excerpt",
    body: `Instructors should treat a similarity report as a starting point for a conversation with the student, not as a verdict. A high percentage may reflect correctly cited quotations, a shared template or a long bibliography. Students have the right to see the evidence that supports any concern and to explain the context of their work before a decision is made. Automated tools must not be used to impose penalties on their own. Where an instructor has a concern, the student should receive the matching passages, the sources that were found and a clear explanation of the exclusions that were applied. Appeals should be recorded so that patterns of error in the tool or in teaching can be corrected.`,
  },
  {
    repository: "INTERNET",
    title: "A Practical Guide to Referencing Sources",
    authors: "Lantern Demo Contributors",
    url: "https://example.org/lantern-demo/referencing-guide",
    license: "CC BY-SA 4.0 (demo text authored for Lantern)",
    attribution: "Demo source authored for the Lantern seed corpus",
    body: `A reference list gives the reader enough detail to locate every source that you used. Each entry normally includes the author, the year, the title, the publisher or journal and a link or DOI when one exists. In-text citations connect a specific sentence to the matching entry in the list. Direct quotations also need a page number so that the reader can check the exact wording. When you summarise a whole article, one citation at the start of the paragraph is usually enough, but readers should never be left guessing which ideas came from another writer.`,
  },
];

export const DEMO_ESSAY = `Learning online has changed the rhythm of my degree. I write in the evening, after work, and I rely on recorded lectures far more than I did in my first year. This essay argues that online courses can support honest academic practice when students understand how their work is compared with published sources.

The rapid expansion of online learning platforms has transformed how universities design and deliver courses. Instructors now combine recorded lectures, interactive exercises and continuous assessment to support students who study at a distance. However, this shift also raises important questions about how institutions verify that the work submitted by students is their own. A growing number of faculties therefore adopt text comparison tools that highlight passages shared with published sources. Students benefit when these tools are paired with clear guidance about quotation, citation and academic conventions.

As Brandt (2021) writes, "Many misconduct cases begin as careless note-taking rather than deliberate deception, because students copy sentences into a draft and later forget where the words came from" (p. 14). This observation matches my own experience of moving notes between three different apps.

Paraphrasing means restating an idea in your own words while still crediting the author. (Brandt, 2021). I should have put that sentence in my own phrasing during the first draft, because the meaning matters more than the tidy layout.

A policy excerpt adds that "Instructors should treat a similarity report as a starting point for a conversation with the student, not as a verdict." That sentence gives me some confidence about how a tutor would read a report.

In my view, the most practical lesson is simple. Keep a note of the page number when I first read a source. Write the paraphrase straight away instead of pasting the original sentence into the draft. Ask a tutor when a rule is unclear, especially about group projects where we share slides and wording. These habits cost me maybe ten minutes per assignment, and they make the whole process much less stressful.

References

Brandt, H. (2021). Citation Practice and Academic Integrity in Distance Education. Demo Press.

Okafor, A. (2023). Online Learning and the Verification of Student Work. Demo Journal of Teaching, 12(2), 45-58.
`;

/** Seed the demo institution if the database has no institutions. Returns true if seeded. */
export async function ensureDemoSeed(db: Db, opts: { force?: boolean } = {}): Promise<boolean> {
  const existing = await db.one<{ count: string }>("select count(*)::text as count from institutions");
  if (!opts.force && Number(existing?.count ?? 0) > 0) return false;

  const instId = crypto.randomUUID();
  await db.query("insert into institutions (id, name, slug, settings) values ($1,$2,$3,$4::jsonb)", [
    instId,
    "Lantern Demo University",
    "demo",
    JSON.stringify({ allowSelfEnrollInstructor: true, demo: true }),
  ]);
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const mkUser = async (email: string, name: string, role: "admin" | "instructor" | "student") => {
    const id = crypto.randomUUID();
    await db.query(
      "insert into users (id, institution_id, email, password_hash, display_name, role) values ($1,$2,$3,$4,$5,$6)",
      [id, instId, email, passwordHash, name, role],
    );
    return id;
  };
  const adminId = await mkUser("admin@lantern.demo", "Priya Raman", "admin");
  const instructorId = await mkUser("instructor@lantern.demo", "Dr. Marcus Hale", "instructor");
  const studentId = await mkUser("student@lantern.demo", "Jordan Lee", "student");

  for (const s of DEMO_SOURCES) {
    await upsertSource(db, {
      repository: s.repository,
      title: s.title,
      authors: s.authors,
      url: s.url,
      license: s.license,
      attribution: s.attribution,
      content: s.body,
      institutionId: s.repository === "INSTITUTION" ? instId : null,
      addedBy: adminId,
    });
  }

  const courseId = crypto.randomUUID();
  await db.query("insert into courses (id, institution_id, name, code, term, created_by) values ($1,$2,$3,$4,$5,$6)", [
    courseId, instId, "Academic Writing 101", "AW101", "Autumn 2026", instructorId,
  ]);
  await db.query("insert into enrollments (course_id, user_id, role) values ($1,$2,'instructor'), ($1,$3,'student')", [courseId, instructorId, studentId]);

  const assignmentId = crypto.randomUUID();
  const due = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
  await db.query(
    "insert into assignments (id, course_id, title, instructions, due_at, settings, created_by) values ($1,$2,$3,$4,$5,$6::jsonb,$7)",
    [
      assignmentId,
      courseId,
      "Essay 1: Learning Online",
      "Write a short reflective essay (300–600 words) on academic integrity in online courses. Cite at least two sources.",
      due,
      JSON.stringify(DEFAULT_ASSIGNMENT_SETTINGS),
      instructorId,
    ],
  );

  // Sample submission from the demo student, processed end-to-end.
  const { id: submissionId } = await createSubmission(
    db,
    {
      assignmentId,
      studentId,
      title: "Essay 1: Learning Online",
      filename: "jordan-lee-essay-1.txt",
      buffer: Buffer.from(DEMO_ESSAY, "utf8"),
      mime: "text/plain",
    },
    { id: studentId, ip: "seed" },
  );
  await drainJobs(db);
  void submissionId;

  return true;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const db = await getDb();
  await migrate(db);
  const force = process.argv.includes("--force");
  const seeded = await ensureDemoSeed(db, { force });
  console.log(seeded ? "Demo data seeded." : "Database already has institutions; seed skipped (use --force to add another demo institution).");
  if (seeded) {
    console.log("Accounts (password: lantern-demo-123):");
    console.log("  admin@lantern.demo / instructor@lantern.demo / student@lantern.demo");
  }
  await db.close();
}
