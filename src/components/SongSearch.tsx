import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ChangeEvent } from "react";
import { History, ListPlus, Loader2, Search, Trash2, WandSparkles, XCircle, Music, Mic, Film, Zap } from "lucide-react";
import { useI18n } from "../i18n/i18n";
import type { SearchMode } from "../db/types";
import { loadSearchHistory, saveSearchHistory, type SearchHistoryEntry } from "../db/localDb";
import { formatDuration } from "../lib/format";
import { searchYouTubeVideos, type SearchCode, type YouTubeSearchResult } from "../lib/youtube";

const HISTORY_LIMIT = 8;

const VIDEO_SUGGESTIONS = [
  "karaoke",
  "instrumental",
  "backing track",
  "minus one",
  "lyrics",
  "acoustic",
  "piano cover",
  "guitar cover",
  "cover",
  "official",
  "live",
  "remix",
] as const;

const SEARCH_CATEGORIES = [
  { id: "all", labelKey: "join.searchCategoryAll", icon: Music, color: "brand" },
  { id: "karaoke", labelKey: "join.searchCategoryKaraoke", icon: Mic, color: "orange" },
  { id: "instrumental", labelKey: "join.searchCategoryInstrumental", icon: Film, color: "aqua" },
  { id: "cover", labelKey: "join.searchCategoryCover", icon: Zap, color: "gold" },
] as const;

type SearchStatus = "idle" | "loading" | "ready" | "error";

interface SongSearchProps {
  /** Bump this after a song was sent so the search resets for the next one. */
  resetKey: number;
  /** Video whose details are currently being checked before showing the preview. */
  pickingId: string | null;
  onPick: (videoId: string) => void;
}

/**
 * Guest song finder with two search modes:
 * 1. General YouTube search (image.png style) - search all songs
 * 2. Karaoke/Normal toggle (image-2.png style) - filter karaoke versions
 */
