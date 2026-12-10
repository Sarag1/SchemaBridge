import type { GoogleGenAI } from "@google/genai";
import { withNeo4j } from "@/lib/db/neo4j";
import { generateJson } from "@/lib/gemini/client";
import type { EquivalentQuery, Neo4jMigration, SchemaInfo, SqlValue } from "@/types/pipeline";

const MAX_ATTEMPTS = 3;

interface Neo4jPlan {
  justificacion_modelado: string;
  nodos: string[];
  relaciones: string[];
  consultas_cypher: { sql_original: string; cypher: string }[];
}

interface RepairPlan {
  reparaciones: { sql_original: string; cypher: string }[];
}

/** Phase 6: entities as nodes, FKs/bridge tables as directed relationships. */
export async function migrateToNeo4j(
  ai: GoogleGenAI,
  schema: SchemaInfo,
  data: Record<string, Record<string, SqlValue>[]>,
  sqlQueries: string[],
  log: (msg: string) => void,
): Promise<Neo4jMigration> {
  let lastError = "";

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const prompt = `You are a Neo4j architect (Cypher).
1. Turn entities into nodes (:Label) and foreign keys / bridge tables into directed relationships [:RELATIONSHIP_TYPE] with properties.
2. Translate each SQL query below into an equivalent Cypher query (MATCH ... RETURN ...).

RULES:
- Every entry in "nodos" and "relaciones" must be a single Cypher statement without trailing semicolon.
- Return ONLY a JSON object with this exact structure:
{
  "justificacion_modelado": "explicación breve EN ESPAÑOL de nodos y relaciones",
  "nodos": ["CREATE (:Cliente {id: 1, nombre: 'Ana'})"],
  "relaciones": ["MATCH (a:Cliente {id: 1}), (b:Pedido {id: 1}) CREATE (a)-[:REALIZO]->(b)"],
  "consultas_cypher": [ { "sql_original": "...", "cypher": "MATCH (n) RETURN n LIMIT 5" } ]
}

SQL schema:
${JSON.stringify(schema, null, 2)}

Real data:
${JSON.stringify(data, null, 2)}

SQL queries to translate:
${JSON.stringify(sqlQueries, null, 2)}

${lastError ? `Previous Cypher error (fix it): ${lastError}` : ""}`;

    const plan = await generateJson<Neo4jPlan>(ai, prompt, { phaseTag: "[Fase 6] Neo4j", log });

    try {
      const queries: EquivalentQuery[] = [];
      await withNeo4j(async (driver) => {
        const session = driver.session();
        try {
          await session.run("MATCH (n) DETACH DELETE n");
          for (const stmt of plan.nodos ?? []) await session.run(stmt);
          for (const stmt of plan.relaciones ?? []) await session.run(stmt);

          for (const item of plan.consultas_cypher ?? []) {
            try {
              const result = await session.run(item.cypher);
              const records = result.records.map((r) => r.toObject());
              queries.push({
                sqlOriginal: item.sql_original,
                targetQuery: item.cypher,
                results: JSON.parse(JSON.stringify(records)) as Record<string, SqlValue>[],
              });
            } catch (err) {
              queries.push({
                sqlOriginal: item.sql_original, targetQuery: item.cypher,
                results: [], error: (err as Error).message,
              });
            }
          }
        } finally {
          await session.close();
        }
      });

      await repairFailedNeo4jQueries(ai, plan, queries, log);

      log(
        `[Fase 6 Neo4j] ${(plan.nodos ?? []).length} nodes and ${(plan.relaciones ?? []).length} ` +
        `relationships loaded, ${queries.length} equivalent queries executed. See http://localhost:7474`,
      );

      return {
        justification: plan.justificacion_modelado ?? "",
        nodes: (plan.nodos ?? []).length,
        relationships: (plan.relaciones ?? []).length,
        queries,
      };
    } catch (err) {
      lastError = (err as Error).message;
      log(`[Fase 6] Retry ${attempt}/${MAX_ATTEMPTS} Cypher error: ${lastError}`);
      if (attempt === MAX_ATTEMPTS) {
        throw new Error(`Could not migrate to Neo4j after ${MAX_ATTEMPTS} attempts: ${lastError}`);
      }
    }
  }
  throw new Error("Unreachable Neo4j retry exit.");
}

/** One targeted Gemini repair pass for equivalent queries that failed to execute. */
async function repairFailedNeo4jQueries(
  ai: GoogleGenAI,
  plan: Neo4jPlan,
  queries: EquivalentQuery[],
  log: (msg: string) => void,
): Promise<void> {
  const failures = queries.filter((q) => q.error);
  if (failures.length === 0) return;

  log(`[Fase 6] Neo4j: ${failures.length} consultas equivalentes fallaron; reparando con Gemini…`);
  const repairPrompt = `You are a Neo4j expert. These Cypher equivalent queries failed against the loaded graph.

RULES:
- In aggregations, RETURN only grouping keys and aggregates; carry grouping variables with WITH, e.g.:
  MATCH (c:Categoria) OPTIONAL MATCH (p)-[:PERTENECE_A]->(c) WITH c, COUNT(p) AS productos RETURN c.nombre, productos
- Keep the same labels and relationship types used by the graph:
  nodos: ${JSON.stringify((plan.nodos ?? []).slice(0, 6))}
  relaciones: ${JSON.stringify((plan.relaciones ?? []).slice(0, 6))}
- Return ONLY a JSON object: { "reparaciones": [ { "sql_original": "...", "cypher": "<corrected query>" } ] }

Failures:
${failures.map((q) => `- SQL: ${q.sqlOriginal}\n  Cypher: ${q.targetQuery}\n  Error: ${q.error}`).join("\n")}`;

  try {
    const repair = await generateJson<RepairPlan>(ai, repairPrompt, { phaseTag: "[Fase 6] Neo4j", log });
    let fixed = 0;
    await withNeo4j(async (driver) => {
      const session = driver.session();
      try {
        for (const item of repair.reparaciones ?? []) {
          const target = queries.find((q) => q.sqlOriginal === item.sql_original && q.error);
          if (!target || !item.cypher) continue;
          try {
            const result = await session.run(item.cypher);
            const records = result.records.map((r) => r.toObject());
            target.targetQuery = item.cypher;
            target.results = JSON.parse(JSON.stringify(records)) as Record<string, SqlValue>[];
            delete target.error;
            fixed += 1;
          } catch (err) {
            target.error = (err as Error).message;
          }
        }
      } finally {
        await session.close();
      }
    });
    log(`[Fase 6] Neo4j: reparación completada (${fixed}/${failures.length}).`);
  } catch (err) {
    log(`[Fase 6] Neo4j: la reparación no pudo generarse (${(err as Error).message.slice(0, 120)}).`);
  }
}
