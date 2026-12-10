export const PHASES = [
  "Detección de dialecto",
  "Validación y corrección",
  "Esquema real",
  "Poblado sintético",
  "MongoDB",
  "Cassandra",
  "Neo4j",
] as const;

export function phaseDescription(index: number): string {
  switch (index) {
    case 0:
      return "patrones ponderados deciden MySQL o PostgreSQL";
    case 1:
      return "validación en Docker y autocorrección con Gemini si hay errores";
    case 2:
      return "el DDL se materializa y se inspecciona information_schema";
    case 3:
      return "N filas por tabla en orden topológico, respetando FK";
    case 4:
      return "colecciones: qué se embebe y qué se referencia";
    case 5:
      return "tablas CQL desnormalizadas con partition keys";
    case 6:
      return "entidades como nodos y FK como relaciones";
    default:
      return "";
  }
}

export interface LogLine {
  msg: string;
  at: number;
}

/** Maps a log line to the pipeline step (0-based) it belongs to. */
export function assignStep(msg: string): number {
  if (msg.includes("[Fase 1]")) return 1;
  if (msg.includes("[Fase 2]")) return 2;
  if (msg.includes("[Fase 3]") || msg.includes("[SQL]")) return 3;
  if (msg.includes("[Fase 4")) return 4;
  if (msg.includes("[Fase 5")) return 5;
  if (msg.includes("[Fase 6")) return 6;
  if (msg.includes("COMPLETADO CON ÉXITO")) return 7;
  return 0;
}

/** Completed steps: 0 = nothing yet, PHASES.length = all done. */
export function derivePhase(logs: LogLine[]): number {
  let phase = 0;
  for (const { msg } of logs) {
    if (msg.startsWith("Dialecto detectado")) phase = Math.max(phase, 1);
    if (msg.includes("[Fase 1]")) phase = Math.max(phase, 1);
    if (msg.includes("[Fase 2]")) phase = Math.max(phase, 2);
    if (msg.includes("[Fase 3]")) phase = Math.max(phase, 3);
    if (msg.includes("[Fase 4")) phase = Math.max(phase, 4);
    if (msg.includes("[Fase 5")) phase = Math.max(phase, 5);
    if (msg.includes("[Fase 6")) phase = Math.max(phase, 6);
    if (msg.includes("PIPELINE POLÍGLOTA COMPLETADO")) phase = PHASES.length;
  }
  return phase;
}

export function latestRetry(logs: LogLine[]): number | null {
  let attempt: number | null = null;
  for (const { msg } of logs) {
    const m = /Retry (\d+)\/3/.exec(msg);
    if (m) attempt = Number(m[1]);
  }
  return attempt;
}

export function stepLogs(logs: LogLine[], step: number): LogLine[] {
  return logs.filter((l) => assignStep(l.msg) === step);
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}
