import type { Dialect } from "@/types/pipeline";

export interface WeightedPattern {
  regex: RegExp;
  weight: number;
  label: string;
}

export const MYSQL_PATTERNS: WeightedPattern[] = [
  { regex: /`[a-zA-Z_][a-zA-Z0-9_$]*`/, weight: 5, label: "backtick identifier" },
  { regex: /\bAUTO_INCREMENT\b/, weight: 5, label: "AUTO_INCREMENT" },
  { regex: /\bENGINE\s*=\s*(?:InnoDB|MyISAM|MEMORY)\b/, weight: 5, label: "ENGINE=..." },
  { regex: /\b(?:DEFAULT\s+)?(?:CHARACTER\s+SET|CHARSET)\s*=\s*\w+/, weight: 5, label: "DEFAULT CHARSET" },
  { regex: /\bON\s+DUPLICATE\s+KEY\s+UPDATE\b/, weight: 5, label: "ON DUPLICATE KEY UPDATE" },
  { regex: /\bDELIMITER\s+\S+/, weight: 5, label: "DELIMITER (procedures)" },
  { regex: /\bSHOW\s+(?:TABLES|DATABASES|COLUMNS|CREATE\s+TABLE)\b/, weight: 5, label: "SHOW ..." },
  { regex: /\bUNSIGNED\b/, weight: 5, label: "UNSIGNED" },
  { regex: /\b(?:TINYINT|MEDIUMINT|LONGTEXT)\b/, weight: 3, label: "MySQL types" },
  { regex: /\b(?:IFNULL|GROUP_CONCAT|DATE_FORMAT|LAST_INSERT_ID)\s*\(/, weight: 3, label: "MySQL functions" },
  { regex: /\bLIMIT\s+\d+\s*,\s*\d+\b/, weight: 3, label: "LIMIT offset, count" },
  { regex: /\bDATETIME(?:\s*\(\d+\))?\b/, weight: 1, label: "DATETIME" },
  { regex: /\bUSE\s+[`'"]?[a-zA-Z_]\w*[`'"]?\s*;/, weight: 1, label: "USE db;" },
];

export const POSTGRES_PATTERNS: WeightedPattern[] = [
  { regex: /\b(?:SMALLSERIAL|SERIAL|BIGSERIAL)\b/, weight: 5, label: "SERIAL / BIGSERIAL" },
  { regex: /::[a-zA-Z_][a-zA-Z0-9_\[\]]*/, weight: 5, label: "cast ::type" },
  { regex: /\bILIKE\b/, weight: 5, label: "ILIKE" },
  { regex: /\bON\s+CONFLICT\b/, weight: 5, label: "ON CONFLICT" },
  { regex: /\bCREATE\s+EXTENSION\b/, weight: 5, label: "CREATE EXTENSION" },
  { regex: /\$[a-zA-Z_]*\$[\s\S]*?\$[a-zA-Z_]*\$/, weight: 5, label: "dollar-quoted $$...$$" },
  { regex: /\bLANGUAGE\s+plpgsql\b/, weight: 5, label: "LANGUAGE plpgsql" },
  { regex: /\b(?:JSONB|BYTEA|TIMESTAMPTZ|UUID)\b/, weight: 5, label: "native Postgres types" },
  { regex: /\bRETURNING\s+(?:\*|[a-zA-Z_]\w*)/, weight: 3, label: "RETURNING" },
  { regex: /\b(?:STRING_AGG|ARRAY_AGG|DATE_TRUNC)\s*\(/, weight: 3, label: "Postgres functions" },
  { regex: /\b(?:VARCHAR\s*\(\d+\)|TEXT|INT(?:EGER)?)\s*\[\s*\]/, weight: 3, label: "array type[]" },
  { regex: /\bGENERATED\s+(?:ALWAYS|BY\s+DEFAULT)\s+AS\s+IDENTITY\b/, weight: 1, label: "GENERATED AS IDENTITY" },
];

// gemini-3.1-flash-lite was saturating with 503 spikes; 3.5-flash-lite is the
// same tier and responds on this key.
export const GEMINI_MODEL = "gemini-3.5-flash-lite";

export const SQL_CONFIG: Record<
  Dialect,
  { host: string; port: number; user: string; password: string; database: string }
> = {
  postgres: { host: "127.0.0.1", port: 5433, user: "admin", password: "secret", database: "sandbox" },
  mysql: { host: "127.0.0.1", port: 3307, user: "root", password: "secret", database: "sandbox" },
};

export const MONGO_URI = "mongodb://127.0.0.1:27017/";
export const MONGO_DB = "migracion_poliglota";
export const CASSANDRA_CONTAINER = "cassandra_destino";
export const CASSANDRA_KEYSPACE = "migracion_poliglota";
export const NEO4J_URI = "bolt://127.0.0.1:7687";
export const NEO4J_USER = "neo4j";
export const NEO4J_PASSWORD = "secret123";
