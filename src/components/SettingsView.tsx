import React, { useState } from 'react';
import { Sun, Moon, Trash2, Check } from 'lucide-react';
import type { AppSettings, LanguageCode, ThemeMode } from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { LANGUAGE_OPTIONS } from '../i18n/translations';
import { ConfirmModal } from './ConfirmModal';

interface SettingsViewProps {
  t: TranslationDict;
  settings: AppSettings;
  anonymousSessionId: string;
  supabaseConfigured: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetAllData: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  t,
  settings,
  anonymousSessionId,
  supabaseConfigured,
  onUpdateSettings,
  onResetAllData,
}) => {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-50">
          {t.settings.title}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {t.settings.subtitle}
        </p>
      </div>

      {/* Theme */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.settings.appearanceTitle}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {t.settings.appearanceDesc}
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-1 bg-slate-100 dark:bg-slate-950 shrink-0">
          {(['light', 'dark'] as ThemeMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onUpdateSettings({ theme: mode })}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                settings.theme === mode
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {mode === 'light' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              {mode === 'light' ? t.common.lightMode : t.common.darkMode}
            </button>
          ))}
        </div>
      </section>

      {/* Languages */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          {t.settings.languagesTitle}
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <label
              htmlFor="settings-ui-lang"
              className="block text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              {t.common.interfaceLang}
            </label>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 mb-2">
              {t.settings.uiLangDesc}
            </p>
            <select
              id="settings-ui-lang"
              value={settings.uiLanguage}
              onChange={(e) => onUpdateSettings({ uiLanguage: e.target.value as LanguageCode })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 cursor-pointer"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.native} ({opt.label})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="settings-ai-lang"
              className="block text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              {t.common.explanationLang}
            </label>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 mb-2">
              {t.settings.aiLangDesc}
            </p>
            <select
              id="settings-ai-lang"
              value={settings.explanationLanguage}
              onChange={(e) =>
                onUpdateSettings({ explanationLanguage: e.target.value as LanguageCode })
              }
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 cursor-pointer"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.native} ({opt.label})
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Guest Session & Storage Info */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.settings.sessionTitle}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {t.settings.sessionDesc}
          </p>
        </div>

        <div className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 p-4 space-y-2 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span className="text-slate-500 dark:text-slate-400">Session ID</span>
            <code className="font-mono text-slate-800 dark:text-slate-200 break-all">
              {anonymousSessionId}
            </code>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 pt-2 border-t border-slate-200/70 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400">{t.settings.storageMode}</span>
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {supabaseConfigured ? t.settings.storageCloud : t.settings.storageLocal}
            </span>
          </div>
        </div>
      </section>

      {/* Reset Learning Data */}
      <section className="rounded-xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.settings.resetTitle}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {t.settings.resetDesc}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {resetDone ? <Check className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
          {resetDone ? 'Cleared' : t.settings.resetBtn}
        </button>
      </section>

      {/* About */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          {t.settings.aboutTitle}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          {t.settings.aboutDesc}
        </p>
        <p className="mt-3 text-xs font-medium text-blue-600 dark:text-blue-400">
          {t.brandFooter}
        </p>
      </section>

      <ConfirmModal
        open={confirmOpen}
        title={t.settings.resetConfirmTitle}
        description={t.settings.resetConfirmDesc}
        confirmLabel={t.common.confirm}
        cancelLabel={t.common.cancel}
        destructive
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          onResetAllData();
          setResetDone(true);
          setTimeout(() => setResetDone(false), 2500);
        }}
      />
    </div>
  );
};
