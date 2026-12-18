// Small wrappers around localStorage that never throw (private mode, quota).
export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked */
  }
}

export function remove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export type Recent = { id: string; name: string; visited: number };

export function recentWorkspaces(): Recent[] {
  return load<Recent[]>("nexus.recent", []).sort((a, b) => b.visited - a.visited);
}

export function rememberWorkspace(id: string, name: string) {
  const list = recentWorkspaces().filter((r) => r.id !== id);
  save("nexus.recent", [{ id, name, visited: Date.now() }, ...list].slice(0, 12));
}

export function forgetWorkspace(id: string) {
  save("nexus.recent", recentWorkspaces().filter((r) => r.id !== id));
}

export const getName = () => load<string>("nexus.name", "");
export const setName = (name: string) => save("nexus.name", name);
export const getGeminiKey = () => load<string>("nexus.geminiKey", "");
export const setGeminiKey = (key: string) => (key ? save("nexus.geminiKey", key) : remove("nexus.geminiKey"));
