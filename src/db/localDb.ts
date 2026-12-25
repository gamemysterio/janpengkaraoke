import { GROUP_COUNT } from "./schema";
import { createInitialState, DEFAULT_SETTINGS, normalizeSettings, VIDEO_ID_PATTERN } from "../queue/engine";
import { parseStageLyricsByGroup } from "../lib/lyricsDisplay";
import type {
  HostGroupRow,
  HostSettings,
  HostState,
  Language,
  QueueItemRow,
  QueueStatus,
  SearchMode,
  SystemLogRow,
} from "./types";
import { isoNow, randomId, randomToken } from "../lib/random";

export const HOST_STORAGE_KEY = "janpengkaraoke.host.v1";
export const GUEST_STORAGE_KEY = "janpengkaraoke.guest.v1";
export const LANGUAGE_STORAGE_KEY = "janpengkaraoke.lang";
export const SEARCH_HISTORY_STORAGE_KEY = "janpengkaraoke.searchHistory.v1";
export const LIBRARY_VERSION_MODE_STORAGE_KEY = "janpengkaraoke.guestLibraryAllVersions.v1";

const STATUSES: QueueStatus[] = ["pending", "approved", "playing", "completed", "rejected"];

type Dict = Record<string, unknown>;

function isDict(value: unknown): value is Dict {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function nullableStr(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(number)));
}

function parseGroup(raw: unknown, groupNumber: number): HostGroupRow {
  const row = isDict(raw) ? raw : {};
  return {
    groupNumber,
    qrToken: str(row.qrToken) || randomToken(12),
    currentClientId: nullableStr(row.currentClientId),
    currentClientName: nullableStr(row.currentClientName),
    isActive: bool(row.isActive, false),
    isEnabled: bool(row.isEnabled, true),
    lastConnectedAt: nullableStr(row.lastConnectedAt),
    lastPlayedAt: nullableStr(row.lastPlayedAt),
  };
}

function parseQueueItem(raw: unknown): QueueItemRow | null {
  if (!isDict(raw)) return null;
  const status = str(raw.status) as QueueStatus;
  if (!STATUSES.includes(status)) return null;
  const id = str(raw.id);
  const videoId = str(raw.youtubeVideoId);
  const groupNumber = Math.trunc(Number(raw.groupNumber));
  const songTitle = str(raw.songTitle).trim();
  if (!id || !songTitle || !VIDEO_ID_PATTERN.test(videoId) || groupNumber < 1 || groupNumber > GROUP_COUNT) {
    return null;
  }
  return {
    id,
    groupNumber,
    clientId: str(raw.clientId, "guest"),
    clientName: str(raw.clientName, "Guest"),
    youtubeVideoId: videoId,
    songTitle,
    artistName: str(raw.artistName),
    thumbnailUrl: str(raw.thumbnailUrl) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    durationSeconds: clampInt(raw.durationSeconds, 0, 0, 86_400),
    license: raw.license === "creativeCommon" ? "creativeCommon" : "youtube",
    embeddable: bool(raw.embeddable, true),
    status,
    order: Number.isFinite(Number(raw.order)) ? Math.trunc(Number(raw.order)) : -1,
    promotedAt: nullableStr(raw.promotedAt),
    startedAt: nullableStr(raw.startedAt),
    finishedAt: nullableStr(raw.finishedAt),
    requestedAt: str(raw.requestedAt) || isoNow(),
  };
}

function parseLog(raw: unknown): SystemLogRow | null {
  if (!isDict(raw)) return null;
  const id = Math.trunc(Number(raw.id));
  const message = str(raw.message);
  if (!Number.isFinite(id) || !message) return null;
  return {
    id,
    logType: str(raw.logType, "info"),
    message,
    createdAt: str(raw.createdAt) || isoNow(),
  };
}

/**
 * Validates and repairs a saved/imported snapshot. Returns null only when the
 * payload is not a JanpengKaraoke host backup at all.
 */
