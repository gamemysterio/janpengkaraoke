export const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
const REQUEST_TIMEOUT_MS = 9000;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

/** @type {Map<string, {value: any, expiresAt: number}>} */
const cache = new Map();
/** @type {Map<string, Promise<any>>} */
const inflight = new Map();

export class MetadataError extends Error {
  constructor(code) {
    super(code);
    this.name = "MetadataError";
    this.code = code;
  }
}

function remember(videoId, value) {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(videoId, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

async function fetchWithTimeout(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "user-agent": USER_AGENT,
      "accept-language": "en-US,en;q=0.9",
      ...(options.headers ?? {}),
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    redirect: "follow",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

/**
 * Public metadata lookup without any API key:
 *  - oEmbed gives title, channel name and thumbnail (and tells us if the clip exists)
 *  - the watch page gives duration, embeddability and whether the clip is Creative Commons
 * Duration/license are best effort: if the watch page is unreachable we keep safe defaults.
 */
async function performLookup(videoId) {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;

  const [oembedResult, watchResult] = await Promise.allSettled([
    fetchWithTimeout(oembedUrl).then((response) => response.json()),
    fetchWithTimeout(watchUrl, { headers: { accept: "text/html,application/xhtml+xml" } }).then((response) =>
      response.text(),
    ),
  ]);

  if (oembedResult.status === "rejected") {
    throw new MetadataError("VIDEO_UNAVAILABLE");
  }
  const oembed = oembedResult.value ?? {};
  const title = typeof oembed.title === "string" ? oembed.title.trim() : "";
  if (!title) throw new MetadataError("VIDEO_UNAVAILABLE");

  let durationSeconds = 0;
  let license = "youtube";
  let embeddable = true;

  if (watchResult.status === "fulfilled") {
    const html = watchResult.value;
    const durationMatch = html.match(/"lengthSeconds":"(\d+)"/);
    if (durationMatch) durationSeconds = Number(durationMatch[1]) || 0;
    if (/"text":"Creative Commons[^"]*"/.test(html) || /Creative Commons Attribution license/i.test(html)) {
      license = "creativeCommon";
    }
    const embedMatch = html.match(/"playableInEmbed":(true|false)/);
    if (embedMatch && embedMatch[1] === "false") embeddable = false;
  }

  return {
    videoId,
    title: title.slice(0, 140),
    artistName: typeof oembed.author_name === "string" ? oembed.author_name.trim().slice(0, 80) : "",
    thumbnailUrl:
      typeof oembed.thumbnail_url === "string" && oembed.thumbnail_url.startsWith("https://")
        ? oembed.thumbnail_url
        : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    durationSeconds,
    license,
    embeddable,
  };
}

export async function lookupVideo(rawVideoId) {
  const videoId = String(rawVideoId ?? "").trim();
  if (!VIDEO_ID_PATTERN.test(videoId)) throw new MetadataError("VIDEO_ID_INVALID");

  const cached = cache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) return { ...cached.value, cached: true };

  const pending = inflight.get(videoId);
  if (pending) {
    const value = await pending;
    return { ...value, cached: true };
  }

  const task = (async () => {
    try {
      const value = await performLookup(videoId);
      remember(videoId, value);
      return value;
    } catch (error) {
      if (error instanceof MetadataError) throw error;
      throw new MetadataError("METADATA_UNAVAILABLE");
    } finally {
      inflight.delete(videoId);
    }
  })();
  inflight.set(videoId, task);
  const value = await task;
  return { ...value, cached: false };
}

export function clearMetadataCache() {
  cache.clear();
  inflight.clear();
}
