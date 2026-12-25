import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  HostSettings,
  HostState,
  PresenceGuest,
  PublicPlaybackState,
  QueueItemRow,
  StageLyricsConfig,
  VideoInfo,
} from "../db/types";
import type { GuestFloatingReaction } from "../guest/types";
import {
  HOST_STORAGE_KEY,
  loadHostState,
  loadStoredHostState,
  parseBackup,
  saveHostState,
  serializeBackup,
} from "../db/localDb";
import { GROUP_COUNT } from "../db/schema";
import {
  defaultStageLyricsConfig,
  mergeStageLyricsConfig,
  normalizeLyricsDisplayMode,
  stageLyricsConfigsEqual,
} from "../lib/lyricsDisplay";
import {
  advanceQueue,
  autoStartIdleStages,
  applyPresence,
  approveItem,
  approvedItems,
  buildPublicSnapshot,
  editQueueItem,
  groupCounts as computeGroupCounts,
  historyItems,
  moveQueueItem,
  pendingItems,
  playItem,
  playingItem,
  rejectItem,
  renameHost as renameHostInState,
  replayPreviousSong,
  reorderQueueGroup,
  requestSong,
  rotateGroupToken,
  setGroupEnabled,
  updateSettings as updateSettingsInState,
} from "../queue/engine";
import { openRelay, resolveRelayUrl, type RelayHandle } from "../net/relayClient";
import {
  isGuestReaction,
  type GuestStageAction,
  type GuestToHostMessage,
  type HostToGuestMessage,
  type ServerMessage,
} from "../net/protocol";
import { buildJoinUrl } from "../lib/links";
import { formatTimestampForFile } from "../lib/format";

export type HostConnStatus = "connecting" | "online" | "offline";

const ACTIVE_STAGE_KEY = "janpengkaraoke.activeStage";
/** Keeps the live snapshot flowing even while nobody is requesting songs. */
export const HOST_SYNC_INTERVAL_MS = 20_000;

/** Key-order-independent state signature so refreshes only write real changes. */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) result[key] = canonicalize(source[key]);
    return result;
  }
  return value;
}

function hostStateSignature(state: HostState): string {
  return JSON.stringify(canonicalize(state));
}

function loadActiveStage(): number {
  try {
    const raw = window.localStorage.getItem(ACTIVE_STAGE_KEY);
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= GROUP_COUNT) return n;
  } catch {
    /* storage blocked */
  }
  return 1;
}

export interface ToastItem {
  id: number;
  text: string;
  tone: "ok" | "info" | "warn" | "error";
}

export interface StageCommand {
  action: GuestStageAction;
  value?: number;
}

interface HostContextValue {
  state: HostState;
  status: HostConnStatus;
  relayUrl: string;
  guests: PresenceGuest[];
  nearEndItemId: string | null;
  nearEndByGroup: Record<number, string | null>;
  activeGroup: number;
  setActiveGroup: (groupNumber: number) => void;
  pending: QueueItemRow[];
  approved: QueueItemRow[];
  playing: QueueItemRow | null;
  history: QueueItemRow[];
  stagePending: QueueItemRow[];
  stageApproved: QueueItemRow[];
  stagePlaying: QueueItemRow | null;
  stageHistory: QueueItemRow[];
  groupCounts: Record<number, number>;
  playingByGroup: Record<number, QueueItemRow>;
  joinUrls: Record<number, string>;
  toasts: ToastItem[];
  pushToast: (text: string, tone?: ToastItem["tone"]) => void;
  dismissToast: (id: number) => void;
  /** Stage panels subscribe here so a guest phone can drive their player. */
  subscribeStageCommand: (groupNumber: number, handler: (command: StageCommand) => void) => () => void;
  /** Set one stage's lyrics overlay (on/off, style, timing) from host or guest. */
  setStageLyrics: (groupNumber: number, patch: Partial<StageLyricsConfig>) => void;
  /** Stage panels subscribe here to render floating reactions for their group. */
  subscribeStageReaction: (groupNumber: number, handler: (reaction: GuestFloatingReaction) => void) => () => void;
  /** Each stage reports its live player state so guest phones can mirror it. */
  reportStagePlayback: (groupNumber: number, state: PublicPlaybackState) => void;
  renameHost: (name: string) => void;
  updateSettings: (patch: Partial<HostSettings>) => void;
  approve: (id: string) => void;
  reject: (id: string) => void;
  playNow: (id: string) => void;
  playNext: (groupNumber?: number) => void;
  playPrevious: (groupNumber?: number) => void;
  skipCurrent: (groupNumber?: number) => void;
  handleVideoEnded: (groupNumber?: number) => void;
  markNearEnd: (id: string, groupNumber?: number) => void;
  moveItem: (id: string, direction: "up" | "down") => void;
  reorderGroup: (groupNumber: number, status: "pending" | "approved", orderedIds: string[]) => void;
  toggleGroup: (groupNumber: number) => void;
  rotateQr: (groupNumber: number) => void;
  exportBackup: () => void;
  importBackup: (text: string) => boolean;
}

