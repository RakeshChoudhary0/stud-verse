import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Loader2,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  RefreshCw,
  Sparkles,
  Quote,
  ListChecks,
} from 'lucide-react';
import type {
  LanguageCode,
  QuizAttempt,
  QuizData,
  QuizDifficulty,
  QuizRunMode,
  StudyTopicItem,
} from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { LANGUAGE_OPTIONS } from '../i18n/translations';
import { EmptyMaterialPrompt } from './EmptyMaterialPrompt';
import { ConfirmModal } from './ConfirmModal';
import { QuizSkeleton } from './Skeletons';
import { computeTopicBreakdown, getWrongTopicsFromAttempt } from '../lib/topics';

export interface TopicQuizProgress {
  completed: number;
  total: number;
  label: string;
}

interface QuizModuleProps {
  t: TranslationDict;
  hasMaterial: boolean;
  explanationLanguage: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  topics: StudyTopicItem[];
  topicsLoading: boolean;
  topicsError: string | null;
  onExtractTopics: (lang: LanguageCode) => void;
  activeQuiz: QuizData | null;
  activeAttempt: QuizAttempt | null;
  loading: boolean;
  quizProgress: TopicQuizProgress | null;
  error: string | null;
  onGenerateQuiz: (difficulty: QuizDifficulty, count: number, lang: LanguageCode) => void;
  onGenerateTopicQuiz: (opts: {
    selectedTopics: StudyTopicItem[];
    questionsPerTopic: 5 | 10 | 15;
    difficulty: QuizDifficulty;
    runMode: QuizRunMode;
    lang: LanguageCode;
  }) => void;
  onRetryWrongTopics: (attempt: QuizAttempt, wrongTopicNames: string[]) => void;
  onSubmitQuiz: (quiz: QuizData, answers: Record<string, number>) => void;
  onClearActiveQuiz: () => void;
  onRetryAttempt: (quiz: QuizData) => void;
  onGoToStudySpace: () => void;
  onLoadDemo: () => void;
}

