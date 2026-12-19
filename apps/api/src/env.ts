import path from "node:path";
import fs from "node:fs";

// Minimal .env loader (no dependency). Existing environment variables win.
function loadDotEnv(): void {
  const candidates = [path.resolve(process.cwd(), ".env"), path.resolve(process.cwd(), "../../.env")];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const content = fs.readFileSync(file, "utf8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
}
loadDotEnv();

export const env = {
  databaseUrl: process.env.DATABASE_URL || "",
  pgliteDir: process.env.PGLITE_DIR || "var/pglite",
  port: Number(process.env.PORT || 8787),
  host: process.env.HOST || "127.0.0.1",
  appUrl: process.env.APP_URL || "http://127.0.0.1:5173",
  embeddedWorker: (process.env.EMBEDDED_WORKER ?? "true") === "true",
  storageDriver: (process.env.STORAGE_DRIVER || "local") as "local" | "s3",
  storageLocalDir: process.env.STORAGE_LOCAL_DIR || "var/storage",
  s3: {
    endpoint: process.env.S3_ENDPOINT || "",
    region: process.env.S3_REGION || "us-east-1",
    bucket: process.env.S3_BUCKET || "lantern",
    accessKey: process.env.S3_ACCESS_KEY || "",
    secretKey: process.env.S3_SECRET_KEY || "",
  },
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 168),
  webhookPepper: process.env.WEBHOOK_SIGNING_PEPPER || "change-me",
  authRateLimitPerMin: Number(process.env.AUTH_RATE_LIMIT_PER_MIN || 30),
  openalexMailto: process.env.OPENALEX_MAILTO || "",
  crossrefMailto: process.env.CROSSREF_MAILTO || "",
  coreApiKey: process.env.CORE_API_KEY || "",
  seedDemo: (process.env.SEED_DEMO ?? "true") === "true",
  isProduction: process.env.NODE_ENV === "production",
  webDist: process.env.WEB_DIST || "",
};

export const LIMITS = {
  maxUploadBytes: 100 * 1024 * 1024, // 100 MB (documented Turnitin limit)
  maxWords: 800 * 350, // ~800 pages guard
  minWordsSimilarity: 20,
  resubmissionCooldownHours: Number(process.env.RESUBMISSION_COOLDOWN_HOURS || 0),
} as const;
