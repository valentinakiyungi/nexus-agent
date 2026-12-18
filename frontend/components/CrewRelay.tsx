// The crew as a relay: four stations, the active one lit in its own colour.
import { AGENTS, type AgentKey } from "@/lib/protocol";
import type { AgentState } from "@/lib/state";
import { AGENT_COLOR } from "./bits";

const LABEL: Record<AgentState, string> = { idle: "Waiting", working: "Working", done: "Done", error: "Had a problem" };

export function CrewRelay({ agents, compact = false }: { agents?: Record<AgentKey, AgentState>; compact?: boolean }) {
  return (
    <ol className="relative grid grid-cols-4" aria-label="Crew">
      <span className="absolute left-[12.5%] right-[12.5%] top-[15px] h-px bg-rule" aria-hidden="true" />
      {AGENTS.map((a) => {
        const s = agents?.[a.key] ?? "idle";
        const c = AGENT_COLOR[a.key];
        return (
          <li key={a.key} className="relative flex flex-col items-center text-center" style={{ ["--c" as string]: c }}>
            <span
              className={`relative z-10 flex h-[30px] w-[30px] items-center justify-center rounded-full border-2 text-[11px] font-bold ${s === "working" ? "station-working" : ""}`}
              style={{
                borderColor: s === "idle" ? "var(--rule)" : c,
                background: s === "done" || s === "working" ? c : "var(--surface)",
                color: s === "done" || s === "working" ? "var(--surface)" : s === "error" ? "var(--error)" : c,
              }}
              aria-hidden="true"
            >
              {s === "done" ? "✓" : s === "error" ? "!" : a.name[0]}
            </span>
            <span className="mt-1.5 text-[13px] font-semibold" style={{ color: s === "idle" ? "var(--ink)" : c }}>
              {a.name}
            </span>
            {!compact && <span className="text-[11.5px] leading-tight text-muted">{agents ? LABEL[s] : a.does}</span>}
            <span className="sr-only">{LABEL[s]}</span>
          </li>
        );
      })}
    </ol>
  );
}
