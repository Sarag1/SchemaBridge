import { describe, expect, it } from "vitest";
import { extractCodeBlock, extractJson } from "@/lib/gemini/extract";

describe("extractCodeBlock", () => {
  it("extracts a fenced sql block", () => {
    const text = "Here is the fix:\n```sql\nCREATE TABLE t (id INT);\n```\nDone.";
    expect(extractCodeBlock(text, "sql")).toBe("CREATE TABLE t (id INT);");
  });

  it("returns the raw text when there is no fence", () => {
    expect(extractCodeBlock("CREATE TABLE t (id INT);")).toBe("CREATE TABLE t (id INT);");
  });

  it("prefers the fence matching the requested language over a prose fence", () => {
    const text = "Explanation:\n```text\nhello\n```\nHere you go:\n```sql\nSELECT 1;\n```";
    expect(extractCodeBlock(text, "sql")).toBe("SELECT 1;");
  });

  it("accepts dialect fence tags when sql is requested", () => {
    const text = "```postgresql\nSELECT 1;\n```";
    expect(extractCodeBlock(text, "sql")).toBe("SELECT 1;");
  });

  it("falls back to the first fence when no language is requested", () => {
    const text = "```text\nhello\n```\n```sql\nSELECT 1;\n```";
    expect(extractCodeBlock(text)).toBe("hello");
  });
});

describe("extractJson", () => {
  it("parses a fenced json block", () => {
    const text = '```json\n{"justification": "embed 1:N"}\n```';
    expect(extractJson<{ justification: string }>(text).justification).toBe("embed 1:N");
  });

  it("parses raw json", () => {
    expect(extractJson<{ n: number }>('{"n": 3}').n).toBe(3);
  });

  it("parses json surrounded by prose", () => {
    const text = 'Sure! Here is the plan:\n{"colecciones": {}} as requested.';
    expect(extractJson<{ colecciones: Record<string, never> }>(text)).toEqual({ colecciones: {} });
  });

  it("throws on garbage", () => {
    expect(() => extractJson("no json here at all")).toThrow(/not valid JSON/);
  });
});
