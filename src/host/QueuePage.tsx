import type { ReactNode } from "react";
import {
  Check,
  Clock3,
  History,
  ListMusic,
  Mic2,
  Play,
  Radio,
  SkipForward,
  Trash2,
  Users,
} from "lucide-react";
import { useHost } from "./HostContext";
import { useI18n } from "../i18n/i18n";
import { formatDuration } from "../lib/format";
import type { QueueItemRow } from "../db/types";

function QueueRow({
  item,
  position,
  dimmed = false,
  children,
}: {
  item: QueueItemRow;
  position?: number;
  dimmed?: boolean;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <article
      className={`flex flex-wrap items-center gap-3 rounded-2xl border border-white/5 bg-white/[0.03] p-3 sm:flex-nowrap ${
        dimmed ? "opacity-75" : ""
      }`}
    >
      {typeof position === "number" && (
        <span className="hidden w-6 shrink-0 text-center font-display text-sm font-bold text-slate-500 sm:block">
          {String(position).padStart(2, "0")}
        </span>
      )}
      <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded-xl bg-black/40 ring-1 ring-white/10">
        <img
          src={item.thumbnailUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
        {item.durationSeconds > 0 && (
          <span className="absolute right-1 bottom-1 rounded bg-black/80 px-1 text-[10px] font-semibold text-white tabular-nums">
            {formatDuration(item.durationSeconds)}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate text-sm font-semibold text-white" title={item.songTitle}>
          {item.songTitle}
        </p>
        {item.artistName && <p className="truncate text-xs text-slate-400">{item.artistName}</p>}
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <span className="chip chip-gold">
            <Users size={11} />
            {t("stage.table", { n: item.groupNumber })}
          </span>
          <span className="chip chip-muted">
            <Mic2 size={11} />
            {item.clientName}
          </span>
          {item.license === "creativeCommon" && <span className="chip chip-green">Creative Commons</span>}
          {dimmed && (
            <span className={`chip ${item.status === "completed" ? "chip-green" : "chip-rose"}`}>
              {t(`queue.status.${item.status}`)}
            </span>
          )}
        </div>
      </div>
      {children && <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto sm:shrink-0">{children}</div>}
    </article>
  );
}

export function QueuePage() {
  const { t } = useI18n();
  const { pending, approved, playing, history, approve, reject, playNow, skipCurrent } = useHost();

  return (
    <div className="animate-fade-up space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.18em] text-brand-300 uppercase">
            <ListMusic size={14} />
            {t("queue.kicker")}
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{t("nav.queue")}</h1>
          <p className="mt-1 text-sm text-slate-400">{t("queue.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="chip chip-muted">
            <Clock3 size={12} />
            {t("queue.pendingTitle")} {pending.length}
          </span>
          <span className="chip chip-gold">
            <ListMusic size={12} />
            {t("queue.approvedTitle")} {approved.length}
          </span>
        </div>
      </div>

      {pending.length > 0 && (
        <section className="glass rounded-3xl border-gold-400/20 p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gold-400/15 text-gold-300">
              <Clock3 size={17} />
            </span>
            <h2 className="section-title flex-1">{t("queue.pendingTitle")}</h2>
            <span className="chip chip-gold">{pending.length}</span>
          </div>
          <div className="space-y-2.5">
            {pending.map((item) => (
              <QueueRow key={item.id} item={item}>
                <button type="button" onClick={() => approve(item.id)} className="btn btn-success btn-sm">
                  <Check size={14} />
                  {t("queue.approve")}
                </button>
                <button type="button" onClick={() => reject(item.id)} className="btn btn-danger btn-sm">
                  <Trash2 size={14} />
                  {t("queue.reject")}
                </button>
              </QueueRow>
            ))}
          </div>
        </section>
      )}

      {playing && (
        <section className="glass rounded-3xl border-brand-400/25 bg-gradient-to-br from-brand-500/10 to-transparent p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-500/20 text-brand-300">
              <Radio size={17} />
            </span>
            <h2 className="section-title flex-1">{t("queue.playingTitle")}</h2>
            <span className="chip chip-brand">{t("queue.status.playing")}</span>
          </div>
          <QueueRow item={playing}>
            <button type="button" onClick={skipCurrent} className="btn btn-ghost btn-sm">
              <SkipForward size={14} />
              {t("queue.skip")}
            </button>
          </QueueRow>
        </section>
      )}

      <section className="glass rounded-3xl p-4 sm:p-5">
        <div className="mb-3 flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-aqua-400/10 text-aqua-400">
            <ListMusic size={17} />
          </span>
          <h2 className="section-title flex-1">{t("queue.approvedTitle")}</h2>
          <span className="chip chip-muted">{approved.length}</span>
        </div>
        {approved.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 px-4 py-7 text-center text-sm text-slate-400">
            {t("queue.approvedEmpty")}
          </div>
        ) : (
          <div className="space-y-2.5">
            {approved.map((item, index) => (
              <QueueRow key={item.id} item={item} position={index + 1}>
                <button type="button" onClick={() => playNow(item.id)} className="btn btn-success btn-sm">
                  <Play size={14} fill="currentColor" />
                  {t("queue.playNow")}
                </button>
                <button type="button" onClick={() => reject(item.id)} className="btn btn-danger btn-sm">
                  <Trash2 size={14} />
                  {t("queue.remove")}
                </button>
              </QueueRow>
            ))}
          </div>
        )}
      </section>

      <section className="glass rounded-3xl p-4 sm:p-5">
        <div className="mb-3 flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/5 text-slate-400">
            <History size={17} />
          </span>
          <h2 className="section-title flex-1">{t("queue.historyTitle")}</h2>
          <span className="chip chip-muted">{history.length}</span>
        </div>
        {history.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 px-4 py-7 text-center text-sm text-slate-400">
            {t("queue.historyEmpty")}
          </div>
        ) : (
          <div className="space-y-2.5">
            {history.slice(0, 12).map((item) => (
              <QueueRow key={item.id} item={item} dimmed />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
