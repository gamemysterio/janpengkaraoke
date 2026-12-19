export const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

const URL_HINT = /(?:youtube\.com|youtu\.be|youtube-nocookie\.com)/i;

/** Accepts a raw ID, full URL, protocol-less URL or share text containing a YouTube URL. */
export function extractYouTubeId(raw) {
  const text = String(raw ?? "")
    .trim()
    .replace(/^[<("'\[`]+|[>)"'\]`]+$/g, "")
    .trim();
  if (!text) return null;
  if (VIDEO_ID_PATTERN.test(text)) return text;

  const embedded = text.match(
    /(?:youtube\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/|embed\/|live\/|v\/|e\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i,
  );
  if (embedded && VIDEO_ID_PATTERN.test(embedded[1])) return embedded[1];

  const candidate = URL_HINT.test(text)
    ? (text.match(/https?:\/\/[^\s]+/i)?.[0] ?? text.replace(/^\/\//, "https://"))
    : text;
  if (!URL_HINT.test(candidate)) return null;

  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate) ? candidate : `https://${candidate}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] ?? "";
    return VIDEO_ID_PATTERN.test(id) ? id : null;
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const fromQuery = url.searchParams.get("v") ?? url.searchParams.get("vi") ?? "";
    if (VIDEO_ID_PATTERN.test(fromQuery)) return fromQuery;
    const match = url.pathname.match(/^\/(?:shorts|embed|live|v|e)\/([A-Za-z0-9_-]{11})/);
    return match ? match[1] : null;
  }
  return null;
}

export function canonicalYouTubeUrl(videoId) {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function formatDurationText(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
