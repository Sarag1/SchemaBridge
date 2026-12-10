"use client";

export const PHASES = [
  "Detección de dialecto",
  "Validación y corrección",
  "Esquema real (information_schema)",
  "Poblado sintético",
  "MongoDB",
  "Cassandra",
  "Neo4j",
] as const;

interface PhaseProgressProps {
  current: number; // 0 = not started, PHASES.length = done
  running: boolean;
  failed: boolean;
}

export function PhaseProgress({ current, running, failed }: PhaseProgressProps) {
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-1" aria-label="Progreso del pipeline">
      {PHASES.map((phase, index) => {
        const done = index < current;
        const active = index === current && running;
        return (
          <li key={phase} className="flex items-center gap-2">
            <span
              aria-hidden
              className={[
                "inline-block h-2 w-2 rounded-full",
                failed && index === current ? "bg-red-500" : done ? "bg-mint" : active ? "bg-ink animate-pulse-soft" : "bg-hairline",
              ].join(" ")}
            />
            <span className={done ? "text-xs text-ink" : active ? "text-xs font-medium text-ink" : "text-xs text-muted"}>
              {phase}
            </span>
            {index < PHASES.length - 1 && <span aria-hidden className="text-muted-light">·</span>}
          </li>
        );
      })}
    </ol>
  );
}
