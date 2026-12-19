"use client";

import { type Ref, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";

export type ComposerHandle = { fill: (text: string, crew?: boolean) => void; focus: () => void };

export function Composer({
  ref,
  onSend,
  onTyping,
  crewBusy,
  connection,
}: {
  ref?: Ref<ComposerHandle>;
  /** Return false to keep the text (e.g. when a key is still needed). */
  onSend: (text: string, crew: boolean) => boolean | void;
  onTyping: () => void;
  crewBusy: boolean;
  connection: "connecting" | "open" | "reconnecting" | "closed";
}) {
  const [text, setText] = useState("");
  const [crew, setCrew] = useState(true);
  const input = useRef<HTMLTextAreaElement>(null);
  const lastTyping = useRef(0);
  const disabled = connection !== "open";

  useImperativeHandle(ref, () => ({
    fill(t, asCrew) {
      setText(t);
      if (asCrew !== undefined) setCrew(asCrew);
      requestAnimationFrame(() => {
        const el = input.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      });
    },
    focus: () => input.current?.focus(),
  }));

  // Grow with the text, from two lines up to about ten.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
  }, [text]);

  const isRun = text.trimStart().startsWith("/run");
  const blocked = crew && !isRun && crewBusy;

  function submit() {
    const t = text.trim();
    if (!t || disabled || blocked) return;
    if (onSend(t, crew && !isRun) !== false) setText("");
  }

  const placeholder =
    connection === "connecting"
      ? "Connecting…"
      : connection === "reconnecting"
        ? "Reconnecting… your message can wait here."
        : crew
          ? "Give the crew a goal, e.g. “How much does $500 a month grow to in 10 years at 6%?”"
          : "Message everyone here. Start with /run to run Python yourself.";

  return (
    <div className={`rounded-2xl border bg-surface p-3 shadow-[0_1px_0_var(--rule)] transition-colors focus-within:border-ink/40 ${crew && !isRun ? "border-planner/40" : "border-rule"}`}>
      <label className="sr-only" htmlFor="composer">
        {crew ? "Goal for the crew" : "Message"}
      </label>
      <textarea
        id="composer"
        ref={input}
        rows={2}
        value={text}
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
          if (e.key === "Escape") input.current?.blur();
        }}
        placeholder={placeholder}
        className="block w-full resize-none bg-transparent px-2 py-1.5 text-[15px] leading-relaxed placeholder:text-muted/80 focus:outline-none"
      />
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-1 pt-1.5">
        <label className="flex cursor-pointer select-none items-center gap-2.5 text-sm">
          <span className="relative inline-flex">
            <input type="checkbox" className="peer sr-only" checked={crew} onChange={(e) => setCrew(e.target.checked)} />
            <span className="h-5 w-9 rounded-full bg-rule transition-colors peer-checked:bg-planner peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-planner" />
            <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4 motion-reduce:transition-none" />
          </span>
          <span className="font-semibold">Ask the crew</span>
        </label>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-muted md:inline">
            {isRun
              ? "Runs this Python in the sandbox"
              : blocked
                ? "The crew is busy. Send when it's done, or stop it."
                : "Enter to send, Shift+Enter for a new line"}
          </span>
          <button
            onClick={submit}
            disabled={disabled || blocked || !text.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-2 text-[15px] font-semibold text-paper transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {isRun ? "Run code" : crew ? "Ask the crew" : "Send"}
            <ArrowUp size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      {blocked && <p className="px-1 pt-2 text-xs text-muted md:hidden">The crew is busy. Send when it&apos;s done, or stop it.</p>}
    </div>
  );
}
