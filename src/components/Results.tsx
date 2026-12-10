"use client";

import { useState } from "react";
import type { PipelineResult } from "@/types/pipeline";

type TabId = "auditoria" | "sql" | "esquema" | "mongo" | "cassandra" | "neo4j";

const TABS: { id: TabId; label: string }[] = [
  { id: "auditoria", label: "1. Auditoría y dialecto" },
  { id: "sql", label: "2. Original vs corregido" },
  { id: "esquema", label: "3. Esquema verificado" },
  { id: "mongo", label: "4. MongoDB" },
  { id: "cassandra", label: "5. Cassandra" },
  { id: "neo4j", label: "6. Neo4j" },
];

export function Results({ result }: { result: PipelineResult }) {
  const [tab, setTab] = useState<TabId>("auditoria");

  return (
    <section aria-label="Resultados del pipeline" className="flex flex-col gap-4">
      <div role="tablist" aria-label="Secciones de resultados" className="flex flex-wrap gap-2">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            type="button"
            onClick={() => setTab(id)}
            className={[
              "h-9 rounded-full px-4 text-xs font-medium transition-colors",
              tab === id ? "bg-ink text-white" : "border border-hairline text-muted hover:bg-surface-soft hover:text-ink",
            ].join(" ")}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-hairline bg-white p-5">
        {tab === "auditoria" && <AuditTab result={result} />}
        {tab === "sql" && <SqlTab result={result} />}
        {tab === "esquema" && <SchemaTab result={result} />}
        {tab === "mongo" && <MongoTab result={result} />}
        {tab === "cassandra" && <CassandraTab result={result} />}
        {tab === "neo4j" && <Neo4jTab result={result} />}
      </div>
    </section>
  );
}

function AuditTab({ result }: { result: PipelineResult }) {
  const d = result.dialectDetail;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline gap-3">
        <h2 className="text-3xl font-light tracking-tight text-ink">
          {d.dialect === "mysql" ? "MySQL" : "PostgreSQL"}
        </h2>
        <span className="text-sm text-muted">
          MySQL {d.mysqlScore} pts · Postgres {d.postgresScore} pts
        </span>
        {result.wasCorrected ? (
          <span className="rounded-full bg-mint/25 px-3 py-1 text-xs font-medium text-mint-deep">
            Script corregido por el agente
          </span>
        ) : (
          <span className="rounded-full bg-surface-soft px-3 py-1 text-xs text-muted">
            El script ya era válido
          </span>
        )}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <FindingList title="Hallazgos MySQL" findings={d.mysqlFindings} />
        <FindingList title="Hallazgos PostgreSQL" findings={d.postgresFindings} />
      </div>
    </div>
  );
}

