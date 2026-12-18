// Python in the browser via Pyodide in a Web Worker. A script that runs too
// long is stopped by terminating the worker (the next run starts a fresh one).
import type { CodeResult } from "../protocol";
import { BASE_PATH, PYODIDE_URL } from "../config";

const RUN_TIMEOUT_MS = 30_000;
const LOAD_TIMEOUT_MS = 120_000;

let worker: Worker | null = null;
let seq = 0;

function getWorker() {
  if (!worker) worker = new Worker(`${BASE_PATH}/pyodide-worker.js`, { type: "module" });
  return worker;
}

export function runPython(code: string, signal?: AbortSignal): Promise<CodeResult> {
  const w = getWorker();
  const id = ++seq;
  return new Promise((resolve) => {
    let timer = setTimeout(() => finish(stopped("Loading Python took too long. Check your connection and try again.")), LOAD_TIMEOUT_MS);
    const started = performance.now();

    const stopped = (msg: string, timed_out = true): CodeResult => {
      w.terminate();
      worker = null;
      return { stdout: "", stderr: msg, exit_code: 124, duration_ms: Math.round(performance.now() - started), timed_out };
    };
    const finish = (r: CodeResult) => {
      clearTimeout(timer);
      w.removeEventListener("message", onMessage);
      w.removeEventListener("error", onError);
      resolve(r);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.data?.id !== id) return;
      if (e.data.type === "ready") {
        clearTimeout(timer);
        timer = setTimeout(() => finish(stopped(`Stopped: the code ran longer than ${RUN_TIMEOUT_MS / 1000} seconds.`)), RUN_TIMEOUT_MS);
      } else if (e.data.type === "done") finish(e.data.result);
    };
    const onError = (e: ErrorEvent) => finish(stopped(`Python couldn't start: ${e.message || "worker error"}`, false));
    signal?.addEventListener("abort", () => finish(stopped("Stopped.", false)));
    w.addEventListener("message", onMessage);
    w.addEventListener("error", onError);
    w.postMessage({ id, code, indexURL: PYODIDE_URL });
  });
}
