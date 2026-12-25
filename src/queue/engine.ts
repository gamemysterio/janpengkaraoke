import { isoNow, randomId, randomToken } from "../lib/random";
import { GROUP_COUNT } from "../db/schema";
import type {
  HostSettings,
  HostState,
  PresenceGuest,
  PublicSnapshot,
  QueueItemRow,
  RequestInput,
  VideoInfo,
} from "../db/types";

export const DEFAULT_SETTINGS: HostSettings = {
  dedupeMinutes: 60,
  maxDurationMinutes: 0,
  maxQueuePerGroup: 0,
  notifyBeforeEndSec: 30,
  autoApproveRequests: true,
  allowCopyrightedVideos: true,
};

export const LOG_LIMIT = 200;
export const HISTORY_LIMIT = 150;
export const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

export type RejectReason =
  | "GROUP_NOT_FOUND"
  | "GROUP_DISABLED"
  | "INVALID_QR"
  | "BAD_VIDEO"
  | "DUPLICATE"
  | "QUEUE_FULL"
  | "DURATION_TOO_LONG"
  | "COPYRIGHT_BLOCKED"
  | "NOT_EMBEDDABLE"
  | "ITEM_NOT_FOUND"
  | "ITEM_NOT_EDITABLE";

export type RejectParams = Record<string, string | number>;

export type RequestResult =
  | { ok: true; state: HostState; item: QueueItemRow }
  | { ok: false; state: HostState; reason: RejectReason; params: RejectParams };

/* ------------------------------------------------------------------ */
/* Creation & settings                                                 */
/* ------------------------------------------------------------------ */

export function createInitialState(now: number = Date.now(), hostName = "JanpengKaraoke"): HostState {
  const stamp = isoNow(now);
  const publicId = `jp_${randomToken(10)}`;
  return {
    version: 1,
    profile: {
      id: randomId("host"),
      publicId,
      hostName: hostName.trim() || "JanpengKaraoke",
      relayChannelId: publicId,
      settings: { ...DEFAULT_SETTINGS },
      createdAt: stamp,
      updatedAt: stamp,
    },
    hostSecret: randomToken(32),
    groups: Array.from({ length: GROUP_COUNT }, (_, index) => ({
      groupNumber: index + 1,
      qrToken: randomToken(12),
      currentClientId: null,
      currentClientName: null,
      isActive: false,
      isEnabled: true,
      lastConnectedAt: null,
      lastPlayedAt: null,
    })),
    queue: [],
    stageLyricsByGroup: {},
    logs: [
      {
        id: 1,
        logType: "host_created",
        message: `Host "${hostName.trim() || "JanpengKaraoke"}" created on this device`,
        createdAt: stamp,
      },
    ],
  };
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(number)));
}

export function normalizeSettings(input?: Partial<HostSettings> | null, base: HostSettings = DEFAULT_SETTINGS): HostSettings {
  const source = input ?? {};
  return {
    dedupeMinutes: clampInt(source.dedupeMinutes, base.dedupeMinutes, 0, 1440),
    maxDurationMinutes: clampInt(source.maxDurationMinutes, base.maxDurationMinutes, 0, 180),
    maxQueuePerGroup: clampInt(source.maxQueuePerGroup, base.maxQueuePerGroup, 0, 100),
    notifyBeforeEndSec: clampInt(source.notifyBeforeEndSec, base.notifyBeforeEndSec, 0, 300),
    autoApproveRequests:
      typeof source.autoApproveRequests === "boolean" ? source.autoApproveRequests : base.autoApproveRequests,
    allowCopyrightedVideos:
      typeof source.allowCopyrightedVideos === "boolean"
        ? source.allowCopyrightedVideos
        : base.allowCopyrightedVideos,
  };
}

/* ------------------------------------------------------------------ */
/* Internal helpers                                                    */
/* ------------------------------------------------------------------ */

function nextLogId(state: HostState): number {
  return state.logs.reduce((max, entry) => Math.max(max, entry.id), 0) + 1;
}

