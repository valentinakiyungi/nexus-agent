import type { ClientEvent, ServerEvent } from "./protocol";
import { WS_URL } from "./config";

export interface WorkspaceConnection {
  send(event: ClientEvent): void;
  close(): void;
}

export type Listener = (event: ServerEvent | { type: "connection"; connection: "connecting" | "open" | "reconnecting" | "closed"; error?: string }) => void;

/** WebSocket to the backend, with automatic reconnection. */
export function connectToServer(workspaceId: string, name: string, listen: Listener): WorkspaceConnection {
  let socket: WebSocket | null = null;
  let closed = false;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const queue: ClientEvent[] = [];

  const open = () => {
    listen({ type: "connection", connection: attempt === 0 ? "connecting" : "reconnecting" });
    socket = new WebSocket(`${WS_URL}/ws/workspaces/${encodeURIComponent(workspaceId)}?name=${encodeURIComponent(name)}`);
    socket.onopen = () => {
      attempt = 0;
      while (queue.length && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(queue.shift()));
    };
    socket.onmessage = (e) => {
      try {
        listen(JSON.parse(e.data));
      } catch {
        /* ignore malformed events */
      }
    };
    socket.onclose = (e) => {
      if (closed) return;
      if (e.code === 4404) {
        closed = true;
        listen({ type: "connection", connection: "closed", error: "This workspace doesn't exist. Check the link, or create a new one." });
        return;
      }
      if (e.code === 4403) {
        closed = true;
        listen({ type: "connection", connection: "closed", error: "The server doesn't accept connections from this address. Add it to ALLOWED_ORIGINS." });
        return;
      }
      attempt += 1;
      listen({ type: "connection", connection: "reconnecting", error: attempt > 2 ? "Can't reach the server. Retrying…" : undefined });
      timer = setTimeout(open, Math.min(10_000, 500 * 2 ** attempt));
    };
  };
  open();

  return {
    send(event) {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event));
      else if (event.type !== "typing") queue.push(event);
    },
    close() {
      closed = true;
      clearTimeout(timer);
      socket?.close();
    },
  };
}
