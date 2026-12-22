import test from "node:test";
import assert from "node:assert/strict";
import {
  buildLyricsHints,
  clearLyricsCache,
  finalizeTimedLines,
  isCreditLine,
  lookupLyrics,
  LyricsError,
  parseLrc,
  parseYrc,
  plainLyricsToLines,
  stripDecorations,
  textSimilarity,
} from "../server/lyrics.mjs";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

test("lyrics parser: LRC timestamps, multiple tags, milliseconds and credits", () => {
  const lrc = [
    "[ar:Bodyslam]",
    "[00:00.000] 作词 : Someone",
    "[00:01.500] Produced by: Someone",
    "[00:25.25] รอนแรมมาเนิ่นนาน",
    "[00:28.500][00:31.250] กับทางที่โรยเอาไว้",
    "[00:28.500] กับทางที่โรยเอาไว้",
    "[00:32.9] ถูกแหลมคม",
    "[00:32.90] ถูกแหลมคม",
    "plain text without timing",
  ].join("\n");
  const parsed = parseLrc(lrc);
  assert.deepEqual(parsed, [
    { time: 25.25, text: "รอนแรมมาเนิ่นนาน" },
    { time: 28.5, text: "กับทางที่โรยเอาไว้" },
    { time: 31.25, text: "กับทางที่โรยเอาไว้" },
    { time: 32.9, text: "ถูกแหลมคม" },
  ]);
  assert.equal(isCreditLine("Written by：Someone"), true);
  assert.equal(isCreditLine("作曲 : Someone"), true);
  assert.equal(isCreditLine("人声 : Bodyslam"), true);
  assert.equal(isCreditLine("作詞：Someone"), true);
  assert.equal(isCreditLine("Produced by: Someone"), true);
  assert.equal(isCreditLine("รอนแรมมาเนิ่นนาน"), false);
  assert.deepEqual(parseLrc("no timed lines"), []);
});

test("lyrics parser: YRC word spans keep spaces, drop credits and opening title card", () => {
  const yrc = [
    "[0,1500](0,700,0)แสงสุดท้าย (700,300,0)- (1000,500,0)Bodyslam",
    "[1500,500](1500,500,0)Written (2000,200,0)by：Someone",
    "[25247,2135](25247,1653,0)รอนแรมมาเนิ่นนาน (26900,482,0)เพียงหนึ่งใจ",
    "[28859,1627](28859,1627,0)กับทางที่โรยเอาไว้",
  ].join("\n");
  const parsed = parseYrc(yrc);
  assert.equal(parsed.length, 3); // credit rows are dropped; the title card stays until finalize
  // Title card is removed when the song identity is known.
  const finalized = finalizeTimedLines(parseYrc(yrc), { trackName: "แสงสุดท้าย", artistName: "Bodyslam" });
  assert.equal(finalized.length, 2);
  assert.equal(finalized[0].time, 25.247);
  assert.equal(finalized[0].text, "รอนแรมมาเนิ่นนาน เพียงหนึ่งใจ");
  assert.deepEqual(finalized[0].words, [
    { text: "รอนแรมมาเนิ่นนาน ", start: 25.247, end: 26.9 },
    { text: "เพียงหนึ่งใจ", start: 26.9, end: 27.382 },
  ]);
  assert.equal(finalized[1].text, "กับทางที่โรยเอาไว้");
});

test("lyrics parser: opening line that is only the song title is kept", () => {
  const lines = finalizeTimedLines(
    [
      { time: 3, text: "Yellow" },
      { time: 7, text: "Look at the stars" },
    ],
    { trackName: "Coldplay - Yellow", artistName: "Coldplay" },
  );
  assert.equal(lines[0].text, "Yellow");
});

test("lyrics parser: plain lyrics preserve stanza gaps and drop credits", () => {
  const plain = "\n\nLook at the stars\nLook how they shine for you\n\n\nAnd everything you do\nProduced by: Someone\n\n";
  assert.deepEqual(plainLyricsToLines(plain), [
    { time: null, text: "Look at the stars" },
    { time: null, text: "Look how they shine for you" },
    { time: null, text: "" },
    { time: null, text: "And everything you do" },
  ]);
});

