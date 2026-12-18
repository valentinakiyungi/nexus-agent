"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, X } from "lucide-react";
import { Logo } from "@/components/bits";
import { CrewRelay } from "@/components/CrewRelay";
import { API_URL, BROWSER_MODE, workspaceHref } from "@/lib/config";
import { createLocalWorkspace } from "@/lib/local/connection";
import { type Recent, forgetWorkspace, getName, recentWorkspaces, setName } from "@/lib/storage";

const field =
  "mt-1.5 w-full rounded-lg border border-rule bg-paper px-3 py-2.5 text-[15px] placeholder:text-muted/70 focus:border-planner focus:outline-none";

export default function Home() {
  const router = useRouter();
  const [name, setNameState] = useState("");
  const [wsName, setWsName] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNameState(getName());
    setRecent(recentWorkspaces().filter((r) => r.id.startsWith("local-") === BROWSER_MODE));
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Add your name so others in the workspace know who you are.");
    setName(name.trim());
    setBusy(true);
    try {
      let id: string;
      if (BROWSER_MODE) {
        id = createLocalWorkspace(wsName).id;
      } else {
        const res = await fetch(`${API_URL}/api/v1/workspaces`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: wsName }),
        });
        if (!res.ok) throw new Error(`The server answered ${res.status}`);
        id = (await res.json()).id;
      }
      router.push(`/w/?id=${encodeURIComponent(id)}`);
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof TypeError
          ? `Can't reach the NexusAgent server at ${API_URL}. Start it with docker compose up, then try again.`
          : `The workspace couldn't be created: ${err instanceof Error ? err.message : err}`,
      );
    }
  }

  function join(e: React.FormEvent) {
    e.preventDefault();
    const raw = link.trim();
    const id = raw.match(/[?&]id=([^&#\s]+)/)?.[1] ?? raw.split("/").filter(Boolean).pop() ?? "";
    if (!id) return setError("Paste the invite link someone shared with you.");
    if (name.trim()) setName(name.trim());
    router.push(`/w/?id=${encodeURIComponent(decodeURIComponent(id))}`);
  }

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center gap-2.5 px-5 py-5">
        <Logo />
        <span className="text-lg font-extrabold tracking-tight">NexusAgent</span>
      </header>

      <main className="mx-auto grid max-w-6xl gap-12 px-5 pb-20 pt-6 lg:grid-cols-[1.15fr_1fr] lg:gap-16 lg:pt-14">
        <section>
          <h1 className="text-[2.7rem] font-extrabold leading-[1.02] tracking-[-0.035em] sm:text-[3.6rem]">
            Give a goal to a crew of AI agents, and watch them work it out together.
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">
            Invite your team to a shared workspace. Ask the crew, and everyone sees each agent pick up the work live: the plan,
            the research, the code it runs, and the final answer.
          </p>
          <div className="mt-10 max-w-xl rounded-2xl border border-rule bg-surface px-5 py-6">
            <CrewRelay />
          </div>
          {BROWSER_MODE && (
            <p className="mt-6 max-w-xl text-[14.5px] leading-relaxed text-muted">
              This is the online demo: the crew runs in your browser with your own free Gemini key, and Python runs locally through
              Pyodide. To share workspaces with other people live, run the full app with Docker.
            </p>
          )}
        </section>

        <section className="space-y-6">
          <form onSubmit={create} className="rounded-2xl border border-rule bg-surface p-6">
            <h2 className="text-xl font-bold">Start a workspace</h2>
            <label className="mt-5 block text-sm font-semibold" htmlFor="you">
              Your name
            </label>
            <input id="you" className={field} value={name} onChange={(e) => setNameState(e.target.value)} placeholder="e.g. Valentina" maxLength={40} autoComplete="given-name" />
            <label className="mt-4 block text-sm font-semibold" htmlFor="wsname">
              Workspace name <span className="font-normal text-muted">(optional)</span>
            </label>
            <input id="wsname" className={field} value={wsName} onChange={(e) => setWsName(e.target.value)} placeholder="e.g. Pricing research" maxLength={60} />
            <button type="submit" disabled={busy} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-ink px-5 py-2.5 text-[15px] font-semibold text-paper hover:opacity-90 disabled:opacity-50">
              {busy ? "Creating…" : "Create workspace"}
              <ArrowRight size={17} aria-hidden="true" />
            </button>
            {error && (
              <p role="alert" className="mt-4 text-[14px] text-error">
                {error}
              </p>
            )}
          </form>

          {!BROWSER_MODE && (
            <form onSubmit={join} className="rounded-2xl border border-rule bg-surface p-6">
              <h2 className="text-lg font-bold">Join with an invite link</h2>
              <div className="mt-3 flex gap-2">
                <label className="sr-only" htmlFor="link">
                  Invite link
                </label>
                <input id="link" className={`${field} mt-0`} value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste the link" />
                <button type="submit" className="shrink-0 rounded-xl border border-rule px-4 font-semibold hover:border-ink/40">
                  Join
                </button>
              </div>
            </form>
          )}

          {recent.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-muted">Recent workspaces</h2>
              <ul className="mt-2 divide-y divide-rule border-y border-rule">
                {recent.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3">
                    <a href={workspaceHref(r.id)} className="flex-1 truncate py-2.5 font-semibold hover:text-planner">
                      {r.name}
                    </a>
                    <button
                      onClick={() => {
                        forgetWorkspace(r.id);
                        setRecent((list) => list.filter((x) => x.id !== r.id));
                      }}
                      className="rounded-md p-1.5 text-muted hover:bg-soft hover:text-ink"
                      aria-label={`Remove ${r.name} from this list`}
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </main>

      <footer className="mx-auto max-w-6xl border-t border-rule px-5 py-6 text-sm text-muted">
        NexusAgent · FastAPI, Redis, Next.js and Google Gemini ·{" "}
        <a className="underline underline-offset-4 hover:text-ink" href="https://github.com/valentinakiyungi/nexus-agent">
          Source on GitHub
        </a>
      </footer>
    </div>
  );
}
