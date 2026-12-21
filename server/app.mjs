import express from "express";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { createRelay } from "./relay.mjs";
import { lookupVideo, MetadataError } from "./metadata.mjs";
import {
  lookupLyrics,
  LyricsError,
  LYRICS_ARTIST_MAX,
  LYRICS_QUERY_MAX,
  LYRICS_TITLE_MAX,
} from "./lyrics.mjs";
import { normalizeSearchMode, normalizeSearchQuery, searchYouTube, SEARCH_QUERY_MAX, SearchError } from "./search.mjs";
import { canonicalYouTubeUrl, extractYouTubeId, formatDurationText } from "./youtube-url.mjs";
import { logger } from "./logger.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_STATIC_DIR = path.resolve(__dirname, "..", "dist");
const PACKAGE_VERSION = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", "package.json"), "utf8"));
    return typeof pkg.version === "string" ? pkg.version : "1.0.0";
  } catch {
    return "1.0.0";
  }
})();

/* ------------------------------------------------------------------ */
/* Small in-memory rate limiter + CORS helpers                         */
/* ------------------------------------------------------------------ */

function createRateLimiter({ limit, windowMs }) {
  /** @type {Map<string, {count: number, resetAt: number}>} */
  const buckets = new Map();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }, Math.max(30_000, windowMs));
  sweep.unref?.();

  return {
    check(key) {
      const now = Date.now();
      const bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return { allowed: true, remaining: limit - 1, retryAfterSec: 0 };
      }
      bucket.count += 1;
      if (bucket.count > limit) {
        return { allowed: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
      }
      return { allowed: true, remaining: limit - bucket.count, retryAfterSec: 0 };
    },
    clear() {
      clearInterval(sweep);
      buckets.clear();
    },
  };
}

function clientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) return forwarded.split(",")[0].trim();
  return req.socket?.remoteAddress ?? "unknown";
}

