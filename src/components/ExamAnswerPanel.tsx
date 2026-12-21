import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  AlertTriangle,
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Loader2,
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
          'rounded px-0.5 py-0.5 transition-colors cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-950/50 hover:text-slate-950 dark:hover:text-white';
        if (isSelected) {
          cls =
            'rounded px-0.5 py-0.5 bg-blue-100 dark:bg-blue-900/60 text-blue-950 dark:text-blue-50 ring-1 ring-blue-500/40 cursor-pointer';
        } else if (isDifficult) {
          cls =
            'rounded px-0.5 py-0.5 bg-amber-50 dark:bg-amber-950/40 underline decoration-amber-500/60 decoration-dashed underline-offset-4 cursor-pointer';
        } else if (isUnderstood) {
          cls =
            'rounded px-0.5 py-0.5 underline decoration-emerald-500/40 underline-offset-4 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer';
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
            </span>{' '}
          </React.Fragment>
        );
      })}
    </>
  );
};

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
}) => {
  const [copied, setCopied] = useState(false);

  // LineLens side panel state
  const [selectedSentence, setSelectedSentence] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<LineLensExplanation | null>(null);
  const [lensLoading, setLensLoading] = useState(false);
  const [lensError, setLensError] = useState<string | null>(null);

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
    setSelectedSentence(sentence);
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
      const contextText = [
        answer ? formatAnswerAsPlainText(answer) : '',
        notes.slice(0, 8000),
      ]
        .filter(Boolean)
        .join('\n\n---\n\n');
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
        'border-emerald-500/50 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300',
    },
    {
      value: 'shaky',
      label: t.examSprint.confShaky,
      activeClass:
        'border-amber-500/50 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300',
    },
    {
      value: 'dont_know',
      label: t.examSprint.confDontKnow,
      activeClass:
        'border-red-500/50 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300',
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
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {t.examSprint.backToQuestions}
        </button>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400">
              <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                {question.marks} marks
              </span>
              <span aria-hidden="true">·</span>
              <span>{question.unit}</span>
              <span aria-hidden="true">·</span>
              <span>{formatLabel}</span>
            </p>
            <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-50 leading-snug">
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
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer"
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
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Write it yourself
              </button>
            )}

            <button
              type="button"
              disabled={loading || !answer || answer.coverage === 'not_in_notes'}
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? t.common.copied : t.examSprint.copyAnswer}
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => onRegenerate(explanationLanguage)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {t.common.regenerate}
            </button>
          </div>
        </div>
        {scoreTrail && (
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Practice scores: <span className="font-semibold text-slate-800 dark:text-slate-200">{scoreTrail}</span>
          </p>
        )}
      </header>

      {/* Confidence Tracker Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-400 mr-1">
            {t.examSprint.markAsLabel}
          </span>
          {confidenceOptions.map((opt) => {
            const active = confidence === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onSetConfidence(opt.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? opt.activeClass
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t.examSprint.clickSentenceHint}
        </p>
      </div>

      {/* Main Reading Panel + LineLens Side Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <article className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
          {loading && <AnswerPanelSkeleton />}

          {error && !loading && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-4 text-sm text-red-700 dark:text-red-300">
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
            <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-6 space-y-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1.5">
                  <h2 className="text-base font-semibold text-amber-900 dark:text-amber-200">
                    {t.examSprint.notInNotesWarning}
                  </h2>
                  <p className="text-sm text-amber-800/90 dark:text-amber-300/90">
                    No answer was generated so nothing unsupported is invented.
                  </p>
                </div>
              </div>
              {answer.missingParts.length > 0 && (
                <div className="pt-2 border-t border-amber-200/80 dark:border-amber-900/60">
                  <p className="text-xs font-semibold text-amber-900 dark:text-amber-200 mb-1.5">
                    {t.examSprint.missingPartsLabel}
                  </p>
                  <ul className="list-disc list-inside space-y-1 text-xs text-amber-800 dark:text-amber-300">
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
                <div className="rounded-lg border border-amber-300/80 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-1.5">
                  <p className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>{t.examSprint.partlyCoveredLabel}</span>
                  </p>
                  {answer.missingParts.length > 0 && (
                    <div className="text-xs text-amber-800 dark:text-amber-300 pl-6">
                      <span className="font-medium">{t.examSprint.missingPartsLabel}: </span>
                      {answer.missingParts.join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {/* Intro / 2-line definition */}
              {answer.intro && (
                <section className="space-y-2.5">
                  <p className="text-[15px] leading-[1.85] text-slate-800 dark:text-slate-200">
                    <ClickableText
                      text={answer.intro}
                      selectedSentence={selectedSentence}
                      savedConcepts={savedConcepts}
                      onSelect={(s) => runLineLens(s, explanationLanguage, true)}
                    />
                  </p>
                  {answer.sourceQuote && (
                    <p className="flex items-start gap-1.5 text-xs italic text-slate-500 dark:text-slate-400 pl-3 border-l-2 border-slate-200 dark:border-slate-700">
                      <Quote className="h-3 w-3 shrink-0 mt-0.5 text-slate-400" />
                      <span>
                        <span className="not-italic font-medium text-slate-600 dark:text-slate-300">
                          {t.examSprint.sourceQuoteLabel}:{' '}
                        </span>
                        “{answer.sourceQuote}”
                      </span>
                    </p>
                  )}
                </section>
              )}

              {/* Headed Sections */}
              {answer.sections.map((section, idx) => (
                <section
                  key={idx}
                  className="space-y-2.5 pt-4 border-t border-slate-100 dark:border-slate-800"
                >
                  {section.heading && (
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {section.heading}
                    </h2>
                  )}

                  {section.content && (
                    <p className="text-[15px] leading-[1.85] text-slate-700 dark:text-slate-300">
                      <ClickableText
                        text={section.content}
                        selectedSentence={selectedSentence}
                        savedConcepts={savedConcepts}
                        onSelect={(s) => runLineLens(s, explanationLanguage, true)}
                      />
                    </p>
                  )}

                  {section.points.length > 0 && (
                    <ul className="space-y-2 pl-5 list-disc marker:text-blue-500/80 text-[15px] leading-[1.8] text-slate-700 dark:text-slate-300">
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
                    <p className="flex items-start gap-1.5 text-xs italic text-slate-500 dark:text-slate-400 pl-3 border-l-2 border-slate-200 dark:border-slate-700 mt-1">
                      <Quote className="h-3 w-3 shrink-0 mt-0.5 text-slate-400" />
                      <span>
                        <span className="not-italic font-medium text-slate-600 dark:text-slate-300">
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
                <section className="space-y-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t.examSprint.diagramLabel}
                  </h2>
                  <pre className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-4 text-xs sm:text-[13px] leading-relaxed font-mono text-slate-800 dark:text-slate-200 overflow-x-auto whitespace-pre-wrap">
                    {answer.diagramText}
                  </pre>
                </section>
              )}

              {/* Small comparison/summary table */}
              {answer.table && answer.table.headers.length > 0 && (
                <section className="space-y-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                  {answer.table.caption && (
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {answer.table.caption}
                    </h2>
                  )}
                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead className="bg-slate-50 dark:bg-slate-950/70">
                        <tr>
                          {answer.table.headers.map((h, i) => (
                            <th
                              key={i}
                              className="px-3.5 py-2.5 font-semibold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-700"
                            >
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {answer.table.rows.map((row, rIdx) => (
                          <tr key={rIdx}>
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="px-3.5 py-2.5 text-slate-700 dark:text-slate-300 align-top"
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
                <section className="rounded-lg border border-blue-100 dark:border-blue-900/50 bg-blue-50/40 dark:bg-blue-950/25 p-4 space-y-1.5">
                  <h2 className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                    {t.examSprint.exampleLabel}
                  </h2>
                  <p className="text-sm leading-[1.8] text-slate-800 dark:text-slate-200">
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
                <section className="space-y-1.5 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t.examSprint.conclusionLabel}
                  </h2>
                  <p className="text-[15px] leading-[1.85] text-slate-700 dark:text-slate-300">
                    <ClickableText
                      text={answer.conclusion}
                      selectedSentence={selectedSentence}
                      savedConcepts={savedConcepts}
                      onSelect={(s) => runLineLens(s, explanationLanguage, true)}
                    />
                  </p>
                </section>
              )}

              <p className="text-[11px] text-slate-400 dark:text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                Built strictly from your uploaded Notes. {t.aiDisclaimer}
              </p>
            </div>
          )}
        </article>

        {/* LineLens Side Panel */}
        <aside className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 lg:sticky lg:top-20 max-h-[78vh] overflow-y-auto">
          {!selectedSentence && (
            <div className="py-12 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
                <Search className="h-5 w-5" />
              </div>
              <p className="mt-4 text-sm font-medium text-slate-900 dark:text-slate-100">
                LineLens
              </p>
              <p className="mt-1.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                {t.examSprint.clickSentenceHint}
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
                    {t.linelens.repeatSignal.replace(
                      '{count}',
                      String(activeSelectionCount)
                    )}
                  </p>
                )}
              </div>

              {lensLoading && <LineLensSkeleton />}

              {lensError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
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
                        if (!activeSaved) onSaveConcept(explanation, {});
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
                          onSaveConcept(explanation, {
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
                          onSaveConcept(explanation, {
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
                </>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
