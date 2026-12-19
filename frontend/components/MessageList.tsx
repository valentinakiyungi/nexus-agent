"use client";

import { useState } from "react";
import { Check, Copy, CornerDownRight } from "lucide-react";
import type { Message } from "@/lib/protocol";
import { AGENT_COLOR, Avatar, CodeRun } from "./bits";
import { Markdown } from "./Markdown";

function time(ts: number) {
  return new Date(ts * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function HowItWorked({ run }: { run: NonNullable<Message["run"]> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3 border-t border-rule pt-2.5">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="text-sm font-semibold text-muted hover:text-ink">
        {open ? "Hide" : "Show"} how the crew got here ({run.steps.length} {run.steps.length === 1 ? "step" : "steps"}, {(run.duration_ms / 1000).toFixed(1)} s)
      </button>
      {open && (
        <ol className="mt-3 space-y-3">
          {run.steps.map((s) => (
            <li key={s.n} className="border-l-2 pl-3" style={{ borderColor: AGENT_COLOR[s.agent] }}>
              <p className="text-[13px] font-semibold" style={{ color: AGENT_COLOR[s.agent] }}>
                {s.n}. {s.agent === "coder" ? "Coder" : "Researcher"}
                {s.attempts && s.attempts > 1 ? <span className="font-normal text-muted"> · {s.attempts} attempts</span> : null}
              </p>
              <p className="text-[14px]">{s.task}</p>
              {s.agent === "coder" && s.code ? (
                <div className="mt-2">
                  <CodeRun code={s.code} result={s.result} />
                </div>
              ) : (
                s.output && (
                  <div className="mt-1.5 text-[13.5px] text-muted">
                    <Markdown text={s.output} />
                  </div>
                )
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

const actionCls =
  "inline-flex items-center gap-1.5 rounded-lg border border-rule px-2.5 py-1 text-[13px] font-semibold text-muted hover:border-ink/30 hover:text-ink";

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className={actionCls}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          /* clipboard blocked: nothing useful to show */
        }
      }}
    >
      {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      {copied ? "Copied" : "Copy answer"}
    </button>
  );
}

export function MessageList({ messages, youId, onFollowUp }: { messages: Message[]; youId?: string; onFollowUp?: () => void }) {
  return (
    <ol className="space-y-5" aria-label="Conversation">
      {messages.map((m, i) => {
        const a = m.author;
        const prev = messages[i - 1];
        // Consecutive messages from one person within 5 minutes read as one block.
        const continued =
          a.kind === "human" && prev?.author.kind === "human" && prev.author.member_id === a.member_id && m.created_at - prev.created_at < 300;
        if (a.kind === "system") {
          return (
            <li key={m.id} className="rounded-lg border border-dashed border-rule px-4 py-2.5 text-[14px] text-muted">
              <Markdown text={m.text} />
            </li>
          );
        }
        if (a.kind === "sandbox") {
          return (
            <li key={m.id}>
              <p className="mb-1.5 text-xs text-muted">
                Sandbox ran {m.requested_by ? `${m.requested_by}'s` : "the"} code · {time(m.created_at)}
              </p>
              <CodeRun code={m.code || ""} result={m.result} />
            </li>
          );
        }
        if (a.kind === "agent") {
          const c = AGENT_COLOR[a.agent];
          return (
            <li key={m.id} className="rounded-2xl border border-rule bg-surface px-5 py-4" style={{ borderLeft: `4px solid ${c}` }}>
              <p className="mb-2 flex items-baseline gap-2 text-[13px]">
                <span className="whitespace-nowrap font-bold" style={{ color: c }}>
                  The crew
                </span>
                <span className="text-muted">
                  answered {m.run ? `${m.run.started_by}: “${m.run.goal.length > 70 ? m.run.goal.slice(0, 70) + "…" : m.run.goal}”` : ""} · {time(m.created_at)}
                </span>
              </p>
              <div className="text-[15px] leading-relaxed">
                <Markdown text={m.text} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <CopyButton text={m.text} />
                {onFollowUp && (
                  <button onClick={onFollowUp} className={actionCls}>
                    <CornerDownRight size={14} aria-hidden="true" />
                    Ask a follow-up
                  </button>
                )}
              </div>
              {m.run && m.run.steps.length > 0 && <HowItWorked run={m.run} />}
            </li>
          );
        }
        const mine = a.member_id === youId;
        if (continued) {
          return (
            <li key={m.id} className="!mt-1.5 pl-10 text-[15px] leading-relaxed break-words">
              <Markdown text={m.text} />
            </li>
          );
        }
        return (
          <li key={m.id} className="flex gap-3">
            <Avatar name={a.name} color={a.color} />
            <div className="min-w-0 flex-1">
              <p className="text-[13px]">
                <span className="font-bold">{mine ? "You" : a.name}</span> <span className="text-muted">{time(m.created_at)}</span>
              </p>
              <div className="mt-0.5 text-[15px] leading-relaxed break-words">
                <Markdown text={m.text} />
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
