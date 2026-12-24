import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Loader2, Pause, Play, SkipBack, SkipForward, Sparkles, Volume2, VolumeX, Waves } from "lucide-react";
import type {
  LyricsDisplayMode,
  PublicPlaybackState,
  PublicQueueItem,
  StageLyricsConfig,
} from "../db/types";
import type { Translate } from "../i18n/i18n";
import { formatDuration } from "../lib/format";
import { GUEST_REACTIONS, type GuestReaction, type GuestStageAction } from "../net/protocol";
import { GuestLyricsSection } from "./GuestLyricsSection";

interface GuestControlsTabProps {
  t: Translate;
  groupNumber: number;
  /** This table's queue, playing song first. */
  queue: PublicQueueItem[];
  playing: PublicQueueItem | null;
  playback: PublicPlaybackState | null;
  /** True when an approved song is waiting after the current one. */
  hasNext: boolean;
  /** Relay connected and host online. */
  online: boolean;
  onControl: (action: Exclude<GuestStageAction, "volume">) => void;
  onVolume: (value: number) => void;
  onReaction: (emoji: GuestReaction) => void;
  /** Lyrics style + stage overlay controls, owned by the guest room. */
  lyricsMode: LyricsDisplayMode;
  onLyricsModeChange: (mode: LyricsDisplayMode) => void;
  stageLyrics: StageLyricsConfig | null;
  onStageLyricsChange: (config: StageLyricsConfig) => boolean;
}

const VOLUME_SEND_GAP_MS = 110;

