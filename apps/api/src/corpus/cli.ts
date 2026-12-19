/** CLI: sync an external corpus connector. Usage: tsx src/corpus/cli.ts <provider> "<query>" [limit] */
import { getDb } from "../db.ts";
import { migrate } from "../migrate.ts";
import { syncConnector, connectorSummaries } from "./sync.ts";

const [, , provider, query, limitArg] = process.argv;
const db = await getDb();
await migrate(db);

if (!provider || provider === "--list") {
  for (const c of connectorSummaries()) {
    console.log(`${c.id.padEnd(10)} fullText=${c.providesFullText ? "yes" : "no "} configured=${c.configured ? "yes" : "no "}  ${c.name}`);
  }
  await db.close();
  process.exit(0);
}
if (!query) {
  console.error('Usage: tsx src/corpus/cli.ts <provider> "<query>" [limit]');
  process.exit(1);
}
const result = await syncConnector(db, provider, query, Number(limitArg ?? 3));
console.log(JSON.stringify(result, null, 2));
await db.close();
