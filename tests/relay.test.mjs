import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import { createAppServer } from "../server/app.mjs";
import {
  buildSearchQuery,
  extractVideoResults,
  isKaraokeCandidate,
  normalizeSearchMode,
  normalizeSearchQuery,
  parseSearchHtml,
} from "../server/search.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MISSING_DIST = path.join(__dirname, "no-such-dist");

async function startServer(t) {
  const { server, relay } = createAppServer({ staticDir: MISSING_DIST, allowedOrigins: [] });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const sockets = [];
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  t.after(async () => {
    for (const ws of sockets) {
      try {
        ws.terminate();
      } catch {
        /* ignore */
      }
    }
    relay.close();
    await new Promise((resolve) => server.close(resolve));
  });
  return {
    relay,
    base: `http://127.0.0.1:${port}`,
    wsUrl,
    connectClient() {
      const client = connect(wsUrl);
      sockets.push(client.ws);
      return client;
    },
  };
}

function connect(url) {
  const ws = new WebSocket(url);
  const inbox = [];
  const waiters = [];
  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    const index = waiters.findIndex((waiter) => waiter.predicate(msg));
    if (index >= 0) {
      const [waiter] = waiters.splice(index, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(msg);
    } else {
      inbox.push(msg);
    }
  });
  const next = (predicate, timeoutMs = 2000) =>
    new Promise((resolve, reject) => {
      const index = inbox.findIndex(predicate);
      if (index >= 0) {
        resolve(inbox.splice(index, 1)[0]);
        return;
      }
      const timer = setTimeout(() => {
        const waiterIndex = waiters.findIndex((waiter) => waiter.timer === timer);
        if (waiterIndex >= 0) waiters.splice(waiterIndex, 1);
        reject(new Error(`Timed out waiting for frame. Inbox: ${JSON.stringify(inbox)}`));
      }, timeoutMs);
      waiters.push({ predicate, resolve, timer });
    });
  const open = new Promise((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  const closed = new Promise((resolve) => ws.once("close", (code) => resolve(code)));
  return {
    ws,
    open,
    closed,
    next,
    send: (obj) => ws.send(JSON.stringify(obj)),
  };
}

test("relay: host and guest handshake, request forwarding and broadcasts", async (t) => {
  const env = await startServer(t);
  const host = env.connectClient();
  await host.open;
  host.send({ type: "HOST_HELLO", channel: "chan_flow_1", secret: "secret_12345678", hostName: "Peng Stage" });
  assert.deepEqual(await host.next((m) => m.type === "WELCOME"), {
    type: "WELCOME",
    role: "host",
    channel: "chan_flow_1",
  });
  assert.deepEqual(await host.next((m) => m.type === "PRESENCE"), { type: "PRESENCE", guests: [] });

  const guest = env.connectClient();
  await guest.open;
  guest.send({
    type: "GUEST_HELLO",
    channel: "chan_flow_1",
    group: 2,
    clientId: "guest_aaaa",
    clientName: "Fah",
    token: "qr_token_fah",
  });
  assert.deepEqual(await guest.next((m) => m.type === "WELCOME"), {
    type: "WELCOME",
    role: "guest",
    channel: "chan_flow_1",
  });
  const hostStatus = await guest.next((m) => m.type === "HOST_STATUS");
  assert.equal(hostStatus.online, true);
  assert.equal(hostStatus.hostName, "Peng Stage");

  host.send({ type: "PING", t: 12345 });
  const pong = await host.next((m) => m.type === "PONG");
  assert.equal(pong.t, 12345);
  assert.equal(typeof pong.serverTime, "number");

  host.send({ type: "RELAY_STATS" });
  const relayStats = await host.next((m) => m.type === "RELAY_STATS");
  assert.equal(relayStats.stats.channel.guests, 1);
  assert.equal(relayStats.stats.channel.hostOnline, true);
  assert.equal(typeof relayStats.stats.relay.uptimeSec, "number");

  const presence = await host.next((m) => m.type === "PRESENCE");
  assert.equal(presence.guests.length, 1);
  assert.equal(presence.guests[0].clientId, "guest_aaaa");
  assert.equal(presence.guests[0].group, 2);
  assert.equal(presence.guests[0].clientName, "Fah");
  assert.equal(presence.guests[0].token, "qr_token_fah");
  assert.equal(typeof presence.guests[0].connectedAt, "number");

  guest.send({
    type: "TO_HOST",
    data: { kind: "REQUEST", video: { youtubeVideoId: "dQw4w9WgXcQ", songTitle: "Song", durationSeconds: 213 } },
  });
  const forwarded = await host.next((m) => m.type === "GUEST_MSG");
  assert.equal(forwarded.from.clientId, "guest_aaaa");
  assert.equal(forwarded.from.group, 2);
  assert.equal(forwarded.from.token, "qr_token_fah");
  assert.equal(forwarded.data.kind, "REQUEST");
  assert.equal(forwarded.data.video.youtubeVideoId, "dQw4w9WgXcQ");

  host.send({ type: "TO_GUEST", to: "guest_aaaa", data: { kind: "NOTICE", code: "REQUEST_ACCEPTED", title: "Song" } });
  const notice = await guest.next((m) => m.type === "FROM_HOST");
  assert.equal(notice.data.code, "REQUEST_ACCEPTED");

  const stateFrame = { kind: "STATE", state: { hostName: "Peng Stage", queue: [], groups: [] } };
  host.send({ type: "BROADCAST", data: stateFrame });
  const broadcast = await guest.next((m) => m.type === "FROM_HOST");
  assert.equal(broadcast.data.kind, "STATE");
  assert.equal(broadcast.data.state.hostName, "Peng Stage");

  guest.ws.close();
  const afterLeave = await host.next((m) => m.type === "PRESENCE");
  assert.equal(afterLeave.guests.length, 0);
});

test("relay: a channel belongs to one host secret and the newest host connection", async (t) => {
  const env = await startServer(t);
  const hostA = env.connectClient();
  await hostA.open;
  hostA.send({ type: "HOST_HELLO", channel: "chan_owned", secret: "secret_aaaaaaaa" });
  await hostA.next((m) => m.type === "WELCOME");
  await hostA.next((m) => m.type === "PRESENCE");

  const intruder = env.connectClient();
  await intruder.open;
  intruder.send({ type: "HOST_HELLO", channel: "chan_owned", secret: "secret_wrong_000" });
  const error = await intruder.next((m) => m.type === "ERROR");
  assert.equal(error.code, "CHANNEL_TAKEN");
  assert.equal(await intruder.closed, 4003);

  const guest = env.connectClient();
  await guest.open;
  guest.send({ type: "GUEST_HELLO", channel: "chan_owned", group: 1, clientId: "guest_bbbb", clientName: "May" });
  await guest.next((m) => m.type === "WELCOME");
  await guest.next((m) => m.type === "HOST_STATUS");

  const hostB = env.connectClient();
  await hostB.open;
  hostB.send({ type: "HOST_HELLO", channel: "chan_owned", secret: "secret_aaaaaaaa" });
  await hostB.next((m) => m.type === "WELCOME");
  const presence = await hostB.next((m) => m.type === "PRESENCE");
  assert.equal(presence.guests.length, 1);
  assert.equal(presence.guests[0].group, 1);

  assert.equal(await hostA.closed, 4001);
});

test("relay: host offline status, error when sending without host, reconnect restores online", async (t) => {
  const env = await startServer(t);
  const guest = env.connectClient();
  await guest.open;
  guest.send({ type: "GUEST_HELLO", channel: "chan_offline", group: 3, clientId: "guest_cccc", clientName: "Toey" });
  await guest.next((m) => m.type === "WELCOME");
  const offline = await guest.next((m) => m.type === "HOST_STATUS");
  assert.equal(offline.online, false);

  guest.send({ type: "TO_HOST", data: { kind: "REQUEST", video: {} } });
  const error = await guest.next((m) => m.type === "ERROR");
  assert.equal(error.code, "HOST_OFFLINE");

  const host = env.connectClient();
  await host.open;
  host.send({ type: "HOST_HELLO", channel: "chan_offline", secret: "secret_offline_1" });
  await host.next((m) => m.type === "WELCOME");
  const online = await guest.next((m) => m.type === "HOST_STATUS");
  assert.equal(online.online, true);

  host.ws.close();
  const wentOffline = await guest.next((m) => m.type === "HOST_STATUS");
  assert.equal(wentOffline.online, false);

  const hostAgain = env.connectClient();
  await hostAgain.open;
  hostAgain.send({ type: "HOST_HELLO", channel: "chan_offline", secret: "secret_offline_1" });
  await hostAgain.next((m) => m.type === "WELCOME");
  const backOnline = await guest.next((m) => m.type === "HOST_STATUS");
  assert.equal(backOnline.online, true);
  const initialPresence = await hostAgain.next((m) => m.type === "PRESENCE");
  assert.equal(initialPresence.guests.length, 1);

  guest.ws.close();
  const presenceAfter = await hostAgain.next((m) => m.type === "PRESENCE");
  assert.equal(presenceAfter.guests.length, 0);
});

test("relay: rejects malformed hellos, unknown frames and wrong path", async (t) => {
  const env = await startServer(t);

  const bad = env.connectClient();
  await bad.open;
  bad.send({ type: "TO_HOST", data: {} });
  const helloRequired = await bad.next((m) => m.type === "ERROR");
  assert.equal(helloRequired.code, "HELLO_REQUIRED");

  bad.send({ type: "GUEST_HELLO", channel: "chan_bad", group: 0, clientId: "guest_zzzz", clientName: "Zero" });
  const error = await bad.next((m) => m.type === "ERROR");
  assert.equal(error.code, "BAD_HELLO");
  assert.equal(await bad.closed, 4000);

  const wrongPath = new WebSocket(env.wsUrl.replace("/ws", "/nope"));
  const outcome = await new Promise((resolve) => {
    wrongPath.once("open", () => resolve("open"));
    wrongPath.once("error", () => resolve("error"));
  });
  assert.equal(outcome, "error");
  wrongPath.terminate();

  // Once a socket is a guest it cannot send host-only frames (ignored, no error crash).
  const guest = env.connectClient();
  await guest.open;
  guest.send({ type: "GUEST_HELLO", channel: "chan_bad2", group: 1, clientId: "guest_zzzy", clientName: "Mute" });
  await guest.next((m) => m.type === "WELCOME");
  await guest.next((m) => m.type === "HOST_STATUS");
  guest.send({ type: "BROADCAST", data: { kind: "NOTICE", code: "REQUEST_ACCEPTED" } });
  guest.send({ type: "HOST_HELLO", channel: "chan_bad2", secret: "secret_bad_guest" });
  const unexpected = await guest.next((m) => m.type === "WELCOME" || m.type === "FROM_HOST", 400).catch(() => null);
  assert.equal(unexpected, null);
});

test("http: health, metadata validation and JSON 404 for unknown api routes", async (t) => {
  const env = await startServer(t);

  const health = await fetch(`${env.base}/api/health`).then((response) => response.json());
  assert.equal(health.ok, true);
  assert.equal(health.service, "janpengkaraoke");

  const invalid = await fetch(`${env.base}/api/yt-video-status?video_id=nope`);
  assert.equal(invalid.status, 400);
  assert.deepEqual(await invalid.json(), { ok: false, error: "VIDEO_ID_INVALID" });

  const missingApi = await fetch(`${env.base}/api/does-not-exist`);
  assert.equal(missingApi.status, 404);
  assert.deepEqual(await missingApi.json(), { ok: false, error: "NOT_FOUND" });
});

test("http: new format endpoints (parse-video, url lookup, QR PNG, detailed health, bad JSON)", async (t) => {
  const env = await startServer(t);

  const detailed = await fetch(`${env.base}/api/health/detailed`).then((response) => response.json());
  assert.equal(detailed.ok, true);
  assert.equal(detailed.features.qrPng, true);
  assert.ok(detailed.features.lyricsSources.includes("lrclib"));
  assert.ok(detailed.features.lyricsSync.includes("yrc"));
  assert.ok(Array.isArray(detailed.features.videoFormats));
  assert.equal(typeof detailed.relay.channels, "number");

  const fromShorts = await fetch(`${env.base}/api/parse-video?url=${encodeURIComponent("https://www.youtube.com/shorts/dQw4w9WgXcQ?si=abc")}`).then((r) => r.json());
  assert.equal(fromShorts.ok, true);
  assert.equal(fromShorts.videoId, "dQw4w9WgXcQ");
  assert.equal(fromShorts.embedUrl, "https://www.youtube.com/embed/dQw4w9WgXcQ");

  const fromShareText = await fetch(
    `${env.base}/api/parse-video?url=${encodeURIComponent("ดูคลิปนี้ https://youtu.be/dQw4w9WgXcQ?t=10")}`,
  ).then((r) => r.json());
  assert.equal(fromShareText.videoId, "dQw4w9WgXcQ");

  const fromMusic = await fetch(
    `${env.base}/api/parse-video?url=${encodeURIComponent("music.youtube.com/watch?v=dQw4w9WgXcQ")}`,
  ).then((r) => r.json());
  assert.equal(fromMusic.videoId, "dQw4w9WgXcQ");

  const badParse = await fetch(`${env.base}/api/parse-video?url=${encodeURIComponent("not a video!")}`);
  assert.equal(badParse.status, 400);
  assert.deepEqual(await badParse.json(), { ok: false, error: "VIDEO_ID_INVALID" });

  const badUrlLookup = await fetch(`${env.base}/api/yt-video-status?url=${encodeURIComponent("not a video!")}`);
  assert.equal(badUrlLookup.status, 400);
  assert.deepEqual(await badUrlLookup.json(), { ok: false, error: "VIDEO_ID_INVALID" });

  const qr = await fetch(`${env.base}/api/qr?text=${encodeURIComponent("https://example.com/join")}`);
  assert.equal(qr.status, 200);
  assert.equal(qr.headers.get("content-type"), "image/png");
  const qrBytes = new Uint8Array(await qr.arrayBuffer());
  assert.equal(qrBytes[0], 0x89);
  assert.equal(qrBytes[1], 0x50);

  const badJson = await fetch(`${env.base}/api/yt-video-status`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{broken",
  });
  assert.equal(badJson.status, 400);
  assert.deepEqual(await badJson.json(), { ok: false, error: "BAD_JSON" });
});

test("http: search endpoint validates query and mode before calling YouTube", async (t) => {
  const env = await startServer(t);

  const empty = await fetch(`${env.base}/api/yt-search?q=%20%20&mode=normal`);
  assert.equal(empty.status, 400);
  assert.deepEqual(await empty.json(), { ok: false, error: "SEARCH_QUERY_INVALID" });

  const tooLong = await fetch(`${env.base}/api/yt-search?q=${"a".repeat(81)}`);
  assert.equal(tooLong.status, 400);
  assert.deepEqual(await tooLong.json(), { ok: false, error: "SEARCH_QUERY_INVALID" });

  const badMode = await fetch(`${env.base}/api/yt-search?q=funk&mode=remix`);
  assert.equal(badMode.status, 400);
  assert.deepEqual(await badMode.json(), { ok: false, error: "SEARCH_MODE_INVALID" });
});

test("http: lyrics endpoint validates input before calling upstream sources", async (t) => {
  const env = await startServer(t);

  const empty = await fetch(`${env.base}/api/lyrics`);
  assert.equal(empty.status, 400);
  assert.deepEqual(await empty.json(), { ok: false, error: "LYRICS_QUERY_INVALID" });

  const longQuery = await fetch(`${env.base}/api/lyrics?q=${"a".repeat(141)}`);
  assert.equal(longQuery.status, 400);
  assert.deepEqual(await longQuery.json(), { ok: false, error: "LYRICS_QUERY_INVALID" });

  const longTitle = await fetch(`${env.base}/api/lyrics?title=${"a".repeat(201)}`);
  assert.equal(longTitle.status, 400);
  assert.deepEqual(await longTitle.json(), { ok: false, error: "LYRICS_QUERY_INVALID" });

  const badVideo = await fetch(`${env.base}/api/lyrics?videoId=bad`);
  assert.equal(badVideo.status, 400);
  assert.deepEqual(await badVideo.json(), { ok: false, error: "VIDEO_ID_INVALID" });
});

test("search: query normalisation, karaoke detection and result extraction", () => {
  assert.equal(normalizeSearchQuery("  Uptown   Funk  "), "Uptown Funk");
  assert.equal(normalizeSearchMode("karaoke"), "karaoke");
  assert.equal(normalizeSearchMode("NORMAL"), "normal");
  assert.equal(normalizeSearchMode(undefined), "normal");
  assert.equal(normalizeSearchMode("remix"), null);
  assert.equal(buildSearchQuery("คิดถึง", "karaoke"), "คิดถึง karaoke");
  assert.equal(buildSearchQuery("คิดถึง", "normal"), "คิดถึง");

  assert.equal(isKaraokeCandidate({ title: "Uptown Funk (Karaoke Version)", channelName: "KaraFun" }), true);
  assert.equal(isKaraokeCandidate({ title: "คิดถึง - หรั่ง ร็อคเคสตร้า", channelName: "RS KARAOKE" }), true);
  assert.equal(isKaraokeCandidate({ title: "คาราโอเกะ คิดถึง", channelName: "GMM" }), true);
  assert.equal(isKaraokeCandidate({ title: "Mark Ronson - Uptown Funk (Official Video)", channelName: "Mark Ronson" }), false);

  const sample = {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [
              {
                itemSectionRenderer: {
                  contents: [
                    {
                      videoRenderer: {
                        videoId: "OPf0YbXqDm0",
                        title: { runs: [{ text: "Mark Ronson - Uptown Funk " }, { text: "(Official Video)" }] },
                        ownerText: { runs: [{ text: "Mark Ronson" }] },
                        lengthText: { simpleText: "4:31" },
                      },
                    },
                    { videoRenderer: { videoId: "short", title: { simpleText: "bad id" }, lengthText: { simpleText: "3:00" } } },
                    { videoRenderer: { videoId: "W8FUmkw3a4U", title: { simpleText: "No duration" } } },
                    {
                      videoRenderer: {
                        videoId: "OPf0YbXqDm0",
                        title: { simpleText: "Duplicate" },
                        lengthText: { simpleText: "4:31" },
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    },
  };
  assert.deepEqual(extractVideoResults(sample), [
    {
      videoId: "OPf0YbXqDm0",
      title: "Mark Ronson - Uptown Funk (Official Video)",
      channelName: "Mark Ronson",
      durationText: "4:31",
      durationSeconds: 271,
      thumbnailUrl: "https://i.ytimg.com/vi/OPf0YbXqDm0/mqdefault.jpg",
    },
  ]);

  const html = `<script>var ytInitialData = ${JSON.stringify(sample)};</script>`;
  assert.equal(parseSearchHtml(html).length, 1);
  assert.deepEqual(parseSearchHtml("<html>no data</html>"), []);
});