function logEvents(state: HostState, entries: Array<{ logType: string; message: string }>, now: number): HostState {
  if (entries.length === 0) return state;
  const stamp = isoNow(now);
  let id = nextLogId(state);
  const added = entries.map((entry) => ({
    id: id++,
    logType: entry.logType,
    message: entry.message,
    createdAt: stamp,
  }));
  return {
    ...state,
    profile: { ...state.profile, updatedAt: stamp },
    logs: [...state.logs, ...added].slice(-LOG_LIMIT),
  };
}

function logEvent(state: HostState, logType: string, message: string, now: number): HostState {
  return logEvents(state, [{ logType, message }], now);
}

/** Keeps every active song and only the newest HISTORY_LIMIT finished ones. */
export function trimQueue(queue: QueueItemRow[]): QueueItemRow[] {
  const finished = queue.filter((item) => item.status === "completed" || item.status === "rejected");
  if (finished.length <= HISTORY_LIMIT) return queue;
  finished.sort((a, b) => Date.parse(b.finishedAt ?? b.requestedAt) - Date.parse(a.finishedAt ?? a.requestedAt));
  const keep = new Set(finished.slice(0, HISTORY_LIMIT).map((item) => item.id));
  return queue.filter((item) => (item.status === "completed" || item.status === "rejected" ? keep.has(item.id) : true));
}

/* ------------------------------------------------------------------ */
/* Selectors                                                           */
/* ------------------------------------------------------------------ */

const byRequestedAt = (a: QueueItemRow, b: QueueItemRow): number =>
  Date.parse(a.requestedAt) - Date.parse(b.requestedAt) || a.id.localeCompare(b.id);

/** Manual order first, then request time for legacy rows without an order. */
const byQueueOrder = (a: QueueItemRow, b: QueueItemRow): number => {
  const ao = Number.isFinite(a.order) ? a.order : Number.MAX_SAFE_INTEGER;
  const bo = Number.isFinite(b.order) ? b.order : Number.MAX_SAFE_INTEGER;
  return ao - bo || byRequestedAt(a, b);
};

function maxOrder(queue: QueueItemRow[]): number {
  let max = 0;
  for (const item of queue) {
    if (Number.isFinite(item.order) && item.order > max) max = item.order;
  }
  return max;
}

function nextOrder(queue: QueueItemRow[]): number {
  return maxOrder(queue) + 1;
}

function scoped(queue: QueueItemRow[], groupNumber?: number): QueueItemRow[] {
  return groupNumber === undefined ? queue : queue.filter((item) => item.groupNumber === groupNumber);
}

export function pendingItems(queue: QueueItemRow[], groupNumber?: number): QueueItemRow[] {
  return scoped(queue, groupNumber)
    .filter((item) => item.status === "pending")
    .sort(byQueueOrder);
}

export function approvedItems(queue: QueueItemRow[], groupNumber?: number): QueueItemRow[] {
  return scoped(queue, groupNumber)
    .filter((item) => item.status === "approved")
    .sort(byQueueOrder);
}

export function playingItem(queue: QueueItemRow[], groupNumber?: number): QueueItemRow | null {
  const list = scoped(queue, groupNumber).filter((item) => item.status === "playing");
  if (list.length <= 1) return list[0] ?? null;
  return list.sort((a, b) => Date.parse(b.startedAt ?? b.requestedAt) - Date.parse(a.startedAt ?? a.requestedAt))[0];
}

export function playingItemsByGroup(queue: QueueItemRow[]): Record<number, QueueItemRow | null> {
  const map: Record<number, QueueItemRow | null> = {};
  for (const item of queue) {
    if (item.status === "playing" && !map[item.groupNumber]) map[item.groupNumber] = item;
  }
  return map;
}

export function historyItems(queue: QueueItemRow[], groupNumber?: number): QueueItemRow[] {
  return scoped(queue, groupNumber)
    .filter((item) => item.status === "completed" || item.status === "rejected")
    .sort((a, b) => Date.parse(b.finishedAt ?? b.requestedAt) - Date.parse(a.finishedAt ?? a.requestedAt));
}