export const QuizModule: React.FC<QuizModuleProps> = ({
  t,
  hasMaterial,
  explanationLanguage,
  onChangeLanguage,
  topics,
  topicsLoading,
  topicsError,
  onExtractTopics,
  activeQuiz,
  activeAttempt,
  loading,
  quizProgress,
  error,
  onGenerateQuiz,
  onGenerateTopicQuiz,
  onRetryWrongTopics,
  onSubmitQuiz,
  onClearActiveQuiz,
  onRetryAttempt,
  onGoToStudySpace,
  onLoadDemo,
}) => {
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('mixed');
  const [count, setCount] = useState<number>(5);
  const [questionsPerTopic, setQuestionsPerTopic] = useState<5 | 10 | 15>(5);
  const [runMode, setRunMode] = useState<QuizRunMode>('mixed');
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reviewIncorrectOnly, setReviewIncorrectOnly] = useState(false);

  // Sync selected topics when a new list of topics arrives
  useEffect(() => {
    if (topics.length > 0) {
      setSelectedTopicIds((prev) => {
        const valid = prev.filter((id) => topics.some((tp) => tp.id === id));
        return valid.length > 0 ? valid : topics.map((tp) => tp.id);
      });
    } else {
      setSelectedTopicIds([]);
    }
  }, [topics]);

  const orderedTopicNames = useMemo(() => {
    if (!activeQuiz) return [];
    if (activeQuiz.topicOrder && activeQuiz.topicOrder.length > 0) {
      return activeQuiz.topicOrder;
    }
    const seen: string[] = [];
    for (const q of activeQuiz.questions) {
      const name = q.topic || activeQuiz.topic;
      if (name && !seen.includes(name)) seen.push(name);
    }
    return seen;
  }, [activeQuiz]);

  if (!hasMaterial && !activeAttempt && !activeQuiz && !loading && !error) {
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

  if (loading && !activeQuiz && !activeAttempt) {
    const pct =
      quizProgress && quizProgress.total > 0
        ? Math.min(100, Math.round((quizProgress.completed / quizProgress.total) * 100))
        : null;
    return (
      <div className="space-y-4">
        {quizProgress ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-3 text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600 dark:text-blue-400" />
                {quizProgress.label}
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {quizProgress.completed}/{quizProgress.total}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
                style={{ width: `${pct ?? 10}%` }}
              />
            </div>
          </div>
        ) : (
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.common.loading}
          </p>
        )}
        <QuizSkeleton />
      </div>
    );
  }

  // RESULTS VIEW
  if (activeAttempt) {
    const questions = activeAttempt.quizData.questions;
    const filteredQuestions = reviewIncorrectOnly
      ? questions.filter((q) => activeAttempt.userAnswers[q.id] !== q.correctIndex)
      : questions;

    const topicRows = computeTopicBreakdown(activeAttempt);
    const wrongTopics = getWrongTopicsFromAttempt(activeAttempt);
    const incorrectCount = activeAttempt.totalQuestions - activeAttempt.score;
    const perfMessage =
      activeAttempt.percentage >= 80
        ? t.quiz.strongPerf
        : activeAttempt.percentage >= 50
        ? t.quiz.steadyPerf
        : t.quiz.reviewPerf;

    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
          <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
            {t.quiz.resultsTitle}
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {activeAttempt.quizData.title}
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 max-w-2xl">
            {perfMessage}
          </p>

          <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-4 border-t border-slate-100 dark:border-slate-800 pt-6">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.quiz.scoreLabel}</p>
              <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {activeAttempt.score}/{activeAttempt.totalQuestions}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.quiz.percentageLabel}</p>
              <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                {Math.round(activeAttempt.percentage)}%
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.quiz.correctLabel}</p>
              <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {activeAttempt.score}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.quiz.incorrectLabel}</p>
              <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-red-600 dark:text-red-400">
                {incorrectCount}
              </p>
            </div>
          </div>

          {/* Per-topic breakdown bars */}
          {topicRows.length > 0 && (
            <div className="mt-6 pt-6 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Score by topic
              </h2>
              <div className="space-y-3">
                {topicRows.map((row) => {
                  const strong = row.status === 'Strong';
                  return (
                    <div key={row.topic} className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {row.topic}
                        </span>
                        <span className="flex items-center gap-2 font-mono tabular-nums">
                          <span className="text-slate-600 dark:text-slate-300">
                            {row.correct}/{row.total} ({row.percentage}%)
                          </span>
                          <span
                            className={`font-sans font-semibold ${
                              strong
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {row.status}
                          </span>
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            strong
                              ? 'bg-emerald-500'
                              : row.percentage >= 40
                              ? 'bg-amber-500'
                              : 'bg-red-500'
                          }`}
                          style={{ width: `${row.percentage}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            {wrongTopics.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setAnswers({});
                  setCurrentIdx(0);
                  setReviewIncorrectOnly(false);
                  onRetryWrongTopics(activeAttempt, wrongTopics);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-amber-600 text-white hover:bg-amber-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retry only my wrong topics ({wrongTopics.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setAnswers({});
                setCurrentIdx(0);
                setReviewIncorrectOnly(false);
                onRetryAttempt(activeAttempt.quizData);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {t.quiz.retryQuiz}
            </button>
            <button
              type="button"
              onClick={() => setReviewIncorrectOnly((v) => !v)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              {reviewIncorrectOnly ? t.quiz.showAll : t.quiz.reviewIncorrect}
            </button>
            <button
              type="button"
              onClick={() => {
                setReviewIncorrectOnly(false);
                onClearActiveQuiz();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t.quiz.generateAnother}
            </button>
            <button
              type="button"
              onClick={onGoToStudySpace}
              className="px-4 py-2 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              {t.quiz.returnStudySpace}
            </button>
          </div>
        </div>

        <div className="space-y-4">
          {filteredQuestions.map((q) => {
            const originalIndex = questions.findIndex((item) => item.id === q.id);
            const selected = activeAttempt.userAnswers[q.id];
            const isCorrect = selected === q.correctIndex;
            return (
              <div
                key={q.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums">Q{originalIndex + 1}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-medium text-blue-600 dark:text-blue-400">{q.topic}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="capitalize">{q.difficulty}</span>
                    </p>
                    <h3 className="mt-1.5 text-base font-medium text-slate-900 dark:text-slate-100">
                      {q.question}
                    </h3>
                  </div>
                  <div className="shrink-0">
                    {isCorrect ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-4 w-4" />
                        {t.quiz.correctLabel}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400">
                        <XCircle className="h-4 w-4" />
                        {t.quiz.incorrectLabel}
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {q.options.map((opt, idx) => {
                    const isAnswer = idx === q.correctIndex;
                    const isUserChoice = idx === selected;
                    let cls =
                      'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300';
                    if (isAnswer) {
                      cls =
                        'border-emerald-500/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-100';
                    } else if (isUserChoice && !isCorrect) {
                      cls =
                        'border-red-400/70 bg-red-50/70 dark:bg-red-950/30 text-red-900 dark:text-red-100';
                    }
                    return (
                      <div key={idx} className={`rounded-lg border px-3.5 py-2.5 text-sm ${cls}`}>
                        <span className="font-mono text-xs mr-2 opacity-70">
                          {String.fromCharCode(65 + idx)}.
                        </span>
                        {opt}
                        {isAnswer && (
                          <span className="block mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                            {t.quiz.correctAnswer}
                          </span>
                        )}
                        {isUserChoice && !isAnswer && (
                          <span className="block mt-1 text-xs font-medium text-red-700 dark:text-red-300">
                            {t.quiz.yourAnswer}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {selected === undefined && (
                  <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">
                    {t.quiz.notAnswered}
                  </p>
                )}

                <div className="mt-4 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 p-3.5 space-y-2 text-sm text-slate-700 dark:text-slate-300">
                  <p>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {t.quiz.explanationLabel}:{' '}
                    </span>
                    {q.explanation}
                  </p>
                  {q.sourceQuote && (
                    <p className="flex items-start gap-1.5 text-xs text-slate-500 dark:text-slate-400 italic border-l-2 border-blue-400/70 pl-2.5">
                      <Quote className="h-3 w-3 shrink-0 mt-0.5 not-italic text-blue-500" />
                      <span>“{q.sourceQuote}”</span>
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">{t.aiDisclaimer}</p>
      </div>
    );
  }

  // INTERACTIVE QUIZ ATTEMPT VIEW
  if (activeQuiz) {
    const total = activeQuiz.questions.length;
    const safeIdx = Math.min(currentIdx, total - 1);
    const question = activeQuiz.questions[safeIdx];
    const answeredCount = Object.keys(answers).length;
    const progressPct = Math.round((answeredCount / total) * 100);
    const isByTopicMode = activeQuiz.runMode === 'by_topic' && orderedTopicNames.length > 1;
    const currentTopicIdx = Math.max(
      0,
      orderedTopicNames.indexOf(question.topic || activeQuiz.topic)
    );

    const jumpToTopic = (topicName: string) => {
      const targetIdx = activeQuiz.questions.findIndex((q) => (q.topic || activeQuiz.topic) === topicName);
      if (targetIdx >= 0) setCurrentIdx(targetIdx);
    };

    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t.quiz.questionProgress}{' '}
              <span className="font-mono tabular-nums">
                {safeIdx + 1} {t.quiz.of} {total}
              </span>
              <span aria-hidden="true"> · </span>
              <span className="capitalize">{activeQuiz.difficulty}</span>
              {isByTopicMode && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>
                    Topic {currentTopicIdx + 1} of {orderedTopicNames.length}
                  </span>
                </>
              )}
            </p>
            <h1 className="mt-0.5 text-xl font-semibold text-slate-900 dark:text-slate-50">
              {activeQuiz.title}
            </h1>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
            {answeredCount}/{total} {t.quiz.answered}
          </span>
        </div>

        {/* Topic switcher strip for "One topic at a time" mode */}
        {isByTopicMode && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            {orderedTopicNames.map((topicName, idx) => {
              const topicQs = activeQuiz.questions.filter(
                (q) => (q.topic || activeQuiz.topic) === topicName
              );
              const doneCount = topicQs.filter((q) => answers[q.id] !== undefined).length;
              const isCurrentTopic = (question.topic || activeQuiz.topic) === topicName;
              return (
                <button
                  key={topicName}
                  type="button"
                  onClick={() => jumpToTopic(topicName)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    isCurrentTopic
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>
                    {idx + 1}. {topicName}
                  </span>
                  <span className="font-mono tabular-nums opacity-75">
                    ({doneCount}/{topicQs.length})
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Progress Bar */}
        <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Question Card */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
          <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
            {question.topic}
          </p>
          <h2 className="mt-2 text-lg sm:text-xl font-medium text-slate-900 dark:text-slate-100 leading-snug">
            {question.question}
          </h2>

          <div className="mt-6 space-y-3">
            {question.options.map((opt, idx) => {
              const selected = answers[question.id] === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setAnswers((prev) => ({ ...prev, [question.id]: idx }))}
                  className={`w-full text-left rounded-lg border px-4 py-3.5 text-sm transition-colors cursor-pointer flex items-start gap-3 ${
                    selected
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-100'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span
                    className={`font-mono text-xs h-6 w-6 rounded-md flex items-center justify-center shrink-0 mt-0.5 ${
                      selected
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {String.fromCharCode(65 + idx)}
                  </span>
                  <span className="leading-relaxed">{opt}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 pt-5 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={safeIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4" />
              {t.common.previous}
            </button>

            <div className="flex items-center gap-2.5">
              {safeIdx < total - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => Math.min(total - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  {t.common.next}
                  <ArrowRight className="h-4 w-4" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="px-5 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                {t.quiz.submitBtn}
              </button>
            </div>
          </div>
        </div>

        {/* Question Navigator */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {activeQuiz.questions.map((q, idx) => {
              const isCurrent = idx === safeIdx;
              const isAnswered = answers[q.id] !== undefined;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setCurrentIdx(idx)}
                  className={`h-9 w-9 rounded-lg text-xs font-mono tabular-nums font-medium border transition-colors cursor-pointer ${
                    isCurrent
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : isAnswered
                      ? 'border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-3">
            <span>
              {t.quiz.answered}: <strong className="tabular-nums">{answeredCount}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {t.quiz.unanswered}: <strong className="tabular-nums">{total - answeredCount}</strong>
            </span>
          </div>
        </div>

        <ConfirmModal
          open={confirmOpen}
          title={t.quiz.confirmSubmitTitle}
          description={t.quiz.confirmSubmitDesc
            .replace('{answered}', String(answeredCount))
            .replace('{total}', String(total))}
          confirmLabel={t.quiz.confirmSubmitBtn}
          cancelLabel={t.common.cancel}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={() => {
            setConfirmOpen(false);
            onSubmitQuiz(activeQuiz, answers);
          }}
        />
      </div>
    );
  }

  // SETUP VIEW
  const difficultyOptions: Array<{ value: QuizDifficulty; label: string }> = [
    { value: 'easy', label: t.quiz.easy },
    { value: 'medium', label: t.quiz.medium },
    { value: 'hard', label: t.quiz.hard },
    { value: 'mixed', label: t.quiz.mixed },
  ];

  const allSelected = topics.length > 0 && selectedTopicIds.length === topics.length;
  const selectedTopics = topics.filter((tp) => selectedTopicIds.includes(tp.id));
  const useTopicMode = selectedTopics.length > 0;

  const toggleTopic = (id: string) => {
    setSelectedTopicIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    setSelectedTopicIds(allSelected ? [] : topics.map((tp) => tp.id));
  };

  const handleStart = () => {
    setAnswers({});
    setCurrentIdx(0);
    if (useTopicMode) {
      onGenerateTopicQuiz({
        selectedTopics,
        questionsPerTopic,
        difficulty,
        runMode,
        lang: explanationLanguage,
      });
    } else {
      onGenerateQuiz(difficulty, count, explanationLanguage);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {t.quiz.setupTitle}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t.quiz.setupSubtitle}
          </p>
        </div>

        {/* Topic-wise MCQ selection */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <ListChecks className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Topics &amp; Sections
              </h2>
              {topics.length > 0 && (
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  ({selectedTopicIds.length}/{topics.length} selected)
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {topics.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {allSelected ? 'Clear all' : 'Select all'}
                </button>
              )}
              <button
                type="button"
                disabled={topicsLoading}
                onClick={() => onExtractTopics(explanationLanguage)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                {topicsLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {topics.length > 0 ? 'Refresh topics' : 'Extract topics'}
              </button>
            </div>
          </div>

          {topicsError && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              <span>{topicsError}</span>
              <button
                type="button"
                onClick={() => onExtractTopics(explanationLanguage)}
                className="font-semibold underline cursor-pointer shrink-0"
              >
                {t.common.retry}
              </button>
            </div>
          )}

          {topics.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Click <strong>Extract topics</strong> to split your material by headings or theme so
              you can generate topic-wise MCQs. Or generate directly from the whole material below.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
              {topics.map((topic) => {
                const checked = selectedTopicIds.includes(topic.id);
                return (
                  <label
                    key={topic.id}
                    className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-colors ${
                      checked
                        ? 'border-blue-500/70 bg-blue-50/70 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTopic(topic.id)}
                      className="mt-0.5 accent-blue-600 cursor-pointer shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                        {topic.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                        {topic.description}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {/* Difficulty */}
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
            {t.quiz.difficultyLabel}
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {difficultyOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDifficulty(opt.value)}
                className={`px-3 py-2.5 text-sm font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  difficulty === opt.value
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Count & Run Mode & Language */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {useTopicMode ? (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                Questions per topic
              </label>
              <div className="grid grid-cols-3 gap-2">
                {([5, 10, 15] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setQuestionsPerTopic(n)}
                    className={`py-2.5 text-sm font-mono font-medium rounded-lg border transition-colors cursor-pointer ${
                      questionsPerTopic === n
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Total: {selectedTopics.length * questionsPerTopic} MCQs across {selectedTopics.length}{' '}
                {selectedTopics.length === 1 ? 'topic' : 'topics'}
              </p>
            </div>
          ) : (
            <div>
              <label
                htmlFor="quiz-question-count"
                className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300 mb-2"
              >
                <span>{t.quiz.countLabel}</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {count}
                </span>
              </label>
              <input
                id="quiz-question-count"
                type="range"
                min={5}
                max={12}
                step={1}
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="w-full accent-blue-600 cursor-pointer"
              />
              <div className="flex justify-between text-[11px] font-mono text-slate-400 mt-1">
                <span>5</span>
                <span>8</span>
                <span>12</span>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="quiz-lang-select"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2"
            >
              {t.common.explanationLang}
            </label>
            <select
              id="quiz-lang-select"
              value={explanationLanguage}
              onChange={(e) => onChangeLanguage(e.target.value as LanguageCode)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40 cursor-pointer"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.native} ({opt.label})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Quiz run mode when multiple topics selected */}
        {useTopicMode && selectedTopics.length > 1 && (
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
              Quiz order
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRunMode('by_topic')}
                className={`px-3.5 py-2.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer text-left ${
                  runMode === 'by_topic'
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                One topic at a time
              </button>
              <button
                type="button"
                onClick={() => setRunMode('mixed')}
                className={`px-3.5 py-2.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer text-left ${
                  runMode === 'mixed'
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                All selected topics mixed
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3.5 text-sm text-red-700 dark:text-red-300">
            <div className="flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={handleStart}
              className="text-xs font-semibold underline cursor-pointer shrink-0 self-start sm:self-center pl-6 sm:pl-0"
            >
              {t.common.retry}
            </button>
          </div>
        )}

        <button
          type="button"
          disabled={loading}
          onClick={handleStart}
          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 transition-colors cursor-pointer"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          {loading
            ? t.common.loading
            : useTopicMode
            ? `Generate ${selectedTopics.length * questionsPerTopic} Topic MCQs`
            : t.quiz.generateBtn}
        </button>

        <p className="text-xs text-slate-500 dark:text-slate-400">{t.aiDisclaimer}</p>
      </div>
    </div>
  );
};
