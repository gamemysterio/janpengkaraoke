/**
 * Timing offset for karaoke lyrics on top of a playing clip.
 * A positive delay moves lyrics later (they wait for the song); a negative
 * delay moves them earlier. The adjustment is remembered per song on the device.
 */

export const LYRICS_OFFSET_LIMIT_MS = 60_000;
export const LYRICS_OFFSET_FINE_STEP_MS = 100;
export const LYRICS_OFFSET_COARSE_STEP_MS = 500;
export const LYRICS_OFFSET_STORAGE_KEY = "janpengkaraoke.lyricsOffset.v1";
export const MAX_SAVED_LYRICS_OFFSETS = 150;

/** Small slice of localStorage used here; lets tests pass a simple fake store. */
export interface LyricsOffsetStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Keeps offsets on a 50 ms grid within ±60 seconds (1 minute). */
export function clampLyricsOffsetMs(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value / 50) * 50;
  const clamped = Math.min(LYRICS_OFFSET_LIMIT_MS, Math.max(-LYRICS_OFFSET_LIMIT_MS, rounded));
  return clamped === 0 ? 0 : clamped;
}

/** Converts the clip position into the lyric clock (positive delay shifts lyrics later). */
export function applyLyricsOffset(elapsedSeconds: number, delayMs: number): number {
  const base = Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0;
  const delay = Number.isFinite(delayMs) ? delayMs : 0;
  return base - delay / 1000;
}

/** Seconds without the unit, one decimal place: 500 -> "0.5". */
export function formatOffsetSeconds(delayMs: number): string {
  const seconds = Math.abs(Number.isFinite(delayMs) ? delayMs : 0) / 1000;
  return seconds.toFixed(1);
}

/** Stable per-song key so every clip remembers its own adjustment. */
export function lyricsOffsetKey(target: { title?: string; artist?: string; durationSeconds?: number }): string {
  const normalize = (value: string | undefined) =>
    String(value ?? "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  const rawDuration = target.durationSeconds;
  const duration = Math.max(0, Math.round(typeof rawDuration === "number" && Number.isFinite(rawDuration) ? rawDuration : 0));
  return `${normalize(target.title)}|${normalize(target.artist)}|${duration}`;
}

function resolveStorage(explicit?: LyricsOffsetStorage | null): LyricsOffsetStorage | null {
  if (explicit !== undefined) return explicit;
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readStore(storage: LyricsOffsetStorage | null): Record<string, number> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(LYRICS_OFFSET_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const store: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "number" && Number.isFinite(value)) {
        const clamped = clampLyricsOffsetMs(value);
        if (clamped !== 0) store[key] = clamped;
      }
    }
    return store;
  } catch {
    return {};
  }
}

export function loadLyricsOffset(key: string, storage?: LyricsOffsetStorage | null): number {
  return readStore(resolveStorage(storage))[key] ?? 0;
}

export function saveLyricsOffset(key: string, delayMs: number, storage?: LyricsOffsetStorage | null): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    const store = readStore(target);
    const value = clampLyricsOffsetMs(delayMs);
    // Re-insert so the most recently adjusted songs are kept when trimming.
    delete store[key];
    if (value !== 0) store[key] = value;
    const keys = Object.keys(store);
    for (let index = 0; index < keys.length - MAX_SAVED_LYRICS_OFFSETS; index += 1) delete store[keys[index]];
    target.setItem(LYRICS_OFFSET_STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* storage blocked or full: the offset still works for this session */
  }
}
