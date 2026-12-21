import React from 'react';
import {
  AlertTriangle,
  Calendar,
  Clock,
  PenLine,
  RefreshCw,
} from 'lucide-react';
import type {
  ExamAnswerConfidence,
  ExamQuestionCluster,
  LanguageCode,
  QuizDifficulty,
  QuizRunMode,
} from '../types/study';
import type {
  ExamReadinessSummary,
  ExamStudyPlan,
} from '../lib/examPlan';
import { formatPlanDate, formatStudyDuration } from '../lib/examPlan';
import type { PatternCoverageReport } from '../lib/paperPattern';
import type { TranslationDict } from '../i18n/translations';
import { ReadinessOverview } from './ReadinessOverview';
import { ExamTopicQuizPicker } from './ExamTopicQuizPicker';

interface ExamSprintPlanTabProps {
  t: TranslationDict;
  uiLanguage: LanguageCode;
  plan: ExamStudyPlan;
  readiness: ExamReadinessSummary;
  confidenceMap: Record<string, ExamAnswerConfidence>;
  practicingUnit: string | null;
  patternCoverage?: PatternCoverageReport | null;
  units?: string[];
  onReplan: () => void;
  onOpenQuestion: (question: ExamQuestionCluster) => void;
  onPracticeUnit: (unit: string, mustDoQuestions: ExamQuestionCluster[]) => void;
  onPracticeMultipleUnits?: (opts: {
    units: string[];
    questionsPerUnit: 5 | 10 | 15;
    difficulty: QuizDifficulty;
    runMode: QuizRunMode;
  }) => void;
}

