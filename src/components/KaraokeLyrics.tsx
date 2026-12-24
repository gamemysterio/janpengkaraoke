import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { MicVocal, Music2, RefreshCw, Search, X } from "lucide-react";
import type { Translate } from "../i18n/i18n";
import type { MessageKey } from "../i18n/messages";
import type { LyricsDisplayMode } from "../db/types";
import { formatDuration } from "../lib/format";
import { findActiveLineIndex, type LyricsCandidate } from "../lib/lyrics";
import { applyLyricsOffset } from "../lib/lyricsOffset";
import { ActiveKaraokeLine } from "./KaraokeLine";
import { LyricsOffsetControl } from "./LyricsOffsetControl";
import { useKaraokeLyrics } from "./useKaraokeLyrics";
import { useLyricsOffset } from "./useLyricsOffset";

interface KaraokeLyricsProps {
  title: string;
  artist: string;
  durationSeconds: number;
  elapsed: number;
  isPlaying: boolean;
  t: Translate;
  onClose: () => void;
  /**
   * "embedded" renders a self-contained lyrics panel inside a card (phone remote
   * and inline guest preview).
   * "overlay" draws the timed line straight over the stage video, with no panel
   * or window swap; the video stays visible and clickable underneath.
   */
  variant?: "embedded" | "overlay";
  /** Guest lyrics views show the timing nudge; the host stage overlay stays plain. */
  showTimingOffset?: boolean;
  /** Controlled per-song nudge from the guest card, so it can also drive the stage. */
  delayMs?: number;
  onDelayMsChange?: (nextDelayMs: number) => void;
  /** Timing nudge supplied by a guest remote for the stage overlay (not adjustable here). */
  delayMsOverride?: number;
  /** How the active line is highlighted. Defaults to the classic karaoke wipe/sweep. */
  displayMode?: LyricsDisplayMode;
}

const MODE_LABEL_KEYS: Record<LyricsDisplayMode, MessageKey> = {
  karaoke: "lyrics.mode.karaoke",
  lyric: "lyrics.mode.lyric",
  word: "lyrics.mode.word",
  synced: "lyrics.mode.synced",
};

function shortSourceName(candidate: LyricsCandidate): string {
  if (candidate.source === "lrclib") return "LRCLIB";
  if (candidate.source === "netease") return "NetEase";
  if (candidate.source === "lyricsovh") return "lyrics.ovh";
  return candidate.sourceName;
}

function lineTimingLabel(candidate: LyricsCandidate, t: Translate): string {
  if (!candidate.timed) return t("lyrics.sourcePlain");
  return candidate.wordTimed ? t("lyrics.wordSync") : t("lyrics.sourceSync");
}

function LoadingView({ t, compact = false }: { t: Translate; compact?: boolean }) {
  return (
    <div
      className={`flex h-full flex-col items-center justify-center gap-3 px-6 text-center ${
        compact ? "min-h-[180px] py-8" : "min-h-[220px] py-10"
      }`}
    >
      <div className="grid h-14 w-14 place-items-center rounded-2xl border border-sky-400/30 bg-sky-500/10 text-sky-300 shadow-[0_0_34px_rgba(56,189,248,0.22)]">
        <MicVocal size={25} className="animate-pulse" />
      </div>
      <p className="font-display text-base font-semibold text-white sm:text-lg">{t("lyrics.loading")}</p>
      <p className="text-[11px] leading-relaxed text-slate-500 sm:text-xs">{t("lyrics.searchingSources")}</p>
      <div className="mt-1 flex items-center gap-1.5 text-sky-300/80">
        {[0, 1, 2].map((dot) => (
          <span
            key={dot}
            className="h-1.5 w-1.5 animate-bounce rounded-full bg-current"
            style={{ animationDelay: `${dot * 140}ms` }}
          />
        ))}
      </div>
    </div>
  );
}

