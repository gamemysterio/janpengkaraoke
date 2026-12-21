import { describe, expect, it } from "vitest";
import {
  buildLyricsRequestUrl,
  computeLineProgress,
  computeWordProgress,
  estimateLineEnd,
  findActiveLineIndex,
  selectDefaultCandidate,
  type LyricLine,
  type LyricsCandidate,
} from "./lyrics";

const lines: LyricLine[] = [
  { time: 25.25, text: "รอนแรมมาเนิ่นนาน" },
  { time: 28.5, text: "กับทางที่โรยเอาไว้" },
  {
    time: 32.0,
    text: "ถูกแหลมคมทิ่มแทง",
    words: [
      { text: "ถูก", start: 32.0, end: 32.5 },
      { text: "แหลมคม", start: 32.5, end: 33.4 },
      { text: "ทิ่มแทง", start: 33.4, end: 34.6 },
    ],
  },
];

function candidate(overrides: Partial<LyricsCandidate>): LyricsCandidate {
  return {
    id: "lrclib:1",
    source: "lrclib",
    sourceName: "LRCLIB",
    trackName: "แสงสุดท้าย",
    artistName: "Bodyslam",
    albumName: "",
    durationSeconds: 284,
    instrumental: false,
    timed: true,
    wordTimed: false,
    lines,
    score: 0.9,
    ...overrides,
  };
}

describe("lyrics request URL", () => {
  it("encodes auto-match title, artist and rounded duration", () => {
    const url = buildLyricsRequestUrl({
      title: "คาราโอเกะ แสงสุดท้าย - bodyslam",
      artist: "GAN-Y",
      durationSeconds: 220.6,
    });
    expect(url.startsWith("/api/lyrics?")).toBe(true);
    const params = new URL(url, "https://example.test").searchParams;
    expect(params.get("title")).toBe("คาราโอเกะ แสงสุดท้าย - bodyslam");
    expect(params.get("artist")).toBe("GAN-Y");
    expect(params.get("duration")).toBe("221");
    expect(params.get("q")).toBeNull();
  });

  it("sends manual queries without title/artist", () => {
    const url = buildLyricsRequestUrl({
      title: "ignored when q is set",
      artist: "ignored",
      query: "  แสงสุดท้าย bodyslam  ",
      durationSeconds: 284,
    });
    const params = new URL(url, "https://example.test").searchParams;
    expect(params.get("q")).toBe("แสงสุดท้าย bodyslam");
    expect(params.get("title")).toBeNull();
    expect(params.get("artist")).toBeNull();
    expect(params.get("duration")).toBe("284");
  });
});

describe("karaoke timing helpers", () => {
  it("finds the active timed line before, during and after lyrics", () => {
    expect(findActiveLineIndex(lines, 0)).toBe(-1);
    expect(findActiveLineIndex(lines, 25.2)).toBe(-1);
    expect(findActiveLineIndex(lines, 25.25)).toBe(0);
    expect(findActiveLineIndex(lines, 28.45)).toBe(0);
    expect(findActiveLineIndex(lines, 28.5)).toBe(1);
    expect(findActiveLineIndex(lines, 33.1)).toBe(2);
    expect(findActiveLineIndex(lines, 999)).toBe(2);
    expect(findActiveLineIndex([], 10)).toBe(-1);
  });

  it("sweeps a line only until the next line starts", () => {
    const first = lines[0];
    const second = lines[1];
    const end = estimateLineEnd(first, second);
    expect(end).toBeLessThanOrEqual(28.5);
    expect(end).toBeGreaterThan(28);
    expect(computeLineProgress(first, end, 25.25)).toBe(0);
    expect(computeLineProgress(first, end, (25.25 + end) / 2)).toBeCloseTo(0.5, 5);
    expect(computeLineProgress(first, end, 28.5)).toBe(1);
    expect(computeLineProgress(first, end, 40)).toBe(1);
  });

  it("finishes the last line within a short natural window", () => {
    const end = estimateLineEnd(lines[2], null);
    expect(end).toBeGreaterThan(32);
    expect(end).toBeLessThanOrEqual(41);
    // Even when the next line is far away, the fill does not stretch over an instrumental gap.
    const slowEnd = estimateLineEnd(lines[0], { time: 60, text: "later" });
    expect(slowEnd).toBeLessThan(60);
  });

  it("computes word-level fill within each word window", () => {
    const word = lines[2].words![1];
    expect(computeWordProgress(word, 32.2)).toBe(0);
    expect(computeWordProgress(word, 32.5)).toBe(0);
    expect(computeWordProgress(word, 32.95)).toBeCloseTo(0.5, 5);
    expect(computeWordProgress(word, 33.4)).toBe(1);
    expect(computeWordProgress(word, 35)).toBe(1);
  });
});

describe("default candidate selection", () => {
  it("prefers the highest-ranked timed result over a plain result", () => {
    const plain = candidate({ id: "plain", timed: false, score: 0.99 });
    const timed = candidate({ id: "timed", timed: true, score: 0.89 });
    expect(selectDefaultCandidate([plain, timed])?.id).toBe("timed");
  });

  it("falls back to the first result when nothing is timed, and null when empty", () => {
    const plain = candidate({ id: "plain", timed: false });
    expect(selectDefaultCandidate([plain])?.id).toBe("plain");
    expect(selectDefaultCandidate([])).toBeNull();
  });
});
