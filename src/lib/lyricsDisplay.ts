import type { LyricsDisplayMode, StageLyricsConfig } from "../db/types";
import { GROUP_COUNT } from "../db/schema";
import { clampLyricsOffsetMs } from "./lyricsOffset";

/**
 * Lyrics styles offered on the guest phone remote. They all use the same
 * time-synced source; the mode only changes how the active line is drawn.
 *
 * - karaoke: full-line karaoke overlay with wipe/sweep gradient
 * - lyric:   clean lower-third style Lyric Overlay with the active line card
 * - word:    word-by-word highlight (falls back to a line wipe without word timestamps)
 * - synced:  time-synced lyrics with a line progress bar
 */
export const LYRICS_DISPLAY_MODES = ["karaoke", "lyric", "word", "synced"] as const satisfies readonly LyricsDisplayMode[];

export const DEFAULT_LYRICS_DISPLAY_MODE: LyricsDisplayMode = "karaoke";
export const LYRICS_DISPLAY_STORAGE_KEY = "janpengkaraoke.lyricsMode.v1";

export function normalizeLyricsDisplayMode(value: unknown): LyricsDisplayMode {
  return typeof value === "string" && (LYRICS_DISPLAY_MODES as readonly string[]).includes(value)
    ? (value as LyricsDisplayMode)
    : DEFAULT_LYRICS_DISPLAY_MODE;
}

export function loadLyricsDisplayMode(): LyricsDisplayMode {
  try {
    if (typeof window === "undefined") return DEFAULT_LYRICS_DISPLAY_MODE;
    return normalizeLyricsDisplayMode(window.localStorage.getItem(LYRICS_DISPLAY_STORAGE_KEY));
  } catch {
    return DEFAULT_LYRICS_DISPLAY_MODE;
  }
}

export function saveLyricsDisplayMode(mode: LyricsDisplayMode): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LYRICS_DISPLAY_STORAGE_KEY, normalizeLyricsDisplayMode(mode));
    }
  } catch {
    /* storage blocked: mode still applies for this visit */
  }
}

export function defaultStageLyricsConfig(): StageLyricsConfig {
  return { enabled: false, mode: DEFAULT_LYRICS_DISPLAY_MODE, delayMs: 0, songId: null };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeSongId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim().slice(0, 96);
  return clean.length > 0 ? clean : null;
}

/** Validates one stored or relayed overlay config, repairing bad fields. */
export function normalizeStageLyricsConfig(raw: unknown): StageLyricsConfig {
  if (!isRecord(raw)) return defaultStageLyricsConfig();
  return {
    enabled: raw.enabled === true,
    mode: normalizeLyricsDisplayMode(raw.mode),
    delayMs: clampLyricsOffsetMs(typeof raw.delayMs === "number" ? raw.delayMs : Number(raw.delayMs)),
    songId: normalizeSongId(raw.songId),
  };
}

/** Validates the per-stage map saved inside the host snapshot. */
export function parseStageLyricsByGroup(raw: unknown): Record<number, StageLyricsConfig> {
  const result: Record<number, StageLyricsConfig> = {};
  if (!isRecord(raw)) return result;
  for (const [key, value] of Object.entries(raw)) {
    const groupNumber = Number(key);
    if (!Number.isInteger(groupNumber) || groupNumber < 1 || groupNumber > GROUP_COUNT) continue;
    if (!isRecord(value)) continue;
    result[groupNumber] = normalizeStageLyricsConfig(value);
  }
  return result;
}

/** Applies a partial guest/host change to an existing per-stage config. */
export function mergeStageLyricsConfig(
  current: StageLyricsConfig | undefined,
  patch: Partial<StageLyricsConfig>,
): StageLyricsConfig {
  const base = current ?? defaultStageLyricsConfig();
  return normalizeStageLyricsConfig({ ...base, ...patch });
}

export function stageLyricsConfigsEqual(a: StageLyricsConfig | undefined, b: StageLyricsConfig | undefined): boolean {
  const left = a ?? defaultStageLyricsConfig();
  const right = b ?? defaultStageLyricsConfig();
  return (
    left.enabled === right.enabled &&
    left.mode === right.mode &&
    left.delayMs === right.delayMs &&
    left.songId === right.songId
  );
}
