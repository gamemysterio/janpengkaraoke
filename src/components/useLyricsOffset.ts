import { useCallback, useMemo, useState } from "react";
import { clampLyricsOffsetMs, loadLyricsOffset, lyricsOffsetKey, saveLyricsOffset } from "../lib/lyricsOffset";

/**
 * Per-song timing offset persisted on this device. Returns the current delay
 * (positive = lyrics later) and a setter that clamps and remembers the value.
 */
export function useLyricsOffset(
  title: string,
  artist: string,
  durationSeconds: number,
): [number, (nextDelayMs: number) => void] {
  const key = lyricsOffsetKey({ title, artist, durationSeconds });
  const [saved, setSaved] = useState(() => ({ key, delayMs: loadLyricsOffset(key) }));
  // If the song changes without remounting, read the new song's saved value once.
  const delayMs = useMemo(
    () => (saved.key === key ? saved.delayMs : loadLyricsOffset(key)),
    [saved, key],
  );

  const setDelay = useCallback(
    (next: number) => {
      const value = clampLyricsOffsetMs(next);
      setSaved({ key, delayMs: value });
      saveLyricsOffset(key, value);
    },
    [key],
  );

  return [delayMs, setDelay];
}