function applyCors(req, res, allowedOrigins) {
  const origin = req.headers.origin;
  if (allowedOrigins.length === 0) {
    res.setHeader("Access-Control-Allow-Origin", "*");
  } else if (origin && allowedOrigins.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Accept");
  res.setHeader("Access-Control-Max-Age", "86400");
}

function readVideoInput(source) {
  if (!source || typeof source !== "object") return { raw: "", explicitId: "" };
  const raw = source.video_id ?? source.videoId ?? source.id ?? source.url ?? source.v ?? source.q ?? "";
  return { raw: String(raw ?? ""), explicitId: String(source.video_id ?? source.videoId ?? source.id ?? "") };
}

/* ------------------------------------------------------------------ */
/* Server                                                              */
/* ------------------------------------------------------------------ */

export function createAppServer({
  staticDir = process.env.STATIC_DIR || DEFAULT_STATIC_DIR,
  allowedOrigins = [],
  relayPath = "/ws",
} = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));

  const limiters = {
    status: createRateLimiter({ limit: 120, windowMs: 60_000 }),
    search: createRateLimiter({ limit: 60, windowMs: 60_000 }),
    lyrics: createRateLimiter({ limit: 40, windowMs: 60_000 }),
    parse: createRateLimiter({ limit: 180, windowMs: 60_000 }),
    qr: createRateLimiter({ limit: 120, windowMs: 60_000 }),
  };

  let relay = null;

  // ---- Baseline headers + CORS -----------------------------------------
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    if (req.path.startsWith("/api/")) applyCors(req, res, allowedOrigins);
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  const enforceLimit = (limiter, req, res) => {
    const result = limiter.check(clientIp(req));
    if (!result.allowed) {
      res.setHeader("Retry-After", String(result.retryAfterSec));
      res.status(429).json({ ok: false, error: "RATE_LIMITED", retryAfterSec: result.retryAfterSec });
      return false;
    }
    res.setHeader("X-RateLimit-Remaining", String(result.remaining));
    return true;
  };

  // ---- Health & diagnostics --------------------------------------------
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "janpengkaraoke", uptime: Math.round(process.uptime()), relay: relay?.stats() ?? null });
  });

  app.get("/api/health/detailed", (_req, res) => {
    const memory = process.memoryUsage();
    res.json({
      ok: true,
      service: "janpengkaraoke",
      version: PACKAGE_VERSION,
      uptime: Math.round(process.uptime()),
      node: process.version,
      memoryMb: {
        rss: Math.round(memory.rss / 1048576),
        heapUsed: Math.round(memory.heapUsed / 1048576),
      },
      relay: relay?.stats() ?? null,
      features: {
        videoFormats: ["video_id", "youtube_url", "youtu.be", "shorts", "embed", "live", "music.youtube"],
        searchModes: ["normal", "karaoke"],
        lyricsSources: ["lrclib", "netease", "lyricsovh"],
        lyricsSync: ["lrc", "yrc"],
        qrPng: true,
        websocketPing: true,
      },
    });
  });

  app.get("/api/relay/stats", (_req, res) => {
    res.json({ ok: true, ...(relay?.stats() ?? { channels: 0, hosts: 0, guests: 0 }) });
  });

  // Runs a YouTube lookup for either a raw id or url-ish input.
  const resolveVideo = async (source) => {
    const { raw, explicitId } = readVideoInput(source);
    const input = explicitId || raw;
    const videoId = extractYouTubeId(input);
    if (!videoId) throw new MetadataError("VIDEO_ID_INVALID");
    return lookupVideo(videoId);
  };

  // ---- Video metadata --------------------------------------------------
  const handleVideoStatus = async (req, res) => {
    if (!enforceLimit(limiters.status, req, res)) return;
    const source = req.method === "POST" ? req.body ?? {} : req.query;
    let videoId;
    try {
      const video = await resolveVideo(source);
      videoId = video.videoId;
      res.json({
        ok: true,
        videoId: video.videoId,
        status: { license: video.license, embeddable: video.embeddable },
        title: video.title,
        artist: video.artistName,
        thumbnailUrl: video.thumbnailUrl,
        durationSeconds: video.durationSeconds,
        durationText: formatDurationText(video.durationSeconds),
        canonicalUrl: canonicalYouTubeUrl(video.videoId),
        cached: video.cached,
      });
    } catch (error) {
      if (error instanceof MetadataError) {
        const status = error.code === "VIDEO_ID_INVALID" ? 400 : error.code === "VIDEO_UNAVAILABLE" ? 404 : 502;
        res.status(status).json({ ok: false, error: error.code });
        logger.debug("video status failed", { input: String(readVideoInput(source).raw).slice(0, 80), code: error.code });
        return;
      }
      res.status(502).json({ ok: false, error: "METADATA_UNAVAILABLE" });
    }
  };

  app.get("/api/yt-video-status", handleVideoStatus);
  app.post("/api/yt-video-status", handleVideoStatus);

  app.get("/api/parse-video", (req, res) => {
    if (!enforceLimit(limiters.parse, req, res)) return;
    const input = String(req.query.url ?? req.query.video_id ?? req.query.v ?? req.query.q ?? "");
    const videoId = extractYouTubeId(input);
    if (!videoId) {
      res.status(400).json({ ok: false, error: "VIDEO_ID_INVALID" });
      return;
    }
    res.json({
      ok: true,
      videoId,
      canonicalUrl: canonicalYouTubeUrl(videoId),
      embedUrl: `https://www.youtube.com/embed/${videoId}`,
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    });
  });

  // ---- YouTube search --------------------------------------------------
  app.get("/api/yt-search", async (req, res) => {
    if (!enforceLimit(limiters.search, req, res)) return;
    const query = normalizeSearchQuery(req.query.q);
    if (!query || query.length > SEARCH_QUERY_MAX) {
      res.status(400).json({ ok: false, error: "SEARCH_QUERY_INVALID" });
      return;
    }
    const mode = normalizeSearchMode(req.query.mode);
    if (!mode) {
      res.status(400).json({ ok: false, error: "SEARCH_MODE_INVALID" });
      return;
    }

    // A pasted YouTube URL or raw id returns that exact clip as a one-item result.
    const directId = extractYouTubeId(query);
    if (directId && (query.length > 11 || /youtu/i.test(query))) {
      try {
        const video = await lookupVideo(directId);
        res.json({
          ok: true,
          query,
          mode,
          results: [
            {
              videoId: video.videoId,
              title: video.title,
              channelName: video.artistName,
              durationText: formatDurationText(video.durationSeconds),
              durationSeconds: video.durationSeconds,
              thumbnailUrl: video.thumbnailUrl,
            },
          ],
        });
        return;
      } catch {
        // Fall through to a normal text search if the pasted link is unavailable.
      }
    }

    try {
      const { results } = await searchYouTube(query, mode);
      res.json({ ok: true, query, mode, results });
    } catch (error) {
      if (error instanceof SearchError) {
        const status = error.code === "SEARCH_QUERY_INVALID" || error.code === "SEARCH_MODE_INVALID" ? 400 : 502;
        res.status(status).json({ ok: false, error: error.code });
        return;
      }
      res.status(502).json({ ok: false, error: "SEARCH_UNAVAILABLE" });
    }
  });

  // ---- Synced / plain lyrics for the stage ---------------------------------
  app.get("/api/lyrics", async (req, res) => {
    if (!enforceLimit(limiters.lyrics, req, res)) return;
    const query = String(req.query.q ?? req.query.query ?? "").trim();
    let title = String(req.query.title ?? "").trim();
    let artist = String(req.query.artist ?? "").trim();
    let durationSeconds = Number(req.query.duration ?? req.query.durationSeconds ?? 0);
    const videoId = String(req.query.videoId ?? req.query.video_id ?? "").trim();

    if (query.length > LYRICS_QUERY_MAX) {
      res.status(400).json({ ok: false, error: "LYRICS_QUERY_INVALID" });
      return;
    }
    if (!query && title.length > LYRICS_TITLE_MAX) {
      res.status(400).json({ ok: false, error: "LYRICS_QUERY_INVALID" });
      return;
    }
    if (!query && !title && !videoId) {
      res.status(400).json({ ok: false, error: "LYRICS_QUERY_INVALID" });
      return;
    }
    if (artist.length > LYRICS_ARTIST_MAX) artist = artist.slice(0, LYRICS_ARTIST_MAX);

    // The stage normally sends title/artist/duration from the playing row;
    // with only a video id we fill them in from YouTube metadata first.
    if (!query && !title && videoId) {
      try {
        const video = await lookupVideo(videoId);
        title = video.title;
        artist = artist || video.artistName;
        if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) durationSeconds = video.durationSeconds;
      } catch (error) {
        if (error instanceof MetadataError) {
          const status = error.code === "VIDEO_ID_INVALID" ? 400 : error.code === "VIDEO_UNAVAILABLE" ? 404 : 502;
          res.status(status).json({ ok: false, error: error.code });
          return;
        }
        res.status(502).json({ ok: false, error: "METADATA_UNAVAILABLE" });
        return;
      }
    }
    if (!query && !title) {
      res.status(400).json({ ok: false, error: "LYRICS_QUERY_INVALID" });
      return;
    }

    try {
      const payload = await lookupLyrics({ title, artist, durationSeconds, query });
      res.json({ ok: true, ...payload });
    } catch (error) {
      if (error instanceof LyricsError) {
        const status = error.code === "LYRICS_QUERY_INVALID" ? 400 : 502;
        res.status(status).json({ ok: false, error: error.code });
        return;
      }
      res.status(502).json({ ok: false, error: "LYRICS_UNAVAILABLE" });
    }
  });

  // ---- QR PNG generator (for printing / sharing) -----------------------
  app.get("/api/qr", async (req, res) => {
    if (!enforceLimit(limiters.qr, req, res)) return;
    const text = String(req.query.text ?? req.query.url ?? "").trim();
    if (!text || text.length > 512) {
      res.status(400).json({ ok: false, error: "QR_TEXT_INVALID" });
      return;
    }
    const size = Math.min(1024, Math.max(120, Math.trunc(Number(req.query.size) || 420)));
    try {
      const buffer = await QRCode.toBuffer(text, {
        type: "png",
        width: size,
        margin: 1,
        errorCorrectionLevel: "M",
        color: { dark: "#0c0914", light: "#ffffff" },
      });
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.send(buffer);
    } catch {
      res.status(500).json({ ok: false, error: "QR_FAILED" });
    }
  });

  // ---- Unknown API routes stay JSON ------------------------------------
  app.use((req, res, next) => {
    if (req.path.startsWith("/api/")) {
      res.status(404).json({ ok: false, error: "NOT_FOUND" });
      return;
    }
    next();
  });

  // ---- Static SPA hosting ----------------------------------------------
  app.use(express.static(staticDir, { index: false, maxAge: "1h" }));
  app.get(/.*/, (req, res) => {
    const indexFile = path.join(staticDir, "index.html");
    if (!fs.existsSync(indexFile)) {
      res
        .status(404)
        .type("text/plain")
        .send("JanpengKaraoke web build not found. Run `npm run build` first, or use `npm run dev` for development.");
      return;
    }
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(indexFile);
  });

  // Malformed JSON bodies should be a clean 400 instead of an HTML error page.
  app.use((error, _req, res, _next) => {
    if (error && (error.type === "entity.parse.failed" || error instanceof SyntaxError)) {
      res.status(400).json({ ok: false, error: "BAD_JSON" });
      return;
    }
    logger.error("request failed", { message: String(error?.message ?? error) });
    res.status(500).json({ ok: false, error: "INTERNAL_ERROR" });
  });

  const server = http.createServer(app);
  relay = createRelay({ path: relayPath, allowedOrigins });
  server.on("upgrade", (req, socket, head) => relay.handleUpgrade(req, socket, head));
  server.on("close", () => {
    for (const limiter of Object.values(limiters)) limiter.clear();
    try {
      relay.close();
    } catch {
      /* ignore */
    }
  });

  return { app, server, relay };
}
