/** Quotes a table/column identifier so interpolated queries survive reserved
 * words (order, group) and mixed-case names (Pedidos) in both engines. */
export function quoteIdent(dialect: "mysql" | "postgres", name: string): string {
  return dialect === "postgres" ? `"${name.replace(/"/g, '""')}"` : `\`${name.replace(/`/g, "``")}\``;
}