const HostContext = createContext<HostContextValue | null>(null);

export function HostProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<HostState>(() => autoStartIdleStages(loadHostState(), Date.now()));
  const stateRef = useRef(state);
  const [status, setStatus] = useState<HostConnStatus>("connecting");
  const [guests, setGuests] = useState<PresenceGuest[]>([]);
  const [nearEndByGroup, setNearEndByGroup] = useState<Record<number, string | null>>({});
  const [activeGroup, setActiveGroupState] = useState<number>(() => loadActiveStage());
  const [relayGeneration, setRelayGeneration] = useState(0);
  const relayRef = useRef<RelayHandle | null>(null);
  const [syncTick, setSyncTick] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeq = useRef(0);
  const [playbackByGroup, setPlaybackByGroup] = useState<Record<number, PublicPlaybackState>>({});
  const stageCommandListeners = useRef<Map<number, Set<(command: StageCommand) => void>>>(new Map());
  const stageReactionListeners = useRef<Map<number, Set<(reaction: GuestFloatingReaction) => void>>>(new Map());

  const setActiveGroup = useCallback((groupNumber: number) => {
    const safe = Math.min(GROUP_COUNT, Math.max(1, Math.trunc(groupNumber) || 1));
    setActiveGroupState(safe);
    try {
      window.localStorage.setItem(ACTIVE_STAGE_KEY, String(safe));
    } catch {
      /* ignore */
    }
  }, []);

  // A brand-new host must be persisted immediately so its host ID and QR
  // links survive a page refresh even before the first action.
  useEffect(() => {
    saveHostState(stateRef.current);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((toast) => toast.id !== id));
  }, []);

  const pushToast = useCallback((text: string, tone: ToastItem["tone"] = "info") => {
    toastSeq.current += 1;
    const id = toastSeq.current;
    setToasts((list) => [...list.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((list) => list.filter((toast) => toast.id !== id));
    }, 4500);
  }, []);

  const subscribeStageCommand = useCallback(
    (groupNumber: number, handler: (command: StageCommand) => void) => {
      const listeners = stageCommandListeners.current;
      const set = listeners.get(groupNumber) ?? new Set();
      set.add(handler);
      listeners.set(groupNumber, set);
      return () => {
        set.delete(handler);
        if (set.size === 0) listeners.delete(groupNumber);
      };
    },
    [],
  );

  const dispatchStageCommand = useCallback((groupNumber: number, command: StageCommand) => {
    const listeners = stageCommandListeners.current.get(groupNumber);
    if (!listeners) return;
    for (const listener of listeners) listener(command);
  }, []);

  const subscribeStageReaction = useCallback(
    (groupNumber: number, handler: (reaction: GuestFloatingReaction) => void) => {
      const listeners = stageReactionListeners.current;
      const set = listeners.get(groupNumber) ?? new Set();
      set.add(handler);
      listeners.set(groupNumber, set);
      return () => {
        set.delete(handler);
        if (set.size === 0) listeners.delete(groupNumber);
      };
    },
    [],
  );

  const dispatchStageReaction = useCallback((groupNumber: number, reaction: GuestFloatingReaction) => {
    const listeners = stageReactionListeners.current.get(groupNumber);
    if (!listeners) return;
    for (const listener of listeners) listener(reaction);
  }, []);

  const reportStagePlayback = useCallback((groupNumber: number, next: PublicPlaybackState) => {
    setPlaybackByGroup((previous) => {
      const current = previous[groupNumber];
      if (
        current &&
        current.elapsed === next.elapsed &&
        current.duration === next.duration &&
        current.isPlaying === next.isPlaying &&
        current.volume === next.volume &&
        current.muted === next.muted
      ) {
        return previous;
      }
      return { ...previous, [groupNumber]: next };
    });
  }, []);

  /**
   * Single write path: ref, React state and localStorage always agree.
   * Every stage follows the same rule: when it has nothing playing and an
   * approved song is first in its queue, that song starts automatically.
   */
  const commit = useCallback((next: HostState) => {
    const settled = autoStartIdleStages(next, Date.now());
    if (settled === stateRef.current) return;
    stateRef.current = settled;
    setState(settled);
    saveHostState(settled);
  }, []);

  const setStageLyrics = useCallback(
    (groupNumber: number, patch: Partial<StageLyricsConfig>) => {
      const current = stateRef.current;
      const previous = current.stageLyricsByGroup?.[groupNumber] ?? defaultStageLyricsConfig();
      const next = mergeStageLyricsConfig(previous, patch);
      if (stageLyricsConfigsEqual(previous, next)) return;
      commit({
        ...current,
        stageLyricsByGroup: { ...(current.stageLyricsByGroup ?? {}), [groupNumber]: next },
      });
    },
    [commit],
  );

  /**
   * Re-reads the saved room so every entry/return and every guest sync sees the
   * same current song, queue and overlay controls as the active tab. Missing or
   * unreadable storage never replaces the live in-memory room.
   */
  const refreshFromStorage = useCallback(() => {
    const current = stateRef.current;
    const stored = loadStoredHostState();
    if (stored) {
      const settled = autoStartIdleStages(stored, Date.now());
      if (hostStateSignature(settled) !== hostStateSignature(current)) {
        const channelChanged =
          settled.profile.relayChannelId !== current.profile.relayChannelId ||
          settled.hostSecret !== current.hostSecret;
        stateRef.current = settled;
        setState(settled);
        saveHostState(settled);
        if (channelChanged) setRelayGeneration((generation) => generation + 1);
      }
    }
    // Always request one broadcast: a guest may have joined or reconnected, and
    // an idle stage still needs to prove the current snapshot is alive.
    setSyncTick((tick) => tick + 1);
  }, []);

  const handleGuestMessage = useCallback(
    (from: PresenceGuest, data: GuestToHostMessage) => {
      if (!data || typeof data !== "object") return;

      if (data.kind === "REQUEST") {
        const now = Date.now();
        const result = requestSong(
          stateRef.current,
          {
            groupNumber: from.group,
            clientId: from.clientId,
            clientName: from.clientName,
            video: (data.video ?? {}) as VideoInfo,
            qrToken: from.token ?? "",
          },
          now,
        );
        commit(result.state);
        let notice: HostToGuestMessage;
        if (result.ok) {
          const pending = result.item.status === "pending";
          notice = {
            kind: "NOTICE",
            code: pending ? "REQUEST_PENDING" : "REQUEST_ACCEPTED",
            title: result.item.songTitle,
          };
        } else {
          notice = {
            kind: "NOTICE",
            code: "REQUEST_REJECTED",
            reason: result.reason,
            params: result.params,
          };
        }
        relayRef.current?.send({ type: "TO_GUEST", to: from.clientId, data: notice });
        return;
      }

      // Phone controls and reactions are only valid with the table's current QR.
      const group = stateRef.current.groups.find((row) => row.groupNumber === from.group);
      if (!group || !group.isEnabled || from.token !== group.qrToken) {
        const notice: HostToGuestMessage = {
          kind: "NOTICE",
          code: "REQUEST_REJECTED",
          reason: group && group.isEnabled ? "INVALID_QR" : "GROUP_DISABLED",
        };
        relayRef.current?.send({ type: "TO_GUEST", to: from.clientId, data: notice });
        return;
      }

      if (data.kind === "SYNC") {
        refreshFromStorage();
        return;
      }

      if (data.kind === "QUEUE") {
        const action = data.action;
        const itemId = typeof data.itemId === "string" ? data.itemId.trim().slice(0, 96) : "";
        if ((action !== "remove" && action !== "up" && action !== "down") || !itemId) return;
        const result = editQueueItem(
          stateRef.current,
          { groupNumber: from.group, itemId, action },
          Date.now(),
        );
        if (result.ok) {
          commit(result.state);
        } else if (result.reason !== "NO_CHANGE") {
          relayRef.current?.send({
            type: "TO_GUEST",
            to: from.clientId,
            data: {
              kind: "NOTICE",
              code: "QUEUE_REJECTED",
              reason: result.reason,
            } satisfies HostToGuestMessage,
          });
        }
        return;
      }

      if (data.kind === "LYRICS") {
        setStageLyrics(from.group, {
          enabled: data.enabled === true,
          mode: normalizeLyricsDisplayMode(data.mode),
          delayMs: typeof data.delayMs === "number" ? data.delayMs : 0,
          songId: typeof data.songId === "string" ? data.songId : null,
        });
        return;
      }

      if (data.kind === "CONTROL") {
        if (data.action === "toggle" || data.action === "next" || data.action === "previous") {
          dispatchStageCommand(from.group, { action: data.action });
          return;
        }
        if (data.action === "volume") {
          const value = Math.round(Number(data.value));
          if (!Number.isFinite(value)) return;
          dispatchStageCommand(from.group, { action: "volume", value: Math.min(100, Math.max(0, value)) });
        }
        return;
      }

      if (data.kind === "REACTION" && isGuestReaction(data.emoji)) {
        const id = `r-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        dispatchStageReaction(from.group, {
          id,
          emoji: data.emoji,
          clientName: from.clientName,
        });
        relayRef.current?.send({
          type: "BROADCAST",
          data: {
            kind: "REACTION",
            emoji: data.emoji,
            clientName: from.clientName,
            groupNumber: from.group,
            id,
          } satisfies HostToGuestMessage,
        });
      }
    },
    [commit, dispatchStageCommand, dispatchStageReaction, refreshFromStorage, setStageLyrics],
  );

  // ---- Relay connection (host owns the channel) -------------------------
  useEffect(() => {
    setStatus("connecting");
    const relay = openRelay({
      url: resolveRelayUrl(),
      hello: () => ({
        type: "HOST_HELLO",
        channel: stateRef.current.profile.relayChannelId,
        secret: stateRef.current.hostSecret,
        hostName: stateRef.current.profile.hostName,
      }),
      onStatus: (relayStatus) => {
        if (relayStatus === "connected") {
          setStatus((previous) => (previous === "online" ? previous : "connecting"));
        } else {
          setStatus("offline");
          setGuests([]);
        }
      },
      onMessage: (raw) => {
        const message = raw as ServerMessage;
        switch (message.type) {
          case "WELCOME":
            if (message.role === "host") {
              setStatus("online");
              // Re-announce the current room immediately after every entry or reconnect.
              setSyncTick((tick) => tick + 1);
            }
            break;
          case "PRESENCE": {
            const list = Array.isArray(message.guests) ? message.guests : [];
            setGuests(list);
            commit(applyPresence(stateRef.current, list, Date.now()));
            break;
          }
          case "GUEST_MSG":
            handleGuestMessage(message.from, message.data);
            break;
          default:
            break;
        }
      },
    });
    relayRef.current = relay;
    return () => {
      relay.close();
      if (relayRef.current === relay) relayRef.current = null;
    };
  }, [relayGeneration, commit, handleGuestMessage]);

  // ---- Entry / return / multi-tab refresh --------------------------------
  // Entering the site, coming back from another app or bfcache, reconnecting,
  // focusing the tab or receiving a storage change reloads the room and pushes
  // a fresh snapshot. Periodic ticks keep it flowing while guests are idle.
  useEffect(() => {
    let lastSoftRefresh = 0;
    const softRefresh = () => {
      const now = Date.now();
      if (now - lastSoftRefresh < 1_500) return;
      lastSoftRefresh = now;
      refreshFromStorage();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null) return;
      if (event.key === HOST_STORAGE_KEY) refreshFromStorage();
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      refreshFromStorage();
      if (!relayRef.current?.isOpen()) relayRef.current?.reconnect();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      refreshFromStorage();
      if (event.persisted) relayRef.current?.reconnect();
    };
    const onFocus = () => softRefresh();
    const onOnline = () => {
      relayRef.current?.reconnect();
      refreshFromStorage();
    };

    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    const heartbeat = window.setInterval(refreshFromStorage, HOST_SYNC_INTERVAL_MS);
    return () => {
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      window.clearInterval(heartbeat);
    };
  }, [refreshFromStorage]);

  // ---- Push every change (and sync tick) to guest devices ---------------
  useEffect(() => {
    if (status !== "online") return;
    const activeNearEnd = nearEndByGroup[activeGroup] ?? null;
    const snapshot = buildPublicSnapshot(state, guests, activeNearEnd, nearEndByGroup);
    if (Object.keys(playbackByGroup).length > 0) snapshot.playbackByGroup = playbackByGroup;
    const data: HostToGuestMessage = { kind: "STATE", state: snapshot };
    relayRef.current?.send({ type: "BROADCAST", data });
  }, [state, guests, nearEndByGroup, activeGroup, status, playbackByGroup, syncTick]);

  // ---- Actions -----------------------------------------------------------
  const renameHost = useCallback(
    (name: string) => commit(renameHostInState(stateRef.current, name, Date.now())),
    [commit],
  );

  const updateSettings = useCallback(
    (patch: Partial<HostSettings>) => commit(updateSettingsInState(stateRef.current, patch, Date.now())),
    [commit],
  );

  const approve = useCallback((id: string) => commit(approveItem(stateRef.current, id, Date.now())), [commit]);

  const reject = useCallback((id: string) => commit(rejectItem(stateRef.current, id, Date.now())), [commit]);

  const clearNearEnd = useCallback((groupNumber: number) => {
    setNearEndByGroup((previous) =>
      previous[groupNumber] === null || previous[groupNumber] === undefined
        ? previous
        : { ...previous, [groupNumber]: null },
    );
  }, []);

  const playNow = useCallback(
    (id: string) => {
      const target = stateRef.current.queue.find((row) => row.id === id);
      if (target) clearNearEnd(target.groupNumber);
      commit(playItem(stateRef.current, id, Date.now()));
    },
    [commit, clearNearEnd],
  );

  const playNext = useCallback(
    (groupNumber?: number) => {
      const group = groupNumber ?? activeGroup;
      clearNearEnd(group);
      commit(advanceQueue(stateRef.current, "manual", Date.now(), group));
    },
    [commit, activeGroup, clearNearEnd],
  );

  const playPrevious = useCallback(
    (groupNumber?: number) => {
      const group = groupNumber ?? activeGroup;
      clearNearEnd(group);
      commit(replayPreviousSong(stateRef.current, group, Date.now()));
    },
    [commit, activeGroup, clearNearEnd],
  );

  const skipCurrent = useCallback(
    (groupNumber?: number) => {
      const group = groupNumber ?? activeGroup;
      clearNearEnd(group);
      commit(advanceQueue(stateRef.current, "skipped", Date.now(), group));
    },
    [commit, activeGroup, clearNearEnd],
  );

  const handleVideoEnded = useCallback(
    (groupNumber?: number) => {
      const group = groupNumber ?? activeGroup;
      clearNearEnd(group);
      commit(advanceQueue(stateRef.current, "ended", Date.now(), group));
    },
    [commit, activeGroup, clearNearEnd],
  );

  const markNearEnd = useCallback((id: string, groupNumber?: number) => {
    const group = groupNumber ?? stateRef.current.queue.find((row) => row.id === id)?.groupNumber;
    if (!group) return;
    setNearEndByGroup((previous) => (previous[group] === id ? previous : { ...previous, [group]: id }));
  }, []);

  const moveItem = useCallback(
    (id: string, direction: "up" | "down") => {
      commit(moveQueueItem(stateRef.current, id, direction, Date.now()));
    },
    [commit],
  );

  const reorderGroup = useCallback(
    (groupNumber: number, status: "pending" | "approved", orderedIds: string[]) => {
      commit(reorderQueueGroup(stateRef.current, groupNumber, status, orderedIds, Date.now()));
    },
    [commit],
  );

  const toggleGroup = useCallback(
    (groupNumber: number) => {
      const group = stateRef.current.groups.find((row) => row.groupNumber === groupNumber);
      if (!group) return;
      commit(setGroupEnabled(stateRef.current, groupNumber, !group.isEnabled, Date.now()));
    },
    [commit],
  );

  const rotateQr = useCallback(
    (groupNumber: number) => commit(rotateGroupToken(stateRef.current, groupNumber, Date.now())),
    [commit],
  );

  const exportBackup = useCallback(() => {
    const blob = new Blob([serializeBackup(stateRef.current)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `janpeng-karaoke-backup-${formatTimestampForFile()}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  const importBackup = useCallback(
    (text: string): boolean => {
      const parsed = parseBackup(text);
      if (!parsed) return false;
      setNearEndByGroup({});
      setGuests([]);
      commit(parsed);
      // The imported host may have a different channel/secret, so reconnect.
      setRelayGeneration((generation) => generation + 1);
      return true;
    },
    [commit],
  );

  // ---- Derived views -----------------------------------------------------
  const pending = useMemo(() => pendingItems(state.queue), [state.queue]);
  const approved = useMemo(() => approvedItems(state.queue), [state.queue]);
  const playing = useMemo(() => playingItem(state.queue), [state.queue]);
  const history = useMemo(() => historyItems(state.queue), [state.queue]);
  const stagePending = useMemo(() => pendingItems(state.queue, activeGroup), [state.queue, activeGroup]);
  const stageApproved = useMemo(() => approvedItems(state.queue, activeGroup), [state.queue, activeGroup]);
  const stagePlaying = useMemo(() => playingItem(state.queue, activeGroup), [state.queue, activeGroup]);
  const stageHistory = useMemo(() => historyItems(state.queue, activeGroup), [state.queue, activeGroup]);
  const groupCounts = useMemo(() => computeGroupCounts(state.queue), [state.queue]);
  const playingByGroup = useMemo(() => {
    const map: Record<number, QueueItemRow> = {};
    for (const item of state.queue) {
      if (item.status === "playing" && !map[item.groupNumber]) map[item.groupNumber] = item;
    }
    return map;
  }, [state.queue]);
  const nearEndItemId = nearEndByGroup[activeGroup] ?? null;
  const qrSignature = state.groups.map((group) => `${group.groupNumber}:${group.qrToken}`).join("|");
  const joinUrls = useMemo(() => {
    const map: Record<number, string> = {};
    for (const group of state.groups) {
      map[group.groupNumber] = buildJoinUrl(state.profile.publicId, group.groupNumber, group.qrToken);
    }
    return map;
    // qrSignature captures every token; publicId captures the channel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.profile.publicId, qrSignature]);

  const relayUrl = useMemo(() => resolveRelayUrl(), []);

  const value = useMemo<HostContextValue>(
    () => ({
      state,
      status,
      relayUrl,
      guests,
      nearEndItemId,
      nearEndByGroup,
      activeGroup,
      setActiveGroup,
      pending,
      approved,
      playing,
      history,
      stagePending,
      stageApproved,
      stagePlaying,
      stageHistory,
      groupCounts,
      playingByGroup,
      joinUrls,
      toasts,
      pushToast,
      dismissToast,
      subscribeStageCommand,
      setStageLyrics,
      subscribeStageReaction,
      reportStagePlayback,
      renameHost,
      updateSettings,
      approve,
      reject,
      playNow,
      playNext,
      playPrevious,
      skipCurrent,
      handleVideoEnded,
      markNearEnd,
      moveItem,
      reorderGroup,
      toggleGroup,
      rotateQr,
      exportBackup,
      importBackup,
    }),
    [
      state,
      status,
      relayUrl,
      guests,
      nearEndItemId,
      nearEndByGroup,
      activeGroup,
      setActiveGroup,
      pending,
      approved,
      playing,
      history,
      stagePending,
      stageApproved,
      stagePlaying,
      stageHistory,
      groupCounts,
      playingByGroup,
      joinUrls,
      toasts,
      pushToast,
      dismissToast,
      subscribeStageCommand,
      setStageLyrics,
      subscribeStageReaction,
      reportStagePlayback,
      renameHost,
      updateSettings,
      approve,
      reject,
      playNow,
      playNext,
      playPrevious,
      skipCurrent,
      handleVideoEnded,
      markNearEnd,
      moveItem,
      reorderGroup,
      toggleGroup,
      rotateQr,
      exportBackup,
      importBackup,
    ],
  );

  return <HostContext.Provider value={value}>{children}</HostContext.Provider>;
}

export function useHost(): HostContextValue {
  const context = useContext(HostContext);
  if (!context) throw new Error("useHost must be used inside <HostProvider>");
  return context;
}
