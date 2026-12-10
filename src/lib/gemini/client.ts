import { Client } from "pg";
import mysql from "mysql2/promise";
import { GoogleGenAI } from "@google/genai";
import { GEMINI_MODEL, SQL_CONFIG } from "@/lib/detection/patterns";
import type { Dialect } from "@/types/pipeline";

export type LogFn = (message: string) => void;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is missing: copy .env.example to .env and set your key.");
  }
  return new GoogleGenAI({ apiKey });
}

export async function generateText(ai: GoogleGenAI, prompt: string, json = false): Promise<string> {
  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: prompt,
    config: json ? { responseMimeType: "application/json" } : undefined,
  });
  return response.text ?? "";
}

export async function generateJson<T>(ai: GoogleGenAI, prompt: string): Promise<T> {
  const text = await generateText(ai, prompt, true);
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
