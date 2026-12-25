import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Check,
  Globe2,
  History,
  Link2,
  Loader2,
  Mic2,
  MicVocal,
  Music2,
  Plus,
  Search,
  Shuffle,
  Sparkles,
  WifiOff,
  XCircle,
} from "lucide-react";
import type { SearchMode } from "../db/types";
import { loadLibraryAllVersions, saveLibraryAllVersions } from "../db/localDb";
import type { Translate } from "../i18n/i18n";
import { Switch } from "../components/Switch";
import { formatDuration } from "../lib/format";
import { parseYouTubeId, searchYouTubeVideos, type YouTubeSearchResult } from "../lib/youtube";
import { GUEST_CATEGORIES, pickRandomQuery, shuffleItems, type GuestCategoryId } from "./library";
import type { GuestSongMeta } from "./types";

type LoadStatus = "idle" | "loading" | "ready" | "error";

/** The server returns up to 24 results; the scrollable playlist shows them all. */
const RECOMMENDED_LIMIT = 24;

interface GuestSongsTabProps {
  t: Translate;
  /** Relay connected and host online; sending songs needs the host. */
  online: boolean;
  queuedVideoIds: Set<string>;
  historySongs: YouTubeSearchResult[];
  pendingVideoId: string | null;
  onAdd: (videoId: string) => void;
  onLyrics: (song: GuestSongMeta) => void;
}

function toMeta(item: YouTubeSearchResult): GuestSongMeta {
  return {
    videoId: item.videoId,
    title: item.title,
    artist: item.channelName,
    durationSeconds: item.durationSeconds,
  };
}

