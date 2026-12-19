import { useState, type DragEvent, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  GripVertical,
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
import { GROUP_COUNT } from "../db/schema";
import type { QueueItemRow } from "../db/types";

function QueueRow({
  item,
  position,
  dimmed = false,
  reorderable = false,
  canMoveUp = false,
  canMoveDown = false,
  dragging = false,
  onMoveUp,
  onMoveDown,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  children,
}: {
  item: QueueItemRow;
  position?: number;
  dimmed?: boolean;
  reorderable?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  dragging?: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onDragStart?: (event: DragEvent<HTMLElement>) => void;
  onDragOver?: (event: DragEvent<HTMLElement>) => void;
  onDrop?: (event: DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <article
      draggable={reorderable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className={`flex flex-wrap items-center gap-3 rounded-2xl border border-white/5 bg-white/[0.03] p-3 transition sm:flex-nowrap ${
        dimmed ? "opacity-75" : ""
      } ${dragging ? "border-violet-400/60 bg-violet-500/10 opacity-60" : ""}`}
    >
      {reorderable && (
        <span
          className="hidden cursor-grab touch-none text-slate-500 active:cursor-grabbing sm:inline-flex"
          title={t("queue.dragHandle")}
          aria-hidden="true"
        >
          <GripVertical size={16} />
        </span>
      )}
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
      <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto sm:shrink-0">
        {reorderable && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onMoveUp}
              disabled={!canMoveUp}
              title={t("queue.moveUp")}
              aria-label={t("queue.moveUp")}
              className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/5 text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <ChevronUp size={15} />
            </button>
            <button
              type="button"
              onClick={onMoveDown}
              disabled={!canMoveDown}
              title={t("queue.moveDown")}
              aria-label={t("queue.moveDown")}
              className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/5 text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <ChevronDown size={15} />
            </button>
          </div>
        )}
        {children}
      </div>
    </article>
  );
}

function ReorderableList({
  items,
  status,
  renderActions,
}: {
  items: QueueItemRow[];
  status: "pending" | "approved";
  renderActions: (item: QueueItemRow) => ReactNode;
}) {
  const { t } = useI18n();
  const { activeGroup, moveItem, reorderGroup } = useHost();
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const dropOn = (targetId: string) => {
    if (!dragId || dragId === targetId) {
      setDragId(null);
      setOverId(null);
      return;
    }
    const ids = items.map((item) => item.id);
    const from = ids.indexOf(dragId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) {
      setDragId(null);
      setOverId(null);
      return;
    }
    ids.splice(from, 1);
    ids.splice(to, 0, dragId);
    reorderGroup(activeGroup, status, ids);
    setDragId(null);
    setOverId(null);
  };

  return (
    <div className="space-y-2.5">
      {items.length > 1 && (
        <p className="flex items-center gap-1.5 rounded-xl border border-white/5 bg-night-950/40 px-3 py-2 text-[11px] text-slate-400">
          <GripVertical size={13} className="shrink-0 text-slate-500" />
          {t("queue.reorderHint")}
        </p>
      )}
      {items.map((item, index) => (
        <QueueRow
          key={item.id}
          item={item}
          position={index + 1}
          reorderable
          canMoveUp={index > 0}
          canMoveDown={index < items.length - 1}
          dragging={dragId === item.id}
          onMoveUp={() => moveItem(item.id, "up")}
          onMoveDown={() => moveItem(item.id, "down")}
          onDragStart={(event) => {
            setDragId(item.id);
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", item.id);
          }}
          onDragOver={(event) => {
            if (!dragId) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            if (overId !== item.id) setOverId(item.id);
          }}
          onDrop={(event) => {
            event.preventDefault();
            dropOn(item.id);
          }}
          onDragEnd={() => {
            setDragId(null);
            setOverId(null);
          }}
        >
          {renderActions(item)}
        </QueueRow>
      ))}
      {overId && null}
    </div>
  );
}

export function QueuePage() {
  const { t } = useI18n();
  const {
    state,
    activeGroup,
    setActiveGroup,
    stagePending: pending,
    stageApproved: approved,
    stagePlaying: playing,
    stageHistory: history,
    groupCounts,
    approve,
    reject,
    playNow,
    skipCurrent,
  } = useHost();

  const activeGroupInfo = state.groups.find((row) => row.groupNumber === activeGroup);

  return (
    <div className="animate-fade-up space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.18em] text-brand-300 uppercase">
            <ListMusic size={14} />
            {t("queue.kicker")}
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
            {t("queue.stageTitle", { n: activeGroup })}
          </h1>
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
          {activeGroupInfo?.isActive && (
            <span className="chip chip-green">
              <Users size={12} />
              {t("online")}
            </span>
          )}
        </div>
      </div>

      <div
        className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-white/5 bg-white/[0.02] p-2"
        role="group"
        aria-label={t("stage.selectorLabel")}
      >
        <span className="mr-1 hidden text-[11px] font-semibold text-slate-400 sm:inline">
          {t("stage.selectorLabel")}
        </span>
        {Array.from({ length: GROUP_COUNT }, (_, index) => index + 1).map((n) => {
          const count = groupCounts[n] ?? 0;
          const active = n === activeGroup;
          return (
            <button
              key={n}
              type="button"
              onClick={() => setActiveGroup(n)}
              aria-pressed={active}
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition ${
                active
                  ? "border-violet-400/60 bg-gradient-to-b from-[#7c3aed] to-[#5b21b6] text-white shadow-lg shadow-violet-500/20"
                  : "border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              <span className="tabular-nums">{t("stage.stageShort", { n })}</span>
              {count > 0 && (
                <span
                  className={`rounded-full px-1.5 text-[10px] leading-4 ${
                    active ? "bg-white/20 text-white" : "bg-white/10 text-slate-300"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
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
          <ReorderableList
            items={pending}
            status="pending"
            renderActions={(item) => (
              <>
                <button type="button" onClick={() => approve(item.id)} className="btn btn-success btn-sm">
                  <Check size={14} />
                  {t("queue.approve")}
                </button>
                <button type="button" onClick={() => reject(item.id)} className="btn btn-danger btn-sm">
                  <Trash2 size={14} />
                  {t("queue.reject")}
                </button>
              </>
            )}
          />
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
            <button type="button" onClick={() => skipCurrent(activeGroup)} className="btn btn-ghost btn-sm">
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
          <ReorderableList
            items={approved}
            status="approved"
            renderActions={(item) => (
              <>
                <button type="button" onClick={() => playNow(item.id)} className="btn btn-success btn-sm">
                  <Play size={14} fill="currentColor" />
                  {t("queue.playNow")}
                </button>
                <button type="button" onClick={() => reject(item.id)} className="btn btn-danger btn-sm">
                  <Trash2 size={14} />
                  {t("queue.remove")}
                </button>
              </>
            )}
          />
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
