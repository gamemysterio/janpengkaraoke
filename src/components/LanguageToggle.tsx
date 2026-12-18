import { useI18n } from "../i18n/i18n";

export function LanguageToggle() {
  const { lang, setLang } = useI18n();
  return (
    <div
      className="inline-flex items-center rounded-full border border-white/10 bg-white/5 p-0.5 text-xs font-semibold"
      role="group"
      aria-label="Language"
    >
      <button
        type="button"
        onClick={() => setLang("th")}
        aria-pressed={lang === "th"}
        className={`rounded-full px-2.5 py-1 transition ${
          lang === "th" ? "bg-white text-night-950 shadow" : "text-slate-400 hover:text-white"
        }`}
      >
        ไทย
      </button>
      <button
        type="button"
        onClick={() => setLang("en")}
        aria-pressed={lang === "en"}
        className={`rounded-full px-2.5 py-1 transition ${
          lang === "en" ? "bg-white text-night-950 shadow" : "text-slate-400 hover:text-white"
        }`}
      >
        EN
      </button>
    </div>
  );
}