/** Phone remote: transport, volume and emoji reactions for one group's stage. */
export function GuestControlsTab({
  t,
  groupNumber,
  queue,
  playing,
  playback,
  hasNext,
  online,
  onControl,
  onVolume,
  onReaction,
  lyricsMode,
  onLyricsModeChange,
  stageLyrics,
  onStageLyricsChange,
}: GuestControlsTabProps) {
  const stageVolume = Math.min(100, Math.max(0, Math.round(playback?.volume ?? 85)));
  const [draftVolume, setDraftVolume] = useState(stageVolume);
  const draggingRef = useRef(false);
  const lastSentRef = useRef(0);
  const trailingRef = useRef<number | null>(null);
  const pendingValueRef = useRef<number | null>(null);
  const draftRef = useRef(stageVolume);
  const restoreVolumeRef = useRef(stageVolume > 0 ? stageVolume : 60);
  const [pressedEmoji, setPressedEmoji] = useState<string | null>(null);
  const popTimerRef = useRef<number | null>(null);

  draftRef.current = draftVolume;

  // Follow the stage unless the guest is in the middle of dragging the slider.
  useEffect(() => {
    if (draggingRef.current) return;
    setDraftVolume(stageVolume);
    if (stageVolume > 0) restoreVolumeRef.current = stageVolume;
  }, [stageVolume]);

  useEffect(
    () => () => {
      if (trailingRef.current !== null) window.clearTimeout(trailingRef.current);
      if (popTimerRef.current !== null) window.clearTimeout(popTimerRef.current);
    },
    [],
  );

  const flushVolume = (value: number) => {
    if (trailingRef.current !== null) {
      window.clearTimeout(trailingRef.current);
      trailingRef.current = null;
    }
    pendingValueRef.current = null;
    lastSentRef.current = Date.now();
    onVolume(value);
  };

  /** Live slider feedback is throttled so dragging never floods the relay. */
  const queueVolume = (value: number) => {
    if (!online) return;
    const wait = VOLUME_SEND_GAP_MS - (Date.now() - lastSentRef.current);
    if (wait <= 0 && trailingRef.current === null) {
      lastSentRef.current = Date.now();
      onVolume(value);
      return;
    }
    pendingValueRef.current = value;
    if (trailingRef.current !== null) return;
    trailingRef.current = window.setTimeout(() => {
      trailingRef.current = null;
      const pending = pendingValueRef.current;
      pendingValueRef.current = null;
      if (pending === null) return;
      lastSentRef.current = Date.now();
      onVolume(pending);
    }, Math.max(0, wait));
  };

  const handleSliderChange = (value: number) => {
    setDraftVolume(value);
    if (value > 0) restoreVolumeRef.current = value;
    queueVolume(value);
  };

  const handleSliderRelease = () => {
    draggingRef.current = false;
    if (online) flushVolume(draftRef.current);
  };

  const muted = Boolean(playback?.muted) || draftVolume === 0;

  const toggleMute = () => {
    if (!online) return;
    if (muted) {
      const restore = draftVolume > 0 ? draftVolume : restoreVolumeRef.current || 60;
      setDraftVolume(restore);
      flushVolume(restore);
    } else {
      restoreVolumeRef.current = draftVolume;
      setDraftVolume(0);
      flushVolume(0);
    }
  };

  const handleReaction = (emoji: GuestReaction) => {
    if (!online) return;
    onReaction(emoji);
    setPressedEmoji(emoji);
    if (popTimerRef.current !== null) window.clearTimeout(popTimerRef.current);
    popTimerRef.current = window.setTimeout(() => {
      popTimerRef.current = null;
      setPressedEmoji(null);
    }, 280);
  };

  const duration = Math.max(0, playback?.duration || playing?.durationSeconds || 0);
  const elapsed = Math.min(duration, Math.max(0, playback?.elapsed ?? 0));
  const percent = duration > 0 ? Math.min(100, Math.max(0, (elapsed / duration) * 100)) : 0;
  const isPlaying = Boolean(playing && playback?.isPlaying);
  const isPaused = Boolean(playing && !playback?.isPlaying);
  const canPlay = online && Boolean(playing || hasNext);
  const canSkip = online && Boolean(playing || hasNext);
  const canRestart = online && Boolean(playing);

  const statusText = !playing
    ? hasNext
      ? t("guest.hasNext")
      : t("guest.noSongShort")
    : isPlaying
      ? t("guest.statusPlaying")
      : t("guest.paused");

  return (
    <div className="space-y-4">
      <p className="-mt-1 px-1 text-[11.5px] leading-relaxed text-slate-400">{t("guest.controlsHint")}</p>

      {/* Transport */}
      <section className="guest-control-hero relative overflow-hidden rounded-3xl border border-white/10 p-4 sm:p-5">
        {playing?.thumbnailUrl && (
          <img
            src={playing.thumbnailUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-20 blur-2xl"
          />
        )}
        <div className="relative z-10">
          <div className="flex items-center gap-2">
            <p className="flex items-center gap-1.5 text-[10.5px] font-bold tracking-[0.16em] text-brand-300 uppercase">
              <Waves size={13} />
              {t("guest.controlsTitle")}
            </p>
            <span className="ml-auto rounded-full border border-white/10 bg-black/25 px-2.5 py-1 text-[10.5px] font-semibold text-slate-300">
              {t("guest.group", { n: groupNumber })}
            </span>
          </div>

          <div className="mt-3.5 flex items-center gap-3">
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-black/60 ring-1 ring-white/15">
              {playing?.thumbnailUrl ? (
                <img
                  src={playing.thumbnailUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="grid h-full w-full place-items-center text-slate-500">
                  <Play size={22} />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="line-clamp-2 text-[15px] leading-snug font-semibold text-white" title={playing?.songTitle}>
                {playing ? playing.songTitle : t("guest.nothingOnStage")}
              </h2>
              <p className="mt-0.5 truncate text-xs text-slate-400">
                {playing?.artistName || t("guest.group", { n: groupNumber })}
              </p>
              <p
                className={`mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                  isPlaying ? "text-aqua-400" : "text-gold-300"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isPlaying ? "eq-bar bg-aqua-400" : isPaused ? "bg-gold-300" : "bg-slate-500"
                  }`}
                  aria-hidden="true"
                />
                {statusText}
              </p>
            </div>
          </div>

          <div className="mt-4">
            <div
              role="progressbar"
              aria-label={t("guest.progressLabel")}
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(elapsed)}
              className="h-1.5 overflow-hidden rounded-full bg-white/10"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-brand-400 via-fuchsia-400 to-aqua-400 transition-[width] duration-700 ease-linear"
                style={{ width: `${percent}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-slate-400 tabular-nums">
              <span>{formatDuration(elapsed)}</span>
              <span>{formatDuration(duration)}</span>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-3 items-start justify-items-center gap-2">
            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={() => onControl("previous")}
                disabled={!canRestart}
                aria-label={t("guest.controlPrevious")}
                title={t("guest.controlPreviousHint")}
                className="guest-round-btn"
              >
                <SkipBack size={20} fill="currentColor" />
              </button>
              <span className="text-[10.5px] font-medium text-slate-400">{t("guest.controlPrevious")}</span>
            </div>

            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={() => onControl("toggle")}
                disabled={!canPlay}
                aria-label={isPlaying ? t("guest.controlPause") : t("guest.controlPlay")}
                title={isPlaying ? t("guest.controlPause") : t("guest.controlPlay")}
                className="guest-play-btn"
              >
                {isPlaying ? <Pause size={27} fill="currentColor" /> : <Play size={27} fill="currentColor" className="ml-0.5" />}
              </button>
              <span className="text-[10.5px] font-medium text-slate-300">
                {isPlaying ? t("guest.controlPause") : t("guest.controlPlay")}
              </span>
            </div>

            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={() => onControl("next")}
                disabled={!canSkip}
                aria-label={t("guest.controlNext")}
                title={t("guest.controlNextHint")}
                className="guest-round-btn"
              >
                <SkipForward size={20} fill="currentColor" />
              </button>
              <span className="text-[10.5px] font-medium text-slate-400">{t("guest.controlNext")}</span>
            </div>
          </div>

          {!online ? (
            <p className="mt-3.5 flex items-center justify-center gap-1.5 rounded-xl border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-center text-[11.5px] leading-snug text-rose-200">
              <Loader2 size={13} className="shrink-0 animate-spin" />
              {t("guest.controlDisabledOffline")}
            </p>
          ) : !playing ? (
            <p className="mt-3.5 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-center text-[11.5px] leading-snug text-slate-300">
              {hasNext ? t("guest.hasNextHint") : t("guest.controlIdle")}
            </p>
          ) : null}
        </div>
      </section>

      {/* Lyrics (phone switch off by default, plus web-stage overlay switch and display modes) */}
      <GuestLyricsSection
        t={t}
        queue={queue}
        playing={playing}
        playback={playback}
        lyricsMode={lyricsMode}
        onLyricsModeChange={onLyricsModeChange}
        stageLyrics={stageLyrics}
        online={online}
        onStageLyricsChange={onStageLyricsChange}
      />

      {/* Volume */}
      <section className="glass rounded-3xl p-4 sm:p-5">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-aqua-400/10 text-aqua-400">
            <Volume2 size={17} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-semibold text-white">{t("guest.volumeTitle")}</h2>
            <p className="text-[11px] text-slate-500">{t("guest.volumeHint")}</p>
          </div>
          <span className="font-display text-xl font-bold text-white tabular-nums">{draftVolume}%</span>
        </div>

        <div className="mt-3.5 flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleMute}
            disabled={!online}
            aria-label={muted ? t("guest.volumeUnmute") : t("guest.volumeMute")}
            aria-pressed={muted}
            title={muted ? t("guest.volumeUnmute") : t("guest.volumeMute")}
            className={`topbar-icon-btn h-11 w-11 rounded-2xl ${muted ? "topbar-icon-btn-active" : ""}`}
          >
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={draftVolume}
            disabled={!online}
            onChange={(event) => handleSliderChange(Number(event.target.value))}
            onPointerDown={() => {
              draggingRef.current = true;
            }}
            onPointerUp={handleSliderRelease}
            onPointerCancel={handleSliderRelease}
            onKeyUp={handleSliderRelease}
            onBlur={() => {
              if (draggingRef.current) handleSliderRelease();
            }}
            aria-label={t("guest.volumeTitle")}
            aria-valuetext={`${draftVolume}%`}
            className="guest-range min-w-0 flex-1"
            style={{ "--fill": `${draftVolume}%` } as CSSProperties}
          />
        </div>
        <div className="mt-0.5 flex items-center justify-between px-14 text-[10px] text-slate-500 tabular-nums">
          <span>0</span>
          <span>50</span>
          <span>100</span>
        </div>
      </section>

      {/* Reactions */}
      <section className="glass rounded-3xl p-4 sm:p-5">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gold-400/10 text-gold-300">
            <Sparkles size={17} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-semibold text-white">{t("guest.reactionsTitle")}</h2>
            <p className="text-[11px] leading-snug text-slate-500">{t("guest.reactionsHint")}</p>
          </div>
        </div>

        <div className="mt-3.5 grid grid-cols-4 gap-2">
          {GUEST_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => handleReaction(emoji)}
              disabled={!online}
              aria-label={t("guest.reactionAria", { emoji })}
              className={`guest-emoji-btn ${pressedEmoji === emoji ? "guest-emoji-btn-pop" : ""}`}
            >
              <span aria-hidden="true">{emoji}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
