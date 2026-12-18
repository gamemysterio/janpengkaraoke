import { NavLink, Outlet } from "react-router-dom";
import { ListMusic, Mic2, QrCode, Settings as SettingsIcon, Wifi, WifiOff } from "lucide-react";
import { useI18n } from "../i18n/i18n";
import { useHost, type HostConnStatus } from "./HostContext";
import { LanguageToggle } from "../components/LanguageToggle";
import { InstallButton } from "../components/InstallButton";
import { Toasts } from "../components/Toasts";

const CONN_STYLE: Record<HostConnStatus, { dot: string; box: string }> = {
  online: { dot: "bg-emerald-400", box: "border-emerald-400/25 bg-emerald-400/10 text-emerald-200" },
  connecting: { dot: "bg-gold-400 animate-pulse", box: "border-gold-400/25 bg-gold-400/10 text-gold-200" },
  offline: { dot: "bg-rose-400 animate-pulse", box: "border-rose-400/25 bg-rose-400/10 text-rose-200" },
};

export function HostLayout() {
  const { t } = useI18n();
  const { status, pending, guests, toasts, dismissToast } = useHost();

  const connLabel =
    status === "online" ? t("connOnline") : status === "connecting" ? t("connConnecting") : t("connOffline");
  const connStyle = CONN_STYLE[status];

  const tabs = [
    { to: "/", label: t("nav.stage"), icon: Mic2, end: true, badge: 0 },
    { to: "/queue", label: t("nav.queue"), icon: ListMusic, end: false, badge: pending.length },
    { to: "/groups", label: t("nav.groups"), icon: QrCode, end: false, badge: guests.length > 0 ? guests.length : 0 },
    { to: "/settings", label: t("nav.settings"), icon: SettingsIcon, end: false, badge: 0 },
  ];

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-night-950/80 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <NavLink to="/" className="flex min-w-0 items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-violet-400 text-white shadow-lg shadow-brand-500/30">
                <Mic2 size={20} strokeWidth={2.4} />
              </span>
              <span className="min-w-0">
                <span className="block font-display text-xl leading-tight font-bold tracking-tight">
                  Janpeng<span className="bg-gradient-to-r from-brand-300 to-gold-300 bg-clip-text text-transparent">Karaoke</span>
                </span>
                <span className="hidden truncate text-[11px] text-slate-400 sm:block">{t("tagline")}</span>
              </span>
            </NavLink>

            <div className="ml-auto flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${connStyle.box}`}
                title={connLabel}
              >
                {status === "offline" ? <WifiOff size={13} /> : <Wifi size={13} className={status === "connecting" ? "animate-pulse" : ""} />}
                <span className="hidden md:inline">{connLabel}</span>
              </span>
              <InstallButton />
              <LanguageToggle />
            </div>
          </div>

          <nav className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5" aria-label="Main">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <NavLink
                  key={tab.to}
                  to={tab.to}
                  end={tab.end}
                  className={({ isActive }) =>
                    `inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-semibold transition ${
                      isActive
                        ? "border-white/15 bg-white/10 text-white shadow-inner"
                        : "border-transparent text-slate-400 hover:bg-white/5 hover:text-white"
                    }`
                  }
                >
                  <Icon size={16} />
                  {tab.label}
                  {tab.badge > 0 && (
                    <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-brand-500 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">
                      {tab.badge}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
