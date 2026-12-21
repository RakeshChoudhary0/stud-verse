import React, { useMemo, useState } from 'react';
import {
  Radar,
  CheckCircle2,
  Loader2,
  AlertCircle,
  BookOpen,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import type {
  ExamAnswerConfidence,
  ExamQuestionCluster,
  ExamQuestionsResult,
  LanguageCode,
  QuizAttempt,
  RevisionRecommendation,
  SavedConcept,
} from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { api } from '../lib/api';
import { computeExamReadiness } from '../lib/examPlan';
import { ReadinessOverview } from './ReadinessOverview';

interface ConfusionRadarViewProps {
  t: TranslationDict;
  isDark: boolean;
  materialContent: string;
  explanationLanguage: LanguageCode;
  savedConcepts: SavedConcept[];
  quizAttempts: QuizAttempt[];
  examResult?: ExamQuestionsResult | null;
  examConfidenceMap?: Record<string, ExamAnswerConfidence>;
  practicingUnit?: string | null;
  onPracticeUnit?: (unit: string, mustDoQuestions: ExamQuestionCluster[]) => void;
  onMarkUnderstood: (id: string) => void;
  onOpenReader: () => void;
}

interface SignalTopic {
  topic: string;
  mistakes: number;
  difficult: number;
  weakStatus: number;
  selections: number;
  signalWeight: number;
}

export const ConfusionRadarView: React.FC<ConfusionRadarViewProps> = ({
  t,
  isDark,
  materialContent,
  explanationLanguage,
  savedConcepts,
  quizAttempts,
  examResult = null,
  examConfidenceMap = {},
  practicingUnit = null,
  onPracticeUnit,
  onMarkUnderstood,
  onOpenReader,
}) => {
  const [recommendations, setRecommendations] = useState<RevisionRecommendation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unresolvedConcepts = savedConcepts.filter((c) => !c.isUnderstood);

  const examReadiness = useMemo(
    () =>
      computeExamReadiness({
        result: examResult,
        confidenceMap: examConfidenceMap,
        savedConcepts,
        quizAttempts,
      }),
    [examResult, examConfidenceMap, savedConcepts, quizAttempts]
  );

  const signals = useMemo<SignalTopic[]>(() => {
    const map = new Map<string, SignalTopic>();

    const ensure = (topicRaw: string) => {
      const topic = topicRaw.trim() || 'General';
      if (!map.has(topic)) {
        map.set(topic, {
          topic,
          mistakes: 0,
          difficult: 0,
          weakStatus: 0,
          selections: 0,
          signalWeight: 0,
        });
      }
      return map.get(topic)!;
    };

    quizAttempts.forEach((attempt) => {
      attempt.quizData.questions.forEach((q) => {
        if (attempt.userAnswers[q.id] !== q.correctIndex) {
          const item = ensure(q.topic || attempt.topic);
          item.mistakes += 1;
        }
      });
    });

    unresolvedConcepts.forEach((c) => {
      const item = ensure(c.topic);
      if (c.isDifficult) item.difficult += 1;
      if (c.selectionCount > 1) item.selections += c.selectionCount;
    });

    if (examResult) {
      examResult.clusters.forEach((q) => {
        const status = examConfidenceMap[q.id];
        if (status === 'dont_know' || status === 'shaky') {
          const item = ensure(q.unit);
          item.weakStatus += status === 'dont_know' ? 2 : 1;
        }
      });
    }

    return Array.from(map.values())
      .map((item) => ({
        ...item,
        // Combine quiz mistakes, Know/Shaky/Don't know status, saved difficult sentences,
        // and repeat clicks as a secondary signal (clicks alone never prove confusion).
        signalWeight:
          item.mistakes * 3 +
          item.weakStatus * 2 +
          item.difficult * 2 +
          (item.selections > 1 && (item.mistakes > 0 || item.weakStatus > 0 || item.difficult > 0)
            ? 1
            : 0),
      }))
      .filter((item) => item.signalWeight > 0)
      .sort((a, b) => b.signalWeight - a.signalWeight);
  }, [quizAttempts, unresolvedConcepts, examResult, examConfidenceMap]);

  const handleGeneratePlan = async () => {
    setLoading(true);
    setError(null);
    try {
      const recs = await api.getRecommendations(
        signals.filter((s) => s.mistakes > 0).map((s) => s.topic),
        unresolvedConcepts.map((c) => `${c.topic}: ${c.originalSentence.slice(0, 120)}`),
        materialContent,
        explanationLanguage
      );
      setRecommendations(recs);
    } catch (err) {
      setError((err as Error).message || 'Could not generate revision recommendations.');
    } finally {
      setLoading(false);
    }
  };

  const hasSignals = signals.length > 0 || unresolvedConcepts.length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {t.radar.title}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t.radar.subtitle}
          </p>
        </div>
        {hasSignals && (
          <button
            type="button"
            disabled={loading}
            onClick={handleGeneratePlan}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
          >
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t.radar.getAiTips}
          </button>
        )}
      </div>

      <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
        {t.radar.cautionNote} {t.examSprint.combinedSignalNote}
      </p>

      {examReadiness.hasExamData && (
        <ReadinessOverview
          t={t}
          readiness={examReadiness}
          confidenceMap={examConfidenceMap}
          practicingUnit={practicingUnit}
          onPracticeUnit={onPracticeUnit}
        />
      )}

      {!hasSignals ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400">
            <Radar className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
            {t.radar.emptyTitle}
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {t.radar.emptyDesc}
          </p>
          <button
            type="button"
            onClick={onOpenReader}
            className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <BookOpen className="h-3.5 w-3.5" />
            {t.radar.openInReader}
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Signal Weight Visualization */}
            <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.radar.recommended}
              </h2>
              {signals.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                  {t.radar.emptyDesc}
                </p>
              ) : (
                <div className="mt-4 h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={signals.slice(0, 6)}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke={isDark ? '#1E293B' : '#E2E8F0'}
                        horizontal={false}
                      />
                      <XAxis
                        type="number"
                        hide
                      />
                      <YAxis
                        type="category"
                        dataKey="topic"
                        width={130}
                        tick={{ fontSize: 12, fill: isDark ? '#CBD5E1' : '#334155' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                          border: `1px solid ${isDark ? '#1E293B' : '#E2E8F0'}`,
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                      <Bar
                        dataKey="mistakes"
                        stackId="a"
                        name={t.radar.mistakesLabel}
                        fill={isDark ? '#F59E0B' : '#D97706'}
                        radius={[0, 0, 0, 0]}
                      />
                      <Bar
                        dataKey="weakStatus"
                        stackId="a"
                        name={`${t.examSprint.confShaky} / ${t.examSprint.confDontKnow}`}
                        fill={isDark ? '#EF4444' : '#DC2626'}
                        radius={[0, 0, 0, 0]}
                      />
                      <Bar
                        dataKey="difficult"
                        stackId="a"
                        name={t.radar.difficultLabel}
                        fill={isDark ? '#6366F1' : '#4F46E5'}
                        radius={[0, 4, 4, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            {/* Unresolved Saved Concepts */}
            <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {t.home.savedConceptsTitle}
                </h2>
                <button
                  type="button"
                  onClick={onOpenReader}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {t.radar.openInReader}
                </button>
              </div>
              {unresolvedConcepts.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                  {t.home.noConcepts}
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
                  {unresolvedConcepts.map((c) => (
                    <li key={c.id} className="py-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                          {c.topic} · {t.radar.possibleGap}
                        </span>
                        <button
                          type="button"
                          onClick={() => onMarkUnderstood(c.id)}
                          className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-emerald-600 dark:text-slate-400 dark:hover:text-emerald-400 cursor-pointer shrink-0"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {t.radar.markResolved}
                        </button>
                      </div>
                      <p className="text-sm text-slate-700 dark:text-slate-300 line-clamp-2">
                        {c.originalSentence}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {error && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-4 text-sm text-red-700 dark:text-red-300">
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={handleGeneratePlan}
                className="text-xs font-semibold underline cursor-pointer shrink-0 self-start sm:self-center pl-6 sm:pl-0"
              >
                {t.common.retry}
              </button>
            </div>
          )}

          {recommendations.length > 0 && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.radar.aiTipsTitle}
              </h2>
              <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
                {recommendations.map((rec, i) => (
                  <div key={i} className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1 max-w-2xl">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {rec.topic}
                        <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                          ·{' '}
                          {rec.priority === 'high'
                            ? t.radar.priorityHigh
                            : rec.priority === 'medium'
                            ? t.radar.priorityMedium
                            : t.radar.priorityLow}
                        </span>
                      </p>
                      <p className="text-sm text-slate-600 dark:text-slate-300">{rec.reason}</p>
                      <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                        {rec.suggestedActivity}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-slate-400 dark:text-slate-500">{t.aiDisclaimer}</p>
            </section>
          )}
        </>
      )}
    </div>
  );
};
