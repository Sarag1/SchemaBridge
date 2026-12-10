import { types, Client } from "pg";
import { SQL_CONFIG } from "@/lib/detection/patterns";
import { quoteIdent } from "@/lib/db/ident";
import type { QueryResult, SchemaInfo, SqlValue } from "@/types/pipeline";

// DATE (1082) and TIMESTAMP (1114) keep their textual form: parsing them into
// local-time Dates shifts the value by the machine timezone when serialized.
types.setTypeParser(1082, (v) => v);
types.setTypeParser(1114, (v) => v);

function connect(database?: string): Client {
  const cfg = SQL_CONFIG.postgres;
  return new Client({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: database ?? cfg.database,
  });
}

async function withClient<T>(database: string, fn: (client: Client) => Promise<T>): Promise<T> {
  const client = connect(database);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Validates statements inside a transaction and rolls back: sandbox stays clean. */
export async function validateInPostgres(statements: string[]): Promise<{ ok: boolean; error?: string }> {
  try {
    return await withClient(SQL_CONFIG.postgres.database, async (client) => {
      try {
        await client.query("BEGIN");
        await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
        for (const stmt of statements) {
          await client.query(stmt);
        }
        return { ok: true };
      } catch (err) {
        return { ok: false, error: `[PostgreSQL Docker] ${(err as Error).message}` };
      } finally {
        await client.query("ROLLBACK").catch(() => undefined);
      }
    });
  } catch (err) {
    return { ok: false, error: `[PostgreSQL Docker] ${(err as Error).message}` };
  }
}

/** Drops and recreates the public schema so each run starts from zero. */
export async function resetPostgres(): Promise<void> {
  await withClient(SQL_CONFIG.postgres.database, async (client) => {
    await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  });
}

export async function executePostgres(statements: string[]): Promise<void> {
  await withClient(SQL_CONFIG.postgres.database, async (client) => {
    await client.query("BEGIN");
    try {
      for (const stmt of statements) {
        await client.query(stmt);
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }
  });
}

export async function inspectPostgres(): Promise<SchemaInfo> {
  return withClient(SQL_CONFIG.postgres.database, async (client) => {
    const schema: SchemaInfo = { tables: {}, relations: [], routines: [] };

    const columns = await client.query<{ table_name: string; column_name: string; data_type: string; is_nullable: string }>(`
      SELECT c.table_name, c.column_name, c.data_type, c.is_nullable
      FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema AND t.table_name = c.table_name
       AND t.table_type = 'BASE TABLE'
      WHERE c.table_schema = 'public'
      ORDER BY c.table_name, c.ordinal_position;
    `);
    for (const row of columns.rows) {
      const table = schema.tables[row.table_name] ?? { columns: [], primaryKeys: [] };
      table.columns.push({ name: row.column_name, type: row.data_type, nullable: row.is_nullable === "YES" });
      schema.tables[row.table_name] = table;
    }

    const pks = await client.query<{ table_name: string; column_name: string }>(`
      SELECT tc.table_name, kcu.column_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
      WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = 'public';
    `);
    for (const row of pks.rows) {
      schema.tables[row.table_name]?.primaryKeys.push(row.column_name);
    }

    const fks = await client.query<{
      from_table: string; from_column: string; to_table: string; to_column: string;
    }>(`
      SELECT tc.table_name AS from_table, kcu.column_name AS from_column,
             ccu.table_name AS to_table, ccu.column_name AS to_column
      FROM information_schema.table_constraints AS tc
      JOIN information_schema.key_column_usage AS kcu
        ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       AND tc.table_name = kcu.table_name
      JOIN information_schema.constraint_column_usage AS ccu
        ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public';
    `);
    schema.relations = fks.rows.map((r) => ({
      fromTable: r.from_table, fromColumn: r.from_column, toTable: r.to_table, toColumn: r.to_column,
    }));

    const routines = await client.query<{ routine_name: string; routine_type: string }>(`
      SELECT routine_name, routine_type
      FROM information_schema.routines
      WHERE specific_schema = 'public';
    `);
    schema.routines = routines.rows.map((r) => ({ name: r.routine_name, type: r.routine_type }));

    return schema;
  });
}

export async function runPostgresQueries(queries: string[]): Promise<QueryResult[]> {
  return withClient(SQL_CONFIG.postgres.database, async (client) => {
    const results: QueryResult[] = [];
    for (const query of queries) {
      try {
        const res = await client.query(query);
        results.push({ query, rows: res.rows as Record<string, SqlValue>[] });
      } catch (err) {
        results.push({ query, rows: [], error: (err as Error).message });
      }
    }
    return results;
  });
}

export async function fetchPostgresData(tables: string[]): Promise<Record<string, Record<string, SqlValue>[]>> {
  return withClient(SQL_CONFIG.postgres.database, async (client) => {
    const data: Record<string, Record<string, SqlValue>[]> = {};
    for (const table of tables) {
      const res = await client.query(`SELECT * FROM ${quoteIdent("postgres", table)};`);
      data[table] = res.rows as Record<string, SqlValue>[];
    }
    return data;
  });
}

export async function countPostgresRows(table: string): Promise<number> {
  return withClient(SQL_CONFIG.postgres.database, async (client) => {
    const res = await client.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${quoteIdent("postgres", table)};`);
    return res.rows[0]?.n ?? 0;
  });
}

/** Empties every table so a population retry starts from exact zero rows.
 * FK checks are suspended because tables are cleared in bulk. */
export async function clearPostgresTables(tables: string[]): Promise<void> {
  if (tables.length === 0) return;
  await withClient(SQL_CONFIG.postgres.database, async (client) => {
    await client.query("SET session_replication_role = replica;");
    try {
      for (const table of [...tables].reverse()) {
        await client.query(`DELETE FROM ${quoteIdent("postgres", table)};`);
      }
    } finally {
      await client.query("SET session_replication_role = DEFAULT;");
    }
  });
}
