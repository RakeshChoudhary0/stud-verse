import React, { useState } from 'react';
import {
  Loader2,
  AlertCircle,
  CheckCircle2,
  HelpCircle,
  Lightbulb,
} from 'lucide-react';
import type { LanguageCode, TeachBackFeedback } from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { LANGUAGE_OPTIONS } from '../i18n/translations';
import { api } from '../lib/api';
import { EmptyMaterialPrompt } from './EmptyMaterialPrompt';

interface TeachBackViewProps {
  t: TranslationDict;
  hasMaterial: boolean;
  materialContent: string;
  explanationLanguage: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  suggestedConcepts: string[];
  onGoToStudySpace: () => void;
  onLoadDemo: () => void;
}

export const TeachBackView: React.FC<TeachBackViewProps> = ({
  t,
  hasMaterial,
  materialContent,
  explanationLanguage,
  onChangeLanguage,
  suggestedConcepts,
  onGoToStudySpace,
  onLoadDemo,
}) => {
  const [concept, setConcept] = useState(suggestedConcepts[0] || '');
  const [explanation, setExplanation] = useState('');
  const [feedback, setFeedback] = useState<TeachBackFeedback | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!concept.trim() || explanation.trim().length < 10) {
      setError('Please enter a concept and write at least a short sentence explaining it.');
      return;
    }
    setLoading(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.evaluateTeachBack(
        concept.trim(),
        explanation.trim(),
        materialContent,
        explanationLanguage
      );
      setFeedback(res);
    } catch (err) {
      setError((err as Error).message || 'Could not evaluate your explanation.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {t.teachback.title}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t.teachback.subtitle}
          </p>
        </div>
        <select
          aria-label={t.common.explanationLang}
          value={explanationLanguage}
          onChange={(e) => onChangeLanguage(e.target.value as LanguageCode)}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer self-start sm:self-auto"
        >
          {LANGUAGE_OPTIONS.map((opt) => (
            <option key={opt.code} value={opt.code}>
              {opt.native}
            </option>
          ))}
        </select>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
      >
        <div>
          <label
            htmlFor="teachback-concept"
            className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
          >
            {t.teachback.conceptLabel}
          </label>
          <input
            id="teachback-concept"
            type="text"
            value={concept}
            onChange={(e) => setConcept(e.target.value)}
            placeholder={t.teachback.conceptPlaceholder}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
          {suggestedConcepts.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              {suggestedConcepts.slice(0, 4).map((sc, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setConcept(sc)}
                  className="text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 underline underline-offset-4 cursor-pointer"
                >
                  {sc}
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <label
            htmlFor="teachback-explanation"
            className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
          >
            {t.teachback.explanationLabel}
          </label>
          <textarea
            id="teachback-explanation"
            rows={5}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder={t.teachback.explanationPlaceholder}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 py-3 text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 resize-y"
          />
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          {loading ? t.common.loading : t.teachback.evaluateBtn}
        </button>
      </form>

      {feedback && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          <div className="p-6">
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
              {t.teachback.encouragement}
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
              {feedback.encouragement}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-100 dark:divide-slate-800">
            <div className="p-6">
              <h3 className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                {t.teachback.correctTitle}
              </h3>
              {feedback.explainedCorrectly.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">{t.teachback.none}</p>
              ) : (
                <ul className="mt-3 space-y-1.5 text-sm text-slate-700 dark:text-slate-300 list-disc list-inside">
                  {feedback.explainedCorrectly.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="p-6">
              <h3 className="text-sm font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                <HelpCircle className="h-4 w-4" />
                {t.teachback.missedTitle}
              </h3>
              {feedback.missedPoints.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">{t.teachback.none}</p>
              ) : (
                <ul className="mt-3 space-y-1.5 text-sm text-slate-700 dark:text-slate-300 list-disc list-inside">
                  {feedback.missedPoints.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {feedback.possibleMisunderstandings.length > 0 && (
            <div className="p-6">
              <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">
                {t.teachback.misunderstandingsTitle}
              </h3>
              <ul className="mt-2 space-y-1.5 text-sm text-slate-700 dark:text-slate-300 list-disc list-inside">
                {feedback.possibleMisunderstandings.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="p-6">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Lightbulb className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              {t.teachback.suggestionsTitle}
            </h3>
            <ul className="mt-2 space-y-1.5 text-sm text-slate-700 dark:text-slate-300 list-disc list-inside">
              {feedback.suggestions.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </div>

          <div className="p-6 bg-slate-50/70 dark:bg-slate-950/50">
            <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400">
              {t.teachback.modelTitle}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
              {feedback.modelExplanation}
            </p>
            <p className="mt-4 text-[11px] text-slate-400 dark:text-slate-500">
              {t.aiDisclaimer}
            </p>
          </div>
        </section>
      )}
    </div>
  );
};