function ErrorView({ t, onRetry, compact = false }: { t: Translate; onRetry: () => void; compact?: boolean }) {
  return (
    <div
      className={`flex h-full flex-col items-center justify-center gap-2.5 px-6 text-center ${
        compact ? "min-h-[180px] py-8" : "min-h-[220px] py-10"
      }`}
    >
      <div className="grid h-12 w-12 place-items-center rounded-2xl border border-rose-400/25 bg-rose-500/10 text-rose-300">
        <Search size={22} />
      </div>
      <p className="font-display text-base font-semibold text-white sm:text-lg">{t("lyrics.errorTitle")}</p>
      <p className="max-w-md text-xs leading-relaxed text-slate-400 sm:text-sm">{t("lyrics.errorDesc")}</p>
      <button
        type="button"
        onClick={onRetry}
        className="btn mt-1 border border-sky-400/40 bg-sky-500/15 px-4 py-2 text-sm text-sky-100 hover:bg-sky-500/25"
      >
        <RefreshCw size={14} />
        {t("retry")}
      </button>
    </div>
  );
}

export function KaraokeLyrics({
  title,
  artist,
  durationSeconds,
  elapsed,
  isPlaying,
  t,
  onClose,
  variant = "embedded",
  showTimingOffset = false,
  delayMs: controlledDelayMs,
  onDelayMsChange,
  delayMsOverride = 0,
  displayMode = "karaoke",
}: KaraokeLyricsProps) {
  const compact = variant === "embedded";
  const [searchOpen, setSearchOpen] = useState(false);
  const [manualQuery, setManualQuery] = useState("");
  const [activeManual, setActiveManual] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const { status, results, selected, setSelectedId, timed, matchDuration, reload } = useKaraokeLyrics({
    title,
    artist,
    durationSeconds,
    manualQuery: activeManual,
  });
  /** Per-song timing nudge (guest views only): positive delays lyrics, negative brings them earlier. */
  const [savedDelayMs, setSavedDelayMs] = useLyricsOffset(title, artist, matchDuration);
  const hasControlledDelay = typeof controlledDelayMs === "number";
  const timingDelayMs = hasControlledDelay ? (controlledDelayMs as number) : savedDelayMs;
  const setTimingDelay = onDelayMsChange ?? setSavedDelayMs;
  const delayMs = showTimingOffset ? timingDelayMs : delayMsOverride;
  const lyricElapsed = applyLyricsOffset(elapsed, delayMs);

  // A song with no lyrics at all opens the manual search right away.
  useEffect(() => {
    if (status === "ready" && !activeManual && results.length === 0) setSearchOpen(true);
  }, [status, activeManual, results.length]);

  const activeIndex = useMemo(
    () => (timed && selected ? findActiveLineIndex(selected.lines, lyricElapsed) : -1),
    [timed, selected, lyricElapsed],
  );
  const timedCount = timed && selected ? selected.lines.length : 0;
  const selectedKey = selected?.id ?? "";

  // Keep the line being sung centered in the stage lyrics view.
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    if (!timed || activeIndex < 0) {
      container.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    const element = lineRefs.current.get(activeIndex);
    if (!element) return;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const top = element.offsetTop - container.clientHeight / 2 + element.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, top), behavior: reduceMotion ? "auto" : "smooth" });
  }, [activeIndex, timed, selectedKey, searchOpen]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = manualQuery.trim();
    if (query.length < 2) return;
    setSelectedId(null);
    if (query === activeManual) reload();
    else setActiveManual(query);
  };

  const handleResetToSong = () => {
    setManualQuery("");
    setActiveManual(null);
    setSelectedId(null);
    setSearchOpen(false);
  };

  // Stage overlay: just the live karaoke line over the video, transparent and
  // click-through so the YouTube player keeps working underneath.
  if (variant === "overlay") {
    const activeLine = timed && selected && activeIndex >= 0 ? selected.lines[activeIndex] : null;
    const nextLine = activeLine && selected ? (selected.lines[activeIndex + 1] ?? null) : null;
    const notice =
      status === "loading"
        ? t("lyrics.loading")
        : status === "error"
          ? t("lyrics.errorTitle")
          : !selected
            ? t("lyrics.emptyTitle")
            : !timed
              ? t("lyrics.sourcePlain")
              : activeIndex < 0
                ? t("lyrics.intro")
                : null;

    return (
      <div
        role="region"
        aria-label={t("lyrics.title")}
        data-variant="overlay"
        data-testid="stage-lyrics-overlay"
        data-lyrics-mode={displayMode}
        className={`stage-lyrics-overlay lyrics-panel lyrics-mode-${displayMode} pointer-events-none absolute inset-0 z-30 flex flex-col justify-end overflow-hidden px-3 pb-[clamp(2.25rem,8.5vh,4.5rem)] text-center text-white select-none`}
      >
        {activeLine ? (
          <div
            key={`${activeIndex}-${selectedKey}`}
            data-testid="stage-lyrics-current"
            className="stage-lyrics-line-wrap mx-auto w-full max-w-[min(94%,78rem)]"
          >
            <div className="stage-lyrics-line lyric-line-active font-display font-bold tracking-tight">
              <ActiveKaraokeLine
                line={activeLine}
                nextLine={nextLine}
                elapsed={lyricElapsed}
                isPlaying={isPlaying}
                mode={displayMode}
              />
            </div>
          </div>
        ) : notice ? (
          <div className="stage-lyrics-status-wrap">
            <span data-testid="stage-lyrics-status" className="stage-lyrics-status">
              {notice}
            </span>
          </div>
        ) : null}
      </div>
    );
  }

  const rootClass = `relative z-0 flex h-[440px] w-full flex-col overflow-hidden rounded-2xl border border-sky-400/20 text-white sm:h-[520px] lyrics-panel lyrics-mode-${displayMode}`;

  return (
    <div
      role="region"
      aria-label={t("lyrics.title")}
      data-variant={variant}
      data-lyrics-mode={displayMode}
      className={rootClass}
      style={{
        backgroundImage:
          "radial-gradient(900px 430px at 50% -6%, rgba(37,99,235,0.42), transparent 64%), radial-gradient(720px 360px at 12% 108%, rgba(14,165,233,0.22), transparent 62%), radial-gradient(620px 320px at 92% 102%, rgba(59,130,246,0.16), transparent 60%), linear-gradient(180deg, #040b1d 0%, #030714 100%)",
      }}
    >
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        {/* Header */}
        <div
          className={`flex shrink-0 items-start gap-2 border-b border-sky-400/15 bg-[#030816]/70 backdrop-blur-sm ${
            compact ? "px-3 py-2" : "px-4 py-2.5 sm:px-5 sm:py-3"
          }`}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[10px] font-bold tracking-[0.16em] text-sky-300/90 uppercase">
              <MicVocal size={13} />
              {t("lyrics.title")}
            </div>
            <p className="mt-0.5 truncate font-display text-sm font-semibold text-white sm:text-base">{title}</p>
            {artist && <p className="truncate text-[11px] text-slate-400">{artist}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSearchOpen((open) => !open)}
              aria-label={t("lyrics.searchLabel")}
              aria-expanded={searchOpen}
              title={t("lyrics.searchLabel")}
              className={`grid h-8 w-8 place-items-center rounded-lg border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 ${
                searchOpen || activeManual
                  ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                  : "border-white/10 bg-white/[0.04] text-slate-300 hover:border-sky-400/40 hover:bg-sky-500/15 hover:text-white"
              }`}
            >
              <Search size={15} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("lyrics.close")}
              title={t("lyrics.close")}
              className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
            >
              <X size={17} />
            </button>
          </div>
        </div>

        {/* Manual search */}
        {searchOpen && (
          <form
            onSubmit={handleSubmit}
            className={`flex shrink-0 items-center gap-1.5 border-b border-white/5 bg-[#040b1c]/80 sm:gap-2 ${
              compact ? "flex-wrap px-3 py-2" : "px-3 py-2 sm:px-5 sm:py-2.5"
            }`}
          >
            <div className="relative min-w-0 flex-1">
              <Search
                size={14}
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-500"
              />
              <input
                type="search"
                value={manualQuery}
                onChange={(event) => setManualQuery(event.target.value)}
                placeholder={t("lyrics.searchPlaceholder")}
                aria-label={t("lyrics.searchLabel")}
                className="h-9 w-full rounded-xl border border-white/10 bg-white/[0.05] pr-3 pl-8 text-[16px] text-white outline-none transition placeholder:text-slate-500 focus:border-sky-400/50 focus:ring-2 focus:ring-sky-400/20 sm:text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={manualQuery.trim().length < 2}
              className="btn h-9 shrink-0 border border-sky-400/40 bg-sky-500/20 px-3 text-xs text-sky-100 hover:bg-sky-500/30 disabled:opacity-40"
            >
              {t("lyrics.searchSubmit")}
            </button>
            {activeManual && (
              <button
                type="button"
                onClick={handleResetToSong}
                className="btn h-9 shrink-0 border border-white/10 bg-white/5 px-2.5 text-xs text-slate-300 hover:bg-white/10"
              >
                {t("lyrics.searchReset")}
              </button>
            )}
          </form>
        )}

        {/* Candidate / source chooser */}
        {status === "ready" && results.length > 0 && (
          <div className="flex shrink-0 items-center gap-2 border-b border-white/5 bg-[#030816]/55 px-3 py-2 sm:px-5">
            {activeManual && (
              <span
                title={activeManual}
                className="hidden max-w-[190px] shrink-0 truncate text-[10px] leading-4 font-semibold text-sky-300/80 sm:block"
              >
                {t("lyrics.manualTag", { query: activeManual })}
              </span>
            )}
            <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
              {results.map((candidate) => {
                const active = candidate.id === selected?.id;
                const meta = [candidate.artistName, candidate.durationSeconds > 0 ? formatDuration(candidate.durationSeconds) : ""]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <button
                    key={candidate.id}
                    type="button"
                    onClick={() => setSelectedId(candidate.id)}
                    title={`${candidate.trackName}${meta ? ` — ${meta}` : ""} · ${candidate.sourceName}`}
                    aria-pressed={active}
                    className={`inline-flex h-7 max-w-[230px] shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 ${
                      active
                        ? "border-sky-400/60 bg-sky-500/25 text-white shadow-[0_0_18px_rgba(56,189,248,0.25)]"
                        : "border-white/10 bg-white/[0.04] text-slate-300 hover:border-sky-400/30 hover:bg-sky-500/10"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${candidate.timed ? "bg-sky-400" : "bg-slate-500"}`}
                    />
                    <span className="truncate">{candidate.trackName}</span>
                    {candidate.durationSeconds > 0 && (
                      <span className="shrink-0 text-[9px] tabular-nums text-slate-400">
                        {formatDuration(candidate.durationSeconds)}
                      </span>
                    )}
                    <span className="shrink-0 text-[9px] font-bold tracking-wide text-slate-400 uppercase">
                      {shortSourceName(candidate)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Lyrics body */}
        <div ref={scrollRef} className="lyrics-scroll relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          {status === "loading" && <LoadingView t={t} compact={compact} />}

          {status === "error" && (
            <ErrorView
              t={t}
              compact={compact}
              onRetry={() => {
                setSearchOpen(false);
                reload();
              }}
            />
          )}

          {status === "ready" && !selected && (
            <div
              className={`flex h-full flex-col items-center justify-center gap-2 px-6 text-center ${
                compact ? "min-h-[180px] py-8" : "min-h-[220px] py-10"
              }`}
            >
              <div className="grid h-12 w-12 place-items-center rounded-2xl border border-sky-400/25 bg-sky-500/10 text-sky-300">
                <Music2 size={22} />
              </div>
              <p className="font-display text-base font-semibold text-white sm:text-lg">{t("lyrics.emptyTitle")}</p>
              <p className="max-w-md text-xs leading-relaxed text-slate-400 sm:text-sm">{t("lyrics.emptyDesc")}</p>
            </div>
          )}

          {status === "ready" && selected && !timed && (
            <div className={`mx-auto w-full max-w-3xl ${compact ? "px-3 py-4" : "px-5 py-6 sm:px-8"}`}>
              <p
                className={`mx-auto max-w-xl rounded-xl border border-sky-400/20 bg-sky-500/10 text-center leading-relaxed text-sky-100/80 ${
                  compact ? "mb-4 px-2.5 py-1.5 text-[10.5px]" : "mb-6 px-3 py-2 text-[11.5px]"
                }`}
              >
                {t("lyrics.plainNotice")}
              </p>
              <div className={`text-center ${compact ? "space-y-1.5" : "space-y-2"}`}>
                {selected.lines.map((line, index) =>
                  line.text === "" ? (
                    <div key={index} className={compact ? "h-2.5" : "h-3 sm:h-4"} aria-hidden="true" />
                  ) : (
                    <p
                      key={index}
                      className={`font-display leading-relaxed font-semibold tracking-tight whitespace-pre-wrap text-sky-50/90 ${
                        compact ? "text-[15px] sm:text-[17px]" : "text-[17px] sm:text-2xl"
                      }`}
                    >
                      {line.text}
                    </p>
                  ),
                )}
              </div>
            </div>
          )}

          {status === "ready" && selected && timed && (
            <div
              className={
                compact
                  ? "mx-auto w-full max-w-4xl px-3 pt-[118px] pb-[188px]"
                  : "mx-auto w-full max-w-4xl px-4 pt-[20vh] pb-[36vh] sm:px-8"
              }
            >
              {activeIndex < 0 && (
                <p
                  className={`animate-pulse text-center font-display font-semibold tracking-wide text-sky-300/75 ${
                    compact ? "mb-5 text-[13px]" : "mb-7 text-sm sm:text-base"
                  }`}
                >
                  {t("lyrics.intro")}
                </p>
              )}
              {selected.lines.map((line, index) => {
                const active = index === activeIndex;
                const past = index < activeIndex;
                const distance = Math.abs(index - activeIndex);
                const nextLine = selected.lines[index + 1] ?? null;
                return (
                  <div
                    key={`${index}-${line.time ?? "plain"}`}
                    ref={(node) => {
                      if (node) lineRefs.current.set(index, node);
                      else lineRefs.current.delete(index);
                    }}
                    aria-current={active ? "true" : undefined}
                    className={`lyric-line text-center ${
                      active
                        ? compact
                          ? "lyric-line-active my-3 font-display text-[22px] leading-snug font-bold tracking-tight sm:text-[26px]"
                          : "lyric-line-active my-4 font-display text-[25px] leading-snug font-bold tracking-tight sm:my-5 sm:text-4xl lg:text-[44px]"
                        : compact
                          ? "my-2 font-display text-[15px] leading-snug font-semibold tracking-tight sm:text-[17px]"
                          : "my-2.5 font-display text-[17px] leading-snug font-semibold tracking-tight sm:my-3.5 sm:text-2xl lg:text-3xl"
                    }`}
                    style={{
                      opacity: active ? 1 : past ? 0.3 : Math.max(0.4, 0.68 - Math.max(0, distance - 1) * 0.05),
                    }}
                  >
                    {active ? (
                      <ActiveKaraokeLine
                        line={line}
                        nextLine={nextLine}
                        elapsed={lyricElapsed}
                        isPlaying={isPlaying}
                        mode={displayMode}
                      />
                    ) : (
                      <span className="block text-balance text-slate-100">{line.text}</span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Timing offset: nudge the lyrics earlier or later to match the playing clip */}
        {showTimingOffset && status === "ready" && selected && timed && (
          <div
            data-testid="lyrics-offset-bar"
            className={`flex shrink-0 flex-wrap items-center justify-center gap-x-2 gap-y-1 border-t border-sky-400/10 bg-[#040a1b]/85 py-1.5 sm:justify-between ${
              compact ? "px-3" : "px-4 sm:px-5"
            }`}
          >
            <LyricsOffsetControl t={t} delayMs={delayMs} onChange={setTimingDelay} />
            <span className="hidden text-[10px] text-slate-500 lg:inline">{t("lyrics.offsetHint")}</span>
          </div>
        )}

        {/* Footer source/status bar */}
        {status === "ready" && selected && (
          <div
            className={`flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-sky-400/10 bg-[#030816]/90 text-[11px] text-slate-400 ${
              compact ? "px-3 py-2" : "px-4 py-2 sm:px-5"
            }`}
          >
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Music2 size={12} className="shrink-0 text-sky-400" />
              <span className="truncate">{t("lyrics.currentSource", { source: selected.sourceName })}</span>
            </span>
            <span className={`chip shrink-0 ${selected.timed ? "bg-sky-500/15 text-sky-200" : "bg-white/5 text-slate-400"}`}>
              {lineTimingLabel(selected, t)}
            </span>
            <span data-testid="lyrics-mode-badge" className="chip shrink-0 bg-aqua-400/10 text-aqua-200">
              {t(MODE_LABEL_KEYS[displayMode])}
            </span>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {timed &&
                (activeIndex >= 0 ? (
                  <span className="tabular-nums text-slate-500">
                    {t("lyrics.lineProgress", { current: activeIndex + 1, total: timedCount })}
                  </span>
                ) : (
                  <span className="animate-pulse text-sky-300/80">{t("lyrics.intro")}</span>
                ))}
              <span
                className={`h-1.5 w-1.5 rounded-full ${isPlaying ? "animate-pulse bg-sky-400" : "bg-slate-500"}`}
                aria-hidden="true"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
