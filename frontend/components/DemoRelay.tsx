"use client";

// The landing page's one moving part: the relay plays through an example run.
import { useEffect, useState } from "react";
import type { AgentKey } from "@/lib/protocol";
import type { AgentState } from "@/lib/state";
import { CrewRelay } from "./CrewRelay";

const GOAL = "How much does $500 a month grow to in 10 years at 6% a year?";
const BEATS: { agent: AgentKey | null; text: string }[] = [
  { agent: "planner", text: "Planner: split the goal into two steps" },
  { agent: "researcher", text: "Researcher: monthly deposits compound once a month" },
  { agent: "coder", text: "Coder: ran it in Python, 120 deposits → $81,939.67" },
  { agent: "reviewer", text: "Reviewer: “About $81,940, of which $21,940 is interest.”" },
  { agent: null, text: "Done in 14 s. Everyone in the workspace watched it happen." },
];
const ORDER: AgentKey[] = ["planner", "researcher", "coder", "reviewer"];

export function DemoRelay() {
  const [beat, setBeat] = useState(-1);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setBeat(BEATS.length - 1);
      return;
    }
    let i = -1;
    const t = setInterval(() => {
      i = i + 1 > BEATS.length ? -1 : i + 1; // pause one beat on the idle relay before replaying
      setBeat(Math.min(i, BEATS.length - 1));
    }, 1900);
    return () => clearInterval(t);
  }, []);

  const current = beat >= 0 ? BEATS[beat] : null;
  const agents = Object.fromEntries(
    ORDER.map((a, idx) => {
      const at = current?.agent ? ORDER.indexOf(current.agent) : beat === BEATS.length - 1 ? ORDER.length : -1;
      const s: AgentState = idx < at ? "done" : idx === at ? "working" : "idle";
      return [a, s];
    }),
  ) as Record<AgentKey, AgentState>;

  return (
    <div>
      <p className="text-[13px] text-muted">Example goal</p>
      <p className="mt-0.5 font-semibold leading-snug">{GOAL}</p>
      <div className="mt-5">
        <CrewRelay agents={beat >= 0 ? agents : undefined} />
      </div>
      <p className="mt-4 min-h-[1.5em] border-t border-rule pt-3 text-[14px]" aria-live="off">
        {current ? current.text : <span className="text-muted">Starting…</span>}
      </p>
    </div>
  );
}
