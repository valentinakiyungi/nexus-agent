"use client";

import { Suspense, useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDown, Check, KeyRound, Link2 } from "lucide-react";
import { Avatar, Logo } from "@/components/bits";
import { Composer, type ComposerHandle } from "@/components/Composer";
import { KeyDialog } from "@/components/KeyDialog";
import { MessageList } from "@/components/MessageList";
import { RunPanel } from "@/components/RunPanel";
import { BASE_PATH, BROWSER_MODE } from "@/lib/config";
import { type WorkspaceConnection, connectToServer } from "@/lib/connection";
import { connectLocal } from "@/lib/local/connection";
import type { ClientEvent } from "@/lib/protocol";
import { initialState, reducer } from "@/lib/state";
import { getGeminiKey, getName, rememberWorkspace, setGeminiKey, setName } from "@/lib/storage";

function NamePrompt({ onDone }: { onDone: (name: string) => void }) {
  const [name, setValue] = useState("");
  return (
    <form
      className="mx-auto mt-24 max-w-md rounded-2xl border border-rule bg-surface p-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onDone(name.trim());
      }}
    >
      <h1 className="text-xl font-bold">You&apos;ve been invited to a workspace</h1>
      <label className="mt-4 block text-sm font-semibold" htmlFor="n">
        Your name, so others know who&apos;s here
      </label>
      <input id="n" autoFocus value={name} maxLength={40} onChange={(e) => setValue(e.target.value)} className="mt-1.5 w-full rounded-lg border border-rule bg-paper px-3 py-2.5 focus:border-planner focus:outline-none" />
      <button type="submit" disabled={!name.trim()} className="mt-5 rounded-xl bg-ink px-5 py-2.5 font-semibold text-paper disabled:opacity-40">
        Join workspace
      </button>
    </form>
  );
}

const STARTERS = [
  "How much does $500 a month grow to in 10 years at 6% a year?",
  "Explain the Monty Hall problem, then simulate it 100,000 times to check the odds.",
  "Which is cheaper over 6 years: a $1,200 laptop that lasts 6 years, or a $700 one that lasts 3?",
  "How many Eiffel Towers tall is the world's tallest building?",
];

function InlineKey({ onSaved }: { onSaved: () => void }) {
  const [key, setKey] = useState("");
  return (
    <form
      className="mt-6 rounded-xl border border-rule bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!key.trim()) return;
        setGeminiKey(key.trim());
        onSaved();
      }}
    >
      <label htmlFor="inline-key" className="text-[15px] font-semibold">
        First, add your Gemini API key
      </label>
      <p className="mt-1 text-[13.5px] leading-relaxed text-muted">
        The crew uses Google Gemini. Get a free key at{" "}
        <a className="font-semibold text-planner underline underline-offset-4" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">
          aistudio.google.com
        </a>
        . It&apos;s saved only in this browser and sent only to Google.
      </p>
      <div className="mt-3 flex gap-2">
        <input
          id="inline-key"
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="AIza…"
          className="min-w-0 flex-1 rounded-lg border border-rule bg-paper px-3 py-2 font-mono text-sm focus:border-planner focus:outline-none"
        />
        <button type="submit" disabled={!key.trim()} className="shrink-0 rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-paper disabled:opacity-40">
          Save key
        </button>
      </div>
    </form>
  );
}

function LiveStatus({ connection, error }: { connection: string; error?: string }) {
  const map: Record<string, [string, string]> = {
    open: ["var(--ok)", BROWSER_MODE ? "Saved in this browser" : "Live"],
    connecting: ["var(--muted)", "Connecting…"],
    reconnecting: ["var(--error)", error ?? "Reconnecting…"],
    closed: ["var(--error)", "Offline"],
  };
  const [color, label] = map[connection] ?? map.connecting;
  return (
    <span className="hidden items-center gap-1.5 text-[13px] text-muted md:inline-flex" role="status">
      <span className={`h-1.5 w-1.5 rounded-full ${connection === "connecting" || connection === "reconnecting" ? "animate-pulse motion-reduce:animate-none" : ""}`} style={{ background: color }} aria-hidden="true" />
      {label}
    </span>
  );
}

