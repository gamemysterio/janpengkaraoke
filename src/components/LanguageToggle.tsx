import { useI18n } from "../i18n/i18n";

/** Compact language button in the top bar, styled like the reference screen. */
export function LanguageToggle() {
  const { lang, toggleLang } = useI18n();
  const nextLabel = lang === "th" ? "Switch to English" : "เปลี่ยนเป็นภาษาไทย";
  return (
    <button
      type="button"
      onClick={toggleLang}
      aria-label={nextLabel}
      title={nextLabel}
      className="topbar-icon-btn font-display text-[11px] font-bold tracking-wide text-brand-300"
    >
      {lang === "th" ? "TH" : "EN"}
    </button>
  );
}