function FindingList({ title, findings }: { title: string; findings: string[] }) {
  return (
    <div className="rounded-lg border border-hairline bg-surface-soft/50 p-4">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted">{title}</h3>
      {findings.length === 0 ? (
        <p className="mt-2 text-sm text-muted-light">Ninguno</p>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-2">
          {findings.map((f) => (
            <li key={f} className="rounded-full bg-white px-3 py-1 text-xs text-ink shadow-[0_0_0_1px_var(--color-hairline)]">
              {f}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SqlTab({ result }: { result: PipelineResult }) {
  function download() {
    const blob = new Blob([result.correctedSql], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "corregido.sql";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-light tracking-tight text-ink">Script SQL</h2>
        <button
          type="button"
          onClick={download}
          className="h-9 rounded-full border border-hairline px-4 text-xs font-medium text-ink transition-colors hover:bg-surface-soft"
        >
          Descargar corregido (.sql)
        </button>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <CodeBlock title="Original" code={result.originalSql} />
        <CodeBlock title="Corregido" code={result.correctedSql} highlight />
      </div>
    </div>
  );
}

function CodeBlock({ title, code, highlight }: { title: string; code: string; highlight?: boolean }) {
  return (
    <div className="overflow-hidden rounded-lg border border-hairline">
      <div
        className={[
          "px-4 py-2 text-xs font-medium",
          highlight ? "bg-mint/15 text-mint-deep" : "bg-surface-soft text-muted",
        ].join(" ")}
      >
        {title}
      </div>
      <pre className="max-h-96 overflow-auto bg-surface-dark p-4 font-mono text-xs leading-relaxed text-white/90">
        {code}
      </pre>
    </div>
  );
}

function SchemaTab({ result }: { result: PipelineResult }) {
  const { schema } = result;
  return (
    <div className="flex flex-col gap-5">
      <h2 className="text-lg font-light tracking-tight text-ink">
        {Object.keys(schema.tables).length} tablas · {schema.relations.length} FKs ·{" "}
        {schema.routines.length} rutinas
      </h2>
      <div className="grid gap-4 lg:grid-cols-2">
        {Object.entries(schema.tables).map(([name, table]) => (
          <div key={name} className="rounded-lg border border-hairline p-4">
            <h3 className="font-mono text-sm font-medium text-ink">{name}</h3>
            <p className="mt-1 text-xs text-mint-deep">
              PK: {table.primaryKeys.length > 0 ? table.primaryKeys.join(", ") : "—"}
            </p>
            <ul className="mt-2 flex flex-col gap-1">
              {table.columns.map((col) => (
                <li key={col.name} className="font-mono text-xs text-muted">
                  {col.name} <span className="text-muted-light">{col.type}</span>
                  {col.nullable ? "" : <span className="text-ink"> · NOT NULL</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {schema.relations.length > 0 && (
        <div className="rounded-lg border border-hairline bg-surface-soft/50 p-4">
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted">Llaves foráneas</h3>
          <ul className="mt-2 flex flex-col gap-1 font-mono text-xs text-ink">
            {schema.relations.map((rel, i) => (
              <li key={i}>
                {rel.fromTable}.{rel.fromColumn} → {rel.toTable}.{rel.toColumn}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function MongoTab({ result }: { result: PipelineResult }) {
  const m = result.mongodb;
  return (
    <MigrationTab
      title="Estrategia documental (MongoDB)"
      justification={m.justification}
      meta={
        <div className="flex flex-wrap gap-2">
          {Object.entries(m.collections).map(([name, count]) => (
            <span key={name} className="rounded-full bg-surface-soft px-3 py-1 font-mono text-xs text-ink">
              {name}: {count} docs
            </span>
          ))}
        </div>
      }
      queries={m.queries.map((q) => ({
        sqlOriginal: q.sqlOriginal,
        targetQuery: q.targetQuery,
        output: q.error ?? JSON.stringify(q.results, null, 2),
        failed: Boolean(q.error),
      }))}
    />
  );
}

function CassandraTab({ result }: { result: PipelineResult }) {
  const c = result.cassandra;
  return (
    <MigrationTab
      title="Estrategia columnar (Cassandra)"
      justification={c.justification}
      meta={
        <pre className="max-h-48 overflow-auto rounded-lg border border-hairline bg-surface-dark p-3 font-mono text-xs text-white/90">
          {c.tables.join("\n")}
        </pre>
      }
      queries={c.queries.map((q) => ({
        sqlOriginal: q.sqlOriginal,
        targetQuery: q.targetQuery,
        output: q.error ?? q.cqlshOutput ?? "",
        failed: Boolean(q.error),
      }))}
    />
  );
}

function Neo4jTab({ result }: { result: PipelineResult }) {
  const n = result.neo4j;
  return (
    <MigrationTab
      title="Estrategia de grafos (Neo4j)"
      justification={n.justification}
      meta={
        <p className="text-sm text-muted">
          {n.nodes} nodos · {n.relationships} relaciones · inspección visual en{" "}
          <a href="http://localhost:7474" target="_blank" rel="noreferrer" className="underline decoration-hairline underline-offset-2 hover:text-ink">
            Neo4j Browser (:7474)
          </a>
        </p>
      }
      queries={n.queries.map((q) => ({
        sqlOriginal: q.sqlOriginal,
        targetQuery: q.targetQuery,
        output: q.error ?? JSON.stringify(q.results, null, 2),
        failed: Boolean(q.error),
      }))}
    />
  );
}

interface MigrationQuery {
  sqlOriginal: string;
  targetQuery: string;
  output: string;
  failed: boolean;
}

function MigrationTab({
  title,
  justification,
  meta,
  queries,
}: {
  title: string;
  justification: string;
  meta: React.ReactNode;
  queries: MigrationQuery[];
}) {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-light tracking-tight text-ink">{title}</h2>
      {justification && (
        <p className="rounded-lg border-l-4 border-mint bg-surface-soft/50 p-4 text-sm leading-relaxed text-ink-soft">
          {justification}
        </p>
      )}
      {meta}
      {queries.length > 0 && (
        <div className="flex flex-col gap-4">
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted">Consultas equivalentes</h3>
          {queries.map((q, i) => (
            <div key={i} className="rounded-lg border border-hairline">
              <div className="border-b border-hairline bg-surface-soft/50 px-4 py-2 font-mono text-xs text-muted">
                SQL: {q.sqlOriginal}
              </div>
              <div className="px-4 py-2 font-mono text-xs text-ink">{q.targetQuery}</div>
              <pre
                className={[
                  "max-h-56 overflow-auto p-4 font-mono text-xs leading-relaxed",
                  q.failed ? "text-red-300" : "text-white/90",
                  q.failed ? "bg-surface-dark" : "bg-surface-dark",
                ].join(" ")}
              >
                {q.output || "(sin salida)"}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
