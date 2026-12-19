import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import {
  Copy,
  Download,
  Info,
  ListMusic,
  Mic2,
  QrCode,
  RefreshCw,
  Share2,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useHost } from "./HostContext";
import { useI18n } from "../i18n/i18n";
import { Switch } from "../components/Switch";
import { copyText } from "../lib/clipboard";
import { shareLink } from "../lib/native";
import { isLoopbackHost } from "../lib/links";
import { GROUP_COUNT } from "../db/schema";

export function GroupsPage() {
  const { t } = useI18n();
  const { state, guests, groupCounts, joinUrls, toggleGroup, rotateQr, pushToast } = useHost();
  const [qrMap, setQrMap] = useState<Record<number, string>>({});

  useEffect(() => {
    let cancelled = false;
    const numbers = Array.from({ length: GROUP_COUNT }, (_, index) => index + 1);
    Promise.all(
      numbers.map(async (n) => {
        const url = joinUrls[n];
        if (!url) return [n, ""] as const;
        try {
          const dataUrl = await QRCode.toDataURL(url, {
            width: 420,
            margin: 1,
            errorCorrectionLevel: "M",
            color: { dark: "#0c0914", light: "#ffffff" },
          });
          return [n, dataUrl] as const;
        } catch {
          return [n, ""] as const;
        }
      }),
    )
      .then((entries) => {
        if (!cancelled) setQrMap(Object.fromEntries(entries) as Record<number, string>);
      })
      .catch(() => {
        /* keep placeholders if QR rendering fails */
      });
    return () => {
      cancelled = true;
    };
  }, [joinUrls]);

  const handleCopy = async (url: string) => {
    const ok = await copyText(url);
    pushToast(ok ? t("copied") : url, ok ? "ok" : "info");
  };

  const handleShare = async (url: string, n: number) => {
    const result = await shareLink({
      title: t("groups.shareTitle", { n }),
      text: t("groups.shareText", { n }),
      url,
    });
    if (result === "copied") pushToast(t("copied"), "ok");
    else if (result === "shared") pushToast(t("shared"), "ok");
    else if (result === "failed") pushToast(t("shareFailed"), "warn");
  };

  const handleRotate = (n: number) => {
    if (window.confirm(t("groups.rotateConfirm", { n }))) rotateQr(n);
  };

  return (
    <div className="animate-fade-up space-y-5">
      <div>
        <p className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.18em] text-brand-300 uppercase">
          <QrCode size={14} />
          {t("groups.kicker")}
        </p>
        <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{t("nav.groups")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-400">{t("groups.subtitle")}</p>
      </div>

      {isLoopbackHost() && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-gold-400/25 bg-gold-400/10 px-4 py-3 text-sm leading-relaxed text-gold-100">
          <Info size={17} className="mt-0.5 shrink-0" />
          <p>{t("groups.localhostHint", { host: window.location.host })}</p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {state.groups.map((group) => {
          const n = group.groupNumber;
          const url = joinUrls[n] ?? "";
          const qr = qrMap[n];
          const onlineCount = guests.filter((guest) => guest.group === n).length;
          const queueCount = groupCounts[n] ?? 0;
          return (
            <section
              key={n}
              className={`glass flex flex-col rounded-3xl p-4 transition ${group.isEnabled ? "" : "border-white/5"}`}
            >
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-violet-400 font-display text-sm font-bold text-white shadow-lg shadow-brand-500/20">
                  {n}
                </span>
                <h2 className="flex-1 font-display text-base font-semibold text-white">
                  {t("groups.groupLabel", { n })}
                </h2>
                <Link
                  to={n === 1 ? "/" : `/stage/${n}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-semibold text-violet-200 transition hover:bg-violet-500/15 hover:text-white"
                  title={t("groups.openStage", { n })}
                >
                  <Mic2 size={12} />
                  {t("stage.stageShort", { n })}
                </Link>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className="chip chip-gold">
                  <ListMusic size={11} />
                  {t("groups.queueCount", { count: queueCount })}
                </span>
                {onlineCount > 0 ? (
                  <span className="chip chip-green">
                    <Wifi size={11} />
                    {t("onlineDevices", { count: onlineCount })}
                  </span>
                ) : (
                  <span className="chip chip-muted">
                    <WifiOff size={11} />
                    {t("groups.noGuests")}
                  </span>
                )}
              </div>

              <div className="mt-3 flex flex-col items-center">
                <div className="rounded-2xl bg-white p-2 shadow-lg shadow-black/30">
                  {qr ? (
                    <img
                      src={qr}
                      alt={`${t("groups.groupLabel", { n })} QR`}
                      width={168}
                      height={168}
                      className={`h-[168px] w-[168px] transition ${group.isEnabled ? "" : "opacity-40 grayscale"}`}
                    />
                  ) : (
                    <div className="h-[168px] w-[168px] animate-pulse rounded-lg bg-slate-200" />
                  )}
                </div>
                <p className="mt-2 text-xs font-medium text-slate-400">{t("groups.scanHint")}</p>
              </div>

              <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl border border-white/5 bg-night-950/40 px-3 py-2.5">
                <span
                  className={`text-xs font-semibold ${group.isEnabled ? "text-emerald-300" : "text-rose-300"}`}
                >
                  {group.isEnabled ? t("groups.enabled") : t("groups.disabled")}
                </span>
                <Switch
                  checked={group.isEnabled}
                  onChange={() => toggleGroup(n)}
                  label={`${t("groups.enabled")} ${t("groups.groupLabel", { n })}`}
                />
              </div>

              <p
                className="mt-2.5 truncate rounded-lg bg-night-950/60 px-2.5 py-1.5 font-mono text-[10px] text-slate-500"
                title={url}
              >
                {url}
              </p>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void handleCopy(url)} className="btn btn-ghost btn-sm">
                  <Copy size={13} />
                  {t("groups.copyLink")}
                </button>
                <button type="button" onClick={() => void handleShare(url, n)} className="btn btn-ghost btn-sm">
                  <Share2 size={13} />
                  {t("share")}
                </button>
                {qr ? (
                  <a href={qr} download={`janpeng-karaoke-table-${n}.png`} className="btn btn-ghost btn-sm">
                    <Download size={13} />
                    {t("groups.downloadQr")}
                  </a>
                ) : (
                  <button type="button" disabled className="btn btn-ghost btn-sm">
                    <Download size={13} />
                    {t("groups.downloadQr")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleRotate(n)}
                  className="btn btn-ghost btn-sm ml-auto"
                  title={t("groups.rotate")}
                  aria-label={`${t("groups.rotate")} ${t("groups.groupLabel", { n })}`}
                >
                  <RefreshCw size={13} />
                  <span className="hidden lg:inline">{t("groups.rotate")}</span>
                </button>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
