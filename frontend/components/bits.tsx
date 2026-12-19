"use client";

import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { AgentKey, CodeResult } from "@/lib/protocol";

export const AGENT_COLOR: Record<AgentKey, string> = {
  planner: "var(--planner)",
  researcher: "var(--researcher)",
  coder: "var(--coder)",
  reviewer: "var(--reviewer)",
};

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" className="shrink-0">
      <rect width="32" height="32" rx="8" fill="var(--ink)" />
      <circle cx="9" cy="16" r="3.2" fill="var(--planner)" />
      <circle cx="16" cy="9.5" r="3.2" fill="var(--researcher)" />
      <circle cx="16" cy="22.5" r="3.2" fill="var(--coder)" />
      <circle cx="23" cy="16" r="3.2" fill="var(--reviewer)" />
      <path d="M11.6 14.3l2.2-2.4M11.6 17.7l2.2 2.4M18.2 11.9l2.2 2.4M18.2 20.1l2.2-2.4" stroke="var(--paper)" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function Avatar({ name, color, size = 28, title }: { name: string; color: string; size?: number; title?: string }) {
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
      style={{ background: color, width: size, height: size }}
      title={title ?? name}
      aria-hidden="true"
    >
      {initials || "?"}
    </span>
  );
}

/** The line of a traceback that says what went wrong, e.g. "NameError: name 'x' is not defined". */
export function errorSummary(result: CodeResult): string {
  if (result.timed_out) return "Hit the time limit";
  const lines = (result.stderr || "").trim().split("\n").map((l) => l.trim()).filter(Boolean);
  const named = [...lines].reverse().find((l) => /^[A-Za-z_.]*(Error|Exception|Interrupt|Exit)\b/.test(l));
  return named ?? lines.at(-1) ?? `Exited with code ${result.exit_code}`;
}

export function CodeRun({ code, result, folded = false }: { code: string; result?: CodeResult; folded?: boolean }) {
  // Follows `folded` until the reader opens or hides it themselves.
  const [choice, setOpen] = useState<boolean | null>(null);
  const open = choice ?? !folded;
  const failed = !!result && result.exit_code !== 0;

  if (!open && result) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2 rounded-lg border border-rule bg-surface px-3 py-2 text-left text-[13px] hover:border-ink/30"
        aria-expanded="false"
      >
        <ChevronRight size={14} className="shrink-0 text-muted" aria-hidden="true" />
        <span className={`shrink-0 font-semibold ${failed ? "text-error" : "text-ok"}`}>{failed ? "Failed" : "Ran"}</span>
        <span className="truncate font-mono text-[12px] text-muted">{failed ? errorSummary(result) : (result.stdout.trim().split("\n").at(-1) ?? "")}</span>
      </button>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-rule bg-surface">
      {folded && (
        <button onClick={() => setOpen(false)} className="w-full border-b border-rule px-3 py-1.5 text-left text-xs font-semibold text-muted hover:text-ink" aria-expanded="true">
          Hide this attempt
        </button>
      )}
      <pre className="max-h-72 overflow-auto bg-soft/60 px-3 py-2.5 font-mono text-[12.5px] leading-relaxed">{code}</pre>
      {result ? (
        <div className="border-t border-rule">
          <div className="flex items-center justify-between gap-3 px-3 pt-2 text-xs text-muted">
            <span className={failed ? "font-semibold text-error" : "font-semibold text-ok"}>
              {result.timed_out ? "Stopped at the time limit" : failed ? errorSummary(result) : "Ran successfully"}
            </span>
            <span className="shrink-0 tabular-nums">{result.duration_ms} ms</span>
          </div>
          {result.stdout && <pre className="max-h-72 overflow-auto px-3 py-2 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap">{result.stdout}</pre>}
          {result.stderr && (
            <details className="px-3 pb-2" open={!failed}>
              <summary className="cursor-pointer py-1 text-xs font-semibold text-muted hover:text-ink">{failed ? "Full error" : "Warnings"}</summary>
              <pre className="max-h-56 overflow-auto font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-error">{result.stderr}</pre>
            </details>
          )}
          {!result.stdout && !result.stderr && <p className="px-3 py-2 text-sm text-muted">No output.</p>}
        </div>
      ) : (
        <div className="flex items-center gap-2 border-t border-rule px-3 py-2 text-sm text-muted">
          <span className="h-2 w-2 animate-pulse rounded-full bg-coder motion-reduce:animate-none" />
          Running…
        </div>
      )}
    </div>
  );
}

/** Re-renders every `ms` while `active`, returning the current time. */
export function useNow(active: boolean, ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return now;
}

export function formatDuration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}
