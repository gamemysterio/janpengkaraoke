import type { LyricsDisplayMode } from "../db/types";
import { computeLineProgress, computeWordProgress, estimateLineEnd, type LyricLine } from "../lib/lyrics";

/**
 * Active timed line rendered in the style picked on the guest phone:
 * - karaoke: one full-line wipe/sweep (ignores word timestamps)
 * - word:    per-word highlight when word timings exist, line wipe otherwise
 * - lyric:   clean bright overlay line with no moving fill
 * - synced:  bright timed line with a progress bar underneath
 */
export function ActiveKaraokeLine({
  line,
  nextLine,
  elapsed,
  isPlaying,
  mode = "karaoke",
}: {
  line: LyricLine;
  nextLine: LyricLine | null;
  /** Clip position already corrected by the sync offset. */
  elapsed: number;
  isPlaying: boolean;
  mode?: LyricsDisplayMode;
}) {
  const flowState = isPlaying ? "running" : "paused";
  const fill = computeLineProgress(line, estimateLineEnd(line, nextLine), elapsed);

  if (mode === "lyric") {
    return (
      <span className="lyric-active-plain lyric-base-text block text-balance text-white" data-karaoke-style="lyric">
        {line.text}
      </span>
    );
  }

  if (mode === "synced") {
    return (
      <span className="relative block text-balance" data-karaoke-style="synced">
        <span className="lyric-synced-active lyric-base-text block text-white">{line.text}</span>
        <span aria-hidden="true" className="lyric-synced-track mx-auto mt-2 block overflow-hidden rounded-full">
          <span
            className="lyric-synced-progress block h-full rounded-full"
            style={{ width: `${Math.min(100, Math.max(0, fill * 100)).toFixed(2)}%` }}
          />
        </span>
      </span>
    );
  }

  const words = line.words?.filter((word) => word.text.length > 0) ?? [];
  if (mode === "word" && words.length > 0) {
    return (
      <span className="relative block text-balance" data-karaoke-style="word">
        <span className="lyric-base-text block text-white/95">
          {words.map((word, index) => (
            <span key={index} className="lyric-word inline-block whitespace-pre-wrap align-baseline">
              {word.text}
            </span>
          ))}
        </span>
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 block">
          {words.map((word, index) => {
            const progress = computeWordProgress(word, elapsed);
            return (
              <span
                key={index}
                className="lyric-fill lyric-word-fill inline-block whitespace-pre-wrap align-baseline"
                style={{
                  clipPath: `inset(0 ${(100 - progress * 100).toFixed(2)}% 0 0)`,
                  transition: "clip-path 260ms linear",
                  animationPlayState: flowState,
                }}
              >
                {word.text}
              </span>
            );
          })}
        </span>
      </span>
    );
  }

  // Karaoke Overlay (full-line wipe/sweep). Word-by-word falls back here when
  // the chosen lyrics source has no word-level timestamps.
  return (
    <span
      className="relative block text-balance"
      data-karaoke-style={mode === "word" ? "word-fallback" : "karaoke"}
    >
      <span className="lyric-base-text block text-white/95">{line.text}</span>
      <span
        aria-hidden="true"
        className="lyric-fill lyric-wipe-fill pointer-events-none absolute inset-0 block"
        style={{
          clipPath: `inset(0 ${(100 - fill * 100).toFixed(2)}% 0 0)`,
          transition: "clip-path 460ms linear",
          animationPlayState: flowState,
        }}
      >
        {line.text}
      </span>
    </span>
  );
}
