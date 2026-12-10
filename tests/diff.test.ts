import { describe, expect, it } from "vitest";
import { countChanges, diffLines } from "@/lib/diff";

describe("diffLines", () => {
  it("marks identical scripts as unchanged", () => {
    const ops = diffLines("SELECT 1;\nSELECT 2;", "SELECT 1;\nSELECT 2;");
    expect(ops.every((op) => op.type === "same")).toBe(true);
  });

  it("detects a single corrected line", () => {
    const original = "CREATE TABLE t (\n  id INT\n  name TEXT\n);";
    const corrected = "CREATE TABLE t (\n  id INT,\n  name TEXT\n);";
    const ops = diffLines(original, corrected);
    const changes = countChanges(ops);
    expect(changes).toEqual({ added: 1, removed: 1 });
    expect(ops.some((op) => op.type === "remove" && op.text === "  id INT")).toBe(true);
    expect(ops.some((op) => op.type === "add" && op.text === "  id INT,")).toBe(true);
  });

  it("keeps context lines between changes", () => {
    const ops = diffLines("a\nb\nc", "a\nx\nc");
    expect(ops[0]).toEqual({ type: "same", text: "a" });
    expect(ops[1]).toEqual({ type: "remove", text: "b" });
    expect(ops[2]).toEqual({ type: "add", text: "x" });
    expect(ops[3]).toEqual({ type: "same", text: "c" });
  });

  it("handles a fully rewritten script", () => {
    const ops = diffLines("one\ntwo", "three\nfour");
    expect(countChanges(ops)).toEqual({ added: 2, removed: 2 });
  });
});
