import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Copy,
  ChevronDown,
  ChevronUp,
  CheckSquare,
  Lock,
} from 'lucide-react';
import type {
  ExamAnswerData,
  ExamSprintPlanRecord,
  LanguageCode,
  QuizAttempt,
} from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import {
  computePlanReadinessPercent,
  getDaysLeftInfo,
} from '../lib/examPlanStore';

interface PreviousPlanSummaryProps {
  t: TranslationDict;
  uiLanguage: LanguageCode;
  plan: ExamSprintPlanRecord;
  quizAttempts: QuizAttempt[];
  onBack: () => void;
  onDuplicateForNewExam: (plan: ExamSprintPlanRecord) => void;
}

function formatDate(isoOrDate: string, lang: LanguageCode): string {
  if (!isoOrDate) return '—';
  const locale = lang === 'hi' ? 'hi-IN' : lang === 'mr' ? 'mr-IN' : 'en-US';
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)
    ? new Date(`${isoOrDate}T00:00:00`)
    : new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return isoOrDate;
  return parsed.toLocaleDateString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function getSavedAnswerForQuestion(
  answers: Record<string, ExamAnswerData>,
  questionId: string
): ExamAnswerData | null {
  const direct = Object.entries(answers).find(([key]) =>
    key.startsWith(`${questionId}::`)
  );
  return direct ? direct[1] : null;
}

