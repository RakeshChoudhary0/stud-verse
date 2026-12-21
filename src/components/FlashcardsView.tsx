import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Loader2,
  AlertCircle,
  Layers,
  RotateCw,
} from 'lucide-react';
import type { FlashcardDeck, LanguageCode } from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { LANGUAGE_OPTIONS } from '../i18n/translations';
import { EmptyMaterialPrompt } from './EmptyMaterialPrompt';

interface FlashcardsViewProps {
  t: TranslationDict;
  hasMaterial: boolean;
  deck: FlashcardDeck | null;
  loading: boolean;
  error: string | null;
  explanationLanguage: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  onGenerate: (count: number, lang: LanguageCode) => void;
  onGoToStudySpace: () => void;
  onLoadDemo: () => void;
}

export const FlashcardsView: React.FC<FlashcardsViewProps> = ({
  t,
  hasMaterial,
  deck,
  loading,
  error,
  explanationLanguage,
  onChangeLanguage,
  onGenerate,
  onGoToStudySpace,
  onLoadDemo,
}) => {
  const [count, setCount] = useState(8);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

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

  const cards = deck?.cards || [];
  const safeIdx = cards.length > 0 ? Math.min(index, cards.length - 1) : 0;
  const currentCard = cards[safeIdx];

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {t.flashcards.title}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t.flashcards.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label={t.flashcards.countLabel}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer"
          >
            {[6, 8, 10, 12].map((n) => (
              <option key={n} value={n}>
                {n} cards
              </option>
            ))}
          </select>

          <select
            aria-label={t.common.explanationLang}
            value={explanationLanguage}
            onChange={(e) => onChangeLanguage(e.target.value as LanguageCode)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer"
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
            onClick={() => {
              setIndex(0);
              setFlipped(false);
              onGenerate(count, explanationLanguage);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {deck ? t.common.regenerate : t.flashcards.generateBtn}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-4 text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading && !deck && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-14 text-center">
          <Loader2 className="h-6 w-6 animate-spin mx-auto text-blue-600 dark:text-blue-400" />
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{t.common.loading}</p>
        </div>
      )}

      {!loading && !deck && !error && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center">
          <Layers className="h-7 w-7 mx-auto text-slate-400" />
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">{t.flashcards.empty}</p>
          <button
            type="button"
            onClick={() => onGenerate(count, explanationLanguage)}
            className="mt-5 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
          >
            {t.flashcards.generateBtn}
          </button>
        </div>
      )}

      {currentCard && (
        <div className="space-y-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              {t.flashcards.cardOf
                .replace('{current}', String(safeIdx + 1))
                .replace('{total}', String(cards.length))}
            </span>
            <span>{currentCard.topic}</span>
          </div>

          <div
            className="perspective-1000 w-full cursor-pointer select-none"
            onClick={() => setFlipped((f) => !f)}
            role="button"
            tabIndex={0}
            aria-label={t.flashcards.clickToFlip}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setFlipped((f) => !f);
              }
            }}
          >
            <div
              className={`relative min-h-[290px] w-full transition-transform duration-500 transform-style-preserve-3d ${
                flipped ? 'rotate-y-180' : ''
              }`}
            >
              {/* Front */}
              <div className="absolute inset-0 backface-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 flex flex-col justify-between">
                <span className="text-xs font-medium text-blue-600 dark:text-blue-400">
                  {t.flashcards.frontLabel}
                </span>
                <p className="text-xl sm:text-2xl font-medium text-slate-900 dark:text-slate-50 leading-snug text-center my-6">
                  {currentCard.front}
                </p>
                <span className="inline-flex items-center justify-center gap-1.5 text-xs text-slate-400 dark:text-slate-500">
                  <RotateCw className="h-3.5 w-3.5" />
                  {t.flashcards.clickToFlip}
                </span>
              </div>

              {/* Back */}
              <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/50 p-8 sm:p-10 flex flex-col justify-between">
                <span className="text-xs font-medium text-blue-700 dark:text-blue-300">
                  {t.flashcards.backLabel}
                </span>
                <p className="text-base sm:text-lg leading-relaxed text-slate-800 dark:text-slate-100 text-center my-6">
                  {currentCard.back}
                </p>
                <span className="inline-flex items-center justify-center gap-1.5 text-xs text-blue-600/70 dark:text-blue-300/70">
                  <RotateCw className="h-3.5 w-3.5" />
                  {t.flashcards.clickToFlip}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              disabled={safeIdx === 0}
              onClick={() => {
                setFlipped(false);
                setIndex((i) => Math.max(0, i - 1));
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
              {t.common.previous}
            </button>

            <button
              type="button"
              disabled={safeIdx >= cards.length - 1}
              onClick={() => {
                setFlipped(false);
                setIndex((i) => Math.min(cards.length - 1, i + 1));
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-40 transition-colors cursor-pointer"
            >
              {t.common.next}
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <p className="text-xs text-slate-400 dark:text-slate-500 text-center">
            {t.aiDisclaimer}
          </p>
        </div>
      )}
    </div>
  );
};