function Workspace({ id, name }: { id: string; name: string }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const conn = useRef<WorkspaceConnection | null>(null);
  const composer = useRef<ComposerHandle>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [unseen, setUnseen] = useState(0);
  const [copied, setCopied] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const [hasKey, setHasKey] = useState(false);

  useEffect(() => {
    conn.current = (BROWSER_MODE ? connectLocal : connectToServer)(id, name, (e) => dispatch(e));
    const t = setInterval(() => dispatch({ type: "tick" }), 1000);
    return () => {
      clearInterval(t);
      conn.current?.close();
    };
  }, [id, name]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHasKey(!!getGeminiKey());
  }, [keyOpen]);

  useEffect(() => {
    if (state.workspace) {
      rememberWorkspace(state.workspace.id, state.workspace.name);
      document.title = `${state.workspace.name} · NexusAgent`;
    }
  }, [state.workspace]);

  // Follow new messages only while the reader is at the bottom; otherwise count them.
  useEffect(() => {
    const onScroll = () => {
      pinned.current = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
      if (pinned.current) setUnseen(0);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const count = state.messages.length;
  const seen = useRef(0);
  useEffect(() => {
    const added = count - seen.current;
    const first = seen.current === 0;
    seen.current = count;
    if (added <= 0) return;
    const mine = state.messages.at(-1)?.author.kind === "human" && (state.messages.at(-1)?.author as { member_id: string }).member_id === state.you?.id;
    if (first || pinned.current || mine) {
      bottom.current?.scrollIntoView({ block: "end", behavior: first ? "auto" : "smooth" });
    } else {
      setUnseen((n) => n + added);
    }
  }, [count, state.messages, state.you?.id]);

  // "/" jumps to the composer, as in most chat apps.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !t.closest("input, textarea, [contenteditable], dialog")) {
        e.preventDefault();
        composer.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const send = useCallback((e: ClientEvent) => conn.current?.send(e), []);
  const crewBusy = !!state.run && (state.run.status === "running" || state.run.status === "stopping");
  const geminiReady = BROWSER_MODE ? hasKey : state.config.gemini;
  const typingNames = Object.values(state.typing).map((t) => t.name);
  const needsKey = BROWSER_MODE && !hasKey;

  function onSend(text: string, crew: boolean) {
    if (needsKey && crew) {
      setKeyOpen(true);
      return false;
    }
    send({ type: "message", text, crew });
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(`${location.origin}${BASE_PATH}/w/?id=${encodeURIComponent(id)}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      prompt("Copy this invite link:", `${location.origin}${BASE_PATH}/w/?id=${encodeURIComponent(id)}`);
    }
  }

  if (state.connection === "closed" && state.error) {
    return (
      <div className="mx-auto mt-24 max-w-md px-5 text-center">
        <p className="text-lg font-semibold">{state.error}</p>
        <a href={`${BASE_PATH}/`} className="mt-4 inline-block font-semibold text-planner underline underline-offset-4">
          Go to the start page
        </a>
      </div>
    );
  }

  const empty = state.messages.length === 0 && state.connection === "open";

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-rule bg-paper/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-5 py-3">
          <a href={`${BASE_PATH}/`} aria-label="NexusAgent home" className="rounded-lg">
            <Logo size={26} />
          </a>
          <h1 className="min-w-0 truncate text-[17px] font-bold">{state.workspace?.name ?? "Connecting…"}</h1>
          <LiveStatus connection={state.connection} error={state.error} />
          <div className="ml-auto flex items-center gap-3">
            {!BROWSER_MODE && (
              <div className="flex -space-x-1.5 max-sm:hidden" aria-label={`${state.members.length} ${state.members.length === 1 ? "person" : "people"} here`}>
                {state.members.slice(0, 6).map((m) => (
                  <span key={m.id} className="rounded-full ring-2 ring-paper">
                    <Avatar name={m.name} title={m.id === state.you?.id ? `${m.name} (you)` : m.name} color={m.color} size={26} />
                  </span>
                ))}
                {state.members.length > 6 && <span className="pl-3 text-sm text-muted">+{state.members.length - 6}</span>}
              </div>
            )}
            {BROWSER_MODE ? (
              <button onClick={() => setKeyOpen(true)} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rule px-3 py-1.5 text-sm font-semibold hover:border-ink/40">
                <KeyRound size={15} aria-hidden="true" />
                <span className="max-sm:sr-only">{hasKey ? "Gemini key" : "Add Gemini key"}</span>
              </button>
            ) : (
              <button onClick={copyInvite} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rule px-3 py-1.5 text-sm font-semibold hover:border-ink/40">
                {copied ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
                <span className="max-sm:sr-only">{copied ? "Link copied" : "Copy invite link"}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-7xl flex-1 gap-8 px-5 py-6 lg:grid-cols-[minmax(0,1fr)_410px]">
        <section className="flex min-w-0 flex-col" aria-label="Conversation">
          <div className="flex-1">
            {empty ? (
              <div className="py-4">
                <p className="text-2xl font-bold tracking-tight">What should the crew work on?</p>
                <p className="mt-2 max-w-xl leading-relaxed text-muted">
                  Pick a starter or write your own goal below.
                  {BROWSER_MODE ? "" : " Copy the invite link so others can join and watch live."} You can also run Python yourself with{" "}
                  <code className="whitespace-nowrap rounded bg-soft px-1.5 py-0.5 font-mono text-[13px]">/run print(2 ** 10)</code>.
                </p>
                {needsKey && <InlineKey onSaved={() => setHasKey(true)} />}
                <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
                  {STARTERS.map((g) => (
                    <li key={g}>
                      <button
                        onClick={() => composer.current?.fill(g, true)}
                        className="h-full w-full rounded-xl border border-rule bg-surface px-4 py-3 text-left text-[14.5px] leading-snug hover:border-planner/60 hover:bg-planner/5"
                      >
                        {g}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <MessageList messages={state.messages} youId={state.you?.id} onFollowUp={() => composer.current?.fill("", true)} />
            )}
            <div ref={bottom} className="scroll-mb-48" />
          </div>
          <div className="sticky bottom-0 mt-6 bg-gradient-to-t from-paper from-80% to-transparent pb-4 pt-4">
            {unseen > 0 && (
              <button
                onClick={() => bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" })}
                className="absolute -top-6 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-ink px-3.5 py-1.5 text-[13px] font-semibold text-paper shadow-lg"
              >
                <ArrowDown size={14} aria-hidden="true" />
                {unseen} new {unseen === 1 ? "message" : "messages"}
              </button>
            )}
            <p className="h-5 px-1 text-[13px] text-muted" aria-live="polite">
              {typingNames.length > 0 && `${typingNames.join(", ")} ${typingNames.length === 1 ? "is" : "are"} typing…`}
            </p>
            <Composer ref={composer} onSend={onSend} onTyping={() => send({ type: "typing" })} crewBusy={crewBusy} connection={state.connection} />
          </div>
        </section>

        <aside className={`${crewBusy ? "max-lg:order-first" : ""} lg:sticky lg:top-[72px] lg:max-h-[calc(100vh-90px)] lg:self-start lg:overflow-y-auto`}>
          <RunPanel run={state.run} onStop={() => send({ type: "stop" })} onAddKey={() => setKeyOpen(true)} geminiReady={geminiReady} browserMode={BROWSER_MODE} />
          <p className="mt-3 px-1 text-[12.5px] leading-relaxed text-muted">
            {BROWSER_MODE
              ? "Online demo: this workspace is saved in this browser only, and code runs in your browser with Pyodide."
              : `Code runs in an isolated sandbox (${state.config.sandbox}). ${state.members.length} ${state.members.length === 1 ? "person" : "people"} here now.`}
          </p>
        </aside>
      </main>

      {BROWSER_MODE && (
        <KeyDialog
          open={keyOpen}
          onClose={() => {
            setKeyOpen(false);
            setHasKey(!!getGeminiKey());
          }}
        />
      )}
    </div>
  );
}

function WorkspacePage() {
  const id = useSearchParams().get("id") ?? "";
  const [name, setNameState] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNameState(getName());
  }, []);
  if (!id) {
    return (
      <p className="mx-auto mt-24 max-w-md px-5 text-center text-lg">
        This link is missing the workspace id.{" "}
        <a className="font-semibold text-planner underline" href={`${BASE_PATH}/`}>
          Start a workspace
        </a>
      </p>
    );
  }
  if (name === null) return null;
  if (!name)
    return (
      <NamePrompt
        onDone={(n) => {
          setName(n);
          setNameState(n);
        }}
      />
    );
  return <Workspace id={id} name={name} />;
}

export default function Page() {
  return (
    <Suspense>
      <WorkspacePage />
    </Suspense>
  );
}
