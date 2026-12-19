import type { SearchMode, VideoInfo } from "../db/types";

const ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

/**
 * Accepts a bare 11-char id, a full YouTube URL (watch, youtu.be, shorts, live,
 * embed, v, e, music.youtube, m.youtube, nocookie) or share text containing one.
 */
export function parseYouTubeId(input: string): string | null {
  const trimmed = (input ?? "")
    .trim()
    .replace(/^[<("'\[`]+|[>)"'\]`]+$/g, "")
    .trim();
  if (!trimmed) return null;
  if (ID_PATTERN.test(trimmed)) return trimmed;

  const embedded = trimmed.match(
    /(?:youtube\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/|embed\/|live\/|v\/|e\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i,
  );
  if (embedded && ID_PATTERN.test(embedded[1])) return embedded[1];

  if (!/(?:youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(trimmed)) return null;
  const urlText = trimmed.match(/https?:\/\/[^\s]+/i)?.[0] ?? trimmed.replace(/^\/\//, "https://");

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(urlText) ? urlText : `https://${urlText}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] ?? "";
    return ID_PATTERN.test(id) ? id : null;
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const fromQuery = url.searchParams.get("v") ?? url.searchParams.get("vi") ?? "";
    if (ID_PATTERN.test(fromQuery)) return fromQuery;
    const match = url.pathname.match(/^\/(?:shorts|embed|live|v|e)\/([A-Za-z0-9_-]{11})/);
    return match ? match[1] : null;
  }
  return null;
}

export type LookupCode = "INVALID_LINK" | "VIDEO_UNAVAILABLE" | "METADATA_UNAVAILABLE";

export type LookupResult = { ok: true; video: VideoInfo } | { ok: false; code: LookupCode };

interface VideoStatusResponse {
  ok?: boolean;
  error?: string;
  videoId?: string;
  title?: string;
  artist?: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  status?: { license?: string; embeddable?: boolean };
}

/**
 * Asks our own server (`/api/yt-video-status`) for title, duration, license
 * and embeddability. No YouTube API key needed.
 */
export async function lookupVideoInfo(input: string): Promise<LookupResult> {
  const videoId = parseYouTubeId(input);
  if (!videoId) return { ok: false, code: "INVALID_LINK" };

  let response: Response;
  try {
    response = await fetch(`/api/yt-video-status?video_id=${encodeURIComponent(videoId)}`, {
      headers: { accept: "application/json" },
    });
  } catch {
    return { ok: false, code: "METADATA_UNAVAILABLE" };
  }

  if (response.status === 400) return { ok: false, code: "INVALID_LINK" };
  if (response.status === 404) return { ok: false, code: "VIDEO_UNAVAILABLE" };
  if (!response.ok) return { ok: false, code: "METADATA_UNAVAILABLE" };

  let data: VideoStatusResponse | null = null;
  try {
    data = (await response.json()) as VideoStatusResponse;
  } catch {
    return { ok: false, code: "METADATA_UNAVAILABLE" };
  }
  if (!data || data.ok === false) return { ok: false, code: "METADATA_UNAVAILABLE" };

  const title = typeof data.title === "string" && data.title.trim() ? data.title.trim() : videoId;
  const duration = Number(data.durationSeconds);
  return {
    ok: true,
    video: {
      youtubeVideoId: videoId,
      songTitle: title,
      artistName: typeof data.artist === "string" ? data.artist.trim() : "",
      thumbnailUrl:
        typeof data.thumbnailUrl === "string" && data.thumbnailUrl.startsWith("https://")
          ? data.thumbnailUrl
          : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      durationSeconds: Number.isFinite(duration) ? Math.max(0, Math.round(duration)) : 0,
      license: data.status?.license === "creativeCommon" ? "creativeCommon" : "youtube",
      embeddable: data.status?.embeddable !== false,
    },
  };
}

/* ------------------------------------------------------------------ */
/* YouTube song search (through our own /api/yt-search relay)          */
/* ------------------------------------------------------------------ */

export interface YouTubeSearchResult {
  videoId: string;
  title: string;
  channelName: string;
  durationSeconds: number;
  durationText: string;
  thumbnailUrl: string;
}

export type SearchCode = "QUERY_TOO_SHORT" | "SEARCH_UNAVAILABLE" | "ABORTED";

export type SearchResult = { ok: true; results: YouTubeSearchResult[] } | { ok: false; code: SearchCode };

interface SearchResponse {
  ok?: boolean;
  results?: Array<Partial<YouTubeSearchResult>>;
}

const SEARCH_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

/** Searches all of YouTube, or only karaoke versions when mode is "karaoke". */
export async function searchYouTubeVideos(
  rawQuery: string,
  mode: SearchMode,
  signal?: AbortSignal,
): Promise<SearchResult> {
  const query = rawQuery.replace(/\s+/g, " ").trim();
  if (!query) return { ok: false, code: "QUERY_TOO_SHORT" };

  let response: Response;
  try {
    response = await fetch(`/api/yt-search?q=${encodeURIComponent(query)}&mode=${encodeURIComponent(mode)}`, {
      headers: { accept: "application/json" },
      signal,
    });
  } catch {
    return { ok: false, code: signal?.aborted ? "ABORTED" : "SEARCH_UNAVAILABLE" };
  }
  if (!response.ok) return { ok: false, code: "SEARCH_UNAVAILABLE" };

  let data: SearchResponse | null = null;
  try {
    data = (await response.json()) as SearchResponse;
  } catch {
    return { ok: false, code: "SEARCH_UNAVAILABLE" };
  }
  if (!data || data.ok !== true || !Array.isArray(data.results)) {
    return { ok: false, code: "SEARCH_UNAVAILABLE" };
  }

  const results: YouTubeSearchResult[] = [];
  for (const row of data.results) {
    if (!row || typeof row.videoId !== "string" || !SEARCH_ID_PATTERN.test(row.videoId)) continue;
    const title = typeof row.title === "string" ? row.title.trim() : "";
    if (!title) continue;
    const seconds = Number(row.durationSeconds);
    const durationSeconds = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
    const durationText = typeof row.durationText === "string" ? row.durationText.trim() : "";
    results.push({
      videoId: row.videoId,
      title,
      channelName: typeof row.channelName === "string" ? row.channelName.trim() : "",
      durationSeconds,
      durationText,
      thumbnailUrl:
        typeof row.thumbnailUrl === "string" && row.thumbnailUrl.startsWith("https://")
          ? row.thumbnailUrl
          : `https://i.ytimg.com/vi/${row.videoId}/mqdefault.jpg`,
    });
  }
  return { ok: true, results };
}
