"use client";

import { useEffect, useRef, useState } from "react";
import { Console } from "@/components/Console";
import { Editor } from "@/components/Editor";
import { PhaseProgress, PHASES, phaseDescription } from "@/components/PhaseProgress";
import { Results } from "@/components/Results";
import type { PipelineResult } from "@/types/pipeline";

type Status = "idle" | "running" | "error" | "done";

/** Steps completed: 0 = nothing yet, PHASES.length = all done. */
function derivePhase(logs: string[]): number {
  let phase = 0;
  for (const line of logs) {
    if (line.startsWith("Dialecto detectado")) phase = Math.max(phase, 1);
    if (line.includes("[Fase 1]")) phase = Math.max(phase, 1);
    if (line.includes("[Fase 2]")) phase = Math.max(phase, 2);
    if (line.includes("[Fase 3]")) phase = Math.max(phase, 3);
    if (line.includes("[Fase 4")) phase = Math.max(phase, 4);
    if (line.includes("[Fase 5")) phase = Math.max(phase, 5);
    if (line.includes("[Fase 6")) phase = Math.max(phase, 6);
    if (line.includes("PIPELINE POLÍGLOTA COMPLETADO")) phase = PHASES.length;
  }
  return phase;
}

function latestRetry(logs: string[]): number | null {
  let attempt: number | null = null;
  for (const line of logs) {
    const m = /Retry (\d+)\/3/.exec(line);
    if (m) attempt = Number(m[1]);
  }
  return attempt;
}

export default function Home() {
  const [sql, setSql] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [records, setRecords] = useState(5);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [result, setResult] = useState<PipelineResult | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [editorExpanded, setEditorExpanded] = useState(false);

  const resultsRef = useRef<HTMLDivElement>(null);

  const phase = derivePhase(logs);
  const retryAttempt = latestRetry(logs);
  const started = logs.length > 0;
  const status: Status = running ? "running" : failed ? "error" : result ? "done" : started ? "idle" : "idle";
  const canRun = sql.trim().length > 0 && !recordError && !running;
  const editorCompact = (running || (result !== null && !failed)) && !editorExpanded;

  useEffect(() => {
    if (result && resultsRef.current) {
      resultsRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [result]);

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
    setResult(null);
    setEditorExpanded(false);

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
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        for (const raw of events) {
          const eventLine = /^event: (.+)$/m.exec(raw)?.[1];
          const dataLine = /^data: (.+)$/m.exec(raw)?.[1];
          if (!eventLine || !dataLine) continue;

          if (eventLine === "log") {
            const { msg } = JSON.parse(dataLine) as { msg: string };
            setLogs((prev) => [...prev, msg]);
          } else if (eventLine === "resultado") {
            setResult(JSON.parse(dataLine) as PipelineResult);
          } else if (eventLine === "fatal") {
            const { error } = JSON.parse(dataLine) as { error: string };
            setLogs((prev) => [...prev, `[ERROR CRÍTICO] ${error}`]);
            setFatal(error);
            setFailed(true);
          }
        }
      }
    } catch (err) {
      setLogs((prev) => [...prev, `[ERROR CRÍTICO] ${(err as Error).message}`]);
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
    <main className="mx-auto flex max-w-5xl flex-col gap-10 px-6 py-12">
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
        className="flex min-h-[3.5rem] flex-wrap items-center gap-4 border-t border-hairline pt-5"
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
            className="h-11 rounded-full bg-ink px-6 text-sm font-medium text-white transition-colors hover:bg-border-soft hover:text-ink disabled:cursor-not-allowed disabled:bg-border-soft disabled:text-muted"
          >
            {running ? `Ejecutando… (paso ${Math.min(phase + 1, 7)} de 7)` : "Ejecutar pipeline políglota"}
          </button>
        </div>
      </section>

      {!started && !running && (
        <section aria-label="Qué va a pasar" className="flex flex-col gap-4 rounded-2xl border border-hairline p-6">
          <h2 className="text-sm font-medium text-ink">Qué va a pasar cuando ejecutes</h2>
          <ol className="flex flex-col gap-2">
            {PHASES.map((name, i) => (
              <li key={name} className="flex items-baseline gap-3">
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
        <section aria-label="Ejecución" className="flex flex-col gap-4">
          {status === "done" ? (
            <div className="flex items-center gap-3 rounded-full border border-mint/40 bg-mint/10 px-4 py-2">
              <span aria-hidden className="text-sm text-mint-deep">✓</span>
              <span className="text-sm font-medium text-mint-deep">Pipeline completado · 7/7</span>
              <details className="ml-auto">
                <summary className="cursor-pointer text-xs text-muted">Ver log</summary>
                <div className="mt-3">
                  <Console logs={logs} state="done" />
                </div>
              </details>
            </div>
          ) : (
            <>
              {status === "error" && (
                <div className="flex flex-col gap-2 rounded-xl border border-red-600/40 p-4" role="alert">
                  <p className="text-sm font-medium text-red-700">
                    Falló en el paso {Math.min(phase + 1, 7)} de 7 · {PHASES[Math.min(phase, PHASES.length - 1)]}
                  </p>
                  <p className="font-mono text-xs text-red-700/80">{fatal ?? logs[logs.length - 1] ?? ""}</p>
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
              <PhaseProgress
                current={phase}
                running={running}
                failed={failed}
                retryAttempt={retryAttempt}
                lastLine={logs[logs.length - 1] ?? ""}
              />
              <Console logs={logs} state={running ? "running" : failed ? "error" : "done"} />
            </>
          )}
        </section>
      )}

      <div ref={resultsRef}>
        {result && <Results result={result} />}
      </div>
    </main>
  );
}