test("lyrics matching: Thai karaoke and English official titles become clean hints", () => {
  assert.equal(stripDecorations("คาราโอเกะ แสงสุดท้าย - bodyslam"), "แสงสุดท้าย - bodyslam");
  assert.equal(stripDecorations("Rick Astley - Never Gonna Give You Up (Official Video)"), "Rick Astley - Never Gonna Give You Up");

  const thai = buildLyricsHints({
    title: "คาราโอเกะ แสงสุดท้าย - bodyslam",
    artist: "GAN-Y",
    durationSeconds: 220,
  });
  assert.equal(thai.primaryQuery, "แสงสุดท้าย - bodyslam");
  assert.equal(thai.titleHints[0].text, "แสงสุดท้าย");
  assert.ok(thai.artistHints.some((hint) => hint.text.toLowerCase() === "bodyslam"));
  assert.ok(thai.queries.some((query) => query.includes("แสงสุดท้าย")));
  assert.equal(thai.ovhPairs.length, 0, "Thai songs skip the plain-only lyrics.ovh source");

  const english = buildLyricsHints({
    title: "Rick Astley - Never Gonna Give You Up (Official Video)",
    artist: "Rick Astley",
    durationSeconds: 213,
  });
  assert.equal(english.titleHints[0].text, "Never Gonna Give You Up");
  assert.ok(english.queries.includes("Never Gonna Give You Up"));
  assert.deepEqual(
    english.ovhPairs.map((pair) => `${pair.artist}|${pair.title}`),
    ["Rick Astley|Never Gonna Give You Up"],
  );
});

test("lyrics matching: similarity handles Thai without spaces and ignores tiny fragments", () => {
  assert.equal(textSimilarity("แสงสุดท้าย", "แสงสุดท้าย"), 1);
  assert.ok(textSimilarity("แสงสุดท้าย", "แสงสุดท้าย นั่งเล่น") > 0.8);
  assert.ok(textSimilarity("แสงสุดท้าย - bodyslam", "Bodyslam") < 0.7);
  assert.ok(textSimilarity("ra rm karaoke", "karaoke") < textSimilarity("Never Gonna Give You Up", "never gonna give you up"));
  assert.ok(textSimilarity("completely different", "another song entirely") < 0.3);
});

test("lyrics lookup: aggregates sources, prefers word-synced NetEase, caches the response", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    clearLyricsCache();
  });
  clearLyricsCache();

  const yrc = [
    "[0,1500](0,700,0)แสงสุดท้าย (700,300,0)- (1000,500,0)Bodyslam",
    "[1500,500](1500,500,0)Written (2000,200,0)by：Someone",
    "[25247,2135](25247,1653,0)รอนแรมมาเนิ่นนาน (26900,482,0)เพียงหนึ่งใจ",
    "[28859,1627](28859,1627,0)กับทางที่โรยเอาไว้",
  ].join("\n");
  let fetchCount = 0;

  globalThis.fetch = async (input) => {
    fetchCount += 1;
    const url = String(input);
    if (url.startsWith("https://lrclib.net/api/search")) {
      return jsonResponse([
        {
          id: 10,
          trackName: "แสงสุดท้าย",
          artistName: "Bodyslam",
          albumName: "คราม",
          duration: 284,
          instrumental: false,
          syncedLyrics: "[00:25.25] รอนแรมมาเนิ่นนาน\n[00:28.50] กับทางที่โรยเอาไว้\n[00:32.90] ถูกแหลมคม",
          plainLyrics: "รอนแรมมาเนิ่นนาน\nกับทางที่โรยเอาไว้",
        },
        {
          id: 11,
          trackName: "เพลงอื่นคนละเพลง",
          artistName: "Nobody",
          albumName: "",
          duration: 180,
          instrumental: false,
          syncedLyrics: "[00:01.00] something else",
          plainLyrics: "something else",
        },
      ]);
    }
    if (url.startsWith("https://music.163.com/api/cloudsearch/pc")) {
      return jsonResponse({
        result: {
          songs: [
            { id: 555, name: "แสงสุดท้าย", ar: [{ name: "Bodyslam" }], al: { name: "คราม" }, dt: 284000 },
            { id: 556, name: "เพลงอื่นคนละเพลง", ar: [{ name: "Nobody" }], al: { name: "" }, dt: 180000 },
          ],
        },
      });
    }
    if (url.startsWith("https://music.163.com/api/song/lyric")) {
      return jsonResponse({ yrc: { lyric: yrc }, lrc: { lyric: "[00:25.25] รอนแรมมาเนิ่นนาน" } });
    }
    throw new Error(`Unexpected fetch ${url}`);
  };

  const first = await lookupLyrics({
    title: "คาราโอเกะ แสงสุดท้าย - bodyslam",
    artist: "GAN-Y",
    durationSeconds: 284,
  });
  const top = first.results[0];
  assert.equal(first.cached, false);
  assert.equal(top.source, "netease");
  assert.equal(top.timed, true);
  assert.equal(top.wordTimed, true);
  assert.equal(top.trackName, "แสงสุดท้าย");
  assert.equal(top.durationSeconds, 284);
  assert.equal(top.lines[0].time, 25.247);
  assert.equal(top.lines[0].text, "รอนแรมมาเนิ่นนาน เพียงหนึ่งใจ");
  assert.equal(top.lines[0].words[0].text, "รอนแรมมาเนิ่นนาน ");
  assert.ok(first.results.some((item) => item.source === "lrclib" && item.timed));
  assert.ok(!first.results.some((item) => item.trackName === "เพลงอื่นคนละเพลง"));
  assert.ok(first.sources.some((source) => source.id === "netease" && source.ok && source.count >= 1));
  assert.ok(first.sources.some((source) => source.id === "lyricsovh" && source.ok && source.count === 0));

  const callsAfterFirst = fetchCount;
  const second = await lookupLyrics({
    title: "คาราโอเกะ แสงสุดท้าย - bodyslam",
    artist: "GAN-Y",
    durationSeconds: 284,
  });
  assert.equal(second.cached, true);
  assert.equal(second.results.length, first.results.length);
  assert.equal(fetchCount, callsAfterFirst);
});