export const ExamSprintPlanTab: React.FC<ExamSprintPlanTabProps> = ({
  t,
  uiLanguage,
  plan,
  readiness,
  confidenceMap,
  practicingUnit,
  patternCoverage,
  units = [],
  onReplan,
  onOpenQuestion,
  onPracticeUnit,
  onPracticeMultipleUnits,
}) => {
  const tagText = (tag: ExamQuestionCluster['tag']) => {
    if (tag === 'must') {
      return { label: t.examSprint.tagMust, cls: 'text-red-700 font-semibold' };
    }
    if (tag === 'should') {
      return { label: t.examSprint.tagShould, cls: 'text-amber-700 font-semibold' };
    }
    return { label: t.examSprint.tagIfTime, cls: 'text-slate-500 font-medium' };
  };

  const confText = (id: string) => {
    const c = confidenceMap[id];
    if (c === 'know') return { label: t.examSprint.confKnow, cls: 'text-emerald-700 font-medium' };
    if (c === 'shaky') return { label: t.examSprint.confShaky, cls: 'text-amber-700 font-medium' };
    if (c === 'dont_know') return { label: t.examSprint.confDontKnow, cls: 'text-red-700 font-medium' };
    return null;
  };

  return (
    <div className="space-y-6">
      {/* Triage Mode Banner */}
      {plan.triageMode && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3.5 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-amber-900">
              {t.examSprint.triageTitle}
            </p>
            <p className="text-xs text-amber-800 leading-relaxed">
              {t.examSprint.triageDesc}
            </p>
          </div>
        </div>
      )}

      {/* Readiness Ring + Today's Focus + Unit Status */}
      <ReadinessOverview
        t={t}
        readiness={readiness}
        confidenceMap={confidenceMap}
        practicingUnit={practicingUnit}
        onPracticeUnit={onPracticeUnit}
        onOpenQuestion={onOpenQuestion}
      />

      {onPracticeMultipleUnits && units.length > 0 && (
        <ExamTopicQuizPicker
          units={units}
          disabled={Boolean(practicingUnit)}
          onStart={onPracticeMultipleUnits}
        />
      )}

      {/* Paper Pattern Section Allocation (N + 2 buffer & proportional time) */}
      {patternCoverage?.hasPattern && patternCoverage.sections.length > 0 && (
        <section className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Paper Pattern Plan
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              Marks secured if you prepare these: {patternCoverage.totalMarksSecured} / {patternCoverage.totalPatternMarks}
            </span>
          </div>

          <ul className="divide-y divide-[#E2E8F0]">
            {patternCoverage.sections.map((sec) => (
              <li
                key={sec.section.id}
                className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-medium text-[#0F172A]">
                    {sec.summaryLine}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {sec.matchedQuestions.length} of {sec.prepareTarget} questions matched
                    {sec.stillNeeded > 0
                      ? ` · ${sec.stillNeeded} more needed`
                      : ' · Fully covered with buffer'}
                  </p>
                </div>

                <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-600 shrink-0">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    {formatStudyDuration(sec.estimatedMinutes)}
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={
                      sec.stillNeeded === 0
                        ? 'text-emerald-700 font-semibold'
                        : 'text-amber-700 font-semibold'
                    }
                  >
                    {sec.marksSecured}/{sec.marksPossible}m
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Study Plan Header & Replan */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
        <div>
          <h2 className="text-lg font-semibold text-[#0F172A]">
            {t.examSprint.planHeading}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2 font-mono tabular-nums">
            <span>{plan.daysLeft} {plan.daysLeft === 1 ? 'day' : 'days'} left</span>
            <span aria-hidden="true">·</span>
            <span>{plan.totalScheduledQuestions} questions</span>
            <span aria-hidden="true">·</span>
            <span>{plan.totalScheduledMarks} marks</span>
            <span aria-hidden="true">·</span>
            <span>~{plan.dailyMarkTarget}m/day</span>
            {plan.replanned && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-sans text-[#0369a1] font-medium">
                  Replanned (Shaky & Don’t know first)
                </span>
              </>
            )}
          </p>
          {!plan.hasExamDate && (
            <p className="text-xs text-slate-400 mt-1">
              No exam date set — showing a default 7-day schedule. Set an exam date in Setup for exact pacing.
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={onReplan}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-[#87CEFA] bg-[#87CEFA]/20 text-[#0369a1] hover:bg-[#87CEFA]/25 transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {t.examSprint.replanBtn}
        </button>
      </div>

      {/* Day-by-Day Schedule */}
      <div className="space-y-4">
        {plan.days.map((day) => (
          <section
            key={day.dayNumber}
            className={`rounded-xl border bg-white p-5 space-y-4 ${ day.isRevisionDay ? 'border-[#87CEFA]' : 'border-[#E2E8F0]' }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <Calendar
                  className={`h-4 w-4 ${ day.isRevisionDay ? 'text-[#0369a1]' : 'text-slate-400' }`}
                />
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  Day {day.dayNumber} · {formatPlanDate(day.date, uiLanguage)}
                  {day.isRevisionDay && (
                    <span className="ml-2 text-[#0369a1] font-medium">
                      — {t.examSprint.revisionDayLabel}
                    </span>
                  )}
                </h3>
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-500 font-mono tabular-nums">
                <span>{day.totalMarks} marks</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {formatStudyDuration(day.estimatedMinutes)}
                </span>
              </div>
            </div>

            {day.questions.length === 0 ? (
              <p className="text-xs text-slate-500">
                {day.isRevisionDay
                  ? 'Light review day — revisit any Shaky answers or key formulas.'
                  : 'All questions completed or moved into earlier days.'}
              </p>
            ) : (
              <ul className="divide-y divide-[#E2E8F0]">
                {day.questions.map((q) => {
                  const tag = tagText(q.tag);
                  const conf = confText(q.id);
                  return (
                    <li
                      key={`${day.dayNumber}-${q.id}`}
                      className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="text-xs flex flex-wrap items-center gap-1.5 text-slate-500">
                          <span className={tag.cls}>{tag.label}</span>
                          <span aria-hidden="true">·</span>
                          <span>{q.unit}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{q.marks} marks</span>
                          {conf && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className={conf.cls}>{conf.label}</span>
                            </>
                          )}
                        </p>
                        <p className="text-sm text-slate-800 leading-snug">
                          {q.question}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenQuestion(q)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E2E8F0] text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                      >
                        <PenLine className="h-3.5 w-3.5" />
                        {t.examSprint.writeAnswer}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
};
