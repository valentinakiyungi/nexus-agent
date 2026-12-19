import type { AgentKey, CodeResult, Config, Member, Message, RunEvent, ServerEvent, Workspace } from "./protocol";

export type AgentState = "idle" | "working" | "done" | "error";

export type LiveAttempt = { attempt: number; code: string; explanation: string; result?: CodeResult };

export type LiveStep = {
  n: number;
  agent: "researcher" | "coder";
  task: string;
  status: "pending" | "working" | "done" | "error";
  text: string;
  attempts: LiveAttempt[];
};

export type LiveRun = {
  id: string;
  goal: string;
  startedBy: string;
  status: "running" | "stopping" | "finished" | "failed" | "stopped";
  agents: Record<AgentKey, AgentState>;
  steps: LiveStep[];
  review: string;
  error?: string;
  durationMs?: number;
  startedAt: number;
};

export type State = {
  connection: "connecting" | "open" | "reconnecting" | "closed";
  error?: string;
  you?: Member;
  workspace?: Workspace;
  members: Member[];
  messages: Message[];
  typing: Record<string, { name: string; until: number }>;
  run?: LiveRun;
  config: Config;
};

export const initialState: State = {
  connection: "connecting",
  members: [],
  messages: [],
  typing: {},
  config: { gemini: false, sandbox: "unknown" },
};

const idleAgents = (): Record<AgentKey, AgentState> => ({ planner: "idle", researcher: "idle", coder: "idle", reviewer: "idle" });

function applyRun(run: LiveRun | undefined, ev: RunEvent): LiveRun | undefined {
  if (ev.type === "run_started") {
    return { id: ev.run.id, goal: ev.run.goal, startedBy: ev.run.started_by, status: "running", agents: idleAgents(), steps: [], review: "", startedAt: (ev.run.created_at || Date.now() / 1000) * 1000 };
  }
  if (!run || run.id !== ev.run_id) return run;
  const r: LiveRun = { ...run, agents: { ...run.agents }, steps: run.steps.map((s) => ({ ...s, attempts: [...s.attempts] })) };
  const step = (n: number) => r.steps.find((s) => s.n === n);
  switch (ev.type) {
    case "plan":
      r.steps = ev.steps.map((s) => ({ ...s, status: "pending", text: "", attempts: [] }));
      break;
    case "agent_status": {
      r.agents[ev.agent] = ev.status;
      const s = ev.step ? step(ev.step) : undefined;
      if (s) s.status = ev.status === "working" ? "working" : ev.status;
      break;
    }
    case "token":
      if (ev.agent === "reviewer") r.review += ev.text;
      else {
        const s = step(ev.step);
        if (s) s.text += ev.text;
      }
      break;
    case "code": {
      const s = step(ev.step);
      if (s) s.attempts.push({ attempt: ev.attempt, code: ev.code, explanation: ev.explanation });
      break;
    }
    case "code_result": {
      const a = step(ev.step)?.attempts.find((x) => x.attempt === ev.attempt);
      if (a) a.result = { stdout: ev.stdout, stderr: ev.stderr, exit_code: ev.exit_code, duration_ms: ev.duration_ms, timed_out: ev.timed_out };
      break;
    }
    case "step_done": {
      const s = step(ev.step);
      if (s) {
        s.status = ev.ok ? "done" : "error";
        if (s.agent === "coder" || !s.text) s.text = ev.output;
      }
      break;
    }
    case "stopping":
      r.status = "stopping";
      break;
    case "run_finished":
      r.status = "finished";
      r.durationMs = ev.duration_ms;
      break;
    case "run_failed":
      r.status = "failed";
      r.error = ev.error;
      break;
    case "run_stopped":
      r.status = "stopped";
      break;
  }
  return r;
}

export type Action = ServerEvent | { type: "connection"; connection: State["connection"]; error?: string } | { type: "tick" };

export function reducer(state: State, ev: Action): State {
  switch (ev.type) {
    case "connection":
      return { ...state, connection: ev.connection, error: ev.error };
    case "tick": {
      const now = Date.now();
      const typing = Object.fromEntries(Object.entries(state.typing).filter(([, t]) => t.until > now));
      return Object.keys(typing).length === Object.keys(state.typing).length ? state : { ...state, typing };
    }
    case "snapshot": {
      let run: LiveRun | undefined;
      for (const e of ev.run_events) run = applyRun(run, e);
      return { ...state, connection: "open", error: undefined, you: ev.you, workspace: ev.workspace, members: ev.members, messages: ev.messages, run, config: ev.config, typing: {} };
    }
    case "message": {
      if (state.messages.some((m) => m.id === ev.message.id)) return state;
      const typing = { ...state.typing };
      if (ev.message.author.kind === "human") delete typing[ev.message.author.member_id];
      return { ...state, messages: [...state.messages, ev.message], typing };
    }
    case "member_joined":
      return state.members.some((m) => m.id === ev.member.id) ? state : { ...state, members: [...state.members, ev.member] };
    case "member_left": {
      const typing = { ...state.typing };
      delete typing[ev.member.id];
      return { ...state, members: state.members.filter((m) => m.id !== ev.member.id), typing };
    }
    case "typing":
      if (ev.member.id === state.you?.id) return state;
      return { ...state, typing: { ...state.typing, [ev.member.id]: { name: ev.member.name, until: Date.now() + 3500 } } };
    default:
      return { ...state, run: applyRun(state.run, ev) };
  }
}
