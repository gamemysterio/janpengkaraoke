import { useEffect, useRef } from "react";

interface YTPlayer {
  playVideo: () => void;
  pauseVideo?: () => void;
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

export interface YouTubePlayerProps {
  videoId: string;
  onEnded: () => void;
  onError: (code: number) => void;
  onProgress?: (elapsedSeconds: number, durationSeconds: number) => void;
}

/**
 * Thin wrapper around the official YouTube IFrame Player API.
 * Songs play inside YouTube's own embedded player; nothing is downloaded.
 */
export function YouTubePlayer({ videoId, onEnded, onError, onProgress }: YouTubePlayerProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onEnded, onError, onProgress });
  callbacks.current = { onEnded, onError, onProgress };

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
        const playerVars: Record<string, string | number> = {
          autoplay: 1,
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
              try {
                event.target.playVideo();
              } catch {
                /* autoplay may need a tap; the built-in controls still work */
              }
            },
            onStateChange: (event) => {
              if (!cancelled && event.data === 0) callbacks.current.onEnded();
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
