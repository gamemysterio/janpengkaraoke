import { useCallback, useEffect, useState } from "react";
import { Download } from "lucide-react";
import { useI18n } from "../i18n/i18n";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** Captures Chromium's install prompt so we can show a tidy in-app button. */
export function useInstallPrompt(): { canInstall: boolean; install: () => Promise<void> } {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setDeferred(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferred) return;
    const prompt = deferred;
    setDeferred(null);
    try {
      await prompt.prompt();
      await prompt.userChoice.catch(() => null);
    } catch {
      /* ignore */
    }
  }, [deferred]);

  return { canInstall: deferred !== null, install };
}

export function InstallButton() {
  const { t } = useI18n();
  const { canInstall, install } = useInstallPrompt();
  if (!canInstall) return null;
  return (
    <button
      type="button"
      onClick={() => void install()}
      className="btn btn-ghost btn-sm"
      title={t("installApp")}
    >
      <Download size={15} />
      <span className="hidden md:inline">{t("installApp")}</span>
    </button>
  );
}
