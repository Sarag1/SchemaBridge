interface Fence {
  lang: string;
  body: string;
}

const FENCE_RE = /```([A-Za-z0-9_+-]*)[^\n]*\n([\s\S]*?)```/g;

function findFences(text: string): Fence[] {
  const fences: Fence[] = [];
  for (const m of text.matchAll(FENCE_RE)) {
    fences.push({ lang: m[1] ?? "", body: m[2] ?? "" });
  }
  return fences;
}

const LANGUAGE_ALIASES: Record<string, string[]> = {
  sql: ["sql", "mysql", "mariadb", "postgres", "postgresql", "pgsql", "sqlite", "tsql"],
  json: ["json"],
  text: ["text", "txt", "plain"],
  cypher: ["cypher"],
  cql: ["cql"],
};

/**
 * Extracts a fenced code block from a Gemini response. When several fences are
 * present, the first one whose language tag matches is preferred, so a prose
 * fence (e.g. ```text) cannot shadow the actual SQL block.
 */
export function extractCodeBlock(text: string, language?: string): string {
  const fences = findFences(text);
  if (fences.length === 0) return text.trim();
  if (!language) return fences[0].body.trim();
  const wanted = language.toLowerCase();
  const accepted = LANGUAGE_ALIASES[wanted] ?? [wanted];
  const hit = fences.find((f) => accepted.includes(f.lang.toLowerCase()));
  return hit ? hit.body.trim() : text.trim();
}

/** Parses a JSON payload from a Gemini response (raw or fenced in a code block). */
export function extractJson<T>(text: string): T {
  const candidates = [text.trim()];
  const match = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (match) candidates.unshift(match[1].trim());

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      const start = candidate.indexOf("{");
      const end = candidate.lastIndexOf("}");
      if (start !== -1 && end > start) {
        try {
          return JSON.parse(candidate.slice(start, end + 1)) as T;
        } catch {
          // try next candidate
        }
      }
    }
  }
  throw new Error("Gemini response is not valid JSON.");
}
