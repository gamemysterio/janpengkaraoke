import { Music2, Pause, Play } from "lucide-react";
import type { PublicPlaybackState, PublicQueueItem } from "../db/types";
import type { Translate } from "../i18n/i18n";
import { formatDuration } from "../lib/format";

interface GuestNowPlayingProps {
  playing: PublicQueueItem | null;
  playback: PublicPlaybackState | null;
  t: Translate;
}

/** Compact stage mirror shown at the top of every guest tab. */
export function GuestNowPlaying({ playing, playback, t }: GuestNowPlayingProps) {
  if (!playing) {
    return (
      <div className="mb-3 flex items-center gap-2.5 rounded-2xl border border-dashed border-white/12 bg-white/[0.025] px-3.5 py-3 text-sm text-slate-400">
        <Music2 size={17} className="shrink-0 text-slate-500" />
        <span>{t("guest.noSong")}</span>
      </div>
    );
  }

  const duration = Math.max(0, playback?.duration || playing.durationSeconds || 0);
  const elapsed = Math.min(duration, Math.max(0, playback?.elapsed ?? 0));
  const percent = duration > 0 ? Math.min(100, Math.max(0, (elapsed / duration) * 100)) : 0;
  const isPlaying = Boolean(playback?.isPlaying);

  return (
    <article className="guest-now-playing relative mb-3 flex items-center gap-3 overflow-hidden rounded-2xl border border-brand-400/25 p-2.5">
      <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
        <img
          src={playing.thumbnailUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
        <span className="absolute right-1 bottom-1 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-white backdrop-blur-sm">
          {isPlaying ? <Pause size={11} fill="currentColor" /> : <Play size={11} fill="currentColor" />}
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[10px] font-bold tracking-[0.14em] text-brand-300 uppercase">
          <span className="flex h-3 items-end gap-[2px]" aria-hidden="true">
            <span className={`w-[3px] rounded-sm bg-brand-300 ${isPlaying ? "eq-bar h-2" : "h-1 opacity-50"}`} />
            <span className={`w-[3px] rounded-sm bg-brand-300 ${isPlaying ? "eq-bar h-3 [animation-delay:150ms]" : "h-2 opacity-50"}`} />
            <span className={`w-[3px] rounded-sm bg-brand-300 ${isPlaying ? "eq-bar h-2.5 [animation-delay:300ms]" : "h-1.5 opacity-50"}`} />
          </span>
          {isPlaying ? t("guest.nowPlaying") : t("guest.paused")}
          <span className="ml-auto font-semibold tracking-normal text-slate-400 normal-case">
            {t("guest.group", { n: playing.groupNumber })}
          </span>
        </div>
        <h2 className="mt-1 line-clamp-1 text-[13.5px] leading-snug font-semibold text-white" title={playing.songTitle}>
          {playing.songTitle}
        </h2>
        <div className="mt-1 flex items-center gap-2 text-[10.5px] text-slate-400">
          {playing.artistName && <span className="min-w-0 truncate">{playing.artistName}</span>}
          <span className="ml-auto shrink-0 tabular-nums">
            {formatDuration(elapsed)} / {formatDuration(duration)}
          </span>
        </div>
        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-gradient-to-r from-brand-400 via-fuchsia-400 to-aqua-400 transition-[width] duration-700 ease-linear"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
    </article>
  );
}
