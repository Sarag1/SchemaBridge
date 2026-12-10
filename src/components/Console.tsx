"use client";

import { useEffect, useRef } from "react";

interface ConsoleProps {
  logs: string[];
}

export function Console({ logs }: ConsoleProps) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [logs]);

  return (
    <section
      aria-label="Consola de ejecución"
      className="h-64 overflow-y-auto rounded-xl bg-surface-dark p-4"
    >
      {logs.length === 0 ? (
        <p className="font-mono text-xs text-muted-light">
          La consola mostrará en vivo qué agente está trabajando…
        </p>
      ) : (
        <div className="font-mono text-xs leading-relaxed text-white/90">
          {logs.map((line, i) => (
            <p key={i} className="whitespace-pre-wrap">
              {line.startsWith("[Fase") || line.startsWith("  ") ? (
                <span className="text-mint">{line}</span>
              ) : (
                line
              )}
            </p>
          ))}
          <div ref={endRef} />
        </div>
      )}
    </section>
  );
}
