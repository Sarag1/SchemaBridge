/** Extracts the first fenced code block from a Gemini response, or the whole text. */
export function extractCodeBlock(text: string, language?: string): string {
  const lang = language ? `(?:${language})?` : "(?:\\w+)?";
  const match = new RegExp(`\`\`\`${lang}\\s*([\\s\\S]*?)\`\`\``, "i").exec(text);
  return match ? match[1].trim() : text.trim();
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
