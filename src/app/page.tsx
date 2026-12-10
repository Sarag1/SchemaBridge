"use client";

import { useState } from "react";
import { Console } from "@/components/Console";
import { Editor } from "@/components/Editor";
import { PHASES, PhaseProgress } from "@/components/PhaseProgress";
import { Results } from "@/components/Results";
import type { PipelineResult } from "@/types/pipeline";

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

export default function Home() {
  const [sql, setSql] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [records, setRecords] = useState(5);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [result, setResult] = useState<PipelineResult | null>(null);

  const phase = derivePhase(logs);
  const canRun = sql.trim().length > 0 && !recordError && !running;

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
            setFailed(true);
          }
        }
      }
    } catch (err) {
      setLogs((prev) => [...prev, `[ERROR CRÍTICO] ${(err as Error).message}`]);
      setFailed(true);
    } finally {
      setRunning(false);
    }
  }

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-4xl font-light tracking-tight text-ink">SchemaBridge</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-muted">
          Detecta el dialecto del script SQL, corrige sus errores con agentes IA, puebla las tablas
          con la cantidad de registros que elijas y migra hacia MongoDB, Apache Cassandra y Neo4j.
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
      />

      <section aria-label="Controles de ejecución" className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <label htmlFor="records" className="text-sm text-ink">
            Registros por tabla
          </label>
          <input
            id="records"
            type="number"
            min={1}
            max={50}
            value={records}
            onChange={(e) => updateRecords(Number(e.target.value))}
            className="h-11 w-20 rounded-lg border border-hairline bg-white px-3 text-sm text-ink"
          />
          {recordError && <p className="text-xs text-red-600">{recordError}</p>}
        </div>
        <button
          type="button"
          onClick={runPipeline}
          disabled={!canRun}
          className="h-11 rounded-full bg-ink px-6 text-sm font-medium text-white transition-colors hover:bg-border-soft hover:text-ink disabled:cursor-not-allowed disabled:bg-border-soft disabled:text-muted"
        >
          {running ? "Ejecutando pipeline…" : "Ejecutar pipeline políglota"}
        </button>
        <PhaseProgress current={phase} running={running} failed={failed} />
      </section>

      <Console logs={logs} />

      {result && <Results result={result} />}

      {!result && !running && logs.length === 0 && (
        <p className="text-sm text-muted-light">
          Levanta los contenedores con <code className="font-mono text-xs">docker compose up -d --wait</code>,
          carga un script (o usa una demo con errores) y ejecuta el pipeline.
        </p>
      )}
    </main>
  );
}
