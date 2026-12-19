import { useCallback, useEffect, useState } from "react";
import { GROUP_COUNT } from "../db/schema";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Crown,
  LayoutGrid,
  ListMusic,
  Maximize2,
  Minimize2,
  Mic2,
  MonitorSmartphone,
  Power,
  QrCode,
  Settings as SettingsIcon,
  WifiOff,
} from "lucide-react";
import { useI18n } from "../i18n/i18n";
import type { MessageKey } from "../i18n/messages";
import { useHost, type HostConnStatus } from "./HostContext";
import { LanguageToggle } from "../components/LanguageToggle";
import { InstallButton } from "../components/InstallButton";
import { StagePage } from "./StagePage";
import { Toasts } from "../components/Toasts";
import { QuickQrModal } from "../components/QuickQrModal";
import { ConnectionPanel } from "../components/ConnectionPanel";

const CONN_STYLE: Record<HostConnStatus, { box: string; label: MessageKey }> = {
  online: { box: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200 hover:bg-emerald-400/15", label: "conn.connected" },
  connecting: {
    box: "border-gold-400/30 bg-gold-400/10 text-gold-200 hover:bg-gold-400/15",
    label: "conn.connectingShort",
  },
  offline: { box: "border-rose-400/30 bg-rose-400/10 text-rose-200 hover:bg-rose-400/15", label: "conn.offlineShort" },
};

export function HostLayout() {
  const { t } = useI18n();
  const {
    state,
    status,
    pending,
    toasts,
    dismissToast,
    pushToast,
    activeGroup,
    setActiveGroup,
    groupCounts,
    playingByGroup,
  } = useHost();
  const location = useLocation();
  const navigate = useNavigate();

  const [qrOpen, setQrOpen] = useState(false);
  const [connOpen, setConnOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const stageMatch = location.pathname.match(/^\/stage\/(\d+)\/?$/);
  const routeStage = stageMatch ? Number(stageMatch[1]) : null;
  const isStage = location.pathname === "/" || (routeStage !== null && routeStage >= 1 && routeStage <= GROUP_COUNT);
  const standby = isStage && new URLSearchParams(location.search).get("standby") === "1";

  useEffect(() => {
    if (routeStage !== null && routeStage >= 1 && routeStage <= GROUP_COUNT && routeStage !== activeGroup) {
      setActiveGroup(routeStage);
    }
  }, [routeStage, activeGroup, setActiveGroup]);

  // "/" is just the home address: send it to the stage that is really shown, so the
  // address bar and the stage buttons always agree (this was why stage 1 got stuck).
  useEffect(() => {
    if (location.pathname === "/") {
      navigate(`/stage/${activeGroup}${location.search}`, { replace: true });
    }
  }, [location.pathname, location.search, activeGroup, navigate]);
  const connStyle = CONN_STYLE[status];

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    onChange();
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else pushToast(t("stage.fullscreenFailed"), "warn");
    } catch {
      pushToast(t("stage.fullscreenFailed"), "warn");
    }
  }, [pushToast, t]);

  const toggleStandby = () => {
    if (standby) navigate(`/stage/${activeGroup}`, { replace: true });
    else navigate(`/stage/${activeGroup}?standby=1`);
  };

  const tabs = [
    { to: `/stage/${activeGroup}`, label: t("nav.stage"), icon: Mic2, end: false, badge: 0 },
    { to: "/queue", label: t("nav.queue"), icon: ListMusic, end: false, badge: pending.length },
    { to: "/groups", label: t("nav.groups"), icon: QrCode, end: false, badge: 0 },
    { to: "/settings", label: t("nav.settings"), icon: SettingsIcon, end: false, badge: 0 },
  ];

  const iconLinkClass = ({ isActive }: { isActive: boolean }) =>
    `topbar-icon-btn ${isActive ? "topbar-icon-btn-active" : ""}`;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0b0812]/92 backdrop-blur-xl">
        <div className="flex h-14 items-center gap-2 px-3 sm:gap-3 sm:px-5">
          <Link to={`/stage/${activeGroup}`} className="flex min-w-0 items-center gap-2.5" title={state.profile.hostName}>
            <span className="vip-pill">
              <Crown size={14} strokeWidth={2.4} />
              VIP 0
            </span>
            <span className="hidden max-w-[34vw] truncate font-display text-[15px] font-semibold tracking-tight text-white min-[480px]:block sm:max-w-[260px] sm:text-base">
              {state.profile.hostName}
            </span>
          </Link>

          <LanguageToggle />

          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
            <span className="hidden sm:contents">
              <InstallButton />
            </span>
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="topbar-icon-btn"
              title={isFullscreen ? t("topbar.exitFullscreen") : t("topbar.fullscreen")}
              aria-label={isFullscreen ? t("topbar.exitFullscreen") : t("topbar.fullscreen")}
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="topbar-icon-btn"
              title={t("topbar.qr")}
              aria-label={t("topbar.qr")}
            >
              <QrCode size={16} />
            </button>
            <NavLink to="/groups" className={iconLinkClass} title={t("topbar.groups")} aria-label={t("topbar.groups")}>
              <LayoutGrid size={15} />
            </NavLink>
            <button
              type="button"
              onClick={() => setConnOpen(true)}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-semibold transition sm:px-2.5 sm:text-xs ${connStyle.box}`}
              title={t("topbar.connection")}
              aria-label={`${t("topbar.connection")}: ${t(connStyle.label)}`}
            >
              {status === "offline" ? <WifiOff size={14} /> : <MonitorSmartphone size={14} />}
              <span className="hidden lg:inline">{t(connStyle.label)}</span>
            </button>
            <NavLink to="/settings" className={iconLinkClass} title={t("topbar.settings")} aria-label={t("topbar.settings")}>
              <SettingsIcon size={15} />
            </NavLink>
            <button
              type="button"
              onClick={toggleStandby}
              className={`topbar-icon-btn ${standby ? "topbar-icon-btn-active" : ""}`}
              title={standby ? t("topbar.resume") : t("topbar.standby")}
              aria-label={standby ? t("topbar.resume") : t("topbar.standby")}
              aria-pressed={standby}
            >
              <Power size={16} />
            </button>
          </div>
        </div>

        {isStage && (
          <div
            className="border-t border-white/5 bg-[#0b0812]/92"
            role="navigation"
            aria-label={t("stage.selectorLabel")}
          >
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto px-3 py-1.5 sm:px-5">
              <span className="mr-1 hidden shrink-0 text-[10px] font-bold tracking-[0.14em] text-slate-500 uppercase sm:inline">
                {t("stage.selectorLabel")}
              </span>
              {Array.from({ length: GROUP_COUNT }, (_, index) => index + 1).map((n) => {
                const group = state.groups.find((row) => row.groupNumber === n);
                const queued = groupCounts[n] ?? 0;
                const isActive = n === activeGroup;
                const isPlaying = Boolean(playingByGroup[n]);
                return (
                  <Link
                    key={n}
                    to={`/stage/${n}`}
                    aria-current={isActive ? "page" : undefined}
                    title={t("stage.stageTabTitle", { n, count: queued })}
                    className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition ${
                      isActive
                        ? "border-violet-400/60 bg-gradient-to-b from-[#7c3aed] to-[#5b21b6] text-white shadow-lg shadow-violet-500/20"
                        : "border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <span className="tabular-nums">{t("stage.stageShort", { n })}</span>
                    {isPlaying && (
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${isActive ? "bg-emerald-300" : "bg-emerald-400"}`}
                        title={t("queue.status.playing")}
                      />
                    )}
                    {queued > 0 && (
                      <span
                        className={`rounded-full px-1.5 text-[10px] leading-4 ${
                          isActive ? "bg-white/20 text-white" : "bg-white/10 text-slate-300"
                        }`}
                      >
                        {queued}
                      </span>
                    )}
                    {group?.isActive && (
                      <span className="h-1.5 w-1.5 rounded-full bg-sky-400" title={t("online")} />
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {!isStage && (
          <nav className="border-t border-white/5" aria-label="Main">
            <div className="no-scrollbar mx-auto flex w-full max-w-6xl gap-1 overflow-x-auto px-3 py-1.5 sm:px-6">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                return (
                  <NavLink
                    key={tab.to}
                    to={tab.to}
                    end={tab.end}
                    className={({ isActive }) =>
                      `inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                        isActive
                          ? "border-violet-400/40 bg-violet-500/15 text-violet-100"
                          : "border-transparent text-slate-400 hover:bg-white/5 hover:text-white"
                      }`
                    }
                  >
                    <Icon size={14} />
                    {tab.label}
                    {tab.badge > 0 && (
                      <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] leading-none font-bold text-night-950">
                        {tab.badge}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </nav>
        )}
      </header>

      {/*
        The stage stays mounted while the host visits the queue, groups or settings
        pages, so the YouTube player keeps playing (and auto-advance keeps working)
        in the background instead of stopping when the host approves the next song.
      */}
      <div className={isStage ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        <StagePage />
      </div>
      {!isStage && (
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
          <Outlet />
        </main>
      )}

      <Toasts toasts={toasts} onDismiss={dismissToast} />
      <QuickQrModal open={qrOpen} onClose={() => setQrOpen(false)} />
      <ConnectionPanel open={connOpen} onClose={() => setConnOpen(false)} />
    </div>
  );
}
