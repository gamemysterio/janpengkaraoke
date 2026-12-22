import { RotateCcw, TimerReset } from "lucide-react";
import type { Translate } from "../i18n/i18n";
import {
  clampLyricsOffsetMs,
  formatOffsetSeconds,
  LYRICS_OFFSET_COARSE_STEP_MS,
  LYRICS_OFFSET_FINE_STEP_MS,
  LYRICS_OFFSET_LIMIT_MS,
} from "../lib/lyricsOffset";

interface LyricsOffsetControlProps {
  t: Translate;
  /** Positive = lyrics later (delay), negative = lyrics earlier. */
  delayMs: number;
  onChange: (nextDelayMs: number) => void;
  /** Show the "Sync timing" label in front of the buttons. */
  showLabel?: boolean;
  className?: string;
}

const STEP_BUTTON_CLASS =
  "grid h-7 min-w-[34px] shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.05] px-1.5 text-[10.5px] font-bold text-slate-200 tabular-nums transition hover:border-sky-400/45 hover:bg-sky-500/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-white/10 disabled:hover:bg-white/[0.05]";

/**
 * Nudges the lyric timing against the playing clip. "−" makes lyrics appear
 * earlier, "+" makes them appear later; tapping the value resets it to on time.
 */
export function LyricsOffsetControl({ t, delayMs, onChange, showLabel = true, className = "" }: LyricsOffsetControlProps) {
  const coarse = formatOffsetSeconds(LYRICS_OFFSET_COARSE_STEP_MS);
  const fine = formatOffsetSeconds(LYRICS_OFFSET_FINE_STEP_MS);
  const valueText =
    delayMs === 0
      ? t("lyrics.offsetOnTime")
      : delayMs > 0
        ? t("lyrics.offsetLaterValue", { seconds: formatOffsetSeconds(delayMs) })
        : t("lyrics.offsetEarlierValue", { seconds: formatOffsetSeconds(delayMs) });
  const atEarliest = delayMs <= -LYRICS_OFFSET_LIMIT_MS;
  const atLatest = delayMs >= LYRICS_OFFSET_LIMIT_MS;
  const step = (delta: number) => onChange(clampLyricsOffsetMs(delayMs + delta));

  return (
    <div
      role="group"
      aria-label={t("lyrics.offsetAdjust")}
      data-testid="lyrics-offset-control"
      className={`inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 ${className}`}
    >
      {showLabel && (
        <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-[0.1em] text-sky-300/80 uppercase">
          <TimerReset size={12} className="shrink-0" />
          {t("lyrics.offsetAdjust")}
        </span>
      )}
      <div className="inline-flex items-center gap-1">
        <button
          type="button"
          onClick={() => step(-LYRICS_OFFSET_COARSE_STEP_MS)}
          disabled={atEarliest}
          data-testid="lyrics-offset-earlier-coarse"
          aria-label={t("lyrics.offsetShiftEarlier", { seconds: coarse })}
          title={t("lyrics.offsetShiftEarlier", { seconds: coarse })}
          className={STEP_BUTTON_CLASS}
        >
          −{coarse}
        </button>
        <button
          type="button"
          onClick={() => step(-LYRICS_OFFSET_FINE_STEP_MS)}
          disabled={atEarliest}
          data-testid="lyrics-offset-earlier-fine"
          aria-label={t("lyrics.offsetShiftEarlier", { seconds: fine })}
          title={t("lyrics.offsetShiftEarlier", { seconds: fine })}
          className={STEP_BUTTON_CLASS}
        >
          −{fine}
        </button>

        {delayMs === 0 ? (
          <span
            data-testid="lyrics-offset-value"
            data-offset-ms="0"
            className="inline-flex h-7 min-w-[64px] shrink-0 items-center justify-center rounded-full border border-sky-400/25 bg-sky-500/10 px-2 text-[10.5px] font-semibold whitespace-nowrap text-sky-100 tabular-nums"
          >
            {valueText}
          </span>
        ) : (
          <button
            type="button"
            onClick={() => onChange(0)}
            data-testid="lyrics-offset-value"
            data-offset-ms={delayMs}
            aria-label={`${valueText} · ${t("lyrics.offsetResetTitle")}`}
            title={`${valueText} · ${t("lyrics.offsetResetTitle")}`}
            className="inline-flex h-7 min-w-[64px] shrink-0 items-center justify-center gap-1 rounded-full border border-amber-300/40 bg-amber-400/10 px-2 text-[10.5px] font-semibold whitespace-nowrap text-amber-100 tabular-nums transition hover:border-rose-300/60 hover:bg-rose-400/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
          >
            {valueText}
            <RotateCcw size={10} className="shrink-0" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={() => step(LYRICS_OFFSET_FINE_STEP_MS)}
          disabled={atLatest}
          data-testid="lyrics-offset-later-fine"
          aria-label={t("lyrics.offsetShiftLater", { seconds: fine })}
          title={t("lyrics.offsetShiftLater", { seconds: fine })}
          className={STEP_BUTTON_CLASS}
        >
          +{fine}
        </button>
        <button
          type="button"
          onClick={() => step(LYRICS_OFFSET_COARSE_STEP_MS)}
          disabled={atLatest}
          data-testid="lyrics-offset-later-coarse"
          aria-label={t("lyrics.offsetShiftLater", { seconds: coarse })}
          title={t("lyrics.offsetShiftLater", { seconds: coarse })}
          className={STEP_BUTTON_CLASS}
        >
          +{coarse}
        </button>
      </div>
    </div>
  );
}