export function activeItems(queue: QueueItemRow[], groupNumber?: number): QueueItemRow[] {
  return scoped(queue, groupNumber).filter(
    (item) => item.status === "playing" || item.status === "approved" || item.status === "pending",
  );
}

/** Active songs of one group in stage order: playing first, then approved, then pending. */
export function groupActiveItems(queue: QueueItemRow[], groupNumber: number): QueueItemRow[] {
  const items = activeItems(queue, groupNumber);
  const rank = (status: QueueItemRow["status"]): number => (status === "playing" ? 0 : status === "approved" ? 1 : 2);
  return items.sort((a, b) => {
    if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
    return byQueueOrder(a, b);
  });
}

export function groupCounts(queue: QueueItemRow[]): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const item of activeItems(queue)) {
    counts[item.groupNumber] = (counts[item.groupNumber] ?? 0) + 1;
  }
  return counts;
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

type Validation = { ok: true } | { ok: false; reason: RejectReason; params: RejectParams };

export function validateRequest(state: HostState, input: RequestInput, now: number = Date.now()): Validation {
  const group = state.groups.find((row) => row.groupNumber === input.groupNumber);
  if (!group) return { ok: false, reason: "GROUP_NOT_FOUND", params: {} };
  if (!group.isEnabled) return { ok: false, reason: "GROUP_DISABLED", params: { group: group.groupNumber } };
  if (input.qrToken !== undefined && input.qrToken !== group.qrToken) {
    return { ok: false, reason: "INVALID_QR", params: {} };
  }

  const video = input.video;
  if (!video || !VIDEO_ID_PATTERN.test(video.youtubeVideoId) || !video.songTitle?.trim()) {
    return { ok: false, reason: "BAD_VIDEO", params: {} };
  }
  if (!video.embeddable) return { ok: false, reason: "NOT_EMBEDDABLE", params: {} };

  const settings = state.profile.settings;

  if (!settings.allowCopyrightedVideos && video.license !== "creativeCommon") {
    return { ok: false, reason: "COPYRIGHT_BLOCKED", params: {} };
  }

  const windowStart = now - settings.dedupeMinutes * 60_000;
  const duplicate = state.queue.some((item) => {
    if (item.groupNumber !== input.groupNumber || item.youtubeVideoId !== video.youtubeVideoId) return false;
    if (item.status === "pending" || item.status === "approved" || item.status === "playing") return true;
    if (settings.dedupeMinutes > 0 && item.status === "completed" && item.finishedAt) {
      return Date.parse(item.finishedAt) >= windowStart;
    }
    return false;
  });
  if (duplicate) return { ok: false, reason: "DUPLICATE", params: { minutes: settings.dedupeMinutes } };

  if (settings.maxDurationMinutes > 0 && video.durationSeconds > settings.maxDurationMinutes * 60) {
    return {
      ok: false,
      reason: "DURATION_TOO_LONG",
      params: { minutes: settings.maxDurationMinutes, seconds: video.durationSeconds },
    };
  }

  if (settings.maxQueuePerGroup > 0) {
    const activeInGroup = state.queue.filter(
      (item) =>
        item.groupNumber === input.groupNumber &&
        (item.status === "pending" || item.status === "approved" || item.status === "playing"),
    ).length;
    if (activeInGroup >= settings.maxQueuePerGroup) {
      return { ok: false, reason: "QUEUE_FULL", params: { max: settings.maxQueuePerGroup } };
    }
  }

  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Queue actions (all pure, return a new HostState)                    */
/* ------------------------------------------------------------------ */

function cleanVideo(video: VideoInfo): VideoInfo {
  const id = String(video.youtubeVideoId ?? "").trim();
  const duration = Number(video.durationSeconds);
  return {
    youtubeVideoId: id,
    songTitle: String(video.songTitle ?? "").trim().slice(0, 140),
    artistName: String(video.artistName ?? "").trim().slice(0, 80),
    thumbnailUrl:
      typeof video.thumbnailUrl === "string" && /^https:\/\//.test(video.thumbnailUrl)
        ? video.thumbnailUrl.slice(0, 300)
        : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    durationSeconds: Number.isFinite(duration) ? Math.min(86_400, Math.max(0, Math.round(duration))) : 0,
    license: video.license === "creativeCommon" ? "creativeCommon" : "youtube",
    embeddable: video.embeddable !== false,
  };
}

export function requestSong(state: HostState, rawInput: RequestInput, now: number = Date.now()): RequestResult {
  const clientId = String(rawInput.clientId ?? "").trim().slice(0, 64) || "guest";
  const clientName = String(rawInput.clientName ?? "").trim().slice(0, 32) || "Guest";
  const input: RequestInput = {
    groupNumber: Math.trunc(Number(rawInput.groupNumber)),
    clientId,
    clientName,
    video: cleanVideo(rawInput.video ?? ({} as VideoInfo)),
    qrToken: rawInput.qrToken,
  };

  const check = validateRequest(state, input, now);
  if (!check.ok) {
    const next = logEvents(
      state,
      [
        {
          logType: "request_rejected",
          message: `Rejected "${input.video.songTitle || input.video.youtubeVideoId}" from group ${input.groupNumber}: ${check.reason}`,
        },
      ],
      now,
    );
    return { ok: false, state: next, reason: check.reason, params: check.params };
  }

  const stamp = isoNow(now);
  const auto = state.profile.settings.autoApproveRequests;
  const item: QueueItemRow = {
    id: randomId("q"),
    groupNumber: input.groupNumber,
    clientId,
    clientName,
    ...input.video,
    status: auto ? "approved" : "pending",
    order: nextOrder(state.queue),
    promotedAt: auto ? stamp : null,
    startedAt: null,
    finishedAt: null,
    requestedAt: stamp,
  };
  const nextState = logEvent(
    { ...state, queue: trimQueue([...state.queue, item]) },
    "request_received",
    `Group ${input.groupNumber} (${clientName}) requested "${item.songTitle}" [${item.status}]`,
    now,
  );
  return { ok: true, state: nextState, item };
}

export function approveItem(state: HostState, id: string, now: number = Date.now()): HostState {
  const item = state.queue.find((row) => row.id === id);
  if (!item || item.status !== "pending") return state;
  const stamp = isoNow(now);
  const queue = state.queue.map((row) =>
    row.id === id ? { ...row, status: "approved" as const, order: nextOrder(state.queue), promotedAt: stamp } : row,
  );
  return logEvent({ ...state, queue }, "song_approved", `Approved "${item.songTitle}" (group ${item.groupNumber})`, now);
}

export function rejectItem(state: HostState, id: string, now: number = Date.now()): HostState {
  const item = state.queue.find((row) => row.id === id);
  if (!item || (item.status !== "pending" && item.status !== "approved")) return state;
  const stamp = isoNow(now);
  const queue = trimQueue(
    state.queue.map((row) => (row.id === id ? { ...row, status: "rejected" as const, finishedAt: stamp } : row)),
  );
  return logEvent({ ...state, queue }, "song_rejected", `Rejected "${item.songTitle}" (group ${item.groupNumber})`, now);
}

/** Finishes the song playing on this group's stage and starts the target (approved or pending). */
export function playItem(state: HostState, id: string, now: number = Date.now()): HostState {
  const target = state.queue.find((row) => row.id === id);
  if (!target || (target.status !== "approved" && target.status !== "pending")) return state;
  const current = playingItem(state.queue, target.groupNumber);
  if (current && current.id === target.id) return state;

  const stamp = isoNow(now);
  const logs: Array<{ logType: string; message: string }> = [];
  if (current) logs.push({ logType: "song_completed", message: `Completed "${current.songTitle}"` });

  const queue = state.queue.map((row) => {
    if (current && row.id === current.id) return { ...row, status: "completed" as const, finishedAt: stamp };
    if (row.id === target.id) {
      return {
        ...row,
        status: "playing" as const,
        startedAt: stamp,
        finishedAt: null,
        promotedAt: row.promotedAt ?? stamp,
      };
    }
    return row;
  });
  const groups = state.groups.map((group) =>
    group.groupNumber === target.groupNumber ? { ...group, lastPlayedAt: stamp } : group,
  );
  logs.push({
    logType: "song_played",
    message: `Playing "${target.songTitle}" for group ${target.groupNumber} (${target.clientName})`,
  });
  return logEvents({ ...state, queue, groups }, logs, now);
}

/**
 * Ends the current song (natural end or skip) and automatically starts the
 * next approved song in queue order. With nothing playing it simply starts the
 * next approved song, if any.
 */
export function advanceQueue(
  state: HostState,
  reason: "ended" | "skipped" | "manual" = "ended",
  now: number = Date.now(),
  groupNumber?: number,
): HostState {
  const stamp = isoNow(now);
  const current = playingItem(state.queue, groupNumber);
  if (!current) {
    if (reason === "manual") return playNextApproved(state, now, groupNumber);
    return state;
  }
  const targetGroup = groupNumber ?? current.groupNumber;

  const logs: Array<{ logType: string; message: string }> = [
    {
      logType: reason === "ended" ? "song_completed" : "song_skipped",
      message: `${reason === "ended" ? "Completed" : "Skipped"} "${current.songTitle}"`,
    },
  ];
  let queue = state.queue.map((row) =>
    row.id === current.id ? { ...row, status: "completed" as const, finishedAt: stamp } : row,
  );
  let groups = state.groups;
  const next = approvedItems(queue, targetGroup)[0];
  if (next) {
    queue = queue.map((row) =>
      row.id === next.id ? { ...row, status: "playing" as const, startedAt: stamp, finishedAt: null } : row,
    );
    groups = groups.map((group) =>
      group.groupNumber === next.groupNumber ? { ...group, lastPlayedAt: stamp } : group,
    );
    logs.push({
      logType: "song_played",
      message: `Playing "${next.songTitle}" for group ${next.groupNumber} (${next.clientName})`,
    });
  }
  return logEvents({ ...state, queue: trimQueue(queue), groups }, logs, now);
}

export function playNextApproved(state: HostState, now: number = Date.now(), groupNumber?: number): HostState {
  if (playingItem(state.queue, groupNumber)) return state;
  const next = approvedItems(state.queue, groupNumber)[0];
  if (!next) return state;
  return playItem(state, next.id, now);
}

/**
 * Sends a stage back to the song that finished most recently on that group.
 * The current song is completed first. Returns the same state when the group
 * has no completed song to go back to.
 */
export function replayPreviousSong(
  state: HostState,
  groupNumber: number,
  now: number = Date.now(),
): HostState {
  const current = playingItem(state.queue, groupNumber);
  // historyItems is newest-first, so the most recently finished song is first.
  const completed = historyItems(state.queue, groupNumber).filter((row) => row.status === "completed");
  const previous = completed[0];
  if (!previous) return state;

  const stamp = isoNow(now);
  const logs: Array<{ logType: string; message: string }> = [];
  const queue = state.queue.map((row) => {
    if (current && row.id === current.id) {
      logs.push({ logType: "song_completed", message: `Completed "${current.songTitle}"` });
      return { ...row, status: "completed" as const, finishedAt: stamp };
    }
    if (row.id === previous.id) {
      return { ...row, status: "playing" as const, startedAt: stamp, finishedAt: null };
    }
    return row;
  });
  logs.push({
    logType: "song_played",
    message: `Replayed "${previous.songTitle}" for group ${groupNumber} (${previous.clientName})`,
  });
  const groups = state.groups.map((group) =>
    group.groupNumber === groupNumber ? { ...group, lastPlayedAt: stamp } : group,
  );
  return logEvents({ ...state, queue, groups }, logs, now);
}

/**
 * Starts the first approved song on one stage when that stage is idle.
 * Used after a request is auto-approved or the host approves a pending song,
 * so the first song in an empty queue begins playing without an extra tap.
 */
export function autoStartIdleStage(state: HostState, groupNumber: number, now: number = Date.now()): HostState {
  return playNextApproved(state, now, groupNumber);
}

/**
 * Applies the same empty-stage autoplay rule to every one of the 10 stages.
 * Stages that already have a playing song are left untouched.
 */
export function autoStartIdleStages(state: HostState, now: number = Date.now()): HostState {
  let next = state;
  for (const group of state.groups) {
    next = autoStartIdleStage(next, group.groupNumber, now);
  }
  return next;
}

/* ------------------------------------------------------------------ */
/* Queue reordering (per group + status)                               */
/* ------------------------------------------------------------------ */

function applyGroupOrder(
  state: HostState,
  groupNumber: number,
  status: "pending" | "approved",
  orderedIds: string[],
  now: number,
): HostState {
  const siblings = state.queue
    .filter((row) => row.groupNumber === groupNumber && row.status === status)
    .sort(byQueueOrder);
  if (siblings.length < 2) return state;
  const byId = new Map(siblings.map((row) => [row.id, row]));
  const normalized: QueueItemRow[] = [];
  for (const id of orderedIds) {
    const row = byId.get(id);
    if (row) {
      normalized.push(row);
      byId.delete(id);
    }
  }
  for (const row of siblings) {
    if (byId.has(row.id)) normalized.push(row);
  }
  const unchanged = normalized.every((row, index) => row.id === siblings[index].id);
  if (unchanged) return state;

  const start = maxOrder(state.queue) + 1;
  const orderById = new Map(normalized.map((row, index) => [row.id, start + index]));
  const queue = state.queue.map((row) =>
    orderById.has(row.id) ? { ...row, order: orderById.get(row.id)! } : row,
  );
  const moved = normalized.findIndex((row, index) => row.id !== siblings[index].id);
  return logEvent(
    { ...state, queue },
    "queue_reordered",
    `Reordered ${status} queue for group ${groupNumber} (${normalized[moved]?.songTitle ?? "item"})`,
    now,
  );
}

/** Moves a pending/approved song one slot up or down inside its group's queue. */
export function moveQueueItem(
  state: HostState,
  id: string,
  direction: "up" | "down",
  now: number = Date.now(),
): HostState {
  const item = state.queue.find((row) => row.id === id);
  if (!item || (item.status !== "pending" && item.status !== "approved")) return state;
  const siblings = state.queue
    .filter((row) => row.groupNumber === item.groupNumber && row.status === item.status)
    .sort(byQueueOrder);
  const index = siblings.findIndex((row) => row.id === id);
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= siblings.length) return state;
  const ids = siblings.map((row) => row.id);
  [ids[index], ids[target]] = [ids[target], ids[index]];
  return applyGroupOrder(state, item.groupNumber, item.status as "pending" | "approved", ids, now);
}

