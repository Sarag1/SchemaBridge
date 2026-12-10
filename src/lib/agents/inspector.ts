import { executeMysql, inspectMysql, resetMysql } from "@/lib/db/mysql";
import { executePostgres, inspectPostgres, resetPostgres } from "@/lib/db/postgres";
import { isQueryOrCall, isSandboxRedirect, splitStatements } from "@/lib/detection/splitter";
import type { Dialect, SchemaInfo } from "@/types/pipeline";

export interface MaterializationResult {
  schema: SchemaInfo;
  userQueries: string[];
}

/** Phase 2: apply DDL/procedures on a clean sandbox and read the real catalog. */
export async function materializeAndInspect(
  correctedSql: string,
  dialect: Dialect,
  log: (msg: string) => void,
): Promise<MaterializationResult> {
  const statements = splitStatements(correctedSql, dialect);
  const userQueries = statements.filter((s) => isQueryOrCall(s));
  const redirected = statements.filter((s) => isSandboxRedirect(s, dialect));
  const ddlStatements = statements.filter((s) => !isQueryOrCall(s) && !isSandboxRedirect(s, dialect));

  if (redirected.length > 0) {
    log(
      `[Fase 2] ${redirected.length} statement(s) ignored (USE / CREATE / DROP DATABASE): ` +
      `every object is created inside the sandbox database.`,
    );
  }

  if (dialect === "postgres") {
    await resetPostgres();
    await executePostgres(ddlStatements);
  } else {
    await resetMysql();
    await executeMysql(ddlStatements);
  }
  log(`[Fase 2] ${ddlStatements.length} DDL/procedure statements applied in ${dialect.toUpperCase()}.`);
  log(`[Fase 2] Queries/CALL detected in the script: ${userQueries.length}`);

  const schema = dialect === "postgres" ? await inspectPostgres() : await inspectMysql();
  log(
    `[Fase 2] Catalog inspection: ${Object.keys(schema.tables).length} tables | ` +
    `${schema.relations.length} FKs | ${schema.routines.length} routines.`,
  );

  if (Object.keys(schema.tables).length === 0) {
    throw new Error("No tables were created: the script does not contain valid CREATE TABLE statements.");
  }

  return { schema, userQueries };
}
