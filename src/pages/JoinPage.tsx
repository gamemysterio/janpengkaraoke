import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Info,
  Loader2,
  Mic2,
  Pencil,
  Radio,
  Send,
  TriangleAlert,
  Users,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from "lucide-react";
import { translateNotice, useI18n } from "../i18n/i18n";
import type { LyricsDisplayMode, PublicQueueItem, PublicSnapshot, StageLyricsConfig } from "../db/types";
import {
  loadGuestIdentity,
  saveGuestIdentity,
  type GuestIdentity,
} from "../db/localDb";
import { openRelay, resolveRelayUrl, type RelayHandle, type RelayStatus } from "../net/relayClient";
import {
  isGuestReaction,
  type GuestQueueAction,
  type GuestReaction,
  type GuestStageAction,
  type GuestToHostMessage,
  type HostToGuestMessage,
  type ServerMessage,
} from "../net/protocol";
import { GROUP_COUNT } from "../db/schema";
import { lookupVideoInfo, parseYouTubeId, type YouTubeSearchResult } from "../lib/youtube";
import { formatDuration } from "../lib/format";
import { LanguageToggle } from "../components/LanguageToggle";
import { InstallButton } from "../components/InstallButton";
import { KaraokeLyrics } from "../components/KaraokeLyrics";
import {
  loadLyricsDisplayMode,
  normalizeLyricsDisplayMode,
  saveLyricsDisplayMode,
} from "../lib/lyricsDisplay";
import { haptic } from "../lib/native";
import { GuestBottomNav, type GuestTab } from "../guest/GuestBottomNav";
import { GuestNowPlaying } from "../guest/GuestNowPlaying";
import { GuestSongsTab } from "../guest/GuestSongsTab";
import { GuestQueueTab } from "../guest/GuestQueueTab";
import { GuestControlsTab } from "../guest/GuestControlsTab";
import { FloatingReactionsLayer } from "../components/FloatingReaction";
import { buildGuestStagePath } from "../guest/stageLink";
import type { GuestFloatingReaction, GuestSongMeta } from "../guest/types";

const HOST_ID_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;
const QR_TOKEN_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;
const REQUEST_TIMEOUT_MS = 10_000;

type NoticeData = Extract<HostToGuestMessage, { kind: "NOTICE" }>;
type NoticeTone = "ok" | "info" | "warn" | "error";

interface GuestNotice {
  id: number;
  text: string;
  tone: NoticeTone;
}

const STATUS_RANK: Record<PublicQueueItem["status"], number> = {
  playing: 0,
  approved: 1,
  pending: 2,
};

const NOTICE_BOX: Record<NoticeTone, string> = {
  ok: "border-emerald-400/35 bg-emerald-950/95 text-emerald-50",
  info: "border-aqua-400/30 bg-night-800/95 text-slate-50",
  warn: "border-gold-400/40 bg-[#2a2110]/95 text-gold-50",
  error: "border-rose-400/40 bg-rose-950/95 text-rose-50",
};

/* ------------------------------------------------------------------ */
/* Small shared shell for invalid links and the display-name gate     */
/* ------------------------------------------------------------------ */

