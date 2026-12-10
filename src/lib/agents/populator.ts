import type { GoogleGenAI } from "@google/genai";
import { clearMysqlTables, countMysqlRows, executeMysqlTransaction, fetchMysqlData } from "@/lib/db/mysql";
import { clearPostgresTables, countPostgresRows, executePostgres, fetchPostgresData } from "@/lib/db/postgres";
import { splitStatements } from "@/lib/detection/splitter";
import { generateText } from "@/lib/gemini/client";
import { extractCodeBlock } from "@/lib/gemini/extract";
import { topologicalTableOrder } from "@/lib/schema/toposort";
import type { Dialect, SchemaInfo, SqlValue } from "@/types/pipeline";

const MAX_ATTEMPTS = 3;

export interface PopulationResult {
  data: Record<string, Record<string, SqlValue>[]>;
  order: string[];
  counts: Record<string, number>;
}

/**
 * Phase 3: the insertion order is the deterministic topological order computed
 * from the real FK graph; Gemini only fills values. Constraint violations feed
 * the retry loop. Ends verifying the exact row count per table: retries clear
 * the tables first so the second attempt starts from a deterministic zero.
 */
export async function populateTables(
  ai: GoogleGenAI,
  schema: SchemaInfo,
  dialect: Dialect,
  recordsPerTable: number,
  log: (msg: string) => void,
): Promise<PopulationResult> {
  const order = topologicalTableOrder(schema);
  log(`[Fase 3] Insertion order (topological): ${order.join(" -> ")}`);
  const counts: Record<string, number> = {};

  const countRows = (table: string) =>
    dialect === "postgres" ? countPostgresRows(table) : countMysqlRows(table);

  let lastError = "";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (attempt > 1) {
      if (dialect === "postgres") await clearPostgresTables(order);
      else await clearMysqlTables(order);
      log("[Fase 3] Tables cleared before the retry: the exact-count contract restarts from zero rows.");
    }

    const currentCounts: Record<string, number> = {};
    for (const table of order) {
      currentCounts[table] = await countRows(table);
    }

    const prompt = `You are a data engineer expert in ${dialect.toUpperCase()}.
Generate INSERT statements so that EVERY table of the schema ends with EXACTLY ${recordsPerTable} rows.

STRICT RULES:
1. Follow EXACTLY this insertion order (parents first): ${order.join(", ")}.
2. Use explicit ids 1..${recordsPerTable} to guarantee referential integrity.
3. Respect NOT NULL, UNIQUE, CHECK and FOREIGN KEY constraints.
4. Current row counts per table: ${JSON.stringify(currentCounts)}.
   If a table already has rows, insert ONLY the missing rows (up to exactly ${recordsPerTable} in total) with ids that do not collide.
5. Return ONLY valid ${dialect.toUpperCase()} INSERT statements, no explanations.

Schema:
${JSON.stringify(schema, null, 2)}

${lastError ? `Previous error (fix it): ${lastError}` : ""}`;

    const sql = extractCodeBlock(
      await generateText(ai, prompt, { phaseTag: "[Fase 3]", log }),
      "sql",
    );
    try {
      const statements = splitStatements(sql, dialect);
      if (dialect === "postgres") await executePostgres(statements);
      else await executeMysqlTransaction(statements);

      for (const table of order) {
        const count = await countRows(table);
        counts[table] = count;
        if (count !== recordsPerTable) {
          throw new Error(
            `Table "${table}" has ${count} rows but exactly ${recordsPerTable} were required.`,
          );
        }
      }
      log(`[Fase 3] Exactly ${recordsPerTable} rows/table inserted in ${dialect.toUpperCase()} (attempt ${attempt}).`);
      break;
    } catch (err) {
      lastError = (err as Error).message;
      log(`[Fase 3] Retry ${attempt}/${MAX_ATTEMPTS}: ${lastError}`);
      if (attempt === MAX_ATTEMPTS) {
        throw new Error(`Could not populate the SQL engine after ${MAX_ATTEMPTS} attempts: ${lastError}`);
      }
    }
  }

  const data =
    dialect === "postgres" ? await fetchPostgresData(order) : await fetchMysqlData(order);
  log(`[Fase 3] Real data extracted from ${order.length} tables for the NoSQL migrations.`);
  return { data, order, counts };
}
