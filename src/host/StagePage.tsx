import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  BellRing,
  ListMusic,
  MicVocal,
  MoonStar,
  Music2,
  Pause,
  Play,
  Power,
  SkipForward,
  TriangleAlert,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useI18n, type Translate } from "../i18n/i18n";
import { useHost } from "./HostContext";
import {
  YouTubePlayer,
  type PlayerControls,
  type PlayerPlaybackState,
} from "../components/YouTubePlayer";
import { KaraokeLyrics } from "../components/KaraokeLyrics";
import { StageLyricsCaption } from "../components/StageLyricsCaption";
import { FloatingReactionsLayer } from "../components/FloatingReaction";
import type { GuestFloatingReaction } from "../guest/types";
import { formatDuration } from "../lib/format";
import type { QueueItemRow } from "../db/types";
import { GROUP_COUNT } from "../db/schema";
import { approvedItems, historyItems, pendingItems, playingItem } from "../queue/engine";
import { haptic } from "../lib/native";

const VOLUME_STORAGE_KEY = "janpengkaraoke.volume";
const STAGE_LYRICS_STORAGE_KEY = "janpengkaraoke.stageLyrics.v1";

/** Stage lyrics are on by default; hosts can hide them and the choice is remembered. */
function loadStageLyricsVisible(): boolean {
  try {
    return window.localStorage.getItem(STAGE_LYRICS_STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

function saveStageLyricsVisible(visible: boolean) {
  try {
    window.localStorage.setItem(STAGE_LYRICS_STORAGE_KEY, visible ? "1" : "0");
  } catch {
    /* storage blocked: keep the choice for this session */
  }
}

function loadVolume(): number {
  try {
    const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw !== null) {
      const value = Number(raw);
      if (Number.isFinite(value)) return Math.min(100, Math.max(0, Math.round(value)));
    }
  } catch {
    /* storage blocked: use the default */
  }
  return 85;
}

/** One independent stage (group) with its own YouTube player and queue. */
function StagePanel({ groupNumber, active }: { groupNumber: number; active: boolean }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const standby = searchParams.get("standby") === "1";
  const {
    state,
    nearEndByGroup,
    markNearEnd,
    pushToast,
    skipCurrent,
    playNext,
    playPrevious,
    handleVideoEnded,
    subscribeStageCommand,
    subscribeStageReaction,
    reportStagePlayback,
  } = useHost();
  const playing = useMemo(() => playingItem(state.queue, groupNumber), [state.queue, groupNumber]);
  const approved = useMemo(() => approvedItems(state.queue, groupNumber), [state.queue, groupNumber]);
  const pending = useMemo(() => pendingItems(state.queue, groupNumber), [state.queue, groupNumber]);
  const hasCompletedSong = useMemo(
    () => historyItems(state.queue, groupNumber).some((item) => item.status === "completed"),
    [state.queue, groupNumber],
  );
  const nearEndItemId = nearEndByGroup[groupNumber] ?? null;

  const [progress, setProgress] = useState({ elapsed: 0, duration: 0 });
  const [videoError, setVideoError] = useState<{ id: string; code: number } | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(() => loadVolume());
  const [muted, setMuted] = useState(false);
  const [floatingReactions, setFloatingReactions] = useState<GuestFloatingReaction[]>([]);

  const controlsRef = useRef<PlayerControls | null>(null);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  /**
   * Only the stage on screen may make sound. Every other stage is paused AND
   * muted, so two stages can never play over each other; when the host comes
   * back, the song continues exactly where it stopped.
   */
  const audible = active && !standby;
  const audibleRef = useRef(audible);
  /** True after the host pressed pause on this stage; switching stages keeps it paused. */
  const userPausedRef = useRef(false);
  volumeRef.current = volume;
  mutedRef.current = muted;
  audibleRef.current = audible;

  const playingId = playing?.id ?? null;

  useEffect(() => {
    setProgress({ elapsed: 0, duration: 0 });
    setVideoError(null);
    setIsPlaying(false);
    controlsRef.current = null;
    userPausedRef.current = false;
  }, [playingId]);

  const applyAudibility = useCallback((controls: PlayerControls) => {
    if (audibleRef.current) {
      controls.setVolume(volumeRef.current);
      if (mutedRef.current) controls.mute();
      else controls.unMute();
      if (!userPausedRef.current) controls.play();
    } else {
      controls.mute();
      controls.pause();
    }
  }, []);

  const applyVolume = useCallback((next: number) => {
    const value = Math.min(100, Math.max(0, Math.round(next)));
    setVolume(value);
    volumeRef.current = value;
    try {
      window.localStorage.setItem(VOLUME_STORAGE_KEY, String(value));
    } catch {
      /* ignore */
    }
    controlsRef.current?.setVolume(value);
    if (mutedRef.current && value > 0) {
      mutedRef.current = false;
      setMuted(false);
      controlsRef.current?.unMute();
    }
  }, []);

  const handleReady = useCallback(
    (controls: PlayerControls) => {
      controlsRef.current = controls;
      applyAudibility(controls);
    },
    [applyAudibility],
  );

  const handleShouldAutoplay = useCallback(() => audibleRef.current && !userPausedRef.current, []);

  const handlePlaybackState = useCallback((next: PlayerPlaybackState) => {
    setIsPlaying(next === "playing");
    // A hidden stage must stay silent even if YouTube resumes on its own (e.g. after buffering).
    if (next === "playing" && !audibleRef.current) {
      controlsRef.current?.mute();
      controlsRef.current?.pause();
    }
  }, []);

  const handleProgress = useCallback((elapsed: number, duration: number) => {
    const safeElapsed = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
    const safeDuration = Number.isFinite(duration) ? Math.max(0, duration) : 0;
    setProgress((previous) => {
      if (Math.abs(previous.elapsed - safeElapsed) < 0.2 && previous.duration === safeDuration) {
        return previous;
      }
      return { elapsed: safeElapsed, duration: safeDuration };
    });
  }, []);

  useEffect(() => {
    const controls = controlsRef.current;
    if (controls) applyAudibility(controls);
  }, [audible, applyAudibility]);

  const handleTogglePlay = useCallback(() => {
    if (!playing) {
      if (approved.length > 0) playNext(groupNumber);
      else pushToast(t("stage.noNextToast"), "warn");
      return;
    }
    const controls = controlsRef.current;
    if (!controls) return;
    haptic("light");
    if (isPlaying) {
      userPausedRef.current = true;
      controls.pause();
    } else {
      userPausedRef.current = false;
      controls.play();
    }
  }, [playing, approved.length, playNext, pushToast, t, isPlaying, groupNumber]);

  const handleNext = useCallback(() => {
    haptic("light");
    if (playing) skipCurrent(groupNumber);
    else if (approved.length > 0) playNext(groupNumber);
    else pushToast(t("stage.noNextToast"), "warn");
  }, [playing, skipCurrent, groupNumber, approved.length, playNext, pushToast, t]);

  const handleRestart = useCallback(() => {
    haptic("light");
    controlsRef.current?.seekTo(0);
    setProgress((previous) => ({ ...previous, elapsed: 0 }));
  }, []);

  /** Like a music player: late in the song restart it, near the start jump to the previous one. */
  const handlePrevious = useCallback(() => {
    if (!playing) {
      handleRestart();
      return;
    }
    if (hasCompletedSong && progress.elapsed <= 3) playPrevious(groupNumber);
    else handleRestart();
  }, [playing, hasCompletedSong, progress.elapsed, playPrevious, groupNumber, handleRestart]);

  // Guest phones can drive this stage while connected with its current QR.
  useEffect(
    () =>
      subscribeStageCommand(groupNumber, (command) => {
        if (command.action === "toggle") handleTogglePlay();
        else if (command.action === "next") handleNext();
        else if (command.action === "previous") handlePrevious();
        else if (command.action === "volume") applyVolume(command.value ?? 0);
      }),
    [subscribeStageCommand, groupNumber, handleTogglePlay, handleNext, handlePrevious, applyVolume],
  );

  const removeFloatingReaction = useCallback((id: string) => {
    setFloatingReactions((list) => list.filter((item) => item.id !== id));
  }, []);

  useEffect(
    () =>
      subscribeStageReaction(groupNumber, (reaction) => {
        setFloatingReactions((list) => [...list.slice(-15), reaction]);
      }),
    [subscribeStageReaction, groupNumber],
  );

  // ---- Mirror live player state to phones (about once a second) ----------
  const playbackRef = useRef({ elapsed: 0, duration: 0, isPlaying: false, volume: 85, muted: false });
  const lastReportAtRef = useRef(0);
  playbackRef.current = {
    elapsed: progress.elapsed,
    duration: progress.duration || playing?.durationSeconds || 0,
    isPlaying,
    volume,
    muted,
  };

  useEffect(() => {
    lastReportAtRef.current = Date.now();
    reportStagePlayback(groupNumber, {
      elapsed: 0,
      duration: playing?.durationSeconds ?? 0,
      isPlaying: false,
      volume: volumeRef.current,
      muted: mutedRef.current,
    });
  }, [playingId, groupNumber, playing?.durationSeconds, reportStagePlayback]);

  useEffect(() => {
    reportStagePlayback(groupNumber, {
      elapsed: playbackRef.current.elapsed,
      duration: playbackRef.current.duration,
      isPlaying,
      volume,
      muted,
    });
  }, [groupNumber, reportStagePlayback, isPlaying, volume, muted, playing?.durationSeconds]);

  useEffect(() => {
    const now = Date.now();
    if (now - lastReportAtRef.current < 900) return;
    lastReportAtRef.current = now;
    reportStagePlayback(groupNumber, playbackRef.current);
  }, [groupNumber, reportStagePlayback, progress]);

  const activeError = playing && videoError?.id === playing.id ? videoError : null;
  const remainingSeconds = Math.max(
    0,
    Math.ceil((progress.duration || playing?.durationSeconds || 0) - progress.elapsed),
  );
  const nearEndActive = Boolean(playing && nearEndItemId === playing.id);

  return (
    <div className={active ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
      <StageView
      t={t}
      active={active}
      standby={standby}
      onResume={() => navigate(`/stage/${groupNumber}`, { replace: true })}
      playing={playing}
      approved={approved}
      pending={pending}
      nearEndItemId={nearEndItemId}
      notifyBeforeEndSec={state.profile.settings.notifyBeforeEndSec}
      progress={progress}
      onProgress={handleProgress}
      onSeek={(seconds) => {
        setProgress((previous) => ({ ...previous, elapsed: seconds }));
        controlsRef.current?.seekTo(seconds);
      }}
      activeError={activeError}
      onError={(code) => {
        if (playing) setVideoError({ id: playing.id, code });
      }}
      isPlaying={isPlaying}
      volume={volume}
      muted={muted}
      onVolumeChange={applyVolume}
      onToggleMute={() => {
        setMuted((previous) => {
          const next = !previous;
          mutedRef.current = next;
          if (next) controlsRef.current?.mute();
          else controlsRef.current?.unMute();
          return next;
        });
      }}
      onReady={handleReady}
      shouldAutoplay={handleShouldAutoplay}
      onPlaybackState={handlePlaybackState}
      onVideoEnded={() => handleVideoEnded(groupNumber)}
      onTogglePlay={handleTogglePlay}
      onNext={handleNext}
      onMarkNearEnd={(id) => markNearEnd(id, groupNumber)}
      onNearEndToast={() => pushToast(t("stage.nearEndToast", { n: groupNumber }), "warn")}
      remainingSeconds={remainingSeconds}
      nearEndActive={nearEndActive}
      floatingReactions={floatingReactions}
      onReactionDone={removeFloatingReaction}
      />
    </div>
  );
}

export function StagePage() {
  const { activeGroup } = useHost();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {Array.from({ length: GROUP_COUNT }, (_, index) => index + 1).map((groupNumber) => (
        <StagePanel key={groupNumber} groupNumber={groupNumber} active={groupNumber === activeGroup} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Presentational stage screen                                         */
/* ------------------------------------------------------------------ */

interface StageViewProps {
  t: Translate;
  /** Only the stage on screen shows its lyrics band (and fetches lyrics). */
  active: boolean;
  standby: boolean;
  onResume: () => void;
  playing: QueueItemRow | null;
  approved: QueueItemRow[];
  pending: QueueItemRow[];
  nearEndItemId: string | null;
  notifyBeforeEndSec: number;
  progress: { elapsed: number; duration: number };
  onProgress: (elapsed: number, duration: number) => void;
  onSeek: (seconds: number) => void;
  activeError: { id: string; code: number } | null;
  onError: (code: number) => void;
  isPlaying: boolean;
  volume: number;
  muted: boolean;
  onVolumeChange: (value: number) => void;
  onToggleMute: () => void;
  onReady: (controls: PlayerControls) => void;
  shouldAutoplay: () => boolean;
  onPlaybackState: (state: PlayerPlaybackState) => void;
  onVideoEnded: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onMarkNearEnd: (id: string) => void;
  onNearEndToast: () => void;
  remainingSeconds: number;
  nearEndActive: boolean;
  floatingReactions: GuestFloatingReaction[];
  onReactionDone: (id: string) => void;
}

function StageView({
  t,
  active,
  standby,
  onResume,
  playing,
  approved,
  pending,
  nearEndItemId,
  notifyBeforeEndSec,
  progress,
  onProgress,
  onSeek,
  activeError,
  onError,
  isPlaying,
  volume,
  muted,
  onVolumeChange,
  onToggleMute,
  onReady,
  shouldAutoplay,
  onPlaybackState,
  onVideoEnded,
  onTogglePlay,
  onNext,
  onMarkNearEnd,
  onNearEndToast,
  remainingSeconds,
  nearEndActive,
  floatingReactions,
  onReactionDone,
}: StageViewProps) {
  /** Full lyrics panel (search + version list) covering the video. */
  const [lyricsOpen, setLyricsOpen] = useState(false);
  /** Lyrics band under the video, on by default and remembered per browser. */
  const [stageLyricsVisible, setStageLyricsVisible] = useState(() => loadStageLyricsVisible());

  useEffect(() => {
    if (!playing) setLyricsOpen(false);
  }, [playing]);

  const lyricsShown = Boolean(playing && (lyricsOpen || stageLyricsVisible));
  const showLyricsCaption = Boolean(
    active && playing && stageLyricsVisible && !lyricsOpen && !standby && !activeError,
  );

  const handleToggleLyrics = () => {
    if (!playing) return;
    if (lyricsOpen) {
      // While the full panel is open this button hides lyrics on stage completely.
      setLyricsOpen(false);
      setStageLyricsVisible(false);
      saveStageLyricsVisible(false);
      return;
    }
    setStageLyricsVisible((previous) => {
      const next = !previous;
      saveStageLyricsVisible(next);
      return next;
    });
  };

  useEffect(() => {
    if (!playing || activeError) return;
    if (notifyBeforeEndSec <= 0 || progress.duration <= 0) return;
    const remaining = progress.duration - progress.elapsed;
    if (remaining > 0 && remaining <= notifyBeforeEndSec && nearEndItemId !== playing.id) {
      onMarkNearEnd(playing.id);
      onNearEndToast();
    }
  }, [
    playing,
    activeError,
    notifyBeforeEndSec,
    progress,
    nearEndItemId,
    onMarkNearEnd,
    onNearEndToast,
  ]);

  const duration = progress.duration || playing?.durationSeconds || 0;
  const elapsed = Math.min(progress.elapsed || 0, duration || progress.elapsed || 0);
  const percent = duration > 0 ? Math.min(100, Math.max(0, (elapsed / duration) * 100)) : 0;
  const volumeLevel = muted ? 0 : volume;
  const showMuted = muted || volume === 0;

  const statusText =
    nearEndActive && playing
      ? t("stage.nearEndBanner", { sec: remainingSeconds })
      : playing
        ? t("stage.statusPlaying", { title: playing.songTitle, name: playing.clientName, n: playing.groupNumber })
        : t("stage.statusIdle");

  const footerText = playing
    ? approved[0]
      ? t("stage.footerNext", { title: approved[0].songTitle, n: approved[0].groupNumber, name: approved[0].clientName })
      : t("stage.footerIdle")
    : approved.length > 0
      ? t("stage.footerQueued", { count: approved.length })
      : pending.length > 0
        ? t("stage.footerPending", { count: pending.length })
        : t("stage.footerIdle");

  const nextLabel = playing ? t("stage.skipTitle") : t("stage.playNextTitle");
  const playLabel = playing ? (isPlaying ? t("stage.pause") : t("stage.play")) : t("stage.playNextTitle");

  return (
    <div className="relative flex h-[calc(100dvh-102px)] min-h-[520px] flex-1 flex-col overflow-hidden bg-night-950">
      {/* Status strip */}
      <div
        className={`relative z-20 flex h-9 shrink-0 items-center gap-2 border-b px-4 text-[12px] sm:px-5 ${
          nearEndActive
            ? "animate-soft-pulse border-amber-400/30 bg-amber-400/10 font-semibold text-amber-100"
            : "border-white/5 bg-[#0b0812]/92 text-slate-300"
        }`}
      >
        {nearEndActive ? (
          <BellRing size={14} className="shrink-0 text-amber-300" />
        ) : (
          <Music2 size={14} className="shrink-0 text-violet-400" />
        )}
        <p className="truncate">{statusText}</p>
        {playing && (
          <span className="ml-auto hidden shrink-0 items-center gap-1.5 text-[11px] text-slate-400 sm:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />
            {t("stage.table", { n: playing.groupNumber })} · {playing.clientName}
          </span>
        )}
      </div>

      {/* Stage viewport */}
      <section
        className={`relative flex-1 overflow-hidden bg-black ${showLyricsCaption ? "min-h-[260px]" : "min-h-[340px]"}`}
      >
        {playing ? (
          <>
            <YouTubePlayer
              key={playing.id}
              videoId={playing.youtubeVideoId}
              onReady={onReady}
              shouldAutoplay={shouldAutoplay}
              onEnded={onVideoEnded}
              onError={onError}
              onProgress={onProgress}
              onPlaybackState={onPlaybackState}
            />
            {activeError && (
              <div className="absolute inset-0 z-20 grid place-items-center bg-night-950/95 px-6 text-center backdrop-blur-sm">
                <div className="max-w-md">
                  <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-rose-500/15 text-rose-300">
                    <TriangleAlert size={24} />
                  </div>
                  <h3 className="font-display text-xl font-semibold text-white">
                    {t("stage.videoError", { code: activeError.code })}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("stage.videoErrorHelp")}</p>
                  <button type="button" onClick={onNext} className="btn btn-primary mt-5">
                    <SkipForward size={16} />
                    {t("stage.skip")}
                  </button>
                </div>
              </div>
            )}
            {lyricsOpen && (
              <KaraokeLyrics
                key={playing.id}
                title={playing.songTitle}
                artist={playing.artistName}
                durationSeconds={playing.durationSeconds || duration}
                elapsed={progress.elapsed}
                isPlaying={isPlaying}
                t={t}
                onClose={() => setLyricsOpen(false)}
              />
            )}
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
            <div className="absolute inset-0 z-10 overflow-y-auto">
              <div className="flex min-h-full flex-col items-center justify-center gap-3.5 px-4 py-5 sm:px-6">
                {/* Audio pill */}
                <button
                  type="button"
                  onClick={onToggleMute}
                  className="inline-flex items-center gap-2.5 rounded-2xl border border-violet-400/50 bg-gradient-to-r from-[#5b21b6] via-[#7c3aed] to-[#6d28d9] px-4 py-2 text-left shadow-[0_0_34px_rgba(124,58,237,0.5)] transition hover:brightness-110 active:scale-[0.99] sm:gap-3 sm:px-5"
                  title={t("stage.mute")}
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 text-white">
                    {showMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12px] font-bold text-white sm:text-[13px]">
                      {showMuted ? t("stage.audioMuted") : t("stage.audioReady")}
                    </span>
                    <span className="block text-[10px] text-violet-200">{t("stage.audioSub")}</span>
                  </span>
                </button>

                {approved.length > 0 && (
                  <button type="button" onClick={onNext} className="btn btn-primary animate-fade-up px-5 py-2.5">
                    <Play size={16} fill="currentColor" />
                    {t("stage.playNext")} ({approved.length})
                  </button>
                )}
              </div>
            </div>
          </>
        )}

        {/* Standby overlay */}
        {standby && (
          <div className="absolute inset-0 z-40 grid place-items-center bg-[#07050c]/95 px-6 text-center backdrop-blur-md">
            <div className="animate-fade-up max-w-sm">
              <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl border border-violet-400/30 bg-violet-500/15 text-violet-200">
                <MoonStar size={26} />
              </div>
              <h2 className="font-display text-xl font-semibold text-white sm:text-2xl">{t("stage.standbyTitle")}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("stage.standbyDesc")}</p>
              <button type="button" onClick={onResume} className="btn btn-primary mt-5 px-5 py-2.5">
                <Power size={15} />
                {t("stage.standbyResume")}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Synced lyrics band under the video */}
      {showLyricsCaption && playing && (
        <StageLyricsCaption
          key={playing.id}
          title={playing.songTitle}
          artist={playing.artistName}
          durationSeconds={playing.durationSeconds || duration}
          elapsed={progress.elapsed}
          isPlaying={isPlaying}
          t={t}
          onExpand={() => setLyricsOpen(true)}
        />
      )}

      {/* Transport controls */}
      <div className="relative z-20 shrink-0 border-t border-white/10 bg-[#0b0812]/96">
        <div className="flex h-12 items-center gap-2 px-3 sm:gap-3 sm:px-5">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={playLabel}
            title={playLabel}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70"
          >
            {playing && isPlaying ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
          </button>

          <span className="shrink-0 text-[11px] font-semibold text-slate-100 tabular-nums sm:text-xs">
            {formatDuration(elapsed)} / {formatDuration(duration)}
          </span>

          <div className="ml-1 flex min-w-0 items-center gap-1.5 sm:ml-2 sm:gap-2">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={t("stage.mute")}
              title={t("stage.mute")}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-violet-300 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70"
            >
              {showMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={volumeLevel}
              onChange={(event) => onVolumeChange(Number(event.target.value))}
              aria-label={t("stage.volume")}
              className="stage-range w-16 sm:w-28"
              style={{ "--fill": `${volumeLevel}%` } as CSSProperties}
            />
            <span className="hidden w-9 text-[11px] text-slate-300 tabular-nums sm:inline">{volumeLevel}%</span>
          </div>

          <span className="ml-auto shrink-0 text-[11px] text-slate-400 tabular-nums sm:text-xs">
            {formatDuration(duration)}
          </span>
        </div>

        <input
          type="range"
          min={0}
          max={Math.max(1, duration)}
          step={0.1}
          value={Math.min(elapsed, Math.max(1, duration))}
          disabled={!playing || duration <= 0}
          onChange={(event) => onSeek(Number(event.target.value))}
          aria-label={t("stage.seek")}
          className="stage-progress"
          style={{ "--fill": `${percent}%` } as CSSProperties}
        />
      </div>

      {/* Footer queue bar */}
      <div className="relative z-20 flex min-h-[46px] shrink-0 items-center gap-2 border-t border-white/5 bg-[#0b0812]/96 px-3 py-2 sm:gap-3 sm:px-5">
        <Music2 size={14} className="hidden shrink-0 text-violet-400 sm:block" />
        <p className="min-w-0 flex-1 text-[11.5px] leading-snug text-slate-300 sm:truncate sm:text-[12px]">{footerText}</p>

        {pending.length > 0 && (
          <Link
            to="/queue"
            className="chip chip-gold hidden shrink-0 sm:inline-flex"
            title={t("stage.pendingBadge", { count: pending.length })}
          >
            <BellRing size={11} />
            {t("stage.pendingBadge", { count: pending.length })}
          </Link>
        )}

        <button
          type="button"
          onClick={handleToggleLyrics}
          disabled={!playing}
          aria-pressed={lyricsShown}
          aria-label={t("lyrics.open")}
          title={!playing ? t("lyrics.noSong") : lyricsShown ? t("lyrics.hideOnStage") : t("lyrics.showOnStage")}
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 disabled:cursor-not-allowed disabled:opacity-40 ${
            lyricsShown
              ? "border-sky-400/60 bg-sky-500/25 text-white shadow-[0_0_18px_rgba(56,189,248,0.28)]"
              : "border-white/10 bg-white/5 text-slate-100 hover:border-sky-400/40 hover:bg-sky-500/15 hover:text-white"
          }`}
        >
          <MicVocal size={14} className={lyricsShown ? "text-sky-200" : "text-sky-300"} />
          <span>{t("lyrics.open")}</span>
        </button>

        <Link
          to="/queue"
          title={t("stage.queueOpen")}
          aria-label={t("stage.queueOpen")}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 text-xs font-semibold text-slate-100 transition hover:border-violet-400/40 hover:bg-violet-500/15 hover:text-white"
        >
          <ListMusic size={14} className="text-violet-300" />
          <span className="tabular-nums">({approved.length})</span>
          {pending.length > 0 && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />}
        </Link>

        <button
          type="button"
          onClick={onNext}
          disabled={!playing && approved.length === 0}
          title={nextLabel}
          aria-label={nextLabel}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-violet-400/45 bg-violet-500/15 text-violet-100 transition hover:bg-violet-500/30 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <SkipForward size={15} />
        </button>
      </div>

      {/* Floating emoji relayed from guest phones */}
      {!standby && (
        <FloatingReactionsLayer
          items={floatingReactions}
          onDone={onReactionDone}
          className="pointer-events-none absolute inset-0 z-[35] overflow-hidden"
        />
      )}
    </div>
  );
}
