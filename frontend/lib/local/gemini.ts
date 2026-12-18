// Gemini REST client for the in-browser crew. The visitor's own API key is
// sent only to Google (generativelanguage.googleapis.com).
import { GEMINI_MODELS } from "../config";

const API = "https://generativelanguage.googleapis.com/v1beta/models";
const BUSY = new Set([429, 500, 502, 503, 504]);

export class GeminiError extends Error {}

type Schema = Record<string, unknown>;

export const PLAN_SCHEMA: Schema = {
  type: "OBJECT",
  properties: {
    steps: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { agent: { type: "STRING", enum: ["researcher", "coder"] }, task: { type: "STRING" } },
        required: ["agent", "task"],
      },
    },
  },
  required: ["steps"],
};

export const CODE_SCHEMA: Schema = {
  type: "OBJECT",
  properties: { code: { type: "STRING" }, explanation: { type: "STRING" } },
  required: ["code"],
};

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(signal.reason);
    });
  });

async function errorText(res: Response) {
  try {
    const body = await res.json();
    return body?.error?.message || res.statusText;
  } catch {
    return res.statusText;
  }
}

export class GeminiBrowser {
  constructor(private key: string, private models = GEMINI_MODELS) {}

  private headers() {
    return { "content-type": "application/json", "x-goog-api-key": this.key };
  }

  async json<T>(prompt: string, schema: Schema, signal?: AbortSignal): Promise<T> {
    let last = "no response";
    for (const model of this.models) {
      for (let attempt = 0; attempt < 3; attempt++) {
        let res: Response;
        try {
          res = await fetch(`${API}/${model}:generateContent`, {
            method: "POST",
            headers: this.headers(),
            signal,
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0.2 },
            }),
          });
        } catch (e) {
          if (signal?.aborted) throw e;
          last = `${model}: network error`;
          break;
        }
        if (res.ok) {
          const body = await res.json();
          const text: string = body?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "";
          try {
            return JSON.parse(text) as T;
          } catch {
            last = `${model}: unreadable answer`;
            continue;
          }
        }
        last = `${model}: ${res.status} ${await errorText(res)}`;
        if (res.status === 400 || res.status === 401 || res.status === 403) throw new GeminiError(friendly(res.status, last));
        if (BUSY.has(res.status)) {
          await sleep(2000 * 2 ** attempt, signal);
          continue;
        }
        break;
      }
    }
    throw new GeminiError(`Gemini didn't answer: ${last}`);
  }

  /** Stream text; with `search`, ask Gemini to ground the answer in Google Search. */
  async stream(prompt: string, onToken: (t: string) => void, opts: { search?: boolean; signal?: AbortSignal } = {}): Promise<string> {
    let last = "no response";
    for (const model of this.models) {
      for (const useSearch of opts.search ? [true, false] : [false]) {
        let res: Response;
        try {
          res = await fetch(`${API}/${model}:streamGenerateContent?alt=sse`, {
            method: "POST",
            headers: this.headers(),
            signal: opts.signal,
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.4 },
              ...(useSearch ? { tools: [{ google_search: {} }] } : {}),
            }),
          });
        } catch (e) {
          if (opts.signal?.aborted) throw e;
          last = `${model}: network error`;
          break;
        }
        if (!res.ok || !res.body) {
          last = `${model}: ${res.status} ${await errorText(res)}`;
          if (res.status === 401 || res.status === 403) throw new GeminiError(friendly(res.status, last));
          if (BUSY.has(res.status)) {
            await sleep(2000, opts.signal);
            break;
          }
          continue; // retry without search, then the next model
        }
        let out = "";
        const sources = new Map<string, string>();
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let i: number;
          while ((i = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, i).trim();
            buffer = buffer.slice(i + 1);
            if (!line.startsWith("data:")) continue;
            try {
              const chunk = JSON.parse(line.slice(5));
              const cand = chunk?.candidates?.[0];
              const text = (cand?.content?.parts || []).map((p: { text?: string }) => p.text || "").join("");
              if (text) {
                out += text;
                onToken(text);
              }
              for (const g of cand?.groundingMetadata?.groundingChunks || []) {
                if (g?.web?.uri && sources.size < 5) sources.set(g.web.uri, g.web.title || g.web.uri);
              }
            } catch {
              /* partial line */
            }
          }
        }
        if (sources.size) {
          const tail = "\n\nSources: " + [...sources].map(([u, t]) => `[${t}](${u})`).join(", ");
          onToken(tail);
          out += tail;
        }
        if (out) return out;
        last = `${model}: empty answer`;
      }
    }
    throw new GeminiError(`Gemini didn't answer: ${last}`);
  }
}

function friendly(status: number, detail: string) {
  if (status === 400 && /api key/i.test(detail)) return "That Gemini API key isn't valid. Check it in Settings.";
  if (status === 401 || status === 403) return "Gemini refused the API key. Check it in Settings, or create a new one at aistudio.google.com.";
  return `Gemini rejected the request: ${detail}`;
}
