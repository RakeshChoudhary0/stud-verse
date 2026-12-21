import React, { useState } from 'react';
import { Send, Loader2, AlertCircle, BookOpen } from 'lucide-react';
import type { AskMessage, LanguageCode } from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { LANGUAGE_OPTIONS } from '../i18n/translations';
import { api } from '../lib/api';
import { createClientId } from '../lib/storage';
import { EmptyMaterialPrompt } from './EmptyMaterialPrompt';

interface AskMaterialViewProps {
  t: TranslationDict;
  hasMaterial: boolean;
  materialContent: string;
  explanationLanguage: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  onGoToStudySpace: () => void;
  onLoadDemo: () => void;
}

export const AskMaterialView: React.FC<AskMaterialViewProps> = ({
  t,
  hasMaterial,
  materialContent,
  explanationLanguage,
  onChangeLanguage,
  onGoToStudySpace,
  onLoadDemo,
}) => {
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<AskMessage[]>([]);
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

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (trimmed.length < 3 || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.askMaterial(trimmed, materialContent, explanationLanguage);
      const entry: AskMessage = {
        id: createClientId(),
        question: trimmed,
        answer: res.answer,
        groundedInSource: res.groundedInSource,
        relevantQuotes: res.relevantQuotes,
        language: res.language,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [entry, ...prev]);
      setQuestion('');
    } catch (err) {
      setError((err as Error).message || 'Could not answer this question.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {t.ask.title}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t.ask.subtitle}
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
        onSubmit={handleAsk}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={t.ask.inputPlaceholder}
          className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
        />
        <button
          type="submit"
          disabled={loading || question.trim().length < 3}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {t.ask.sendBtn}
        </button>
      </form>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-4 text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {messages.length === 0 && !loading && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <BookOpen className="h-7 w-7 mx-auto text-slate-400" />
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {t.ask.empty}
          </p>
        </div>
      )}

      <div className="space-y-4">
        {messages.map((msg) => (
          <article
            key={msg.id}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {msg.groundedInSource ? t.ask.groundedLabel : t.ask.notGroundedLabel}
              </p>
              <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                {msg.question}
              </h3>
            </div>
            <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {msg.answer}
            </p>
            {msg.relevantQuotes.length > 0 && (
              <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-2">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.ask.sourcesLabel}
                </p>
                {msg.relevantQuotes.map((q, i) => (
                  <p
                    key={i}
                    className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 italic"
                  >
                    “{q}”
                  </p>
                ))}
              </div>
            )}
          </article>
        ))}
      </div>

      {messages.length > 0 && (
        <p className="text-xs text-slate-400 dark:text-slate-500">{t.aiDisclaimer}</p>
      )}
    </div>
  );
};
