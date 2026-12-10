"use client";

import { useEffect, useId, useRef, useState } from "react";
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
  const [manualStep, setManualStep] = useState<number | null>(null);
  const [autoFollow, setAutoFollow] = useState(true);

  const openStep = running
    ? autoFollow
      ? activeStep
      : manualStep
    : failed && manualStep === null
      ? activeStep
      : manualStep;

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
          state === "active" || lines.length === 0
            ? null
            : formatDuration(lines[lines.length - 1].at - lines[0].at);
        const expanded = openStep === index;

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
            onToggle={() => {
              setAutoFollow(false);
              setManualStep(expanded ? null : index);
            }}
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
}: {
  index: number;
  name: string;
  state: StepState;
  duration: string | null;
  lines: LogLine[];
  summary?: StepSummary;
  expanded: boolean;
  onToggle: () => void;
}) {
  const streamEndRef = useRef<HTMLDivElement>(null);

  const bodyId = useId();

  useEffect(() => {
    if (state === "active" && expanded) {
      streamEndRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [lines.length, state, expanded]);

  const hasContent = lines.length > 0 || state !== "pending";
  const showBody = expanded && hasContent;

  return (
    <div
      className={[
        "rounded-xl border transition-colors",
        state === "failed" ? "border-red-600/40" : "border-hairline",
      ].join(" ")}
    >
      <button
        type="button"
        onClick={hasContent ? onToggle : undefined}
        aria-expanded={hasContent ? expanded : undefined}
        aria-controls={hasContent ? bodyId : undefined}
        className={[
          "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors",
          showBody ? "rounded-t-[11px]" : "rounded-[11px]",
          hasContent ? "cursor-pointer hover:bg-surface-soft" : "cursor-default",
        ].join(" ")}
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
              <ChevronIcon direction={expanded ? "up" : "down"} />
            </span>
          )}
        </span>
      </button>

      {hasContent && (
        <div
          id={bodyId}
          inert={!showBody}
          className={[
            "grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
            showBody ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
          ].join(" ")}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="flex flex-col gap-3 border-t border-hairline px-4 py-3">
              {summary ? (
                <SummaryBlock summary={summary} />
              ) : (
                state === "active" && lines.length === 0 && <SummarySkeleton />
              )}
              {lines.length === 0 ? (
                <p className="font-mono text-xs text-muted-light">Esperando actividad…</p>
              ) : (
                <div className="flex max-h-56 flex-col gap-1 overflow-y-auto font-mono text-xs leading-relaxed">
                  {lines.map((line, i) => (
                    <p key={i} className={`line-clamp-3 break-words ${lineClass(line.msg)}`}>
                      {line.msg}
                    </p>
                  ))}
                  <div ref={streamEndRef} />
                </div>
              )}
            </div>
          </div>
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
      className={`h-3.5 w-3.5 transition-transform duration-200 motion-reduce:transition-none ${direction === "up" ? "rotate-180" : ""}`}
    >
      <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const MIN_RING_FRACTION = 0.08;

export function ProgressRing({
  completed,
  total,
  status,
}: {
  completed: number;
  total: number;
  status: "running" | "failed";
}) {
  const fraction = Math.min(Math.max(completed / total, MIN_RING_FRACTION), 1);

  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      strokeWidth="2.5"
      aria-hidden
      className={[
        "h-5 w-5 shrink-0",
        status === "failed" ? "text-red-400" : "animate-spin motion-reduce:animate-none",
      ].join(" ")}
    >
      <circle cx="10" cy="10" r="8" stroke="currentColor" strokeOpacity="0.25" />
      <circle
        cx="10"
        cy="10"
        r="8"
        stroke="currentColor"
        strokeLinecap="round"
        pathLength="100"
        strokeDasharray="100"
        strokeDashoffset={100 - fraction * 100}
        transform="rotate(-90 10 10)"
        className={[
          "transition-[stroke-dashoffset] duration-500 ease-out motion-reduce:transition-none",
          status === "running" ? "stroke-mint" : "",
        ].join(" ")}
      />
    </svg>
  );
}

function SummarySkeleton() {
  return (
    <div role="status" className="animate-fade-in-up rounded-lg bg-surface-soft/60 p-3">
      <span className="sr-only">Generando resumen del paso</span>
      <div aria-hidden className="flex flex-col gap-2">
        <div className="skeleton-shimmer h-3 w-2/3 rounded-full" />
        <div className="skeleton-shimmer h-3 w-1/2 rounded-full" />
        <div className="mt-1 flex flex-wrap gap-2">
          <div className="h-6 w-20 animate-pulse-soft rounded-full bg-hairline" />
          <div className="h-6 w-14 animate-pulse-soft rounded-full bg-hairline [animation-delay:150ms]" />
          <div className="h-6 w-24 animate-pulse-soft rounded-full bg-hairline [animation-delay:300ms]" />
        </div>
      </div>
    </div>
  );
}

function SummaryBlock({ summary }: { summary: StepSummary }) {
  return (
    <div className="animate-fade-in-up rounded-lg bg-surface-soft/60 p-3">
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
      {summary.note && <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted">{summary.note}</p>}
    </div>
  );
}

function lineClass(line: string): string {
  if (line.includes("[ERROR CRÍTICO]") || line.includes("[ERROR")) return "whitespace-pre-wrap break-words text-red-600";
  if (line.includes("Retry ") || line.includes("Reintent")) return "whitespace-pre-wrap break-words text-muted";
  if (line.includes("COMPLETADO CON ÉXITO")) return "whitespace-pre-wrap break-words font-medium text-mint-deep";
  return "whitespace-pre-wrap break-words text-ink-soft";
}
