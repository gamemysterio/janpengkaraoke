import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import { Copy, Download, ExternalLink, QrCode, RefreshCw, Share2, Users, X } from "lucide-react";
import { useHost } from "../host/HostContext";
import { useI18n } from "../i18n/i18n";
import { copyText } from "../lib/clipboard";
import { shareLink } from "../lib/native";
import { GROUP_COUNT } from "../db/schema";

interface QuickQrModalProps {
  open: boolean;
  onClose: () => void;
}

/** Table QR chooser opened from the stage top bar. */
export function QuickQrModal({ open, onClose }: QuickQrModalProps) {
  const { t } = useI18n();
  const { state, guests, groupCounts, joinUrls, rotateQr, pushToast } = useHost();
  const [selected, setSelected] = useState(1);
  const [qr, setQr] = useState("");

  const url = joinUrls[selected] ?? "";
  const group = state.groups.find((row) => row.groupNumber === selected);
  const onlineCount = guests.filter((guest) => guest.group === selected).length;
  const queueCount = groupCounts[selected] ?? 0;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setQr("");
    if (!url) return;
    QRCode.toDataURL(url, {
      width: 480,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#0b0812", light: "#ffffff" },
    })
      .then((dataUrl) => {
        if (!cancelled) setQr(dataUrl);
      })
      .catch(() => {
        /* keep the placeholder if rendering fails */
      });
    return () => {
      cancelled = true;
    };
  }, [open, url]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopy = async () => {
    const ok = await copyText(url);
    pushToast(ok ? t("copied") : url, ok ? "ok" : "info");
  };

  const handleRotate = () => {
    if (window.confirm(t("groups.rotateConfirm", { n: selected }))) rotateQr(selected);
  };

  const handleShare = async () => {
    if (!url) return;
    const result = await shareLink({
      title: t("groups.shareTitle", { n: selected }),
      text: t("groups.shareText", { n: selected }),
      url,
    });
    if (result === "copied") pushToast(t("copied"), "ok");
    else if (result === "shared") pushToast(t("shared"), "ok");
    else if (result === "failed") pushToast(t("shareFailed"), "warn");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={t("stage.qrTitle")}>
      <button type="button" aria-label={t("close")} onClick={onClose} className="absolute inset-0 bg-black/75 backdrop-blur-sm" />
      <div className="glass-strong animate-fade-up relative z-10 max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-3xl p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500/15 text-brand-300">
            <QrCode size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg leading-tight font-semibold text-white">{t("stage.qrTitle")}</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{t("stage.qrDesc")}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t("close")} className="topbar-icon-btn">
            <X size={16} />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-5 gap-1.5" role="group" aria-label={t("stage.qrTitle")}>
          {Array.from({ length: GROUP_COUNT }, (_, index) => index + 1).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setSelected(n)}
              aria-pressed={selected === n}
              className={`h-9 rounded-xl border text-sm font-bold transition ${
                selected === n
                  ? "border-violet-400/60 bg-gradient-to-b from-[#7c3aed] to-[#5b21b6] text-white shadow-lg shadow-violet-500/25"
                  : "border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              {n}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
          <span className="chip chip-brand">{t("stage.qrGroupChip", { n: selected })}</span>
          <span className="chip chip-gold">{t("stage.qrInQueue", { count: queueCount })}</span>
          <span className={onlineCount > 0 ? "chip chip-green" : "chip chip-muted"}>
            <Users size={11} />
            {t("stage.qrOnline", { count: onlineCount })}
          </span>
        </div>

        <div className="mt-4 flex justify-center">
          <div className="rounded-2xl bg-white p-3 shadow-xl shadow-black/40">
            {qr ? (
              <img
                src={qr}
                alt={`${t("groups.groupLabel", { n: selected })} QR`}
                width={220}
                height={220}
                className={`h-[220px] w-[220px] ${group?.isEnabled === false ? "opacity-40 grayscale" : ""}`}
              />
            ) : (
              <div className="h-[220px] w-[220px] animate-pulse rounded-lg bg-slate-200" />
            )}
          </div>
        </div>

        {group?.isEnabled === false && (
          <p className="mt-3 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-center text-xs text-rose-200">
            {t("groups.disabled")}
          </p>
        )}

        <p
          className="mt-3 truncate rounded-lg bg-night-950/70 px-2.5 py-1.5 font-mono text-[10px] text-slate-400"
          title={url}
        >
          {url}
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => void handleCopy()} className="btn btn-ghost btn-sm">
            <Copy size={13} />
            {t("groups.copyLink")}
          </button>
          <button type="button" onClick={() => void handleShare()} className="btn btn-ghost btn-sm">
            <Share2 size={13} />
            {t("share")}
          </button>
          {qr ? (
            <a href={qr} download={`janpeng-karaoke-table-${selected}.png`} className="btn btn-ghost btn-sm">
              <Download size={13} />
              {t("groups.downloadQr")}
            </a>
          ) : (
            <button type="button" disabled className="btn btn-ghost btn-sm">
              <Download size={13} />
              {t("groups.downloadQr")}
            </button>
          )}
          <button type="button" onClick={handleRotate} className="btn btn-ghost btn-sm" title={t("groups.rotate")}>
            <RefreshCw size={13} />
            {t("groups.rotate")}
          </button>
        </div>

        <Link
          to="/groups"
          onClick={onClose}
          className="mt-3 flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white"
        >
          <ExternalLink size={13} />
          {t("stage.qrOpenFull")}
        </Link>
      </div>
    </div>
  );
}
