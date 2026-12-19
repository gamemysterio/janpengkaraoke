import { Capacitor } from "@capacitor/core";
import { copyText } from "./clipboard";

type BridgePlugin = {
  share?: (options: Record<string, unknown>) => Promise<unknown>;
  impact?: (options: Record<string, unknown>) => Promise<unknown>;
};

function bridge(): { Plugins?: Record<string, BridgePlugin>; isNativePlatform?: () => boolean } {
  try {
    return Capacitor as unknown as { Plugins?: Record<string, BridgePlugin>; isNativePlatform?: () => boolean };
  } catch {
    return {};
  }
}

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getPlatform(): "web" | "ios" | "android" {
  try {
    const platform = Capacitor.getPlatform();
    return platform === "ios" || platform === "android" ? platform : "web";
  } catch {
    return "web";
  }
}

/**
 * Shares a link with the native share sheet / Web Share API, and falls back to
 * copying the link on browsers that don't support sharing.
 */
export async function shareLink({
  title,
  text,
  url,
}: {
  title: string;
  text?: string;
  url: string;
}): Promise<"shared" | "copied" | "failed"> {
  const cap = bridge();
  const nativeShare = cap.Plugins?.Share;
  if (cap.isNativePlatform?.() && nativeShare?.share) {
    try {
      await nativeShare.share({ title, text, url, dialogTitle: title });
      return "shared";
    } catch {
      /* fall through to web share / clipboard */
    }
  }
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, text, url });
      return "shared";
    } catch (error) {
      if ((error as { name?: string } | null)?.name === "AbortError") return "failed";
    }
  }
  const ok = await copyText(url);
  return ok ? "copied" : "failed";
}

/** Light tactile feedback on phones (native Haptics plugin or Web Vibration API). */
export function haptic(style: "light" | "medium" | "heavy" = "light"): void {
  const cap = bridge();
  const haptics = cap.Plugins?.Haptics;
  if (cap.isNativePlatform?.() && haptics?.impact) {
    const mapped = style === "light" ? "LIGHT" : style === "medium" ? "MEDIUM" : "HEAVY";
    try {
      void haptics.impact({ style: mapped });
      return;
    } catch {
      /* fall through to vibration */
    }
  }
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(style === "heavy" ? 18 : style === "medium" ? 12 : 6);
    } catch {
      /* ignore */
    }
  }
}
