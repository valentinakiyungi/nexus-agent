"use client";

import { useEffect, useRef, useState } from "react";
import { getGeminiKey, setGeminiKey } from "@/lib/storage";

/** Browser mode only: the visitor's own Gemini key, kept in this browser. */
export function KeyDialog({ open, onClose }: { open: boolean; onClose: (saved: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [key, setKey] = useState("");

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setKey(getGeminiKey());
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={() => onClose(false)}
      className="m-auto w-[min(520px,calc(100vw-2rem))] rounded-2xl border border-rule bg-surface p-0 text-ink backdrop:bg-ink/40"
    >
      <form
        method="dialog"
        className="p-6"
        onSubmit={(e) => {
          e.preventDefault();
          setGeminiKey(key.trim());
          onClose(true);
        }}
      >
        <h2 className="text-xl font-bold">Your Gemini API key</h2>
        <p className="mt-2 text-[14.5px] leading-relaxed text-muted">
          In this online demo the crew runs in your browser and calls Google Gemini with your own key. It is saved only in this
          browser and sent only to Google. Get a free key at{" "}
          <a className="font-semibold text-planner underline underline-offset-4" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">
            aistudio.google.com
          </a>
          .
        </p>
        <label className="mt-5 block text-sm font-semibold" htmlFor="gkey">
          API key
        </label>
        <input
          id="gkey"
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="AIza…"
          className="mt-1.5 w-full rounded-lg border border-rule bg-paper px-3 py-2 font-mono text-sm focus:border-planner focus:outline-none"
        />
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          {getGeminiKey() ? (
            <button
              type="button"
              onClick={() => {
                setGeminiKey("");
                setKey("");
                onClose(true);
              }}
              className="text-sm font-semibold text-error"
            >
              Remove saved key
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => onClose(false)} className="rounded-lg border border-rule px-4 py-2 text-sm font-semibold">
              Cancel
            </button>
            <button type="submit" disabled={!key.trim()} className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-paper disabled:opacity-40">
              Save key
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
