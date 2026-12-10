/** Strips comments and string literals so dialect detection only sees structural SQL.
 * Literals are emptied first so dialect keywords inside them cannot fool the
 * detector, and comment markers inside literals cannot cut the cleaning short. */
export function cleanSqlForDetection(sql: string): string {
  let clean = sql.replace(/'(?:''|\\'|[^'])*'/g, "''");
  clean = clean.replace(/\/\*[\s\S]*?\*\//g, " ");
  clean = clean.replace(/(?:--|#)[^\n]*/g, " ");
  return clean;
}