/** Applies a full drag-and-drop order for one group's pending or approved queue. */
export function reorderQueueGroup(
  state: HostState,
  groupNumber: number,
  status: "pending" | "approved",
  orderedIds: string[],
  now: number = Date.now(),
): HostState {
  return applyGroupOrder(state, groupNumber, status, orderedIds, now);
}

/** Cancels a waiting (pending or approved) song. Playing and finished songs are left untouched. */
export function removeQueueItem(state: HostState, id: string, now: number = Date.now()): HostState {
  const item = state.queue.find((row) => row.id === id);
  if (!item || (item.status !== "pending" && item.status !== "approved")) return state;
  const stamp = isoNow(now);
  const queue = trimQueue(
    state.queue.map((row) =>
      row.id === id ? { ...row, status: "rejected" as const, finishedAt: stamp } : row,
    ),
  );
  return logEvent(
    { ...state, queue },
    "queue_removed",
    `Removed "${item.songTitle}" from group ${item.groupNumber} queue`,
    now,
  );
}

export type QueueEditAction = "remove" | "up" | "down";

export interface QueueEditInput {
  groupNumber: number;
  itemId: string;
  action: QueueEditAction;
}

export type QueueEditResult =
  | { ok: true; state: HostState; action: QueueEditAction; itemId: string }
  | { ok: false; state: HostState; reason: "ITEM_NOT_FOUND" | "ITEM_NOT_EDITABLE" | "NO_CHANGE" };

