/**
 * Lyrics lookup for the stage screen.
 *
 * The host server asks several public lyric catalogues in parallel, normalises
 * every hit to the same shape (timed LRC lines and/or plain text), and ranks
 * them against the song that is actually playing on stage. No API keys are
 * required and nothing is posted to the upstream services.
 *
 * Sources:
 *  - LRCLIB (https://lrclib.net) – synced + plain lyrics, strong Thai catalogue
 *  - NetEase Cloud Music public web API – line-synced LRC and word-synced YRC
 *  - lyrics.ovh – plain lyrics fallback for many international songs
 */

export const LYRICS_QUERY_MAX = 140;
export const LYRICS_TITLE_MAX = 200;
export const LYRICS_ARTIST_MAX = 120;

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_EMPTY_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
const REQUEST_TIMEOUT_MS = 7500;
const MAX_RESULTS = 12;
const MAX_LINES = 600;

const LRCLIB_UA = "JanpengKaraoke/1.0 (karaoke stage lyrics lookup)";
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

const THAI_PATTERN = /[\u0E00-\u0E7F]/;

/** @type {Map<string, {value: any, expiresAt: number}>} */
const cache = new Map();
/** @type {Map<string, Promise<any>>} */
const inflight = new Map();

export class LyricsError extends Error {
  constructor(code) {
    super(code);
    this.name = "LyricsError";
    this.code = code;
  }
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

function cleanInline(value, maxLength = 400) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function stripBrackets(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/\([^)]*\)|\[[^\]]*\]|【[^】]*】|（[^）]*）|「[^」]*」/g, " ");
}

/** Removes karaoke/MV/audio decorations so a YouTube title looks like a song name. */
export function stripDecorations(raw) {
  let text = stripBrackets(cleanInline(raw, 260));
  text = text
    .replace(
      /\b(?:karaoke|instrumental|backing\s*track|minus[\s-]*one|sing[\s-]*along|karafun|official\s*(?:music\s*)?video|official\s*audio|official|music\s*video|lyric\s*video|lyrics?|audio\s*only|visualizer|m\/v|mv|full\s*hd|hd|4k)\b/gi,
      " ",
    )
    .replace(/คาราโอเกะ|ลบเสียงร้อง|ตัดเสียงร้อง|เพลงเปล่า|เนื้อเพลง|คาราโอเกะเวอร์ชัน|เวอร์ชันคาราโอเกะ|卡拉\s*ok|卡拉ok|ktv/gi, " ");
  text = text.replace(/[|｜/／]+/g, " ");
  return text
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—|:·•]+|[\s\-–—|:·•]+$/g, "")
    .trim();
}

/** Cleans a channel/artist name such as "Bodyslam - Topic" or "MusicbugsOfficial". */
export function cleanArtistName(raw) {
  let text = stripBrackets(cleanInline(raw, 160));
  text = text
    .replace(/\s*-\s*topic\s*$/i, "")
    .replace(/\b(?:vevo|official|karaoke|topic)\b/gi, " ")
    .replace(/คาราโอเกะ/g, " ");
  // Handles glued suffixes like "MusicbugsOfficial" / "RickAstleyVEVO".
  text = text.replace(/(?:official|vevo)$/i, "");
  return text.replace(/\s+/g, " ").replace(/^[\s\-–—|:·•]+|[\s\-–—|:·•]+$/g, "").trim();
}

