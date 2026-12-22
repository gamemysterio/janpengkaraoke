import { computeLineProgress, computeWordProgress, estimateLineEnd, type LyricLine } from "../lib/lyrics";

/** Active line with a blue gradient that flows across the text as it is sung. */
export function ActiveKaraokeLine({
  line,
  nextLine,
  elapsed,
  isPlaying,
}: {
  line: LyricLine;
  nextLine: LyricLine | null;
  /** Clip position already corrected by the sync offset. */
  elapsed: number;
  isPlaying: boolean;
}) {
  const flowState = isPlaying ? "running" : "paused";
  const words = line.words?.filter((word) => word.text.length > 0) ?? [];
  if (words.length > 0) {
    return (
      <span className="relative block text-balance">
        <span className="block text-white/95">
          {words.map((word, index) => (
            <span key={index} className="inline-block whitespace-pre-wrap align-baseline">
              {word.text}
            </span>
          ))}
        </span>
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 block">
          {words.map((word, index) => {
            const fill = computeWordProgress(word, elapsed);
            return (
              <span
                key={index}
                className="lyric-fill inline-block whitespace-pre-wrap align-baseline"
                style={{
                  clipPath: `inset(0 ${(100 - fill * 100).toFixed(2)}% 0 0)`,
                  transition: "clip-path 360ms linear",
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

  const fill = computeLineProgress(line, estimateLineEnd(line, nextLine), elapsed);
  return (
    <span className="relative block text-balance">
      <span className="block text-white/95">{line.text}</span>
      <span
        aria-hidden="true"
        className="lyric-fill pointer-events-none absolute inset-0 block"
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
