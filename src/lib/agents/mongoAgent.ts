import type { GoogleGenAI } from "@google/genai";
import type { Document } from "mongodb";
import { withMongo } from "@/lib/db/mongo";
import { generateJson } from "@/lib/gemini/client";
import type { EquivalentQuery, MongoMigration, SchemaInfo, SqlValue } from "@/types/pipeline";

interface MongoPlan {
  justificacion_modelado: string;
  colecciones: Record<string, Document[]>;
  consultas_equivalentes: { sql_original: string; coleccion: string; pipeline: Document[] }[];
}

/** Phase 4: document modeling (embed strong 1:N, reference N:M) + equivalent queries. */
export async function migrateToMongo(
  ai: GoogleGenAI,
  schema: SchemaInfo,
  data: Record<string, Record<string, SqlValue>[]>,
  sqlQueries: string[],
  log: (msg: string) => void,
): Promise<MongoMigration> {
  const prompt = `You are a MongoDB architect.
1. Design MongoDB collections from the SQL schema and real data: embed strong 1:N relations as subdocuments and keep N:M or independent entities as separate referenced collections.
2. Translate each SQL query below into an equivalent MongoDB aggregation pipeline over one collection.

Return ONLY a JSON object with this exact structure:
{
  "justificacion_modelado": "explicación breve EN ESPAÑOL de qué se embebió y qué se referenció",
  "colecciones": { "collection_name": [ { ...documents... } ] },
  "consultas_equivalentes": [
    { "sql_original": "...", "coleccion": "collection_name", "pipeline": [ { "$match": {} } ] }
  ]
}

SQL schema:
${JSON.stringify(schema, null, 2)}

Real data:
${JSON.stringify(data, null, 2)}

SQL queries to translate:
${JSON.stringify(sqlQueries, null, 2)}`;

  const plan = await generateJson<MongoPlan>(ai, prompt, { phaseTag: "[Fase 4] MongoDB", log });

  const collectionCounts: Record<string, number> = {};
  await withMongo(async (db) => {
    await db.dropDatabase();
    for (const [name, documents] of Object.entries(plan.colecciones ?? {})) {
      const collection = db.collection(name);
      await collection.drop().catch(() => undefined);
      if (Array.isArray(documents) && documents.length > 0) {
        await collection.insertMany(documents);
      }
      collectionCounts[name] = Array.isArray(documents) ? documents.length : 0;
    }
  });

  const queries: EquivalentQuery[] = [];
  await withMongo(async (db) => {
    for (const item of plan.consultas_equivalentes ?? []) {
      const targetQuery = `db.${item.coleccion}.aggregate(${JSON.stringify(item.pipeline)})`;
      try {
        const docs = await db.collection(item.coleccion).aggregate(item.pipeline).toArray();
        queries.push({
          sqlOriginal: item.sql_original,
          targetQuery,
          results: JSON.parse(JSON.stringify(docs)) as Record<string, SqlValue>[],
        });
      } catch (err) {
        queries.push({ sqlOriginal: item.sql_original, targetQuery, results: [], error: (err as Error).message });
      }
    }
  });

  await repairFailedMongoQueries(ai, plan, queries, log);

  log(
    `[Fase 4 MongoDB] ${Object.keys(collectionCounts).length} collections created, ` +
    `${queries.length} equivalent queries executed.`,
  );

  return {
    justification: plan.justificacion_modelado ?? "",
    collections: collectionCounts,
    queries,
  };
}

interface MongoRepairPlan {
  reparaciones: { sql_original: string; coleccion: string; pipeline: Document[] }[];
}

/** One targeted Gemini repair pass for aggregation pipelines that failed to execute. */
async function repairFailedMongoQueries(
  ai: GoogleGenAI,
  plan: MongoPlan,
  queries: EquivalentQuery[],
  log: (msg: string) => void,
): Promise<void> {
  const failures = queries.filter((q) => q.error);
  if (failures.length === 0) return;

  log(`[Fase 4] MongoDB: ${failures.length} pipelines fallaron; reparando con Gemini…`);
  const repairPrompt = `You are a MongoDB expert. These aggregation pipelines failed when executed.

RULES:
- The pipeline must be a valid MongoDB aggregation over ONE existing collection.
- Collections available: ${JSON.stringify(Object.keys(plan.colecciones ?? {}))}.
- Return ONLY a JSON object: { "reparaciones": [ { "sql_original": "...", "coleccion": "name", "pipeline": [ ...stages... ] } ] }

Failures:
${failures.map((q) => `- SQL: ${q.sqlOriginal}\n  Pipeline: ${q.targetQuery}\n  Error: ${q.error}`).join("\n")}`;

  try {
    const repair = await generateJson<MongoRepairPlan>(ai, repairPrompt, { phaseTag: "[Fase 4] MongoDB", log });
    let fixed = 0;
    await withMongo(async (db) => {
      for (const item of repair.reparaciones ?? []) {
        const target = queries.find((q) => q.sqlOriginal === item.sql_original && q.error);
        if (!target || !Array.isArray(item.pipeline) || item.pipeline.length === 0) continue;
        try {
          const docs = await db.collection(item.coleccion).aggregate(item.pipeline).toArray();
          target.targetQuery = `db.${item.coleccion}.aggregate(${JSON.stringify(item.pipeline)})`;
          target.results = JSON.parse(JSON.stringify(docs)) as Record<string, SqlValue>[];
          delete target.error;
          fixed += 1;
        } catch (err) {
          target.error = (err as Error).message;
        }
      }
    });
    log(`[Fase 4] MongoDB: reparación completada (${fixed}/${failures.length}).`);
  } catch (err) {
    log(`[Fase 4] MongoDB: la reparación no pudo generarse (${(err as Error).message.slice(0, 120)}).`);
  }
}
