import React from 'react';
import { PenLine, CheckSquare, Loader2 } from 'lucide-react';
import { CountUpNumber } from './polish/MotionPrimitives';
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
  compact?: boolean;
}

const COLOR_STYLES: Record<
  UnitReadinessColor,
  { dot: string; text: string; bar: string; border: string; label: string }
> = {
  green: {
    dot: 'bg-emerald-500',
    text: 'text-emerald-700',
    bar: 'bg-[#40E0D0]',
    border: 'border-emerald-200',
    label: 'Ready',
  },
  amber: {
    dot: 'bg-amber-500',
    text: 'text-amber-700',
    bar: 'bg-amber-500',
    border: 'border-amber-200',
    label: 'In progress',
  },
  red: {
    dot: 'bg-red-500',
    text: 'text-red-700',
    bar: 'bg-red-500',
    border: 'border-red-200',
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
  compact = false,
}) => {
  if (!readiness.hasExamData) return null;

  const size = compact ? 96 : 128;
  const strokeWidth = compact ? 8 : 10;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(100, readiness.readinessPercent));
  const strokeDashoffset = circumference - (pct / 100) * circumference;

  const ringStroke =
    pct >= 70 ? '#40E0D0' : pct >= 35 ? '#f59e0b' : '#00BFFF';

  const getConfText = (qId: string) => {
    const c = confidenceMap[qId];
    if (c === 'know') return { label: t.examSprint.confKnow, cls: 'text-emerald-700' };
    if (c === 'shaky') return { label: t.examSprint.confShaky, cls: 'text-amber-700' };
    if (c === 'dont_know') return { label: t.examSprint.confDontKnow, cls: 'text-red-700' };
    return null;
  };

  return (
    <div className={compact ? 'space-y-4' : 'space-y-6'}>
      {/* Top Row: Readiness Ring + Today's Focus */}
      <div className={compact ? 'space-y-4' : 'grid grid-cols-1 lg:grid-cols-12 gap-5'}>
        {/* Readiness Ring */}
        <section
          className={`${
            compact ? 'p-4 gap-4' : 'lg:col-span-5 p-6 gap-6'
          } rounded-xl border border-[#E2E8F0] bg-white flex items-center`}
        >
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
                stroke="#E2E8F0"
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
                stroke={ringStroke}
                className="transition-all duration-500"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span
                className={`${
                  compact ? 'text-[22px]' : 'text-[32px]'
                } font-semibold font-mono tabular-nums text-[#0F172A]`}
              >
                <CountUpNumber value={pct} suffix="%" />
              </span>
            </div>
          </div>

          <div className="space-y-1.5 min-w-0">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              {t.examSprint.expectedMarksCovered.replace('{pct}', String(pct))}
            </h2>
            <p className="text-xs font-mono tabular-nums text-slate-600">
              {readiness.coveredMarks} / {readiness.totalMarks} marks marked {t.examSprint.confKnow}
            </p>
            <p className="text-xs text-slate-500 leading-relaxed pt-1">
              {t.examSprint.combinedSignalNote}
            </p>
          </div>
        </section>

        {/* Today's Focus — next 3 questions from Shaky + Don't know + Must do */}
        <section
          className={`${
            compact ? 'p-4' : 'lg:col-span-7 p-6'
          } rounded-xl border border-[#E2E8F0] bg-white space-y-3.5`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm sm:text-base font-semibold text-[#0F172A]">
              {t.examSprint.todaysFocusTitle}
            </h2>
            <span className="text-xs text-slate-500">
              {t.examSprint.todaysFocusSubtitle}
            </span>
          </div>

          {readiness.todaysFocus.length === 0 ? (
            <p className="text-sm text-emerald-700 py-3">
              {t.examSprint.allMarkedKnow}
            </p>
          ) : (
            <ul className="divide-y divide-[#E2E8F0]">
              {readiness.todaysFocus.map((q) => {
                const conf = getConfText(q.id);
                return (
                  <li
                    key={q.id}
                    className={`py-3 first:pt-1 last:pb-1 flex ${
                      compact ? 'flex-col' : 'flex-col sm:flex-row sm:items-center'
                    } justify-between gap-2.5`}
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs flex flex-wrap items-center gap-1.5 text-slate-500">
                        {q.tag === 'must' && (
                          <>
                            <span className="text-red-700 font-semibold">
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
                      <p className="text-sm font-medium text-[#0F172A] leading-snug line-clamp-2">
                        {q.question}
                      </p>
                    </div>

                    {onOpenQuestion && (
                      <button
                        type="button"
                        onClick={() => onOpenQuestion(q)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#87CEFA] bg-[#87CEFA]/20 text-[#0F172A] hover:bg-[#87CEFA]/35 transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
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
      <section className={`${compact ? 'p-4' : 'p-6'} rounded-xl border border-[#E2E8F0] bg-white space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-semibold text-[#0F172A]">
            {t.examSprint.unitReadinessTitle}
          </h2>
          <p className="text-xs flex flex-wrap items-center gap-3 text-slate-500">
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

        <div className={compact ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 md:grid-cols-2 gap-4'}>
          {readiness.units.map((u) => {
            const st = COLOR_STYLES[u.color];
            const isPracticing = practicingUnit === u.unit;
            return (
              <div
                key={u.unit}
                className={`rounded-lg border ${st.border} bg-[#F7FAFC] p-4 space-y-3`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-[#0F172A] flex items-center gap-2">
                      <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${st.dot}`} />
                      <span className="truncate">{u.unit}</span>
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-1.5 font-mono tabular-nums">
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
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#87CEFA] hover:bg-[#87CEFA]/15 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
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
                <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${st.bar}`}
                    style={{ width: `${Math.max(0, Math.min(100, u.coveragePercent))}%` }}
                  />
                </div>

                {/* Combined signals line */}
                <p className="text-xs text-slate-600 flex flex-wrap items-center gap-1.5">
                  <span>{u.knowCount} {t.examSprint.confKnow}</span>
                  <span aria-hidden="true">·</span>
                  <span>{u.shakyCount} {t.examSprint.confShaky}</span>
                  <span aria-hidden="true">·</span>
                  <span>{u.dontKnowCount} {t.examSprint.confDontKnow}</span>
                  {u.quizMistakes > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-red-700">
                        {u.quizMistakes} quiz {u.quizMistakes === 1 ? 'mistake' : 'mistakes'}
                      </span>
                    </>
                  )}
                  {u.difficultSentences > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-700">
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
