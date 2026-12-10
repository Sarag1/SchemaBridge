import { Client } from "pg";
import mysql from "mysql2/promise";
import { GoogleGenAI } from "@google/genai";
import { GEMINI_MODEL, SQL_CONFIG } from "@/lib/detection/patterns";
import type { Dialect } from "@/types/pipeline";

export type LogFn = (message: string) => void;

/** Escalating backoff for transient Gemini errors (service under demand, rate limits). */
const GEMINI_RETRY_DELAYS_MS = [2_000, 6_000, 12_000];

export function isTransientGeminiError(message: string): boolean {
  return /503|UNAVAILABLE|high demand|overloaded|429|RESOURCE_EXHAUSTED|500|INTERNAL\b|502|BAD_GATEWAY|ECONNRESET|ETIMEDOUT|fetch failed|network/i.test(
    message,
  );
}

function shortError(message: string): string {
  const code = /\b(\d{3})\b/.exec(message)?.[1];
  const status = /\b(UNAVAILABLE|RESOURCE_EXHAUSTED|BAD_GATEWAY)\b/.exec(message)?.[1];
  return code ?? status ?? "error transitorio";
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is missing: copy .env.example to .env and set your key.");
  }
  return new GoogleGenAI({ apiKey });
}

export interface GenerateOptions {
  json?: boolean;
  phaseTag?: string;
  log?: LogFn;
}

export async function generateText(
  ai: GoogleGenAI,
  prompt: string,
  opts: GenerateOptions = {},
): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= GEMINI_RETRY_DELAYS_MS.length; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          ...(opts.json ? { responseMimeType: "application/json" } : {}),
          httpOptions: { timeout: 90_000 },
        },
      });
      return response.text ?? "";
    } catch (err) {
      lastError = err;
      const message = String((err as Error)?.message ?? err);
      if (attempt === GEMINI_RETRY_DELAYS_MS.length || !isTransientGeminiError(message)) {
        throw err;
      }
      const delay = GEMINI_RETRY_DELAYS_MS[attempt];
      opts.log?.(
        `${opts.phaseTag ?? ""} Gemini saturado (${shortError(message)}); reintento en ${Math.round(delay / 1000)} s — intento ${attempt + 1} de ${GEMINI_RETRY_DELAYS_MS.length}`.trim(),
      );
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

export async function generateJson<T>(
  ai: GoogleGenAI,
  prompt: string,
  opts: GenerateOptions = {},
): Promise<T> {
  const text = await generateText(ai, prompt, { ...opts, json: true });
  const { extractJson } = await import("@/lib/gemini/extract");
  return extractJson<T>(text);
}

/** Quick connectivity probe so the pipeline fails with a clear message if Docker is down. */
export async function assertSqlEngineUp(dialect: Dialect): Promise<void> {
  const cfg = SQL_CONFIG[dialect];
  const hint = 'Run "docker compose up -d --wait" first.';
  if (dialect === "postgres") {
    const probe = new Client({
      host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, database: cfg.database,
      connectionTimeoutMillis: 3000,
    });
    try {
      await probe.connect();
    } catch (err) {
      throw new Error(`Cannot reach PostgreSQL on ${cfg.host}:${cfg.port}. ${hint} Detail: ${(err as Error).message}`);
    } finally {
      await probe.end();
    }
    return;
  }

  let conn: mysql.Connection | null = null;
  try {
    conn = await mysql.createConnection({
      host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password,
      connectTimeout: 3000,
      allowPublicKeyRetrieval: true,
    });
  } catch (err) {
    throw new Error(`Cannot reach MySQL on ${cfg.host}:${cfg.port}. ${hint} Detail: ${(err as Error).message}`);
  } finally {
    await conn?.end();
  }
}
