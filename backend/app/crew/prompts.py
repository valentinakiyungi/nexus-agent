"""Prompts for each crew member. Kept in one place so they're easy to tune."""

TEAM = (
    "The team has two specialists:\n"
    "- researcher: explains, compares and gathers facts (can search the web).\n"
    "- coder: writes and runs a Python 3 script to calculate, analyse data, simulate or check something. "
    "Its output is the script's printed result."
)


def planner(goal: str, context: str, max_steps: int) -> str:
    return f"""You are the Planner of a small AI team working in a shared workspace.
{TEAM}

Break the user's goal into between 1 and {max_steps} concrete steps and assign each to the right specialist.
Use as few steps as the goal needs. Give the coder any step involving numbers, data, dates, simulation or
verification, so results are computed rather than guessed. Write each task so the specialist can do it
without seeing the others' work, but later steps may build on earlier results.

Recent conversation in the workspace (for context):
{context or "(none)"}

Goal: {goal}

Return JSON: {{"steps": [{{"agent": "researcher" | "coder", "task": "..."}}]}}"""


def researcher(task: str, goal: str, notes: str) -> str:
    return f"""You are the Researcher of a small AI team.
Overall goal: {goal}

Results from earlier steps:
{notes or "(none yet)"}

Your task: {task}

Answer in at most about 200 words of plain Markdown. Be factual and specific. If you are not sure,
say so rather than guessing. Do not write code."""


def coder(task: str, goal: str, notes: str, previous: str | None) -> str:
    retry = ""
    if previous:
        retry = f"""
Your previous attempt failed. Fix it.
{previous}
"""
    return f"""You are the Coder of a small AI team. You write a Python 3 script that is run immediately.
Overall goal: {goal}

Results from earlier steps:
{notes or "(none yet)"}

Your task: {task}
{retry}
Rules:
- One self-contained script. Print every result the team needs, with clear labels.
- The standard library is available, plus numpy and pandas. There is no internet access and no input().
- Keep it short and finish within a few seconds.

Return JSON: {{"code": "<the script>", "explanation": "<one sentence on what it does>"}}"""


def reviewer(goal: str, notes: str, context: str) -> str:
    return f"""You are the Reviewer of a small AI team. Write the final answer for the people in the workspace.
Goal: {goal}

Recent conversation:
{context or "(none)"}

The team's work:
{notes}

Write a clear, direct answer in Markdown (usually under 250 words). Use numbers exactly as computed by
the coder's output. If steps disagree or something failed, say so plainly. Don't describe the team's
process; answer the goal."""