/**
 * One guarded entry point for guest phones editing a table's waiting queue.
 * Only that table's pending/approved songs can be removed or moved one slot
 * inside their own status block; another table's item and the playing song
 * are never touched.
 */
export function editQueueItem(
  state: HostState,
  input: QueueEditInput,
  now: number = Date.now(),
): QueueEditResult {
  const item = state.queue.find((row) => row.id === input.itemId);
  if (
    !item ||
    item.groupNumber !== input.groupNumber ||
    item.status === "rejected" ||
    item.status === "completed"
  ) {
    return { ok: false, state, reason: "ITEM_NOT_FOUND" };
  }
  if (item.status === "playing") {
    return { ok: false, state, reason: "ITEM_NOT_EDITABLE" };
  }
  if (input.action === "remove") {
    const next = removeQueueItem(state, item.id, now);
    return { ok: true, state: next, action: input.action, itemId: item.id };
  }
  const next = moveQueueItem(state, item.id, input.action, now);
  if (next === state) return { ok: false, state, reason: "NO_CHANGE" };
  return { ok: true, state: next, action: input.action, itemId: item.id };
}

export function updateSettings(
  state: HostState,
  patch: Partial<HostSettings>,
  now: number = Date.now(),
): HostState {
  const settings = normalizeSettings({ ...state.profile.settings, ...patch }, state.profile.settings);
  return logEvents(
    {
      ...state,
      profile: { ...state.profile, settings, updatedAt: isoNow(now) },
    },
    [{ logType: "settings_updated", message: `Settings updated: ${JSON.stringify(settings)}` }],
    now,
  );
}