function JoinFrame({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-night-950/80 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-5xl items-center gap-3 px-4 py-3 sm:px-6">
          <Link to="/" className="flex min-w-0 items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-violet-400 text-white shadow-lg shadow-brand-500/30">
              <Mic2 size={20} strokeWidth={2.4} />
            </span>
            <span className="min-w-0">
              <span className="block font-display text-lg leading-tight font-bold tracking-tight sm:text-xl">
                Janpeng<span className="bg-gradient-to-r from-brand-300 to-gold-300 bg-clip-text text-transparent">Karaoke</span>
              </span>
              <span className="hidden truncate text-[11px] text-slate-400 sm:block">{t("tagline")}</span>
            </span>
          </Link>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <InstallButton />
            <LanguageToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}

function InvalidLink({ message }: { message?: string }) {
  const { t } = useI18n();
  return (
    <section className="glass animate-fade-up mx-auto my-auto w-full max-w-md rounded-3xl p-6 text-center sm:p-8">
      <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-rose-500/15 text-rose-300">
        <TriangleAlert size={26} />
      </div>
      <h1 className="font-display text-2xl font-semibold text-white">{t("join.linkInvalidTitle")}</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-400">{message ?? t("join.linkInvalidDesc")}</p>
      <Link to="/" className="btn btn-primary mt-6">
        <ArrowLeft size={16} />
        {t("join.backHome")}
      </Link>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Route entry: validates QR link, then mounts the live room          */
/* ------------------------------------------------------------------ */

export function JoinPage() {
  const [searchParams] = useSearchParams();
  const hostId = (searchParams.get("h") ?? "").trim();
  const groupRaw = Number(searchParams.get("g"));
  const groupNumber = Number.isInteger(groupRaw) ? groupRaw : Number.NaN;
  const qrToken = (searchParams.get("t") ?? "").trim();

  const valid =
    HOST_ID_PATTERN.test(hostId) &&
    Number.isInteger(groupNumber) &&
    groupNumber >= 1 &&
    groupNumber <= GROUP_COUNT &&
    QR_TOKEN_PATTERN.test(qrToken);

  if (!valid) {
    return (
      <JoinFrame>
        <InvalidLink />
      </JoinFrame>
    );
  }

  return <JoinRoom key={`${hostId}:${groupNumber}:${qrToken}`} hostId={hostId} groupNumber={groupNumber} qrToken={qrToken} />;
}

/* ------------------------------------------------------------------ */
/* Live guest room                                                     */
/* ------------------------------------------------------------------ */

function JoinRoom({ hostId, groupNumber, qrToken }: { hostId: string; groupNumber: number; qrToken: string }) {
  const { t, lang } = useI18n();
  const tRef = useRef(t);
  const langRef = useRef(lang);
  tRef.current = t;
  langRef.current = lang;

  const [identity, setIdentity] = useState<GuestIdentity>(() => loadGuestIdentity());
  const joinedName = identity.name.trim();
  const joined = joinedName.length > 0;

  const [nameDraft, setNameDraft] = useState(identity.name);
  const [nameError, setNameError] = useState(false);
  const [editingName, setEditingName] = useState(false);

  const [relayStatus, setRelayStatus] = useState<RelayStatus>("reconnecting");
  const [hostOnline, setHostOnline] = useState(false);
  const [snapshot, setSnapshot] = useState<PublicSnapshot | null>(null);

  const relayRef = useRef<RelayHandle | null>(null);
  const awaitingRef = useRef(false);
  const timeoutRef = useRef<number | undefined>(undefined);
  const noticeTranslatorRef = useRef<(data: NoticeData) => void>(() => {});

  const [tab, setTab] = useState<GuestTab>("songs");
  /** Video currently being looked up or waiting for the host's answer. */
  const [busyVideoId, setBusyVideoId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [lyricsSong, setLyricsSong] = useState<GuestSongMeta | null>(null);
  const lyricsInlineRef = useRef<HTMLDivElement>(null);
  const [lyricsMode, setLyricsModeState] = useState<LyricsDisplayMode>(() => loadLyricsDisplayMode());
  const [floatingReactions, setFloatingReactions] = useState<GuestFloatingReaction[]>([]);
  const setLyricsMode = useCallback((mode: LyricsDisplayMode) => {
    const next = normalizeLyricsDisplayMode(mode);
    setLyricsModeState(next);
    saveLyricsDisplayMode(next);
  }, []);

  const [notice, setNotice] = useState<GuestNotice | null>(null);
  const noticeSeq = useRef(0);
  const pushNotice = useCallback((text: string, tone: NoticeTone) => {
    noticeSeq.current += 1;
    setNotice({ id: noticeSeq.current, text, tone });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => {
      setNotice((current) => (current?.id === notice.id ? null : current));
    }, 5200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const clearPendingTimer = useCallback(() => {
    if (timeoutRef.current !== undefined) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = undefined;
    }
  }, []);

  useEffect(() => clearPendingTimer, [clearPendingTimer]);

  /** Asks the host for a fresh snapshot; works when idle and while songs play. */
  const requestSync = useCallback((): boolean => {
    const relay = relayRef.current;
    if (!relay || !relay.isOpen()) return false;
    return relay.send({ type: "TO_HOST", data: { kind: "SYNC" } satisfies GuestToHostMessage });
  }, []);

  const removeFloatingReaction = useCallback((id: string) => {
    setFloatingReactions((list) => list.filter((item) => item.id !== id));
  }, []);

  // ---- Relay connection ------------------------------------------------
  useEffect(() => {
    if (!joinedName) return;

    setRelayStatus("reconnecting");
    setHostOnline(false);
    awaitingRef.current = false;
    busyRef.current = false;
    setBusyVideoId(null);
    clearPendingTimer();

    const relay = openRelay({
      url: resolveRelayUrl(),
      hello: () => ({
        type: "GUEST_HELLO",
        channel: hostId,
        group: groupNumber,
        clientId: identity.clientId,
        clientName: joinedName,
        token: qrToken,
      }),
      onStatus: (next) => {
        setRelayStatus(next);
        if (next === "reconnecting") {
          setHostOnline(false);
          if (awaitingRef.current) {
            awaitingRef.current = false;
            clearPendingTimer();
          }
          // A lookup or request started on the old socket cannot be trusted anymore.
          busyRef.current = false;
          setBusyVideoId(null);
        }
      },
      onMessage: (raw) => {
        if (!raw || typeof raw !== "object") return;
        const message = raw as ServerMessage;
        switch (message.type) {
          case "WELCOME":
            setRelayStatus("connected");
            // Entry/reconnect refresh: pull the current room even if nothing has changed.
            requestSync();
            break;
          case "HOST_STATUS":
            setHostOnline(Boolean(message.online));
            if (message.online) requestSync();
            break;
          case "FROM_HOST": {
            const data = message.data;
            if (!data || typeof data !== "object") return;
            if (data.kind === "STATE") {
              setSnapshot(data.state);
            } else if (data.kind === "NOTICE") {
              noticeTranslatorRef.current(data);
            } else if (
              data.kind === "REACTION" &&
              typeof data.id === "string" &&
              isGuestReaction(data.emoji) &&
              (data.groupNumber === undefined || data.groupNumber === groupNumber)
            ) {
              const incoming: GuestFloatingReaction = {
                id: data.id,
                emoji: data.emoji,
                clientName: typeof data.clientName === "string" ? data.clientName : "",
              };
              setFloatingReactions((list) => [...list.slice(-15), incoming]);
            }
            break;
          }
          case "ERROR": {
            if (message.code === "HOST_OFFLINE") {
              setHostOnline(false);
              if (awaitingRef.current) {
                awaitingRef.current = false;
                busyRef.current = false;
                setBusyVideoId(null);
                clearPendingTimer();
                pushNotice(tRef.current("join.hostOfflineSend"), "error");
              }
            }
            break;
          }
          default:
            break;
        }
      },
    });
    relayRef.current = relay;

    return () => {
      relay.close();
      if (relayRef.current === relay) relayRef.current = null;
      if (timeoutRef.current !== undefined) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = undefined;
      }
      awaitingRef.current = false;
      busyRef.current = false;
    };
  }, [hostId, groupNumber, qrToken, joinedName, identity.clientId, clearPendingTimer, pushNotice, requestSync]);

  // ---- Refresh on entry/return and continuously, busy or idle ------------
  useEffect(() => {
    if (!joinedName) return;
    let lastForcedReconnect = 0;
    const forceReconnect = () => {
      const now = Date.now();
      if (now - lastForcedReconnect < 4_000) return;
      lastForcedReconnect = now;
      relayRef.current?.reconnect();
    };
    const onOnline = () => forceReconnect();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) forceReconnect();
      else requestSync();
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const relay = relayRef.current;
      if (!relay || !relay.isOpen()) forceReconnect();
      else requestSync();
    };
    const onFocus = () => {
      requestSync();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    const heartbeat = window.setInterval(() => {
      if (relayRef.current?.isOpen()) requestSync();
    }, 20_000);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(heartbeat);
    };
  }, [joinedName, requestSync]);

  // ---- Host notices ----------------------------------------------------
  noticeTranslatorRef.current = (data: NoticeData) => {
    if (data.code === "REQUEST_ACCEPTED" || data.code === "REQUEST_PENDING" || data.code === "REQUEST_REJECTED") {
      clearPendingTimer();
      awaitingRef.current = false;
      busyRef.current = false;
      setBusyVideoId(null);
    }

    const result = translateNotice(tRef.current, langRef.current, data);
    pushNotice(result.text, result.tone);
  };

  // ---- Derived snapshot views -----------------------------------------
  const groupInfo = snapshot?.groups.find((group) => group.groupNumber === groupNumber);
  const groupEnabled = snapshot ? (groupInfo?.isEnabled ?? false) : true;
  const queue = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.queue
      .filter((item) => item.groupNumber === groupNumber)
      .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status]);
  }, [snapshot, groupNumber]);
  const queuedVideoIds = useMemo(() => new Set(queue.map((item) => item.youtubeVideoId)), [queue]);
  const historySongs = useMemo<YouTubeSearchResult[]>(() => {
    const raw = snapshot?.history ?? [];
    const seen = new Set<string>();
    const list: YouTubeSearchResult[] = [];
    for (const item of raw) {
      if (item.groupNumber !== groupNumber || seen.has(item.youtubeVideoId)) continue;
      seen.add(item.youtubeVideoId);
      list.push({
        videoId: item.youtubeVideoId,
        title: item.songTitle,
        channelName: item.artistName,
        durationSeconds: item.durationSeconds,
        durationText: formatDuration(item.durationSeconds),
        thumbnailUrl: item.thumbnailUrl,
      });
    }
    return list;
  }, [snapshot?.history, groupNumber]);
  const playingItem = queue.find((item) => item.status === "playing") ?? null;
  const playback = snapshot?.playbackByGroup?.[groupNumber] ?? null;
  const hasNext = queue.some((item) => item.status === "approved");
  const nearEndId = snapshot?.nearEndByGroup?.[groupNumber] ?? snapshot?.nearEndItemId;
  const nearEnd = Boolean(playingItem && nearEndId === playingItem.id);
  const relayConnected = relayStatus === "connected";
  const canReachHost = relayConnected && hostOnline;
  const queueFull = Boolean(
    snapshot &&
      snapshot.settings.maxQueuePerGroup > 0 &&
      queue.length >= snapshot.settings.maxQueuePerGroup,
  );
  const stageLyrics = snapshot?.stageLyricsByGroup?.[groupNumber] ?? null;

  // Whenever the host becomes reachable again, pull the latest room immediately.
  useEffect(() => {
    if (canReachHost) requestSync();
  }, [canReachHost, requestSync]);

  // ---- Name gate -------------------------------------------------------
  const saveName = (raw: string): boolean => {
    const name = raw.trim().slice(0, 32);
    if (!name) {
      setNameError(true);
      return false;
    }
    const next: GuestIdentity = { clientId: identity.clientId, name };
    saveGuestIdentity(next);
    setIdentity(next);
    setNameDraft(name);
    setNameError(false);
    return true;
  };

  const handleNameSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (editingName) {
      if (saveName(nameDraft)) setEditingName(false);
      return;
    }
    saveName(nameDraft);
  };

  // ---- Sending to the host --------------------------------------------
  const sendToHost = (data: GuestToHostMessage): boolean => {
    const relay = relayRef.current;
    if (!relay || !relay.isOpen()) return false;
    return relay.send({ type: "TO_HOST", data });
  };

  /** Looks up the picked YouTube clip, then asks the host to queue it. */
  const addSong = async (videoId: string) => {
    if (busyRef.current) return;
    const cleanId = parseYouTubeId(videoId);
    if (!cleanId) {
      pushNotice(t("join.invalidLink"), "error");
      return;
    }
    if (queuedVideoIds.has(cleanId)) return;
    if (!canReachHost) {
      pushNotice(t("join.hostOfflineSend"), "error");
      return;
    }
    if (queueFull) {
      pushNotice(t("join.queueFullHint"), "warn");
      return;
    }

    busyRef.current = true;
    setBusyVideoId(cleanId);
    const result = await lookupVideoInfo(cleanId);
    // The connection dropped (and reset the busy flag) while the lookup was running.
    if (!busyRef.current) return;

    const release = () => {
      busyRef.current = false;
      setBusyVideoId(null);
    };

    if (!result.ok) {
      release();
      pushNotice(
        result.code === "VIDEO_UNAVAILABLE"
          ? t("join.videoUnavailable")
          : result.code === "INVALID_LINK"
            ? t("join.invalidLink")
            : t("join.metadataError"),
        "error",
      );
      return;
    }
    if (!result.video.embeddable) {
      release();
      pushNotice(t("join.notEmbeddable"), "error");
      return;
    }

    if (!sendToHost({ kind: "REQUEST", video: result.video })) {
      release();
      pushNotice(t("join.hostOfflineSend"), "error");
      return;
    }

    haptic("light");
    awaitingRef.current = true;
    clearPendingTimer();
    timeoutRef.current = window.setTimeout(() => {
      timeoutRef.current = undefined;
      if (!awaitingRef.current) return;
      awaitingRef.current = false;
      busyRef.current = false;
      setBusyVideoId(null);
      pushNotice(tRef.current("join.sendTimeout"), "error");
    }, REQUEST_TIMEOUT_MS);
  };

  const sendStageControl = (action: GuestStageAction, value?: number) => {
    if (!canReachHost || !sendToHost({ kind: "CONTROL", action, value })) {
      pushNotice(t("guest.controlDisabledOffline"), "error");
      return;
    }
    haptic("light");
  };

  /** Asks the host to remove or reorder one waiting song in this table's queue. */
  const sendQueueEdit = (action: GuestQueueAction, itemId: string) => {
    if (!canReachHost || !sendToHost({ kind: "QUEUE", action, itemId })) {
      pushNotice(t("guest.queueEditOffline"), "error");
      return;
    }
    haptic("light");
  };

  const sendReaction = (emoji: GuestReaction) => {
    if (!canReachHost || !sendToHost({ kind: "REACTION", emoji })) {
      pushNotice(t("guest.controlDisabledOffline"), "error");
      return;
    }
    haptic("light");
  };

  /** Toggles/styles the web-stage lyrics overlay; host persists and rebroadcasts it. */
  const sendStageLyrics = useCallback(
    (config: StageLyricsConfig): boolean => {
      const relay = relayRef.current;
      if (!canReachHost || !relay || !relay.isOpen()) {
        pushNotice(tRef.current("guest.controlDisabledOffline"), "error");
        return false;
      }
      const sent = relay.send({
        type: "TO_HOST",
        data: {
          kind: "LYRICS",
          enabled: config.enabled,
          mode: config.mode,
          delayMs: config.delayMs,
          songId: config.songId,
        } satisfies GuestToHostMessage,
      });
      if (!sent) pushNotice(tRef.current("guest.controlDisabledOffline"), "error");
      else haptic("light");
      return sent;
    },
    [canReachHost, pushNotice],
  );

  const openLyrics = (song: GuestSongMeta) => {
    setLyricsSong(song);
  };

  // The lyrics preview lives inline on the songs tab (no full-screen window
  // swap). Close it when leaving the tab, and bring it into view when opened.
  useEffect(() => {
    if (tab !== "songs" && lyricsSong) setLyricsSong(null);
  }, [tab, lyricsSong]);

  useEffect(() => {
    if (!lyricsSong || tab !== "songs") return;
    const frame = window.requestAnimationFrame(() => {
      lyricsInlineRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [lyricsSong, tab]);

  // ---- Name gate screen ------------------------------------------------
  if (!joined) {
    return (
      <JoinFrame>
        <section className="glass animate-fade-up mx-auto my-auto w-full max-w-md rounded-3xl p-6 sm:p-8">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="chip chip-brand">
              <Users size={12} />
              {t("join.groupBadge", { n: groupNumber })}
            </span>
            <span className="chip chip-gold">
              <Mic2 size={12} />
              {t("join.kicker")}
            </span>
          </div>
          <div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-violet-400 text-white shadow-lg shadow-brand-500/25">
            <Mic2 size={22} />
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white">{t("join.nameTitle")}</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("join.nameDesc")}</p>

          <form onSubmit={handleNameSubmit} className="mt-5 space-y-3" noValidate>
            <div>
              <label htmlFor="guest-name" className="label">
                {t("join.nameLabel")}
              </label>
              <input
                id="guest-name"
                type="text"
                value={nameDraft}
                maxLength={32}
                autoComplete="nickname"
                enterKeyHint="done"
                placeholder={t("join.namePlaceholder")}
                onChange={(event) => {
                  setNameDraft(event.target.value);
                  if (nameError) setNameError(false);
                }}
                className={`input mt-1.5 ${nameError ? "border-rose-400/70 focus:border-rose-400 focus:ring-rose-400/20" : ""}`}
                aria-invalid={nameError}
                aria-describedby={nameError ? "guest-name-error" : undefined}
              />
              {nameError && (
                <p id="guest-name-error" className="mt-1.5 text-xs font-medium text-rose-300">
                  {t("join.nameRequired")}
                </p>
              )}
            </div>
            <button type="submit" className="btn btn-primary w-full py-3">
              <Send size={16} />
              {t("join.nameButton")}
            </button>
          </form>
        </section>
      </JoinFrame>
    );
  }

  // ---- Joined room -----------------------------------------------------
  const connectionPill = !relayConnected
    ? { label: t("connOffline"), box: "border-rose-400/25 bg-rose-400/10 text-rose-200", icon: WifiOff }
    : hostOnline
      ? { label: t("online"), box: "border-emerald-400/25 bg-emerald-400/10 text-emerald-200", icon: Wifi }
      : { label: t("join.waitingHost"), box: "border-gold-400/25 bg-gold-400/10 text-gold-200", icon: Loader2 };
  const PillIcon = connectionPill.icon;
  const showNav = Boolean(snapshot && groupEnabled);
  // Dock the songs tab to the viewport so the playlist itself scrolls and fills the
  // space between the controls and the bottom nav (inline lyrics keep normal scrolling).
  const songsImmersive = showNav && tab === "songs" && !lyricsSong;

  return (
    <div className={`flex min-h-dvh flex-col ${songsImmersive ? "guest-room-fixed" : ""}`}>
      {/* Compact app bar */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-night-950/85 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-xl items-center gap-2 px-4 py-2.5">
          <Link
            to={buildGuestStagePath(hostId, groupNumber, qrToken)}
            data-testid="guest-home-logo"
            aria-label={t("guest.openStage", { n: groupNumber })}
            title={t("guest.openStage", { n: groupNumber })}
            className="flex min-w-0 items-center gap-2.5"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-violet-400 text-white shadow-lg shadow-brand-500/30">
              <Mic2 size={18} strokeWidth={2.4} />
            </span>
            <span className="truncate font-display text-[15px] leading-none font-bold tracking-tight">
              Janpeng<span className="bg-gradient-to-r from-brand-300 to-gold-300 bg-clip-text text-transparent">Karaoke</span>
            </span>
          </Link>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <span className="hidden sm:contents">
              <InstallButton />
            </span>
            <LanguageToggle />
            <button
              type="button"
              onClick={() => {
                setNameDraft(identity.name);
                setNameError(false);
                setEditingName((open) => !open);
              }}
              disabled={Boolean(busyVideoId)}
              aria-expanded={editingName}
              aria-label={t("join.editName")}
              title={t("join.editName")}
              className="inline-flex h-8 max-w-[5.25rem] items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-semibold text-slate-200 transition hover:border-violet-400/40 hover:bg-violet-500/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70 disabled:opacity-40 sm:max-w-28"
            >
              <Pencil size={12} className="shrink-0 text-brand-300" />
              <span className="truncate">{joinedName}</span>
            </button>
          </div>
        </div>

        {editingName && (
          <form onSubmit={handleNameSubmit} className="border-t border-white/5 bg-[#0b0812]/85" noValidate>
            <div className="mx-auto flex w-full max-w-xl flex-wrap items-center gap-2 px-4 py-2.5">
              <label htmlFor="guest-name-edit" className="sr-only">
                {t("join.nameLabel")}
              </label>
              <input
                id="guest-name-edit"
                type="text"
                value={nameDraft}
                maxLength={32}
                autoFocus
                enterKeyHint="done"
                aria-invalid={nameError}
                placeholder={t("join.namePlaceholder")}
                onChange={(event) => {
                  setNameDraft(event.target.value);
                  if (nameError) setNameError(false);
                }}
                className={`input h-9 min-w-0 flex-1 py-1.5 ${nameError ? "border-rose-400/70" : ""}`}
              />
              <button type="submit" className="btn btn-primary btn-sm h-9">
                {t("join.saveName")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingName(false);
                  setNameDraft(identity.name);
                  setNameError(false);
                }}
                className="btn btn-ghost btn-sm h-9"
              >
                {t("cancel")}
              </button>
              {nameError && (
                <p className="w-full text-xs font-medium text-rose-300">{t("join.nameRequired")}</p>
              )}
            </div>
          </form>
        )}
      </header>

      {showNav ? (
        <main className="mx-auto flex w-full max-w-xl flex-1 flex-col px-4 pt-2.5 pb-2">
          {/* Which table and host this phone belongs to */}
          <div className="mb-2 flex shrink-0 flex-nowrap items-center gap-1.5">
            <span className="chip chip-brand shrink-0">
              <Users size={12} />
              {t("join.groupBadge", { n: groupNumber })}
            </span>
            {snapshot?.hostName && (
              <span className="chip chip-muted min-w-0 max-w-[11rem] shrink">
                <span className="truncate">{t("join.hostLine", { name: snapshot.hostName })}</span>
              </span>
            )}
            <span
              className={`ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-semibold whitespace-nowrap ${connectionPill.box}`}
            >
              <PillIcon size={11} className={PillIcon === Loader2 && relayConnected ? "animate-spin" : ""} />
              {connectionPill.label}
            </span>
          </div>

          {!hostOnline && (
            <div className="mb-2 flex shrink-0 items-start gap-2.5 rounded-2xl border border-gold-400/25 bg-gold-400/10 px-3.5 py-2 text-[12px] leading-relaxed text-gold-100">
              <WifiOff size={16} className="mt-0.5 shrink-0" />
              <p>{t("join.hostOfflineDesc")}</p>
            </div>
          )}

          {tab !== "queue" && <GuestNowPlaying playing={playingItem} playback={playback} t={t} />}

          {tab === "songs" && (
            <>
              {lyricsSong && (
                <div
                  ref={lyricsInlineRef}
                  data-testid="guest-song-lyrics-inline"
                  className="mb-3 shrink-0 scroll-mt-20"
                >
                  <KaraokeLyrics
                    key={lyricsSong.videoId}
                    variant="embedded"
                    showTimingOffset
                    displayMode={lyricsMode}
                    title={lyricsSong.title}
                    artist={lyricsSong.artist}
                    durationSeconds={lyricsSong.durationSeconds}
                    elapsed={
                      playingItem && playback && playingItem.youtubeVideoId === lyricsSong.videoId
                        ? playback.elapsed
                        : 0
                    }
                    isPlaying={Boolean(
                      playingItem && playback?.isPlaying && playingItem.youtubeVideoId === lyricsSong.videoId,
                    )}
                    t={t}
                    onClose={() => setLyricsSong(null)}
                  />
                </div>
              )}
              <GuestSongsTab
                t={t}
                online={canReachHost}
                queuedVideoIds={queuedVideoIds}
                historySongs={historySongs}
                pendingVideoId={busyVideoId}
                onAdd={(videoId) => void addSong(videoId)}
                onLyrics={openLyrics}
              />
            </>
          )}

          {tab === "queue" && (
            <GuestQueueTab
              t={t}
              groupNumber={groupNumber}
              queue={queue}
              playing={playingItem}
              nearEnd={nearEnd}
              clientId={identity.clientId}
              online={canReachHost}
              onEditQueue={sendQueueEdit}
              onBrowse={() => setTab("songs")}
            />
          )}

          {tab === "controls" && (
            <GuestControlsTab
              t={t}
              groupNumber={groupNumber}
              queue={queue}
              playing={playingItem}
              playback={playback}
              hasNext={hasNext}
              online={canReachHost}
              onControl={(action) => sendStageControl(action)}
              onVolume={(value) => sendStageControl("volume", value)}
              onReaction={sendReaction}
              lyricsMode={lyricsMode}
              onLyricsModeChange={setLyricsMode}
              stageLyrics={stageLyrics}
              onStageLyricsChange={sendStageLyrics}
            />
          )}
        </main>
      ) : (
        <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-8">
          {!snapshot ? (
            hostOnline ? (
              <div className="glass grid min-h-64 place-items-center rounded-3xl p-6 text-center">
                <div>
                  <Loader2 size={30} className="mx-auto animate-spin text-brand-300" />
                  <p className="mt-3 text-sm text-slate-300">{t("connecting")}</p>
                </div>
              </div>
            ) : (
              <div className="glass grid min-h-64 place-items-center rounded-3xl p-6 text-center">
                <div className="max-w-sm">
                  <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gold-400/10 text-gold-300">
                    <Radio size={26} className="animate-pulse" />
                  </div>
                  <h2 className="font-display text-xl font-semibold text-white">{t("join.hostOfflineTitle")}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("join.hostOfflineDesc")}</p>
                  <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300">
                    <Loader2 size={13} className="animate-spin" />
                    {relayConnected ? t("join.waitingHost") : t("connecting")}
                  </p>
                </div>
              </div>
            )
          ) : (
            <div className="glass grid min-h-64 place-items-center rounded-3xl p-6 text-center">
              <div className="max-w-sm">
                <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gold-400/10 text-gold-300">
                  <Clock3 size={26} />
                </div>
                <h2 className="font-display text-xl font-semibold text-white">{t("join.groupDisabledTitle")}</h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("join.groupDisabledDesc")}</p>
              </div>
            </div>
          )}
        </main>
      )}

      {showNav && (
        <GuestBottomNav tab={tab} onChange={setTab} queueCount={queue.length} t={t} />
      )}

      {/* Floating emoji relayed by the host */}
      <FloatingReactionsLayer items={floatingReactions} onDone={removeFloatingReaction} />

      {notice && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-[55] flex justify-center px-4">
          <div
            key={notice.id}
            role="status"
            aria-live="polite"
            className={`animate-fade-up pointer-events-auto flex max-w-md items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm leading-snug shadow-2xl backdrop-blur ${NOTICE_BOX[notice.tone]}`}
          >
            {notice.tone === "ok" ? (
              <CheckCircle2 size={17} className="mt-0.5 shrink-0" />
            ) : notice.tone === "warn" ? (
              <AlertTriangle size={17} className="mt-0.5 shrink-0" />
            ) : notice.tone === "error" ? (
              <XCircle size={17} className="mt-0.5 shrink-0" />
            ) : (
              <Info size={17} className="mt-0.5 shrink-0" />
            )}
            <span className="flex-1">{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label={t("close")}
              className="-mr-1 rounded-lg p-0.5 opacity-60 transition hover:opacity-100"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
