import mysql from "mysql2/promise";
import { SQL_CONFIG } from "@/lib/detection/patterns";
import { quoteIdent } from "@/lib/db/ident";
import type { QueryResult, SchemaInfo, SqlValue } from "@/types/pipeline";

const CFG = SQL_CONFIG.mysql;

function connect(multipleStatements = true): Promise<mysql.Connection> {
  return mysql.createConnection({
    host: CFG.host,
    port: CFG.port,
    user: CFG.user,
    password: CFG.password,
    database: CFG.database,
    multipleStatements,
    allowPublicKeyRetrieval: true,
    // DATE/DATETIME/TIMESTAMP stay as strings: converting them to local-time
    // Dates shifts the value by the machine timezone when serialized.
    dateStrings: true,
  });
}

async function withConnection<T>(fn: (conn: mysql.Connection) => Promise<T>, multipleStatements = true): Promise<T> {
  const conn = await connect(multipleStatements);
  try {
    return await fn(conn);
  } finally {
    await conn.end();
  }
}

const CHECK_DB = "sandbox_check";

/** MySQL DDL commits implicitly, so validation runs in a throwaway database. */
export async function validateInMysql(statements: string[]): Promise<{ ok: boolean; error?: string }> {
  try {
    return await withConnection(async (conn) => {
      try {
        await conn.query(`DROP DATABASE IF EXISTS ${CHECK_DB};`);
        await conn.query(`CREATE DATABASE ${CHECK_DB};`);
        await conn.query(`USE ${CHECK_DB};`);
        for (const stmt of statements) {
          await conn.query(stmt);
        }
        return { ok: true };
      } catch (err) {
        return { ok: false, error: `[MySQL Docker] ${(err as Error).message}` };
      } finally {
        await conn.query(`DROP DATABASE IF EXISTS ${CHECK_DB};`).catch(() => undefined);
      }
    });
  } catch (err) {
    return { ok: false, error: `[MySQL Docker] ${(err as Error).message}` };
  }
}

export async function resetMysql(): Promise<void> {
  await withConnection(async (conn) => {
    const db = CFG.database;
    await conn.query(`DROP DATABASE IF EXISTS ${db};`);
    await conn.query(`CREATE DATABASE ${db};`);
  });
}

export async function executeMysql(statements: string[]): Promise<void> {
  await withConnection(async (conn) => {
    await conn.query(`USE ${CFG.database};`);
    for (const stmt of statements) {
      await conn.query(stmt);
    }
  });
}

/** DML variant: a failed attempt leaves no rows behind, like the Postgres path. */
export async function executeMysqlTransaction(statements: string[]): Promise<void> {
  await withConnection(async (conn) => {
    await conn.query(`USE ${CFG.database};`);
    await conn.beginTransaction();
    try {
      for (const stmt of statements) {
        await conn.query(stmt);
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback().catch(() => undefined);
      throw err;
    }
  });
}

export async function inspectMysql(): Promise<SchemaInfo> {
  return withConnection(async (conn) => {
    const schema: SchemaInfo = { tables: {}, relations: [], routines: [] };
    const db = CFG.database;

    const [columns] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT c.TABLE_NAME AS table_name, c.COLUMN_NAME AS column_name, c.DATA_TYPE AS data_type,
              c.IS_NULLABLE AS is_nullable, c.COLUMN_KEY AS column_key
       FROM information_schema.COLUMNS c
       JOIN information_schema.TABLES t
         ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME
        AND t.TABLE_TYPE = 'BASE TABLE'
       WHERE c.TABLE_SCHEMA = ?
       ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION;`,
      [db],
    );
    for (const row of columns) {
      const table = schema.tables[String(row.table_name)] ?? { columns: [], primaryKeys: [] };
      table.columns.push({
        name: String(row.column_name),
        type: String(row.data_type),
        nullable: row.is_nullable === "YES",
      });
      if (row.column_key === "PRI") {
        table.primaryKeys.push(String(row.column_name));
      }
      schema.tables[String(row.table_name)] = table;
    }

    const [fks] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT TABLE_NAME AS from_table, COLUMN_NAME AS from_column,
              REFERENCED_TABLE_NAME AS to_table, REFERENCED_COLUMN_NAME AS to_column
       FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL;`,
      [db],
    );
    schema.relations = fks.map((r) => ({
      fromTable: String(r.from_table), fromColumn: String(r.from_column),
      toTable: String(r.to_table), toColumn: String(r.to_column),
    }));

    const [routines] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT ROUTINE_NAME AS name, ROUTINE_TYPE AS type
       FROM information_schema.ROUTINES
       WHERE ROUTINE_SCHEMA = ?;`,
      [db],
    );
    schema.routines = routines.map((r) => ({ name: String(r.name), type: String(r.type) }));

    return schema;
  });
}

export async function runMysqlQueries(queries: string[]): Promise<QueryResult[]> {
  return withConnection(async (conn) => {
    await conn.query(`USE ${CFG.database};`);
    const results: QueryResult[] = [];
    for (const query of queries) {
      try {
        const [rows] = await conn.query(query);
        results.push({ query, rows: (rows as mysql.RowDataPacket[]) as Record<string, SqlValue>[] });
      } catch (err) {
        results.push({ query, rows: [], error: (err as Error).message });
      }
    }
    return results;
  });
}

export async function fetchMysqlData(tables: string[]): Promise<Record<string, Record<string, SqlValue>[]>> {
  return withConnection(async (conn) => {
    await conn.query(`USE ${CFG.database};`);
    const data: Record<string, Record<string, SqlValue>[]> = {};
    for (const table of tables) {
      const [rows] = await conn.query(`SELECT * FROM ${quoteIdent("mysql", table)};`);
      data[table] = (rows as mysql.RowDataPacket[]).map((row) => {
        const clean: Record<string, SqlValue> = {};
        for (const [key, value] of Object.entries(row)) {
          clean[key] = value instanceof Date ? value.toISOString().slice(0, 19).replace("T", " ") : (value as SqlValue);
        }
        return clean;
      });
    }
    return data;
  });
}

export async function countMysqlRows(table: string): Promise<number> {
  return withConnection(async (conn) => {
    await conn.query(`USE ${CFG.database};`);
    const [rows] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT COUNT(*) AS n FROM ${quoteIdent("mysql", table)};`,
    );
    return Number(rows[0]?.n ?? 0);
  });
}

/** Empties every table so a population retry starts from exact zero rows.
 * FK checks are suspended because tables are cleared in bulk. */
export async function clearMysqlTables(tables: string[]): Promise<void> {
  if (tables.length === 0) return;
  await withConnection(async (conn) => {
    await conn.query(`USE ${CFG.database};`);
    await conn.query("SET FOREIGN_KEY_CHECKS = 0;");
    try {
      for (const table of [...tables].reverse()) {
        await conn.query(`DELETE FROM ${quoteIdent("mysql", table)};`);
      }
    } finally {
      await conn.query("SET FOREIGN_KEY_CHECKS = 1;");
    }
  });
}
