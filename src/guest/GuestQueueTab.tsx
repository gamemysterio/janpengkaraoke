import {
  BellRing,
  ChevronDown,
  ChevronUp,
  Info,
  ListMusic,
  Music2,
  Search,
  Trash2,
  Users,
  WifiOff,
} from "lucide-react";
import type { PublicQueueItem } from "../db/types";
import type { Translate } from "../i18n/i18n";
import type { GuestQueueAction } from "../net/protocol";

interface GuestQueueTabProps {
  t: Translate;
  groupNumber: number;
  queue: PublicQueueItem[];
  playing: PublicQueueItem | null;
  nearEnd: boolean;
  clientId: string;
  /** Relay connected and host online, so queue edits can reach the host. */
  online: boolean;
  onEditQueue: (action: GuestQueueAction, itemId: string) => void;
  onBrowse: () => void;
}

const ACTION_BUTTON =
  "inline-grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-200 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70 active:scale-95 disabled:cursor-not-allowed disabled:opacity-30 disabled:active:scale-100";

/** Full queue for the guest's own group: live hero + editable waiting songs. */
export function GuestQueueTab({
  t,
  groupNumber,
  queue,
  playing,
  nearEnd,
  clientId,
  online,
  onEditQueue,
  onBrowse,
}: GuestQueueTabProps) {
  const waiting = queue.filter((item) => item.status !== "playing");

  // The host only reorders songs inside the same status block (approved or pending),
  // so the up/down buttons follow that same boundary.
  const siblingIndex = (item: PublicQueueItem): { index: number; count: number } => {
    const siblings = waiting.filter((row) => row.status === item.status);
    return { index: siblings.findIndex((row) => row.id === item.id), count: siblings.length };
  };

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

          {!online && (
            <p
              role="status"
              className="mb-2 flex items-center gap-1.5 rounded-xl border border-gold-400/20 bg-gold-400/10 px-2.5 py-2 text-[11px] leading-snug text-gold-100"
            >
              <WifiOff size={12} className="shrink-0" />
              {t("guest.queueEditOffline")}
            </p>
          )}

          <ol className="space-y-2" data-testid="guest-queue-list">
            {waiting.slice(0, 30).map((item, index) => {
              const mine = item.clientId === clientId;
              const { index: position, count } = siblingIndex(item);
              const canMoveUp = online && position > 0;
              const canMoveDown = online && position >= 0 && position < count - 1;
              const canRemove = online;
              return (
                <li
                  key={item.id}
                  data-testid="guest-queue-item"
                  data-item-id={item.id}
                  className={`rounded-2xl border px-2.5 py-2.5 ${
                    mine ? "border-brand-400/25 bg-brand-500/[0.07]" : "border-white/[0.06] bg-white/[0.03]"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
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
                      <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="truncate">{t("guest.requestedBy", { name: item.clientName })}</span>
                        {mine && (
                          <span className="chip chip-brand shrink-0 px-1.5 py-0.5 text-[9.5px]">
                            {t("join.myRequest")}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-2 border-t border-white/[0.06] pt-2 min-[360px]:pl-[30px]">
                    {item.status === "pending" ? (
                      <span className="chip chip-gold shrink-0">{t("join.waitingApproval")}</span>
                    ) : (
                      <span className="chip chip-aqua shrink-0">{t("join.waiting")}</span>
                    )}
                    <div className="ml-auto flex shrink-0 items-center gap-1.5">
                      {/* A lone song in its status block has nothing to swap with yet;
                          show the explanation under the row instead of dead arrow buttons. */}
                      {count > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={() => onEditQueue("up", item.id)}
                            disabled={!canMoveUp}
                            aria-label={t("guest.queueMoveUpAria", { title: item.songTitle })}
                            title={t("guest.queueMoveUp")}
                            data-testid="guest-queue-move-up"
                            className={ACTION_BUTTON}
                          >
                            <ChevronUp size={18} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditQueue("down", item.id)}
                            disabled={!canMoveDown}
                            aria-label={t("guest.queueMoveDownAria", { title: item.songTitle })}
                            title={t("guest.queueMoveDown")}
                            data-testid="guest-queue-move-down"
                            className={ACTION_BUTTON}
                          >
                            <ChevronDown size={18} />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => onEditQueue("remove", item.id)}
                        disabled={!canRemove}
                        aria-label={t("guest.queueRemoveAria", { title: item.songTitle })}
                        title={t("guest.queueRemove")}
                        data-testid="guest-queue-remove"
                        className="inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-xl border border-rose-400/25 bg-rose-500/10 px-2.5 text-[11.5px] font-semibold text-rose-200 transition hover:bg-rose-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/60 active:scale-95 disabled:cursor-not-allowed disabled:opacity-30 disabled:active:scale-100"
                      >
                        <Trash2 size={14} />
                        {t("guest.queueRemove")}
                      </button>
                    </div>
                  </div>
                  {count <= 1 && (
                    <p
                      data-testid="guest-queue-move-hint"
                      className="mt-1.5 flex items-start gap-1.5 text-[10.5px] leading-snug text-slate-400 min-[360px]:pl-[30px]"
                    >
                      <Info size={12} className="mt-px shrink-0 text-slate-500" aria-hidden="true" />
                      <span>
                        {item.status === "pending"
                          ? t("guest.queueMoveSoloPending")
                          : t("guest.queueMoveSoloApproved")}
                      </span>
                    </p>
                  )}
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
