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

/* ------------------------------------------------------------------ */
/* Choosing the most accurate version for a specific song              */
/* ------------------------------------------------------------------ */

/** The song the lyrics must match: title/artist as shown in the app plus its clip length. */
export interface LyricsTarget {
  title?: string;
  artist?: string;
  durationSeconds?: number;
}

const BRACKETED_PATTERN = /\([^)]*\)|\[[^\]]*\]|【[^】]*】|（[^）]*）|「[^」]*」/g;
const TITLE_DECORATION_PATTERN =
  /\b(?:karaoke|instrumental|backing\s*track|minus[\s-]*one|sing[\s-]*along|karafun|official\s*(?:music\s*)?video|official\s*audio|official|music\s*video|lyric\s*video|lyrics?|audio\s*only|audio|visualizer|m\/v|mv|full\s*hd|hd|4k|color\s*coded|eng\s*sub|thai\s*sub)\b/gi;
const THAI_DECORATION_PATTERN = /คาราโอเกะ|ลบเสียงร้อง|ตัดเสียงร้อง|เพลงเปล่า|เนื้อเพลง/gi;
/** Versions that usually carry different lyrics or timing than the studio/original clip. */
const ALT_VERSION_PATTERN =
  /\b(?:live|concert|acoustic|unplugged|remix|cover|instrumental|slowed|reverb|nightcore|sped\s*up|demo|orchestral)\b|นั่งเล่น|คอนเสิร์ต|บรรเลง|ดนตรีประกอบ/iu;

