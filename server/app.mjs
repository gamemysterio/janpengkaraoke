import express from "express";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRelay } from "./relay.mjs";
import { lookupVideo, MetadataError, VIDEO_ID_PATTERN } from "./metadata.mjs";
import { normalizeSearchMode, normalizeSearchQuery, searchYouTube, SEARCH_QUERY_MAX, SearchError } from "./search.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_STATIC_DIR = path.resolve(__dirname, "..", "dist");

export function createAppServer({
  staticDir = process.env.STATIC_DIR || DEFAULT_STATIC_DIR,
  allowedOrigins = [],
  relayPath = "/ws",
} = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));

  let relay = null;

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "janpengkaraoke", uptime: Math.round(process.uptime()), relay: relay?.stats() ?? null });
  });

  app.get("/api/yt-video-status", async (req, res) => {
    const rawId = String(req.query.video_id ?? "");
    const videoId = rawId.trim();
    if (!VIDEO_ID_PATTERN.test(videoId)) {
      res.status(400).json({ ok: false, error: "VIDEO_ID_INVALID" });
      return;
    }
    try {
      const video = await lookupVideo(videoId);
      res.json({
        ok: true,
        videoId: video.videoId,
        status: { license: video.license, embeddable: video.embeddable },
        title: video.title,
        artist: video.artistName,
        thumbnailUrl: video.thumbnailUrl,
        durationSeconds: video.durationSeconds,
        cached: video.cached,
      });
    } catch (error) {
      if (error instanceof MetadataError) {
        const status = error.code === "VIDEO_ID_INVALID" ? 400 : error.code === "VIDEO_UNAVAILABLE" ? 404 : 502;
        res.status(status).json({ ok: false, error: error.code });
        return;
      }
      res.status(502).json({ ok: false, error: "METADATA_UNAVAILABLE" });
    }
  });

  app.get("/api/yt-search", async (req, res) => {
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

  // Unknown API routes should not fall through to the SPA HTML.
  app.use((req, res, next) => {
    if (req.path.startsWith("/api/")) {
      res.status(404).json({ ok: false, error: "NOT_FOUND" });
      return;
    }
    next();
  });

  // Production static hosting (Vite dev server handles this during `npm run dev`).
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

  const server = http.createServer(app);
  relay = createRelay({ path: relayPath, allowedOrigins });
  server.on("upgrade", (req, socket, head) => relay.handleUpgrade(req, socket, head));
  server.on("close", () => {
    try {
      relay.close();
    } catch {
      /* ignore */
    }
  });

  return { app, server, relay };
}
