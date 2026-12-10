import type { Dialect } from "@/types/pipeline";

/**
 * Splits a SQL script into statements, keeping stored procedures whole:
 * - MySQL: honors `DELIMITER //` ... `//` ... `DELIMITER ;` directives.
 * - PostgreSQL: char scan honoring single quotes, line and block comments and
 *   dollar-quoted blocks ($$ ... $$ or $tag$ ... $tag$).
 */
export function splitStatements(sql: string, dialect: Dialect): string[] {
  if (dialect === "mysql") {
    return splitMysql(sql);
  }
  return splitPostgres(sql);
}

function splitMysql(sql: string): string[] {
  const statements: string[] = [];
  let delimiter = ";";
  let buffer: string[] = [];

  for (const line of sql.split(/\r?\n/)) {
    const m = /^(\s*)DELIMITER\s+(\S+)\s*$/i.exec(line);
    if (m) {
      delimiter = m[2];
      continue;
    }
    buffer.push(line);
    const accumulated = buffer.join("\n").trim();
    if (delimiter === ";" ? accumulated.endsWith(";") : accumulated.endsWith(delimiter)) {
      const statement = accumulated.slice(0, -delimiter.length).trim();
      if (statement) statements.push(statement);
      buffer = [];
    }
  }

  const rest = buffer.join("\n").trim();
  if (rest) statements.push(rest);
  return statements;
}

function splitPostgres(sql: string): string[] {
  const statements: string[] = [];
  const current: string[] = [];
  let inSingleQuote = false;
  let dollarTag: string | null = null;

  let i = 0;
  const n = sql.length;
  while (i < n) {
    const ch = sql[i];

    if (!inSingleQuote && !dollarTag && sql.slice(i, i + 2) === "--") {
      const end = sql.indexOf("\n", i);
      i = end === -1 ? n : end + 1;
      continue;
    }

    if (!inSingleQuote && !dollarTag && sql.slice(i, i + 2) === "/*") {
      const end = sql.indexOf("*/", i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }

    if (!dollarTag && ch === "'") {
      inSingleQuote = !inSingleQuote;
      current.push(ch);
      i += 1;
      continue;
    }

    if (!inSingleQuote && ch === "$") {
      const m = /^\$[a-zA-Z_]*\$/.exec(sql.slice(i));
      if (m) {
        const tag = m[0];
        if (dollarTag === null) {
          dollarTag = tag;
        } else if (dollarTag === tag) {
          dollarTag = null;
        }
        current.push(tag);
        i += tag.length;
        continue;
      }
    }

    if (!inSingleQuote && !dollarTag && ch === ";") {
      const statement = current.join("").trim();
      if (statement) statements.push(statement);
      current.length = 0;
      i += 1;
      continue;
    }

    current.push(ch);
    i += 1;
  }

  const rest = current.join("").trim();
  if (rest) statements.push(rest);
  return statements;
}

export function isProcedureOrFunction(statement: string): boolean {
  return /^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:PROCEDURE|FUNCTION|TRIGGER)\b/i.test(statement);
}

export function isQueryOrCall(statement: string): boolean {
  return /^\s*(?:SELECT|WITH|CALL|SHOW)\b/i.test(statement);
}
