"use client";

import { useEffect, useRef } from "react";

interface ConsoleProps {
  logs: string[];
  state: "running" | "error" | "done";
}

export function Console({ logs, state }: ConsoleProps) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state === "running") {
      endRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [logs, state]);

  return (
    <section
      aria-label="Consola del agente"
      className="overflow-hidden rounded-xl bg-surface-dark"
      aria-busy={state === "running"}
    >
      <header className="flex items-center gap-2 border-b border-white/10 px-4 py-2">
        <span
          aria-hidden
          className={[
            "inline-block h-2 w-2 rounded-full",
            state === "running"
              ? "bg-mint animate-pulse-soft"
              : state === "error"
                ? "bg-red-400"
                : "bg-white/30",
          ].join(" ")}
        />
        <h2 className="text-xs font-medium text-white/80">Consola del agente</h2>
        <span className="ml-auto font-mono text-[11px] text-white/40">{logs.length} líneas</span>
      </header>
      <div className="h-64 overflow-y-auto p-4">
        {logs.length === 0 ? (
          <p className="font-mono text-xs text-muted-light">Esperando la ejecución…</p>
        ) : (
          <div className="font-mono text-xs leading-relaxed">
            {logs.map((line, i) => (
              <p key={i} className={lineClass(line)}>
                {line}
              </p>
            ))}
            <div ref={endRef} />
          </div>
        )}
      </div>
    </section>
  );
}

function lineClass(line: string): string {
  if (line.includes("[ERROR CRÍTICO]") || line.includes("[ERROR")) return "whitespace-pre-wrap break-words text-red-300";
  if (line.includes("Retry ") || line.includes("Reintent")) return "whitespace-pre-wrap break-words text-white/60";
  if (line.startsWith("[Fase") || line.startsWith("  ")) return "whitespace-pre-wrap break-words text-mint";
  if (line.includes("COMPLETADO CON ÉXITO")) return "whitespace-pre-wrap break-words font-medium text-mint";
  return "whitespace-pre-wrap break-words text-white/90";
}
