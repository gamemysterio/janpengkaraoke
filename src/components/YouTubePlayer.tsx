import { useEffect, useRef } from "react";

export interface PlayerControls {
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  getState: () => number;
}

export type PlayerPlaybackState = "playing" | "paused" | "ended" | "buffering" | "other";

interface YTPlayer {
  playVideo: () => void;
  pauseVideo?: () => void;
  seekTo?: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume?: (volume: number) => void;
  mute?: () => void;
  unMute?: () => void;
  getPlayerState?: () => number;
  destroy: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayer }) => void;
        onStateChange?: (event: { data: number; target: YTPlayer }) => void;
        onError?: (event: { data: number }) => void;
      };
    },
  ) => YTPlayer;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!apiPromise) {
    apiPromise = new Promise<YTNamespace>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        apiPromise = null;
        reject(new Error("YouTube player API timed out"));
      }, 15_000);
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        try {
          previous?.();
        } catch {
          /* ignore */
        }
        window.clearTimeout(timeout);
        if (window.YT?.Player) resolve(window.YT);
        else {
          apiPromise = null;
          reject(new Error("YouTube player API unavailable"));
        }
      };
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        apiPromise = null;
        reject(new Error("YouTube player API failed to load"));
      };
      document.head.appendChild(script);
    });
  }
  return apiPromise;
}

function mapPlayerState(code: number): PlayerPlaybackState {
  if (code === 1) return "playing";
  if (code === 2) return "paused";
  if (code === 0) return "ended";
  if (code === 3) return "buffering";
  return "other";
}

export interface YouTubePlayerProps {
  videoId: string;
  onEnded: () => void;
  onError: (code: number) => void;
  onProgress?: (elapsedSeconds: number, durationSeconds: number) => void;
  onReady?: (controls: PlayerControls) => void;
  onPlaybackState?: (state: PlayerPlaybackState) => void;
  /** Asked when the player is created; false keeps a hidden stage silent until it is shown. */
  shouldAutoplay?: () => boolean;
}

/**
 * Thin wrapper around the official YouTube IFrame Player API.
 * Songs play inside YouTube's own embedded player; nothing is downloaded.
 */
export function YouTubePlayer({
  videoId,
  onEnded,
  onError,
  onProgress,
  onReady,
  onPlaybackState,
  shouldAutoplay,
}: YouTubePlayerProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onEnded, onError, onProgress, onReady, onPlaybackState, shouldAutoplay });
  callbacks.current = { onEnded, onError, onProgress, onReady, onPlaybackState, shouldAutoplay };

  useEffect(() => {
    let cancelled = false;
    let player: YTPlayer | null = null;
    let ticker: number | undefined;

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled || !mountRef.current) return;
        mountRef.current.innerHTML = "";
        const target = document.createElement("div");
        target.className = "h-full w-full";
        mountRef.current.appendChild(target);

        const protocol = window.location.protocol;
        const autoplay = callbacks.current.shouldAutoplay?.() ?? true;
        const playerVars: Record<string, string | number> = {
          autoplay: autoplay ? 1 : 0,
          rel: 0,
          playsinline: 1,
          controls: 1,
          modestbranding: 1,
          iv_load_policy: 3,
        };
        if (protocol === "http:" || protocol === "https:") playerVars.origin = window.location.origin;

        player = new YT.Player(target, {
          videoId,
          playerVars,
          events: {
            onReady: (event) => {
              if (cancelled) return;
              const activePlayer = player;
              const controls: PlayerControls = {
                play: () => {
                  try {
                    activePlayer?.playVideo();
                  } catch {
                    /* ignore */
                  }
                },
                pause: () => {
                  try {
                    activePlayer?.pauseVideo?.();
                  } catch {
                    /* ignore */
                  }
                },
                seekTo: (seconds) => {
                  try {
                    activePlayer?.seekTo?.(seconds, true);
                  } catch {
                    /* ignore */
                  }
                },
                setVolume: (volume) => {
                  try {
                    activePlayer?.setVolume?.(Math.min(100, Math.max(0, Math.round(volume))));
                  } catch {
                    /* ignore */
                  }
                },
                mute: () => {
                  try {
                    activePlayer?.mute?.();
                  } catch {
                    /* ignore */
                  }
                },
                unMute: () => {
                  try {
                    activePlayer?.unMute?.();
                  } catch {
                    /* ignore */
                  }
                },
                getState: () => {
                  try {
                    return activePlayer?.getPlayerState?.() ?? -1;
                  } catch {
                    return -1;
                  }
                },
              };
              callbacks.current.onReady?.(controls);
              if (callbacks.current.shouldAutoplay?.() ?? true) {
                try {
                  event.target.playVideo();
                } catch {
                  /* autoplay may need a tap; the built-in controls still work */
                }
              }
            },
            onStateChange: (event) => {
              if (cancelled) return;
              const mapped = mapPlayerState(event.data);
              callbacks.current.onPlaybackState?.(mapped);
              if (event.data === 0) callbacks.current.onEnded();
            },
            onError: (event) => {
              if (!cancelled) callbacks.current.onError(event.data);
            },
          },
        });

        ticker = window.setInterval(() => {
          if (cancelled || !player) return;
          try {
            const elapsed = player.getCurrentTime();
            const duration = player.getDuration();
            if (typeof elapsed === "number" && typeof duration === "number" && Number.isFinite(duration)) {
              callbacks.current.onProgress?.(elapsed, duration);
            }
          } catch {
            /* player not ready yet */
          }
        }, 500);
      })
      .catch(() => {
        if (!cancelled) callbacks.current.onError(-1);
      });

    return () => {
      cancelled = true;
      if (ticker) window.clearInterval(ticker);
      try {
        player?.destroy();
      } catch {
        /* ignore */
      }
      player = null;
      if (mountRef.current) mountRef.current.innerHTML = "";
    };
  }, [videoId]);

  return <div ref={mountRef} className="absolute inset-0 h-full w-full" />;
}
