import React, { useState } from 'react';
import {
  Copy,
  Check,
  RefreshCw,
  Save,
  Loader2,
  AlertCircle,
  BookOpen,
} from 'lucide-react';
import type { LanguageCode, SummaryData } from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { LANGUAGE_OPTIONS } from '../i18n/translations';
import { EmptyMaterialPrompt } from './EmptyMaterialPrompt';
import { AnswerPanelSkeleton } from './Skeletons';

interface SummaryViewProps {
  t: TranslationDict;
  hasMaterial: boolean;
  summary: SummaryData | null;
  loading: boolean;
  error: string | null;
  explanationLanguage: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  onGenerate: (lang?: LanguageCode) => void;
  onSaveSummary: () => void;
  onGoToStudySpace: () => void;
  onLoadDemo: () => void;
}

export const SummaryView: React.FC<SummaryViewProps> = ({
  t,
  hasMaterial,
  summary,
  loading,
  error,
  explanationLanguage,
  onChangeLanguage,
  onGenerate,
  onSaveSummary,
  onGoToStudySpace,
  onLoadDemo,
}) => {
  const [copied, setCopied] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  if (!hasMaterial) {
    return (
      <EmptyMaterialPrompt
        title={t.common.noMaterialTitle}
        description={t.common.noMaterialDesc}
        actionLabel={t.common.goToStudySpace}
        demoLabel={t.common.loadDemo}
        onGoToStudySpace={onGoToStudySpace}
        onLoadDemo={onLoadDemo}
      />
    );
  }

  const formatPlainText = (s: SummaryData) => {
    const lines = [
      `${s.mainTopic}`,
      '',
      s.overview,
      '',
      `${t.summary.importantConcepts}:`,
      ...s.importantConcepts.map((c) => `- ${c}`),
      '',
      `${t.summary.keyPoints}:`,
      ...s.keyPoints.map((k) => `- ${k}`),
      '',
      `${t.summary.definitions}:`,
      ...s.definitions.map((d) => `- ${d.term}: ${d.definition}`),
      '',
      `${t.summary.essentialFacts}:`,
      ...s.essentialFacts.map((f) => `- ${f}`),
    ];
    return lines.join('\n');
  };

  const handleCopy = async () => {
    if (!summary) return;
    try {
      await navigator.clipboard.writeText(formatPlainText(summary));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSave = () => {
    onSaveSummary();
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {t.summary.title}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t.summary.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label={t.common.explanationLang}
            value={explanationLanguage}
            onChange={(e) => {
              const lang = e.target.value as LanguageCode;
              onChangeLanguage(lang);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40 cursor-pointer"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.native}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={loading}
            onClick={() => onGenerate(explanationLanguage)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {summary ? t.common.regenerate : t.summary.generateBtn}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-4 text-sm text-red-700 dark:text-red-300">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => onGenerate(explanationLanguage)}
            className="text-xs font-semibold underline cursor-pointer shrink-0 self-start sm:self-center pl-6 sm:pl-0"
          >
            {t.common.retry}
          </button>
        </div>
      )}

      {loading && !summary && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-3">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.common.loading}
          </p>
          <AnswerPanelSkeleton />
        </div>
      )}

      {!loading && !summary && !error && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <BookOpen className="h-7 w-7 mx-auto text-slate-400" />
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">{t.summary.empty}</p>
          <button
            type="button"
            onClick={() => onGenerate(explanationLanguage)}
            className="mt-5 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
          >
            {t.summary.generateBtn}
          </button>
        </div>
      )}

      {summary && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          <div className="p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                {t.summary.mainTopic}
              </p>
              <h2 className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-50">
                {summary.mainTopic}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300 max-w-3xl">
                {summary.overview}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? t.common.copied : t.common.copy}
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Save className="h-3.5 w-3.5" />
                {savedNotice ? t.common.saved : t.summary.saveToSession}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-100 dark:divide-slate-800">
            <div className="p-6">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t.summary.importantConcepts}
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-300">
                {summary.importantConcepts.map((c, i) => (
                  <li key={i} className="leading-relaxed">
                    <span className="font-mono text-xs text-blue-600 dark:text-blue-400 mr-2 tabular-nums">
                      0{i + 1}.
                    </span>
                    {c}
                  </li>
                ))}
              </ul>
            </div>

            <div className="p-6">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t.summary.keyPoints}
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-300 list-disc list-inside">
                {summary.keyPoints.map((k, i) => (
                  <li key={i} className="leading-relaxed">
                    {k}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {summary.definitions.length > 0 && (
            <div className="p-6">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t.summary.definitions}
              </h3>
              <dl className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                {summary.definitions.map((d, i) => (
                  <div
                    key={i}
                    className="rounded-lg bg-slate-50 dark:bg-slate-950/70 p-4 border border-slate-100 dark:border-slate-800"
                  >
                    <dt className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {d.term}
                    </dt>
                    <dd className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                      {d.definition}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {summary.essentialFacts.length > 0 && (
            <div className="p-6">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t.summary.essentialFacts}
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-300 list-disc list-inside">
                {summary.essentialFacts.map((f, i) => (
                  <li key={i} className="leading-relaxed">
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="px-6 py-3.5 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-500 dark:text-slate-400">
            {t.aiDisclaimer}
          </div>
        </div>
      )}
    </div>
  );
};