function normalizeLabel(raw: string): string {
  return String(raw ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function diceCoefficient(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const counts = new Map<string, number>();
  for (let index = 0; index < a.length - 1; index += 1) {
    const gram = a.slice(index, index + 2);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  let overlap = 0;
  for (let index = 0; index < b.length - 1; index += 1) {
    const gram = b.slice(index, index + 2);
    const left = counts.get(gram) ?? 0;
    if (left > 0) {
      overlap += 1;
      counts.set(gram, left - 1);
    }
  }
  return (2 * overlap) / (a.length - 1 + b.length - 1);
}

/** 0..1 similarity that copes with spaced English and unspaced Thai titles. */
function labelSimilarity(a: string, b: string): number {
  const left = normalizeLabel(a);
  const right = normalizeLabel(b);
  if (!left || !right) return 0;
  if (left === right) return 1;

  const leftCompact = left.replace(/\s+/g, "");
  const rightCompact = right.replace(/\s+/g, "");
  if (leftCompact === rightCompact) return 0.98;
  if (
    leftCompact.length >= 2 &&
    rightCompact.length >= 2 &&
    (leftCompact.includes(rightCompact) || rightCompact.includes(leftCompact))
  ) {
    const shorter = Math.min(leftCompact.length, rightCompact.length);
    const longer = Math.max(leftCompact.length, rightCompact.length);
    const ratio = shorter / longer;
    return ratio < 0.5 ? 0.5 + 0.4 * ratio : 0.72 + 0.23 * ratio;
  }

  const leftTokens = new Set(left.split(" "));
  const rightTokens = new Set(right.split(" "));
  let shared = 0;
  for (const token of leftTokens) if (rightTokens.has(token)) shared += 1;
  const tokenContainment = shared / Math.min(leftTokens.size, rightTokens.size);
  const unrelatedWords = shared === 0 && (leftTokens.size > 1 || rightTokens.size > 1);
  const charScore = diceCoefficient(leftCompact, rightCompact) * 0.94 * (unrelatedWords ? 0.55 : 1);
  return Math.min(1, Math.max(tokenContainment * 0.92, charScore));
}

/** Strips karaoke/MV decorations and bracketed notes, keeping the bare song name. */
function cleanTitleLabel(raw: string): string {
  return String(raw ?? "")
    .normalize("NFKC")
    .replace(BRACKETED_PATTERN, " ")
    .replace(TITLE_DECORATION_PATTERN, " ")
    .replace(THAI_DECORATION_PATTERN, " ")
    .replace(/[|｜/／]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s:·•-]+|[\s:·•-]+$/g, "")
    .trim();
}

function cleanArtistLabel(raw: string): string {
  return String(raw ?? "")
    .normalize("NFKC")
    .replace(BRACKETED_PATTERN, " ")
    .replace(/\s*-\s*topic\s*$/i, " ")
    .replace(/\b(?:vevo|official|karaoke|topic)\b/gi, " ")
    .replace(THAI_DECORATION_PATTERN, " ")
    .replace(/(?:official|vevo)$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Title guesses from a YouTube-style title ("Karaoke Song - Artist (MV)"). */
export function lyricsTitleVariants(rawTitle: string): string[] {
  const raw = String(rawTitle ?? "").normalize("NFKC").trim();
  if (!raw) return [];
  const variants: string[] = [];
  const add = (value: string) => {
    const cleaned = value.trim();
    const key = normalizeLabel(cleaned);
    if (!key) return;
    if (variants.some((existing) => normalizeLabel(existing) === key)) return;
    variants.push(cleaned);
  };
  add(cleanTitleLabel(raw));
  for (const part of raw.split(/\s+[-–—|｜]\s+|\s*[|｜]\s*/)) add(cleanTitleLabel(part));
  return variants;
}

function titleSimilarity(targetTitle: string, candidateTitle: string): number {
  const variants = lyricsTitleVariants(targetTitle);
  if (variants.length === 0) return 0;
  const candidateRaw = String(candidateTitle ?? "").trim();
  const candidateClean = cleanTitleLabel(candidateRaw);
  let best = 0;
  for (const variant of variants) {
    best = Math.max(best, labelSimilarity(variant, candidateRaw));
    if (candidateClean) best = Math.max(best, labelSimilarity(variant, candidateClean));
  }
  return Math.min(1, best);
}

/** Mirrors the server: identical/very close duration is a strong sign of the same recording. */
function durationSimilarity(candidateDuration: number, targetDuration: number): number {
  if (!candidateDuration || !targetDuration) return 0.5;
  const diff = Math.abs(candidateDuration - targetDuration);
  if (diff <= 4) return 1;
  if (diff >= 45) return 0;
  return 1 - (diff - 4) / 41;
}

function hasWordTiming(candidate: LyricsCandidate): boolean {
  return Boolean(
    candidate.wordTimed && candidate.lines.some((line) => Array.isArray(line.words) && line.words.length > 0),
  );
}

/** Checks that timed rows start and finish within the clip they claim to belong to. */
function timingHealth(candidate: LyricsCandidate, targetDuration: number): number {
  if (!candidate.timed) return 0;
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  let count = 0;
  for (const line of candidate.lines) {
    if (typeof line.time !== "number" || !Number.isFinite(line.time)) continue;
    first = Math.min(first, line.time);
    last = Math.max(last, line.time);
    count += 1;
  }
  if (count === 0) return 0;
  let health = 1;
  if (targetDuration >= 30) {
    if (last > targetDuration + 8) health -= 0.6;
    else if (last < targetDuration * 0.25) health -= 0.35;
    if (first > targetDuration * 0.6) health -= 0.4;
  }
  return Math.max(0, health);
}

function lyricCharacterCount(candidate: LyricsCandidate): number {
  let total = 0;
  for (const line of candidate.lines) total += line.text.trim().length;
  return total;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * Accuracy score for one lyrics version. Correct song identity comes first,
 * then clip length, then timing quality (word-synced > line-synced > plain).
 */
export function scoreLyricsCandidate(candidate: LyricsCandidate, target?: LyricsTarget): number {
  const base = clamp01(candidate.score);
  const targetTitle = target?.title?.trim() ?? "";
  const targetArtist = target?.artist?.trim() ?? "";
  const targetDuration = Math.max(0, Math.round(target?.durationSeconds ?? 0));

  if (!targetTitle && !targetArtist && !targetDuration) {
    // Manual search: trust the server order, but still prefer timed karaoke data.
    return base + (candidate.timed ? 0.12 : 0) + (hasWordTiming(candidate) ? 0.04 : 0);
  }

  const titleScore = targetTitle ? titleSimilarity(targetTitle, candidate.trackName ?? "") : base;
  const artistScore = targetArtist
    ? labelSimilarity(cleanArtistLabel(targetArtist), cleanArtistLabel(candidate.artistName ?? ""))
    : 0.5;
  const durationScore = targetDuration > 0 ? durationSimilarity(candidate.durationSeconds ?? 0, targetDuration) : 0.5;
  const timed = candidate.timed ? 1 : 0;
  const words = hasWordTiming(candidate) ? 1 : 0;
  const health = timingHealth(candidate, targetDuration);

  const targetIsAlternate = targetTitle ? ALT_VERSION_PATTERN.test(targetTitle) : false;
  const candidateIsAlternate = ALT_VERSION_PATTERN.test(candidate.trackName ?? "");
  let versionAdjust = 0;
  if (candidateIsAlternate && !targetIsAlternate) versionAdjust = -0.08;
  else if (candidateIsAlternate && targetIsAlternate) versionAdjust = 0.03;

  // A near-empty lyric sheet for a full-length song is usually a wrong or cut version.
  let completenessPenalty = 0;
  if (targetDuration >= 90) {
    const chars = lyricCharacterCount(candidate);
    const timedCount = candidate.lines.filter((line) => typeof line.time === "number" && line.text.trim()).length;
    if (chars < 60 || (candidate.timed && timedCount < 4)) completenessPenalty = 0.08;
  }

  const score =
    0.5 * titleScore +
    0.1 * artistScore +
    0.14 * durationScore +
    0.1 * base +
    0.1 * timed +
    0.05 * words +
    0.06 * health +
    versionAdjust -
    completenessPenalty;
  return Math.round(score * 10000) / 10000;
}

/** Returns a new list with the best-matching, best-timed version first. */
export function rankLyricsCandidates(results: LyricsCandidate[], target?: LyricsTarget): LyricsCandidate[] {
  if (!Array.isArray(results) || results.length === 0) return [];
  const usable = results.filter((item) => item && !item.instrumental && Array.isArray(item.lines) && item.lines.length > 0);
  const scored = usable.map((candidate, index) => ({
    candidate,
    index,
    rank: scoreLyricsCandidate(candidate, target),
    timed: candidate.timed && timingHealth(candidate, Math.max(0, Math.round(target?.durationSeconds ?? 0))) > 0 ? 1 : 0,
    words: hasWordTiming(candidate) ? 1 : 0,
  }));
  scored.sort((a, b) => b.rank - a.rank || b.timed - a.timed || b.words - a.words || a.index - b.index);
  return scored.map((entry) => entry.candidate);
}

/** Best automatic choice: the version that matches the song and is timed best. */
export function selectDefaultCandidate(results: LyricsCandidate[], target?: LyricsTarget): LyricsCandidate | null {
  return rankLyricsCandidates(results, target)[0] ?? null;
}
