import { Maximize2, Music2 } from "lucide-react";
import type { Translate } from "../i18n/i18n";
import { findActiveLineIndex } from "../lib/lyrics";
import { applyLyricsOffset } from "../lib/lyricsOffset";
import { ActiveKaraokeLine } from "./KaraokeLine";
import { LyricsOffsetControl } from "./LyricsOffsetControl";
import { useKaraokeLyrics } from "./useKaraokeLyrics";
import { useLyricsOffset } from "./useLyricsOffset";

interface StageLyricsCaptionProps {
  title: string;
  artist: string;
  durationSeconds: number;
  elapsed: number;
  isPlaying: boolean;
  t: Translate;
  /** Opens the full lyrics panel (search, version list and big scrolling lyrics). */
  onExpand: () => void;
}

/**
 * Lyrics band shown on the stage screen under the video while a song plays.
 * It follows the best-matching version automatically, highlights the line
 * being sung and lets the host nudge the timing against the clip.
 */
export function StageLyricsCaption({
  title,
  artist,
  durationSeconds,
  elapsed,
  isPlaying,
  t,
  onExpand,
}: StageLyricsCaptionProps) {
  const { status, selected, timed, matchDuration, reload } = useKaraokeLyrics({ title, artist, durationSeconds });
  const [delayMs, setDelayMs] = useLyricsOffset(title, artist, matchDuration);
  const lyricElapsed = applyLyricsOffset(elapsed, delayMs);

  const lines = selected?.lines ?? [];
  const activeIndex = timed && selected ? findActiveLineIndex(lines, lyricElapsed) : -1;
  const activeLine = activeIndex >= 0 ? (lines[activeIndex] ?? null) : null;
  const nextLine =
    activeIndex >= 0
      ? (lines[activeIndex + 1] ?? null)
      : (lines.find((line) => line.text.trim().length > 0) ?? null);
  let previousText = "";
  if (activeIndex > 0) {
    for (let index = activeIndex - 1; index >= 0; index -= 1) {
      if (lines[index].text.trim()) {
        previousText = lines[index].text;
        break;
      }
    }
  }
  const nextText = nextLine?.text.trim() ? nextLine.text : "";

  return (
    <div
      data-testid="stage-lyrics-caption"
      role="region"
      aria-label={t("lyrics.title")}
      className="relative z-20 shrink-0 border-t border-sky-400/20 px-3 py-2 text-white sm:px-5 sm:py-2.5"
      style={{
        backgroundImage:
          "radial-gradient(1100px 220px at 50% 125%, rgba(37,99,235,0.34), transparent 70%), linear-gradient(180deg, #050a1c 0%, #040817 100%)",
      }}
    >
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-2 md:flex-row md:gap-5">
        <div className="min-w-0 flex-1 text-center">
          {status === "loading" && (
            <p className="flex h-[62px] items-center justify-center gap-2 text-xs font-semibold text-sky-200/85 sm:text-sm">
              <Music2 size={14} className="animate-pulse text-sky-400" />
              {t("lyrics.loading")}
            </p>
          )}

          {status === "error" && (
            <div className="flex h-[62px] flex-col items-center justify-center gap-0.5 text-xs sm:text-sm">
              <p className="font-semibold text-rose-200">{t("lyrics.errorTitle")}</p>
              <button
                type="button"
                onClick={reload}
                className="text-[11px] font-semibold text-sky-300 underline decoration-sky-400/50 underline-offset-2 transition hover:text-sky-200"
              >
                {t("retry")}
              </button>
            </div>
          )}

          {status === "ready" && !selected && (
            <p className="flex h-[62px] items-center justify-center text-xs font-semibold text-slate-300 sm:text-sm">
              {t("lyrics.emptyTitle")}
            </p>
          )}

          {status === "ready" && selected && !timed && (
            <p className="flex h-[62px] items-center justify-center px-2 text-xs font-semibold text-slate-300 sm:text-sm">
              {t("lyrics.stageUnsynced")}
            </p>
          )}

          {status === "ready" && selected && timed && (
            <div data-testid="stage-lyrics-lines" className="flex flex-col items-center">
              <p
                data-testid="stage-lyrics-prev"
                className="h-4 w-full truncate text-center text-[11px] leading-4 font-medium text-slate-500 sm:h-[18px] sm:text-xs sm:leading-[18px]"
              >
                {previousText}
              </p>
              {activeLine ? (
                <p
                  data-testid="stage-lyrics-active"
                  className="my-0.5 w-full text-center font-display text-xl leading-snug font-bold tracking-tight text-white sm:text-2xl lg:text-[28px]"
                >
                  <ActiveKaraokeLine line={activeLine} nextLine={nextLine} elapsed={lyricElapsed} isPlaying={isPlaying} />
                </p>
              ) : (
                <p
                  data-testid="stage-lyrics-active"
                  className="my-0.5 flex h-[28px] animate-pulse items-center justify-center font-display text-base font-semibold tracking-wide text-sky-300/80 sm:h-[34px] sm:text-lg"
                >
                  {t("lyrics.intro")}
                </p>
              )}
              <p
                data-testid="stage-lyrics-next"
                className="h-[18px] w-full truncate text-center text-xs leading-[18px] font-medium text-slate-400 sm:h-[20px] sm:text-sm sm:leading-5"
              >
                {nextText}
              </p>
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-2 gap-y-1.5 md:justify-end">
          {status === "ready" && selected && timed && (
            <LyricsOffsetControl t={t} delayMs={delayMs} onChange={setDelayMs} />
          )}
          <button
            type="button"
            onClick={onExpand}
            data-testid="stage-lyrics-expand"
            title={t("lyrics.expand")}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-500/10 px-2.5 text-[10.5px] font-semibold text-sky-100 transition hover:border-sky-300/60 hover:bg-sky-500/20 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
          >
            <Maximize2 size={12} />
            {t("lyrics.expand")}
          </button>
        </div>
      </div>
    </div>
  );
}
