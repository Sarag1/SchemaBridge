import type { GoogleGenAI } from "@google/genai";
import { runCqlsh } from "@/lib/db/cqlsh";
import { CASSANDRA_KEYSPACE } from "@/lib/detection/patterns";
import { generateJson } from "@/lib/gemini/client";
import type { CassandraMigration, SchemaInfo, SqlValue } from "@/types/pipeline";

const MAX_ATTEMPTS = 3;

interface CassandraPlan {
  justificacion_modelado: string;
  create_tables: string[];
  inserts: string[];
  consultas_cql: { sql_original: string; cql: string }[];
}

/** Phase 5: query-driven denormalized model via cqlsh inside the container. */
export async function migrateToCassandra(
  ai: GoogleGenAI,
  schema: SchemaInfo,
  data: Record<string, Record<string, SqlValue>[]>,
  sqlQueries: string[],
  log: (msg: string) => void,
): Promise<CassandraMigration> {
  let lastError = "";

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const prompt = `You are an Apache Cassandra architect (CQL 3).
1. Design denormalized query-driven tables for Cassandra in keyspace '${CASSANDRA_KEYSPACE}'.
2. Use only valid CQL types: text, int, bigint, double, decimal, boolean, timestamp, uuid.
3. Define PRIMARY KEY with a partition key and clustering columns suitable for common queries.
4. Translate each SQL query below into a valid CQL SELECT over your tables (ALLOW FILTERING only if strictly needed).
5. NO JOINs, NO FOREIGN KEYs, NO CREATE KEYSPACE / USE statements.

Return ONLY a JSON object with this exact structure:
{
  "justificacion_modelado": "explicación breve EN ESPAÑOL de partition keys y desnormalización",
  "create_tables": ["CREATE TABLE IF NOT EXISTS ${CASSANDRA_KEYSPACE}.table_name (...);"],
  "inserts": ["INSERT INTO ${CASSANDRA_KEYSPACE}.table_name (...) VALUES (...);"],
  "consultas_cql": [ { "sql_original": "...", "cql": "SELECT * FROM ... LIMIT 5;" } ]
}

SQL schema:
${JSON.stringify(schema, null, 2)}

Real data:
${JSON.stringify(data, null, 2)}

SQL queries to translate:
${JSON.stringify(sqlQueries, null, 2)}

${lastError ? `Previous cqlsh error (fix it): ${lastError}` : ""}`;

    const plan = await generateJson<CassandraPlan>(ai, prompt, { phaseTag: "[Fase 5] Cassandra", log });

    const loadScript = [
      `DROP KEYSPACE IF EXISTS ${CASSANDRA_KEYSPACE};`,
      `CREATE KEYSPACE ${CASSANDRA_KEYSPACE} WITH replication = {'class': 'SimpleStrategy', 'replication_factor': 1};`,
      `USE ${CASSANDRA_KEYSPACE};`,
      ...(plan.create_tables ?? []),
      ...(plan.inserts ?? []),
    ].join("\n");

    try {
      await runCqlsh(loadScript);

      const queries = (plan.consultas_cql ?? []).map((item) => ({
        sqlOriginal: item.sql_original,
        targetQuery: item.cql,
      }));
      const results: CassandraMigration["queries"] = [];
      for (const q of queries) {
        try {
          const output = await runCqlsh(`USE ${CASSANDRA_KEYSPACE};\n${q.targetQuery}\n`);
          results.push({ ...q, results: [], cqlshOutput: output });
        } catch (err) {
          results.push({ ...q, results: [], error: (err as Error).message });
        }
      }

      log(
        `[Fase 5 Cassandra] ${(plan.create_tables ?? []).length} CQL tables created, ` +
        `${results.length} equivalent queries executed.`,
      );

      return {
        justification: plan.justificacion_modelado ?? "",
        tables: plan.create_tables ?? [],
        queries: results,
      };
    } catch (err) {
      lastError = (err as Error).message;
      log(`[Fase 5] Retry ${attempt}/${MAX_ATTEMPTS} cqlsh error: ${lastError}`);
      if (attempt === MAX_ATTEMPTS) {
        throw new Error(`Could not migrate to Cassandra after ${MAX_ATTEMPTS} attempts: ${lastError}`);
      }
    }
  }
  throw new Error("Unreachable Cassandra retry exit.");
}