export function renameHost(state: HostState, name: string, now: number = Date.now()): HostState {
  const hostName = name.trim().slice(0, 40);
  if (!hostName || hostName === state.profile.hostName) return state;
  return logEvent(
    { ...state, profile: { ...state.profile, hostName, updatedAt: isoNow(now) } },
    "host_renamed",
    `Host renamed to "${hostName}"`,
    now,
  );
}

export function setGroupEnabled(
  state: HostState,
  groupNumber: number,
  enabled: boolean,
  now: number = Date.now(),
): HostState {
  const group = state.groups.find((row) => row.groupNumber === groupNumber);
  if (!group || group.isEnabled === enabled) return state;
  const groups = state.groups.map((row) =>
    row.groupNumber === groupNumber ? { ...row, isEnabled: enabled } : row,
  );
  return logEvent(
    { ...state, groups },
    enabled ? "group_enabled" : "group_disabled",
    `Group ${groupNumber} ${enabled ? "enabled" : "disabled"}`,
    now,
  );
}

export function rotateGroupToken(state: HostState, groupNumber: number, now: number = Date.now()): HostState {
  if (!state.groups.some((row) => row.groupNumber === groupNumber)) return state;
  const groups = state.groups.map((row) =>
    row.groupNumber === groupNumber ? { ...row, qrToken: randomToken(12) } : row,
  );
  return logEvent({ ...state, groups }, "qr_rotated", `New QR link generated for group ${groupNumber}`, now);
}

