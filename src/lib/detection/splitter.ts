import type { Dialect } from "@/types/pipeline";

/**
 * Splits a SQL script into statements, keeping stored procedures whole:
 * - MySQL: char scan honoring quotes, comments and `DELIMITER //` directives.
 * - PostgreSQL: char scan honoring single quotes, line and block comments and
 *   dollar-quoted blocks ($$ ... $$ or $tag$ ... $tag$).
 */
export function splitStatements(sql: string, dialect: Dialect): string[] {
  return dialect === "mysql" ? splitMysql(sql) : splitPostgres(sql);
}

function splitMysql(sql: string): string[] {
  const statements: string[] = [];
  let delimiter = ";";
  let current = "";
  let hasContent = false;
  const n = sql.length;
  let i = 0;

  const cut = () => {
    const statement = current.trim();
    if (statement) statements.push(statement);
    current = "";
    hasContent = false;
  };

  while (i < n) {
    const ch = sql[i] as string;

    if (!hasContent && /\s/.test(ch)) {
      current += ch;
      i += 1;
      continue;
    }

    if (!hasContent) {
      const directive = /^DELIMITER\s+(\S+)[ \t]*\r?(?:\n|$)/i.exec(sql.slice(i));
      if (directive) {
        delimiter = directive[1] as string;
        i += directive[0].length;
        continue;
      }
    }

    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      let j = i + 1;
      while (j < n) {
        const c = sql[j] as string;
        if (quote !== "`" && c === "\\") {
          j += 2;
          continue;
        }
        if (c === quote) {
          if (quote !== "`" && sql[j + 1] === quote) {
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      current += sql.slice(i, Math.min(j, n));
      i = Math.min(j, n);
      hasContent = true;
      continue;
    }

    const isLineComment =
      ch === "#" ||
      (ch === "-" && sql[i + 1] === "-" && (sql[i + 2] === undefined || /[ \t\r\n]/.test(sql[i + 2])));
    if (isLineComment) {
      const end = sql.indexOf("\n", i);
      const stop = end === -1 ? n : end;
      current += sql.slice(i, stop);
      i = stop;
      continue;
    }

    if (ch === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      const stop = end === -1 ? n : end + 2;
      current += sql.slice(i, stop);
      i = stop;
      continue;
    }

    if (sql.startsWith(delimiter, i)) {
      cut();
      i += delimiter.length;
      continue;
    }

    current += ch;
    hasContent = true;
    i += 1;
  }

  const rest = current.trim();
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
      current.push(" ");
      i = end === -1 ? n : end + 1;
      continue;
    }

    if (!inSingleQuote && !dollarTag && sql.slice(i, i + 2) === "/*") {
      const end = sql.indexOf("*/", i + 2);
      current.push(" ");
      i = end === -1 ? n : end + 2;
      continue;
    }

    if (!dollarTag && ch === "'") {
      inSingleQuote = !inSingleQuote;
      current.push(ch);
      i += 1;
      continue;
    }

    if (!inSingleQuote && !dollarTag && ch === "$") {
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

function stripLeadingComments(statement: string): string {
  return statement.replace(
    /^\s*(?:(?:--|#)[^\n]*\n?\s*|\/\*[\s\S]*?\*\/\s*)*/,
    "",
  );
}

export function isQueryOrCall(statement: string): boolean {
  return /^(?:SELECT|WITH|CALL|SHOW)\b/i.test(stripLeadingComments(statement));
}

/**
 * Statements that redirect the engine away from the sandbox database. They are
 * ignored before validation/materialization so every object lands in the
 * sandbox (MySQL `USE`, `CREATE/DROP DATABASE`) instead of an orphan database.
 */
export function isSandboxRedirect(statement: string, dialect: Dialect): boolean {
  const bare = stripLeadingComments(statement);
  if (dialect === "mysql") {
    return /^\s*(?:USE\s|CREATE\s+(?:DATABASE|SCHEMA)\s|DROP\s+(?:DATABASE|SCHEMA)\s)/i.test(bare);
  }
  return /^\s*(?:(?:CREATE|DROP)\s+DATABASE\s|\\c\s)/i.test(bare);
}
