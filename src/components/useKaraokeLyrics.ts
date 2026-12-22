import { useCallback, useEffect, useMemo, useState } from "react";
import {
  fetchLyrics,
  rankLyricsCandidates,
  selectDefaultCandidate,
  type LyricsRequest,
  type LyricsResponse,
} from "../lib/lyrics";

export type LyricsLoadStatus = "loading" | "ready" | "error";

interface UseKaraokeLyricsOptions {
  title: string;
  artist: string;
  /** Clip length from the queue/metadata; used for matching and ranking. */
  durationSeconds: number;
  /** Manual search phrase; null/undefined follows the song itself. */
  manualQuery?: string | null;
}

/**
 * Loads lyrics for one song, ranks versions by how well they fit this clip and
 * tracks the chosen version. Shared by the guest lyrics card and full-screen lyrics sheet.
 */
export function useKaraokeLyrics({
  title,
  artist,
  durationSeconds,
  manualQuery = null,
}: UseKaraokeLyricsOptions) {
  /** Freeze the first known duration so player ticks never refetch the same song. */
  const [matchDuration] = useState(() => Math.max(0, Math.round(durationSeconds || 0)));
  const [status, setStatus] = useState<LyricsLoadStatus>("loading");
  const [response, setResponse] = useState<LyricsResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const reload = useCallback(() => setReloadToken((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    setStatus("loading");
    const request: LyricsRequest = manualQuery
      ? { query: manualQuery, durationSeconds: matchDuration }
      : { title, artist, durationSeconds: matchDuration };

    fetchLyrics(request, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setResponse(data);
        // Pick the version that best matches this exact clip, not merely the first hit.
        const preferred = selectDefaultCandidate(
          data.results,
          manualQuery ? undefined : { title, artist, durationSeconds: matchDuration },
        );
        setSelectedId((current) =>
          current && data.results.some((item) => item.id === current) ? current : (preferred?.id ?? null),
        );
        setStatus("ready");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        setResponse(null);
        setSelectedId(null);
        setStatus("error");
      });

    return () => controller.abort();
  }, [title, artist, matchDuration, manualQuery, reloadToken]);

  /** Best and most accurate version first, so the chooser also lists them in that order. */
  const results = useMemo(() => {
    const target = manualQuery ? undefined : { title, artist, durationSeconds: matchDuration };
    return rankLyricsCandidates(response?.results ?? [], target);
  }, [response, manualQuery, title, artist, matchDuration]);

  const selected = useMemo(
    () => results.find((item) => item.id === selectedId) ?? results[0] ?? null,
    [results, selectedId],
  );

  const timed = Boolean(
    selected?.timed && selected.lines.some((line) => typeof line.time === "number" && Number.isFinite(line.time)),
  );

  return { status, response, results, selected, selectedId, setSelectedId, timed, matchDuration, reload };
}
