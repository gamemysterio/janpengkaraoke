import { describe, expect, it } from "vitest";
import {
  buildLyricsRequestUrl,
  computeLineProgress,
  computeWordProgress,
  estimateLineEnd,
  findActiveLineIndex,
  lyricsTitleVariants,
  rankLyricsCandidates,
  scoreLyricsCandidate,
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

/** Realistic full-length lyric sheet for a ~2 minute clip. */
function fullTimedLines(count = 20, start = 12, step = 5): LyricLine[] {
  return Array.from({ length: count }, (_, index) => ({
    time: start + index * step,
    text: `เนื้อเพลงบรรทัดที่ ${index + 1}`,
  }));
}

const songTarget = {
  title: "คาราโอเกะ แสงสุดท้าย - bodyslam",
  artist: "GAN-Y",
  durationSeconds: 120,
};

function songCandidate(overrides: Partial<LyricsCandidate> = {}): LyricsCandidate {
  return candidate({
    trackName: "แสงสุดท้าย",
    artistName: "Bodyslam",
    durationSeconds: 120,
    timed: true,
    wordTimed: false,
    lines: fullTimedLines(),
    score: 0.85,
    ...overrides,
  });
}

describe("choosing the most accurate lyrics version", () => {
  it("extracts clean song names from decorated YouTube titles", () => {
    const variants = lyricsTitleVariants("คาราโอเกะ แสงสุดท้าย - bodyslam [Official MV]");
    expect(variants).toContain("แสงสุดท้าย");
    expect(variants.some((item) => item.toLowerCase() === "bodyslam")).toBe(true);
    expect(variants.some((item) => /karaoke|official|คาราโอเกะ/i.test(item))).toBe(false);
  });

  it("picks the exact song's synced lyrics over a higher-scored plain sheet", () => {
    const plain = songCandidate({
      id: "plain",
      timed: false,
      score: 0.99,
      lines: fullTimedLines().map((line) => ({ time: null, text: line.text })),
    });
    const synced = songCandidate({ id: "synced", score: 0.8 });
    expect(rankLyricsCandidates([plain, synced], songTarget)[0].id).toBe("synced");
  });

  it("keeps the correct song's plain lyrics ahead of a timed different song", () => {
    const wrongSong = songCandidate({
      id: "wrong-song",
      trackName: "คนละเพลงคนละความหมาย",
      artistName: "Nobody",
      durationSeconds: 205,
      score: 0.95,
    });
    const rightSongPlain = songCandidate({
      id: "right-plain",
      timed: false,
      score: 0.7,
      lines: fullTimedLines().map((line) => ({ time: null, text: line.text })),
    });
    const ranked = rankLyricsCandidates([wrongSong, rightSongPlain], songTarget);
    expect(ranked[0].id).toBe("right-plain");
  });

  it("prefers a studio recording for a studio clip and penalises live/remix versions", () => {
    const live = songCandidate({
      id: "live",
      trackName: "แสงสุดท้าย (Live)",
      durationSeconds: 148,
      score: 0.98,
    });
    const remix = songCandidate({ id: "remix", trackName: "แสงสุดท้าย (Remix)", score: 0.95 });
    const studio = songCandidate({ id: "studio", score: 0.78 });
    expect(rankLyricsCandidates([live, remix, studio], songTarget)[0].id).toBe("studio");
  });

  it("matches a live clip to its live version first", () => {
    const liveTarget = { title: "แสงสุดท้าย (Live)", artist: "Bodyslam", durationSeconds: 148 };
    const live = songCandidate({ id: "live", trackName: "แสงสุดท้าย (Live)", durationSeconds: 148 });
    const studio = songCandidate({ id: "studio", durationSeconds: 120 });
    expect(rankLyricsCandidates([studio, live], liveTarget)[0].id).toBe("live");
  });

  it("uses clip length to choose between same-name versions", () => {
    const longVersion = songCandidate({ id: "long", durationSeconds: 190 });
    const closeVersion = songCandidate({ id: "close", durationSeconds: 122 });
    expect(rankLyricsCandidates([longVersion, closeVersion], songTarget)[0].id).toBe("close");
  });

  it("prefers word-by-word timing when two versions match the song equally well", () => {
    const wordSynced = songCandidate({
      id: "word",
      source: "netease",
      sourceName: "NetEase Cloud Music",
      wordTimed: true,
      lines: fullTimedLines().map((line, index) =>
        index === 0
          ? {
              ...line,
              words: [
                { text: "เนื้อเพลง", start: line.time!, end: line.time! + 2 },
                { text: `บรรทัดที่ ${index + 1}`, start: line.time! + 2, end: line.time! + 4 },
              ],
            }
          : line,
      ),
    });
    const lineSynced = songCandidate({ id: "line" });
    expect(rankLyricsCandidates([lineSynced, wordSynced], songTarget)[0].id).toBe("word");
  });

  it("drops a timed version whose lyrics run far past the end of the clip", () => {
    const runaway = songCandidate({ id: "runaway", lines: fullTimedLines(20, 170, 5) });
    const plausible = songCandidate({ id: "plausible" });
    expect(scoreLyricsCandidate(plausible, songTarget)).toBeGreaterThan(
      scoreLyricsCandidate(runaway, songTarget),
    );
    expect(rankLyricsCandidates([runaway, plausible], songTarget)[0].id).toBe("plausible");
  });

  it("ignores instrumental and empty results and keeps the server order on ties", () => {
    const instrumental = songCandidate({ id: "instrumental", instrumental: true, score: 1 });
    const empty = songCandidate({ id: "empty", lines: [] });
    const first = songCandidate({ id: "first" });
    const second = songCandidate({ id: "second" });
    const ranked = rankLyricsCandidates([instrumental, empty, first, second], songTarget);
    expect(ranked.map((item) => item.id)).toEqual(["first", "second"]);
  });
});
