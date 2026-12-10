"use client";

import { useState } from "react";
import { countChanges, diffLines } from "@/lib/diff";
import type { PipelineResult, SqlValue } from "@/types/pipeline";

type TabId = "auditoria" | "sql" | "esquema" | "mongo" | "cassandra" | "neo4j";

const SQL_TABS: { id: TabId; label: string }[] = [
  { id: "auditoria", label: "Auditoría y dialecto" },
  { id: "sql", label: "Original vs corregido" },
  { id: "esquema", label: "Esquema verificado" },
];

const ENGINE_TABS: { id: TabId; label: string }[] = [
  { id: "mongo", label: "MongoDB" },
  { id: "cassandra", label: "Cassandra" },
  { id: "neo4j", label: "Neo4j" },
];

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function Results({ result }: { result: PipelineResult }) {
  const [tab, setTab] = useState<TabId>("auditoria");
  const d = result.dialectDetail;
  const winner = d.dialect === "mysql" ? d.mysqlScore : d.postgresScore;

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
    <section aria-label="Resultados del pipeline" className="flex flex-col gap-4">
      <header className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-2 rounded-xl border border-hairline bg-surface-soft/50 p-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="rounded-full border border-hairline bg-white px-3 py-1 text-xs font-medium text-ink">
            {d.dialect === "mysql" ? "MySQL" : "PostgreSQL"}
          </span>
          <span className="text-sm text-ink">
            Ganador con <strong className="font-medium">{winner} pts</strong>
          </span>
          {result.wasCorrected ? (
            <span className="rounded-full bg-mint/25 px-3 py-1 text-xs font-medium text-mint-deep">
              Script corregido por el agente
            </span>
          ) : (
            <span className="rounded-full bg-white px-3 py-1 text-xs text-muted shadow-[0_0_0_1px_var(--color-hairline)]">
              El script ya era válido
            </span>
          )}
          <span className="text-sm text-muted tabular-nums">
            {plural(Object.keys(result.schema.tables).length, "tabla", "tablas")} ·{" "}
            {result.schema.relations.length} FK ·{" "}
            {plural(result.schema.routines.length, "rutina", "rutinas")}
          </span>
        </div>
        <button
          type="button"
          onClick={download}
          className="justify-self-end rounded-full bg-ink px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-border-soft hover:text-ink"
        >
          Descargar corregido (.sql)
        </button>
      </header>

      <div className="flex flex-col gap-2" role="tablist" aria-label="Secciones de resultados">
        <div className="flex flex-col gap-1.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Análisis del script</p>
          <TabRow tabs={SQL_TABS} active={tab} onSelect={setTab} />
        </div>
        <div className="flex flex-col gap-1.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Migración NoSQL</p>
          <TabRow tabs={ENGINE_TABS} active={tab} onSelect={setTab} />
        </div>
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

function TabRow({
  tabs,
  active,
  onSelect,
}: {
  tabs: { id: TabId; label: string }[];
  active: TabId;
  onSelect: (id: TabId) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {tabs.map(({ id, label }) => (
        <button
          key={id}
          role="tab"
          aria-selected={active === id}
          type="button"
          onClick={() => onSelect(id)}
          className={[
            "h-9 rounded-full px-4 text-xs transition-colors",
            active === id
              ? "border border-ink bg-surface-soft font-medium text-ink"
              : "border border-hairline text-muted hover:bg-surface-soft hover:text-ink",
          ].join(" ")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function AuditTab({ result }: { result: PipelineResult }) {
  const d = result.dialectDetail;
  const winnerFindings = d.dialect === "mysql" ? d.mysqlFindings : d.postgresFindings;
  const otherLabel = d.dialect === "mysql" ? "PostgreSQL" : "MySQL";
  const otherFindings = d.dialect === "mysql" ? d.postgresFindings : d.mysqlFindings;

  return (
    <div className="flex flex-col gap-5">
      <h2 className="text-2xl font-light tracking-tight text-ink">
        {d.dialect === "mysql" ? "MySQL" : "PostgreSQL"}
      </h2>
      <div className="flex gap-2">
        <div className="flex-1">
          <Bar label="MySQL" score={d.mysqlScore} max={Math.max(d.mysqlScore, d.postgresScore)} />
        </div>
        <div className="flex-1">
          <Bar label="PostgreSQL" score={d.postgresScore} max={Math.max(d.mysqlScore, d.postgresScore)} />
        </div>
      </div>
      <FindingList title="Patrones del dialecto ganador" findings={winnerFindings} />
      {otherFindings.length > 0 && (
        <details className="rounded-lg border border-hairline bg-surface-soft/50 p-4">
          <summary className="cursor-pointer text-xs font-medium uppercase tracking-wide text-muted">
            Evidencia del otro dialecto ({otherLabel})
          </summary>
          <ul className="mt-2 flex flex-wrap gap-2">
            {otherFindings.map((f) => (
              <li
                key={f}
                className="rounded-full bg-white px-3 py-1 text-xs text-ink shadow-[0_0_0_1px_var(--color-hairline)]"
              >
                {f}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Bar({ label, score, max }: { label: string; score: number; max: number }) {
  const pct = max > 0 ? Math.round((score / max) * 100) : 0;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-muted">
        {label} · <strong className="text-ink">{score}</strong>
      </p>
      <div className="h-1.5 rounded-full bg-surface-soft">
        <div className="h-1.5 rounded-full bg-ink" style={{ width: `${pct}%` }} />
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
            <li
              key={f}
              className="rounded-full bg-white px-3 py-1 text-xs text-ink shadow-[0_0_0_1px_var(--color-hairline)]"
            >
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

  const ops = diffLines(result.originalSql, result.correctedSql);
  const { added, removed } = countChanges(ops);
  const hasChanges = added + removed > 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-light tracking-tight text-ink">Script SQL</h2>
        {hasChanges ? (
          <span className="flex items-center gap-2 text-xs text-muted">
            <span className="rounded-full bg-red-600/10 px-2.5 py-1 font-mono text-red-700">
              -{removed}
            </span>
            <span className="rounded-full bg-mint/20 px-2.5 py-1 font-mono text-mint-deep">
              +{added}
            </span>
            líneas cambiadas por el agente
          </span>
        ) : (
          <span className="text-xs text-muted-light">Sin cambios: el script ya era válido</span>
        )}
        <button
          type="button"
          onClick={download}
          className="ml-auto h-9 rounded-full border border-hairline bg-white px-4 text-xs font-medium text-ink transition-colors hover:bg-surface-soft"
        >
          Descargar corregido (.sql)
        </button>
      </div>

      {hasChanges ? (
        <div className="overflow-hidden rounded-lg border border-hairline">
          <div className="bg-surface-soft/50 px-4 py-2 text-xs font-medium text-muted">
            Diferencias: rojo eliminado, verde añadido
          </div>
          <div className="max-h-[28rem] overflow-auto">
            <table className="w-full border-collapse font-mono text-xs leading-relaxed">
              <tbody>
                {ops.map((op, i) => (
                  <tr
                    key={i}
                    className={[
                      op.type === "remove" ? "bg-red-600/10" : "",
                      op.type === "add" ? "bg-mint/15" : "",
                    ].join(" ")}
                  >
                    <td
                      className={[
                        "w-8 select-none px-2 py-0.5 text-right align-top",
                        op.type === "remove"
                          ? "text-red-700/70"
                          : op.type === "add"
                            ? "text-mint-deep/70"
                            : "text-muted-light",
                      ].join(" ")}
                    >
                      {op.type === "remove" ? "-" : op.type === "add" ? "+" : ""}
                    </td>
                    <td
                      className={[
                        "whitespace-pre-wrap break-words px-2 py-0.5",
                        op.type === "remove"
                          ? "text-red-700"
                          : op.type === "add"
                            ? "text-mint-deep"
                            : "text-ink-soft",
                      ].join(" ")}
                    >
                      {op.text || " "}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <CodeBlock title="Script" code={result.correctedSql} />
      )}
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
      <pre className="max-h-96 overflow-auto bg-surface-soft/60 p-4 font-mono text-xs leading-relaxed break-words text-ink">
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
        {plural(Object.keys(schema.tables).length, "tabla", "tablas")} · {schema.relations.length} FK ·{" "}
        {plural(schema.routines.length, "rutina", "rutinas")}
      </h2>
      <div className="grid gap-4 md:grid-cols-2">
        {Object.entries(schema.tables).map(([name, table]) => (
          <div key={name} className="rounded-lg border border-hairline p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-mono text-sm font-medium text-ink">{name}</h3>
              {table.primaryKeys.map((pk) => (
                <span
                  key={pk}
                  className="rounded-full border border-hairline bg-surface-soft px-2 py-0.5 font-mono text-[11px] text-ink"
                >
                  PK {pk}
                </span>
              ))}
            </div>
            <ul className="mt-3 flex flex-col gap-1">
              {table.columns.map((col) => {
                const fk = schema.relations.find(
                  (rel) => rel.fromTable === name && rel.fromColumn === col.name,
                );
                return (
                  <li key={col.name} className="flex flex-wrap items-baseline gap-x-2 font-mono text-xs">
                    <span className="text-ink">{col.name}</span>
                    <span className="text-muted-light">{col.type}</span>
                    {!col.nullable && <span className="text-muted">NOT NULL</span>}
                    {fk && (
                      <span className="rounded-full bg-surface-soft px-2 py-0.5 text-[11px] text-muted">
                        FK a {fk.toTable}.{fk.toColumn}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      {schema.routines.length > 0 && (
        <div className="rounded-lg border border-hairline bg-surface-soft/50 p-4">
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted">Rutinas</h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            {schema.routines.map((routine) => (
              <li
                key={routine.name}
                className="rounded-full bg-white px-3 py-1 font-mono text-xs text-ink shadow-[0_0_0_1px_var(--color-hairline)]"
              >
                {routine.name}
                <span className="ml-1.5 text-muted-light">{routine.type.toLowerCase()}</span>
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
            <span
              key={name}
              className="rounded-full border border-hairline bg-surface-soft px-3 py-1 font-mono text-xs text-ink"
            >
              {name}: {count} docs
            </span>
          ))}
        </div>
      }
      queries={m.queries.map((q) => ({
        sqlOriginal: q.sqlOriginal,
        targetQuery: q.targetQuery,
        results: q.results,
        output: q.error ?? "",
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
        <pre className="max-h-48 overflow-auto rounded-lg border border-hairline bg-surface-soft/60 p-3 font-mono text-xs text-ink">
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
          <a
            href="http://localhost:7474"
            target="_blank"
            rel="noreferrer"
            className="underline decoration-hairline underline-offset-2 hover:text-ink"
          >
            Neo4j Browser (:7474)
          </a>
        </p>
      }
      queries={n.queries.map((q) => ({
        sqlOriginal: q.sqlOriginal,
        targetQuery: q.targetQuery,
        results: q.results,
        output: q.error ?? "",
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
  results?: Record<string, SqlValue>[];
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
      {meta}
      {justification && (
        <div className="rounded-lg bg-surface-soft/60 p-4">
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted">Por qué este modelo</h3>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">{justification}</p>
        </div>
      )}
      {queries.length > 0 && (
        <div className="flex flex-col gap-4">
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted">Consultas equivalentes</h3>
          {queries.map((q, i) => (
            <div key={i} className="min-w-0 overflow-hidden rounded-lg border border-hairline">
              <div className="grid md:grid-cols-2">
                <div className="flex items-start justify-between gap-2 border-b border-hairline bg-surface-soft/50 px-4 py-2 md:border-r">
                  <span className="min-w-0 break-words font-mono text-xs text-muted">
                    SQL: {q.sqlOriginal}
                  </span>
                  <span
                    className={[
                      "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                      q.failed ? "bg-red-600/10 text-red-700" : "bg-mint/20 text-mint-deep",
                    ].join(" ")}
                  >
                    {q.failed ? "Error" : "OK"}
                  </span>
                </div>
                <div className="border-b border-hairline bg-surface-soft/50 px-4 py-2">
                  <span className="min-w-0 break-words font-mono text-xs text-ink">{q.targetQuery}</span>
                </div>
              </div>
              {q.failed ? (
                <pre className="max-h-64 overflow-auto overscroll-contain break-words p-4 font-mono text-xs leading-relaxed text-red-700">
                  {q.output}
                </pre>
              ) : q.results ? (
                <div className="max-h-64 overflow-y-auto overscroll-contain p-4 font-mono text-xs leading-relaxed">
                  {q.results.length === 0 ? (
                    <p className="text-muted-light">(sin filas)</p>
                  ) : (
                    q.results.map((doc, k) => (
                      <p key={k} className="break-words text-ink-soft">
                        {JSON.stringify(doc)}
                      </p>
                    ))
                  )}
                </div>
              ) : (
                <pre className="max-h-64 overflow-auto overscroll-contain break-words p-4 font-mono text-xs leading-relaxed text-ink">
                  {q.output || "(sin salida)"}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
