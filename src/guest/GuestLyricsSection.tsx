import { useCallback, useEffect, useRef, useState } from "react";
import { Captions, Highlighter, MicVocal, MonitorPlay, Sparkles, Waves, type LucideIcon } from "lucide-react";
import type {
  LyricsDisplayMode,
  PublicPlaybackState,
  PublicQueueItem,
  StageLyricsConfig,
} from "../db/types";
import type { Translate } from "../i18n/i18n";
import type { MessageKey } from "../i18n/messages";
import { Switch } from "../components/Switch";
import { KaraokeLyrics } from "../components/KaraokeLyrics";
import { useLyricsOffset } from "../components/useLyricsOffset";
import {
  defaultStageLyricsConfig,
  LYRICS_DISPLAY_MODES,
  mergeStageLyricsConfig,
  normalizeLyricsDisplayMode,
} from "../lib/lyricsDisplay";
import { usePlaybackClock } from "./usePlaybackClock";

interface GuestLyricsSectionProps {
  t: Translate;
  /** This table's queue, playing song first. */
  queue: PublicQueueItem[];
  playing: PublicQueueItem | null;
  playback: PublicPlaybackState | null;
  /** Lyrics style chosen on this phone; also sent to the stage overlay. */
  lyricsMode: LyricsDisplayMode;
  onLyricsModeChange: (mode: LyricsDisplayMode) => void;
  /** Current stage overlay configuration mirrored from the host. */
  stageLyrics: StageLyricsConfig | null;
  /** Relay connected and host online. */
  online: boolean;
  /** Persist the web-stage overlay config on the host; false when offline. */
  onStageLyricsChange: (config: StageLyricsConfig) => boolean;
}

const MODE_ICONS: Record<LyricsDisplayMode, LucideIcon> = {
  karaoke: Sparkles,
  lyric: Captions,
  word: Highlighter,
  synced: Waves,
};

const MODE_LABEL_KEYS: Record<LyricsDisplayMode, MessageKey> = {
  karaoke: "guest.lyricsMode.karaoke",
  lyric: "guest.lyricsMode.lyric",
  word: "guest.lyricsMode.word",
  synced: "guest.lyricsMode.synced",
};

const MODE_DESC_KEYS: Record<LyricsDisplayMode, MessageKey> = {
  karaoke: "guest.lyricsMode.karaokeDesc",
  lyric: "guest.lyricsMode.lyricDesc",
  word: "guest.lyricsMode.wordDesc",
  synced: "guest.lyricsMode.syncedDesc",
};

/**
 * Lyrics category on the phone remote.
 *
 * - The first switch controls lyrics on this phone (starts off).
 * - The second switch controls the lyrics overlay on the web/stage screen and
 *   is stored on the host, so it survives refreshes and follows the room.
 * - Mode buttons pick Karaoke Overlay (wipe/sweep), Lyric Overlay,
 *   Word-by-word Highlight or Synced Lyrics; they apply to both screens.
 */
