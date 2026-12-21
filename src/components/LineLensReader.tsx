import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Search,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Quote,
  FileText,
  X,
} from 'lucide-react';
import type {
  ExamAnswerData,
  ImportantQuestionItem,
  LanguageCode,
  LineLensExplanation,
  SavedConcept,
} from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { LANGUAGE_OPTIONS } from '../i18n/translations';
import { parseStudyParagraphs, sentenceHash, splitIntoSentences } from '../lib/text';
import { findQuoteSpan, formatSingleAnswerText } from '../lib/answerFormat';
import { api } from '../lib/api';
import { EmptyMaterialPrompt } from './EmptyMaterialPrompt';
import { LineLensSkeleton } from './Skeletons';

export interface ReaderAnswerItem {
  item: ImportantQuestionItem;
  answer: ExamAnswerData;
}

interface LineLensReaderProps {
  t: TranslationDict;
  hasMaterial: boolean;
  title: string;
  content: string;
  explanationLanguage: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  selectionCounts: Record<string, number>;
  savedConcepts: SavedConcept[];
  onRecordSelection: (sentence: string) => number;
  onSaveConcept: (
    explanation: LineLensExplanation,
    opts: { isUnderstood?: boolean; isDifficult?: boolean }
  ) => void;
  onToggleConceptStatus: (
    id: string,
    updates: { isUnderstood?: boolean; isDifficult?: boolean }
  ) => void;
  onGoToStudySpace: () => void;
  onLoadDemo: () => void;
  // Optional integration for Quick Study Answers tab
  generatedItems?: ReaderAnswerItem[];
  activeAnswerId?: string | null;
  highlightedQuote?: string | null;
  onSelectAnswerId?: (id: string | null) => void;
  onHighlightQuote?: (quote: string | null) => void;
  onBackToAnswers?: () => void;
}

interface ClickableSentenceSpanProps {
  sentence: string;
  selectedSentence: string | null;
  savedConcepts: SavedConcept[];
  onSelect: (sentence: string) => void;
}

const ClickableSentenceSpan: React.FC<ClickableSentenceSpanProps> = ({
  sentence,
  selectedSentence,
  savedConcepts,
  onSelect,
}) => {
  const hash = sentenceHash(sentence);
  const isSelected = Boolean(selectedSentence && sentenceHash(selectedSentence) === hash);
  const saved = savedConcepts.find((c) => sentenceHash(c.originalSentence) === hash);
  const isDifficult = Boolean(saved?.isDifficult && !saved?.isUnderstood);
  const isUnderstood = Boolean(saved?.isUnderstood);

  let cls =
    'rounded px-1 py-0.5 transition-colors cursor-pointer text-left hover:bg-blue-50 dark:hover:bg-blue-950/50 hover:text-slate-950 dark:hover:text-white';
  if (isSelected) {
    cls =
      'rounded px-1 py-0.5 bg-blue-100 dark:bg-blue-900/60 text-blue-950 dark:text-blue-50 ring-1 ring-blue-500/40 cursor-pointer';
  } else if (isDifficult) {
    cls =
      'rounded px-1 py-0.5 bg-amber-50 dark:bg-amber-950/40 underline decoration-amber-500/60 decoration-dashed underline-offset-4 cursor-pointer';
  } else if (isUnderstood) {
    cls =
      'rounded px-1 py-0.5 underline decoration-emerald-500/40 underline-offset-4 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer';
  }

  return (
    <>
      <span
        role="button"
        tabIndex={0}
        onClick={() => onSelect(sentence)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(sentence);
          }
        }}
        className={cls}
      >
        {sentence}
      </span>{' '}
    </>
  );
};

