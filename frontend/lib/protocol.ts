// Messages and live events shared by the server (WebSocket) and browser modes.

export type AgentKey = "planner" | "researcher" | "coder" | "reviewer";
export const AGENTS: { key: AgentKey; name: string; does: string }[] = [
  { key: "planner", name: "Planner", does: "Breaks the goal into steps" },
  { key: "researcher", name: "Researcher", does: "Finds and explains facts, can search the web" },
  { key: "coder", name: "Coder", does: "Writes Python and runs it in the sandbox" },
  { key: "reviewer", name: "Reviewer", does: "Checks the work and writes the answer" },
];

export type Member = { id: string; name: string; color: string };

export type Author =
  | { kind: "human"; name: string; member_id: string; color: string }
  | { kind: "agent"; name: string; agent: AgentKey }
  | { kind: "system"; name: string }
  | { kind: "sandbox"; name: string };

export type CodeResult = {
  stdout: string;
  stderr: string;
  exit_code: number;
  duration_ms: number;
  timed_out: boolean;
};

export type RunStep = {
  n: number;
  agent: "researcher" | "coder";
  task: string;
  output?: string;
  code?: string;
  result?: CodeResult;
  attempts?: number;
  ok?: boolean;
};

export type RunSummary = {
  id: string;
  goal: string;
  started_by: string;
  created_at: number;
  plan: { n: number; agent: "researcher" | "coder"; task: string }[];
  steps: RunStep[];
  duration_ms: number;
  status: "done";
};

export type Message = {
  id: string;
  author: Author;
  text: string;
  created_at: number;
  code?: string;
  result?: CodeResult;
  requested_by?: string;
  run?: RunSummary;
};

export type Workspace = { id: string; name: string; created_at: number };

export type Config = { gemini: boolean; sandbox: string };

type RunEventBase = { run_id: string; ts?: number };

export type RunEvent = RunEventBase &
  (
    | { type: "run_started"; run: { id: string; goal: string; started_by: string; created_at: number } }
    | { type: "plan"; steps: { n: number; agent: "researcher" | "coder"; task: string }[] }
    | { type: "agent_status"; agent: AgentKey; status: "working" | "done" | "error"; step?: number }
    | { type: "token"; agent: AgentKey; step: number; text: string }
    | { type: "code"; step: number; attempt: number; code: string; explanation: string }
    | ({ type: "code_result"; step: number; attempt: number } & CodeResult)
    | { type: "step_done"; step: number; agent: AgentKey; ok: boolean; output: string }
    | { type: "run_finished"; duration_ms: number }
    | { type: "run_failed"; error: string }
    | { type: "run_stopped" }
    | { type: "stopping"; by: string }
  );

export type ServerEvent =
  | {
      type: "snapshot";
      you: Member;
      workspace: Workspace;
      messages: Message[];
      members: Member[];
      run_events: RunEvent[];
      config: Config;
    }
  | { type: "message"; message: Message }
  | { type: "member_joined"; member: Member }
  | { type: "member_left"; member: Member }
  | { type: "typing"; member: Member }
  | RunEvent;

export type ClientEvent =
  | { type: "message"; text: string; crew?: boolean }
  | { type: "stop" }
  | { type: "typing" };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** A run event before the run id and timestamp are attached. */
export type RunEventBody = DistributiveOmit<RunEvent, "run_id" | "ts">;
