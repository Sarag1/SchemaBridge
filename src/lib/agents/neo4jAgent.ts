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