export const LineLensReader: React.FC<LineLensReaderProps> = ({
  t,
  hasMaterial,
  title,
  content,
  explanationLanguage,
  onChangeLanguage,
  selectionCounts,
  savedConcepts,
  onRecordSelection,
  onSaveConcept,
  onToggleConceptStatus,
  onGoToStudySpace,
  onLoadDemo,
  generatedItems = [],
  activeAnswerId = null,
  highlightedQuote = null,
  onSelectAnswerId,
  onHighlightQuote,
  onBackToAnswers,
}) => {
  const [selectedSentence, setSelectedSentence] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<LineLensExplanation | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showOriginalPanel, setShowOriginalPanel] = useState(Boolean(highlightedQuote));

  const markRef = useRef<HTMLElement | null>(null);

  const paragraphs = useMemo(() => parseStudyParagraphs(content), [content]);

  const activeAnswerIndex = useMemo(
    () =>
      activeAnswerId
        ? generatedItems.findIndex((entry) => entry.item.id === activeAnswerId)
        : -1,
    [generatedItems, activeAnswerId]
  );
  const activeAnswerEntry = activeAnswerIndex >= 0 ? generatedItems[activeAnswerIndex] : null;
  const inAnswerMode = Boolean(activeAnswerEntry);

  // Open & scroll to highlighted source quote in the original text whenever clicked
  useEffect(() => {
    if (!highlightedQuote) return;
    setShowOriginalPanel(true);
    const id = window.setTimeout(() => {
      markRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    return () => window.clearTimeout(id);
  }, [highlightedQuote, activeAnswerId]);

  const quoteSpan = useMemo(
    () => (highlightedQuote ? findQuoteSpan(content, highlightedQuote) : null),
    [content, highlightedQuote]
  );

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

  const runLineLens = async (sentence: string, lang: LanguageCode, countSelection: boolean) => {
    setSelectedSentence(sentence);
    setError(null);
    if (countSelection) {
      onRecordSelection(sentence);
    }

    const existing = savedConcepts.find(
      (c) =>
        sentenceHash(c.originalSentence) === sentenceHash(sentence) &&
        c.language === lang
    );
    if (existing) {
      setExplanation(existing.explanation);
      return;
    }

    setLoading(true);
    setExplanation(null);
    try {
      const contextText = activeAnswerEntry
        ? `${formatSingleAnswerText(
            activeAnswerEntry.item.question,
            activeAnswerEntry.item.marks,
            activeAnswerEntry.answer
          )}\n\n---\n\n${content.slice(0, 8000)}`
        : content;
      const result = await api.explainSentence(sentence, contextText, lang);
      // Tag with the active question's topic so difficult sentences group correctly in Confusion Radar
      const taggedResult: LineLensExplanation = activeAnswerEntry?.item.topic
        ? { ...result, topic: activeAnswerEntry.item.topic }
        : result;
      setExplanation(taggedResult);
    } catch (err) {
      setError((err as Error).message || 'Failed to explain sentence.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveWithTopic = (
    exp: LineLensExplanation,
    opts: { isUnderstood?: boolean; isDifficult?: boolean }
  ) => {
    const tagged = activeAnswerEntry?.item.topic
      ? { ...exp, topic: activeAnswerEntry.item.topic }
      : exp;
    onSaveConcept(tagged, opts);
  };

  const handleJumpAnswer = (id: string) => {
    setSelectedSentence(null);
    setExplanation(null);
    setError(null);
    onHighlightQuote?.(null);
    onSelectAnswerId?.(id);
  };

  const handleQuoteClick = (quote: string) => {
    onHighlightQuote?.(quote);
    setShowOriginalPanel(true);
    window.setTimeout(() => {
      markRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  };

  const activeSaved = selectedSentence
    ? savedConcepts.find(
        (c) => sentenceHash(c.originalSentence) === sentenceHash(selectedSentence)
      )
    : undefined;

  const activeSelectionCount = selectedSentence
    ? selectionCounts[sentenceHash(selectedSentence)] || 1
    : 0;

  const renderClickableText = (text: string) => {
    const sentences = splitIntoSentences(text);
    return sentences.map((sentence, idx) => (
      <ClickableSentenceSpan
        key={`${sentenceHash(sentence)}-${idx}`}
        sentence={sentence}
        selectedSentence={selectedSentence}
        savedConcepts={savedConcepts}
        onSelect={(s) => runLineLens(s, explanationLanguage, true)}
      />
    ));
  };

  const renderOriginalTextHighlighted = () => {
    if (!quoteSpan) {
      return (
        <div className="space-y-2">
          {highlightedQuote && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Showing closest passage for: “{highlightedQuote}”
            </p>
          )}
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {content}
          </p>
        </div>
      );
    }

    const before = content.slice(0, quoteSpan.start);
    const match = content.slice(quoteSpan.start, quoteSpan.end);
    const after = content.slice(quoteSpan.end);

    return (
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        {before}
        <mark
          ref={markRef}
          className="rounded bg-amber-200/90 dark:bg-amber-500/35 px-1 py-0.5 text-slate-950 dark:text-amber-50 ring-1 ring-amber-400/70"
        >
          {match}
        </mark>
        {after}
      </p>
    );
  };

  const renderSidePanel = () => (
    <aside
      className={`${
        inAnswerMode ? 'lg:col-span-4' : 'lg:col-span-5'
      } rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 lg:sticky lg:top-20 max-h-[75vh] overflow-y-auto`}
    >
      {!selectedSentence && (
        <div className="py-12 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
            <Search className="h-5 w-5" />
          </div>
          <p className="mt-4 text-sm font-medium text-slate-900 dark:text-slate-100">
            LineLens
          </p>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
            {t.linelens.instruction}
          </p>
        </div>
      )}

      {selectedSentence && (
        <div className="space-y-5">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t.linelens.originalSentence}
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-950/70 rounded-lg p-3.5 border border-slate-100 dark:border-slate-800">
              {selectedSentence}
            </p>
            {activeSelectionCount >= 2 && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                {t.linelens.repeatSignal.replace('{count}', String(activeSelectionCount))}
              </p>
            )}
          </div>

          {loading && <LineLensSkeleton />}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <p>{error}</p>
                <button
                  type="button"
                  onClick={() => runLineLens(selectedSentence, explanationLanguage, false)}
                  className="font-semibold underline cursor-pointer"
                >
                  {t.common.retry}
                </button>
              </div>
            </div>
          )}

          {explanation && !loading && (
            <>
              <div className="space-y-4 text-sm">
                <div>
                  <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                    {t.linelens.simpleExplanation}
                  </h3>
                  <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-200">
                    {explanation.simpleExplanation}
                  </p>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {t.linelens.analogy}
                  </h3>
                  <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
                    {explanation.analogy}
                  </p>
                </div>

                {explanation.technicalTerms.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {t.linelens.technicalTerms}
                    </h3>
                    <dl className="mt-2 space-y-2">
                      {explanation.technicalTerms.map((term, i) => (
                        <div
                          key={i}
                          className="rounded-lg bg-slate-50 dark:bg-slate-950/60 px-3 py-2 border border-slate-100 dark:border-slate-800"
                        >
                          <dt className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {term.term}
                          </dt>
                          <dd className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                            {term.meaning}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}

                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {t.linelens.whyItMatters}
                  </h3>
                  <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
                    {explanation.whyItMatters}
                  </p>
                </div>

                <div className="rounded-lg border border-blue-100 dark:border-blue-900/50 bg-blue-50/50 dark:bg-blue-950/30 p-3.5">
                  <h3 className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                    {t.linelens.exampleQuestion}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                    {explanation.exampleQuestion}
                  </p>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!activeSaved) {
                      handleSaveWithTopic(explanation, {});
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    activeSaved
                      ? 'border-blue-500/40 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {activeSaved ? (
                    <BookmarkCheck className="h-3.5 w-3.5" />
                  ) : (
                    <Bookmark className="h-3.5 w-3.5" />
                  )}
                  {activeSaved ? t.common.saved : t.linelens.saveConcept}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (activeSaved) {
                      onToggleConceptStatus(activeSaved.id, {
                        isUnderstood: !activeSaved.isUnderstood,
                        isDifficult: !activeSaved.isUnderstood
                          ? false
                          : activeSaved.isDifficult,
                      });
                    } else {
                      handleSaveWithTopic(explanation, {
                        isUnderstood: true,
                        isDifficult: false,
                      });
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    activeSaved?.isUnderstood
                      ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {activeSaved?.isUnderstood
                    ? t.linelens.understood
                    : t.linelens.markUnderstood}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (activeSaved) {
                      onToggleConceptStatus(activeSaved.id, {
                        isDifficult: !activeSaved.isDifficult,
                        isUnderstood: !activeSaved.isDifficult
                          ? false
                          : activeSaved.isUnderstood,
                      });
                    } else {
                      handleSaveWithTopic(explanation, {
                        isDifficult: true,
                        isUnderstood: false,
                      });
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    activeSaved?.isDifficult && !activeSaved?.isUnderstood
                      ? 'border-amber-500/50 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {activeSaved?.isDifficult && !activeSaved?.isUnderstood
                    ? t.linelens.inDifficult
                    : t.linelens.addDifficult}
                </button>
              </div>

              <p className="text-[11px] text-slate-400 dark:text-slate-500 pt-1">
                {t.aiDisclaimer}
              </p>
            </>
          )}
        </div>
      )}
    </aside>
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          {inAnswerMode && onBackToAnswers && (
            <button
              type="button"
              onClick={() => {
                onSelectAnswerId?.(null);
                onHighlightQuote?.(null);
                onBackToAnswers();
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline mb-2 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {t.answersTab.backToAnswers}
            </button>
          )}
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {t.linelens.title}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {inAnswerMode
              ? t.examSprint.clickSentenceHint
              : t.linelens.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {inAnswerMode && (
            <button
              type="button"
              onClick={() => setShowOriginalPanel((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                showOriginalPanel
                  ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              {t.answersTab.originalTextBtn}
            </button>
          )}

          {generatedItems.length > 0 && !inAnswerMode && (
            <button
              type="button"
              onClick={() => handleJumpAnswer(generatedItems[0].item.id)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
            >
              {t.answersTab.allQuestionsSidebar} ({generatedItems.length})
            </button>
          )}

          <select
            id="linelens-lang-select"
            aria-label={t.common.explanationLang}
            value={explanationLanguage}
            onChange={(e) => {
              const nextLang = e.target.value as LanguageCode;
              onChangeLanguage(nextLang);
              if (selectedSentence) {
                runLineLens(selectedSentence, nextLang, false);
              }
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40 cursor-pointer"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.native} ({opt.label})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Answer Mode Layout: Left Question Sidebar + Center Clickable Answer + Right LineLens Panel */}
      {inAnswerMode && activeAnswerEntry ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Sidebar listing all generated questions */}
            <nav
              aria-label={t.answersTab.allQuestionsSidebar}
              className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5 max-h-[75vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between px-2 py-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {t.answersTab.allQuestionsSidebar}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onSelectAnswerId?.(null);
                    onHighlightQuote?.(null);
                    setSelectedSentence(null);
                  }}
                  className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Source text
                </button>
              </div>
              {generatedItems.map((entry, idx) => {
                const active = entry.item.id === activeAnswerEntry.item.id;
                return (
                  <button
                    key={entry.item.id}
                    type="button"
                    onClick={() => handleJumpAnswer(entry.item.id)}
                    className={`w-full text-left rounded-lg px-2.5 py-2 transition-colors cursor-pointer space-y-0.5 ${
                      active
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-100 border border-blue-200 dark:border-blue-900/70'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300 border border-transparent'
                    }`}
                  >
                    <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      Q{idx + 1} · {entry.item.marks}m · {entry.item.topic}
                    </p>
                    <p className="text-xs font-medium line-clamp-2 leading-snug">
                      {entry.item.question}
                    </p>
                  </button>
                );
              })}
            </nav>

            {/* Center Answer Reader */}
            <article className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5 max-h-[75vh] overflow-y-auto">
              {/* Prev / Next Navigation for "Study all answers" */}
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {activeAnswerIndex + 1} / {generatedItems.length} · {activeAnswerEntry.item.marks} marks
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={activeAnswerIndex <= 0}
                    onClick={() => handleJumpAnswer(generatedItems[activeAnswerIndex - 1].item.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    {t.common.previous}
                  </button>
                  <button
                    type="button"
                    disabled={activeAnswerIndex >= generatedItems.length - 1}
                    onClick={() => handleJumpAnswer(generatedItems[activeAnswerIndex + 1].item.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    {t.common.next}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-xs text-blue-600 dark:text-blue-400 font-medium">
                  {activeAnswerEntry.item.topic}
                </p>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50 leading-snug">
                  {activeAnswerEntry.item.question}
                </h2>
              </div>

              {activeAnswerEntry.answer.coverage === 'not_in_notes' ? (
                <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-sm text-amber-900 dark:text-amber-200">
                  {t.answersTab.notInTextWarning}
                </div>
              ) : (
                <div className="space-y-4 text-[15px] leading-[1.85] text-slate-700 dark:text-slate-300">
                  {activeAnswerEntry.answer.intro && (
                    <div className="space-y-2">
                      <p>{renderClickableText(activeAnswerEntry.answer.intro)}</p>
                      {activeAnswerEntry.answer.sourceQuote && (
                        <button
                          type="button"
                          onClick={() => handleQuoteClick(activeAnswerEntry.answer.sourceQuote)}
                          title={t.answersTab.sourceQuoteHint}
                          className="flex items-start gap-1.5 text-left text-xs italic text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 pl-3 border-l-2 border-slate-200 dark:border-slate-700 hover:border-blue-400 transition-colors cursor-pointer"
                        >
                          <Quote className="h-3 w-3 shrink-0 mt-0.5" />
                          <span>“{activeAnswerEntry.answer.sourceQuote}”</span>
                        </button>
                      )}
                    </div>
                  )}

                  {activeAnswerEntry.answer.sections.map((sec, idx) => (
                    <section
                      key={idx}
                      className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800"
                    >
                      {sec.heading && (
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {sec.heading}
                        </h3>
                      )}
                      {sec.content && <p>{renderClickableText(sec.content)}</p>}
                      {sec.points.length > 0 && (
                        <ul className="list-disc pl-5 space-y-1.5">
                          {sec.points.map((pt, pIdx) => (
                            <li key={pIdx}>{renderClickableText(pt)}</li>
                          ))}
                        </ul>
                      )}
                      {sec.sourceQuote && (
                        <button
                          type="button"
                          onClick={() => handleQuoteClick(sec.sourceQuote)}
                          title={t.answersTab.sourceQuoteHint}
                          className="flex items-start gap-1.5 text-left text-xs italic text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 pl-3 border-l-2 border-slate-200 dark:border-slate-700 hover:border-blue-400 transition-colors cursor-pointer"
                        >
                          <Quote className="h-3 w-3 shrink-0 mt-0.5" />
                          <span>“{sec.sourceQuote}”</span>
                        </button>
                      )}
                    </section>
                  ))}

                  {activeAnswerEntry.answer.example && (
                    <section className="rounded-lg border border-blue-100 dark:border-blue-900/50 bg-blue-50/40 dark:bg-blue-950/25 p-3.5 space-y-1 text-sm">
                      <h3 className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                        {t.examSprint.exampleLabel}
                      </h3>
                      <p>{renderClickableText(activeAnswerEntry.answer.example)}</p>
                    </section>
                  )}

                  {activeAnswerEntry.answer.conclusion && (
                    <section className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1">
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {t.examSprint.conclusionLabel}
                      </h3>
                      <p>{renderClickableText(activeAnswerEntry.answer.conclusion)}</p>
                    </section>
                  )}
                </div>
              )}
            </article>

            {/* Right LineLens Explanation Side Panel */}
            {renderSidePanel()}
          </div>

          {/* Original Text Drawer with Highlighted Source Quote */}
          {showOriginalPanel && (
            <section className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <FileText className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  {t.answersTab.originalTextBtn}
                  {title && (
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                      · {title}
                    </span>
                  )}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowOriginalPanel(false)}
                  aria-label={t.common.close}
                  className="rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto pr-2">
                {renderOriginalTextHighlighted()}
              </div>
            </section>
          )}
        </div>
      ) : (
        /* Standard Source-Text LineLens Reader (unchanged) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <article className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-5 max-h-[75vh] overflow-y-auto">
            {title && (
              <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-50 border-b border-slate-100 dark:border-slate-800 pb-4">
                {title}
              </h2>
            )}

            <div className="space-y-4">
              {paragraphs.map((p) =>
                p.heading ? (
                  <h3
                    key={p.id}
                    className="text-base font-semibold text-slate-900 dark:text-slate-100 pt-2"
                  >
                    {p.sentences[0]}
                  </h3>
                ) : (
                  <p
                    key={p.id}
                    className="text-[15px] leading-[1.85] text-slate-700 dark:text-slate-300"
                  >
                    {p.sentences.map((sentence, sIdx) => (
                      <ClickableSentenceSpan
                        key={`${p.id}-${sIdx}`}
                        sentence={sentence}
                        selectedSentence={selectedSentence}
                        savedConcepts={savedConcepts}
                        onSelect={(s) => runLineLens(s, explanationLanguage, true)}
                      />
                    ))}
                  </p>
                )
              )}
            </div>
          </article>

          {renderSidePanel()}
        </div>
      )}
    </div>
  );
};
