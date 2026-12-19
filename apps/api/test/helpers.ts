import { createMemoryDb, setDb, type Db } from "../src/db.ts";
import { buildApp } from "../src/app.ts";
import { migrate } from "../src/migrate.ts";
import { MemoryStorage, setStorage } from "../src/storage.ts";
import { drainJobs } from "../src/worker.ts";
import type { FastifyInstance } from "fastify";

export interface TestContext {
  db: Db;
  app: FastifyInstance;
  storage: MemoryStorage;
}

export async function createTestContext(): Promise<TestContext> {
  const db = await createMemoryDb();
  await migrate(db);
  setDb(db);
  const storage = new MemoryStorage();
  setStorage(storage);
  // Disable demo seeding side effects in tests; tests build their own data.
  process.env.SEED_DEMO = "false";
  const { app } = await buildApp({ db, serveWeb: false, startWorker: false, logger: false });
  await app.ready();
  return { db, app, storage };
}

export async function closeTestContext(ctx: TestContext): Promise<void> {
  await ctx.app.close();
  await ctx.db.close();
}

export interface Session {
  cookie: string;
  user: { id: string; email: string; role: string; institutionId: string; institutionSlug?: string };
}

function cookieFrom(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers["set-cookie"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return String(value ?? "").split(";")[0] ?? "";
}

export async function register(
  ctx: TestContext,
  body: { email: string; password?: string; displayName: string; institutionName?: string; institutionSlug?: string; joinRole?: string },
): Promise<Session> {
  const res = await ctx.app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { password: "test-password-123", ...body },
  });
  if (res.statusCode !== 201) throw new Error(`register failed: ${res.statusCode} ${res.body}`);
  return { cookie: cookieFrom(res), user: res.json().user };
}

export async function login(ctx: TestContext, email: string, password = "test-password-123"): Promise<Session> {
  const res = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password } });
  if (res.statusCode !== 200) throw new Error(`login failed: ${res.statusCode} ${res.body}`);
  return { cookie: cookieFrom(res), user: res.json().user };
}

export async function authGet(ctx: TestContext, url: string, session: Session) {
  return ctx.app.inject({ method: "GET", url, headers: { cookie: session.cookie } });
}

export async function authPost(ctx: TestContext, url: string, session: Session, payload: unknown) {
  return ctx.app.inject({ method: "POST", url, headers: { cookie: session.cookie }, payload: payload as never });
}

export async function authPatch(ctx: TestContext, url: string, session: Session, payload: unknown) {
  return ctx.app.inject({ method: "PATCH", url, headers: { cookie: session.cookie }, payload: payload as never });
}

export async function drain(ctx: TestContext, max = 200): Promise<number> {
  return drainJobs(ctx.db, max);
}

export const SAMPLE_SOURCE = `The architecture of a modern library depends on open stacks and careful cataloguing.
Librarians select materials with attention to community needs and long-term preservation.
Readers benefit when classification systems are explained clearly at the entrance.
A well organised collection invites browsing, and browsing often leads to unexpected discoveries.
Digital catalogues extend this principle by allowing readers to search across many institutions at once.`;

export function sampleEssay(extra = ""): string {
  return `My own introduction reflects on how I use the university library each week. ${SAMPLE_SOURCE} ${extra} In my experience the quiet reading room matters as much as the online catalogue, because I concentrate better away from my flat.`;
}
