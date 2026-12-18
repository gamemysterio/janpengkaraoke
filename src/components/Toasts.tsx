import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import type { ToastItem } from "../host/HostContext";

const TONE_STYLES: Record<ToastItem["tone"], string> = {
  ok: "border-emerald-400/30 bg-emerald-950/90 text-emerald-100",
  info: "border-aqua-400/25 bg-night-800/95 text-slate-100",
  warn: "border-gold-400/35 bg-[#2a2110]/95 text-gold-100",
  error: "border-rose-400/35 bg-rose-950/90 text-rose-100",
};

const TONE_ICONS: Record<ToastItem["tone"], typeof Info> = {
  ok: CheckCircle2,
  info: Info,
  warn: AlertTriangle,
  error: XCircle,
};

export function Toasts({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4 sm:right-5 sm:left-auto sm:items-end">
      {toasts.map((toast) => {
        const Icon = TONE_ICONS[toast.tone];
        return (
          <div
            key={toast.id}
            role="status"
            className={`animate-fade-up pointer-events-auto flex max-w-md items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm shadow-2xl backdrop-blur ${TONE_STYLES[toast.tone]}`}
          >
            <Icon size={17} className="mt-0.5 shrink-0" />
            <span className="flex-1 leading-snug">{toast.text}</span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Close"
              className="-mr-1 rounded-lg p-0.5 opacity-60 transition hover:opacity-100"
            >
              <X size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