/** Mirrors relay presence into host_groups (who is online, which client is current). */
export function applyPresence(state: HostState, guests: PresenceGuest[], now: number = Date.now()): HostState {
  const stamp = isoNow(now);
  const logs: Array<{ logType: string; message: string }> = [];
  let changed = false;

  const groups = state.groups.map((group) => {
    const list = guests
      .filter((guest) => guest.group === group.groupNumber)
      .sort((a, b) => a.connectedAt - b.connectedAt);
    const latest = list.length > 0 ? list[list.length - 1] : null;
    const next = {
      ...group,
      isActive: list.length > 0,
      currentClientId: latest ? latest.clientId : null,
      currentClientName: latest ? latest.clientName : null,
      lastConnectedAt: latest && !group.isActive ? stamp : group.lastConnectedAt,
    };
    if (
      next.isActive !== group.isActive ||
      next.currentClientId !== group.currentClientId ||
      next.currentClientName !== group.currentClientName ||
      next.lastConnectedAt !== group.lastConnectedAt
    ) {
      changed = true;
    }
    if (latest && !group.isActive) {
      logs.push({
        logType: "guest_connected",
        message: `Guest "${latest.clientName}" connected to group ${group.groupNumber}`,
      });
    }
    return next;
  });

  if (!changed) return state;
  let next: HostState = { ...state, groups };
  if (logs.length > 0) next = logEvents(next, logs, now);
  else next = { ...next, profile: { ...next.profile, updatedAt: stamp } };
  return next;
}

