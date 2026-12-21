import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AlertTriangle,
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  RefreshCw,
  Search,
  Quote,
} from 'lucide-react';
import type {
  ExamAnswerConfidence,
  ExamAnswerData,
  ExamQuestionCluster,
  LanguageCode,
  LineLensExplanation,
  SavedConcept,
} from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { LANGUAGE_OPTIONS } from '../i18n/translations';
import { sentenceHash, splitIntoSentences } from '../lib/text';
import { api } from '../lib/api';
import { getCachedLineLensFallback } from '../data/sampleExam';
import { AnswerPanelSkeleton, LineLensSkeleton } from './Skeletons';

function formatAnswerAsPlainText(answer: ExamAnswerData): string {
  const lines: string[] = [];
  lines.push(`${answer.question} (${answer.marks} marks)`);
  lines.push('');

  if (answer.intro) {
    lines.push(answer.intro);
    lines.push('');
  }

  for (const sec of answer.sections) {
    if (sec.heading) lines.push(sec.heading);
    if (sec.content) lines.push(sec.content);
    for (const pt of sec.points) {
      lines.push(`• ${pt}`);
    }
    lines.push('');
  }

  if (answer.diagramText) {
    lines.push('Diagram:');
    lines.push(answer.diagramText);
    lines.push('');
  }

  if (answer.table && answer.table.headers.length > 0) {
    if (answer.table.caption) lines.push(answer.table.caption);
    lines.push(answer.table.headers.join(' | '));
    for (const row of answer.table.rows) {
      lines.push(row.join(' | '));
    }
    lines.push('');
  }

  if (answer.example) {
    lines.push(`Example: ${answer.example}`);
    lines.push('');
  }

  if (answer.conclusion) {
    lines.push(`Conclusion: ${answer.conclusion}`);
  }

  return lines.join('\n').trim();
}

interface ClickableTextProps {
  text: string;
  selectedSentence: string | null;
  savedConcepts: SavedConcept[];
  onSelect: (sentence: string) => void;
}

const ClickableText: React.FC<ClickableTextProps> = ({
  text,
  selectedSentence,
  savedConcepts,
  onSelect,
}) => {
  const sentences = useMemo(() => splitIntoSentences(text), [text]);

  return (
    <>
      {sentences.map((sentence, idx) => {
        const hash = sentenceHash(sentence);
        const isSelected = Boolean(
          selectedSentence && sentenceHash(selectedSentence) === hash
        );
        const saved = savedConcepts.find(
          (c) => sentenceHash(c.originalSentence) === hash
        );
        const isDifficult = Boolean(saved?.isDifficult && !saved?.isUnderstood);
        const isUnderstood = Boolean(saved?.isUnderstood);

        let cls =
          'rounded px-0.5 py-0.5 transition-colors cursor-pointer hover:bg-[#87CEFA]/25 hover:text-[#0F172A]';
        if (isSelected) {
          cls =
            'sentence-sweep rounded px-0.5 py-0.5 text-[#0F172A] cursor-pointer';
        } else if (isDifficult) {
          cls =
            'rounded px-0.5 py-0.5 bg-[#87CEFA]/18 underline decoration-[#00BFFF] decoration-2 underline-offset-4 cursor-pointer';
        } else if (isUnderstood) {
          cls =
            'rounded px-0.5 py-0.5 underline decoration-[#40E0D0]/60 underline-offset-4 hover:bg-[#87CEFA]/25 cursor-pointer';
        }

        return (
          <React.Fragment key={`${hash}-${idx}`}>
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
              {isDifficult ? (
                <span
                  aria-label="Saved as difficult"
                  title="Saved as difficult"
                  className="bookmark-ribbon ml-1.5 inline-block align-middle"
                />
              ) : null}
            </span>{' '}
          </React.Fragment>
        );
      })}
    </>
  );
};

export interface AnswerRailQuestion {
  id: string;
  question: string;
  marks: number;
  unit?: string;
  hasAnswer?: boolean;
}

interface ExamAnswerPanelProps {
  t: TranslationDict;
  question: ExamQuestionCluster;
  notes: string;
  answer: ExamAnswerData | null;
  loading: boolean;
  error: string | null;
  confidence?: ExamAnswerConfidence;
  explanationLanguage: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  onRegenerate: (lang: LanguageCode) => void;
  onSetConfidence: (status: ExamAnswerConfidence) => void;
  onBack: () => void;
  onOpenPractice?: () => void;
  scoreTrail?: string;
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
  externalLineLens?: boolean;
  selectedSentenceExternal?: string | null;
  onSelectSentenceExternal?: (sentence: string, contextText: string, topic: string) => void;
  questionList?: AnswerRailQuestion[];
  onSelectQuestionById?: (id: string) => void;
  onPrevQuestion?: () => void;
  onNextQuestion?: () => void;
  hasPrevQuestion?: boolean;
  hasNextQuestion?: boolean;
  onOpenInLearning?: () => void;
}

