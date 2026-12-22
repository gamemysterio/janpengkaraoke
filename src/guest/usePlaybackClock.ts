import { useEffect, useRef, useState } from "react";
import type { PublicPlaybackState } from "../db/types";

/** How far the local clock may run ahead if live reports stop arriving. */
export const MAX_CLOCK_EXTRAPOLATION_SECONDS = 3.5;
export const PLAYBACK_CLOCK_TICK_MS = 200;

interface PlaybackAnchor {
  elapsed: number;
  isPlaying: boolean;
  duration: number;
  at: number;
}

/** Elapsed seconds for a playback report, gliding forward while it is playing. */
export function interpolatePlaybackElapsed(
  anchor: Pick<PlaybackAnchor, "elapsed" | "isPlaying" | "duration">,
  receivedAt: number,
  now: number,
): number {
  const base = Math.max(0, Number.isFinite(anchor.elapsed) ? anchor.elapsed : 0);
  const duration = Math.max(0, Number.isFinite(anchor.duration) ? anchor.duration : 0);
  let elapsed = base;
  if (anchor.isPlaying) {
    const since = Math.max(0, now - receivedAt) / 1000;
    elapsed = base + Math.min(since, MAX_CLOCK_EXTRAPOLATION_SECONDS);
  }
  if (duration > 0) elapsed = Math.min(duration, elapsed);
  return elapsed;
}

/**
 * Smooth stage clock for a phone. The host reports position about once a second;
 * between reports the position glides forward only while the stage is playing.
 * When `active` is false (hidden, paused, or another song is selected) it returns 0.
 */
export function usePlaybackClock(playback: PublicPlaybackState | null, active: boolean): number {
  const elapsed = playback?.elapsed ?? 0;
  const isPlaying = Boolean(playback?.isPlaying);
  const duration = playback?.duration ?? 0;
  const anchorRef = useRef<PlaybackAnchor>({ elapsed, isPlaying, duration, at: Date.now() });
  const lastRef = useRef({ elapsed, isPlaying, duration });
  const [now, setNow] = useState(() => Date.now());

  // A fresh host report becomes the new anchor during this render, so a new
  // position is never extrapolated from the previous report's timestamp.
  if (
    lastRef.current.elapsed !== elapsed ||
    lastRef.current.isPlaying !== isPlaying ||
    lastRef.current.duration !== duration
  ) {
    lastRef.current = { elapsed, isPlaying, duration };
    anchorRef.current = { elapsed, isPlaying, duration, at: Date.now() };
  }

  useEffect(() => {
    if (!active || !isPlaying) return;
    const timer = window.setInterval(() => setNow(Date.now()), PLAYBACK_CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, [active, isPlaying]);

  if (!active || !playback) return 0;
  const anchor = anchorRef.current;
  const tickNow = now > anchor.at ? now : anchor.at;
  return interpolatePlaybackElapsed(anchor, anchor.at, tickNow);
}
