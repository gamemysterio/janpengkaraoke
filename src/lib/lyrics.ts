/** Client-side types, API helper and karaoke timing helpers for stage lyrics. */

export interface LyricWord {
  text: string;
  start: number;
  end: number;
}

export interface LyricLine {
  /** Seconds from the start of the clip, or null for plain (untimed) lyrics. */
  time: number | null;
  text: string;
  words?: LyricWord[];
}

export type LyricsSourceId = "lrclib" | "netease" | "lyricsovh" | string;

export interface LyricsCandidate {
  id: string;
  source: LyricsSourceId;
  sourceName: string;
  trackName: string;
  artistName: string;
  albumName: string;
  durationSeconds: number;
  instrumental: boolean;
  timed: boolean;
  wordTimed: boolean;
  lines: LyricLine[];
  score: number;
  match?: { title: number; artist: number; duration: number };
}

export interface LyricsSourceStatus {
  id: LyricsSourceId;
  ok: boolean;
  count: number;
}

export interface LyricsResponse {
  ok: true;
  query: string;
  manual: boolean;
  durationSeconds: number;
  sources: LyricsSourceStatus[];
  results: LyricsCandidate[];
  cached?: boolean;
}

export interface LyricsRequest {
  title?: string;
  artist?: string;
  durationSeconds?: number;
  /** Manual search phrase; when present the server ignores title/artist. */
  query?: string;
}

export class LyricsFetchError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.name = "LyricsFetchError";
    this.code = code;
  }
}

export function buildLyricsRequestUrl(request: LyricsRequest): string {
  const params = new URLSearchParams();
  const query = request.query?.trim();
  if (query) {
    params.set("q", query);
  } else {
    if (request.title?.trim()) params.set("title", request.title.trim());
    if (request.artist?.trim()) params.set("artist", request.artist.trim());
  }
  if (request.durationSeconds && Number.isFinite(request.durationSeconds) && request.durationSeconds > 0) {
    params.set("duration", String(Math.round(request.durationSeconds)));
  }
  return `/api/lyrics?${params.toString()}`;
}

const CACHE_LIMIT = 24;
const responseCache = new Map<string, LyricsResponse>();

function remember(url: string, response: LyricsResponse) {
  if (responseCache.size >= CACHE_LIMIT) {
    const oldest = responseCache.keys().next().value;
    if (oldest !== undefined) responseCache.delete(oldest);
  }
  responseCache.set(url, response);
}

export async function fetchLyrics(request: LyricsRequest, signal?: AbortSignal): Promise<LyricsResponse> {
  const url = buildLyricsRequestUrl(request);
  const cached = responseCache.get(url);
  if (cached) return cached;

  let response: Response;
  try {
    response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new LyricsFetchError("NETWORK");
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    /* handled below */
  }
  const data = payload as Partial<LyricsResponse> & { error?: string };
  if (!response.ok || !data || data.ok !== true || !Array.isArray(data.results)) {
    throw new LyricsFetchError(typeof data?.error === "string" ? data.error : "LYRICS_UNAVAILABLE");
  }
  const normalized: LyricsResponse = {
    ok: true,
    query: typeof data.query === "string" ? data.query : "",
    manual: Boolean(data.manual),
    durationSeconds: Number(data.durationSeconds) || 0,
    sources: Array.isArray(data.sources) ? data.sources : [],
    results: data.results,
    cached: Boolean(data.cached),
  };
  remember(url, normalized);
  return normalized;
}

export function clearLyricsClientCache() {
  responseCache.clear();
}

/* ------------------------------------------------------------------ */
/* Timing helpers used by the karaoke highlighter                      */
/* ------------------------------------------------------------------ */

/** Index of the last timed line whose start is at or before elapsedSeconds. */
export function findActiveLineIndex(lines: LyricLine[], elapsedSeconds: number): number {
  if (!Array.isArray(lines) || lines.length === 0 || !Number.isFinite(elapsedSeconds)) return -1;
  const elapsed = Math.max(0, elapsedSeconds);
  let low = 0;
  let high = lines.length - 1;
  let active = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const time = lines[mid].time;
    if (typeof time !== "number" || !Number.isFinite(time)) {
      // Plain/untimed rows never become active; callers only use this on timed lines.
      low = mid + 1;
      continue;
    }
    if (time <= elapsed + 0.02) {
      active = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return active;
}

/**
 * When a line has no word-level timing, the blue fill sweeps across it over
 * this estimated singing window (never past the next line's start).
 */
export function estimateLineEnd(line: LyricLine, nextLine: LyricLine | null | undefined): number {
  const start = typeof line.time === "number" && Number.isFinite(line.time) ? line.time : 0;
  const natural = start + Math.min(9, Math.max(3.2, line.text.length * 0.2));
  if (nextLine && typeof nextLine.time === "number" && Number.isFinite(nextLine.time) && nextLine.time > start) {
    return Math.min(nextLine.time, natural);
  }
  return natural;
}

export function computeLineProgress(line: LyricLine, endTime: number, elapsedSeconds: number): number {
  const start = line.time ?? 0;
  if (!Number.isFinite(elapsedSeconds)) return 0;
  if (elapsedSeconds <= start) return 0;
  if (endTime <= start || elapsedSeconds >= endTime) return 1;
  return Math.min(1, Math.max(0, (elapsedSeconds - start) / (endTime - start)));
}

export function computeWordProgress(word: LyricWord, elapsedSeconds: number): number {
  if (!Number.isFinite(elapsedSeconds)) return 0;
  if (elapsedSeconds <= word.start) return 0;
  const span = word.end - word.start;
  if (span <= 0 || elapsedSeconds >= word.end) return 1;
  return Math.min(1, Math.max(0, (elapsedSeconds - word.start) / span));
}

/** Best automatic choice: highest-ranked timed result, otherwise the top plain one. */
export function selectDefaultCandidate(results: LyricsCandidate[]): LyricsCandidate | null {
  if (!Array.isArray(results) || results.length === 0) return null;
  return results.find((item) => item.timed && item.lines.some((line) => typeof line.time === "number")) ?? results[0];
}