test("lyrics lookup: plain fallback, manual query and total outage handling", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    clearLyricsCache();
  });
  clearLyricsCache();

  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.startsWith("https://lrclib.net/api/search")) {
      return jsonResponse([
        {
          id: 21,
          trackName: "Never Gonna Give You Up",
          artistName: "Rick Astley",
          albumName: "",
          duration: 212,
          instrumental: false,
          syncedLyrics: null,
          plainLyrics: "We're no strangers to love\nYou know the rules and so do I",
        },
      ]);
    }
    if (url.startsWith("https://music.163.com")) {
      return jsonResponse({ result: { songs: [] } });
    }
    if (url.startsWith("https://api.lyrics.ovh")) {
      return jsonResponse({ error: "No lyrics found" }, 404);
    }
    throw new Error(`Unexpected fetch ${url}`);
  };

  const plain = await lookupLyrics({ query: "Never Gonna Give You Up Rick Astley", durationSeconds: 213 });
  assert.equal(plain.manual, true);
  assert.equal(plain.results.length, 1);
  assert.equal(plain.results[0].timed, false);
  assert.equal(plain.results[0].lines[0].text, "We're no strangers to love");

  clearLyricsCache();
  globalThis.fetch = async () => {
    throw new Error("offline");
  };
  await assert.rejects(
    () => lookupLyrics({ title: "Never Gonna Give You Up", artist: "Rick Astley", durationSeconds: 213 }),
    (error) => error instanceof LyricsError && error.code === "LYRICS_UNAVAILABLE",
  );
});

test("lyrics lookup: NetEase shortlist prefers the recording with the closest duration", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    clearLyricsCache();
  });
  clearLyricsCache();

  const lyricRequests = [];
  // Same title/artist, different recordings: the long ones come first so an
  // order that ignored clip length would download the wrong lyrics.
  const versions = [
    { id: 501, duration: 330 },
    { id: 502, duration: 340 },
    { id: 503, duration: 331 },
    { id: 504, duration: 200 },
    { id: 505, duration: 201 },
    { id: 506, duration: 202 },
  ];
  const lrc = Array.from({ length: 24 }, (_, index) => {
    const seconds = 12 + index * 7;
    const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
    const ss = String(seconds % 60).padStart(2, "0");
    return `[${mm}:${ss}.00] Same song lyric line ${index + 1}`;
  }).join("\n");

  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.startsWith("https://lrclib.net/api/search")) return jsonResponse([]);
    if (url.startsWith("https://music.163.com/api/cloudsearch/pc")) {
      return jsonResponse({
        result: {
          songs: versions.map((version) => ({
            id: version.id,
            name: "Same Song",
            ar: [{ name: "Artist" }],
            al: { name: "" },
            dt: version.duration * 1000,
          })),
        },
      });
    }
    if (url.startsWith("https://music.163.com/api/song/lyric")) {
      lyricRequests.push(Number(new URL(url).searchParams.get("id")));
      return jsonResponse({ lrc: { lyric: lrc }, yrc: { lyric: "" } });
    }
    if (url.startsWith("https://api.lyrics.ovh")) {
      return jsonResponse({ error: "No lyrics found" }, 404);
    }
    throw new Error(`Unexpected fetch ${url}`);
  };

  const result = await lookupLyrics({ title: "Same Song", artist: "Artist", durationSeconds: 200 });
  assert.deepEqual(
    [...lyricRequests].sort((a, b) => a - b),
    [504, 505, 506],
    "only the three closest recordings should have their lyrics fetched",
  );
  assert.ok(result.results.length >= 1);
  assert.equal(result.results[0].source, "netease");
  assert.equal(result.results[0].durationSeconds, 200);
  assert.equal(result.results[0].timed, true);
});