export function parseHostState(raw: unknown): HostState | null {
  if (!isDict(raw) || raw.version !== 1 || !isDict(raw.profile)) return null;
  const profileRaw = raw.profile;
  const publicId = str(profileRaw.publicId);
  const hostSecret = str(raw.hostSecret);
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(publicId) || hostSecret.length < 8) return null;
  if (!Array.isArray(raw.groups) || !Array.isArray(raw.queue)) return null;

  const rawGroups = raw.groups.filter(isDict);
  const groups = Array.from({ length: GROUP_COUNT }, (_, index) => {
    const groupNumber = index + 1;
    const match = rawGroups.find((row) => Number(row.groupNumber) === groupNumber);
    return parseGroup(match, groupNumber);
  });

  const queue = raw.queue.map(parseQueueItem).filter((item): item is QueueItemRow => item !== null);

  // Each group has its own stage: at most one "playing" song per group.
  const playingByGroup = new Map<number, QueueItemRow[]>();
  for (const item of queue) {
    if (item.status !== "playing") continue;
    const list = playingByGroup.get(item.groupNumber) ?? [];
    list.push(item);
    playingByGroup.set(item.groupNumber, list);
  }
  for (const list of playingByGroup.values()) {
    if (list.length <= 1) continue;
    list.sort((a, b) => Date.parse(b.startedAt ?? b.requestedAt) - Date.parse(a.startedAt ?? a.requestedAt));
    const keep = list[0].id;
    for (const item of list) {
      if (item.id !== keep) item.status = "completed";
    }
  }

  // Legacy rows saved before queue reordering get a stable order at the end.
  let maxOrder = 0;
  for (const item of queue) {
    if (item.order > maxOrder) maxOrder = item.order;
  }
  for (const status of ["pending", "approved"] as const) {
    const legacy = queue
      .filter((item) => item.status === status && item.order < 0)
      .sort((a, b) =>
        status === "approved"
          ? Date.parse(a.promotedAt ?? a.requestedAt) - Date.parse(b.promotedAt ?? b.requestedAt) ||
            Date.parse(a.requestedAt) - Date.parse(b.requestedAt)
          : Date.parse(a.requestedAt) - Date.parse(b.requestedAt),
      );
    for (const item of legacy) item.order = ++maxOrder;
  }
  for (const item of queue) {
    if (item.order < 0) item.order = 0;
  }

  const stamp = isoNow();
  const logs = Array.isArray(raw.logs)
    ? raw.logs.map(parseLog).filter((entry): entry is SystemLogRow => entry !== null)
    : [];

  return {
    version: 1,
    profile: {
      id: str(profileRaw.id) || randomId("host"),
      publicId,
      hostName: str(profileRaw.hostName).trim().slice(0, 40) || "JanpengKaraoke",
      relayChannelId: str(profileRaw.relayChannelId) || publicId,
      settings: normalizeSettings(
        isDict(profileRaw.settings) ? (profileRaw.settings as Partial<HostSettings>) : undefined,
        DEFAULT_SETTINGS,
      ),
      createdAt: str(profileRaw.createdAt) || stamp,
      updatedAt: str(profileRaw.updatedAt) || stamp,
    },
    hostSecret,
    groups,
    queue,
    logs,
    stageLyricsByGroup: parseStageLyricsByGroup(raw.stageLyricsByGroup),
  };
}

/** Returns the saved host snapshot, or null when nothing valid is stored. */
export function loadStoredHostState(): HostState | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(HOST_STORAGE_KEY);
    if (!raw) return null;
    return parseHostState(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function loadHostState(): HostState {
  return loadStoredHostState() ?? createInitialState();
}

/** Persists the snapshot; returns false when storage is full or blocked. */
export function saveHostState(state: HostState): boolean {
  try {
    if (typeof window === "undefined") return false;
    window.localStorage.setItem(HOST_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function serializeBackup(state: HostState): string {
  return JSON.stringify(state, null, 2);
}

export function parseBackup(text: string): HostState | null {
  try {
    return parseHostState(JSON.parse(text));
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Guest device identity + language                                    */
/* ------------------------------------------------------------------ */

export interface GuestIdentity {
  clientId: string;
  name: string;
}

export function loadGuestIdentity(): GuestIdentity {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isDict(parsed) && typeof parsed.clientId === "string" && typeof parsed.name === "string") {
          return { clientId: parsed.clientId, name: parsed.name };
        }
      }
    }
  } catch {
    /* storage blocked: fall through to an in-memory identity */
  }
  return { clientId: randomId("guest"), name: "" };
}

export function saveGuestIdentity(identity: GuestIdentity): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(identity));
    }
  } catch {
    /* ignore */
  }
}

export function loadLanguage(): Language {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (raw === "th" || raw === "en") return raw;
    }
  } catch {
    /* ignore */
  }
  return "th";
}

export function saveLanguage(language: Language): void {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/* Guest library version preference (off = karaoke, on = all versions) */
/* ------------------------------------------------------------------ */

export function loadLibraryAllVersions(): boolean {
  try {
    if (typeof window !== "undefined") {
      return window.localStorage.getItem(LIBRARY_VERSION_MODE_STORAGE_KEY) === "1";
    }
  } catch {
    /* storage blocked: keep the default karaoke-only mode */
  }
  return false;
}

export function saveLibraryAllVersions(allVersions: boolean): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LIBRARY_VERSION_MODE_STORAGE_KEY, allVersions ? "1" : "0");
    }
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/* Guest search history (per browser)                                  */
/* ------------------------------------------------------------------ */

export interface SearchHistoryEntry {
  query: string;
  mode: SearchMode;
}

export function loadSearchHistory(): SearchHistoryEntry[] {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const entries: SearchHistoryEntry[] = [];
          for (const item of parsed) {
            if (!isDict(item)) continue;
            const query = typeof item.query === "string" ? item.query.trim().slice(0, 80) : "";
            const mode: SearchMode = item.mode === "karaoke" ? "karaoke" : "normal";
            if (!query) continue;
            if (entries.some((entry) => entry.mode === mode && entry.query.toLowerCase() === query.toLowerCase())) continue;
            entries.push({ query, mode });
            if (entries.length >= 6) break;
          }
          return entries;
        }
      }
    }
  } catch {
    /* storage blocked: start with an empty history */
  }
  return [];
}

export function saveSearchHistory(entries: SearchHistoryEntry[]): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(0, 6)));
    }
  } catch {
    /* ignore */
  }
}
