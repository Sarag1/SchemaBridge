"use client";

import { useEffect, useRef, useState } from "react";
import { Console } from "@/components/Console";
import { Editor } from "@/components/Editor";
import { ExecutionPanel, ProgressRing } from "@/components/ExecutionPanel";
import {
  PHASES,
  derivePhase,
  formatDuration,
  latestRetry,
  phaseDescription,
  type LogLine,
} from "@/components/phases";
import { Results } from "@/components/Results";
import type { PipelineResult, StepSummary } from "@/types/pipeline";

export default function Home() {
  const [sql, setSql] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [records, setRecords] = useState(5);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [stepSummaries, setStepSummaries] = useState<Record<number, StepSummary>>({});
  const [result, setResult] = useState<PipelineResult | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [editorExpanded, setEditorExpanded] = useState(false);
  const runStartRef = useRef<number>(0);
  const [totalDuration, setTotalDuration] = useState<string | null>(null);

  const resultsRef = useRef<HTMLDivElement>(null);

  const phase = derivePhase(logs);
  const retryAttempt = latestRetry(logs);
  const started = logs.length > 0;
  const done = result !== null && !failed;
  const canRun = sql.trim().length > 0 && !recordError && !running;
  const editorCompact = (running || done) && !editorExpanded;

  useEffect(() => {
    if (result && resultsRef.current) {
      resultsRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [result]);

  function appendLog(msg: string) {
    setLogs((prev) => [...prev, { msg, at: Date.now() }]);
  }

  function updateRecords(value: number) {
    setRecords(value);
    setRecordError(
      Number.isInteger(value) && value >= 1 && value <= 50 ? null : "Debe ser un entero entre 1 y 50.",
    );
  }

  async function runPipeline() {
    if (!canRun) return;
    setRunning(true);
    setFailed(false);
    setLogs([]);
    setStepSummaries({});
    setResult(null);
    setFatal(null);
    setTotalDuration(null);
    setEditorExpanded(false);
    runStartRef.current = Date.now();

    try {
      const response = await fetch("/api/pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sql, records }),
      });

      if (!response.ok || !response.body) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? `El servidor respondió ${response.status}.`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done: streamDone, value } = await reader.read();
        if (streamDone) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        for (const raw of events) {
          const eventLine = /^event: (.+)$/m.exec(raw)?.[1];
          const dataLine = /^data: (.+)$/m.exec(raw)?.[1];
          if (!eventLine || !dataLine) continue;

          if (eventLine === "log") {
            const { msg } = JSON.parse(dataLine) as { msg: string };
            appendLog(msg);
          } else if (eventLine === "paso") {
            const { step, summary } = JSON.parse(dataLine) as { step: number; summary: StepSummary };
            setStepSummaries((prev) => ({ ...prev, [step]: summary }));
          } else if (eventLine === "resultado") {
            setResult(JSON.parse(dataLine) as PipelineResult);
            setTotalDuration(formatDuration(Date.now() - runStartRef.current));
          } else if (eventLine === "fatal") {
            const { error } = JSON.parse(dataLine) as { error: string };
            appendLog(`[ERROR CRÍTICO] ${error}`);
            setFatal(error);
            setFailed(true);
          }
        }
      }
    } catch (err) {
      appendLog(`[ERROR CRÍTICO] ${(err as Error).message}`);
      setFatal((err as Error).message);
      setFailed(true);
    } finally {
      setRunning(false);
    }
  }

  const runDisabledReason = !sql.trim()
    ? "Carga o pega un script para empezar"
    : recordError
      ? "Corrige los registros por tabla"
      : null;

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-8 px-6 pb-24 pt-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-4xl font-light tracking-tight text-ink">SchemaBridge</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-muted">
          Detecta el dialecto del script SQL, corrige sus errores con agentes IA, puebla las tablas y
          migra hacia MongoDB, Cassandra y Neo4j.
        </p>
      </header>

      <Editor
        sql={sql}
        onSqlChange={(value) => {
          setSql(value);
          setFileName(null);
        }}
        fileName={fileName}
        onLoadFile={setFileName}
        readOnly={running}
        compact={editorCompact}
        onExpand={() => setEditorExpanded((v) => !v)}
      />

      <section
        aria-label="Configuración y ejecución"
        className={[
          "flex min-h-[3.5rem] flex-wrap items-center gap-4 border-t border-hairline pt-5",
          running ? "sticky top-0 z-10 bg-white/90 backdrop-blur" : "",
        ].join(" ")}
      >
        <div className="flex items-center gap-2">
          <label htmlFor="records" className="text-sm font-medium text-ink">
            Registros por tabla
          </label>
          <input
            id="records"
            type="number"
            min={1}
            max={50}
            value={records}
            disabled={running}
            onChange={(e) => updateRecords(Number(e.target.value))}
            className="h-11 w-20 rounded-lg border border-hairline bg-white px-3 text-sm text-ink"
          />
          <span className="text-xs text-muted-light">1–50</span>
        </div>
        <p aria-live="polite" className="h-5 text-xs text-red-600">
          {recordError ?? ""}
        </p>
        <div className="ml-auto flex items-center gap-3">
          {!canRun && runDisabledReason && <span className="text-xs text-muted">{runDisabledReason}</span>}
          <button
            type="button"
            onClick={runPipeline}
            disabled={!canRun}
            aria-busy={running}
            className={[
              "inline-flex h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-medium transition-colors",
              done
                ? "border border-hairline bg-white text-ink hover:bg-surface-soft disabled:opacity-50"
                : "bg-ink text-white hover:bg-border-soft hover:text-ink disabled:opacity-100 disabled:hover:bg-ink disabled:hover:text-white",
              "disabled:cursor-not-allowed",
            ].join(" ")}
          >
            {running ? (
              <span className="inline-flex items-center gap-2">
                <ProgressRing completed={phase} total={PHASES.length} status="running" />
                <span aria-hidden className="font-mono text-xs tabular-nums">
                  {phase}/{PHASES.length}
                </span>
                <span className="sr-only">
                  Ejecutando pipeline, {phase} de {PHASES.length} pasos completados
                </span>
              </span>
            ) : (
              <>
                {failed && (
                  <>
                    <ProgressRing completed={phase} total={PHASES.length} status="failed" />
                    <span aria-hidden className="font-mono text-xs tabular-nums">
                      {phase}/{PHASES.length}
                    </span>
                    <span className="sr-only">
                      Falló con {phase} de {PHASES.length} pasos completados.
                    </span>
                  </>
                )}
                Ejecutar pipeline políglota
              </>
            )}
          </button>
        </div>
      </section>

      {!started && !running && (
        <section aria-label="Qué va a pasar" className="flex flex-col gap-4 rounded-2xl border border-hairline p-6">
          <h2 className="text-sm font-medium text-ink">Qué va a pasar cuando ejecutes</h2>
          <ol className="flex flex-col gap-2">
            {PHASES.map((name, i) => (
              <li key={name} className="flex flex-wrap items-baseline gap-x-3">
                <span className="font-mono text-xs text-muted-light">{i + 1}</span>
                <span className="text-sm text-ink">{name}</span>
                <span className="text-xs text-muted-light">{phaseDescription(i)}</span>
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted">
            Prerrequisito: levanta los contenedores con{" "}
            <code className="rounded bg-surface-soft px-1.5 py-0.5 font-mono">docker compose up -d --wait</code>{" "}
            y configura tu <code className="rounded bg-surface-soft px-1.5 py-0.5 font-mono">GEMINI_API_KEY</code> en{" "}
            <code className="rounded bg-surface-soft px-1.5 py-0.5 font-mono">.env</code>.
          </p>
        </section>
      )}

      {started && (
        <section aria-label="Ejecución" className="flex flex-col gap-2">
          {done ? (
            <div className="flex flex-col gap-2">
              <details className="group rounded-2xl border border-hairline bg-white">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-mint" />
                  <span className="text-sm font-medium text-ink">Pipeline completado · 7/7</span>
                  {totalDuration && (
                    <span className="font-mono text-xs tabular-nums text-muted">{totalDuration}</span>
                  )}
                  <span className="ml-auto text-xs text-muted group-open:text-ink">
                    Ver log completo
                  </span>
                  <span
                    aria-hidden
                    className="text-muted-light transition-transform duration-200 motion-reduce:transition-none group-open:rotate-180"
                  >
                    <svg
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      className="h-3.5 w-3.5"
                    >
                      <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                </summary>
                <div className="px-4 pb-4">
                  <Console logs={logs.map((l) => l.msg)} state="done" />
                </div>
              </details>
              <details className="group rounded-2xl border border-hairline bg-white">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
                  <span className="text-sm text-ink">Detalle por paso</span>
                  <span className="text-xs text-muted">duraciones y datos de cada agente</span>
                  <span
                    aria-hidden
                    className="ml-auto text-muted-light transition-transform duration-200 motion-reduce:transition-none group-open:rotate-180"
                  >
                    <svg
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      className="h-3.5 w-3.5"
                    >
                      <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                </summary>
                <div className="px-4 pb-4">
                  <ExecutionPanel
                    logs={logs}
                    phase={phase}
                    running={false}
                    failed={false}
                    summaries={stepSummaries}
                  />
                </div>
              </details>
            </div>
          ) : (
            <>
              {failed && (
                <div className="flex flex-col gap-2 rounded-xl border border-red-600/40 px-4 py-3" role="alert">
                  <p className="text-sm font-medium text-red-700">
                    Falló en el paso {Math.min(phase + 1, 7)} de 7 ·{" "}
                    {PHASES[Math.min(phase, PHASES.length - 1)]}
                    {retryAttempt ? " — se agotaron los reintentos" : ""}
                  </p>
                  <p className="font-mono text-xs text-red-700/80">{fatal ?? logs[logs.length - 1]?.msg ?? ""}</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={runPipeline}
                      disabled={!canRun}
                      className="h-9 rounded-full bg-ink px-4 text-xs font-medium text-white transition-colors hover:bg-border-soft hover:text-ink disabled:opacity-50"
                    >
                      Reintentar
                    </button>
                  </div>
                </div>
              )}
              <ExecutionPanel
                logs={logs}
                phase={phase}
                running={running}
                failed={failed}
                summaries={stepSummaries}
              />
            </>
          )}
        </section>
      )}

      <div ref={resultsRef}>{result && <Results result={result} />}</div>
    </main>
  );
}