export const ExamAnswerPanel: React.FC<ExamAnswerPanelProps> = ({
  t,
  question,
  notes,
  answer,
  loading,
  error,
  confidence,
  explanationLanguage,
  onChangeLanguage,
  onRegenerate,
  onSetConfidence,
  onBack,
  onOpenPractice,
  scoreTrail,
  selectionCounts,
  savedConcepts,
  onRecordSelection,
  onSaveConcept,
  onToggleConceptStatus,
  externalLineLens = false,
  selectedSentenceExternal,
  onSelectSentenceExternal,
  questionList,
  onSelectQuestionById,
  onPrevQuestion,
  onNextQuestion,
  hasPrevQuestion = false,
  hasNextQuestion = false,
  onOpenInLearning,
}) => {
  const [copied, setCopied] = useState(false);

  // LineLens side panel state (used only when externalLineLens is false)
  const [localSelectedSentence, setLocalSelectedSentence] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<LineLensExplanation | null>(null);
  const [lensLoading, setLensLoading] = useState(false);
  const [lensError, setLensError] = useState<string | null>(null);

  const selectedSentence = externalLineLens
    ? selectedSentenceExternal ?? null
    : localSelectedSentence;

  const handleCopy = async () => {
    if (!answer || answer.coverage === 'not_in_notes') return;
    try {
      await navigator.clipboard.writeText(formatAnswerAsPlainText(answer));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const runLineLens = async (
    sentence: string,
    lang: LanguageCode,
    countSelection: boolean
  ) => {
    const contextText = [
      answer ? formatAnswerAsPlainText(answer) : '',
      notes.slice(0, 8000),
    ]
      .filter(Boolean)
      .join('\n\n---\n\n');

    if (externalLineLens && onSelectSentenceExternal) {
      if (countSelection) {
        onRecordSelection(sentence);
      }
      onSelectSentenceExternal(sentence, contextText, question.unit || '');
      return;
    }

    setLocalSelectedSentence(sentence);
    setLensError(null);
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

    setLensLoading(true);
    setExplanation(null);
    try {
      const res = await api.explainSentence(sentence, contextText, lang);
      setExplanation(res);
    } catch (err) {
      // Demo-safe fallback for cached sample Cybersecurity sentences if AI is down or rate-limited
      const isSampleContext =
        question.id.startsWith('ec-') && /cia triad|confidentiality|integrity|availability/i.test(notes);
      const fallback = isSampleContext && lang === 'en' ? getCachedLineLensFallback(sentence) : null;
      if (fallback) {
        setExplanation(fallback);
      } else {
        setLensError((err as Error).message || 'Could not explain this sentence. Please tap Retry.');
      }
    } finally {
      setLensLoading(false);
    }
  };

  const activeSaved = selectedSentence
    ? savedConcepts.find(
        (c) => sentenceHash(c.originalSentence) === sentenceHash(selectedSentence)
      )
    : undefined;

  const activeSelectionCount = selectedSentence
    ? selectionCounts[sentenceHash(selectedSentence)] || 1
    : 0;

  const confidenceOptions: Array<{
    value: ExamAnswerConfidence;
    label: string;
    activeClass: string;
  }> = [
    {
      value: 'know',
      label: t.examSprint.confKnow,
      activeClass:
        'border-emerald-500/50 bg-emerald-50 text-emerald-700',
    },
    {
      value: 'shaky',
      label: t.examSprint.confShaky,
      activeClass:
        'border-amber-500/50 bg-amber-50 text-amber-700',
    },
    {
      value: 'dont_know',
      label: t.examSprint.confDontKnow,
      activeClass:
        'border-red-500/50 bg-red-50 text-red-700',
    },
  ];

  const formatLabel =
    question.marks <= 2
      ? '2-line definition'
      : question.marks <= 5
      ? 'Structured points + example'
      : 'Long answer with sections & conclusion';

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0369a1] hover:underline cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t.examSprint.backToQuestions}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenInLearning ? (
              <button
                type="button"
                onClick={onOpenInLearning}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#87CEFA] bg-[#87CEFA]/20 px-2.5 py-1 text-xs font-semibold text-[#0F172A] hover:bg-[#87CEFA]/35 transition-colors cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="h-3.5 w-3.5 text-[#0369a1]" />
                Open in Learning
              </button>
            ) : null}

            {(onPrevQuestion || onNextQuestion) ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!hasPrevQuestion}
                  onClick={onPrevQuestion}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs font-medium text-[#0F172A] hover:bg-[#F7FAFC] disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Previous answer
                </button>
                <button
                  type="button"
                  disabled={!hasNextQuestion}
                  onClick={onNextQuestion}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs font-medium text-[#0F172A] hover:bg-[#F7FAFC] disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Next answer
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs flex flex-wrap items-center gap-2 text-slate-500">
              <span className="font-mono tabular-nums font-medium text-slate-800">
                {question.marks} marks
              </span>
              <span aria-hidden="true">·</span>
              <span>{question.unit}</span>
              <span aria-hidden="true">·</span>
              <span>{formatLabel}</span>
            </p>
            <h1 className="text-xl sm:text-2xl font-semibold text-[#0F172A] leading-snug">
              {question.question}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              aria-label={t.common.explanationLang}
              value={explanationLanguage}
              onChange={(e) => {
                const nextLang = e.target.value as LanguageCode;
                onChangeLanguage(nextLang);
                onRegenerate(nextLang);
                if (selectedSentence) {
                  runLineLens(selectedSentence, nextLang, false);
                }
              }}
              className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-slate-800 cursor-pointer"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.native}
                </option>
              ))}
            </select>

            {onOpenPractice && (
              <button
                type="button"
                onClick={onOpenPractice}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#00BFFF] text-[#0F172A] hover:bg-[#00a6e0] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Write it yourself
              </button>
            )}

            <button
              type="button"
              disabled={loading || !answer || answer.coverage === 'not_in_notes'}
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E2E8F0] bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? t.common.copied : t.examSprint.copyAnswer}
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => onRegenerate(explanationLanguage)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E2E8F0] bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {t.common.regenerate}
            </button>
          </div>
        </div>
        {scoreTrail && (
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            Practice scores: <span className="font-semibold text-slate-800">{scoreTrail}</span>
          </p>
        )}
      </header>

      {/* Confidence Tracker Bar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-600 mr-1">
            {t.examSprint.markAsLabel}
          </span>
          {confidenceOptions.map((opt) => {
            const active = confidence === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onSetConfidence(opt.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${ active ? opt.activeClass : 'border-[#E2E8F0] text-slate-700 hover:bg-slate-100' }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <p className="text-xs text-slate-500">
          {t.examSprint.clickSentenceHint}
        </p>
      </div>

      {/* Main Reading Panel (+ optional left question rail, + internal LineLens side panel when not external) */}
      <div
        className={`grid grid-cols-1 gap-5 items-start ${
          externalLineLens
            ? questionList && questionList.length > 1
              ? 'lg:grid-cols-[220px_minmax(0,1fr)]'
              : ''
            : 'lg:grid-cols-12 gap-6'
        }`}
      >
        {externalLineLens && questionList && questionList.length > 1 ? (
          <nav
            aria-label="Generated answers list"
            className="rounded-xl border border-[#E2E8F0] bg-white p-2.5 lg:sticky lg:top-4 max-h-[72vh] overflow-y-auto"
          >
            <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              Questions ({questionList.length})
            </p>
            <ul className="space-y-1">
              {questionList.map((item, idx) => {
                const isActive = item.id === question.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onSelectQuestionById?.(item.id)}
                      className={`flex w-full items-start gap-2 rounded-lg border px-2 py-2 text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'border-[#87CEFA] bg-[#87CEFA]/20 text-[#0F172A]'
                          : 'border-transparent hover:bg-[#F7FAFC] text-slate-700'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full font-mono text-[9.5px] font-semibold ${
                          isActive
                            ? 'bg-[#00BFFF] text-[#0F172A]'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 block text-[11.5px] font-medium leading-snug">
                          {item.question}
                        </span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-400">
                          <span className="font-mono tabular-nums">{item.marks}m</span>
                          {item.hasAnswer ? (
                            <>
                              <span>·</span>
                              <span className="text-[#0f766e]">Ready</span>
                            </>
                          ) : null}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        ) : null}

        <article
          key={question.id}
          className={`${
            externalLineLens ? '' : 'lg:col-span-7'
          } book-page page-turn-enter p-6 sm:p-10 space-y-6 overflow-hidden`}
        >
          {/* Thin top reading-progress / page-position bar */}
          {questionList && questionList.length > 0 ? (
            (() => {
              const currentIdx = Math.max(
                0,
                questionList.findIndex((item) => item.id === question.id)
              );
              const pct = Math.round(((currentIdx + 1) / questionList.length) * 100);
              return (
                <div className="absolute inset-x-0 top-0 h-[2px] bg-[#E2E8F0]">
                  <div
                    className="h-full bg-[#40E0D0] transition-[width] duration-300 ease-out"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              );
            })()
          ) : null}

          {loading && <AnswerPanelSkeleton />}

          {error && !loading && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <p>{error}</p>
                <button
                  type="button"
                  onClick={() => onRegenerate(explanationLanguage)}
                  className="text-xs font-semibold underline cursor-pointer"
                >
                  {t.common.retry}
                </button>
              </div>
            </div>
          )}

          {answer && !loading && answer.coverage === 'not_in_notes' && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-6 space-y-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1.5">
                  <h2 className="text-base font-semibold text-amber-900">
                    {t.examSprint.notInNotesWarning}
                  </h2>
                  <p className="text-sm text-amber-800/90">
                    No answer was generated so nothing unsupported is invented.
                  </p>
                </div>
              </div>
              {answer.missingParts.length > 0 && (
                <div className="pt-2 border-t border-amber-200/80">
                  <p className="text-xs font-semibold text-amber-900 mb-1.5">
                    {t.examSprint.missingPartsLabel}
                  </p>
                  <ul className="list-disc list-inside space-y-1 text-xs text-amber-800">
                    {answer.missingParts.map((part, i) => (
                      <li key={i}>{part}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {answer && !loading && answer.coverage !== 'not_in_notes' && (
            <div className="space-y-6">
              {/* Partly covered warning */}
              {answer.coverage === 'partly_covered' && (
                <div className="rounded-lg border border-amber-300/80 bg-amber-50/70 p-4 space-y-1.5">
                  <p className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                    <span>{t.examSprint.partlyCoveredLabel}</span>
                  </p>
                  {answer.missingParts.length > 0 && (
                    <div className="text-xs text-amber-800 pl-6">
                      <span className="font-medium">{t.examSprint.missingPartsLabel}: </span>
                      {answer.missingParts.join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {/* Intro / 2-line definition (book serif prose + restrained drop cap) */}
              {answer.intro && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[12px] uppercase tracking-[0.12em] text-slate-400">
                      Answer · {answer.marks} marks
                    </span>
                  </div>
                  <p className="book-prose book-dropcap">
                    <ClickableText
                      text={answer.intro}
                      selectedSentence={selectedSentence}
                      savedConcepts={savedConcepts}
                      onSelect={(s) => runLineLens(s, explanationLanguage, true)}
                    />
                  </p>
                  {answer.sourceQuote && (
                    <p className="flex items-start gap-1.5 text-[12px] italic text-slate-500 pl-3 border-l-2 border-[#E2E8F0] max-w-[68ch]">
                      <Quote className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" strokeWidth={1.75} />
                      <span>
                        <span className="not-italic font-medium text-slate-600">
                          {t.examSprint.sourceQuoteLabel}:{' '}
                        </span>
                        “{answer.sourceQuote}”
                      </span>
                    </p>
                  )}
                </section>
              )}

              {/* Headed Sections (mono chapter label + serif title + thin rule) */}
              {answer.sections.map((section, idx) => (
                <section
                  key={idx}
                  className="space-y-3 pt-5"
                >
                  {section.heading && (
                    <div className="space-y-1.5">
                      <span className="block font-mono text-[12px] uppercase tracking-[0.12em] text-slate-400">
                        Section {idx + 1}
                      </span>
                      <h2 className="font-serif-reading text-[22px] font-semibold leading-snug text-[#0F172A]">
                        {section.heading}
                      </h2>
                      <div className="book-chapter-rule" aria-hidden="true" />
                    </div>
                  )}

                  {section.content && (
                    <p className="book-prose">
                      <ClickableText
                        text={section.content}
                        selectedSentence={selectedSentence}
                        savedConcepts={savedConcepts}
                        onSelect={(s) => runLineLens(s, explanationLanguage, true)}
                      />
                    </p>
                  )}

                  {section.points.length > 0 && (
                    <ul className="book-prose space-y-2.5 pl-6 list-disc marker:text-slate-400">
                      {section.points.map((pt, pIdx) => (
                        <li key={pIdx}>
                          <ClickableText
                            text={pt}
                            selectedSentence={selectedSentence}
                            savedConcepts={savedConcepts}
                            onSelect={(s) => runLineLens(s, explanationLanguage, true)}
                          />
                        </li>
                      ))}
                    </ul>
                  )}

                  {section.sourceQuote && (
                    <p className="flex items-start gap-1.5 text-[12px] italic text-slate-500 pl-3 border-l-2 border-[#E2E8F0] mt-1 max-w-[68ch]">
                      <Quote className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" strokeWidth={1.75} />
                      <span>
                        <span className="not-italic font-medium text-slate-600">
                          {t.examSprint.sourceQuoteLabel}:{' '}
                        </span>
                        “{section.sourceQuote}”
                      </span>
                    </p>
                  )}
                </section>
              ))}

              {/* Diagram described in text */}
              {answer.diagramText && (
                <section className="space-y-2 pt-4 border-t border-slate-100">
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    {t.examSprint.diagramLabel}
                  </h2>
                  <pre className="rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] p-4 text-xs sm:text-[13px] leading-relaxed font-mono text-slate-800 overflow-x-auto whitespace-pre-wrap">
                    {answer.diagramText}
                  </pre>
                </section>
              )}

              {/* Small comparison/summary table */}
              {answer.table && answer.table.headers.length > 0 && (
                <section className="space-y-2 pt-4 border-t border-slate-100">
                  {answer.table.caption && (
                    <h2 className="text-sm font-semibold text-[#0F172A]">
                      {answer.table.caption}
                    </h2>
                  )}
                  <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead className="bg-[#F7FAFC]">
                        <tr>
                          {answer.table.headers.map((h, i) => (
                            <th
                              key={i}
                              className="px-3.5 py-2.5 font-semibold text-[#0F172A] border-b border-[#E2E8F0]"
                            >
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]">
                        {answer.table.rows.map((row, rIdx) => (
                          <tr key={rIdx}>
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="px-3.5 py-2.5 text-slate-700 align-top"
                              >
                                <ClickableText
                                  text={cell}
                                  selectedSentence={selectedSentence}
                                  savedConcepts={savedConcepts}
                                  onSelect={(s) => runLineLens(s, explanationLanguage, true)}
                                />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* Example */}
              {answer.example && (
                <section className="rounded-lg border border-[#87CEFA] bg-[#87CEFA]/20 p-4 space-y-1.5">
                  <h2 className="text-xs font-semibold text-[#0369a1]">
                    {t.examSprint.exampleLabel}
                  </h2>
                  <p className="text-sm leading-[1.8] text-slate-800">
                    <ClickableText
                      text={answer.example}
                      selectedSentence={selectedSentence}
                      savedConcepts={savedConcepts}
                      onSelect={(s) => runLineLens(s, explanationLanguage, true)}
                    />
                  </p>
                </section>
              )}

              {/* Conclusion */}
              {answer.conclusion && (
                <section className="space-y-1.5 pt-4 border-t border-slate-100">
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    {t.examSprint.conclusionLabel}
                  </h2>
                  <p className="text-[15px] leading-[1.85] text-slate-700">
                    <ClickableText
                      text={answer.conclusion}
                      selectedSentence={selectedSentence}
                      savedConcepts={savedConcepts}
                      onSelect={(s) => runLineLens(s, explanationLanguage, true)}
                    />
                  </p>
                </section>
              )}

              <p className="text-[11px] text-slate-400 pt-2 border-t border-slate-100">
                Built strictly from your uploaded Notes. {t.aiDisclaimer}
              </p>

              {(onPrevQuestion || onNextQuestion) ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-[#E2E8F0]">
                  <button
                    type="button"
                    disabled={!hasPrevQuestion}
                    onClick={onPrevQuestion}
                    className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#E2E8F0] bg-white px-3 py-1.5 text-[12px] font-medium text-[#0F172A] hover:bg-[#F7FAFC] disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
                    Previous answer
                  </button>
                  {questionList && questionList.length > 0 ? (
                    <span className="font-mono text-[12px] tabular-nums text-slate-500">
                      Page {Math.max(1, questionList.findIndex((i) => i.id === question.id) + 1)} of {questionList.length}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    disabled={!hasNextQuestion}
                    onClick={onNextQuestion}
                    className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#00BFFF] px-3 py-1.5 text-[12px] font-semibold text-[#0F172A] hover:bg-[#00aee8] disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    Next answer
                    <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </article>

        {/* Internal LineLens Side Panel (hidden when external right panel handles Line Tutor) */}
        {!externalLineLens ? (
        <aside className="lg:col-span-5 rounded-xl border border-[#E2E8F0] bg-white p-6 lg:sticky lg:top-20 max-h-[78vh] overflow-y-auto">
          {!selectedSentence && (
            <div className="py-12 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#87CEFA]/20 text-[#0369a1]">
                <Search className="h-5 w-5" />
              </div>
              <p className="mt-4 text-sm font-medium text-[#0F172A]">
                LineLens
              </p>
              <p className="mt-1.5 text-xs sm:text-sm text-slate-500 max-w-xs mx-auto">
                {t.examSprint.clickSentenceHint}
              </p>
            </div>
          )}

          {selectedSentence && (
            <div className="space-y-5">
              <div>
                <p className="text-xs font-medium text-slate-500">
                  {t.linelens.originalSentence}
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#0F172A] bg-[#F7FAFC] rounded-lg p-3.5 border border-slate-100">
                  {selectedSentence}
                </p>
                {activeSelectionCount >= 2 && (
                  <p className="mt-2 text-xs text-amber-700">
                    {t.linelens.repeatSignal.replace(
                      '{count}',
                      String(activeSelectionCount)
                    )}
                  </p>
                )}
              </div>

              {lensLoading && <LineLensSkeleton />}

              {lensError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <p>{lensError}</p>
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

              {explanation && !lensLoading && (
                <>
                  <div className="space-y-4 text-sm">
                    <div>
                      <h3 className="text-xs font-semibold text-[#0369a1]">
                        {t.linelens.simpleExplanation}
                      </h3>
                      <p className="mt-1 leading-relaxed text-slate-700">
                        {explanation.simpleExplanation}
                      </p>
                    </div>

                    <div>
                      <h3 className="text-xs font-semibold text-[#0F172A]">
                        {t.linelens.analogy}
                      </h3>
                      <p className="mt-1 leading-relaxed text-slate-600">
                        {explanation.analogy}
                      </p>
                    </div>

                    {explanation.technicalTerms.length > 0 && (
                      <div>
                        <h3 className="text-xs font-semibold text-[#0F172A]">
                          {t.linelens.technicalTerms}
                        </h3>
                        <dl className="mt-2 space-y-2">
                          {explanation.technicalTerms.map((term, i) => (
                            <div
                              key={i}
                              className="rounded-lg bg-[#F7FAFC] px-3 py-2 border border-slate-100"
                            >
                              <dt className="text-xs font-semibold text-[#0F172A]">
                                {term.term}
                              </dt>
                              <dd className="text-xs text-slate-600 mt-0.5">
                                {term.meaning}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    )}

                    <div>
                      <h3 className="text-xs font-semibold text-[#0F172A]">
                        {t.linelens.whyItMatters}
                      </h3>
                      <p className="mt-1 leading-relaxed text-slate-600">
                        {explanation.whyItMatters}
                      </p>
                    </div>

                    <div className="rounded-lg border border-[#87CEFA] bg-[#87CEFA]/20 p-3.5">
                      <h3 className="text-xs font-semibold text-[#0369a1]">
                        {t.linelens.exampleQuestion}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-700">
                        {explanation.exampleQuestion}
                      </p>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-100 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!activeSaved) onSaveConcept(explanation, {});
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${ activeSaved ? 'border-[#00BFFF] bg-[#87CEFA]/20 text-[#0369a1]' : 'border-[#E2E8F0] text-slate-700 hover:bg-slate-100' }`}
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
                          onSaveConcept(explanation, {
                            isUnderstood: true,
                            isDifficult: false,
                          });
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${ activeSaved?.isUnderstood ? 'border-emerald-500/40 bg-emerald-50 text-emerald-700' : 'border-[#E2E8F0] text-slate-700 hover:bg-slate-100' }`}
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
                          onSaveConcept(explanation, {
                            isDifficult: true,
                            isUnderstood: false,
                          });
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${ activeSaved?.isDifficult && !activeSaved?.isUnderstood ? 'border-amber-500/50 bg-amber-50 text-amber-700' : 'border-[#E2E8F0] text-slate-700 hover:bg-slate-100' }`}
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {activeSaved?.isDifficult && !activeSaved?.isUnderstood
                        ? t.linelens.inDifficult
                        : t.linelens.addDifficult}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </aside>
        ) : null}
      </div>
    </div>
  );
};
