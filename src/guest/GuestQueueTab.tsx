import { BellRing, ListMusic, Music2, Search, Users } from "lucide-react";
import type { PublicQueueItem } from "../db/types";
import type { Translate } from "../i18n/i18n";

interface GuestQueueTabProps {
  t: Translate;
  groupNumber: number;
  queue: PublicQueueItem[];
  playing: PublicQueueItem | null;
  nearEnd: boolean;
  clientId: string;
  onBrowse: () => void;
}

/** Full queue for the guest's own group: live hero + songs still waiting. */
export function GuestQueueTab({ t, groupNumber, queue, playing, nearEnd, clientId, onBrowse }: GuestQueueTabProps) {
  const waiting = queue.filter((item) => item.status !== "playing");

  return (
    <div className="space-y-4">
      <section className="glass rounded-3xl p-4">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-aqua-400/10 text-aqua-400">
            <ListMusic size={17} />
          </span>
          <h2 className="min-w-0 flex-1 truncate font-display text-base font-semibold text-white">
            {t("guest.queueTitle", { n: groupNumber })}
          </h2>
          <span className="chip chip-muted shrink-0">{queue.length}</span>
        </div>
        <p className="mt-2.5 text-[11.5px] leading-relaxed text-slate-400">{t("guest.queueHint")}</p>
      </section>

      {playing ? (
        <article className="guest-queue-hero relative overflow-hidden rounded-3xl border border-brand-400/25 p-3.5">
          <div className="flex gap-3">
            <div className="relative h-[76px] w-[124px] shrink-0 overflow-hidden rounded-2xl bg-black ring-1 ring-white/10">
              <img
                src={playing.thumbnailUrl}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-[10px] font-bold tracking-[0.16em] text-brand-300 uppercase">
                <span className="flex h-3.5 items-end gap-[2px]" aria-hidden="true">
                  <span className="eq-bar h-2 w-[3px] rounded-sm bg-brand-300" />
                  <span className="eq-bar h-3 w-[3px] rounded-sm bg-brand-300 [animation-delay:150ms]" />
                  <span className="eq-bar h-2.5 w-[3px] rounded-sm bg-brand-300 [animation-delay:300ms]" />
                </span>
                {t("join.nowPlaying")}
              </p>
              <h3 className="mt-1 line-clamp-2 text-sm leading-snug font-semibold text-white" title={playing.songTitle}>
                {playing.songTitle}
              </h3>
              {playing.artistName && <p className="mt-0.5 truncate text-xs text-slate-400">{playing.artistName}</p>}
              <div className="mt-2 flex flex-wrap gap-1.5">
                <span className="chip chip-gold max-w-full">
                  <Users size={11} className="shrink-0" />
                  <span className="truncate">{t("guest.requestedBy", { name: playing.clientName })}</span>
                </span>
                {playing.clientId === clientId && <span className="chip chip-brand">{t("join.myRequest")}</span>}
              </div>
            </div>
          </div>
          {nearEnd && (
            <div className="animate-pulse mt-3 flex items-center gap-2 rounded-xl border border-gold-400/30 bg-gold-400/10 px-3 py-2 text-xs font-semibold text-gold-200">
              <BellRing size={14} className="shrink-0" />
              {t("join.nearEnd")}
            </div>
          )}
        </article>
      ) : null}

      {waiting.length > 0 ? (
        <section aria-label={t("guest.upNext")}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-white">{t("guest.upNext")}</h2>
            <span className="text-[11px] text-slate-500">
              {t("guest.resultCount", { count: waiting.length })}
            </span>
          </div>
          <ol className="space-y-2">
            {waiting.slice(0, 30).map((item, index) => {
              const mine = item.clientId === clientId;
              return (
                <li
                  key={item.id}
                  className={`flex items-center gap-2.5 rounded-2xl border px-2.5 py-2.5 ${
                    mine ? "border-brand-400/25 bg-brand-500/[0.07]" : "border-white/[0.06] bg-white/[0.03]"
                  }`}
                >
                  <span className="w-5 shrink-0 text-center font-display text-xs font-bold text-slate-500 tabular-nums">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="h-11 w-[70px] shrink-0 overflow-hidden rounded-xl bg-black/40 ring-1 ring-white/10">
                    <img
                      src={item.thumbnailUrl}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-semibold text-slate-100" title={item.songTitle}>
                      {item.songTitle}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">
                      {t("guest.requestedBy", { name: item.clientName })}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {item.status === "pending" ? (
                      <span className="chip chip-gold">{t("join.waitingApproval")}</span>
                    ) : (
                      <span className="chip chip-aqua">{t("join.waiting")}</span>
                    )}
                    {mine && <span className="chip chip-brand">{t("join.myRequest")}</span>}
                  </div>
                </li>
              );
            })}
          </ol>
          {waiting.length > 30 && (
            <p className="mt-2 text-center text-[11px] text-slate-500">
              +{waiting.length - 30} {t("songsUnit")}
            </p>
          )}
        </section>
      ) : playing ? null : (
        <section className="glass rounded-3xl px-5 py-9 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl border border-brand-400/20 bg-brand-500/10 text-brand-300">
            <Music2 size={24} />
          </div>
          <h3 className="font-display text-lg font-semibold text-white">{t("guest.queueEmptyTitle")}</h3>
          <p className="mx-auto mt-1.5 max-w-xs text-[12.5px] leading-relaxed text-slate-400">
            {t("guest.queueEmptyDesc")}
          </p>
          <button type="button" onClick={onBrowse} className="btn btn-primary mt-5 px-5 py-2.5">
            <Search size={16} />
            {t("guest.goPickSongs")}
          </button>
        </section>
      )}
    </div>
  );
}
