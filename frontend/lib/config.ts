// Where the backend is:
//   NEXT_PUBLIC_API_URL unset        -> http://localhost:8000 (local development, Docker)
//   NEXT_PUBLIC_API_URL="" or "browser" -> no backend: the crew runs in the browser (GitHub Pages)
const RAW = process.env.NEXT_PUBLIC_API_URL;
export const BROWSER_MODE = RAW !== undefined && (RAW.trim() === "" || RAW.trim() === "browser");
export const API_URL = (RAW?.trim() && !BROWSER_MODE ? RAW.trim() : "http://localhost:8000").replace(/\/$/, "");
export const WS_URL = API_URL.replace(/^http/, "ws");
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";
export const PYODIDE_URL = process.env.NEXT_PUBLIC_PYODIDE_URL || "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";
export const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-3.5-flash", "gemini-3.1-flash-lite"];

export function workspaceHref(id: string) {
  return `${BASE_PATH}/w/?id=${encodeURIComponent(id)}`;
}
