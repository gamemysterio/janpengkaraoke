import { describe, expect, it } from "vitest";
import {
  applyLyricsOffset,
  clampLyricsOffsetMs,
  formatOffsetSeconds,
  loadLyricsOffset,
  LYRICS_OFFSET_LIMIT_MS,
  LYRICS_OFFSET_STORAGE_KEY,
  lyricsOffsetKey,
  MAX_SAVED_LYRICS_OFFSETS,
  saveLyricsOffset,
  type LyricsOffsetStorage,
} from "./lyricsOffset";

function fakeStorage(initial: Record<string, string> = {}): LyricsOffsetStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe("lyrics timing offset", () => {
  it("shifts the lyric clock: positive delay makes lyrics later, negative makes them earlier", () => {
    expect(applyLyricsOffset(20, 0)).toBe(20);
    expect(applyLyricsOffset(20, 500)).toBe(19.5);
    expect(applyLyricsOffset(20, -250)).toBe(20.25);
    expect(applyLyricsOffset(20, Number.NaN)).toBe(20);
    expect(applyLyricsOffset(Number.NaN, 500)).toBe(-0.5);
  });

  it("clamps offsets to ±60 seconds (1 minute) and rounds to a 50 ms grid", () => {
    expect(LYRICS_OFFSET_LIMIT_MS).toBe(60_000);
    expect(clampLyricsOffsetMs(120)).toBe(100);
    expect(clampLyricsOffsetMs(-120)).toBe(-100);
    expect(clampLyricsOffsetMs(30_000)).toBe(30_000);
    expect(clampLyricsOffsetMs(-45_000)).toBe(-45_000);
    expect(clampLyricsOffsetMs(61_000)).toBe(LYRICS_OFFSET_LIMIT_MS);
    expect(clampLyricsOffsetMs(100_000)).toBe(LYRICS_OFFSET_LIMIT_MS);
    expect(clampLyricsOffsetMs(-100_000)).toBe(-LYRICS_OFFSET_LIMIT_MS);
    expect(clampLyricsOffsetMs(Number.NaN)).toBe(0);
    expect(clampLyricsOffsetMs(1000) + 0).toBe(1000);
  });

  it("formats the absolute seconds for the value chip", () => {
    expect(formatOffsetSeconds(0)).toBe("0.0");
    expect(formatOffsetSeconds(500)).toBe("0.5");
    expect(formatOffsetSeconds(-1500)).toBe("1.5");
  });

  it("builds the same key for the same song regardless of decoration spacing and case", () => {
    const a = lyricsOffsetKey({ title: "  Alan Walker - Faded ", artist: "Alan Walker", durationSeconds: 212.4 });
    const b = lyricsOffsetKey({ title: "alan walker - faded", artist: "ALAN WALKER", durationSeconds: 212 });
    const other = lyricsOffsetKey({ title: "Alan Walker - Faded", artist: "Alan Walker", durationSeconds: 213 });
    expect(a).toBe(b);
    expect(a).not.toBe(other);
  });

  it("saves, reloads and clears an offset for one song without touching others", () => {
    const storage = fakeStorage();
    const songA = lyricsOffsetKey({ title: "Song A", artist: "Artist", durationSeconds: 200 });
    const songB = lyricsOffsetKey({ title: "Song B", artist: "Artist", durationSeconds: 210 });

    saveLyricsOffset(songA, 500, storage);
    saveLyricsOffset(songB, -300, storage);
    expect(loadLyricsOffset(songA, storage)).toBe(500);
    expect(loadLyricsOffset(songB, storage)).toBe(-300);
    expect(loadLyricsOffset("unknown", storage)).toBe(0);

    saveLyricsOffset(songA, 0, storage);
    expect(loadLyricsOffset(songA, storage)).toBe(0);
    expect(loadLyricsOffset(songB, storage)).toBe(-300);
    expect(JSON.parse(storage.data[LYRICS_OFFSET_STORAGE_KEY])).toEqual({ [songB]: -300 });
  });

  it("clamps huge stored values, ignores corrupt entries and survives bad JSON", () => {
    const storage = fakeStorage({
      [LYRICS_OFFSET_STORAGE_KEY]: JSON.stringify({ huge: 999_999, bad: "oops", ok: 250, zero: 0 }),
    });
    expect(loadLyricsOffset("huge", storage)).toBe(LYRICS_OFFSET_LIMIT_MS);
    expect(loadLyricsOffset("bad", storage)).toBe(0);
    expect(loadLyricsOffset("ok", storage)).toBe(250);
    expect(loadLyricsOffset("zero", storage)).toBe(0);

    const corrupt = fakeStorage({ [LYRICS_OFFSET_STORAGE_KEY]: "{not json" });
    expect(loadLyricsOffset("ok", corrupt)).toBe(0);
    saveLyricsOffset("ok", 100, corrupt);
    expect(loadLyricsOffset("ok", corrupt)).toBe(100);
  });

  it("keeps only the most recently adjusted songs", () => {
    const storage = fakeStorage();
    for (let index = 0; index < MAX_SAVED_LYRICS_OFFSETS + 5; index += 1) {
      saveLyricsOffset(`song-${index}`, 100, storage);
    }
    expect(loadLyricsOffset("song-0", storage)).toBe(0);
    expect(loadLyricsOffset("song-4", storage)).toBe(0);
    expect(loadLyricsOffset("song-5", storage)).toBe(100);
    expect(loadLyricsOffset(`song-${MAX_SAVED_LYRICS_OFFSETS + 4}`, storage)).toBe(100);
  });

  it("does nothing when storage is unavailable or throws", () => {
    expect(loadLyricsOffset("song", null)).toBe(0);
    expect(() => saveLyricsOffset("song", 500, null)).not.toThrow();
    const full: LyricsOffsetStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(() => saveLyricsOffset("song", 500, full)).not.toThrow();
    expect(loadLyricsOffset("song", full)).toBe(0);
  });
});
