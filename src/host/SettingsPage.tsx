import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  Download,
  Link2,
  Save,
  ScrollText,
  SlidersHorizontal,
  Upload,
  UserRound,
} from "lucide-react";
import { useHost } from "./HostContext";
import { useI18n } from "../i18n/i18n";
import { Switch } from "../components/Switch";
import { HOST_STORAGE_KEY } from "../db/localDb";
import type { HostSettings } from "../db/types";
import type { MessageKey } from "../i18n/messages";
import { formatClock } from "../lib/format";

type NumericKey = "dedupeMinutes" | "maxDurationMinutes" | "maxQueuePerGroup" | "notifyBeforeEndSec";

const NUMERIC_FIELDS: Array<{ key: NumericKey; label: MessageKey; hint: MessageKey; max: number }> = [
  { key: "dedupeMinutes", label: "settings.dedupeMinutes", hint: "settings.dedupeHint", max: 1440 },
  { key: "maxDurationMinutes", label: "settings.maxDurationMinutes", hint: "settings.maxDurationHint", max: 180 },
  { key: "maxQueuePerGroup", label: "settings.maxQueuePerGroup", hint: "settings.maxQueueHint", max: 100 },
  { key: "notifyBeforeEndSec", label: "settings.notifyBeforeEndSec", hint: "settings.notifyHint", max: 300 },
];

