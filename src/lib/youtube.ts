import type { VideoInfo } from "../db/types";

const ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

/** Accepts a bare 11-char id or a full YouTube URL (watch, youtu.be, shorts, live, embed). */
export function parseYouTubeId(input: string): string | null {
  const trimmed = (input ?? "").trim();
  if (!trimmed) return null;
  if (ID_PATTERN.test(trimmed)) return trimmed;

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] ?? "";
    return ID_PATTERN.test(id) ? id : null;
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") {
      const id = url.searchParams.get("v") ?? "";
      return ID_PATTERN.test(id) ? id : null;
    }
    const match = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/);
    return match ? match[1] : null;
  }
  return null;
}

export type LookupCode = "INVALID_LINK" | "VIDEO_UNAVAILABLE" | "METADATA_UNAVAILABLE";

export type LookupResult = { ok: true; video: VideoInfo } | { ok: false; code: LookupCode };

interface VideoStatusResponse {
  ok?: boolean;
  error?: string;
  videoId?: string;
  title?: string;
  artist?: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  status?: { license?: string; embeddable?: boolean };
}

/**
 * Asks our own server (`/api/yt-video-status`) for title, duration, license
 * and embeddability. No YouTube API key needed.
 */
export async function lookupVideoInfo(input: string): Promise<LookupResult> {
  const videoId = parseYouTubeId(input);
  if (!videoId) return { ok: false, code: "INVALID_LINK" };

  let response: Response;
  try {
    response = await fetch(`/api/yt-video-status?video_id=${encodeURIComponent(videoId)}`, {
      headers: { accept: "application/json" },
    });
  } catch {
    return { ok: false, code: "METADATA_UNAVAILABLE" };
  }

  if (response.status === 400) return { ok: false, code: "INVALID_LINK" };
  if (response.status === 404) return { ok: false, code: "VIDEO_UNAVAILABLE" };
  if (!response.ok) return { ok: false, code: "METADATA_UNAVAILABLE" };

  let data: VideoStatusResponse | null = null;
  try {
    data = (await response.json()) as VideoStatusResponse;
  } catch {
    return { ok: false, code: "METADATA_UNAVAILABLE" };
  }
  if (!data || data.ok === false) return { ok: false, code: "METADATA_UNAVAILABLE" };

  const title = typeof data.title === "string" && data.title.trim() ? data.title.trim() : videoId;
  const duration = Number(data.durationSeconds);
  return {
    ok: true,
    video: {
      youtubeVideoId: videoId,
      songTitle: title,
      artistName: typeof data.artist === "string" ? data.artist.trim() : "",
      thumbnailUrl:
        typeof data.thumbnailUrl === "string" && data.thumbnailUrl.startsWith("https://")
          ? data.thumbnailUrl
          : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      durationSeconds: Number.isFinite(duration) ? Math.max(0, Math.round(duration)) : 0,
      license: data.status?.license === "creativeCommon" ? "creativeCommon" : "youtube",
      embeddable: data.status?.embeddable !== false,
    },
  };
}
