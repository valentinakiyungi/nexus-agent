// The crew, running in the browser: Planner -> Researcher/Coder steps -> Reviewer.
// Mirrors backend/app/crew/crew.py and emits the same events.
import type { AgentKey, CodeResult, RunEventBody, RunStep } from "../protocol";
import { CODE_SCHEMA, GeminiBrowser, GeminiError, PLAN_SCHEMA } from "./gemini";
import * as prompts from "./prompts";
import { runPython } from "./sandbox";

type Emit = (e: RunEventBody) => void;
type PlanStep = { agent: "researcher" | "coder"; task: string };

const NAMES: Record<AgentKey, string> = { planner: "Planner", researcher: "Researcher", coder: "Coder", reviewer: "Reviewer" };
const clip = (t: string, n = 4000) => (t.length <= n ? t : t.slice(0, n) + "\n… (truncated)");

function note(s: RunStep) {
  const head = `Step ${s.n} (${NAMES[s.agent]}): ${s.task}`;
  if (s.agent === "coder") return `${head}\n${s.ok ? "Script output:" : "The script failed:"}\n${s.output || "(no output)"}`;
  return `${head}\n${s.output}`;
}

/** Batch streamed text into a few events per second. */
function buffered(emit: Emit, agent: AgentKey, step: number) {
  let buf = "";
  let last = performance.now();
  const flush = () => {
    if (buf) emit({ type: "token", agent, step, text: buf });
    buf = "";
    last = performance.now();
  };
  return {
    add(t: string) {
      buf += t;
      if (performance.now() - last > 80 || buf.length > 160) flush();
    },
    flush,
  };
}

export async function runCrew(opts: {
  goal: string;
  context: string;
  gemini: GeminiBrowser;
  emit: Emit;
  signal: AbortSignal;
  maxSteps?: number;
  maxCodeAttempts?: number;
}) {
  const { goal, context, gemini, emit, signal } = opts;
  const maxSteps = opts.maxSteps ?? 5;
  const maxCode = opts.maxCodeAttempts ?? 3;
  const started = performance.now();
  const check = () => {
    if (signal.aborted) throw new DOMException("stopped", "AbortError");
  };

  emit({ type: "agent_status", agent: "planner", status: "working" });
  let plan: PlanStep[];
  try {
    const p = await gemini.json<{ steps: PlanStep[] }>(prompts.planner(goal, context, maxSteps), PLAN_SCHEMA, signal);
    plan = (p.steps || []).filter((s) => (s.agent === "researcher" || s.agent === "coder") && s.task).slice(0, maxSteps);
    if (!plan.length) throw new GeminiError("empty plan");
  } catch (e) {
    if (signal.aborted || (e instanceof GeminiError && /key|refused/i.test(e.message))) throw e;
    plan = [{ agent: "researcher", task: goal }];
  }
  const steps = plan.map((s, i) => ({ n: i + 1, ...s }));
  emit({ type: "plan", steps });
  emit({ type: "agent_status", agent: "planner", status: "done" });

  const results: RunStep[] = [];
  for (const s of steps) {
    check();
    const notes = results.map(note).join("\n\n");
    const step: RunStep = { ...s, output: "", ok: true };
    emit({ type: "agent_status", agent: s.agent, status: "working", step: s.n });
    if (s.agent === "researcher") {
      const b = buffered(emit, "researcher", s.n);
      step.output = await gemini.stream(prompts.researcher(s.task, goal, notes), (t) => b.add(t), { search: true, signal });
      b.flush();
    } else {
      let previous: string | null = null;
      for (let attempt = 1; attempt <= maxCode; attempt++) {
        check();
        const draft: { code: string; explanation?: string } = await gemini.json<{ code: string; explanation?: string }>(prompts.coder(s.task, goal, notes, previous), CODE_SCHEMA, signal);
        if (typeof draft?.code !== "string" || !draft.code.trim()) throw new GeminiError("Gemini returned no code for this step.");
        step.code = draft.code;
        step.attempts = attempt;
        emit({ type: "code", step: s.n, attempt, code: draft.code, explanation: draft.explanation || "" });
        const result: CodeResult = await runPython(draft.code, signal);
        step.result = result;
        emit({ type: "code_result", step: s.n, attempt, ...result });
        step.ok = result.exit_code === 0;
        step.output = clip(step.ok ? result.stdout : result.stderr || result.stdout);
        if (step.ok) break;
        previous = `Code:\n${draft.code}\n\nError:\n${clip(result.stderr, 2000)}`;
      }
    }
    results.push(step);
    emit({ type: "step_done", step: s.n, agent: s.agent, ok: !!step.ok, output: step.output || "" });
    emit({ type: "agent_status", agent: s.agent, status: step.ok ? "done" : "error", step: s.n });
  }

  check();
  emit({ type: "agent_status", agent: "reviewer", status: "working" });
  const b = buffered(emit, "reviewer", 0);
  const answer = await gemini.stream(prompts.reviewer(goal, results.map(note).join("\n\n"), context), (t) => b.add(t), { signal });
  b.flush();
  emit({ type: "agent_status", agent: "reviewer", status: "done" });
  return { answer: answer.trim(), plan: steps, steps: results, duration_ms: Math.round(performance.now() - started) };
}
