"use client";

import { Suspense, useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check, KeyRound, Link2 } from "lucide-react";
import { Avatar, Logo } from "@/components/bits";
import { Composer } from "@/components/Composer";
import { KeyDialog } from "@/components/KeyDialog";
import { MessageList } from "@/components/MessageList";
import { RunPanel } from "@/components/RunPanel";
import { BASE_PATH, BROWSER_MODE } from "@/lib/config";
import { type WorkspaceConnection, connectToServer } from "@/lib/connection";
import { connectLocal } from "@/lib/local/connection";
import type { ClientEvent } from "@/lib/protocol";
import { initialState, reducer } from "@/lib/state";
import { getGeminiKey, getName, rememberWorkspace, setName } from "@/lib/storage";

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

function Workspace({ id, name }: { id: string; name: string }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const conn = useRef<WorkspaceConnection | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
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

  const count = state.messages.length;
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [count]);

  const send = useCallback((e: ClientEvent) => conn.current?.send(e), []);
  const crewBusy = !!state.run && (state.run.status === "running" || state.run.status === "stopping");
  const geminiReady = BROWSER_MODE ? hasKey : state.config.gemini;
  const typingNames = Object.values(state.typing).map((t) => t.name);

  function onSend(text: string, crew: boolean) {
    if (BROWSER_MODE && crew && !getGeminiKey()) setKeyOpen(true);
    send({ type: "message", text, crew });
  }

  async function copyInvite() {
    await navigator.clipboard.writeText(`${location.origin}${BASE_PATH}/w/?id=${encodeURIComponent(id)}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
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

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-rule bg-paper/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-5 py-3">
          <a href={`${BASE_PATH}/`} aria-label="NexusAgent home">
            <Logo size={26} />
          </a>
          <h1 className="min-w-0 truncate text-[17px] font-bold">{state.workspace?.name ?? "Connecting…"}</h1>
          {state.connection === "reconnecting" && <span className="text-sm text-error">{state.error ?? "Reconnecting…"}</span>}
          <div className="ml-auto flex items-center gap-3">
            {!BROWSER_MODE && (
              <div className="flex -space-x-1.5 max-sm:hidden" aria-label={`${state.members.length} people here`}>
                {state.members.slice(0, 6).map((m) => (
                  <span key={m.id} className="rounded-full ring-2 ring-paper">
                    <Avatar name={m.name} color={m.color} size={26} />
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
            {state.messages.length === 0 && state.connection === "open" ? (
              <div className="rounded-2xl border border-dashed border-rule px-6 py-10">
                <p className="text-lg font-semibold">This workspace is empty.</p>
                <p className="mt-2 max-w-lg leading-relaxed text-muted">
                  Ask the crew something below{BROWSER_MODE ? "" : ", or copy the invite link so others can join and watch live"}. You
                  can also run Python yourself with <code className="rounded bg-soft px-1.5 py-0.5 font-mono text-[13px]">/run print(2 ** 10)</code>.
                </p>
              </div>
            ) : (
              <MessageList messages={state.messages} youId={state.you?.id} />
            )}
            <div ref={bottom} />
          </div>
          <div className="sticky bottom-0 mt-6 bg-paper pb-4 pt-2">
            <p className="h-5 px-1 text-[13px] text-muted" aria-live="polite">
              {typingNames.length > 0 && `${typingNames.join(", ")} ${typingNames.length === 1 ? "is" : "are"} typing…`}
            </p>
            <Composer onSend={onSend} onTyping={() => send({ type: "typing" })} crewBusy={crewBusy} disabled={state.connection !== "open"} />
          </div>
        </section>

        <aside className={`${crewBusy ? "max-lg:order-first" : ""} lg:sticky lg:top-[72px] lg:max-h-[calc(100vh-90px)] lg:self-start lg:overflow-y-auto`}>
          <RunPanel run={state.run} onStop={() => send({ type: "stop" })} geminiReady={geminiReady} browserMode={BROWSER_MODE} />
          <p className="mt-3 px-1 text-[12.5px] leading-relaxed text-muted">
            {BROWSER_MODE
              ? "Online demo: this workspace is saved in this browser only. Code runs in your browser with Pyodide."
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
