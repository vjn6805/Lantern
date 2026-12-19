import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db.ts";
import {
  createSession,
  deleteSession,
  hashPassword,
  verifyPassword,
  slugify,
} from "../services/auth.ts";
import { audit } from "../services/audit.ts";
import { env } from "../env.ts";

const registerSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(200),
  displayName: z.string().min(1).max(120),
  institutionName: z.string().min(2).max(120).optional(),
  institutionSlug: z.string().min(1).max(60).optional(),
  joinRole: z.enum(["student", "instructor"]).optional(),
});

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(200),
});

export function setSessionCookie(reply: any, token: string, expiresAt: Date): void {
  reply.setCookie("lantern_session", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.isProduction,
    path: "/",
    expires: expiresAt,
  });
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const db = await getDb();

  app.post("/auth/register", { config: { rateLimit: { max: env.authRateLimitPerMin, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = registerSchema.parse(req.body);
    const email = body.email.trim().toLowerCase();
    const existing = await db.one("select id from users where lower(email) = $1", [email]);
    if (existing) return reply.code(409).send({ error: "email_in_use", message: "An account with this email already exists." });

    let institutionId: string;
    let role: "admin" | "instructor" | "student";
    let institutionSlug: string;
    if (body.institutionSlug) {
      const inst = await db.one<{ id: string; slug: string }>(
        "select id, slug from institutions where slug = $1",
        [body.institutionSlug.trim().toLowerCase()],
      );
      if (!inst) return reply.code(404).send({ error: "institution_not_found", message: "No institution uses this join code." });
      institutionId = inst.id;
      institutionSlug = inst.slug;
      role = body.joinRole ?? "student";
      if (role === "instructor") {
        const settings = await db.one<{ settings: { allowSelfEnrollInstructor?: boolean } }>(
          "select settings from institutions where id = $1",
          [institutionId],
        );
        if (!settings?.settings?.allowSelfEnrollInstructor) {
          return reply.code(403).send({
            error: "instructor_join_disabled",
            message: "Instructor accounts for this institution must be created by an administrator.",
          });
        }
      }
    } else {
      if (!body.institutionName) {
        return reply.code(400).send({
          error: "institution_required",
          message: "Provide institutionName to create a new institution, or institutionSlug to join an existing one.",
        });
      }
      institutionId = crypto.randomUUID();
      institutionSlug = slugify(body.institutionName);
      const taken = await db.one("select id from institutions where slug = $1", [institutionSlug]);
      if (taken) institutionSlug = `${institutionSlug}-${Math.random().toString(36).slice(2, 6)}`;
      await db.query("insert into institutions (id, name, slug, settings) values ($1, $2, $3, $4::jsonb)", [
        institutionId,
        body.institutionName.trim(),
        institutionSlug,
        JSON.stringify({ allowSelfEnrollInstructor: true }),
      ]);
      role = "admin";
    }
    const userId = crypto.randomUUID();
    const passwordHash = await hashPassword(body.password);
    await db.query(
      "insert into users (id, institution_id, email, password_hash, display_name, role) values ($1,$2,$3,$4,$5,$6)",
      [userId, institutionId, email, passwordHash, body.displayName.trim(), role],
    );
    const { token, expiresAt } = await createSession(db, userId);
    setSessionCookie(reply, token, expiresAt);
    await audit(db, {
      institutionId,
      actorId: userId,
      action: "auth.register",
      entity: "user",
      entityId: userId,
      detail: { role, slug: institutionSlug },
      ip: req.ip,
    });
    return reply.code(201).send({
      user: { id: userId, email, displayName: body.displayName.trim(), role, institutionId, institutionSlug },
    });
  });

  app.post("/auth/login", { config: { rateLimit: { max: env.authRateLimitPerMin, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = loginSchema.parse(req.body);
    const email = body.email.trim().toLowerCase();
    const user = await db.one<{
      id: string;
      institution_id: string;
      email: string;
      password_hash: string;
      display_name: string;
      role: "admin" | "instructor" | "student";
      status: string;
      institution_slug: string;
    }>(
      `select u.*, i.slug as institution_slug from users u join institutions i on i.id = u.institution_id
        where lower(u.email) = $1`,
      [email],
    );
    if (!user || user.status !== "active") {
      return reply.code(401).send({ error: "invalid_credentials", message: "Email or password is not correct." });
    }
    const ok = await verifyPassword(body.password, user.password_hash);
    if (!ok) {
      await audit(db, { institutionId: user.institution_id, actorId: user.id, action: "auth.login_failed", ip: req.ip });
      return reply.code(401).send({ error: "invalid_credentials", message: "Email or password is not correct." });
    }
    const { token, expiresAt } = await createSession(db, user.id);
    setSessionCookie(reply, token, expiresAt);
    await audit(db, { institutionId: user.institution_id, actorId: user.id, action: "auth.login", ip: req.ip });
    return {
      user: {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        role: user.role,
        institutionId: user.institution_id,
        institutionSlug: user.institution_slug,
      },
    };
  });

  app.post("/auth/logout", async (req, reply) => {
    const token = req.cookies?.lantern_session;
    if (token) await deleteSession(db, token);
    reply.clearCookie("lantern_session", { path: "/" });
    return { ok: true };
  });

  app.get("/auth/me", async (req, reply) => {
    if (!req.auth) return reply.code(401).send({ error: "unauthorized", message: "Sign in to continue." });
    const inst = await db.one<{ name: string; slug: string }>(
      "select name, slug from institutions where id = $1",
      [req.auth.institutionId],
    );
    return {
      user: {
        id: req.auth.userId,
        email: req.auth.email,
        displayName: req.auth.displayName,
        role: req.auth.role,
        institutionId: req.auth.institutionId,
        institutionName: inst?.name ?? "",
        institutionSlug: inst?.slug ?? "",
        isApiKey: req.auth.isApiKey,
      },
    };
  });
}
