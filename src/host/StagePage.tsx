import { useEffect, useState } from "react";
import {
  BellRing,
  Info,
  ListMusic,
  Mic2,
  Play,
  Radio,
  SkipForward,
  TriangleAlert,
  Users,
} from "lucide-react";
import { useI18n } from "../i18n/i18n";
import { useHost } from "./HostContext";
import { YouTubePlayer } from "../components/YouTubePlayer";
import { formatDuration } from "../lib/format";

const EQ_DELAYS = ["0ms", "140ms", "280ms", "90ms", "210ms"];

export function StagePage() {
  const { t } = useI18n();
  const { state, playing, approved, nearEndItemId, markNearEnd, pushToast, skipCurrent, playNext, handleVideoEnded } =
    useHost();

  const [progress, setProgress] = useState({ elapsed: 0, duration: 0 });
  const [videoError, setVideoError] = useState<{ id: string; code: number } | null>(null);

  const playingId = playing?.id ?? null;
  useEffect(() => {
    setProgress({ elapsed: 0, duration: 0 });
    setVideoError(null);
  }, [playingId]);

  const notifyBeforeEndSec = state.profile.settings.notifyBeforeEndSec;
  const activeError = playing && videoError?.id === playing.id ? videoError : null;

  useEffect(() => {
    if (!playing || activeError || notifyBeforeEndSec <= 0 || progress.duration <= 0) return;
    const remaining = progress.duration - progress.elapsed;
    if (remaining > 0 && remaining <= notifyBeforeEndSec && nearEndItemId !== playing.id) {
      markNearEnd(playing.id);
      pushToast(t("stage.nearEndToast"), "warn");
    }
  }, [playing, activeError, notifyBeforeEndSec, progress, nearEndItemId, markNearEnd, pushToast, t]);

  const percent =
    progress.duration > 0 ? Math.min(100, Math.max(0, (progress.elapsed / progress.duration) * 100)) : 0;
  const nearEndActive = Boolean(playing && nearEndItemId === playing.id);
  const remainingSeconds = Math.max(0, Math.ceil((progress.duration || 0) - progress.elapsed));
  const upNext = approved.slice(0, 6);

  return (
    <div className="animate-fade-up">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.18em] text-brand-300 uppercase">
            <Radio size={14} />
            {t("stage.kicker")}
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
            {state.profile.hostName}
          </h1>
        </div>
        <span className="chip chip-muted">
          <ListMusic size={12} />
          {t("stage.queuedCount", { count: approved.length })}
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="min-w-0">
          <div className="relative aspect-video w-full overflow-hidden rounded-3xl bg-black ring-1 ring-white/10 shadow-2xl shadow-brand-500/10">
            {playing && (
              <YouTubePlayer
                key={playing.id}
                videoId={playing.youtubeVideoId}
                onEnded={handleVideoEnded}
                onError={(code) => setVideoError({ id: playing.id, code })}
                onProgress={(elapsed, duration) => {
                  const safeElapsed = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
                  const safeDuration = Number.isFinite(duration) ? Math.max(0, duration) : 0;
                  setProgress((previous) => {
                    if (Math.abs(previous.elapsed - safeElapsed) < 0.2 && previous.duration === safeDuration) {
                      return previous;
                    }
                    return { elapsed: safeElapsed, duration: safeDuration };
                  });
                }}
              />
            )}

            {!playing && (
              <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(circle_at_28%_18%,rgba(255,61,139,0.38),transparent_55%),radial-gradient(circle_at_82%_72%,rgba(88,225,255,0.22),transparent_52%),linear-gradient(160deg,#171027,#0b0814)] px-6 text-center">
                <div className="max-w-md">
                  <div className="mb-5 flex h-12 items-end justify-center gap-1.5" aria-hidden="true">
                    {EQ_DELAYS.map((delay, index) => (
                      <span
                        key={delay}
                        className="eq-bar w-2 rounded-full bg-gradient-to-t from-brand-500 via-brand-400 to-gold-300"
                        style={{ height: `${24 + (index % 3) * 12}px`, animationDelay: delay }}
                      />
                    ))}
                  </div>
                  <h2 className="font-display text-2xl font-semibold text-white sm:text-3xl">{t("stage.emptyTitle")}</h2>
                  <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-300">{t("stage.emptyDesc")}</p>
                  {approved.length > 0 && (
                    <button type="button" onClick={playNext} className="btn btn-primary mt-6 px-5 py-2.5">
                      <Play size={17} fill="currentColor" />
                      {t("stage.playNext")}
                    </button>
                  )}
                </div>
              </div>
            )}

            {playing && activeError && (
              <div className="absolute inset-0 z-10 grid place-items-center bg-night-950 px-6 text-center">
                <div className="max-w-md">
                  <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-rose-500/15 text-rose-300">
                    <TriangleAlert size={24} />
                  </div>
                  <h3 className="font-display text-xl font-semibold text-white">
                    {t("stage.videoError", { code: activeError.code })}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("stage.videoErrorHelp")}</p>
                  <button type="button" onClick={skipCurrent} className="btn btn-primary mt-5">
                    <SkipForward size={16} />
                    {t("stage.skip")}
                  </button>
                </div>
              </div>
            )}
          </div>

          {playing && (
            <div className="glass mt-4 rounded-3xl p-4 sm:p-5">
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-brand-300 uppercase">
                    <Mic2 size={13} />
                    {t("stage.nowSinging")}
                  </p>
                  <h2 className="mt-1 line-clamp-2 font-display text-xl leading-snug font-semibold text-white sm:text-2xl">
                    {playing.songTitle}
                  </h2>
                  {playing.artistName && (
                    <p className="mt-0.5 line-clamp-1 text-sm text-slate-400">{playing.artistName}</p>
                  )}
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <span className="chip chip-gold">
                      <Users size={12} />
                      {t("stage.table", { n: playing.groupNumber })}
                    </span>
                    <span className="chip chip-muted">
                      <Mic2 size={12} />
                      {t("stage.requestedBy", { name: playing.clientName })}
                    </span>
                    {playing.license === "creativeCommon" && (
                      <span className="chip chip-green">Creative Commons</span>
                    )}
                  </div>
                </div>
                <button type="button" onClick={skipCurrent} className="btn btn-ghost shrink-0">
                  <SkipForward size={16} />
                  {t("stage.skip")}
                </button>
              </div>

              <div className="mt-4">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-brand-500 via-brand-400 to-gold-400 transition-[width] duration-500 ease-linear"
                    style={{ width: `${percent}%` }}
                  />
                </div>
                <div className="mt-1.5 flex justify-between text-xs text-slate-400 tabular-nums">
                  <span>{formatDuration(progress.elapsed)}</span>
                  <span>{formatDuration(progress.duration || playing.durationSeconds)}</span>
                </div>
              </div>

              {nearEndActive && (
                <div className="animate-pulse mt-3 flex items-center gap-2 rounded-2xl border border-gold-400/30 bg-gold-400/10 px-3.5 py-2.5 text-sm font-semibold text-gold-200">
                  <BellRing size={16} className="shrink-0" />
                  {t("stage.nearEndBanner", { sec: remainingSeconds })}
                </div>
              )}

              <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
                <Info size={12} className="mt-0.5 shrink-0" />
                {t("stage.autoplayHint")}
              </p>
            </div>
          )}
        </section>

        <aside className="glass h-fit rounded-3xl p-5">
          <div className="mb-3 flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-500/15 text-brand-300">
              <ListMusic size={17} />
            </span>
            <h2 className="section-title flex-1">{t("stage.nextUp")}</h2>
            <span className="chip chip-muted">{approved.length}</span>
          </div>

          {upNext.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center">
              <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-2xl bg-white/5 text-slate-500">
                <ListMusic size={20} />
              </div>
              <p className="text-sm leading-relaxed text-slate-400">{t("stage.noNext")}</p>
            </div>
          ) : (
            <ol className="divide-y divide-white/5">
              {upNext.map((item, index) => (
                <li key={item.id} className="flex items-center gap-3 py-2.5">
                  <span className="w-5 shrink-0 text-center font-display text-sm font-bold text-slate-500">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="h-11 w-16 shrink-0 overflow-hidden rounded-lg bg-black/40 ring-1 ring-white/10">
                    <img
                      src={item.thumbnailUrl}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-100">{item.songTitle}</p>
                    {item.artistName && <p className="truncate text-xs text-slate-400">{item.artistName}</p>}
                  </div>
                  <span className="chip chip-gold shrink-0" title={t("stage.table", { n: item.groupNumber })}>
                    <Users size={11} />
                    {item.groupNumber}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </div>
  );
}
