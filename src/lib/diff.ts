export interface DiffOp {
  type: "same" | "add" | "remove";
  text: string;
}

/**
 * Line diff between two SQL scripts (LCS based). Scripts in this app are
 * small (tens of lines), so the quadratic DP table is fine.
 */
export function diffLines(a: string, b: string): DiffOp[] {
  const aLines = a.split("\n");
  const bLines = b.split("\n");
  const n = aLines.length;
  const m = bLines.length;

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = aLines[i] === bLines[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (aLines[i] === bLines[j]) {
      ops.push({ type: "same", text: aLines[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: "remove", text: aLines[i] });
      i += 1;
    } else {
      ops.push({ type: "add", text: bLines[j] });
      j += 1;
    }
  }
  while (i < n) ops.push({ type: "remove", text: aLines[i++] });
  while (j < m) ops.push({ type: "add", text: bLines[j++] });

  return ops;
}

export function countChanges(ops: DiffOp[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const op of ops) {
    if (op.type === "add") added += 1;
    if (op.type === "remove") removed += 1;
  }
  return { added, removed };
}
