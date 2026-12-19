import { WebSocketServer, WebSocket } from "ws";

// Kept in sync with src/net/protocol.ts (the browser imports that module).
const CHANNEL_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;
const GUEST_GROUP_LIMIT = 100;
const MAX_GUESTS_PER_CHANNEL = 300;

const HELLO_TIMEOUT_MS = 15_000;
const HEARTBEAT_MS = 30_000;
const MAX_PAYLOAD_BYTES = 256 * 1024;
const RATE_WINDOW_MS = 10_000;
const RATE_MAX_MESSAGES = 300;

function sendJson(socket, payload) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  try {
    socket.send(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function asText(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

/**
 * In-memory WebSocket relay. It is intentionally dumb: the host browser owns
 * all state; the relay only routes JSON frames inside one channel and reports
 * who is connected.
 */
export function createRelay({ path = "/ws", allowedOrigins = [] } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES });
  const startedAt = Date.now();
  const counters = { messagesIn: 0, messagesOut: 0, rateLimited: 0 };
  /** @type {Map<string, {name:string, hostSecret:string|null, hostName:string, host:WebSocket|null, guests:Map<string, {socket:WebSocket, clientId:string, group:number, clientName:string, connectedAt:number}>}>} */
  const channels = new Map();

  const send = (socket, payload) => {
    const ok = sendJson(socket, payload);
    if (ok) counters.messagesOut += 1;
    return ok;
  };

  const getChannel = (name) => {
    let channel = channels.get(name);
    if (!channel) {
      channel = { name, hostSecret: null, hostName: "", host: null, guests: new Map() };
      channels.set(name, channel);
    }
    return channel;
  };

  const deleteChannelIfEmpty = (channel) => {
    if (!channel.host && channel.guests.size === 0) channels.delete(channel.name);
  };

  const stats = () => {
    let guests = 0;
    let hosts = 0;
    for (const channel of channels.values()) {
      guests += channel.guests.size;
      if (channel.host) hosts += 1;
    }
    return {
      channels: channels.size,
      hosts,
      guests,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      messagesIn: counters.messagesIn,
      messagesOut: counters.messagesOut,
      rateLimited: counters.rateLimited,
    };
  };

  const presenceList = (channel) =>
    Array.from(channel.guests.values()).map((guest) => ({
      clientId: guest.clientId,
      group: guest.group,
      clientName: guest.clientName,
      connectedAt: guest.connectedAt,
      token: guest.token,
    }));

  const sendPresenceToHost = (channel) => {
    if (channel.host) send(channel.host, { type: "PRESENCE", guests: presenceList(channel) });
  };

  const broadcastHostStatus = (channel, onlyGuest = null) => {
    const message = {
      type: "HOST_STATUS",
      online: Boolean(channel.host && channel.host.readyState === WebSocket.OPEN),
      hostName: channel.hostName || undefined,
    };
    if (onlyGuest) {
      send(onlyGuest.socket, message);
      return;
    }
    for (const guest of channel.guests.values()) send(guest.socket, message);
  };

  const reject = (socket, code, message) => {
    send(socket, { type: "ERROR", code, message });
  };

  const handleHostHello = (socket, msg) => {
    const channelName = asText(msg.channel, 64);
    const secret = typeof msg.secret === "string" ? msg.secret : "";
    if (!CHANNEL_PATTERN.test(channelName) || secret.length < 8 || secret.length > 128) {
      reject(socket, "BAD_HELLO", "Invalid channel or secret");
      socket.close(4000, "BAD_HELLO");
      return;
    }
    const channel = getChannel(channelName);
    if (channel.hostSecret && channel.hostSecret !== secret) {
      reject(socket, "CHANNEL_TAKEN", "This host channel belongs to another device");
      socket.close(4003, "CHANNEL_TAKEN");
      return;
    }
    channel.hostSecret = secret;
    channel.hostName = asText(msg.hostName, 40) || channel.hostName;

    // A reconnecting host replaces its old socket.
    if (channel.host && channel.host !== socket) {
      const previous = channel.host;
      channel.host = null;
      try {
        previous.close(4001, "REPLACED");
      } catch {
        /* ignore */
      }
    }
    channel.host = socket;
    socket.role = "host";
    socket.channelName = channelName;

    send(socket, { type: "WELCOME", role: "host", channel: channelName });
    sendPresenceToHost(channel);
    broadcastHostStatus(channel);
  };

  const handleGuestHello = (socket, msg) => {
    const channelName = asText(msg.channel, 64);
    const group = Math.trunc(Number(msg.group));
    const clientId = asText(msg.clientId, 64);
    const clientName = asText(msg.clientName, 32) || "Guest";
    if (
      !CHANNEL_PATTERN.test(channelName) ||
      !Number.isInteger(group) ||
      group < 1 ||
      group > GUEST_GROUP_LIMIT ||
      clientId.length < 4
    ) {
      reject(socket, "BAD_HELLO", "Invalid guest hello");
      socket.close(4000, "BAD_HELLO");
      return;
    }
    const channel = getChannel(channelName);
    const existing = channel.guests.get(clientId);
    if (!existing && channel.guests.size >= MAX_GUESTS_PER_CHANNEL) {
      reject(socket, "CHANNEL_FULL", "Too many connected guests");
      socket.close(4004, "CHANNEL_FULL");
      return;
    }
    if (existing && existing.socket !== socket) {
      const previous = existing.socket;
      channel.guests.delete(clientId);
      try {
        previous.close(4001, "REPLACED");
      } catch {
        /* ignore */
      }
    }
    // A single socket joining twice as a different guest id leaves no ghost behind.
    if (socket.role === "guest" && socket.clientId && socket.clientId !== clientId) {
      const old = channel.guests.get(socket.clientId);
      if (old && old.socket === socket) channel.guests.delete(socket.clientId);
    }

    const token = asText(msg.token, 64);
    const guest = {
      socket,
      clientId,
      group,
      clientName,
      token,
      connectedAt: existing ? existing.connectedAt : Date.now(),
    };
    channel.guests.set(clientId, guest);
    socket.role = "guest";
    socket.channelName = channelName;
    socket.clientId = clientId;

    send(socket, { type: "WELCOME", role: "guest", channel: channelName });
    broadcastHostStatus(channel, guest);
    sendPresenceToHost(channel);
  };

  const handleMessage = (socket, msg) => {
    if (msg.type === "PING") {
      send(socket, {
        type: "PONG",
        t: typeof msg.t === "number" && Number.isFinite(msg.t) ? msg.t : null,
        serverTime: Date.now(),
      });
      return;
    }
    if (msg.type === "PONG") return;
    if (msg.type === "RELAY_STATS") {
      if (!socket.role || !socket.channelName) {
        reject(socket, "HELLO_REQUIRED", "Send HOST_HELLO or GUEST_HELLO first");
        return;
      }
      const channel = channels.get(socket.channelName);
      send(socket, {
        type: "RELAY_STATS",
        stats: {
          channel: channel
            ? {
                guests: channel.guests.size,
                hostOnline: Boolean(channel.host && channel.host.readyState === WebSocket.OPEN),
              }
            : null,
          relay: stats(),
        },
      });
      return;
    }
    if (msg.type === "HOST_HELLO") {
      if (socket.role) return;
      handleHostHello(socket, msg);
      return;
    }
    if (msg.type === "GUEST_HELLO") {
      // Guests may re-send HELLO on the same socket to update name/table.
      if (socket.role === "host") return;
      handleGuestHello(socket, msg);
      return;
    }
    if (!socket.role) {
      reject(socket, "HELLO_REQUIRED", "Send HOST_HELLO or GUEST_HELLO first");
      return;
    }
    const channel = channels.get(socket.channelName);
    if (!channel) return;

    if (socket.role === "guest") {
      if (msg.type !== "TO_HOST") return;
      const guest = channel.guests.get(socket.clientId);
      if (!guest || guest.socket !== socket) return;
      if (!channel.host || channel.host.readyState !== WebSocket.OPEN) {
        send(socket, { type: "ERROR", code: "HOST_OFFLINE" });
        return;
      }
      send(channel.host, {
        type: "GUEST_MSG",
        from: {
          clientId: guest.clientId,
          group: guest.group,
          clientName: guest.clientName,
          connectedAt: guest.connectedAt,
          token: guest.token,
        },
        data: msg.data ?? null,
      });
      return;
    }

    if (socket.role === "host") {
      if (msg.type === "TO_GUEST") {
        const guest = channel.guests.get(String(msg.to ?? ""));
        if (guest) send(guest.socket, { type: "FROM_HOST", data: msg.data ?? null });
        return;
      }
      if (msg.type === "BROADCAST") {
        for (const guest of channel.guests.values()) {
          send(guest.socket, { type: "FROM_HOST", data: msg.data ?? null });
        }
      }
    }
  };

  const handleDisconnect = (socket) => {
    if (socket.helloTimeout) clearTimeout(socket.helloTimeout);
    if (!socket.role || !socket.channelName) return;
    const channel = channels.get(socket.channelName);
    if (!channel) return;
    if (socket.role === "host" && channel.host === socket) {
      channel.host = null;
      broadcastHostStatus(channel);
    }
    if (socket.role === "guest") {
      const guest = channel.guests.get(socket.clientId);
      if (guest && guest.socket === socket) {
        channel.guests.delete(socket.clientId);
        sendPresenceToHost(channel);
      }
    }
    deleteChannelIfEmpty(channel);
  };

  wss.on("connection", (socket) => {
    socket.role = null;
    socket.channelName = null;
    socket.clientId = null;
    socket.isAlive = true;
    socket.helloTimeout = setTimeout(() => {
      if (!socket.role) {
        reject(socket, "HELLO_TIMEOUT", "No hello received");
        socket.close(4008, "HELLO_TIMEOUT");
      }
    }, HELLO_TIMEOUT_MS);

    socket.on("pong", () => {
      socket.isAlive = true;
    });
    socket.rateWindowStart = Date.now();
    socket.rateCount = 0;
    socket.rateWarned = false;
    socket.on("message", (raw, isBinary) => {
      if (isBinary) {
        reject(socket, "BAD_MESSAGE", "Binary frames are not supported");
        return;
      }
      const now = Date.now();
      if (now - socket.rateWindowStart >= RATE_WINDOW_MS) {
        socket.rateWindowStart = now;
        socket.rateCount = 0;
        socket.rateWarned = false;
      }
      socket.rateCount += 1;
      if (socket.rateCount > RATE_MAX_MESSAGES) {
        counters.rateLimited += 1;
        if (!socket.rateWarned) {
          socket.rateWarned = true;
          reject(socket, "RATE_LIMITED", "Too many messages, slow down");
        }
        return;
      }
      counters.messagesIn += 1;
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        reject(socket, "BAD_JSON", "Frames must be JSON");
        return;
      }
      if (!msg || typeof msg !== "object" || typeof msg.type !== "string") {
        reject(socket, "BAD_MESSAGE", "Missing type");
        return;
      }
      handleMessage(socket, msg);
    });
    socket.on("close", () => handleDisconnect(socket));
    socket.on("error", () => {
      /* close follows */
    });
  });

  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (socket.isAlive === false) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      try {
        socket.ping();
      } catch {
        /* ignore */
      }
    }
  }, HEARTBEAT_MS);
  heartbeat.unref?.();

  const handleUpgrade = (req, socket, head) => {
    let pathname = "/";
    try {
      pathname = new URL(req.url ?? "/", "http://relay.local").pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== path) {
      socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    if (allowedOrigins.length > 0) {
      const origin = req.headers.origin;
      if (origin && !allowedOrigins.includes(origin)) {
        socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  };

  return {
    path,
    wss,
    handleUpgrade,
    stats,
    close() {
      clearInterval(heartbeat);
      for (const socket of wss.clients) {
        try {
          socket.terminate();
        } catch {
          /* ignore */
        }
      }
      channels.clear();
      wss.close();
    },
  };
}
