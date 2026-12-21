import React from 'react';
import { PenLine, CheckSquare, Loader2 } from 'lucide-react';
import type {
  ExamAnswerConfidence,
  ExamQuestionCluster,
} from '../types/study';
import type {
  ExamReadinessSummary,
  UnitReadinessColor,
} from '../lib/examPlan';
import type { TranslationDict } from '../i18n/translations';

interface ReadinessOverviewProps {
  t: TranslationDict;
  readiness: ExamReadinessSummary;
  confidenceMap: Record<string, ExamAnswerConfidence>;
  practicingUnit?: string | null;
  onPracticeUnit?: (unit: string, mustDoQuestions: ExamQuestionCluster[]) => void;
  onOpenQuestion?: (question: ExamQuestionCluster) => void;
}

const COLOR_STYLES: Record<
  UnitReadinessColor,
  { dot: string; text: string; bar: string; border: string; label: string }
> = {
  green: {
    dot: 'bg-emerald-500',
    text: 'text-emerald-700 dark:text-emerald-400',
    bar: 'bg-emerald-500',
    border: 'border-emerald-200 dark:border-emerald-900/60',
    label: 'Ready',
  },
  amber: {
    dot: 'bg-amber-500',
    text: 'text-amber-700 dark:text-amber-400',
    bar: 'bg-amber-500',
    border: 'border-amber-200 dark:border-amber-900/60',
    label: 'In progress',
  },
  red: {
    dot: 'bg-red-500',
    text: 'text-red-700 dark:text-red-400',
    bar: 'bg-red-500',
    border: 'border-red-200 dark:border-red-900/60',
    label: 'Needs focus',
  },
};

export const ReadinessOverview: React.FC<ReadinessOverviewProps> = ({
  t,
  readiness,
  confidenceMap,
  practicingUnit,
  onPracticeUnit,
  onOpenQuestion,
}) => {
  if (!readiness.hasExamData) return null;

  const size = 128;
  const strokeWidth = 10;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(100, readiness.readinessPercent));
  const strokeDashoffset = circumference - (pct / 100) * circumference;

  const ringColor =
    pct >= 70
      ? 'text-emerald-500'
      : pct >= 35
      ? 'text-amber-500'
      : 'text-blue-600 dark:text-blue-500';

  const getConfText = (qId: string) => {
    const c = confidenceMap[qId];
    if (c === 'know') return { label: t.examSprint.confKnow, cls: 'text-emerald-700 dark:text-emerald-400' };
    if (c === 'shaky') return { label: t.examSprint.confShaky, cls: 'text-amber-700 dark:text-amber-400' };
    if (c === 'dont_know') return { label: t.examSprint.confDontKnow, cls: 'text-red-700 dark:text-red-400' };
    return null;
  };

  return (
    <div className="space-y-6">
      {/* Top Row: Readiness Ring + Today's Focus */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Readiness Ring */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex items-center gap-6">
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
                className={`stroke-current transition-all duration-500 ${ringColor}`}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {pct}%
              </span>
            </div>
          </div>

          <div className="space-y-1.5 min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.examSprint.expectedMarksCovered.replace('{pct}', String(pct))}
            </h2>
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {readiness.coveredMarks} / {readiness.totalMarks} marks marked {t.examSprint.confKnow}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
              {t.examSprint.combinedSignalNote}
            </p>
          </div>
        </section>

        {/* Today's Focus — next 3 questions from Shaky + Don't know + Must do */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.examSprint.todaysFocusTitle}
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {t.examSprint.todaysFocusSubtitle}
            </span>
          </div>

          {readiness.todaysFocus.length === 0 ? (
            <p className="text-sm text-emerald-700 dark:text-emerald-400 py-4">
              {t.examSprint.allMarkedKnow}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {readiness.todaysFocus.map((q) => {
                const conf = getConfText(q.id);
                return (
                  <li
                    key={q.id}
                    className="py-3 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs flex flex-wrap items-center gap-1.5 text-slate-500 dark:text-slate-400">
                        {q.tag === 'must' && (
                          <>
                            <span className="text-red-700 dark:text-red-400 font-semibold">
                              {t.examSprint.tagMust}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{q.unit}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{q.marks}m</span>
                        {conf && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={`font-medium ${conf.cls}`}>{conf.label}</span>
                          </>
                        )}
                      </p>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug line-clamp-2">
                        {q.question}
                      </p>
                    </div>

                    {onOpenQuestion && (
                      <button
                        type="button"
                        onClick={() => onOpenQuestion(q)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-900/60 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                      >
                        <PenLine className="h-3.5 w-3.5" />
                        {t.examSprint.writeAnswer}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Units colour-coded green / amber / red */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.examSprint.unitReadinessTitle}
          </h2>
          <p className="text-xs flex items-center gap-3 text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Ready
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              In progress
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-red-500" />
              Needs focus
            </span>
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {readiness.units.map((u) => {
            const st = COLOR_STYLES[u.color];
            const isPracticing = practicingUnit === u.unit;
            return (
              <div
                key={u.unit}
                className={`rounded-lg border ${st.border} bg-slate-50/40 dark:bg-slate-950/40 p-4 space-y-3`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${st.dot}`} />
                      <span className="truncate">{u.unit}</span>
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5 font-mono tabular-nums">
                      <span className={`font-sans font-medium ${st.text}`}>{st.label}</span>
                      <span aria-hidden="true">·</span>
                      <span>{u.knowMarks}/{u.totalMarks}m</span>
                      <span aria-hidden="true">·</span>
                      <span>{u.coveragePercent}%</span>
                    </p>
                  </div>

                  {onPracticeUnit && (
                    <button
                      type="button"
                      disabled={Boolean(practicingUnit)}
                      onClick={() => onPracticeUnit(u.unit, u.mustDoQuestions)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {isPracticing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckSquare className="h-3.5 w-3.5" />
                      )}
                      {t.examSprint.practiceUnitBtn}
                    </button>
                  )}
                </div>

                {/* Progress bar */}
                <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${st.bar}`}
                    style={{ width: `${Math.max(0, Math.min(100, u.coveragePercent))}%` }}
                  />
                </div>

                {/* Combined signals line (never claims clicks alone prove confusion) */}
                <p className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                  <span>{u.knowCount} {t.examSprint.confKnow}</span>
                  <span aria-hidden="true">·</span>
                  <span>{u.shakyCount} {t.examSprint.confShaky}</span>
                  <span aria-hidden="true">·</span>
                  <span>{u.dontKnowCount} {t.examSprint.confDontKnow}</span>
                  {u.quizMistakes > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-red-700 dark:text-red-400">
                        {u.quizMistakes} quiz {u.quizMistakes === 1 ? 'mistake' : 'mistakes'}
                      </span>
                    </>
                  )}
                  {u.difficultSentences > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-700 dark:text-amber-400">
                        {u.difficultSentences} difficult {u.difficultSentences === 1 ? 'note' : 'notes'}
                      </span>
                    </>
                  )}
                </p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
