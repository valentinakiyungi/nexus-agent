// Runs Python with Pyodide (CPython compiled to WebAssembly) off the main thread,
// so a long-running script can be stopped by terminating this worker.
let pyodide = null;

async function init(indexURL) {
  if (pyodide) return pyodide;
  const { loadPyodide } = await import(indexURL + "pyodide.mjs");
  pyodide = await loadPyodide({ indexURL });
  return pyodide;
}

self.onmessage = async (event) => {
  const { id, code, indexURL } = event.data;
  const out = [];
  const err = [];
  const started = performance.now();
  try {
    const py = await init(indexURL);
    self.postMessage({ id, type: "ready" });
    py.setStdout({ batched: (s) => out.push(s) });
    py.setStderr({ batched: (s) => err.push(s) });
    try {
      await py.loadPackagesFromImports(code, { messageCallback: () => {} });
    } catch (e) {
      err.push(`Could not load a package: ${e.message}`);
    }
    const globals = py.globals.get("dict")();
    try {
      await py.runPythonAsync(code, { globals });
      self.postMessage({ id, type: "done", result: { stdout: out.join("\n") + (out.length ? "\n" : ""), stderr: err.join("\n"), exit_code: 0, duration_ms: Math.round(performance.now() - started), timed_out: false } });
    } finally {
      globals.destroy();
    }
  } catch (e) {
    const message = String(e && e.message ? e.message : e);
    // Pyodide wraps Python tracebacks in PythonError; keep the traceback but drop Pyodide's own
    // frames (and their source/caret lines) so it reads like plain Python's.
    err.push(cleanTraceback(message).trim());
    self.postMessage({ id, type: "done", result: { stdout: out.join("\n") + (out.length ? "\n" : ""), stderr: err.join("\n"), exit_code: 1, duration_ms: Math.round(performance.now() - started), timed_out: false } });
  }
};

function cleanTraceback(text) {
  const lines = text.split("\n");
  const kept = [];
  for (let i = 0; i < lines.length; i++) {
    const frame = lines[i].match(/^\s*File "([^"]+)"/);
    if (frame && frame[1].startsWith("/lib/python")) {
      // skip the frame line and its indented source / caret / "...<n lines>..." lines
      while (i + 1 < lines.length && /^\s{4,}|^\s*\.\.\.<\d+ lines>\.\.\./.test(lines[i + 1]) && !/^\s*File "/.test(lines[i + 1])) i++;
      continue;
    }
    kept.push(lines[i]);
  }
  return kept.join("\n");
}
