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

export function Avatar({ name, color, size = 28 }: { name: string; color: string; size?: number }) {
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
      title={name}
      aria-hidden="true"
    >
      {initials || "?"}
    </span>
  );
}

export function CodeRun({ code, result, label, color = "var(--coder)" }: { code: string; result?: CodeResult; label?: string; color?: string }) {
  const failed = result && result.exit_code !== 0;
  return (
    <div className="overflow-hidden rounded-lg border border-rule bg-surface">
      {label && <div className="border-b border-rule px-3 py-1.5 text-xs font-semibold" style={{ color }}>{label}</div>}
      <pre className="max-h-72 overflow-auto bg-soft/60 px-3 py-2.5 font-mono text-[12.5px] leading-relaxed">{code}</pre>
      {result ? (
        <div className="border-t border-rule">
          <div className="flex items-center justify-between px-3 pt-2 text-xs text-muted">
            <span className={failed ? "font-semibold text-error" : "font-semibold text-ok"}>
              {result.timed_out ? "Stopped (time limit)" : failed ? `Failed (exit ${result.exit_code})` : "Ran successfully"}
            </span>
            <span>{result.duration_ms} ms</span>
          </div>
          {result.stdout && <pre className="max-h-72 overflow-auto px-3 py-2 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap">{result.stdout}</pre>}
          {result.stderr && <pre className="max-h-56 overflow-auto px-3 py-2 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap text-error">{result.stderr}</pre>}
          {!result.stdout && !result.stderr && <p className="px-3 py-2 text-sm text-muted">No output.</p>}
        </div>
      ) : (
        <div className="flex items-center gap-2 border-t border-rule px-3 py-2 text-sm text-muted">
          <span className="h-2 w-2 animate-pulse rounded-full motion-reduce:animate-none" style={{ background: color }} />
          Running…
        </div>
      )}
    </div>
  );
}