export function GuestLyricsSection({
  t,
  queue,
  playing,
  playback,
  lyricsMode,
  onLyricsModeChange,
  stageLyrics,
  online,
  onStageLyricsChange,
}: GuestLyricsSectionProps) {
  const [enabled, setEnabled] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);

  const remoteWebEnabled = Boolean(stageLyrics?.enabled);
  const [webEnabled, setWebEnabled] = useState(remoteWebEnabled);
  useEffect(() => {
    setWebEnabled(remoteWebEnabled);
  }, [remoteWebEnabled]);

  const picked = pickedId ? (queue.find((item) => item.id === pickedId) ?? null) : null;
  // Follow the stage by default; when the stage is idle, preview the next song in line.
  const target = picked ?? playing ?? queue[0] ?? null;
  const targetIsLive = Boolean(target && playing && target.id === playing.id);
  const isLive = Boolean(enabled && targetIsLive);
  const elapsed = usePlaybackClock(playback, isLive);
  const isPlaying = isLive && Boolean(playback?.isPlaying);
  const canChooseSong = queue.length > 1;

  // Owned here so the same per-song offset drives the phone lyrics and the stage overlay.
  const [delayMs, setDelayMs] = useLyricsOffset(
    target?.songTitle ?? "",
    target?.artistName ?? "",
    target?.durationSeconds ?? 0,
  );

  // Only the live song's nudge drives the stage; previewing a queued song must
  // not erase the offset that belongs to the song currently playing.
  const liveDelayMs = targetIsLive ? delayMs : (stageLyrics?.delayMs ?? 0);
  const liveSongId = targetIsLive ? (playing?.id ?? null) : (stageLyrics?.songId ?? null);

  const buildWebConfig = useCallback(
    (
      enabledNext: boolean,
      modeNext: LyricsDisplayMode = lyricsMode,
      delayNext: number = liveDelayMs,
      songIdNext: string | null = liveSongId,
    ): StageLyricsConfig =>
      mergeStageLyricsConfig(defaultStageLyricsConfig(), {
        ...(stageLyrics ?? {}),
        enabled: enabledNext,
        mode: modeNext,
        delayMs: delayNext,
        songId: songIdNext,
      }),
    [stageLyrics, lyricsMode, liveDelayMs, liveSongId],
  );

  const handleToggle = (next: boolean) => {
    setEnabled(next);
    if (!next) setPickedId(null);
  };

  const handleWebToggle = (next: boolean) => {
    if (!online) return;
    const previous = webEnabled;
    setWebEnabled(next);
    if (!onStageLyricsChange(buildWebConfig(next))) setWebEnabled(previous);
  };

  const handleModeSelect = (mode: LyricsDisplayMode) => {
    if (mode === lyricsMode) return;
    onLyricsModeChange(mode);
    if (!online || !webEnabled) return;
    if (!onStageLyricsChange(buildWebConfig(true, mode))) setWebEnabled(remoteWebEnabled);
  };

  const handleDelayChange = (nextDelayMs: number) => {
    setDelayMs(nextDelayMs);
    if (!online || !webEnabled || !targetIsLive || !playing) return;
    if (!onStageLyricsChange(buildWebConfig(true, lyricsMode, nextDelayMs, playing.id))) {
      setWebEnabled(remoteWebEnabled);
    }
  };

  // While the web overlay is on, mode changes made from another phone or the
  // host apply here too, so every remote shows the style actually on stage.
  const lastRemoteModeRef = useRef<LyricsDisplayMode | null>(null);
  useEffect(() => {
    if (!stageLyrics?.enabled) {
      lastRemoteModeRef.current = null;
      return;
    }
    const remoteMode = normalizeLyricsDisplayMode(stageLyrics.mode);
    if (lastRemoteModeRef.current === remoteMode) return;
    lastRemoteModeRef.current = remoteMode;
    if (remoteMode !== lyricsMode) onLyricsModeChange(remoteMode);
  }, [stageLyrics?.enabled, stageLyrics?.mode, lyricsMode, onLyricsModeChange]);

  // When the stage moves on to another song while this guest is watching the
  // live lyrics, push that song's saved timing nudge to the host overlay. Never
  // push merely on mount/reconnect: the host snapshot is authoritative then.
  const lastSyncedSongRef = useRef<string | null>(liveSongId);
  useEffect(() => {
    if (!webEnabled || !online || !targetIsLive || !liveSongId) return;
    if (lastSyncedSongRef.current === liveSongId) return;
    lastSyncedSongRef.current = liveSongId;
    onStageLyricsChange(buildWebConfig(true));
    // buildWebConfig already closes over mode, delay, song id and stage config.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webEnabled, online, targetIsLive, liveSongId, liveDelayMs, onStageLyricsChange]);

  return (
    <section className="glass rounded-3xl p-4 sm:p-5" aria-labelledby="guest-lyrics-title">
      <div className="flex items-center gap-2.5">
        <span
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl transition-colors ${
            enabled ? "bg-sky-400/15 text-sky-300" : "bg-sky-400/10 text-sky-300/80"
          }`}
        >
          <MicVocal size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="guest-lyrics-title" className="font-display text-base font-semibold text-white">
            {t("guest.lyricsControlTitle")}
          </h2>
          <p className="text-[11px] leading-snug text-slate-500">
            {enabled ? t("guest.lyricsControlOnHint") : t("guest.lyricsControlHint")}
          </p>
        </div>
        <Switch
          checked={enabled}
          onChange={handleToggle}
          label={t("guest.lyricsControlToggle")}
          id="guest-lyrics-switch"
        />
      </div>

      {/* Second switch (right below the phone switch): lyrics overlay on the web/stage screen */}
      <div
        data-testid="guest-web-lyrics-row"
        className={`mt-3 flex items-center gap-2.5 rounded-2xl border py-2.5 pr-0.5 pl-3 transition-colors ${
          webEnabled
            ? "border-aqua-400/35 bg-aqua-400/[0.08]"
            : "border-white/10 bg-white/[0.03]"
        }`}
      >
        <span
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl transition-colors ${
            webEnabled ? "bg-aqua-400/20 text-aqua-200" : "bg-white/[0.05] text-slate-400"
          }`}
        >
          <MonitorPlay size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] leading-tight font-semibold text-white">{t("guest.lyricsWebTitle")}</p>
          <p className="mt-0.5 text-[10.5px] leading-snug text-slate-400">
            {!online
              ? t("guest.lyricsWebOffline")
              : webEnabled
                ? t("guest.lyricsWebHintOn")
                : t("guest.lyricsWebHintOff")}
          </p>
        </div>
        <Switch
          checked={webEnabled}
          onChange={handleWebToggle}
          disabled={!online}
          label={t("guest.lyricsWebToggle")}
          title={online ? t("guest.lyricsWebToggle") : t("guest.lyricsWebOffline")}
          id="guest-web-lyrics-switch"
        />
      </div>

      {/* Lyrics display modes: toggle one on at a time, applies to phone + stage overlay */}
      <div className="mt-3.5" data-testid="guest-lyrics-modes">
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <p className="text-[10.5px] font-bold tracking-[0.12em] text-aqua-200/80 uppercase">
            {t("guest.lyricsModeTitle")}
          </p>
        </div>
        <div
          role="group"
          aria-label={t("guest.lyricsModeTitle")}
          className="grid grid-cols-2 gap-1.5"
        >
          {LYRICS_DISPLAY_MODES.map((mode) => {
            const active = mode === lyricsMode;
            const Icon = MODE_ICONS[mode];
            return (
              <button
                key={mode}
                type="button"
                onClick={() => handleModeSelect(mode)}
                aria-pressed={active}
                data-testid={`guest-lyrics-mode-${mode}`}
                className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[11px] leading-tight font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-aqua-400/70 active:scale-[0.98] ${
                  active
                    ? "border-aqua-400/60 bg-aqua-400/15 text-white shadow-[0_0_18px_rgba(34,211,238,0.18)]"
                    : "border-white/10 bg-white/[0.03] text-slate-300 hover:border-aqua-400/30 hover:bg-aqua-400/[0.08]"
                }`}
              >
                <span
                  className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg ${
                    active ? "bg-aqua-400/20 text-aqua-200" : "bg-white/[0.05] text-slate-400"
                  }`}
                >
                  <Icon size={13} />
                </span>
                <span className="min-w-0 flex-1">{t(MODE_LABEL_KEYS[mode])}</span>
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? "bg-aqua-300" : "bg-white/15"}`}
                />
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-[10.5px] leading-snug text-slate-500">{t(MODE_DESC_KEYS[lyricsMode])}</p>
        <p className="mt-0.5 text-[10px] leading-snug text-slate-600">{t("guest.lyricsModeHint")}</p>
      </div>

      {enabled && (
        <div className="mt-3.5" data-testid="guest-lyrics-panel">
          {canChooseSong && (
            <div className="mb-2.5">
              <p className="mb-1.5 text-[10.5px] font-bold tracking-[0.14em] text-sky-300/80 uppercase">
                {t("guest.lyricsControlPickSong")}
              </p>
              <div
                role="group"
                aria-label={t("guest.lyricsControlPickSong")}
                className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5"
              >
                {queue.map((item) => {
                  const active = item.id === target?.id;
                  const statusLabel =
                    item.status === "playing"
                      ? t("guest.nowPlaying")
                      : item.status === "pending"
                        ? t("join.waitingApproval")
                        : t("guest.upNext");
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPickedId(item.id)}
                      aria-pressed={active}
                      aria-label={`${item.songTitle} · ${statusLabel}`}
                      title={item.songTitle}
                      data-testid={`guest-lyrics-song-${item.youtubeVideoId}`}
                      className={`inline-flex h-8 max-w-[210px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 ${
                        active
                          ? "border-sky-400/60 bg-sky-500/25 text-white shadow-[0_0_18px_rgba(56,189,248,0.22)]"
                          : "border-white/10 bg-white/[0.04] text-slate-300 hover:border-sky-400/30 hover:bg-sky-500/10"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          item.status === "playing"
                            ? "bg-sky-400"
                            : item.status === "pending"
                              ? "bg-gold-300"
                              : "bg-aqua-400"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.songTitle}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {target ? (
            <div className="overflow-hidden rounded-2xl">
              <KaraokeLyrics
                key={target.id}
                variant="embedded"
                showTimingOffset
                displayMode={lyricsMode}
                delayMs={delayMs}
                onDelayMsChange={handleDelayChange}
                title={target.songTitle}
                artist={target.artistName}
                durationSeconds={target.durationSeconds}
                elapsed={isLive ? elapsed : 0}
                isPlaying={isPlaying}
                t={t}
                onClose={() => handleToggle(false)}
              />
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-sky-400/20 bg-sky-500/[0.04] px-4 py-7 text-center">
              <MicVocal size={22} className="mx-auto text-sky-300/70" />
              <p className="mt-2 font-display text-sm font-semibold text-white">
                {t("guest.lyricsControlEmptyTitle")}
              </p>
              <p className="mx-auto mt-1 max-w-xs text-[11.5px] leading-relaxed text-slate-400">
                {t("guest.lyricsControlEmptyDesc")}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
