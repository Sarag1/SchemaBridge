import { correctScript } from "@/lib/agents/corrector";
import { migrateToCassandra } from "@/lib/agents/cassandraAgent";
import { materializeAndInspect } from "@/lib/agents/inspector";
import { migrateToMongo } from "@/lib/agents/mongoAgent";
import { migrateToNeo4j } from "@/lib/agents/neo4jAgent";
import { populateTables } from "@/lib/agents/populator";
import { detectDialect } from "@/lib/detection/detect";
import { cleanSqlForDetection } from "@/lib/detection/clean";
import { splitStatements } from "@/lib/detection/splitter";
import { quoteIdent } from "@/lib/db/ident";
import { assertNoSqlEnginesUp } from "@/lib/db/preflight";
import { assertSqlEngineUp, getGeminiClient } from "@/lib/gemini/client";
import { runMysqlQueries } from "@/lib/db/mysql";
import { runPostgresQueries } from "@/lib/db/postgres";
import { validateRecordCount } from "@/lib/validation/records";
import type { PipelineResult, StepSummary } from "@/types/pipeline";

export type LogFn = (message: string) => void;
export type StepFn = (step: number, summary: StepSummary) => void;

function truncate(text: string, max = 180): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Orchestrates the six mandatory phases of the polyglot pipeline. */
export async function runPipeline(
  originalSql: string,
  recordsPerTable: number,
  log: LogFn,
  onStep?: StepFn,
): Promise<PipelineResult> {
  const rangeError = validateRecordCount(recordsPerTable);
  if (rangeError) throw new Error(rangeError);

  if (!/\bCREATE\s+TABLE\b/i.test(cleanSqlForDetection(originalSql))) {
    throw new Error(
      "El script no contiene ninguna sentencia CREATE TABLE: no hay tablas que validar ni migrar.",
    );
  }

  // Fase 1a: dialect detection (weighted patterns, no human input).
  const dialectDetail = detectDialect(originalSql);
  log(
    `Dialecto detectado: ${dialectDetail.dialect.toUpperCase()} ` +
    `(MySQL=${dialectDetail.mysqlScore} pts, Postgres=${dialectDetail.postgresScore} pts)`,
  );

  // Preflight of every engine (source + destinations) before spending any Gemini call.
  await assertSqlEngineUp(dialectDetail.dialect);
  log(`Contenedor ${dialectDetail.dialect.toUpperCase()} accesible.`);
  await assertNoSqlEnginesUp(log);

  const ai = getGeminiClient();

  onStep?.(0, {
    headline: `Dialecto: ${dialectDetail.dialect === "mysql" ? "MySQL" : "PostgreSQL"}`,
    items: [
      { label: "MySQL", value: `${dialectDetail.mysqlScore} pts` },
      { label: "PostgreSQL", value: `${dialectDetail.postgresScore} pts` },
    ],
    note:
      (dialectDetail.dialect === "mysql"
        ? dialectDetail.mysqlFindings
        : dialectDetail.postgresFindings
      ).join(" · ") || undefined,
  });

  // Fase 1b: static + Docker validation with AI self-correction loop.
  const correction = await correctScript(ai, originalSql, dialectDetail.dialect, log);

  onStep?.(1, {
    headline: correction.wasCorrected
      ? `Corregido por el agente (intento ${correction.attempts})`
      : "El script ya era válido",
    items: [
      { label: "Correcciones", value: `${correction.attempts}` },
      { label: "Sentencias", value: `${splitStatements(correction.sql, dialectDetail.dialect).length}` },
    ],
    note: correction.firstError ? `Error original: ${truncate(correction.firstError, 160)}` : undefined,
  });

  // Fase 2: materialize DDL/procedures and inspect the real catalog.
  const { schema, userQueries } = await materializeAndInspect(correction.sql, dialectDetail.dialect, log);

  onStep?.(2, {
    headline: `${Object.keys(schema.tables).length} tablas verificadas en information_schema`,
    items: [
      { label: "FKs", value: `${schema.relations.length}` },
      { label: "Rutinas", value: `${schema.routines.length}` },
      { label: "Consultas del script", value: `${userQueries.length}` },
    ],
    note: `Tablas: ${Object.keys(schema.tables).join(", ")}`,
  });

  // Fase 3: deterministic topological order + AI population + exact count check.
  const { data, order, counts } = await populateTables(
    ai,
    schema,
    dialectDetail.dialect,
    recordsPerTable,
    log,
  );

  onStep?.(3, {
    headline: `${recordsPerTable} registros por tabla, integridad verificada`,
    items: order.map((table) => ({ label: table, value: `${counts[table]} filas` })),
    note: `Orden topológico: ${order.join(" → ")}`,
  });

  // Run the SELECT/CALL queries from the script (or a default per-table sample).
  const effectiveQueries =
    userQueries.length > 0
      ? userQueries
      : order.map((t) => `SELECT * FROM ${quoteIdent(dialectDetail.dialect, t)} LIMIT 5`);
  const sqlResults =
    dialectDetail.dialect === "postgres"
      ? await runPostgresQueries(effectiveQueries)
      : await runMysqlQueries(effectiveQueries);
  log(`[SQL] ${sqlResults.length} user queries executed in the source engine.`);
  const queryTexts = sqlResults.map((r) => r.query);

  // Fases 4-6: NoSQL migrations with equivalent queries.
  const mongodb = await migrateToMongo(ai, schema, data, queryTexts, log);

  onStep?.(4, {
    headline: `${Object.keys(mongodb.collections).length} colecciones en MongoDB`,
    items: Object.entries(mongodb.collections).map(([name, count]) => ({
      label: name,
      value: `${count} docs`,
    })),
    note: mongodb.justification || undefined,
  });

  const cassandra = await migrateToCassandra(ai, schema, data, queryTexts, log);

  onStep?.(5, {
    headline: `${cassandra.tables.length} tablas CQL en el keyspace migracion_poliglota`,
    items: [{ label: "Consultas CQL", value: `${cassandra.queries.length}` }],
    note: cassandra.justification || undefined,
  });

  const neo4j = await migrateToNeo4j(ai, schema, data, queryTexts, log);

  onStep?.(6, {
    headline: `Grafo cargado: ${neo4j.nodes} nodos, ${neo4j.relationships} relaciones`,
    items: [
      { label: "Nodos", value: `${neo4j.nodes}` },
      { label: "Relaciones", value: `${neo4j.relationships}` },
      { label: "Consultas Cypher", value: `${neo4j.queries.length}` },
    ],
    note: neo4j.justification || undefined,
  });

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
