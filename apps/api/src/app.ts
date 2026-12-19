import fs from "node:fs";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { ZodError } from "zod";
import { getDb, type Db } from "./db.ts";
import { env, LIMITS } from "./env.ts";
import { getUserBySessionToken, resolveApiKey } from "./services/auth.ts";
import type { AuthContext } from "./access.ts";
import { authRoutes } from "./routes/auth.ts";
import { courseRoutes } from "./routes/courses.ts";
import { submissionRoutes } from "./routes/submissions.ts";
import { corpusRoutes } from "./routes/corpus.ts";
import { adminRoutes } from "./routes/admin.ts";
import { startWorker, type WorkerHandle } from "./worker.ts";

declare module "fastify" {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

export interface AppOptions {
  db?: Db;
  serveWeb?: boolean;
  startWorker?: boolean;
  logger?: boolean;
}

function resolveWebDist(): string | null {
  const candidates = [
    env.webDist,
    path.resolve(process.cwd(), "apps/web/dist"),
    path.resolve(process.cwd(), "../web/dist"),
    path.resolve(process.cwd(), "dist/web"),
  ].filter(Boolean) as string[];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, "index.html"))) return c;
  }
  return null;
}

export async function buildApp(opts: AppOptions = {}): Promise<{ app: FastifyInstance; db: Db; worker: WorkerHandle | null }> {
  const db = opts.db ?? (await getDb());
  const app = Fastify({
    logger: opts.logger === false || process.env.NODE_ENV === "test" ? false : { level: process.env.LOG_LEVEL || "warn" },
    bodyLimit: 4 * 1024 * 1024,
    trustProxy: true,
  });

  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: LIMITS.maxUploadBytes, files: 1, fields: 20 } });
  await app.register(rateLimit, { global: false });

  app.decorateRequest("auth", null);

  app.addHook("onRequest", async (req) => {
    const headerKey = req.headers["x-api-key"];
    let key: string | null = typeof headerKey === "string" && headerKey ? headerKey : null;
    const authHeader = req.headers.authorization;
    if (!key && typeof authHeader === "string" && authHeader.toLowerCase().startsWith("bearer ")) {
      key = authHeader.slice(7).trim();
    }
    if (key) {
      const ctx = await resolveApiKey(db, key);
      if (ctx) {
        if (req.method !== "GET" && !ctx.scopes.includes("write")) {
          const err = new Error("This API key has read-only scope.") as Error & { statusCode?: number; code?: string };
          err.statusCode = 403;
          err.code = "forbidden";
          throw err;
        }
        req.auth = {
          userId: null,
          institutionId: ctx.institutionId,
          email: "api-key",
          displayName: "API integration",
          role: "admin",
          isApiKey: true,
        };
      }
      return;
    }
    const token = req.cookies?.lantern_session;
    if (token) {
      const user = await getUserBySessionToken(db, token);
      if (user) {
        req.auth = {
          userId: user.id,
          institutionId: user.institutionId,
          email: user.email,
          displayName: user.displayName,
          role: user.role,
          isApiKey: false,
        };
      }
    }
  });

  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "same-origin");
    reply.header("x-frame-options", "SAMEORIGIN");
    reply.header("permissions-policy", "camera=(), microphone=(), geolocation=()");
    return payload;
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: "validation_error",
        message: "The request is not valid.",
        issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    const e = err as Error & { statusCode?: number; code?: string };
    const status = e.statusCode && e.statusCode >= 400 && e.statusCode < 600 ? e.statusCode : 500;
    if (status >= 500) {
      req.log.error?.(e);
      console.error("Unhandled error:", e.message);
    }
    return reply.code(status).send({
      error: status === 500 ? "internal_error" : e.code ?? "request_error",
      message: status === 500 ? "Unexpected server error. Try again." : e.message,
    });
  });

  await app.register(
    async (api) => {
      await authRoutes(api);
      await courseRoutes(api);
      await submissionRoutes(api);
      await corpusRoutes(api);
      await adminRoutes(api);
    },
    { prefix: "/api/v1" },
  );

  app.get("/api/health", async () => ({ ok: true, service: "lantern-api" }));

  const serveWeb = opts.serveWeb !== false;
  const webDist = serveWeb ? resolveWebDist() : null;
  if (webDist) {
    // wildcard: true resolves files on each request, so a rebuild of apps/web/dist
    // (new hashed asset names) is served without restarting the API.
    await app.register(fastifyStatic, { root: webDist, prefix: "/", wildcard: true });
  }
  app.setNotFoundHandler((req, reply) => {
    const path = req.url.split("?")[0] ?? "/";
    const looksLikeAsset = /\.[a-zA-Z0-9]+$/.test(path);
    if (webDist && req.method === "GET" && !path.startsWith("/api/") && !looksLikeAsset) {
      return reply.type("text/html").sendFile("index.html");
    }
    return reply.code(404).send({ error: "not_found", message: "Route not found." });
  });

  let worker: WorkerHandle | null = null;
  const shouldWorker = opts.startWorker ?? env.embeddedWorker;
  if (shouldWorker) {
    worker = startWorker(db, { pollMs: 300 });
  }
  app.addHook("onClose", async () => {
    worker?.stop();
  });
  return { app, db, worker };
}
