export type RelayStatus = "connected" | "reconnecting";

export interface RelayOptions {
  url: string;
  /** Built fresh on every (re)connect so exported state stays current. */
  hello: () => Record<string, unknown>;
  onMessage: (message: unknown) => void;
  onStatus?: (status: RelayStatus) => void;
  /** Round-trip latency measured by app-level PING/PONG, or null when offline. */
  onLatency?: (latencyMs: number | null) => void;
}

export interface RelayHandle {
  send: (message: unknown) => boolean;
  close: () => void;
  isOpen: () => boolean;
  latency: () => number | null;
  /** Drops a stale socket and reconnects immediately (used when returning to the app). */
  reconnect: () => void;
}

/** ws(s)://<current-host>/ws unless VITE_RELAY_URL points elsewhere (e.g. Capacitor builds). */
export function resolveRelayUrl(): string {
  const configured = (import.meta.env.VITE_RELAY_URL as string | undefined)?.trim();
  if (configured) return configured;
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws`;
}

const PING_INTERVAL_MS = 20_000;
const PONG_TIMEOUT_MS = 45_000;

/**
 * Auto-reconnecting JSON WebSocket client with jittered exponential backoff,
 * app-level heartbeat (PING/PONG) and latency tracking.
 * First frame after every open is the hello produced by `hello()`.
 */
export function openRelay(options: RelayOptions): RelayHandle {
  let socket: WebSocket | null = null;
  let closed = false;
  let attempt = 0;
  let retryTimer: number | undefined;
  let pingTimer: number | undefined;
  let lastPingAt: number | null = null;
  let latencyMs: number | null = null;

  const stopHeartbeat = (): void => {
    if (pingTimer !== undefined) {
      window.clearInterval(pingTimer);
      pingTimer = undefined;
    }
    lastPingAt = null;
    if (latencyMs !== null) {
      latencyMs = null;
      options.onLatency?.(null);
    }
  };

  const startHeartbeat = (current: WebSocket): void => {
    stopHeartbeat();
    const ping = () => {
      if (socket !== current || current.readyState !== WebSocket.OPEN) return;
      if (lastPingAt !== null && Date.now() - lastPingAt > PONG_TIMEOUT_MS) {
        // Dead link: closing triggers the normal reconnect path.
        try {
          current.close();
        } catch {
          /* ignore */
        }
        return;
      }
      lastPingAt = Date.now();
      try {
        current.send(JSON.stringify({ type: "PING", t: lastPingAt }));
      } catch {
        /* ignore */
      }
    };
    ping();
    pingTimer = window.setInterval(ping, PING_INTERVAL_MS);
  };

  const connect = (): void => {
    if (closed) return;
    let current: WebSocket;
    try {
      current = new WebSocket(options.url);
    } catch {
      options.onStatus?.("reconnecting");
      scheduleRetry();
      return;
    }
    socket = current;

    current.onopen = () => {
      if (socket !== current) return;
      attempt = 0;
      try {
        current.send(JSON.stringify(options.hello()));
      } catch {
        /* ignore */
      }
      startHeartbeat(current);
      options.onStatus?.("connected");
    };

    current.onmessage = (event) => {
      if (socket !== current) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (parsed && typeof parsed === "object") {
        const frame = parsed as { type?: unknown; t?: unknown };
        if (frame.type === "PONG") {
          if (typeof frame.t === "number") {
            latencyMs = Math.max(0, Date.now() - frame.t);
            options.onLatency?.(latencyMs);
          }
          lastPingAt = null;
          return;
        }
      }
      options.onMessage(parsed);
    };

    current.onclose = () => {
      if (socket !== current) return;
      socket = null;
      stopHeartbeat();
      if (!closed) {
        options.onStatus?.("reconnecting");
        scheduleRetry();
      }
    };

    current.onerror = () => {
      // onclose follows and handles reconnection.
    };
  };

  const scheduleRetry = (): void => {
    if (closed) return;
    attempt += 1;
    const base = Math.min(15_000, 500 * 2 ** Math.min(attempt - 1, 5));
    const delay = Math.round(base * (0.7 + Math.random() * 0.6));
    retryTimer = window.setTimeout(connect, delay);
  };

  connect();

  return {
    send(message: unknown): boolean {
      if (!socket || socket.readyState !== WebSocket.OPEN) return false;
      try {
        socket.send(JSON.stringify(message));
        return true;
      } catch {
        return false;
      }
    },
    close(): void {
      closed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      stopHeartbeat();
      const current = socket;
      socket = null;
      try {
        current?.close();
      } catch {
        /* ignore */
      }
    },
    reconnect(): void {
      if (closed) return;
      if (retryTimer !== undefined) {
        window.clearTimeout(retryTimer);
        retryTimer = undefined;
      }
      attempt = 0;
      const previous = socket;
      socket = null;
      stopHeartbeat();
      try {
        previous?.close();
      } catch {
        /* ignore */
      }
      connect();
    },
    isOpen(): boolean {
      return socket !== null && socket.readyState === WebSocket.OPEN;
    },
    latency(): number | null {
      return latencyMs;
    },
  };
}
