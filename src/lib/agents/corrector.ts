import type { GoogleGenAI } from "@google/genai";
import { isProcedureOrFunction, isSandboxRedirect, splitStatements } from "@/lib/detection/splitter";
import { generateText } from "@/lib/gemini/client";
import { extractCodeBlock } from "@/lib/gemini/extract";
import { validateInMysql } from "@/lib/db/mysql";
import { validateInPostgres } from "@/lib/db/postgres";
import type { Dialect } from "@/types/pipeline";

const MAX_ATTEMPTS = 3;

export interface CorrectionOutcome {
  sql: string;
  wasCorrected: boolean;
  staticHint: string | null;
  attempts: number;
  firstError?: string;
}

/** Informational-only static sanity check (node-sql-parser is weaker than sqlglot). */
async function staticHint(sql: string, dialect: Dialect): Promise<string | null> {
  const { Parser } = await import("node-sql-parser");
  const parser = new Parser();
  for (const statement of splitStatements(sql, dialect)) {
    if (isProcedureOrFunction(statement)) continue;
    try {
      parser.astify(statement, { database: dialect === "mysql" ? "MySQL" : "PostgreSQL" });
    } catch (err) {
      return `[static] ${(err as Error).message}`;
    }
  }
  return null;
}

export async function validateInDocker(sql: string, dialect: Dialect): Promise<{ ok: boolean; error?: string }> {
  const statements = splitStatements(sql, dialect).filter((s) => !isSandboxRedirect(s, dialect));
  if (statements.length === 0) return { ok: false, error: "The script is empty." };
  return dialect === "postgres" ? validateInPostgres(statements) : validateInMysql(statements);
}

/**
 * Phase 1: validates against the real engine; if it fails, Gemini repairs the
 * script in an iterative loop fed with the actual engine error, up to 3 attempts.
 */
export async function correctScript(
  ai: GoogleGenAI,
  originalSql: string,
  dialect: Dialect,
  log: (msg: string) => void,
): Promise<CorrectionOutcome> {
  const hint = await staticHint(originalSql, dialect);
  if (hint) log(`[Fase 1] Static check flagged: ${hint}`);
  else log("[Fase 1] Static check passed for every statement.");

  const { ok, error } = await validateInDocker(originalSql, dialect);
  const firstError = error ?? undefined;
  if (ok) {    log(`[Fase 1] Script is valid in the ${dialect.toUpperCase()} Docker engine.`);
    return { sql: originalSql.trim(), wasCorrected: false, staticHint: hint, attempts: 0, firstError };
  }

  log(`[Fase 1] Engine error: ${error}`);
  log("[Fase 1] Sending the error to the Gemini corrector agent...");

  let currentSql = originalSql;
  let lastError = error ?? "";

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const prompt = `You are a senior DBA expert in ${dialect.toUpperCase()}.
Fix the following SQL script (tables, foreign keys, stored procedures and queries) so it runs without errors in ${dialect.toUpperCase()}.
If it is MySQL with stored procedures, use DELIMITER // before CREATE PROCEDURE and DELIMITER ; after.
If it is PostgreSQL with procedures/functions, use $$ ... $$ blocks and LANGUAGE plpgsql.
Return ONLY the corrected SQL code, no explanations.

Reported error:
${lastError}

SQL script:
\`\`\`sql
${currentSql}
\`\`\``;

    const candidate = extractCodeBlock(await generateText(ai, prompt, { phaseTag: "[Fase 1]", log }));

    const dockerResult = await validateInDocker(candidate, dialect);
    if (dockerResult.ok) {
      log(`[Fase 1] Script corrected and verified in Docker (attempt ${attempt}).`);
      return { sql: candidate, wasCorrected: true, staticHint: hint, attempts: attempt, firstError };
    }

    currentSql = candidate;
    lastError = dockerResult.error ?? "";
    log(`[Fase 1] Retry ${attempt}/${MAX_ATTEMPTS} failed in Docker: ${dockerResult.error}`);
  }

  throw new Error(`Could not correct the script after ${MAX_ATTEMPTS} attempts. Last error: ${lastError}`);
}
