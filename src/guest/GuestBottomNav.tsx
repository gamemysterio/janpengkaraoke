import { ListMusic, Search, SlidersHorizontal } from "lucide-react";
import type { Translate } from "../i18n/i18n";
import type { MessageKey } from "../i18n/messages";

export type GuestTab = "songs" | "queue" | "controls";

interface GuestBottomNavProps {
  tab: GuestTab;
  onChange: (tab: GuestTab) => void;
  queueCount: number;
  t: Translate;
}

const TABS: Array<{ id: GuestTab; icon: typeof Search; labelKey: MessageKey }> = [
  { id: "songs", icon: Search, labelKey: "guest.tabSongs" },
  { id: "queue", icon: ListMusic, labelKey: "guest.tabQueue" },
  { id: "controls", icon: SlidersHorizontal, labelKey: "guest.tabControls" },
];

/** Fixed three-tab navigation for the phone experience. */
export function GuestBottomNav({ tab, onChange, queueCount, t }: GuestBottomNavProps) {
  return (
    <nav
      aria-label={t("guest.navLabel")}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#0b0812]/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-12px_36px_rgba(0,0,0,0.38)] backdrop-blur-xl"
    >
      <div className="mx-auto flex w-full max-w-lg items-stretch gap-1 px-3 py-2">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(item.id)}
              aria-current={active ? "page" : undefined}
              className={`guest-tab relative flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-2xl px-2 py-2.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70 ${
                active
                  ? "guest-tab-active text-white"
                  : "text-slate-400 hover:bg-white/[0.05] hover:text-slate-100"
              }`}
            >
              <span className="relative inline-flex shrink-0">
                <Icon size={17} strokeWidth={active ? 2.5 : 2} />
                {item.id === "queue" && queueCount > 0 && (
                  <span className="absolute -top-1.5 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-brand-500 px-1 text-[9px] leading-none font-bold text-white ring-2 ring-[#0b0812]">
                    {queueCount > 99 ? "99+" : queueCount}
                  </span>
                )}
              </span>
              <span>{t(item.labelKey)}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
