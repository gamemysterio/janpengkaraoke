export type RelayStatus = "connected" | "reconnecting";

export interface RelayOptions {
  url: string;
  /** Built fresh on every (re)connect so exported state stays current. */
  hello: () => Record<string, unknown>;
  onMessage: (message: unknown) => void;
  onStatus?: (status: RelayStatus) => void;
}

export interface RelayHandle {
  send: (message: unknown) => boolean;
  close: () => void;
  isOpen: () => boolean;
}

/** ws(s)://<current-host>/ws unless VITE_RELAY_URL points elsewhere (e.g. Capacitor builds). */
export function resolveRelayUrl(): string {
  const configured = (import.meta.env.VITE_RELAY_URL as string | undefined)?.trim();
  if (configured) return configured;
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws`;
}

/**
 * Small auto-reconnecting JSON WebSocket client.
 * First frame after every open is the hello produced by `hello()`.
 */
export function openRelay(options: RelayOptions): RelayHandle {
  let socket: WebSocket | null = null;
  let closed = false;
  let attempt = 0;
  let retryTimer: number | undefined;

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
      options.onStatus?.("connected");
    };

    current.onmessage = (event) => {
      if (socket !== current) return;
      try {
        options.onMessage(JSON.parse(String(event.data)));
      } catch {
        /* ignore malformed frames */
      }
    };

    current.onclose = () => {
      if (socket !== current) return;
      socket = null;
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
    const delay = Math.min(8000, 400 * 2 ** Math.min(attempt, 5));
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
      const current = socket;
      socket = null;
      try {
        current?.close();
      } catch {
        /* ignore */
      }
    },
    isOpen(): boolean {
      return socket !== null && socket.readyState === WebSocket.OPEN;
    },
  };
}
