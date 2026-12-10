import type { SchemaInfo } from "@/types/pipeline";

/**
 * Deterministic topological order over the FK graph read from
 * information_schema: parent tables always come before child tables.
 * Independent tables keep their catalog order. Throws on cycles.
 */
export function topologicalTableOrder(schema: SchemaInfo): string[] {
  const tables = Object.keys(schema.tables);

  const dependents = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const table of tables) {
    dependents.set(table, []);
    inDegree.set(table, 0);
  }

  for (const rel of schema.relations) {
    if (!inDegree.has(rel.fromTable) || !inDegree.has(rel.toTable)) continue;
    if (rel.fromTable === rel.toTable) continue;
    dependents.get(rel.toTable)!.push(rel.fromTable);
    inDegree.set(rel.fromTable, (inDegree.get(rel.fromTable) ?? 0) + 1);
  }

  const queue = tables.filter((t) => (inDegree.get(t) ?? 0) === 0);
  const order: string[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    order.push(current);
    for (const child of dependents.get(current)!) {
      const remaining = (inDegree.get(child) ?? 0) - 1;
      inDegree.set(child, remaining);
      if (remaining === 0) queue.push(child);
    }
  }

  if (order.length !== tables.length) {
    const cyclic = tables.filter((t) => !order.includes(t));
    throw new Error(`Cyclic foreign key graph among tables: ${cyclic.join(", ")}`);
  }

  return order;
}
