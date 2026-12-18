// Browser mode: the workspace lives in this browser (localStorage), the crew
// calls Gemini directly with the visitor's key, and Python runs in Pyodide.
// It speaks the same event protocol as the WebSocket server.
import type { ClientEvent, Member, Message, RunEvent, RunEventBody, ServerEvent, Workspace } from "../protocol";
import type { Listener, WorkspaceConnection } from "../connection";
import { getGeminiKey, load, save } from "../storage";
import { GeminiBrowser, GeminiError } from "./gemini";
import { runCrew } from "./crew";
import { runPython } from "./sandbox";

type Saved = { workspace: Workspace; messages: Message[] };
const KEY = (id: string) => `nexus.local.ws.${id}`;
const rid = () => Math.random().toString(36).slice(2, 10);
const now = () => Date.now() / 1000;

export function createLocalWorkspace(name: string): Workspace {
  const workspace = { id: `local-${rid()}`, name: name.trim().replace(/\s+/g, " ") || "Untitled workspace", created_at: now() };
  save(KEY(workspace.id), { workspace, messages: [] } satisfies Saved);
  return workspace;
}

export function connectLocal(workspaceId: string, name: string, listen: Listener): WorkspaceConnection {
  const saved = load<Saved | null>(KEY(workspaceId), null);
  const you: Member = { id: "me", name: name || "You", color: "#2563eb" };
  let controller: AbortController | null = null;
  let runEvents: RunEvent[] = [];

  const persist = () => save(KEY(workspaceId), state);
  const state: Saved = saved ?? { workspace: { id: workspaceId, name: "Workspace", created_at: now() }, messages: [] };
  const emit = (e: ServerEvent) => setTimeout(() => listen(e), 0);

  const post = (author: Message["author"], text: string, extra: Partial<Message> = {}) => {
    const message: Message = { id: rid(), author, text, created_at: now(), ...extra };
    state.messages = [...state.messages, message].slice(-500);
    persist();
    emit({ type: "message", message });
    return message;
  };
  const system = (text: string) => post({ kind: "system", name: "NexusAgent" }, text);
  const context = () =>
    state.messages
      .slice(-12)
      .filter((m) => (m.author.kind === "human" || m.author.kind === "agent") && m.text)
      .map((m) => `${m.author.name}: ${m.text.slice(0, 600)}`)
      .join("\n");

  if (!saved) {
    setTimeout(() => listen({ type: "connection", connection: "closed", error: "This workspace isn't in this browser. In the online demo, workspaces are saved only in the browser that created them." }), 0);
    return { send() {}, close() {} };
  }

  emit({
    type: "snapshot",
    you,
    workspace: state.workspace,
    messages: state.messages,
    members: [you],
    run_events: [],
    config: { gemini: !!getGeminiKey(), sandbox: "browser" },
  });

  async function startRun(goal: string) {
    const key = getGeminiKey();
    if (!key) {
      system("The crew needs a Gemini API key. Choose Gemini key at the top of the page and paste a free key from aistudio.google.com. It stays in this browser.");
      return;
    }
    if (controller) {
      system("The crew is already working on something here. Wait for it to finish, or stop it first.");
      return;
    }
    if (!goal) {
      system("Tell the crew what to do, e.g. “compare the populations of Kenya and Uganda”.");
      return;
    }
    const runId = rid();
    controller = new AbortController();
    runEvents = [];
    const send = (e: RunEventBody) => {
      const ev = { ...e, run_id: runId, ts: now() } as RunEvent;
      runEvents.push(ev);
      emit(ev);
    };
    const run = { id: runId, goal, started_by: you.name, created_at: now() };
    send({ type: "run_started", run });
    try {
      const result = await runCrew({ goal, context: context(), gemini: new GeminiBrowser(key), emit: send, signal: controller.signal });
      post({ kind: "agent", name: "Reviewer", agent: "reviewer" }, result.answer, {
        run: { ...run, plan: result.plan, steps: result.steps, duration_ms: result.duration_ms, status: "done" },
      });
      send({ type: "run_finished", duration_ms: result.duration_ms });
    } catch (e) {
      if (controller?.signal.aborted) {
        send({ type: "run_stopped" });
        system("The crew stopped before finishing.");
      } else {
        const msg = e instanceof GeminiError ? e.message : `unexpected error (${e instanceof Error ? e.message : e})`;
        send({ type: "run_failed", error: msg });
        system(`The crew couldn't finish: ${msg}`);
      }
    } finally {
      controller = null;
    }
  }

  return {
    send(event: ClientEvent) {
      if (event.type === "stop") {
        if (controller) {
          emit({ type: "stopping", run_id: runEvents[0]?.run_id ?? "", by: you.name } as RunEvent);
          controller.abort();
        }
        return;
      }
      if (event.type !== "message") return;
      const text = event.text.trim().slice(0, 8000);
      if (!text) return;
      post({ kind: "human", name: you.name, member_id: you.id, color: you.color }, text);
      const run = /^\s*\/run\b\s*/i;
      if (run.test(text)) {
        const code = text.replace(run, "").replace(/^```(?:python|py)?\s*\n?|\n?```\s*$/gi, "").trim();
        if (!code) {
          system("Add some Python after /run, e.g. `/run print(2 ** 10)`.");
          return;
        }
        runPython(code).then((result) => post({ kind: "sandbox", name: "Sandbox" }, "", { code, result, requested_by: you.name }));
        return;
      }
      const crew = /^\s*@crew\b[:,]?\s*/i;
      if (event.crew || crew.test(text)) startRun(text.replace(crew, "").trim());
    },
    close() {
      controller?.abort();
    },
  };
}
