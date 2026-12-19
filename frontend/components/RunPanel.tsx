"use client";

import { KeyRound, Square } from "lucide-react";
import type { LiveRun } from "@/lib/state";
import { AGENT_COLOR, CodeRun, formatDuration, useNow } from "./bits";
import { CrewRelay } from "./CrewRelay";
import { Markdown } from "./Markdown";

const STEP_STATUS = { pending: "up next", working: "working", done: "done", error: "had a problem" } as const;

function Progress({ run }: { run: LiveRun }) {
  const active = run.status === "running" || run.status === "stopping";
  const now = useNow(active);
  const total = run.steps.length;
  const done = run.steps.filter((s) => s.status === "done" || s.status === "error").length;
  // Planning, the steps, then the review: each counts as one unit of progress.
  const units = total + 2;
  const finished = (total ? 1 : 0) + done + (run.review && run.agents.reviewer === "done" ? 1 : 0);
  const pct = run.status === "finished" ? 100 : Math.max(4, Math.round((finished / units) * 100));
  const working = run.steps.find((s) => s.status === "working");
  const label = !active
    ? run.status === "finished"
      ? `Finished in ${formatDuration(run.durationMs ?? 0)}`
      : run.status === "stopped"
        ? "Stopped"
        : "Couldn't finish"
    : run.status === "stopping"
      ? "Stopping…"
      : !total
        ? "Planning the steps"
        : working
          ? `Step ${working.n} of ${total}`
          : run.agents.reviewer === "working"
            ? "Writing the answer"
            : `Step ${Math.min(done + 1, total)} of ${total}`;

  return (
    <div className="mt-5">
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="font-semibold" aria-live="polite">
          {label}
        </span>
        {active && <span className="tabular-nums text-muted">{formatDuration(now - run.startedAt)}</span>}
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-rule" aria-hidden="true">
        <div
          className="h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none"
          style={{ width: `${pct}%`, background: run.status === "failed" ? "var(--error)" : "var(--ink)" }}
        />
      </div>
    </div>
  );
}

export function RunPanel({
  run,
  onStop,
  onAddKey,
  geminiReady,
  browserMode,
}: {
  run?: LiveRun;
  onStop: () => void;
  onAddKey?: () => void;
  geminiReady: boolean;
  browserMode: boolean;
}) {
  const active = run && (run.status === "running" || run.status === "stopping");
  return (
    <section aria-labelledby="crew-h" className="rounded-2xl border border-rule bg-surface">
      <div className="flex min-h-[54px] items-center justify-between gap-3 border-b border-rule px-5 py-2.5">
        <h2 id="crew-h" className="text-[15px] font-bold">
          The crew
        </h2>
        {active ? (
          <button
            onClick={onStop}
            disabled={run.status === "stopping"}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rule px-3 py-1.5 text-sm font-semibold text-error hover:border-error disabled:opacity-50"
          >
            <Square size={12} fill="currentColor" aria-hidden="true" />
            {run.status === "stopping" ? "Stopping…" : "Stop"}
          </button>
        ) : geminiReady ? (
          <span className="inline-flex items-center gap-1.5 text-sm text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-ok" aria-hidden="true" />
            Ready
          </span>
        ) : browserMode && onAddKey ? (
          <button onClick={onAddKey} className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-3 py-1.5 text-sm font-semibold text-paper hover:opacity-90">
            <KeyRound size={14} aria-hidden="true" />
            Add Gemini key
          </button>
        ) : (
          <span className="text-sm text-muted">Needs a Gemini key on the server</span>
        )}
      </div>

      <div className="px-5 pb-5 pt-4">
        <CrewRelay agents={run?.agents} />

        {!run && (
          <p className="mt-5 text-[14.5px] leading-relaxed text-muted">
            Give the crew a goal in the box below. The Planner splits it into steps, the Researcher and Coder work through them, and the
            Reviewer writes the answer{browserMode ? "." : ". Everyone in this workspace watches it happen."}
          </p>
        )}

        {run && (
          <>
            <Progress run={run} />
            <div className="mt-5 space-y-4">
              <div>
                <p className="text-xs text-muted">{run.startedBy} asked</p>
                <p className="mt-0.5 font-semibold leading-snug">{run.goal}</p>
              </div>

              {run.steps.length > 0 && (
                <ol className="space-y-4">
                  {run.steps.map((s) => {
                    const c = AGENT_COLOR[s.agent];
                    const last = s.attempts.length;
                    return (
                      <li key={s.n} className={`border-l-2 pl-3 ${s.status === "pending" ? "opacity-60" : ""}`} style={{ borderColor: s.status === "pending" ? "var(--rule)" : c }}>
                        <div className="flex items-baseline gap-2 text-[13px]">
                          <span className="font-semibold" style={{ color: c }}>
                            {s.n}. {s.agent === "coder" ? "Coder" : "Researcher"}
                          </span>
                          <span className={s.status === "error" ? "text-error" : "text-muted"}>
                            {STEP_STATUS[s.status]}
                            {s.agent === "coder" && last > 1 ? `, attempt ${last}` : ""}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[14px] leading-snug">{s.task}</p>
                        {s.agent === "researcher" && s.text && (
                          <div className={`mt-2 max-h-64 overflow-auto rounded-lg bg-soft/60 px-3 py-2 text-[13.5px] leading-relaxed ${s.status === "working" ? "caret" : ""}`} style={{ ["--c" as string]: c }}>
                            <Markdown text={s.text} />
                          </div>
                        )}
                        {s.agent === "coder" && (
                          <div className="mt-2 space-y-1.5">
                            {s.attempts.map((a) => (
                              <CodeRun key={a.attempt} code={a.code} result={a.result} folded={a.attempt < last} />
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}

              {(run.agents.reviewer === "working" || run.review) && (
                <div className="border-l-2 pl-3" style={{ borderColor: "var(--reviewer)", ["--c" as string]: "var(--reviewer)" }}>
                  <p className="text-[13px] font-semibold text-reviewer">Reviewer</p>
                  <div className={`mt-1 text-[14px] leading-relaxed ${run.agents.reviewer === "working" ? "caret" : ""}`}>
                    {run.review ? <Markdown text={run.review} /> : <span className="text-muted">Checking the work…</span>}
                  </div>
                </div>
              )}

              {run.status === "finished" && <p className="text-sm text-muted">The answer is in the conversation.</p>}
              {run.status === "stopped" && <p className="text-sm text-muted">Stopped before finishing. Ask again whenever you&apos;re ready.</p>}
              {run.status === "failed" && <p className="text-sm text-error">{run.error}</p>}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
