import { runCqlsh } from "@/lib/db/cqlsh";
import { withMongo } from "@/lib/db/mongo";
import { withNeo4j } from "@/lib/db/neo4j";
import { MONGO_URI } from "@/lib/detection/patterns";

const HINT = 'Run "docker compose up -d --wait" first.';

/** Checks the three destination engines before any Gemini call, so a down
 * container fails the run in seconds instead of after the paid phases. */
export async function assertNoSqlEnginesUp(log?: (msg: string) => void): Promise<void> {
  try {
    await withMongo(async (db) => {
      await db.command({ ping: 1 });
    });
  } catch (err) {
    throw new Error(`Cannot reach MongoDB on ${MONGO_URI}. ${HINT} Detail: ${(err as Error).message}`);
  }

  try {
    await runCqlsh("DESCRIBE keyspaces;");
  } catch (err) {
    throw new Error(`Cannot reach Cassandra via cqlsh. ${HINT} Detail: ${(err as Error).message}`);
  }

  try {
    await withNeo4j(async () => undefined);
  } catch (err) {
    throw new Error(`Cannot reach Neo4j on bolt://127.0.0.1:7687. ${HINT} Detail: ${(err as Error).message}`);
  }

  log?.("Preflight NoSQL: MongoDB, Cassandra y Neo4j accesibles.");
}
