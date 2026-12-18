import { Square } from "lucide-react";
import type { LiveRun } from "@/lib/state";
import { AGENT_COLOR, CodeRun } from "./bits";
import { CrewRelay } from "./CrewRelay";
import { Markdown } from "./Markdown";

export function RunPanel({ run, onStop, geminiReady, browserMode }: { run?: LiveRun; onStop: () => void; geminiReady: boolean; browserMode: boolean }) {
  const active = run && (run.status === "running" || run.status === "stopping");
  return (
    <section aria-labelledby="crew-h" className="rounded-2xl border border-rule bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-3.5">
        <h2 id="crew-h" className="text-[15px] font-bold">The crew</h2>
        {active ? (
          <button
            onClick={onStop}
            disabled={run.status === "stopping"}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rule px-3 py-1.5 text-sm font-semibold text-error hover:border-error disabled:opacity-50"
          >
            <Square size={12} fill="currentColor" aria-hidden="true" />
            {run.status === "stopping" ? "Stopping…" : "Stop"}
          </button>
        ) : (
          <span className="text-sm text-muted">{geminiReady ? "Ready" : browserMode ? "Needs your Gemini key" : "Needs a Gemini key on the server"}</span>
        )}
      </div>

      <div className="px-5 pb-5 pt-4">
        <CrewRelay agents={run?.agents} />

        {!run && (
          <p className="mt-5 text-[14.5px] leading-relaxed text-muted">
            Switch on <strong className="text-ink">Ask the crew</strong> and describe a goal. The Planner splits it into steps, the
            Researcher and Coder work through them, and the Reviewer writes the answer. Everyone in this workspace watches it happen.
          </p>
        )}

        {run && (
          <div className="mt-5 space-y-4">
            <div>
              <p className="text-xs text-muted">{run.startedBy} asked</p>
              <p className="mt-0.5 font-semibold leading-snug">{run.goal}</p>
            </div>

            {run.steps.length > 0 && (
              <ol className="space-y-3">
                {run.steps.map((s) => {
                  const c = AGENT_COLOR[s.agent];
                  return (
                    <li key={s.n} className="border-l-2 pl-3" style={{ borderColor: s.status === "pending" ? "var(--rule)" : c, ["--c" as string]: c }}>
                      <div className="flex items-baseline gap-2 text-[13px]">
                        <span className="font-semibold" style={{ color: c }}>
                          {s.n}. {s.agent === "coder" ? "Coder" : "Researcher"}
                        </span>
                        <span className="text-muted">{s.status === "pending" ? "up next" : s.status === "working" ? "working" : s.status === "error" ? "had a problem" : "done"}</span>
                      </div>
                      <p className="mt-0.5 text-[14px] leading-snug">{s.task}</p>
                      {s.agent === "researcher" && s.text && (
                        <div className={`mt-2 max-h-64 overflow-auto rounded-lg bg-soft/60 px-3 py-2 text-[13.5px] leading-relaxed ${s.status === "working" ? "caret" : ""}`}>
                          <Markdown text={s.text} />
                        </div>
                      )}
                      {s.agent === "coder" &&
                        s.attempts.map((a) => (
                          <div key={a.attempt} className="mt-2">
                            {a.attempt > 1 && <p className="mb-1 text-xs text-muted">Fixed the error, attempt {a.attempt}</p>}
                            <CodeRun code={a.code} result={a.result} />
                          </div>
                        ))}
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

            {run.status === "finished" && <p className="text-sm text-muted">Finished in {((run.durationMs ?? 0) / 1000).toFixed(1)} s. The answer is in the conversation.</p>}
            {run.status === "stopped" && <p className="text-sm text-muted">Stopped before finishing.</p>}
            {run.status === "failed" && <p className="text-sm text-error">{run.error}</p>}
          </div>
        )}
      </div>
    </section>
  );
}
