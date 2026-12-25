import type { Language } from "../db/types";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { loadLanguage, saveLanguage } from "../db/localDb";
import { en, th, type MessageKey } from "./messages";

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

interface I18nValue {
  lang: Language;
  setLang: (language: Language) => void;
  toggleLang: () => void;
  t: Translate;
}

const I18nContext = createContext<I18nValue | null>(null);

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => loadLanguage());

  useEffect(() => {
    document.documentElement.lang = lang;
    saveLanguage(lang);
  }, [lang]);

  const setLang = useCallback((language: Language) => setLangState(language), []);
  const toggleLang = useCallback(() => setLangState((current) => (current === "th" ? "en" : "th")), []);
  const t = useCallback<Translate>(
    (key, vars) => interpolate((messagesFor(lang)[key] ?? key) as string, vars),
    [lang],
  );

  const value = useMemo<I18nValue>(() => ({ lang, setLang, toggleLang, t }), [lang, setLang, toggleLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

function messagesFor(language: Language): Record<MessageKey, string> {
  return language === "en" ? en : th;
}

export function useI18n(): I18nValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n must be used inside <LanguageProvider>");
  return context;
}

export function translateNotice(
  t: Translate,
  lang: Language,
  notice: { code: string; title?: string; reason?: string; params?: Record<string, string | number> },
): { text: string; tone: "ok" | "warn" | "error"; accepted: boolean } {
  void lang;
  const params = notice.params ?? {};
  if (notice.code === "REQUEST_ACCEPTED") {
    return { text: t("notice.accepted", { title: notice.title ?? "" }), tone: "ok", accepted: true };
  }
  if (notice.code === "REQUEST_PENDING") {
    return { text: t("notice.pending", { title: notice.title ?? "" }), tone: "warn", accepted: true };
  }
  const reasonKey = `reason.${notice.reason ?? "UNKNOWN"}` as MessageKey;
  const reason = t(reasonKey, params);
  if (notice.code === "QUEUE_REJECTED") {
    return { text: t("notice.queueRejected", { reason }), tone: "error", accepted: false };
  }
  return { text: t("notice.rejected", { reason }), tone: "error", accepted: false };
}
