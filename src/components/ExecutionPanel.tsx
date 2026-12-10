"use client";

import { useEffect, useRef, useState } from "react";
import {
  PHASES,
  formatDuration,
  stepLogs,
  type LogLine,
} from "@/components/phases";
import type { StepSummary } from "@/types/pipeline";

interface ExecutionPanelProps {
  logs: LogLine[];
  phase: number; // completed steps
  running: boolean;
  failed: boolean;
  summaries: Record<number, StepSummary>;
}

type StepState = "pending" | "active" | "done" | "failed";

export function ExecutionPanel({ logs, phase, running, failed, summaries }: ExecutionPanelProps) {
  const activeStep = Math.min(phase, PHASES.length - 1);
  const [openStep, setOpenStep] = useState<number | null>(null);
  const activeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (running) setOpenStep(activeStep);
  }, [activeStep, running]);

  return (
    <section aria-label="Ejecución paso a paso" className="flex flex-col gap-2">
      {PHASES.map((name, index) => {
        const state: StepState =
          failed && index === phase
            ? "failed"
            : index < phase
              ? "done"
              : running && index === phase
                ? "active"
                : "pending";
        const lines = stepLogs(logs, index);
        const duration =
          lines.length > 0 ? formatDuration(lines[lines.length - 1].at - lines[0].at) : null;
        const expanded = running ? openStep === index : openStep === index;

        return (
          <StepRow
            key={name}
            index={index}
            name={name}
            state={state}
            duration={duration}
            lines={lines}
            summary={summaries[index]}
            expanded={expanded}
            onToggle={() => setOpenStep(expanded ? null : index)}
            onActiveRef={index === activeStep && running ? activeRef : undefined}
          />
        );
      })}
    </section>
  );
}

function StepRow({
  index,
  name,
  state,
  duration,
  lines,
  summary,
  expanded,
  onToggle,
  onActiveRef,
}: {
  index: number;
  name: string;
  state: StepState;
  duration: string | null;
  lines: LogLine[];
  summary?: StepSummary;
  expanded: boolean;
  onToggle: () => void;
  onActiveRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const streamEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state === "active") {
      streamEndRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [lines.length, state]);

  const hasContent = lines.length > 0 || state !== "pending";

  return (
    <div
      ref={state === "active" ? onActiveRef : undefined}
      className={[
        "rounded-xl border transition-colors",
        state === "active" ? "border-ink" : "border-hairline",
      ].join(" ")}
    >
      <button
        type="button"
        onClick={hasContent ? onToggle : undefined}
        aria-expanded={expanded}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center">
          {state === "active" && <span className="h-2.5 w-2.5 rounded-full bg-mint animate-pulse-soft" />}
          {state === "done" && <CheckIcon className="h-4 w-4 text-mint-deep" />}
          {state === "failed" && <XIcon className="h-4 w-4 text-red-600" />}
          {state === "pending" && <span className="h-2 w-2 rounded-full bg-hairline" />}
        </span>
        <span className="font-mono text-xs text-muted-light">{index + 1}</span>
        <span
          className={[
            "text-sm",
            state === "active" ? "font-medium text-ink" : state === "failed" ? "text-red-700" : "text-ink",
          ].join(" ")}
        >
          {name}
        </span>
        {summary && <span className="hidden truncate text-xs text-muted sm:block">{summary.headline}</span>}
        <span className="ml-auto flex shrink-0 items-center gap-3">
          {duration && <span className="font-mono text-[11px] text-muted-light">{duration}</span>}
          {hasContent && (
            <span aria-hidden className="text-muted-light">
              {expanded ? <ChevronIcon direction="up" /> : <ChevronIcon direction="down" />}
            </span>
          )}
        </span>
      </button>

      {expanded && hasContent && (
        <div className="border-t border-hairline px-4 py-3">
          {summary && <SummaryBlock summary={summary} />}
          {lines.length === 0 ? (
            <p className="font-mono text-xs text-muted-light">Esperando actividad…</p>
          ) : (
            <div className="flex max-h-56 flex-col gap-1 overflow-y-auto font-mono text-xs leading-relaxed">
              {lines.map((line, i) => (
                <p key={i} className={`animate-fade-in-up ${lineClass(line.msg)}`}>
                  {line.msg}
                </p>
              ))}
              <div ref={streamEndRef} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className={className}>
      <path d="M3 8.5l3.5 3.5L13 4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function XIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className={className}>
      <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
    </svg>
  );
}

function ChevronIcon({ direction }: { direction: "up" | "down" }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden
      className={`h-3.5 w-3.5 ${direction === "up" ? "rotate-180" : ""}`}
    >
      <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SummaryBlock({ summary }: { summary: StepSummary }) {
  return (
    <div className="mb-3 rounded-lg bg-surface-soft/60 p-3">
      <p className="text-xs font-medium text-ink">{summary.headline}</p>
      {summary.items.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {summary.items.map((item) => (
            <span
              key={`${item.label}-${item.value}`}
              className="rounded-full bg-white px-2.5 py-1 font-mono text-[11px] text-ink shadow-[0_0_0_1px_var(--color-hairline)]"
            >
              {item.label}: <strong className="font-medium">{item.value}</strong>
            </span>
          ))}
        </div>
      )}
      {summary.note && <p className="mt-2 text-xs leading-relaxed text-muted">{summary.note}</p>}
    </div>
  );
}

function lineClass(line: string): string {
  if (line.includes("[ERROR CRÍTICO]") || line.includes("[ERROR")) return "whitespace-pre-wrap text-red-600";
  if (line.includes("Retry ") || line.includes("Reintent")) return "whitespace-pre-wrap text-muted";
  if (line.includes("COMPLETADO CON ÉXITO")) return "whitespace-pre-wrap font-medium text-mint-deep";
  return "whitespace-pre-wrap text-ink-soft";
}
