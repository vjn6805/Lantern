import { buildApp } from "./app.ts";
import { env } from "./env.ts";
import { getDb } from "./db.ts";
import { migrate } from "./migrate.ts";
import { ensureDemoSeed } from "./seed.ts";
import { logEvent } from "./services/metrics.ts";

const db = await getDb();
const applied = await migrate(db);
if (applied.length) logEvent("info", "migrations applied", { files: applied });
if (env.seedDemo) {
  const seeded = await ensureDemoSeed(db).catch((err) => {
    logEvent("error", "demo seed failed", { message: (err as Error).message });
    return false;
  });
  if (seeded) logEvent("info", "demo data seeded", { password: "lantern-demo-123" });
}

const { app } = await buildApp({ db });
try {
  await app.listen({ port: env.port, host: env.host });
  logEvent("info", "api listening", { url: `http://${env.host}:${env.port}`, embeddedWorker: env.embeddedWorker });
} catch (err) {
  logEvent("error", "failed to start", { message: (err as Error).message });
  process.exit(1);
}

const shutdown = async () => {
  await app.close();
  await db.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
