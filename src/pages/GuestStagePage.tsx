import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ListMusic,
  Loader2,
  Mic2,
  Music2,
  Pause,
  Play,
  Radio,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { PublicSnapshot } from "../db/types";
import { loadGuestIdentity } from "../db/localDb";
import { useI18n } from "../i18n/i18n";
import { defaultStageLyricsConfig } from "../lib/lyricsDisplay";
import { formatDuration } from "../lib/format";
import { haptic } from "../lib/native";
import type { GuestStageAction, GuestToHostMessage, ServerMessage } from "../net/protocol";
import { openRelay, resolveRelayUrl, type RelayHandle, type RelayStatus } from "../net/relayClient";
import { KaraokeLyrics } from "../components/KaraokeLyrics";
import { YouTubePlayer, type PlayerControls } from "../components/YouTubePlayer";
import { usePlaybackClock } from "../guest/usePlaybackClock";
import {
  buildGuestRoomPath,
  buildGuestStagePath,
  type GuestStageLink,
} from "../guest/stageLink";

const UNMUTE_DRIFT_SECONDS = 2.5;

/**
 * Live, read-only mirror of one table's stage that opens from the guest room's
 * logo. It joins the host channel as a guest so no host state is created on
 * the phone; play/pause and skip buttons still drive the real stage.
 */