export function SongSearch({ resetKey, pickingId, onPick }: SongSearchProps) {
  const { t } = useI18n();
  const [searchMode, setSearchMode] = useState<"general" | "filtered">("filtered");
  const [mode, setMode] = useState<SearchMode>("karaoke");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<SearchStatus>("idle");
  const [results, setResults] = useState<YouTubeSearchResult[]>([]);
  const [errorCode, setErrorCode] = useState<SearchCode>("SEARCH_UNAVAILABLE");
  const [searched, setSearched] = useState<{ query: string; mode: SearchMode } | null>(null);
  const [history, setHistory] = useState<SearchHistoryEntry[]>(() => loadSearchHistory());
  const [showHistory, setShowHistory] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestionIndex, setSuggestionIndex] = useState(-1);
  const [selectedCategory, setSelectedCategory] = useState("all");

  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // A new song was accepted: clear the search so the guest can look for the next one.
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    seqRef.current += 1;
    setQuery("");
    setStatus("idle");
    setResults([]);
    setErrorCode("SEARCH_UNAVAILABLE");
    setSearched(null);
    setShowHistory(false);
    setShowSuggestions(false);
  }, [resetKey]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  const buildSearchQuery = (rawQuery: string, searchMode: "general" | "filtered", mode: SearchMode, category: string) => {
    let q = rawQuery.replace(/\s+/g, " ").trim();
    if (!q) return q;

    if (searchMode === "filtered") {
      if (mode === "karaoke") {
        // Add karaoke-specific keywords
        const karaokeKeywords = ["karaoke", "คาราโอเกะ", "instrumental", "backing track", "minus one", "ลบเสียงร้อง", "เพลงเปล่า", "sing along"];
        const hasKaraokeKeyword = karaokeKeywords.some(kw => q.toLowerCase().includes(kw));
        if (!hasKaraokeKeyword) {
          q = `${q} karaoke`;
        }
      }
    } else {
      // General search with optional category filter
      if (category !== "all") {
        const categoryKeywords: Record<string, string> = {
          karaoke: "karaoke",
          instrumental: "instrumental",
          cover: "cover",
        };
        if (categoryKeywords[category] && !q.toLowerCase().includes(categoryKeywords[category])) {
          q = `${q} ${categoryKeywords[category]}`;
        }
      }
    }
    return q;
  };

  const runSearch = async (rawQuery: string, searchMode: "general" | "filtered", nextMode: SearchMode, category: string) => {
    const q = rawQuery.replace(/\s+/g, " ").trim();
    if (!q) {
      inputRef.current?.focus();
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = seqRef.current + 1;
    seqRef.current = seq;

    const finalQuery = buildSearchQuery(q, searchMode, nextMode, category);
    
    setSearchMode(searchMode);
    setMode(nextMode);
    setSelectedCategory(category);
    setQuery(q);
    setSearched({ query: finalQuery, mode: nextMode });
    setStatus("loading");
    setShowHistory(false);
    setShowSuggestions(false);

    const result = await searchYouTubeVideos(finalQuery, nextMode, controller.signal);
    if (seq !== seqRef.current || controller.signal.aborted) return;

    if (result.ok) {
      setResults(result.results);
      setStatus("ready");
      setHistory((current) => {
        const next = [
          { query: q, mode: nextMode },
          ...current.filter((entry) => !(entry.mode === nextMode && entry.query.toLowerCase() === q.toLowerCase())),
        ].slice(0, HISTORY_LIMIT);
        saveSearchHistory(next);
        return next;
      });
      return;
    }
    if (result.code === "ABORTED") return;
    setResults([]);
    setErrorCode(result.code);
    setStatus("error");
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void runSearch(query, searchMode, mode, selectedCategory);
  };

  const handleToggleMode = () => {
    const next: SearchMode = mode === "karaoke" ? "normal" : "karaoke";
    setMode(next);
    if (query.trim()) void runSearch(query, searchMode, next, selectedCategory);
    else inputRef.current?.focus();
  };

  const handlePickHistory = (entry: SearchHistoryEntry) => {
    void runSearch(entry.query, searchMode, entry.mode, selectedCategory);
  };

  const handleClearHistory = () => {
    setHistory([]);
    saveSearchHistory([]);
  };

  const handleRetry = () => {
    if (searched) void runSearch(searched.query, searchMode, searched.mode, selectedCategory);
  };

  const handleTryNormal = () => {
    if (searched) void runSearch(searched.query, searchMode, "normal", selectedCategory);
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    setQuery(value);
    if (status === "error") setStatus("idle");
    if (value.trim()) {
      setShowSuggestions(true);
    } else {
      setShowSuggestions(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void runSearch(query, searchMode, mode, selectedCategory);
      return;
    }
    if (!showSuggestions) return;
    const filtered = VIDEO_SUGGESTIONS.filter((s) =>
      s.toLowerCase().includes(query.toLowerCase())
    );
    if (filtered.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSuggestionIndex((i) => (i + 1) % filtered.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSuggestionIndex((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (event.key === "Tab" && suggestionIndex >= 0) {
      event.preventDefault();
      const completed = query.split(/\s+/).slice(0, -1).join(" ") + (query.endsWith(" ") ? "" : " ") + filtered[suggestionIndex];
      setQuery(completed);
      setShowSuggestions(false);
    }
  };

  const handleFocus = () => {
    if (query.trim()) setShowSuggestions(true);
  };

  const handleBlur = () => {
    setTimeout(() => setShowSuggestions(false), 150);
  };

  const handleSuggestionClick = (suggestion: string) => {
    const completed = query.split(/\s+/).slice(0, -1).join(" ") + (query.endsWith(" ") ? "" : " ") + suggestion;
    setQuery(completed);
    setShowSuggestions(false);
    inputRef.current?.focus();
  };

  const handleCategoryClick = (categoryId: string) => {
    if (searchMode === "filtered") return;
    setSelectedCategory(categoryId);
    if (query.trim()) void runSearch(query, searchMode, mode, categoryId);
  };

  const handleSearchModeToggle = () => {
    const next = searchMode === "general" ? "filtered" : "general";
    setSearchMode(next);
    if (query.trim()) void runSearch(query, next, mode, selectedCategory);
  };

  const karaokeActive = mode === "karaoke";
  const toggleLabel = karaokeActive ? t("join.searchKaraokeOn") : t("join.searchKaraokeOff");
  const searching = status === "loading";

  const filteredSuggestions = VIDEO_SUGGESTIONS.filter((s) =>
    s.toLowerCase().includes(query.toLowerCase())
  ).slice(0, 5);

  const isFilteredMode = searchMode === "filtered";

  return (
    <div>
      <form onSubmit={handleSubmit} role="search" aria-label={t("join.searchInputLabel")}>
        {/* Search Mode Toggle: General vs Filtered */}
        <div className="mb-2.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <button
            type="button"
            onClick={handleSearchModeToggle}
            aria-pressed={isFilteredMode}
            aria-label={isFilteredMode ? t("join.searchModeFiltered") : t("join.searchModeGeneral")}
            title={isFilteredMode ? t("join.searchModeFiltered") : t("join.searchModeGeneral")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${isFilteredMode
              ? "bg-brand-500/20 text-brand-200 border border-brand-400/30"
              : "bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10 hover:text-white"}
            `}
          >
            {isFilteredMode ? (
              <>
                <Mic size={13} />
                <span>{t("join.searchModeFiltered")}</span>
              </>
            ) : (
              <>
                <Music size={13} />
                <span>{t("join.searchModeGeneral")}</span>
              </>
            )}
          </button>
          <span className="min-w-0 text-[11px] text-slate-500">{t("join.searchModeDesc", { mode: isFilteredMode ? t("join.searchModeFilteredShort") : t("join.searchModeGeneralShort") })}</span>
        </div>

        {/* Category pills (General mode): own row that scrolls sideways, so the search row always fits a phone */}
        {!isFilteredMode && (
          <div
            className="no-scrollbar -mx-0.5 mb-2 flex items-center gap-1.5 overflow-x-auto px-0.5 pb-0.5"
            role="group"
            aria-label={t("join.searchCategoryLabel")}
          >
            {SEARCH_CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const isActive = selectedCategory === cat.id;
              const colorClasses = {
                brand: isActive ? "bg-brand-500/20 text-brand-200 border-brand-400/30" : "bg-white/5 text-slate-300 border-white/10 hover:bg-white/10 hover:text-white",
                orange: isActive ? "bg-orange-400/20 text-orange-200 border-orange-400/30" : "bg-white/5 text-slate-300 border-white/10 hover:bg-white/10 hover:text-white",
                aqua: isActive ? "bg-aqua-400/15 text-aqua-200 border-aqua-400/30" : "bg-white/5 text-slate-300 border-white/10 hover:bg-white/10 hover:text-white",
                gold: isActive ? "bg-gold-400/15 text-gold-200 border-gold-400/30" : "bg-white/5 text-slate-300 border-white/10 hover:bg-white/10 hover:text-white",
              };
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleCategoryClick(cat.id)}
                  aria-pressed={isActive}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition ${colorClasses[cat.color as keyof typeof colorClasses]}`}
                >
                  <Icon size={12} />
                  <span>{t(cat.labelKey)}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Search Input Row */}
        <div className="flex w-full min-w-0 items-center gap-1.5 sm:gap-2">
          {/* Karaoke/Normal Toggle (Filtered Mode) */}
          {isFilteredMode && (
            <button
              type="button"
              onClick={handleToggleMode}
              aria-pressed={karaokeActive}
              aria-label={toggleLabel}
              title={toggleLabel}
              className={`karaoke-mode-btn ${karaokeActive ? "karaoke-mode-btn-active" : "karaoke-mode-btn-idle"}`}
            >
              <WandSparkles size={18} strokeWidth={2.3} />
              <span>{t("join.searchKaraoke")}</span>
            </button>
          )}

          <label htmlFor="yt-search" className="sr-only">
            {t("join.searchInputLabel")}
          </label>
          <div className="relative min-w-0 flex-1">
            <input
              ref={inputRef}
              id="yt-search"
              type="search"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={80}
              value={query}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              onFocus={handleFocus}
              onBlur={handleBlur}
              placeholder={isFilteredMode
                ? (karaokeActive ? t("join.searchPlaceholderKaraoke") : t("join.searchPlaceholderNormal"))
                : t("join.searchPlaceholderGeneral")}
              className="karaoke-search-input"
              aria-autocomplete="list"
              aria-controls="search-suggestions"
              aria-expanded={showSuggestions && filteredSuggestions.length > 0}
            />
            {showSuggestions && filteredSuggestions.length > 0 && (
              <ul
                id="search-suggestions"
                role="listbox"
                className="absolute bottom-full left-0 right-0 mb-1.5 rounded-2xl border border-white/10 bg-night-950/95 p-1.5 shadow-2xl backdrop-blur-xl z-10 animate-fade-up"
              >
                {filteredSuggestions.map((suggestion, idx) => (
                  <li key={suggestion} role="option" aria-selected={idx === suggestionIndex}>
                    <button
                      type="button"
                      onClick={() => handleSuggestionClick(suggestion)}
                      onMouseEnter={() => setSuggestionIndex(idx)}
                      className={`w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm text-slate-200 transition ${idx === suggestionIndex ? "bg-brand-500/20 text-white" : "hover:bg-white/5"}`}
                    >
                      <Search size={14} className="shrink-0 opacity-60" />
                      <span>{query.trim()}</span>
                      <span className="ml-auto font-medium text-brand-300">{suggestion}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowHistory((value) => !value)}
            aria-label={t("join.searchHistory")}
            aria-expanded={showHistory}
            title={t("join.searchHistory")}
            className={`karaoke-tool-btn ${showHistory ? "karaoke-tool-btn-active" : ""}`}
          >
            <ListPlus size={19} />
          </button>

          <button
            type="submit"
            disabled={!query.trim() || searching}
            aria-label={t("join.searchSubmit")}
            title={t("join.searchSubmit")}
            className="karaoke-search-submit"
          >
            {searching ? <Loader2 size={19} className="animate-spin" /> : <Search size={19} strokeWidth={2.6} />}
          </button>
        </div>

        <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
          {isFilteredMode
            ? (karaokeActive ? t("join.searchModeHintKaraoke") : t("join.searchModeHintNormal"))
            : t("join.searchModeHintGeneral")}
        </p>
      </form>

      {showHistory && (
        <div className="animate-fade-up mt-2.5 rounded-2xl border border-white/10 bg-night-950/70 p-2.5">
          <div className="flex items-center justify-between gap-2 px-0.5 pb-1.5">
            <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-[0.12em] text-slate-400 uppercase">
              <History size={12} />
              {t("join.searchHistory")}
            </p>
            {history.length > 0 && (
              <button
                type="button"
                onClick={handleClearHistory}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition hover:bg-white/5 hover:text-rose-300"
              >
                <Trash2 size={11} />
                {t("join.searchClearHistory")}
              </button>
            )}
          </div>
          {history.length === 0 ? (
            <p className="px-0.5 py-1 text-xs text-slate-500">{t("join.searchHistoryEmpty")}</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {history.map((entry) => (
                <button
                  key={`${entry.mode}:${entry.query}`}
                  type="button"
                  onClick={() => handlePickHistory(entry)}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-xs text-slate-200 transition hover:border-brand-400/40 hover:bg-brand-500/15 hover:text-white"
                >
                  <Search size={11} className="shrink-0 opacity-60" />
                  <span className="max-w-44 truncate">{entry.query}</span>
                  <span className={entry.mode === "karaoke" ? "shrink-0 text-orange-300" : "shrink-0 text-brand-300"}>
                    {entry.mode === "karaoke" ? t("join.searchHistoryKaraoke") : t("join.searchHistoryNormal")}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="mt-3.5" aria-live="polite">
        {status === "loading" && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3.5 text-sm text-slate-300">
            <Loader2 size={17} className="shrink-0 animate-spin text-brand-300" />
            <span>{t("join.searching")}</span>
          </div>
        )}

        {status === "error" && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-3 text-sm leading-relaxed text-rose-100">
            <XCircle size={17} className="mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p>{t("join.searchFailed")}</p>
              <button
                type="button"
                onClick={handleRetry}
                disabled={errorCode === "QUERY_TOO_SHORT"}
                className="btn btn-ghost btn-sm mt-2"
              >
                {t("retry")}
              </button>
            </div>
          </div>
        )}

        {status === "ready" && searched && (
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <p className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-300">
                {t("join.searchResultsFor", { query: searched.query })}
              </p>
              <span className={`chip ${searched.mode === "karaoke" ? "chip-orange" : "chip-brand"}`}>
                {searched.mode === "karaoke" ? t("join.searchModeKaraoke") : t("join.searchModeNormal")}
              </span>
              <span className="chip chip-muted">{t("join.searchResultCount", { count: results.length })}</span>
            </div>

            {results.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 px-4 py-6 text-center">
                <Search size={20} className="mx-auto mb-2 text-slate-500" />
                <p className="text-sm leading-relaxed text-slate-400">
                  {searched.mode === "karaoke" ? t("join.searchEmptyKaraoke") : t("join.searchEmptyNormal")}
                </p>
                {searched.mode === "karaoke" && (
                  <button type="button" onClick={handleTryNormal} className="btn btn-ghost btn-sm mt-3">
                    <Search size={12} />
                    {t("join.searchSwitchNormal")}
                  </button>
                )}
              </div>
            ) : (
              <>
                <p className="mb-2 text-[11px] text-slate-500">{t("join.searchPickHint")}</p>
                <ul className="song-search-results max-h-[430px] space-y-2 overflow-y-auto pr-1">
                  {results.map((item) => {
                    const picking = pickingId === item.videoId;
                    const busy = pickingId !== null;
                    return (
                      <li key={item.videoId}>
                        <button
                          type="button"
                          onClick={() => onPick(item.videoId)}
                          disabled={busy}
                          aria-busy={picking}
                          className="group flex w-full items-center gap-2.5 rounded-2xl border border-white/5 bg-white/[0.03] p-2 text-left transition hover:border-brand-400/45 hover:bg-brand-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70 disabled:cursor-wait sm:gap-3"
                        >
                          <span className="relative block h-14 w-24 shrink-0 overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
                            <img
                              src={item.thumbnailUrl}
                              alt=""
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                            {(item.durationSeconds > 0 || item.durationText) && (
                              <span className="absolute right-1 bottom-1 rounded-md bg-black/85 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                                {item.durationSeconds > 0 ? formatDuration(item.durationSeconds) : item.durationText}
                              </span>
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="line-clamp-2 text-[13px] leading-snug font-semibold text-slate-100 group-hover:text-white">
                              {item.title}
                            </span>
                            <span className="mt-1 block truncate text-[11px] text-slate-400">{item.channelName}</span>
                          </span>
                          <span className="grid w-6 shrink-0 place-items-center text-brand-300">
                            {picking ? (
                              <Loader2 size={16} className="animate-spin" />
                            ) : (
                              <Search size={15} className="opacity-0 transition group-hover:opacity-100" />
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}