function SongCard({
  item,
  t,
  queued,
  adding,
  blocked,
  onAdd,
  onLyrics,
}: {
  item: YouTubeSearchResult;
  t: Translate;
  queued: boolean;
  adding: boolean;
  /** Another song request is in flight, so this button must wait too. */
  blocked: boolean;
  onAdd: () => void;
  onLyrics: () => void;
}) {
  return (
    <article className="guest-song-card flex items-center gap-2.5 sm:gap-3">
      <div className="relative h-[52px] w-[84px] shrink-0 overflow-hidden rounded-xl bg-black ring-1 ring-white/10 sm:h-[58px] sm:w-[92px]">
        <img
          src={item.thumbnailUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
        {item.durationSeconds > 0 && (
          <span className="absolute right-1 bottom-1 rounded-md bg-black/80 px-1.5 py-0.5 text-[9px] font-semibold text-white tabular-nums">
            {formatDuration(item.durationSeconds)}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <h3 className="line-clamp-2 text-[13px] leading-snug font-semibold text-slate-50" title={item.title}>
          {item.title}
        </h3>
        <p className="mt-0.5 truncate text-[11px] text-slate-400">{item.channelName}</p>
        <button
          type="button"
          onClick={onLyrics}
          className="guest-lyric-btn mt-1.5"
          aria-label={`${t("guest.lyrics")}: ${item.title}`}
        >
          <MicVocal size={11} />
          {t("guest.lyrics")}
        </button>
      </div>

      <button
        type="button"
        onClick={onAdd}
        disabled={queued || blocked}
        aria-label={t("guest.addAria", { title: item.title })}
        title={queued ? t("guest.added") : t("guest.add")}
        className={`guest-add-btn ${queued ? "guest-add-btn-done" : ""} ${blocked && !queued && !adding ? "opacity-40" : ""}`}
      >
        {adding ? (
          <Loader2 size={17} className="animate-spin" />
        ) : queued ? (
          <Check size={17} strokeWidth={2.7} />
        ) : (
          <Plus size={19} strokeWidth={2.7} />
        )}
        <span className="sr-only">{queued ? t("guest.added") : t("guest.add")}</span>
      </button>
    </article>
  );
}

/** Search + random category discovery + lyrics sheet launcher for the guest phone. */
export function GuestSongsTab({
  t,
  online,
  queuedVideoIds,
  historySongs,
  pendingVideoId,
  onAdd,
  onLyrics,
}: GuestSongsTabProps) {
  const [category, setCategory] = useState<GuestCategoryId>("all");
  const [recStatus, setRecStatus] = useState<LoadStatus>("loading");
  const [recommended, setRecommended] = useState<YouTubeSearchResult[]>([]);
  const [shuffleTick, setShuffleTick] = useState(0);
  /** Library/recommended switch: off = karaoke only (default), on = every version. */
  const [libraryAllVersions, setLibraryAllVersions] = useState(loadLibraryAllVersions);
  const changeLibraryAllVersions = (next: boolean) => {
    setLibraryAllVersions(next);
    saveLibraryAllVersions(next);
  };

  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<SearchMode>("karaoke");
  const [status, setStatus] = useState<LoadStatus>("idle");
  const [results, setResults] = useState<YouTubeSearchResult[]>([]);
  const [searchedQuery, setSearchedQuery] = useState("");

  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState(false);

  const searchSeq = useRef(0);
  const searchAbort = useRef<AbortController | null>(null);
  const lastQueryByCategory = useRef<Partial<Record<GuestCategoryId, string>>>({});
  const historySongsRef = useRef(historySongs);
  historySongsRef.current = historySongs;
  const historyKey = historySongs.map((item) => item.videoId).join("|");

  useEffect(
    () => () => {
      searchAbort.current?.abort();
    },
    [],
  );

  // ---- Played history (shuffled on tap / shuffle without flickering on 1s ticks) ----
  useEffect(() => {
    if (category !== "history") return;
    setRecommended(shuffleItems(historySongsRef.current));
    setRecStatus("ready");
  }, [category, shuffleTick, historyKey]);

  // ---- Random category recommendations ---------------------------------
  useEffect(() => {
    if (category === "history") return;
    const chosen = GUEST_CATEGORIES.find((entry) => entry.id === category) ?? GUEST_CATEGORIES[1];
    const pickedQuery = pickRandomQuery(chosen.queries, lastQueryByCategory.current[category]);
    lastQueryByCategory.current[category] = pickedQuery;

    const controller = new AbortController();
    const libraryMode: SearchMode = libraryAllVersions ? "normal" : "karaoke";
    setRecommended([]);
    setRecStatus("loading");
    void searchYouTubeVideos(pickedQuery, libraryMode, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok) {
        setRecommended(shuffleItems(result.results));
        setRecStatus("ready");
      } else if (result.code !== "ABORTED") {
        setRecStatus("error");
      }
    });
    return () => controller.abort();
  }, [category, shuffleTick, libraryAllVersions]);

  // ---- Search ----------------------------------------------------------
  const runSearch = async (rawQuery: string, nextMode: SearchMode) => {
    const q = rawQuery.replace(/\s+/g, " ").trim();
    if (!q) return;
    searchAbort.current?.abort();
    const controller = new AbortController();
    searchAbort.current = controller;
    searchSeq.current += 1;
    const seq = searchSeq.current;
    setSearchedQuery(q);
    setStatus("loading");
    const result = await searchYouTubeVideos(q, nextMode, controller.signal);
    if (seq !== searchSeq.current || controller.signal.aborted) return;
    if (result.ok) {
      setResults(result.results);
      setStatus("ready");
      return;
    }
    if (result.code === "ABORTED") return;
    setResults([]);
    setStatus("error");
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void runSearch(query, mode);
  };

  const toggleMode = () => {
    const next: SearchMode = mode === "karaoke" ? "normal" : "karaoke";
    setMode(next);
    if (status === "ready" || status === "error") void runSearch(searchedQuery || query, next);
  };

  const clearSearch = () => {
    searchAbort.current?.abort();
    searchSeq.current += 1;
    setStatus("idle");
    setResults([]);
    setSearchedQuery("");
  };

  const pickCategory = (id: GuestCategoryId) => {
    setCategory(id);
    setShuffleTick((value) => value + 1);
    clearSearch();
  };

  const triggerShuffle = () => {
    setShuffleTick((value) => value + 1);
  };

  const handleLinkSubmit = (event: FormEvent) => {
    event.preventDefault();
    const videoId = parseYouTubeId(link);
    if (!videoId) {
      setLinkError(true);
      return;
    }
    setLinkError(false);
    setLink("");
    setLinkOpen(false);
    onAdd(videoId);
  };

  const searching = status === "loading";

  return (
    <div className="guest-songs-tab flex flex-col gap-2">
      {/* Search */}
      <section className="glass shrink-0 rounded-2xl p-2.5 sm:rounded-3xl sm:p-4">
        <form onSubmit={handleSubmit} role="search" aria-label={t("join.searchInputLabel")}>
          <div className="flex items-center gap-2">
            <label htmlFor="guest-song-search" className="sr-only">
              {t("join.searchInputLabel")}
            </label>
            <div className="relative min-w-0 flex-1">
              <Search
                size={17}
                className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-500"
              />
              <input
                id="guest-song-search"
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={80}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("guest.searchPlaceholder")}
                className="guest-search-input"
              />
            </div>
            <button
              type="submit"
              disabled={!query.trim() || searching}
              className="guest-search-submit"
              aria-label={t("guest.searchAction")}
            >
              {searching ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} strokeWidth={2.6} />}
            </button>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={toggleMode}
              aria-pressed={mode === "karaoke"}
              className={`guest-mode-chip ${mode === "karaoke" ? "guest-mode-chip-on" : ""}`}
            >
              {mode === "karaoke" ? <Mic2 size={12} /> : <Globe2 size={12} />}
              {mode === "karaoke" ? t("guest.modeKaraoke") : t("guest.modeAll")}
            </button>
            <button
              type="button"
              onClick={() => {
                setLinkOpen((open) => !open);
                setLinkError(false);
              }}
              aria-expanded={linkOpen}
              className="guest-mode-chip"
            >
              <Link2 size={12} />
              {t("guest.linkToggle")}
            </button>
            {status !== "idle" && (
              <button type="button" onClick={clearSearch} className="ml-auto text-[11px] font-medium text-slate-400 hover:text-white">
                {t("guest.backToBrowse")}
              </button>
            )}
          </div>

          {!online && (
            <p
              role="status"
              className="mt-2 flex items-center gap-1.5 rounded-xl border border-gold-400/20 bg-gold-400/10 px-2.5 py-1.5 text-[11px] leading-snug font-medium text-gold-100"
            >
              <WifiOff size={12} className="shrink-0" />
              {t("guest.offlineSendHint")}
            </p>
          )}
        </form>

        {linkOpen && (
          <form onSubmit={handleLinkSubmit} className="mt-2 space-y-1.5 border-t border-white/10 pt-2">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={2048}
                value={link}
                onChange={(event) => {
                  setLink(event.target.value);
                  if (linkError) setLinkError(false);
                }}
                placeholder={t("guest.linkPlaceholder")}
                aria-label={t("guest.linkPlaceholder")}
                aria-invalid={linkError}
                aria-describedby={linkError ? "guest-link-error" : undefined}
                className={`input h-10 min-w-0 flex-1 py-2 text-[13px] ${linkError ? "border-rose-400/70" : ""}`}
              />
              <button type="submit" disabled={!link.trim() || Boolean(pendingVideoId) || !online} className="btn btn-primary h-10 px-3 text-xs">
                {t("guest.linkAdd")}
              </button>
            </div>
            {linkError && (
              <p id="guest-link-error" className="text-[11px] font-medium text-rose-300">
                {t("guest.linkInvalid")}
              </p>
            )}
          </form>
        )}
      </section>

      {/* Categories and discovery */}
      <section aria-label={t("guest.library")} className="shrink-0">
        <div className="mb-1.5">
          <div className="flex items-center gap-2">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-brand-500/15 text-brand-300">
              <Music2 size={13} />
            </span>
            <h2 className="min-w-0 flex-1 truncate text-[13px] font-bold text-white">{t("guest.library")}</h2>
            <label
              htmlFor="guest-library-all-versions"
              className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] py-0.5 pr-0.5 pl-2.5"
            >
              <span className="text-[10.5px] font-semibold text-slate-300" aria-hidden="true">
                {libraryAllVersions ? t("guest.modeAll") : t("guest.modeKaraoke")}
              </span>
              <Switch
                id="guest-library-all-versions"
                checked={libraryAllVersions}
                onChange={changeLibraryAllVersions}
                label={t("guest.libraryVersionToggle")}
                title={t("guest.libraryVersionToggle")}
              />
            </label>
          </div>
          <p className="guest-library-hint mt-0.5 text-[10.5px] leading-snug text-slate-500">{t("guest.libraryHint")}</p>
        </div>

        <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label={t("guest.library")}>
          {GUEST_CATEGORIES.map((entry) => {
            const Icon = entry.icon;
            const active = category === entry.id && status === "idle";
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => pickCategory(entry.id)}
                aria-pressed={active}
                className={`guest-cat-chip ${active ? "guest-cat-chip-active" : ""}`}
              >
                <Icon size={13} />
                {t(entry.labelKey)}
              </button>
            );
          })}
        </div>
      </section>

      {/* Results / recommended — fills the remaining phone height when the tab is docked. */}
      <section aria-live="polite" className="guest-songs-results min-h-48">
        {status === "idle" ? (
          <>
            <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-[13px] font-bold text-white">
                {category === "history" ? (
                  <History size={14} className="text-aqua-400" />
                ) : (
                  <Sparkles size={14} className="text-gold-400" />
                )}
                {category === "history" ? t("guest.catHistory") : t("guest.recommended")}
              </h2>
              <div className="flex items-center gap-2">
                <span className="hidden text-[10.5px] text-slate-500 min-[360px]:inline">
                  {t("guest.recommendedHint")}
                </span>
                <button
                  type="button"
                  onClick={triggerShuffle}
                  disabled={recStatus === "loading" || (category === "history" && recommended.length < 2)}
                  className="guest-mode-chip py-1 text-[11px] disabled:opacity-40"
                >
                  <Shuffle size={11} />
                  {t("guest.shuffle")}
                </button>
              </div>
            </div>

            {recStatus === "loading" && (
              <div className="space-y-2">
                {[0, 1, 2].map((index) => (
                  <div key={index} className="guest-song-card animate-pulse">
                    <div className="h-[52px] w-[84px] shrink-0 rounded-xl bg-white/10 sm:h-[58px] sm:w-[92px]" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-4/5 rounded bg-white/10" />
                      <div className="h-2.5 w-2/5 rounded bg-white/[0.07]" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {recStatus === "error" && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-3 text-sm text-rose-100">
                <XCircle size={17} className="mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p>{t("guest.searchFailed")}</p>
                  <button
                    type="button"
                    onClick={triggerShuffle}
                    className="btn btn-ghost btn-sm mt-2"
                  >
                    {t("guest.retry")}
                  </button>
                </div>
              </div>
            )}

            {recStatus === "ready" && recommended.length === 0 && (
              <div className="rounded-2xl border border-dashed border-white/10 px-4 py-7 text-center text-sm text-slate-400">
                {category === "history" ? t("guest.historyEmpty") : t("guest.searchEmpty")}
              </div>
            )}

            {recStatus === "ready" && recommended.length > 0 && (
              <div
                className="guest-song-scroll"
                role="region"
                tabIndex={0}
                aria-label={category === "history" ? t("guest.catHistory") : t("guest.recommended")}
                data-testid="guest-recommended-scroll"
              >
                <ul className="space-y-2" data-testid="guest-recommended-list">
                  {recommended.slice(0, RECOMMENDED_LIMIT).map((item) => (
                    <li key={item.videoId}>
                      <SongCard
                        item={item}
                        t={t}
                        queued={queuedVideoIds.has(item.videoId)}
                        adding={pendingVideoId === item.videoId}
                        blocked={pendingVideoId !== null || !online}
                        onAdd={() => onAdd(item.videoId)}
                        onLyrics={() => onLyrics(toMeta(item))}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="mb-1.5 flex shrink-0 items-center gap-1.5">
              <h2 className="min-w-0 flex-1 truncate text-[13px] font-bold text-white">
                {t("guest.searchResultsFor", { query: searchedQuery })}
              </h2>
              {status === "ready" && (
                <span className="chip chip-muted shrink-0">{t("guest.resultCount", { count: results.length })}</span>
              )}
            </div>

            {status === "loading" && (
              <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-4 text-sm text-slate-300">
                <Loader2 size={17} className="animate-spin text-brand-300" />
                {t("join.searching")}
              </div>
            )}

            {status === "error" && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-3 text-sm text-rose-100">
                <XCircle size={17} className="mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p>{t("guest.searchFailed")}</p>
                  <button
                    type="button"
                    onClick={() => void runSearch(searchedQuery || query, mode)}
                    className="btn btn-ghost btn-sm mt-2"
                  >
                    {t("guest.retry")}
                  </button>
                </div>
              </div>
            )}

            {status === "ready" && results.length === 0 && (
              <div className="rounded-2xl border border-dashed border-white/10 px-4 py-7 text-center">
                <Search size={20} className="mx-auto mb-2 text-slate-500" />
                <p className="text-sm text-slate-400">{t("guest.searchEmpty")}</p>
                {mode === "karaoke" && (
                  <button
                    type="button"
                    onClick={() => {
                      const next: SearchMode = "normal";
                      setMode(next);
                      void runSearch(searchedQuery, next);
                    }}
                    className="btn btn-ghost btn-sm mt-3"
                  >
                    {t("join.searchSwitchNormal")}
                  </button>
                )}
              </div>
            )}

            {status === "ready" && results.length > 0 && (
              <div
                className="guest-song-scroll"
                role="region"
                tabIndex={0}
                aria-label={t("guest.searchResultsFor", { query: searchedQuery })}
                data-testid="guest-search-scroll"
              >
                <ul className="space-y-2" data-testid="guest-search-list">
                  {results.map((item) => (
                    <li key={item.videoId}>
                      <SongCard
                        item={item}
                        t={t}
                        queued={queuedVideoIds.has(item.videoId)}
                        adding={pendingVideoId === item.videoId}
                        blocked={pendingVideoId !== null || !online}
                        onAdd={() => onAdd(item.videoId)}
                        onLyrics={() => onLyrics(toMeta(item))}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
