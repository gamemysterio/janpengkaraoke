import { describe, expect, it } from "vitest";
import { interpolatePlaybackElapsed, MAX_CLOCK_EXTRAPOLATION_SECONDS } from "./usePlaybackClock";

describe("phone playback clock", () => {
  it("holds the reported position while paused", () => {
    expect(interpolatePlaybackElapsed({ elapsed: 42.5, isPlaying: false, duration: 200 }, 1000, 4000)).toBe(42.5);
  });

  it("glides forward while the stage is playing", () => {
    expect(interpolatePlaybackElapsed({ elapsed: 20, isPlaying: true, duration: 200 }, 1000, 1500)).toBeCloseTo(20.5, 5);
  });

  it("never runs past the end of the song", () => {
    expect(interpolatePlaybackElapsed({ elapsed: 199.8, isPlaying: true, duration: 200 }, 1000, 2000)).toBe(200);
  });

  it("caps extrapolation when host reports stop arriving", () => {
    const value = interpolatePlaybackElapsed({ elapsed: 10, isPlaying: true, duration: 200 }, 1000, 61_000);
    expect(value).toBeCloseTo(10 + MAX_CLOCK_EXTRAPOLATION_SECONDS, 5);
  });

  it("handles missing or nonsensical values and backwards clocks safely", () => {
    expect(interpolatePlaybackElapsed({ elapsed: Number.NaN, isPlaying: true, duration: 0 }, 1000, 1200)).toBeCloseTo(
      0.2,
      5,
    );
    expect(interpolatePlaybackElapsed({ elapsed: 5, isPlaying: true, duration: 0 }, 2000, 1000)).toBe(5);
    expect(interpolatePlaybackElapsed({ elapsed: 5, isPlaying: false, duration: 0 }, 1000, 500)).toBe(5);
  });
});
