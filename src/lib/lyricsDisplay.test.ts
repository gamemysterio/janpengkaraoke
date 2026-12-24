import { describe, expect, it } from "vitest";
import {
  defaultStageLyricsConfig,
  LYRICS_DISPLAY_MODES,
  loadLyricsDisplayMode,
  mergeStageLyricsConfig,
  normalizeLyricsDisplayMode,
  normalizeStageLyricsConfig,
  parseStageLyricsByGroup,
  saveLyricsDisplayMode,
  stageLyricsConfigsEqual,
} from "./lyricsDisplay";

describe("lyrics display modes", () => {
  it("offers all four requested karaoke/synced styles", () => {
    expect([...LYRICS_DISPLAY_MODES]).toEqual(["karaoke", "lyric", "word", "synced"]);
    expect(normalizeLyricsDisplayMode("word")).toBe("word");
    expect(normalizeLyricsDisplayMode("synced")).toBe("synced");
    expect(normalizeLyricsDisplayMode("bogus")).toBe("karaoke");
    expect(normalizeLyricsDisplayMode(null)).toBe("karaoke");
  });

  it("remembers the chosen phone mode in localStorage", () => {
    const data = new Map<string, string>();
    const previousWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => data.set(key, value),
      },
    };
    try {
      expect(loadLyricsDisplayMode()).toBe("karaoke");
      saveLyricsDisplayMode("synced");
      expect(loadLyricsDisplayMode()).toBe("synced");
      saveLyricsDisplayMode("lyric");
      expect(loadLyricsDisplayMode()).toBe("lyric");
    } finally {
      (globalThis as { window?: unknown }).window = previousWindow;
    }
  });

  it("validates one stage overlay config and clamps its timing nudge", () => {
    expect(normalizeStageLyricsConfig(null)).toEqual(defaultStageLyricsConfig());
    const parsed = normalizeStageLyricsConfig({
      enabled: true,
      mode: "word",
      delayMs: 99_000,
      songId: "  item-1  ",
    });
    expect(parsed).toEqual({ enabled: true, mode: "word", delayMs: 60_000, songId: "item-1" });
    expect(normalizeStageLyricsConfig({ enabled: 1, mode: "nope", delayMs: "bad", songId: "" })).toEqual({
      enabled: false,
      mode: "karaoke",
      delayMs: 0,
      songId: null,
    });
  });

  it("parses only valid tables 1–10 and merges partial patches", () => {
    const parsed = parseStageLyricsByGroup({
      "1": { enabled: true, mode: "synced", delayMs: 500, songId: "a" },
      "10": { enabled: true, mode: "lyric", delayMs: -1500, songId: "b" },
      "0": { enabled: true },
      "11": { enabled: true },
      abc: { enabled: true },
      "2": "nope",
    });
    expect(Object.keys(parsed)).toEqual(["1", "10"]);
    expect(parsed[10]).toEqual({ enabled: true, mode: "lyric", delayMs: -1500, songId: "b" });
    expect(parseStageLyricsByGroup(null)).toEqual({});

    const merged = mergeStageLyricsConfig(parsed[1], { enabled: false, delayMs: 61_000 });
    expect(merged).toEqual({ enabled: false, mode: "synced", delayMs: 60_000, songId: "a" });
    expect(stageLyricsConfigsEqual(merged, merged)).toBe(true);
    expect(stageLyricsConfigsEqual(merged, parsed[1])).toBe(false);
    expect(stageLyricsConfigsEqual(undefined, defaultStageLyricsConfig())).toBe(true);
  });
});