export function GuestStagePage({ hostId, groupNumber, qrToken }: GuestStageLink) {
  const { t } = useI18n();
  const identity = useMemo(() => loadGuestIdentity(), []);
  const clientName = identity.name.trim() || "Guest";
  const roomPath = buildGuestRoomPath(hostId, groupNumber, qrToken);
  const stagePath = buildGuestStagePath(hostId, groupNumber, qrToken);

  const [relayStatus, setRelayStatus] = useState<RelayStatus>("reconnecting");
  const [hostOnline, setHostOnline] = useState(false);
  const [snapshot, setSnapshot] = useState<PublicSnapshot | null>(null);
  const [expired, setExpired] = useState(false);
  const relayRef = useRef<RelayHandle | null>(null);

  const requestSync = useCallback((): boolean => {
    const relay = relayRef.current;
    if (!relay || !relay.isOpen()) return false;
    return relay.send({ type: "TO_HOST", data: { kind: "SYNC" } satisfies GuestToHostMessage });
  }, []);

  // ---- Relay connection: guest on the host's channel, same as the room ----
  useEffect(() => {
    setRelayStatus("reconnecting");
    setHostOnline(false);
    setExpired(false);
    const relay = openRelay({
      url: resolveRelayUrl(),
      hello: () => ({
        type: "GUEST_HELLO",
        channel: hostId,
        group: groupNumber,
        clientId: identity.clientId,
        clientName,
        token: qrToken,
      }),
      onStatus: (next) => {
        setRelayStatus(next);
        if (next === "reconnecting") setHostOnline(false);
      },
      onMessage: (raw) => {
        if (!raw || typeof raw !== "object") return;
        const message = raw as ServerMessage;
        switch (message.type) {
          case "WELCOME":
            setRelayStatus("connected");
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
              setExpired(false);
            } else if (
              data.kind === "NOTICE" &&
              data.code === "REQUEST_REJECTED" &&
              data.reason === "INVALID_QR"
            ) {
              setExpired(true);
            }
            break;
          }
          case "ERROR":
            if (message.code === "HOST_OFFLINE") setHostOnline(false);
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
  }, [hostId, groupNumber, qrToken, clientName, identity.clientId, requestSync]);

  // ---- Refresh on entry/return and while visible -------------------------
  useEffect(() => {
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
    const onFocus = () => requestSync();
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
  }, [requestSync]);

  // ---- Derived stage state for this table only ---------------------------
  const queue = useMemo(
    () => (snapshot ? snapshot.queue.filter((item) => item.groupNumber === groupNumber) : []),
    [snapshot, groupNumber],
  );
  const playing = queue.find((item) => item.status === "playing") ?? null;
  const approved = queue.filter((item) => item.status === "approved");
  const groupInfo = snapshot?.groups.find((group) => group.groupNumber === groupNumber);
  const playback = snapshot?.playbackByGroup?.[groupNumber] ?? null;
  const isPlaying = Boolean(playing && playback?.isPlaying);
  const duration = Math.max(0, playback?.duration || playing?.durationSeconds || 0);
  const elapsed = usePlaybackClock(playback, Boolean(playing));
  const clampedElapsed = Math.min(duration || elapsed, Math.max(0, elapsed));
  const percent = duration > 0 ? Math.min(100, Math.max(0, (clampedElapsed / duration) * 100)) : 0;
  const stageLyrics = snapshot?.stageLyricsByGroup?.[groupNumber] ?? defaultStageLyricsConfig();
  const overlayDelayMs = playing && stageLyrics.songId === playing.id ? stageLyrics.delayMs : 0;
  const canControl = relayStatus === "connected" && hostOnline;
  const playingId = playing?.id ?? null;

  // ---- Mirror the host's YouTube position locally (muted by default) -----
  const controlsRef = useRef<PlayerControls | null>(null);
  const localElapsedRef = useRef(0);
  const hostElapsedRef = useRef(clampedElapsed);
  const hostPlayingRef = useRef(isPlaying);
  hostElapsedRef.current = clampedElapsed;
  hostPlayingRef.current = isPlaying;

  const [audioEnabled, setAudioEnabled] = useState(false);
  const audioEnabledRef = useRef(audioEnabled);
  audioEnabledRef.current = audioEnabled;

  useEffect(() => {
    controlsRef.current = null;
    localElapsedRef.current = 0;
  }, [playingId]);

  const handleReady = useCallback((controls: PlayerControls) => {
    controlsRef.current = controls;
    controls.setVolume(100);
    if (audioEnabledRef.current) controls.unMute();
    else controls.mute();
    try {
      controls.seekTo(hostElapsedRef.current);
    } catch {
      /* player not ready */
    }
    if (hostPlayingRef.current) controls.play();
    else controls.pause();
  }, []);

  const shouldAutoplay = useCallback(() => hostPlayingRef.current, []);

  const handleProgress = useCallback((elapsedSeconds: number) => {
    localElapsedRef.current = elapsedSeconds;
  }, []);

  const handleEnded = useCallback(() => {
    /* The host owns song advancement; the next snapshot updates this view. */
  }, []);

  const handleError = useCallback(() => {
    /* Keep the stage artwork visible if the embed is unavailable. */
  }, []);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    if (isPlaying) controls.play();
    else controls.pause();
  }, [isPlaying, playingId]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !playingId) return;
    if (Math.abs(localElapsedRef.current - hostElapsedRef.current) > UNMUTE_DRIFT_SECONDS) {
      controls.seekTo(hostElapsedRef.current);
    }
  }, [clampedElapsed, playingId]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    if (audioEnabled) controls.unMute();
    else controls.mute();
  }, [audioEnabled, playingId]);

  const sendControl = (action: GuestStageAction) => {
    const relay = relayRef.current;
    if (!canControl || !relay || !relay.isOpen()) return;
    relay.send({ type: "TO_HOST", data: { kind: "CONTROL", action } satisfies GuestToHostMessage });
    haptic("light");
  };

  const header = (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-night-950/90 backdrop-blur-xl">
      <div className="mx-auto flex w-full max-w-5xl items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-5">
        <Link
          to={roomPath}
          data-testid="guest-stage-back"
          aria-label={t("guest.stageBack")}
          title={t("guest.stageBack")}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-200 transition hover:border-violet-400/40 hover:bg-violet-500/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70"
        >
          <ArrowLeft size={18} />
        </Link>
        <Link
          to={stagePath}
          className="flex min-w-0 flex-1 items-center gap-2"
          title={t("guest.stageTitle", { n: groupNumber })}
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-violet-400 text-white shadow-lg shadow-brand-500/30">
            <Mic2 size={16} strokeWidth={2.4} />
          </span>
          <span className="min-w-0">
            <span className="block truncate font-display text-[14px] leading-tight font-bold tracking-tight">
              Janpeng
              <span className="bg-gradient-to-r from-brand-300 to-gold-300 bg-clip-text text-transparent">
                Karaoke
              </span>
            </span>
            <span className="block truncate text-[10px] leading-tight text-slate-400">
              {t("guest.stageTitle", { n: groupNumber })}
              {snapshot?.hostName ? ` · ${snapshot.hostName}` : ""}
            </span>
          </span>
        </Link>
        <span
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold ${
            hostOnline
              ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200"
              : "border-rose-400/30 bg-rose-400/10 text-rose-200"
          }`}
          title={hostOnline ? t("online") : t("offline")}
        >
          {hostOnline ? <Wifi size={13} /> : <WifiOff size={13} />}
          <span className="hidden sm:inline">{hostOnline ? t("online") : t("offline")}</span>
        </span>
      </div>
    </header>
  );

  if (expired) {
    return (
      <div className="flex min-h-dvh flex-col" data-testid="guest-stage-page">
        {header}
        <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-8">
          <div className="glass grid min-h-64 place-items-center rounded-3xl p-6 text-center">
            <div className="max-w-sm">
              <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-rose-500/15 text-rose-300">
                <WifiOff size={26} />
              </div>
              <h1 className="font-display text-xl font-semibold text-white">{t("guest.stageExpiredTitle")}</h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("guest.stageExpiredDesc")}</p>
              <Link to="/" className="btn btn-primary mt-5">
                <ArrowLeft size={16} />
                {t("join.backHome")}
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="flex min-h-dvh flex-col" data-testid="guest-stage-page">
        {header}
        <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-8">
          <div className="glass grid min-h-64 place-items-center rounded-3xl p-6 text-center">
            {hostOnline ? (
              <div>
                <Loader2 size={30} className="mx-auto animate-spin text-brand-300" />
                <p className="mt-3 text-sm text-slate-300">{t("connecting")}</p>
              </div>
            ) : (
              <div className="max-w-sm">
                <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gold-400/10 text-gold-300">
                  <Radio size={26} className="animate-pulse" />
                </div>
                <h2 className="font-display text-xl font-semibold text-white">{t("join.hostOfflineTitle")}</h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("join.hostOfflineDesc")}</p>
                <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300">
                  <Loader2 size={13} className="animate-spin" />
                  {relayStatus === "connected" ? t("join.waitingHost") : t("connecting")}
                </p>
              </div>
            )}
          </div>
        </main>
      </div>
    );
  }

  if (groupInfo && !groupInfo.isEnabled) {
    return (
      <div className="flex min-h-dvh flex-col" data-testid="guest-stage-page">
        {header}
        <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-8">
          <div className="glass grid min-h-64 place-items-center rounded-3xl p-6 text-center">
            <div className="max-w-sm">
              <h2 className="font-display text-xl font-semibold text-white">{t("join.groupDisabledTitle")}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("join.groupDisabledDesc")}</p>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col" data-testid="guest-stage-page">
      {header}
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-3 px-3 py-3 sm:gap-4 sm:px-5 sm:py-4">
        {/* Live stage viewport reflecting the table's own stage */}
        <section
          data-testid="guest-stage-viewport"
          data-group={groupNumber}
          className="relative aspect-video w-full overflow-hidden rounded-3xl border border-white/10 bg-black shadow-2xl"
        >
          {playing ? (
            <>
              <div
                className="absolute inset-0 scale-105 bg-cover bg-center opacity-25 blur-[1px]"
                style={{ backgroundImage: `url("${playing.thumbnailUrl}")` }}
                aria-hidden="true"
              />
              <YouTubePlayer
                key={playing.id}
                videoId={playing.youtubeVideoId}
                onReady={handleReady}
                shouldAutoplay={shouldAutoplay}
                onProgress={handleProgress}
                onEnded={handleEnded}
                onError={handleError}
              />
              {stageLyrics.enabled && (
                <KaraokeLyrics
                  key={playing.id}
                  variant="overlay"
                  showTimingOffset={false}
                  delayMsOverride={overlayDelayMs}
                  displayMode={stageLyrics.mode}
                  title={playing.songTitle}
                  artist={playing.artistName}
                  durationSeconds={playing.durationSeconds || duration}
                  elapsed={clampedElapsed}
                  isPlaying={isPlaying}
                  t={t}
                  onClose={() => {}}
                />
              )}
              <div className="pointer-events-none absolute top-3 left-3 z-20 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/60 px-2.5 py-1 text-[10px] font-bold tracking-[0.08em] text-white uppercase backdrop-blur-sm">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${isPlaying ? "animate-pulse bg-emerald-400" : "bg-amber-300"}`}
                  />
                  {isPlaying ? t("guest.stageLive") : t("guest.paused")}
                </span>
                {!audioEnabled && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/55 px-2 py-1 text-[10px] font-semibold text-slate-200 backdrop-blur-sm">
                    <VolumeX size={11} />
                    {t("guest.stageSoundOff")}
                  </span>
                )}
              </div>
            </>
          ) : (
            <>
              <div
                className="absolute inset-0 bg-cover bg-center"
                style={{ backgroundImage: "url('/stage-backdrop.svg')" }}
                aria-hidden="true"
              />
              <div
                className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(7,5,12,0.55),rgba(7,5,12,0.28)_38%,rgba(7,5,12,0.86))]"
                aria-hidden="true"
              />
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 px-4 text-center">
                <Music2 size={28} className="text-violet-300" />
                <h2 className="font-display text-lg font-semibold text-white sm:text-xl">{t("stage.emptyTitle")}</h2>
                <p className="text-xs text-slate-400">{t("guest.noSongShort")}</p>
                {approved.length > 0 && (
                  <button
                    type="button"
                    onClick={() => sendControl("toggle")}
                    disabled={!canControl}
                    className="btn btn-primary mt-1 px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Play size={15} fill="currentColor" />
                    {t("stage.playNext")} ({approved.length})
                  </button>
                )}
              </div>
            </>
          )}
        </section>

        {/* Now playing + remote controls */}
        <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-3.5 sm:p-4">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold tracking-[0.14em] text-brand-300 uppercase">
                <span>{playing ? (isPlaying ? t("guest.nowPlaying") : t("guest.paused")) : t("stage.emptyTitle")}</span>
                <span className="text-slate-600">·</span>
                <span className="font-semibold tracking-normal text-slate-400 normal-case">
                  {t("guest.group", { n: groupNumber })}
                </span>
              </div>
              <h1
                data-testid="guest-stage-playing-title"
                className="mt-1 font-display text-base leading-snug font-semibold text-white sm:text-lg"
              >
                {playing ? playing.songTitle : t("guest.noSongShort")}
              </h1>
              {playing && (
                <p className="mt-0.5 truncate text-xs text-slate-400">
                  {playing.artistName && <span>{playing.artistName} · </span>}
                  <span>{t("guest.requestedBy", { name: playing.clientName })}</span>
                </p>
              )}
            </div>
            {playing && (
              <span className="chip chip-muted shrink-0 tabular-nums">
                {formatDuration(clampedElapsed)} / {formatDuration(duration)}
              </span>
            )}
          </div>

          {playing && (
            <>
              <div
                role="progressbar"
                aria-label={t("guest.progressLabel")}
                aria-valuemin={0}
                aria-valuemax={Math.max(1, Math.round(duration))}
                aria-valuenow={Math.min(Math.round(duration), Math.round(clampedElapsed))}
                className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-brand-400 via-fuchsia-400 to-aqua-400 transition-[width] duration-300 ease-linear"
                  style={{ width: `${percent}%` }}
                />
              </div>

              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  data-testid="guest-stage-previous"
                  onClick={() => sendControl("previous")}
                  disabled={!canControl}
                  aria-label={t("guest.controlPrevious")}
                  title={t("guest.controlPrevious")}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-200 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <SkipBack size={17} />
                </button>
                <button
                  type="button"
                  data-testid="guest-stage-play-toggle"
                  onClick={() => sendControl("toggle")}
                  disabled={!canControl}
                  aria-label={isPlaying ? t("guest.controlPause") : t("guest.controlPlay")}
                  title={isPlaying ? t("guest.controlPause") : t("guest.controlPlay")}
                  className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-violet-400/50 bg-gradient-to-b from-[#7c3aed] to-[#5b21b6] text-white shadow-lg shadow-violet-500/25 transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
                </button>
                <button
                  type="button"
                  data-testid="guest-stage-next"
                  onClick={() => sendControl("next")}
                  disabled={!canControl || (!playing && approved.length === 0)}
                  aria-label={t("guest.controlNext")}
                  title={t("guest.controlNext")}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-200 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <SkipForward size={17} />
                </button>
                <button
                  type="button"
                  data-testid="guest-stage-sound-toggle"
                  onClick={() => setAudioEnabled((enabled) => !enabled)}
                  disabled={!playing}
                  aria-pressed={audioEnabled}
                  aria-label={audioEnabled ? t("guest.stageSoundOff") : t("guest.stageSoundOn")}
                  title={audioEnabled ? t("guest.stageSoundOff") : t("guest.stageSoundOn")}
                  className={`ml-auto inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70 disabled:cursor-not-allowed disabled:opacity-40 ${
                    audioEnabled
                      ? "border-aqua-400/50 bg-aqua-400/15 text-aqua-100"
                      : "border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/10"
                  }`}
                >
                  {audioEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
                  <span className="hidden md:inline">
                    {audioEnabled ? t("guest.stageSoundOff") : t("guest.stageSoundOn")}
                  </span>
                </button>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                {t("guest.stageControlsHint", { n: groupNumber })}
              </p>
            </>
          )}
        </div>

        {approved.length > 0 && (
          <div className="rounded-2xl border border-white/10 bg-white/[0.025] px-3.5 py-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold tracking-[0.14em] text-slate-400 uppercase">
              <ListMusic size={13} className="text-violet-300" />
              {t("stage.nextUp")}
              {approved.length > 1 ? ` (${approved.length})` : ""}
            </div>
            <div className="mt-2 flex items-center gap-3">
              <img
                src={approved[0].thumbnailUrl}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
                className="h-10 w-16 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-white">{approved[0].songTitle}</p>
                <p className="truncate text-[11px] text-slate-400">
                  {approved[0].artistName || t("guest.requestedBy", { name: approved[0].clientName })}
                </p>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
