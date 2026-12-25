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
      <div className="guest-now-playing-empty mb-2 flex shrink-0 items-center gap-2 rounded-xl border border-dashed border-white/12 bg-white/[0.025] px-3 py-2 text-xs text-slate-400">
        <Music2 size={15} className="shrink-0 text-slate-500" />
        <span className="truncate">{t("guest.noSong")}</span>
      </div>
    );
  }

  const duration = Math.max(0, playback?.duration || playing.durationSeconds || 0);
  const elapsed = Math.min(duration, Math.max(0, playback?.elapsed ?? 0));
  const percent = duration > 0 ? Math.min(100, Math.max(0, (elapsed / duration) * 100)) : 0;
  const isPlaying = Boolean(playback?.isPlaying);

  return (
    <article className="guest-now-playing relative mb-2 flex shrink-0 items-center gap-2.5 overflow-hidden rounded-2xl border border-brand-400/25 p-1.5">
      <div className="relative h-10 w-14 shrink-0 overflow-hidden rounded-lg bg-black ring-1 ring-white/10">
        <img
          src={playing.thumbnailUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
        <span className="absolute right-1 bottom-1 grid h-4 w-4 place-items-center rounded-full bg-black/70 text-white backdrop-blur-sm">
          {isPlaying ? <Pause size={9} fill="currentColor" /> : <Play size={9} fill="currentColor" />}
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[9.5px] leading-none font-bold tracking-[0.12em] text-brand-300 uppercase">
          <span className="flex h-3 items-end gap-[2px]" aria-hidden="true">
            <span className={`w-[3px] rounded-sm bg-brand-300 ${isPlaying ? "eq-bar h-2" : "h-1 opacity-50"}`} />
            <span className={`w-[3px] rounded-sm bg-brand-300 ${isPlaying ? "eq-bar h-3 [animation-delay:150ms]" : "h-2 opacity-50"}`} />
            <span className={`w-[3px] rounded-sm bg-brand-300 ${isPlaying ? "eq-bar h-2.5 [animation-delay:300ms]" : "h-1.5 opacity-50"}`} />
          </span>
          <span className="truncate">{isPlaying ? t("guest.nowPlaying") : t("guest.paused")}</span>
          <span className="ml-auto shrink-0 font-semibold tracking-normal text-slate-400 normal-case tabular-nums">
            {formatDuration(elapsed)} / {formatDuration(duration)}
          </span>
        </div>
        <h2
          className="mt-1 flex min-w-0 items-baseline gap-1.5 text-[13px] leading-tight font-semibold text-white"
          title={playing.artistName ? `${playing.songTitle} — ${playing.artistName}` : playing.songTitle}
        >
          <span className="truncate">{playing.songTitle}</span>
          {playing.artistName && (
            <span className="max-w-[42%] shrink-0 truncate text-[10.5px] font-normal text-slate-400">
              {playing.artistName}
            </span>
          )}
        </h2>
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