/* ------------------------------------------------------------------ */
/* Public snapshot for guest devices                                   */
/* ------------------------------------------------------------------ */

export function buildPublicSnapshot(
  state: HostState,
  guests: PresenceGuest[],
  nearEndItemId: string | null,
  nearEndByGroup?: Record<number, string | null>,
): PublicSnapshot {
  const queue = activeItems(state.queue)
    .sort((a, b) => {
      const rank = (status: QueueItemRow["status"]): number =>
        status === "playing" ? 0 : status === "approved" ? 1 : 2;
      return rank(a.status) - rank(b.status) || a.groupNumber - b.groupNumber || byQueueOrder(a, b);
    })
    .map((item) => ({
      id: item.id,
      groupNumber: item.groupNumber,
      clientId: item.clientId,
      clientName: item.clientName,
      youtubeVideoId: item.youtubeVideoId,
      songTitle: item.songTitle,
      artistName: item.artistName,
      thumbnailUrl: item.thumbnailUrl,
      durationSeconds: item.durationSeconds,
      status: item.status as PublicSnapshot["queue"][number]["status"],
      requestedAt: item.requestedAt,
      startedAt: item.startedAt,
    }));

  const seenHistory = new Set<string>();
  const history = state.queue
    .filter((item) => item.status === "completed")
    .sort((a, b) => Date.parse(b.finishedAt ?? b.requestedAt) - Date.parse(a.finishedAt ?? a.requestedAt))
    .filter((item) => {
      const key = `${item.groupNumber}:${item.youtubeVideoId}`;
      if (seenHistory.has(key)) return false;
      seenHistory.add(key);
      return true;
    })
    .slice(0, 100)
    .map((item) => ({
      id: item.id,
      groupNumber: item.groupNumber,
      youtubeVideoId: item.youtubeVideoId,
      songTitle: item.songTitle,
      artistName: item.artistName,
      thumbnailUrl: item.thumbnailUrl,
      durationSeconds: item.durationSeconds,
      finishedAt: item.finishedAt,
    }));

  return {
    hostName: state.profile.hostName,
    settings: {
      autoApproveRequests: state.profile.settings.autoApproveRequests,
      maxQueuePerGroup: state.profile.settings.maxQueuePerGroup,
      notifyBeforeEndSec: state.profile.settings.notifyBeforeEndSec,
    },
    groups: state.groups.map((group) => ({
      groupNumber: group.groupNumber,
      isEnabled: group.isEnabled,
      online: guests.filter((guest) => guest.group === group.groupNumber).length,
    })),
    queue,
    history,
    nearEndItemId,
    ...(nearEndByGroup ? { nearEndByGroup } : {}),
    stageLyricsByGroup: state.stageLyricsByGroup ?? {},
    updatedAt: state.profile.updatedAt,
  };
}