export function SettingsPage() {
  const { t, lang } = useI18n();
  const { state, status, relayUrl, renameHost, updateSettings, pushToast, exportBackup, importBackup } = useHost();

  const [name, setName] = useState(state.profile.hostName);
  const [form, setForm] = useState<HostSettings>(state.profile.settings);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(state.profile.hostName);
  }, [state.profile.hostName]);

  useEffect(() => {
    setForm(state.profile.settings);
  }, [state.profile.settings]);

  const trimmedName = name.trim();
  const nameChanged = trimmedName.length > 0 && trimmedName !== state.profile.hostName;

  const handleSaveName = (event: FormEvent) => {
    event.preventDefault();
    if (!nameChanged) return;
    renameHost(trimmedName);
    pushToast(t("settings.hostNameSaved"), "ok");
  };

  const handleSaveSettings = (event: FormEvent) => {
    event.preventDefault();
    updateSettings(form);
    pushToast(t("settings.settingsSaved"), "ok");
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!window.confirm(t("settings.importConfirm"))) return;
    try {
      const text = await file.text();
      const ok = importBackup(text);
      pushToast(ok ? t("settings.importSuccess") : t("settings.importFailed"), ok ? "ok" : "error");
    } catch {
      pushToast(t("settings.importFailed"), "error");
    }
  };

  const recentLogs = state.logs.slice(-25).reverse();
  const clockLocale = lang === "th" ? "th-TH" : "en-US";
  const statusLabel =
    status === "online" ? t("connOnline") : status === "connecting" ? t("connConnecting") : t("connOffline");

  return (
    <div className="animate-fade-up space-y-5">
      <div>
        <p className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.18em] text-brand-300 uppercase">
          <SlidersHorizontal size={14} />
          {t("settings.kicker")}
        </p>
        <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{t("nav.settings")}</h1>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <div className="space-y-5">
          {/* Host name */}
          <section className="glass rounded-3xl p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-violet-400/15 text-violet-400">
                <UserRound size={17} />
              </span>
              <h2 className="section-title">{t("settings.hostNameTitle")}</h2>
            </div>
            <form onSubmit={handleSaveName} className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label htmlFor="host-name" className="label">
                  {t("settings.hostNameLabel")}
                </label>
                <input
                  id="host-name"
                  type="text"
                  value={name}
                  maxLength={40}
                  onChange={(event) => setName(event.target.value)}
                  className="input mt-1.5"
                  placeholder="JanpengKaraoke"
                />
              </div>
              <button type="submit" disabled={!nameChanged} className="btn btn-primary shrink-0 sm:mb-0.5">
                <Save size={15} />
                {t("save")}
              </button>
            </form>
          </section>

          {/* Queue rules */}
          <section className="glass rounded-3xl p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-500/15 text-brand-300">
                <SlidersHorizontal size={17} />
              </span>
              <h2 className="section-title">{t("settings.rulesTitle")}</h2>
            </div>
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                {NUMERIC_FIELDS.map((field) => (
                  <div key={field.key}>
                    <label htmlFor={`setting-${field.key}`} className="label">
                      {t(field.label)}
                    </label>
                    <input
                      id={`setting-${field.key}`}
                      type="number"
                      min={0}
                      max={field.max}
                      step={1}
                      inputMode="numeric"
                      value={form[field.key]}
                      onChange={(event) => {
                        const next = Math.max(0, Math.trunc(Number(event.target.value) || 0));
                        setForm((previous) => ({ ...previous, [field.key]: next }));
                      }}
                      className="input mt-1.5 tabular-nums"
                    />
                    <p className="hint mt-1.5">{t(field.hint)}</p>
                  </div>
                ))}
              </div>

              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-4 rounded-2xl border border-white/5 bg-night-950/40 px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100">{t("settings.autoApprove")}</p>
                    <p className="hint mt-0.5">{t("settings.autoApproveHint")}</p>
                  </div>
                  <Switch
                    checked={form.autoApproveRequests}
                    onChange={(value) => setForm((previous) => ({ ...previous, autoApproveRequests: value }))}
                    label={t("settings.autoApprove")}
                  />
                </div>
                <div className="flex items-start justify-between gap-4 rounded-2xl border border-white/5 bg-night-950/40 px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100">{t("settings.allowCopyrighted")}</p>
                    <p className="hint mt-0.5">{t("settings.allowCopyrightedHint")}</p>
                  </div>
                  <Switch
                    checked={form.allowCopyrightedVideos}
                    onChange={(value) => setForm((previous) => ({ ...previous, allowCopyrightedVideos: value }))}
                    label={t("settings.allowCopyrighted")}
                  />
                </div>
              </div>

              <button type="submit" className="btn btn-primary">
                <Save size={15} />
                {t("settings.saveSettings")}
              </button>
            </form>
          </section>
        </div>

        <div className="space-y-5">
          {/* Local data */}
          <section className="glass rounded-3xl p-4 sm:p-5">
            <div className="mb-3 flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-400/15 text-emerald-300">
                <Download size={17} />
              </span>
              <h2 className="section-title">{t("settings.dataTitle")}</h2>
            </div>
            <p className="text-sm leading-relaxed text-slate-400">{t("settings.dataDesc")}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={exportBackup} className="btn btn-ghost">
                <Download size={15} />
                {t("settings.exportBackup")}
              </button>
              <button type="button" onClick={() => fileInputRef.current?.click()} className="btn btn-ghost">
                <Upload size={15} />
                {t("settings.importBackup")}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(event) => void handleImportFile(event)}
              />
            </div>
          </section>

          {/* Connection info */}
          <section className="glass rounded-3xl p-4 sm:p-5">
            <div className="mb-3 flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-aqua-400/10 text-aqua-400">
                <Link2 size={17} />
              </span>
              <h2 className="section-title">{t("settings.connectionTitle")}</h2>
            </div>
            <dl className="space-y-3 text-xs">
              <div>
                <dt className="mb-1 text-slate-500">{t("settings.relayLabel")}</dt>
                <dd className="font-mono break-all text-slate-300">{relayUrl}</dd>
              </div>
              <div>
                <dt className="mb-1 text-slate-500">{t("settings.hostIdLabel")}</dt>
                <dd className="font-mono break-all text-slate-300">{state.profile.publicId}</dd>
              </div>
              <div>
                <dt className="mb-1 text-slate-500">{t("settings.storageKey")}</dt>
                <dd className="font-mono break-all text-slate-300">{HOST_STORAGE_KEY}</dd>
              </div>
              <div className="flex items-center gap-2 pt-1 text-slate-400">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    status === "online" ? "bg-emerald-400" : status === "connecting" ? "bg-gold-400" : "bg-rose-400"
                  }`}
                />
                {statusLabel}
              </div>
            </dl>
          </section>

          {/* Activity log */}
          <section className="glass rounded-3xl p-4 sm:p-5">
            <div className="mb-3 flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/5 text-slate-300">
                <ScrollText size={17} />
              </span>
              <h2 className="section-title flex-1">{t("settings.activityTitle")}</h2>
              <span className="chip chip-muted">{state.logs.length}</span>
            </div>
            {recentLogs.length === 0 ? (
              <p className="text-sm text-slate-400">{t("settings.activityEmpty")}</p>
            ) : (
              <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {recentLogs.map((log) => (
                  <li key={log.id} className="flex gap-2 text-xs leading-relaxed">
                    <span className="shrink-0 font-mono text-slate-500">{formatClock(log.createdAt, clockLocale)}</span>
                    <span className="break-words text-slate-300">{log.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
