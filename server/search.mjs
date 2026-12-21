/**
 * Keyless YouTube search used by the guest request page.
 *
 * We read the public results page (the same page a browser opens) and fall
 * back to YouTube's public web client endpoint if the HTML shape changes.
 * Nothing is posted to YouTube and no account or API key is involved.
 */

export const SEARCH_QUERY_MAX = 80;
export const SEARCH_LIMIT = 24;

const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
const REQUEST_TIMEOUT_MS = 9000;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const DURATION_PATTERN = /^\d+(?::\d{2})+$/;
const THAI_PATTERN = /[\u0E00-\u0E7F]/;
const KARAOKE_HINT =
  /karaoke|คาราโอเกะ|instrumental|backing\s*track|minus[\s-]*one|ลบเสียงร้อง|ตัดเสียงร้อง|เพลงเปล่า|sing[\s-]*along|karafun|singking|カラオケ|노래방/i;

/** @type {Map<string, {value: any, expiresAt: number}>} */
const cache = new Map();
/** @type {Map<string, Promise<any>>} */
const inflight = new Map();

export class SearchError extends Error {
  constructor(code) {
    super(code);
    this.name = "SearchError";
    this.code = code;
  }
}

function remember(key, value) {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

export function normalizeSearchQuery(raw) {
  return String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeSearchMode(raw) {
  const value = String(raw ?? "normal").trim().toLowerCase();
  return value === "karaoke" ? "karaoke" : value === "normal" || value === "" ? "normal" : null;
}

/** Query sent to YouTube for each mode. Karaoke mode asks for karaoke versions. */
export function buildSearchQuery(query, mode) {
  const base = normalizeSearchQuery(query);
  if (mode !== "karaoke") return base;
  return `${base} karaoke`;
}

/** True when a result title or channel looks like a karaoke/instrumental version. */
export function isKaraokeCandidate(item) {
  return KARAOKE_HINT.test(`${item.title ?? ""} ${item.channelName ?? ""}`);
}

function parseDurationText(text) {
  const value = String(text ?? "").trim();
  if (!DURATION_PATTERN.test(value)) return 0;
  return value.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

function collectVideos(node, out, seen, limit) {
  if (!node || typeof node !== "object" || out.length >= limit) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectVideos(item, out, seen, limit);
      if (out.length >= limit) return;
    }
    return;
  }
  if (node.videoRenderer) {
    const video = node.videoRenderer;
    const videoId = typeof video.videoId === "string" ? video.videoId : "";
    const title = (video.title?.runs?.map((run) => run.text).join("") ?? video.title?.simpleText ?? "").trim();
    const durationText = String(video.lengthText?.simpleText ?? "").trim();
    if (VIDEO_ID_PATTERN.test(videoId) && title && DURATION_PATTERN.test(durationText) && !seen.has(videoId)) {
      seen.add(videoId);
      out.push({
        videoId,
        title: title.slice(0, 160),
        channelName: String(video.ownerText?.runs?.[0]?.text ?? video.longBylineText?.runs?.[0]?.text ?? "")
          .trim()
          .slice(0, 80),
        durationText,
        durationSeconds: parseDurationText(durationText),
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      });
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === "videoRenderer") continue;
    if (typeof value === "object" && value !== null) {
      collectVideos(value, out, seen, limit);
      if (out.length >= limit) return;
    }
  }
}

/** Pulls video results out of parsed ytInitialData / InnerTube JSON. */
export function extractVideoResults(data, limit = SEARCH_LIMIT) {
  const out = [];
  collectVideos(data, out, new Set(), limit);
  return out;
}

function parseSearchPayload(text, limit) {
  const match =
    text.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/) ??
    text.match(/window\["ytInitialData"\]\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
  if (!match) return { found: false, results: [] };
  try {
    return { found: true, results: extractVideoResults(JSON.parse(match[1]), limit) };
  } catch {
    return { found: false, results: [] };
  }
}

/** Parses the ytInitialData JSON embedded in a YouTube results page. */
export function parseSearchHtml(html, limit = SEARCH_LIMIT) {
  return parseSearchPayload(String(html ?? ""), limit).results;
}

async function fetchWithTimeout(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "user-agent": USER_AGENT,
      "accept-language": "th-TH,th;q=0.9,en;q=0.8",
      ...(options.headers ?? {}),
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

async function fetchFromResultsPage(query) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=EgIQAQ%3D%3D&hl=th&gl=TH`;
  const response = await fetchWithTimeout(url, { headers: { accept: "text/html,application/xhtml+xml" } });
  const payload = parseSearchPayload(await response.text(), 40);
  // A real results page with zero matches is a valid empty result, not an outage.
  if (!payload.found) throw new Error("No search data in page");
  return payload.results;
}

async function fetchFromWebClient(query) {
  const response = await fetchWithTimeout("https://www.youtube.com/youtubei/v1/search?prettyPrint=false", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://www.youtube.com",
      accept: "application/json",
    },
    body: JSON.stringify({
      context: { client: { clientName: "WEB", clientVersion: "2.20251201.01.00", hl: "th", gl: "TH" } },
      query,
      params: "EgIQAQ==",
    }),
  });
  const data = await response.json();
  // InnerTube answers "no matches" with a normal response that simply has no videos.
  if (!data || typeof data !== "object" || (!data.contents && !data.responseContext)) {
    throw new Error("Unexpected search response");
  }
  return extractVideoResults(data, 40);
}

async function fetchCandidates(query) {
  try {
    return await fetchFromResultsPage(query);
  } catch {
    return await fetchFromWebClient(query);
  }
}

function uniqueById(lists) {
  const seen = new Set();
  const merged = [];
  for (const list of lists) {
    for (const item of list) {
      if (seen.has(item.videoId)) continue;
      seen.add(item.videoId);
      merged.push(item);
    }
  }
  return merged;
}

async function performSearch(query, mode) {
  if (mode === "normal") {
    const candidates = await fetchCandidates(buildSearchQuery(query, "normal"));
    return { results: candidates.slice(0, SEARCH_LIMIT) };
  }

  // Karaoke-specific mode: ask for both English and Thai karaoke suffix results,
  // then keep only clips whose title or channel actually advertises karaoke.
  const suffixes = THAI_PATTERN.test(query) ? ["คาราโอเกะ", "karaoke"] : ["karaoke", "คาราโอเกะ"];
  const settled = await Promise.allSettled(suffixes.map((suffix) => fetchCandidates(`${query} ${suffix}`)));
  const fulfilled = settled.filter((item) => item.status === "fulfilled").map((item) => item.value);
  if (fulfilled.length === 0) {
    const firstError = settled.find((item) => item.status === "rejected")?.reason;
    throw firstError ?? new Error("Search failed");
  }
  const karaokeOnly = uniqueById(fulfilled).filter(isKaraokeCandidate);
  return { results: karaokeOnly.slice(0, SEARCH_LIMIT) };
}

/**
 * Searches YouTube videos.
 * @param {string} rawQuery
 * @param {"normal" | "karaoke"} [rawMode]
 * @returns {Promise<{results: Array<{videoId: string, title: string, channelName: string, durationText: string, durationSeconds: number, thumbnailUrl: string}>}>}
 */
export async function searchYouTube(rawQuery, rawMode = "normal") {
  const query = normalizeSearchQuery(rawQuery);
  const mode = normalizeSearchMode(rawMode);
  if (!query || query.length > SEARCH_QUERY_MAX) throw new SearchError("SEARCH_QUERY_INVALID");
  if (!mode) throw new SearchError("SEARCH_MODE_INVALID");

  const cacheKey = `${mode}:${query.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return { ...cached.value, results: cached.value.results.map((row) => ({ ...row })) };

  const pending = inflight.get(cacheKey);
  if (pending) {
    const value = await pending;
    return { ...value, results: value.results.map((row) => ({ ...row })) };
  }

  const task = (async () => {
    try {
      const value = await performSearch(query, mode);
      remember(cacheKey, value);
      return value;
    } catch (error) {
      if (error instanceof SearchError) throw error;
      throw new SearchError("SEARCH_UNAVAILABLE");
    } finally {
      inflight.delete(cacheKey);
    }
  })();
  inflight.set(cacheKey, task);
  const value = await task;
  return { ...value, results: value.results.map((row) => ({ ...row })) };
}

export function clearSearchCache() {
  cache.clear();
  inflight.clear();
}
