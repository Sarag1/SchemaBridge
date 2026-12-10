import { correctScript } from "@/lib/agents/corrector";
import { migrateToCassandra } from "@/lib/agents/cassandraAgent";
import { materializeAndInspect } from "@/lib/agents/inspector";
import { migrateToMongo } from "@/lib/agents/mongoAgent";
import { migrateToNeo4j } from "@/lib/agents/neo4jAgent";
import { populateTables } from "@/lib/agents/populator";
import { detectDialect } from "@/lib/detection/detect";
import { assertSqlEngineUp, getGeminiClient } from "@/lib/gemini/client";
import { runMysqlQueries } from "@/lib/db/mysql";
import { runPostgresQueries } from "@/lib/db/postgres";
import { topologicalTableOrder } from "@/lib/schema/toposort";
import { validateRecordCount } from "@/lib/validation/records";
import type { PipelineResult } from "@/types/pipeline";

const PHASES = [
  "Detección de dialecto",
  "Validación y corrección SQL",
  "Materialización e inspección",
  "Poblado sintético",
  "Migración MongoDB",
  "Migración Cassandra",
  "Migración Neo4j",
] as const;

export const PHASE_LABELS: readonly string[] = PHASES;

/** Orchestrates the six mandatory phases of the polyglot pipeline. */
export async function runPipeline(
  originalSql: string,
  recordsPerTable: number,
  log: (msg: string) => void,
): Promise<PipelineResult> {
  const rangeError = validateRecordCount(recordsPerTable);
  if (rangeError) throw new Error(rangeError);

  // Fase 1a: dialect detection (weighted patterns, no human input).
  const dialectDetail = detectDialect(originalSql);
  log(
    `Dialecto detectado: ${dialectDetail.dialect.toUpperCase()} ` +
    `(MySQL=${dialectDetail.mysqlScore} pts, Postgres=${dialectDetail.postgresScore} pts)`,
  );

  const ai = getGeminiClient();
  await assertSqlEngineUp(dialectDetail.dialect);
  log(`Contenedor ${dialectDetail.dialect.toUpperCase()} accesible.`);

  // Fase 1b: static + Docker validation with AI self-correction loop.
  const correction = await correctScript(ai, originalSql, dialectDetail.dialect, log);

  // Fase 2: materialize DDL/procedures and inspect the real catalog.
  const { schema, userQueries } = await materializeAndInspect(correction.sql, dialectDetail.dialect, log);

  // Fase 3: deterministic topological order + AI population + exact count check.
  const data = await populateTables(ai, schema, dialectDetail.dialect, recordsPerTable, log);

  // Run the SELECT/CALL queries from the script (or a default per-table sample).
  const effectiveQueries =
    userQueries.length > 0 ? userQueries : topologicalTableOrder(schema).map((t) => `SELECT * FROM ${t} LIMIT 5`);
  const sqlResults =
    dialectDetail.dialect === "postgres"
      ? await runPostgresQueries(effectiveQueries)
      : await runMysqlQueries(effectiveQueries);
  log(`[SQL] ${sqlResults.length} user queries executed in the source engine.`);
  const queryTexts = sqlResults.map((r) => r.query);

  // Fases 4-6: NoSQL migrations with equivalent queries.
  const mongodb = await migrateToMongo(ai, schema, data, queryTexts, log);
  const cassandra = await migrateToCassandra(ai, schema, data, queryTexts, log);
  const neo4j = await migrateToNeo4j(ai, schema, data, queryTexts, log);

  log("=== PIPELINE POLÍGLOTA COMPLETADO CON ÉXITO ===");

  return {
    dialectDetail,
    originalSql,
    correctedSql: correction.sql,
    wasCorrected: correction.wasCorrected,
    schema,
    data,
    sqlResults,
    mongodb,
    cassandra,
    neo4j,
  };
}