export function normalizeForMatch(raw) {
  return String(raw ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function compactText(raw) {
  return normalizeForMatch(raw).replace(/\s+/g, "");
}

function bigrams(text) {
  const out = [];
  for (let index = 0; index < text.length - 1; index += 1) out.push(text.slice(index, index + 2));
  return out;
}

function diceCoefficient(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const counts = new Map();
  for (const gram of bigrams(a)) counts.set(gram, (counts.get(gram) ?? 0) + 1);
  let overlap = 0;
  for (const gram of bigrams(b)) {
    const left = counts.get(gram) ?? 0;
    if (left > 0) {
      overlap += 1;
      counts.set(gram, left - 1);
    }
  }
  return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

/** 0..1 similarity that works for spaced English and unspaced Thai text. */
export function textSimilarity(a, b) {
  const left = normalizeForMatch(a);
  const right = normalizeForMatch(b);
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
    // A tiny fragment inside a long title (for example just the artist name)
    // should not look like a strong title match.
    return ratio < 0.5 ? 0.5 + 0.4 * ratio : 0.72 + 0.23 * ratio;
  }

  const leftTokens = new Set(left.split(" "));
  const rightTokens = new Set(right.split(" "));
  let shared = 0;
  for (const token of leftTokens) if (rightTokens.has(token)) shared += 1;
  const tokenContainment = shared / Math.min(leftTokens.size, rightTokens.size);

  const charDice = diceCoefficient(leftCompact, rightCompact);
  // Two multi-word strings with no word in common are very unlikely to be the
  // same song; raw character overlap (mostly vowels) overstates the match.
  const unrelatedWords = shared === 0 && (leftTokens.size > 1 || rightTokens.size > 1);
  const charScore = charDice * 0.94 * (unrelatedWords ? 0.55 : 1);
  return Math.min(1, Math.max(tokenContainment * 0.92, charScore));
}

const CREDIT_ROLE_PATTERN =
  /^(?:作词|作詞|作曲|编曲|編曲|制作人?|製作人?|監製|监制|总监制|總監製|出品人?|发行|發行|出版|版权|版權|录音|錄音|混音|母带|母帶|吉他|贝斯|貝斯|鼓|键盘|鍵盤|钢琴|鋼琴|弦乐|弦樂|和声|和聲|人声|人聲|伴唱|合唱|策划|策劃|企划|企劃|统筹|統籌|宣传|宣傳|艺人统筹|藝人統籌|Producer|Produced\s*by|Written\s*by|Lyrics?\s*by|Lyricist|Composer|Composed\s*by|Arranger|Arranged\s*by|Music\s*by|Mixed\s*by|Mix(?:ing)?(?:\s*by|\s*engineer)?|Mastered\s*by|Mastering(?:\s*engineer)?|Recorded\s*by|Recorded\s*at|Vocals?|Backing\s*Vocals|Guitar|Bass|Drums|Keyboards?|Piano|Strings|Publisher|Publishing|Copyright|Op|SP|คำร้อง|เนื้อร้อง|ทำนอง|เรียบเรียง|ผู้ประพันธ์|อำนวยการสร้าง|โปรดิวเซอร์|มิกซ์|มาสเตอร์ริง|สังกัด)\s*(?:[:：]|$)/i;

/** True for credit lines like "作词 : ..." or "Written by: ...". */
export function isCreditLine(text) {
  return CREDIT_ROLE_PATTERN.test(cleanInline(text, 200));
}

function isOpeningIdentityLine(text, trackName, artistName) {
  const line = compactText(text);
  const title = compactText(stripDecorations(trackName));
  const artist = compactText(cleanArtistName(artistName));
  if (line.length < 4 || title.length < 2 || artist.length < 2) return false;
  // Opening YRC rows often read "Song (Version) - Artist (...)" before the
  // first real lyric. Require both sides so a first verse equal to the song
  // title is kept.
  return line.includes(title) && line.includes(artist);
}

/* ------------------------------------------------------------------ */
/* LRC / YRC / plain lyric parsing                                     */
/* ------------------------------------------------------------------ */

const LRC_TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

function timeTagToSeconds(match) {
  const minutes = Number(match[1]) || 0;
  const seconds = Number(match[2]) || 0;
  const fraction = match[3] ? Number(`0.${match[3]}`) : 0;
  return Math.round((minutes * 60 + seconds + fraction) * 1000) / 1000;
}

function sortAndDedupeTimed(lines) {
  const sorted = [...lines].sort((a, b) => a.time - b.time);
  const out = [];
  const seen = new Set();
  for (const line of sorted) {
    if (!line.text || !Number.isFinite(line.time) || line.time < 0) continue;
    const key = `${line.time.toFixed(2)}|${line.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  return out.slice(0, MAX_LINES);
}

/** Parses standard LRC (`[mm:ss.xx] line`, including multiple tags per line). */
export function parseLrc(raw) {
  const lines = [];
  const source = String(raw ?? "").replace(/\r\n?/g, "\n");
  for (const row of source.split("\n")) {
    LRC_TIME_TAG.lastIndex = 0;
    const stamps = [];
    let match;
    while ((match = LRC_TIME_TAG.exec(row))) stamps.push(timeTagToSeconds(match));
    if (stamps.length === 0) continue;
    const text = cleanInline(
      row.replace(LRC_TIME_TAG, "").replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, ""),
      400,
    );
    if (!text || isCreditLine(text)) continue;
    for (const time of stamps) lines.push({ time, text });
  }
  return sortAndDedupeTimed(lines);
}

const YRC_LINE_PATTERN = /^\s*\[(\d+),(\d+)\](.*)$/;
const YRC_WORD_TAG = /\((\d+),(\d+),-?\d+\)/g;

/** Parses NetEase word-timed YRC lines into line + word spans. */
export function parseYrc(raw) {
  const lines = [];
  const source = String(raw ?? "").replace(/\r\n?/g, "\n");
  for (const row of source.split("\n")) {
    const lineMatch = row.match(YRC_LINE_PATTERN);
    if (!lineMatch) continue;
    const lineStart = Number(lineMatch[1]) / 1000;
    const content = lineMatch[3];
    if (!content) continue;

    const tags = [];
    YRC_WORD_TAG.lastIndex = 0;
    let tag;
    while ((tag = YRC_WORD_TAG.exec(content))) {
      tags.push({
        tagStart: tag.index,
        tagEnd: YRC_WORD_TAG.lastIndex,
        start: Number(tag[1]) / 1000,
        duration: Number(tag[2]) / 1000,
      });
    }
    if (tags.length === 0) continue;

    const words = [];
    for (let index = 0; index < tags.length; index += 1) {
      const current = tags[index];
      const next = tags[index + 1];
      const text = content.slice(current.tagEnd, next ? next.tagStart : content.length).replace(/[\r\n]+/g, " ");
      if (!text) continue;
      const start = Math.round(current.start * 1000) / 1000;
      const end = Math.round((current.start + Math.max(0.05, current.duration)) * 1000) / 1000;
      words.push({ text, start, end });
    }
    if (words.length === 0) continue;
    const text = cleanInline(words.map((word) => word.text).join(""), 400);
    if (!text || isCreditLine(text)) continue;
    lines.push({ time: lineStart, text, words });
  }
  return sortAndDedupeTimed(lines).map((line) => ({
    ...line,
    words: line.words?.length ? line.words : undefined,
  }));
}

/** Splits plain text into display lines, keeping single blank lines as stanza gaps. */
export function plainLyricsToLines(raw) {
  const source = String(raw ?? "").replace(/\r\n?/g, "\n");
  const out = [];
  let previousBlank = true;
  for (const row of source.split("\n")) {
    const text = cleanInline(row, 400);
    if (!text) {
      if (!previousBlank && out.length > 0) out.push({ time: null, text: "" });
      previousBlank = true;
      continue;
    }
    if (isCreditLine(text)) continue;
    out.push({ time: null, text });
    previousBlank = false;
  }
  while (out.length > 0 && out[out.length - 1].text === "") out.pop();
  return out.slice(0, MAX_LINES);
}

/** Drops credit/title rows from the opening seconds and normalises every line. */
export function finalizeTimedLines(lines, { trackName = "", artistName = "" } = {}) {
  const out = [];
  let leading = true;
  for (const line of [...lines].sort((a, b) => a.time - b.time)) {
    const text = cleanInline(line.text, 400);
    if (!text || isCreditLine(text)) continue;
    if (leading && line.time <= 15 && isOpeningIdentityLine(text, trackName, artistName)) continue;
    leading = false;
    const row = { time: Math.round(Number(line.time) * 1000) / 1000, text };
    if (Array.isArray(line.words) && line.words.length > 0) {
      // Word text keeps its trailing spaces ("Written ", "by"): they are needed
      // to render words in a line without gluing them together.
      const words = line.words
        .map((word) => {
          const rawText = String(word.text ?? "")
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
            .replace(/[\r\n\t]+/g, " ")
            .slice(0, 80);
          const text = rawText.trim() ? rawText : rawText ? " " : "";
          return {
            text,
            start: Math.round(Number(word.start) * 1000) / 1000,
            end: Math.round(Number(word.end) * 1000) / 1000,
          };
        })
        .filter((word) => word.text && Number.isFinite(word.start) && Number.isFinite(word.end));
      if (words.length > 0) row.words = words;
    }
    out.push(row);
  }
  return out.slice(0, MAX_LINES);
}

/* ------------------------------------------------------------------ */
/* Song hints + relevance ranking                                      */
/* ------------------------------------------------------------------ */

function splitTitleSegments(text) {
  return cleanInline(text, 200)
    .split(/\s+[-–—|｜]\s+|\s*[|｜]\s*/)
    .map((part) => stripDecorations(part))
    .filter((part) => part.length > 0);
}

function addHint(list, text, weight) {
  const value = cleanInline(text, 200);
  if (!value) return;
  const key = normalizeForMatch(value);
  if (!key) return;
  const existing = list.find((item) => item.key === key);
  if (existing) {
    existing.weight = Math.max(existing.weight, weight);
    return;
  }
  list.push({ key, text: value, weight });
}

/**
 * Turns a YouTube title/channel pair (or a manual search phrase) into clean
 * title/artist hints plus up to three source search queries.
 */
export function buildLyricsHints({ title = "", artist = "", durationSeconds = 0, query = "" } = {}) {
  void durationSeconds;
  const manual = Boolean(cleanInline(query, LYRICS_QUERY_MAX));
  const rawTitle = cleanInline(title, LYRICS_TITLE_MAX);
  const rawArtist = cleanInline(artist, LYRICS_ARTIST_MAX);
  const cleanedFull = stripDecorations(manual ? query : rawTitle);
  const channelClean = cleanArtistName(rawArtist);

  const segments = manual ? splitTitleSegments(query) : splitTitleSegments(rawTitle);
  const titleHints = [];
  const artistHints = [];
  const queries = [];

  const addQuery = (value) => {
    const q = cleanInline(value, LYRICS_QUERY_MAX);
    if (!q) return;
    const key = normalizeForMatch(q)
      .split(" ")
      .sort()
      .join(" ");
    if (queries.some((existing) => existing.key === key)) return;
    queries.push({ key, text: q });
  };

  let titleGuess = cleanedFull;
  const artistGuesses = [];

  if (manual) {
    addHint(titleHints, query, 1);
    addHint(titleHints, cleanedFull, 0.9);
    for (const segment of segments) addHint(titleHints, segment, 0.85);
    for (const segment of segments.slice(1)) addHint(artistHints, segment, 0.7);
    titleGuess = cleanedFull || cleanInline(query, LYRICS_QUERY_MAX);
    addQuery(query);
    for (const segment of segments) addQuery(`${segment} ${cleanedFull}`);
  } else {
    // Which " - " segment looks like the channel/artist?
    let channelSegmentIndex = -1;
    let bestChannelScore = 0;
    if (channelClean) {
      segments.forEach((segment, index) => {
        const score = textSimilarity(segment, channelClean);
        if (score > bestChannelScore) {
          bestChannelScore = score;
          channelSegmentIndex = index;
        }
      });
    }
    const channelIsArtist = channelSegmentIndex >= 0 && bestChannelScore >= 0.55;

    const primarySegments = [];
    const secondarySegments = [];

    if (segments.length >= 2) {
      if (channelIsArtist) {
        segments.forEach((segment, index) => {
          if (index === channelSegmentIndex) return;
          addHint(titleHints, segment, 1);
          primarySegments.push(segment);
        });
        addHint(artistHints, channelClean, 1);
        addHint(artistHints, segments[channelSegmentIndex], 1);
      } else {
        const first = segments[0];
        const second = segments[1];
        const firstIsThai = THAI_PATTERN.test(first);
        const secondIsThai = THAI_PATTERN.test(second);
        // Thai song + Latin artist uploads usually read "เพลง - ศิลปิน";
        // same-script titles without a matching channel are ambiguous.
        if (firstIsThai && !secondIsThai) {
          addHint(titleHints, first, 1);
          addHint(titleHints, second, 0.35);
          addHint(artistHints, second, 1);
          addHint(artistHints, first, 0.3);
        } else {
          addHint(titleHints, first, 1);
          addHint(titleHints, second, 0.78);
          addHint(artistHints, second, 1);
          addHint(artistHints, first, 0.7);
        }
        primarySegments.push(first, second);
        secondarySegments.push(first, second);
      }
    }

    if (cleanedFull) {
      addHint(titleHints, cleanedFull, 0.95);
      primarySegments.unshift(cleanedFull);
    }
    if (channelClean) addHint(artistHints, channelClean, 1);

    // Fallback title when no separator or both sides exist beyond the first two.
    for (const segment of segments.slice(2)) addHint(titleHints, segment, 0.7);

    if (channelIsArtist && segments[channelSegmentIndex]) {
      titleGuess =
        segments.find((_, index) => index !== channelSegmentIndex) ?? cleanedFull;
      artistGuesses.push(channelClean, segments[channelSegmentIndex]);
    } else if (segments.length >= 2) {
      titleGuess = segments[0];
      artistGuesses.push(segments[1], channelClean);
    } else {
      titleGuess = cleanedFull;
      if (channelClean) artistGuesses.push(channelClean);
    }

    addQuery(cleanedFull || titleGuess);
    if (titleGuess && channelClean) addQuery(`${titleGuess} ${channelClean}`);
    if (titleGuess && artistGuesses[0]) addQuery(`${titleGuess} ${artistGuesses[0]}`);
    if (titleGuess) addQuery(titleGuess);
  }

  const titleList = titleHints.length > 0 ? titleHints : [{ key: normalizeForMatch(cleanedFull), text: cleanedFull, weight: 1 }];
  const uniqueTitleGuesses = [...new Set([titleGuess, ...segments].filter(Boolean))];

  // Plain-only lyrics.ovh needs an "artist / track" URL pair. Skip Thai pairs:
  // the service has almost no Thai catalogue and would only add latency.
  const ovhPairs = [];
  if (!manual && titleGuess && artistGuesses.length > 0) {
    for (const guess of artistGuesses) {
      const artistName = cleanArtistName(guess);
      const titleName = stripDecorations(titleGuess);
      if (!artistName || !titleName) continue;
      if (THAI_PATTERN.test(artistName) || THAI_PATTERN.test(titleName)) continue;
      const key = `${artistName.toLowerCase()}|${titleName.toLowerCase()}`;
      if (ovhPairs.some((pair) => pair.key === key)) continue;
      ovhPairs.push({ key, artist: artistName, title: titleName });
    }
  }

  return {
    manual,
    queryText: manual ? cleanInline(query, LYRICS_QUERY_MAX) : "",
    targetText: cleanInline(`${rawTitle} ${rawArtist} ${manual ? query : ""}`, 360),
    queries: queries.slice(0, 3).map((item) => item.text),
    primaryQuery: queries[0]?.text ?? cleanedFull,
    titleHints: titleList,
    artistHints,
    titleGuesses: uniqueTitleGuesses,
    titleGuess,
    ovhPairs: ovhPairs.slice(0, 2),
  };
}

function scoreTitleCandidate(candidate, hints) {
  const candidateTitle = candidate.trackName ?? "";
  const candidateArtist = candidate.artistName ?? "";
  const cleanCandidate = stripDecorations(candidateTitle);
  const displayTitle = cleanCandidate || candidateTitle;
  let best = 0;
  for (const hint of hints.titleHints) {
    best = Math.max(best, hint.weight * textSimilarity(hint.text, candidateTitle));
    if (cleanCandidate && cleanCandidate !== candidateTitle) {
      best = Math.max(best, hint.weight * textSimilarity(hint.text, cleanCandidate));
    }
  }
  if (hints.queryText) {
    const composite = `${displayTitle} ${cleanArtistName(candidateArtist)}`.trim();
    best = Math.max(best, 0.97 * textSimilarity(hints.queryText, composite));
    best = Math.max(best, textSimilarity(hints.queryText, displayTitle));
  }
  return Math.min(1, best);
}

function scoreArtistCandidate(candidateArtist, hints) {
  if (hints.artistHints.length === 0) return 0.5;
  const cleanCandidate = cleanArtistName(candidateArtist);
  let best = 0;
  for (const hint of hints.artistHints) {
    best = Math.max(best, hint.weight * textSimilarity(hint.text, candidateArtist));
    if (cleanCandidate) best = Math.max(best, hint.weight * textSimilarity(hint.text, cleanCandidate));
  }
  return Math.min(1, best);
}

const ALT_VERSION_PATTERN =
  /\b(?:live|concert|acoustic|remix|cover|instrumental|version|slowed|reverb|nightcore|sped\s*up)\b|นั่งเล่น|คอนเสิร์ต|เวอร์ชัน|เวอร์ชั่น|บรรเลง|ดนตรีประกอบ/iu;

function scoreDuration(candidateDuration, targetDuration) {
  if (!candidateDuration || !targetDuration) return 0.5;
  const diff = Math.abs(candidateDuration - targetDuration);
  if (diff <= 4) return 1;
  if (diff >= 40) return 0;
  return 1 - (diff - 4) / 36;
}

function scoreCandidate(candidate, hints, targetDuration) {
  const titleScore = scoreTitleCandidate(candidate, hints);
  const artistScore = scoreArtistCandidate(candidate.artistName ?? "", hints);
  const durationScore = scoreDuration(candidate.durationSeconds ?? 0, targetDuration);
  const timingScore = candidate.timed ? 0.1 : 0.02;
  const wordScore = candidate.wordTimed ? 0.01 : 0;
  const rawTrack = candidate.trackName ?? "";
  const alternateVersion =
    ALT_VERSION_PATTERN.test(rawTrack) && !ALT_VERSION_PATTERN.test(hints.targetText ?? "");
  const versionPenalty = alternateVersion ? 0.035 : 0;
  const score =
    0.58 * titleScore + 0.2 * artistScore + 0.12 * durationScore + timingScore + wordScore - versionPenalty;
  return { score: Math.round(score * 1000) / 1000, titleScore, artistScore, durationScore };
}

/* ------------------------------------------------------------------ */
/* Upstream fetchers                                                   */
/* ------------------------------------------------------------------ */

async function fetchJson(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "accept": "application/json, text/plain, */*",
      "accept-language": "th-TH,th;q=0.9,en;q=0.8",
      ...(options.headers ?? {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "follow",
  });
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`);
    error.httpStatus = response.status;
    throw error;
  }
  return response.json();
}

async function fetchLrclib(hints) {
  const queries = hints.queries.slice(0, 3);
  const settled = await Promise.allSettled(
    queries.map((query) =>
      fetchJson(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`, {
        headers: { "user-agent": LRCLIB_UA },
      }),
    ),
  );
  const rows = [];
  let reachable = false;
  for (const result of settled) {
    if (result.status !== "fulfilled" || !Array.isArray(result.value)) continue;
    reachable = true;
    for (const row of result.value) rows.push(row);
  }
  if (!reachable) throw new Error("LRCLIB unavailable");

  const candidates = [];
  const seen = new Set();
  for (const row of rows.slice(0, 80)) {
    if (!row || typeof row !== "object") continue;
    const trackName = cleanInline(row.trackName, 160);
    const artistName = cleanInline(row.artistName, 120);
    if (!trackName || !artistName) continue;
    const identity = `${trackName.toLowerCase()}|${artistName.toLowerCase()}|${Math.round(Number(row.duration) || 0)}`;
    if (seen.has(identity)) continue;
    seen.add(identity);

    const identityInfo = { trackName, artistName };
    let lines = finalizeTimedLines(parseLrc(row.syncedLyrics), identityInfo);
    let timed = lines.length > 0;
    let wordTimed = false;
    if (!timed) {
      lines = plainLyricsToLines(row.plainLyrics);
      timed = false;
    }
    if (lines.length === 0) continue;

    candidates.push({
      id: `lrclib:${row.id ?? identity}`,
      source: "lrclib",
      sourceName: "LRCLIB",
      trackName,
      artistName,
      albumName: cleanInline(row.albumName, 160),
      durationSeconds: Math.max(0, Math.round(Number(row.duration) || 0)),
      instrumental: Boolean(row.instrumental),
      timed,
      wordTimed,
      lines,
    });
  }
  return candidates;
}

function neteaseHeaders() {
  return {
    "user-agent": BROWSER_UA,
    "referer": "https://music.163.com/",
    "cookie": "appver=2.0.2; os=pc",
  };
}

async function searchNeteaseOnce(query) {
  const url = `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(query)}&type=1&limit=8&offset=0&total=true`;
  const data = await fetchJson(url, { headers: neteaseHeaders() });
  const songs = data?.result?.songs ?? data?.songs ?? [];
  return Array.isArray(songs) ? songs : [];
}

async function fetchNeteaseLyrics(track) {
  const data = await fetchJson(
    `https://music.163.com/api/song/lyric?id=${encodeURIComponent(track.id)}&lv=1&kv=1&tv=-1&yv=1&ytv=1&ytl=1`,
    { headers: neteaseHeaders() },
  );
  const identity = { trackName: track.name, artistName: track.artist };
  const rawYrc = data?.yrc?.lyric ?? data?.yrc?.yrc ?? "";
  let lines = finalizeTimedLines(parseYrc(rawYrc), identity);
  let timed = lines.length > 0;
  let wordTimed = timed && lines.some((line) => line.words?.length);
  if (!timed) {
    lines = finalizeTimedLines(parseLrc(data?.lrc?.lyric), identity);
    timed = lines.length > 0;
    wordTimed = false;
  }
  if (lines.length === 0) return null;
  return { lines, timed, wordTimed };
}

async function fetchNetease(hints, targetDuration = 0) {
  const queries = hints.queries.slice(0, 2);
  const settled = await Promise.allSettled(queries.map((query) => searchNeteaseOnce(query)));
  const songs = [];
  const seen = new Set();
  let reachable = false;
  for (const result of settled) {
    if (result.status !== "fulfilled") continue;
    reachable = true;
    for (const song of result.value) {
      const id = song?.id;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      songs.push(song);
    }
  }
  if (!reachable) throw new Error("NetEase unavailable");

  const stubs = [];
  for (const song of songs.slice(0, 24)) {
    const name = cleanInline(song.name, 160);
    const artists = Array.isArray(song.ar) ? song.ar : Array.isArray(song.artists) ? song.artists : [];
    const artistName = cleanInline(artists.map((item) => item?.name).filter(Boolean).join(", "), 120);
    if (!name || !artistName) continue;
    const durationSeconds = Math.max(0, Math.round(Number(song.dt ?? song.duration ?? 0) / 1000));
    const albumName = cleanInline(song.al?.name ?? song.album?.name ?? "", 160);
    const base = { id: song.id, name, artistName, albumName, durationSeconds };
    // Rank with the real clip length here so the lyrics fetched below belong to
    // the closest recording (studio vs live/acoustic) before any text is downloaded.
    const preliminary = scoreCandidate(
      { trackName: name, artistName, durationSeconds, timed: false },
      hints,
      targetDuration,
    );
    if (preliminary.titleScore < 0.33) continue;
    base.relevance = preliminary.score;
    stubs.push(base);
  }
  stubs.sort((a, b) => b.relevance - a.relevance);
  const shortlist = stubs.slice(0, 3);

  const lyricsSettled = await Promise.allSettled(
    shortlist.map((stub) =>
      fetchNeteaseLyrics({
        id: stub.id,
        name: stub.name,
        artist: stub.artistName,
      }),
    ),
  );

  const candidates = [];
  lyricsSettled.forEach((result, index) => {
    if (result.status !== "fulfilled" || !result.value) return;
    const stub = shortlist[index];
    candidates.push({
      id: `netease:${stub.id}`,
      source: "netease",
      sourceName: "NetEase Cloud Music",
      trackName: stub.name,
      artistName: stub.artistName,
      albumName: stub.albumName,
      durationSeconds: stub.durationSeconds,
      instrumental: false,
      timed: result.value.timed,
      wordTimed: result.value.wordTimed,
      lines: result.value.lines,
    });
  });
  if (shortlist.length > 0 && candidates.length === 0) {
    // The search worked but no shortlisted song had usable lyrics.
    return [];
  }
  return candidates;
}

async function fetchLyricsOvh(hints) {
  if (hints.ovhPairs.length === 0) return [];
  const settled = await Promise.allSettled(
    hints.ovhPairs.map((pair) =>
      fetchJson(
        `https://api.lyrics.ovh/v1/${encodeURIComponent(pair.artist)}/${encodeURIComponent(pair.title)}`,
        { headers: { "user-agent": LRCLIB_UA } },
        5500,
      ),
    ),
  );
  let reachable = false;
  const candidates = [];
  const seen = new Set();
  settled.forEach((result, index) => {
    if (result.status === "rejected") {
      if (result.reason?.httpStatus === 404) reachable = true;
      return;
    }
    reachable = true;
    const pair = hints.ovhPairs[index];
    const lines = plainLyricsToLines(result.value?.lyrics);
    if (lines.length === 0) return;
    const signature = normalizeForMatch(lines.slice(0, 6).map((line) => line.text).join(" "));
    if (seen.has(signature)) return;
    seen.add(signature);
    candidates.push({
      id: `lyricsovh:${pair.key}`,
      source: "lyricsovh",
      sourceName: "lyrics.ovh",
      trackName: pair.title,
      artistName: pair.artist,
      albumName: "",
      durationSeconds: 0,
      instrumental: false,
      timed: false,
      wordTimed: false,
      lines,
    });
  });
  if (!reachable) throw new Error("lyrics.ovh unavailable");
  return candidates;
}

/* ------------------------------------------------------------------ */
/* Aggregator + cache                                                  */
/* ------------------------------------------------------------------ */

function clampDuration(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(24 * 60 * 60, Math.round(value));
}

function validText(raw, max) {
  return cleanInline(raw, max);
}

function remember(key, value, ttlMs) {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

async function performLookup(input, hints) {
  const targetDuration = clampDuration(input.durationSeconds);
  const tasks = [
    { id: "lrclib", run: () => fetchLrclib(hints) },
    { id: "netease", run: () => fetchNetease(hints, targetDuration) },
    { id: "lyricsovh", run: () => fetchLyricsOvh(hints) },
  ];
  const settled = await Promise.allSettled(tasks.map((task) => task.run()));

  const sources = [];
  const combined = [];
  settled.forEach((result, index) => {
    const id = tasks[index].id;
    if (result.status === "fulfilled") {
      sources.push({ id, ok: true, count: result.value.length });
      for (const candidate of result.value) combined.push(candidate);
    } else {
      sources.push({ id, ok: false, count: 0 });
    }
  });

  if (sources.every((source) => !source.ok)) {
    throw new LyricsError("LYRICS_UNAVAILABLE");
  }

  const scored = [];
  for (const candidate of combined) {
    if (candidate.instrumental) continue;
    if (!Array.isArray(candidate.lines) || candidate.lines.length === 0) continue;
    const metrics = scoreCandidate(candidate, hints, targetDuration);
    const minTitle = hints.manual ? 0.36 : 0.4;
    const minScore = hints.manual ? 0.52 : 0.55;
    if (metrics.titleScore < minTitle || metrics.score < minScore) continue;
    scored.push({
      ...candidate,
      score: metrics.score,
      match: {
        title: Math.round(metrics.titleScore * 100) / 100,
        artist: Math.round(metrics.artistScore * 100) / 100,
        duration: Math.round(metrics.durationScore * 100) / 100,
      },
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.timed !== b.timed) return a.timed ? -1 : 1;
    return Math.abs((a.durationSeconds ?? 0) - targetDuration) - Math.abs((b.durationSeconds ?? 0) - targetDuration);
  });

  // Drop near-identical duplicates from the same source/version bucket.
  const kept = [];
  const seen = new Set();
  for (const candidate of scored) {
    const bucket = `${candidate.source}|${normalizeForMatch(stripDecorations(candidate.trackName))}|${normalizeForMatch(cleanArtistName(candidate.artistName))}|${Math.round((candidate.durationSeconds ?? 0) / 5)}`;
    if (seen.has(bucket)) continue;
    seen.add(bucket);
    kept.push(candidate);
    if (kept.length >= MAX_RESULTS) break;
  }

  return {
    query: hints.primaryQuery,
    manual: hints.manual,
    durationSeconds: targetDuration,
    sources,
    results: kept,
  };
}

/**
 * Finds lyrics for a YouTube clip (title/artist/duration) or a manual query.
 * @param {{title?: string, artist?: string, durationSeconds?: number, query?: string}} input
 */
export async function lookupLyrics(input = {}) {
  const query = validText(input.query, LYRICS_QUERY_MAX);
  const manual = query.length > 0;
  const title = manual ? "" : validText(input.title, LYRICS_TITLE_MAX);
  const artist = manual ? "" : cleanInline(input.artist, LYRICS_ARTIST_MAX);
  const durationSeconds = clampDuration(input.durationSeconds);

  if (manual ? query.length < 2 : !title && !query) {
    throw new LyricsError("LYRICS_QUERY_INVALID");
  }
  if (!manual && !stripDecorations(title)) {
    throw new LyricsError("LYRICS_QUERY_INVALID");
  }

  const cacheKey = manual
    ? `q:${normalizeForMatch(query)}|${durationSeconds}`
    : `t:${normalizeForMatch(title)}|a:${normalizeForMatch(artist)}|d:${durationSeconds}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.value, cached: true };
  }
  const pending = inflight.get(cacheKey);
  if (pending) {
    const value = await pending;
    return { ...value, cached: true };
  }

  const hints = buildLyricsHints({
    title,
    artist,
    durationSeconds,
    query: manual ? query : "",
  });

  const task = (async () => {
    try {
      const value = await performLookup({ title, artist, durationSeconds, query: manual ? query : "" }, hints);
      // Songs that were not found may appear upstream later; retry soon
      // instead of hiding them for the full cache window.
      remember(cacheKey, value, value.results.length > 0 ? CACHE_TTL_MS : CACHE_EMPTY_TTL_MS);
      return value;
    } catch (error) {
      if (error instanceof LyricsError) throw error;
      throw new LyricsError("LYRICS_UNAVAILABLE");
    } finally {
      inflight.delete(cacheKey);
    }
  })();
  inflight.set(cacheKey, task);
  const value = await task;
  return { ...value, cached: false };
}

export function clearLyricsCache() {
  cache.clear();
  inflight.clear();
}
