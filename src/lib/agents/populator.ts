import type { GoogleGenAI } from "@google/genai";
import { countMysqlRows, executeMysql, fetchMysqlData } from "@/lib/db/mysql";
import { countPostgresRows, executePostgres, fetchPostgresData } from "@/lib/db/postgres";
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
 * the retry loop. Ends verifying the exact row count per table.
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

  let lastError = "";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const prompt = `You are a data engineer expert in ${dialect.toUpperCase()}.
Generate INSERT statements to populate EVERY table of the schema with exactly ${recordsPerTable} realistic rows per table.

STRICT RULES:
1. Follow EXACTLY this insertion order (parents first): ${order.join(", ")}.
2. Use explicit ids 1..${recordsPerTable} to guarantee referential integrity.
3. Respect NOT NULL, UNIQUE, CHECK and FOREIGN KEY constraints.
4. If the script already inserted rows, do not duplicate primary keys.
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
      else await executeMysql(statements);

      for (const table of order) {
        const count = dialect === "postgres" ? await countPostgresRows(table) : await countMysqlRows(table);
        counts[table] = count;
        if (count < recordsPerTable) {
          throw new Error(`Table "${table}" has ${count} rows but at least ${recordsPerTable} were required.`);
        }
      }
      log(`[Fase 3] ${recordsPerTable} rows/table inserted in ${dialect.toUpperCase()} (attempt ${attempt}).`);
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
