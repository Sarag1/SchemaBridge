/** Strips comments and string literals so dialect detection only sees structural SQL. */
export function cleanSqlForDetection(sql: string): string {
  let clean = sql.replace(/\/\*[\s\S]*?\*\//g, " ");
  clean = clean.replace(/(?:--|#)[^\n]*/g, " ");
  clean = clean.replace(/'(?:''|[^'])*'/g, "''");
  return clean;
}