export const PreviousPlanSummary: React.FC<PreviousPlanSummaryProps> = ({
  t,
  uiLanguage,
  plan,
  quizAttempts,
  onBack,
  onDuplicateForNewExam,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const clusters = useMemo(() => plan.questions?.clusters ?? [], [plan.questions]);
  const readiness = useMemo(() => computePlanReadinessPercent(plan), [plan]);
  const daysInfo = getDaysLeftInfo(plan.examDate);

  const statusCounts = useMemo(() => {
    let know = 0;
    let shaky = 0;
    let dontKnow = 0;
    let unmarked = 0;
    for (const q of clusters) {
      const s = plan.studyStatus[q.id];
      if (s === 'know') know += 1;
      else if (s === 'shaky') shaky += 1;
      else if (s === 'dont_know') dontKnow += 1;
      else unmarked += 1;
    }
    return { know, shaky, dontKnow, unmarked };
  }, [clusters, plan.studyStatus]);

  // Match quiz attempts related to this plan's units or subject name
  const matchingQuizzes = useMemo(() => {
    const unitSet = new Set(
      (plan.questions?.units ?? []).map((u) => u.trim().toLowerCase()).filter(Boolean)
    );
    const subjLower = plan.subjectName.trim().toLowerCase();

    return quizAttempts.filter((a) => {
      const topicLower = (a.topic || '').trim().toLowerCase();
      if (subjLower && topicLower.includes(subjLower)) return true;
      if (unitSet.has(topicLower)) return true;
      for (const u of unitSet) {
        if (topicLower && (topicLower.includes(u) || u.includes(topicLower))) return true;
      }
      return false;
    });
  }, [plan.questions?.units, plan.subjectName, quizAttempts]);

  // Readiness Ring SVG metrics
  const size = 112;
  const strokeWidth = 9;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(100, readiness.percent));
  const strokeDashoffset = circumference - (pct / 100) * circumference;
  const ringColor =
    pct >= 70
      ? 'text-emerald-500'
      : pct >= 35
      ? 'text-amber-500'
      : 'text-blue-600 dark:text-blue-500';

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline mb-2 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t.myPlans.backToPlans}
          </button>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-50">
            {plan.subjectName.trim() || t.myPlans.untitled}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-2">
            <span>{plan.examDate ? formatDate(plan.examDate, uiLanguage) : 'No date'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {daysInfo.isOver ? 'Exam over' : t.myPlans.completedLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
              <Lock className="h-3 w-3" />
              {t.myPlans.readOnlyLabel}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => onDuplicateForNewExam(plan)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70 transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
        >
          <Copy className="h-3.5 w-3.5" />
          {t.myPlans.duplicateForNewExam}
        </button>
      </header>

      {/* Summary Grid: Readiness Ring + Question Status + Quiz Scores */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Final Readiness */}
        <section className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center gap-5">
          <div className="relative shrink-0" style={{ width: size, height: size }}>
            <svg
              width={size}
              height={size}
              viewBox={`0 0 ${size} ${size}`}
              className="-rotate-90"
              aria-hidden="true"
            >
              <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                strokeWidth={strokeWidth}
                className="stroke-slate-100 dark:stroke-slate-800"
              />
              <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                className={`stroke-current ${ringColor}`}
              />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {pct}%
              </span>
            </div>
          </div>

          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.myPlans.finalReadiness}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {readiness.coveredMarks} / {readiness.totalMarks} marks covered
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {clusters.length} questions ranked
            </p>
          </div>
        </section>

        {/* Confidence Breakdown */}
        <section className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.myPlans.questionStatusSummary}
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="block text-xs text-emerald-700 dark:text-emerald-400">
                {t.examSprint.confKnow}
              </span>
              <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {statusCounts.know}
              </span>
            </div>
            <div>
              <span className="block text-xs text-amber-700 dark:text-amber-400">
                {t.examSprint.confShaky}
              </span>
              <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {statusCounts.shaky}
              </span>
            </div>
            <div>
              <span className="block text-xs text-red-700 dark:text-red-400">
                {t.examSprint.confDontKnow}
              </span>
              <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {statusCounts.dontKnow}
              </span>
            </div>
            <div>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                Unmarked
              </span>
              <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {statusCounts.unmarked}
              </span>
            </div>
          </div>
        </section>

        {/* Quiz Scores */}
        <section className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <CheckSquare className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            {t.myPlans.quizScoresSummary}
          </h2>
          {matchingQuizzes.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {t.myPlans.noMatchingQuizzes}
            </p>
          ) : (
            <ul className="space-y-2 max-h-36 overflow-y-auto pr-1">
              {matchingQuizzes.map((attempt) => (
                <li
                  key={attempt.id}
                  className="flex items-center justify-between gap-2 text-xs border-b last:border-b-0 border-slate-100 dark:border-slate-800 pb-1.5 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {attempt.topic}
                    </p>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500">
                      {formatDate(attempt.createdAt, uiLanguage)}
                    </p>
                  </div>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                    {attempt.score}/{attempt.totalQuestions} ({Math.round(attempt.percentage)}%)
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Saved Questions & Cached Answers (Read-only, zero regeneration) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {t.examSprint.importantQuestions}
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {t.myPlans.savedAnswersNote}
          </span>
        </div>

        {clusters.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No questions were generated for this plan before it ended.
          </div>
        ) : (
          <div className="space-y-3">
            {clusters.map((item) => {
              const status = plan.studyStatus[item.id];
              const savedAnswer = getSavedAnswerForQuestion(plan.answers, item.id);
              const isExpanded = expandedId === item.id;

              return (
                <article
                  key={item.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <p className="text-xs flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400">
                        <span
                          className={
                            item.tag === 'must'
                              ? 'text-red-700 dark:text-red-400 font-semibold'
                              : item.tag === 'should'
                              ? 'text-amber-700 dark:text-amber-400 font-semibold'
                              : 'text-slate-600 dark:text-slate-400 font-medium'
                          }
                        >
                          {item.tag === 'must'
                            ? t.examSprint.tagMust
                            : item.tag === 'should'
                            ? t.examSprint.tagShould
                            : t.examSprint.tagIfTime}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{item.unit}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{item.marks} marks</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            status === 'know'
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : status === 'shaky'
                              ? 'text-amber-700 dark:text-amber-400 font-medium'
                              : status === 'dont_know'
                              ? 'text-red-700 dark:text-red-400 font-medium'
                              : 'text-slate-400 dark:text-slate-500'
                          }
                        >
                          {status === 'know'
                            ? t.examSprint.confKnow
                            : status === 'shaky'
                            ? t.examSprint.confShaky
                            : status === 'dont_know'
                            ? t.examSprint.confDontKnow
                            : 'Unmarked'}
                        </span>
                      </p>
                      <h3 className="text-[15px] font-medium text-slate-900 dark:text-slate-100 leading-snug">
                        {item.question}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {item.evidenceLine}
                      </p>
                    </div>

                    {savedAnswer && (
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : item.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer whitespace-nowrap"
                      >
                        {isExpanded ? 'Hide saved answer' : 'View saved answer'}
                        {isExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>

                  {isExpanded && savedAnswer && (
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {savedAnswer.coverage === 'not_in_notes' ? (
                        <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                          {t.examSprint.notInNotesWarning}
                        </p>
                      ) : (
                        <>
                          {savedAnswer.intro && <p>{savedAnswer.intro}</p>}
                          {savedAnswer.sections.map((sec, idx) => (
                            <div key={idx} className="space-y-1">
                              {sec.heading && (
                                <h4 className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                                  {sec.heading}
                                </h4>
                              )}
                              {sec.content && <p>{sec.content}</p>}
                              {sec.points.length > 0 && (
                                <ul className="list-disc pl-5 space-y-1">
                                  {sec.points.map((pt, pIdx) => (
                                    <li key={pIdx}>{pt}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          ))}
                          {savedAnswer.example && (
                            <p>
                              <strong className="text-slate-900 dark:text-slate-100">
                                {t.examSprint.exampleLabel}:
                              </strong>{' '}
                              {savedAnswer.example}
                            </p>
                          )}
                          {savedAnswer.conclusion && (
                            <p>
                              <strong className="text-slate-900 dark:text-slate-100">
                                {t.examSprint.conclusionLabel}:
                              </strong>{' '}
                              {savedAnswer.conclusion}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
