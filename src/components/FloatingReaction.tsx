import { useEffect, type CSSProperties } from "react";
import type { GuestFloatingReaction } from "../guest/types";

interface FloatingReactionProps {
  item: GuestFloatingReaction;
  onDone: (id: string) => void;
}

/** One emoji drifting up the screen after the host relays a reaction. */
export function FloatingReaction({ item, onDone }: FloatingReactionProps) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDone(item.id), 2700);
    return () => window.clearTimeout(timer);
  }, [item.id, onDone]);

  // Stable pseudo-random lane + tilt from the relay message id.
  let hash = 0;
  for (let index = 0; index < item.id.length; index += 1) {
    hash = (hash * 31 + item.id.charCodeAt(index)) >>> 0;
  }
  const left = 8 + (hash % 68);
  const tilt = (hash % 21) - 10;

  return (
    <div
      className="guest-float pointer-events-none flex flex-col items-center gap-1"
      style={{ left: `${left}%`, "--tilt": `${tilt}deg` } as CSSProperties}
    >
      <span className="text-[42px] leading-none drop-shadow-[0_6px_16px_rgba(0,0,0,0.55)]" aria-hidden="true">
        {item.emoji}
      </span>
      {item.clientName && (
        <span className="max-w-28 truncate rounded-full border border-white/15 bg-night-900/85 px-2 py-0.5 text-[10px] font-semibold text-slate-100 shadow-lg backdrop-blur-sm">
          {item.clientName}
        </span>
      )}
    </div>
  );
}

interface FloatingReactionsLayerProps {
  items: GuestFloatingReaction[];
  onDone: (id: string) => void;
  className?: string;
}

/** Shared non-interactive overlay that renders floating emoji reactions. */
export function FloatingReactionsLayer({
  items,
  onDone,
  className = "pointer-events-none fixed inset-0 z-50 overflow-hidden",
}: FloatingReactionsLayerProps) {
  return (
    <div className={className} aria-hidden="true">
      {items.map((item) => (
        <FloatingReaction key={item.id} item={item} onDone={onDone} />
      ))}
    </div>
  );
}
