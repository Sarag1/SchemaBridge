export type Dialect = "mysql" | "postgres";

export interface DialectDetail {
  dialect: Dialect;
  mysqlScore: number;
  postgresScore: number;
  mysqlFindings: string[];
  postgresFindings: string[];
}

export interface ColumnInfo {
  name: string;
  type: string;
  nullable: boolean;
}

export interface TableInfo {
  columns: ColumnInfo[];
  primaryKeys: string[];
}

export interface FkRelation {
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
}

export interface RoutineInfo {
  name: string;
  type: string;
}

export interface SchemaInfo {
  tables: Record<string, TableInfo>;
  relations: FkRelation[];
  routines: RoutineInfo[];
}

export type SqlValue = string | number | boolean | null;

export interface QueryResult {
  query: string;
  rows: Record<string, SqlValue>[];
  error?: string;
}

export interface EquivalentQuery {
  sqlOriginal: string;
  targetQuery: string;
  results: Record<string, SqlValue>[];
  error?: string;
}

export interface MongoMigration {
  justification: string;
  collections: Record<string, number>;
  queries: EquivalentQuery[];
}

export interface CassandraMigration {
  justification: string;
  tables: string[];
  queries: (EquivalentQuery & { cqlshOutput?: string })[];
}

export interface Neo4jMigration {
  justification: string;
  nodes: number;
  relationships: number;
  queries: EquivalentQuery[];
}

export interface PipelineResult {
  dialectDetail: DialectDetail;
  originalSql: string;
  correctedSql: string;
  wasCorrected: boolean;
  schema: SchemaInfo;
  data: Record<string, Record<string, SqlValue>[]>;
  sqlResults: QueryResult[];
  mongodb: MongoMigration;
  cassandra: CassandraMigration;
  neo4j: Neo4jMigration;
}

/** Compact per-step summary streamed to the UI as each phase completes. */
export interface StepSummary {
  headline: string;
  items: { label: string; value: string }[];
  note?: string;
}
