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
