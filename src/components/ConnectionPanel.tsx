import { useEffect } from "react";
import { Copy, MonitorSmartphone, Users, Wifi, WifiOff, X } from "lucide-react";
import { useHost } from "../host/HostContext";
import { useI18n } from "../i18n/i18n";
import { copyText } from "../lib/clipboard";

interface ConnectionPanelProps {
  open: boolean;
  onClose: () => void;
}

/** Connection details popover opened from the "connected" pill in the top bar. */
export function ConnectionPanel({ open, onClose }: ConnectionPanelProps) {
  const { t } = useI18n();
  const { state, status, relayUrl, guests, joinUrls, pushToast } = useHost();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const online = status === "online";
  const connectedLabel =
    status === "online" ? t("conn.connected") : status === "connecting" ? t("conn.connectingShort") : t("conn.offlineShort");
  const sortedGuests = [...guests].sort((a, b) => a.group - b.group || a.connectedAt - b.connectedAt);

  const handleCopy = async () => {
    const ok = await copyText(joinUrls[1] ?? "");
    pushToast(ok ? t("copied") : t("conn.copyInvite"), ok ? "ok" : "info");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={t("conn.title")}>
      <button type="button" aria-label={t("close")} onClick={onClose} className="absolute inset-0 bg-black/75 backdrop-blur-sm" />
      <div className="glass-strong animate-fade-up relative z-10 max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-3xl p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-aqua-400/10 text-aqua-400">
            <MonitorSmartphone size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg leading-tight font-semibold text-white">{t("conn.title")}</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{t("conn.subtitle")}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t("close")} className="topbar-icon-btn">
            <X size={16} />
          </button>
        </div>

        <div
          className={`mt-4 flex items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-sm font-semibold ${
            online
              ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200"
              : status === "connecting"
                ? "border-gold-400/25 bg-gold-400/10 text-gold-200"
                : "border-rose-400/25 bg-rose-400/10 text-rose-200"
          }`}
        >
          {online ? <Wifi size={15} /> : <WifiOff size={15} />}
          {connectedLabel}
          <span className="ml-auto text-xs font-medium opacity-80">{t("conn.guestsCount", { count: guests.length })}</span>
        </div>

        <dl className="mt-3 space-y-2.5 rounded-2xl border border-white/5 bg-night-950/45 px-3.5 py-3 text-xs">
          <div>
            <dt className="mb-0.5 text-slate-500">{t("settings.relayLabel")}</dt>
            <dd className="font-mono break-all text-slate-300">{relayUrl}</dd>
          </div>
          <div>
            <dt className="mb-0.5 text-slate-500">{t("settings.hostIdLabel")}</dt>
            <dd className="font-mono break-all text-slate-300">{state.profile.publicId}</dd>
          </div>
        </dl>

        <div className="mt-4">
          <h3 className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-slate-400 uppercase">
            <Users size={13} />
            {t("conn.devices")}
          </h3>
          {sortedGuests.length === 0 ? (
            <p className="mt-2 rounded-2xl border border-dashed border-white/10 px-3.5 py-4 text-center text-xs text-slate-400">
              {t("conn.noDevices")}
            </p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {sortedGuests.map((guest) => (
                <li
                  key={guest.clientId}
                  className="flex items-center gap-2 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2 text-xs"
                >
                  <span className="truncate font-semibold text-slate-100">{guest.clientName}</span>
                  <span className="chip chip-gold ml-auto shrink-0">{t("stage.table", { n: guest.group })}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => void handleCopy()} className="btn btn-ghost btn-sm">
            <Copy size={13} />
            {t("conn.copyInvite")}
          </button>
          <button type="button" onClick={onClose} className="btn btn-primary btn-sm ml-auto">
            {t("close")}
          </button>
        </div>
      </div>
    </div>
  );
}
