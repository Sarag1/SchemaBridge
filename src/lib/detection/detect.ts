import type { DialectDetail } from "@/types/pipeline";
import { cleanSqlForDetection } from "./clean";
import { MYSQL_PATTERNS, POSTGRES_PATTERNS } from "./patterns";

/**
 * Weighted dialect detection over comments/literals-stripped SQL.
 * The score decides between MySQL and PostgreSQL with no human input.
 */
export function detectDialect(sql: string): DialectDetail {
  const clean = cleanSqlForDetection(sql);

  let mysqlScore = 0;
  let postgresScore = 0;
  const mysqlFindings: string[] = [];
  const postgresFindings: string[] = [];

  for (const { regex, weight, label } of MYSQL_PATTERNS) {
    if (regex.test(clean)) {
      mysqlScore += weight;
      mysqlFindings.push(`${label} (+${weight})`);
    }
  }

  for (const { regex, weight, label } of POSTGRES_PATTERNS) {
    if (regex.test(clean)) {
      postgresScore += weight;
      postgresFindings.push(`${label} (+${weight})`);
    }
  }

  const dialect = postgresScore > mysqlScore ? "postgres" : "mysql";

  return {
    dialect,
    mysqlScore,
    postgresScore,
    mysqlFindings,
    postgresFindings,
  };
}
