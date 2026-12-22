import { useState } from "react";
import { MicVocal } from "lucide-react";
import type { PublicPlaybackState, PublicQueueItem } from "../db/types";
import type { Translate } from "../i18n/i18n";
import { Switch } from "../components/Switch";
import { KaraokeLyrics } from "../components/KaraokeLyrics";
import { usePlaybackClock } from "./usePlaybackClock";

interface GuestLyricsSectionProps {
  t: Translate;
  /** This table's queue, playing song first. */
  queue: PublicQueueItem[];
  playing: PublicQueueItem | null;
  playback: PublicPlaybackState | null;
}

/**
 * Lyrics category on the phone remote. The switch always starts off; once on,
 * lyrics follow the song playing on stage and can be pointed at any queued song.
 */
export function GuestLyricsSection({ t, queue, playing, playback }: GuestLyricsSectionProps) {
  const [enabled, setEnabled] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);

  const picked = pickedId ? (queue.find((item) => item.id === pickedId) ?? null) : null;
  // Follow the stage by default; when the stage is idle, preview the next song in line.
  const target = picked ?? playing ?? queue[0] ?? null;
  const isLive = Boolean(enabled && target && playing && target.id === playing.id);
  const elapsed = usePlaybackClock(playback, isLive);
  const isPlaying = isLive && Boolean(playback?.isPlaying);
  const canChooseSong = queue.length > 1;

  const handleToggle = (next: boolean) => {
    setEnabled(next);
    if (!next) setPickedId(null);
  };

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
                            ? "bg-aqua-400"
                            : item.status === "pending"
                              ? "bg-gold-300"
                              : "bg-sky-400"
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
