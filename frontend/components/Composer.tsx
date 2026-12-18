"use client";

import { useRef, useState } from "react";
import { ArrowUp } from "lucide-react";

export function Composer({
  onSend,
  onTyping,
  crewBusy,
  disabled,
}: {
  onSend: (text: string, crew: boolean) => void;
  onTyping: () => void;
  crewBusy: boolean;
  disabled: boolean;
}) {
  const [text, setText] = useState("");
  const [crew, setCrew] = useState(true);
  const lastTyping = useRef(0);

  function submit() {
    const t = text.trim();
    if (!t || disabled) return;
    onSend(t, crew && !t.startsWith("/run"));
    setText("");
  }

  const isRun = text.trimStart().startsWith("/run");
  const placeholder = crew
    ? "Give the crew a goal, e.g. “How much does $500 a month grow to in 10 years at 6%?”"
    : "Message everyone in this workspace. Start with /run to run Python.";

  return (
    <div className="rounded-2xl border border-rule bg-surface p-3 focus-within:border-ink/40">
      <label className="sr-only" htmlFor="composer">
        Message
      </label>
      <textarea
        id="composer"
        rows={3}
        value={text}
        disabled={disabled}
        onChange={(e) => {
          setText(e.target.value);
          if (Date.now() - lastTyping.current > 2000) {
            lastTyping.current = Date.now();
            onTyping();
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={placeholder}
        className="w-full resize-none bg-transparent px-2 py-1.5 text-[15px] leading-relaxed placeholder:text-muted/80 focus:outline-none disabled:opacity-50"
      />
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 pt-1">
        <label className="flex cursor-pointer select-none items-center gap-2.5 text-sm">
          <span className="relative inline-flex">
            <input type="checkbox" className="peer sr-only" checked={crew} onChange={(e) => setCrew(e.target.checked)} />
            <span className="h-5 w-9 rounded-full bg-rule transition-colors peer-checked:bg-planner peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-planner" />
            <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4" />
          </span>
          <span className="font-semibold">Ask the crew</span>
          {isRun ? <span className="text-muted">(runs the code instead)</span> : crew && crewBusy ? <span className="text-muted">(busy: one goal at a time)</span> : null}
        </label>
        <button
          onClick={submit}
          disabled={disabled || !text.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-2 text-[15px] font-semibold text-paper transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          {isRun ? "Run code" : crew ? "Ask the crew" : "Send"}
          <ArrowUp size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
