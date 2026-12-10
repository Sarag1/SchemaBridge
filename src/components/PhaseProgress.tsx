"use client";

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

interface PhaseProgressProps {
  current: number; // completed steps: 0 = none, PHASES.length = all done
  running: boolean;
  failed: boolean;
  retryAttempt: number | null;
  lastLine: string;
}

export function PhaseProgress({ current, running, failed, retryAttempt, lastLine }: PhaseProgressProps) {
  const activeIndex = Math.min(current, PHASES.length - 1);

  return (
    <div className="flex flex-col gap-3" aria-label="Progreso del pipeline">
      <div className="flex flex-col gap-1">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-light">
          Preparar SQL <span className="mx-1 text-hairline">·</span> pasos 1–4
        </p>
        <StepRow from={0} to={4} current={current} running={running} failed={failed} />
        <p className="mt-2 text-[11px] font-medium uppercase tracking-wide text-muted-light">
          Migrar <span className="mx-1 text-hairline">·</span> pasos 5–7
        </p>
        <StepRow from={4} to={7} current={current} running={running} failed={failed} />
      </div>
      <p aria-live="polite" className="min-h-5 text-xs text-muted">
        {running
          ? retryAttempt
            ? `Paso ${activeIndex + 1} de 7 · ${PHASES[activeIndex]} — reintentando automáticamente (intento ${Math.min(retryAttempt + 1, 3)} de 3)`
            : `Paso ${activeIndex + 1} de 7 · ${PHASES[activeIndex]}${lastLine ? ` — ${truncate(lastLine)}` : ""}`
          : failed
            ? `Detenido en el paso ${activeIndex + 1} de 7 · ${PHASES[activeIndex]}`
            : ""}
      </p>
    </div>
  );
}

function StepRow({
  from,
  to,
  current,
  running,
  failed,
}: {
  from: number;
  to: number;
  current: number;
  running: boolean;
  failed: boolean;
}) {
  return (
    <div className="flex items-center gap-1">
      {Array.from({ length: to - from }, (_, i) => {
        const index = from + i;
        const done = index < current;
        const active = index === current && running;
        const errorHere = failed && index === current;
        return (
          <div key={index} className="flex flex-1 flex-col items-center gap-1.5">
            <div className="flex w-full items-center">
              {i > 0 && <span aria-hidden className="h-px flex-1 bg-hairline" />}
              <span
                aria-hidden
                aria-current={active ? "step" : undefined}
                className={[
                  "flex h-6 w-6 items-center justify-center rounded-full border font-mono text-[11px]",
                  errorHere
                    ? "border-red-600 bg-red-600 text-white"
                    : done
                      ? "border-mint bg-mint text-ink"
                      : active
                        ? "border-ink text-ink"
                        : "border-hairline text-muted-light",
                ].join(" ")}
              >
                {errorHere ? "✕" : done ? "✓" : index + 1}
              </span>
              {i < to - from - 1 && <span aria-hidden className="h-px flex-1 bg-hairline" />}
            </div>
            <span className={done || active ? "text-[11px] text-ink" : "text-[11px] text-muted"}>
              {PHASES[index]}
            </span>
            {active && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-mint animate-pulse-soft" />}
          </div>
        );
      })}
    </div>
  );
}

function truncate(line: string, max = 60): string {
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}
