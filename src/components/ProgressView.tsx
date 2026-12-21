import React, { useMemo } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import type { LanguageCode, QuizAttempt, SavedConcept, StudySession } from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { formatDateShort } from '../lib/text';

interface ProgressViewProps {
  t: TranslationDict;
  uiLanguage: LanguageCode;
  isDark: boolean;
  sessions: StudySession[];
  concepts: SavedConcept[];
  quizAttempts: QuizAttempt[];
  onInspectAttempt: (attempt: QuizAttempt) => void;
}

export const ProgressView: React.FC<ProgressViewProps> = ({
  t,
  uiLanguage,
  isDark,
  sessions,
  concepts,
  quizAttempts,
  onInspectAttempt,
}) => {
  const avgScore =
    quizAttempts.length > 0
      ? Math.round(quizAttempts.reduce((s, a) => s + a.percentage, 0) / quizAttempts.length)
      : null;

  const understoodCount = concepts.filter((c) => c.isUnderstood).length;

  const scoreTrendData = useMemo(
    () =>
      [...quizAttempts]
        .reverse()
        .slice(-12)
        .map((a, idx) => ({
          label: `#${idx + 1}`,
          percentage: Math.round(a.percentage),
          topic: a.topic,
        })),
    [quizAttempts]
  );

  const topicAccuracyData = useMemo(() => {
    const map = new Map<string, { correct: number; total: number }>();
    quizAttempts.forEach((a) => {
      a.quizData.questions.forEach((q) => {
        const key = (q.topic || a.topic || 'General').slice(0, 24);
        if (!map.has(key)) map.set(key, { correct: 0, total: 0 });
        const entry = map.get(key)!;
        entry.total += 1;
        if (a.userAnswers[q.id] === q.correctIndex) entry.correct += 1;
      });
    });
    return Array.from(map.entries())
      .map(([topic, { correct, total }]) => ({
        topic,
        accuracy: Math.round((correct / total) * 100),
      }))
      .slice(0, 8);
  }, [quizAttempts]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-50">
          {t.progress.title}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {t.progress.subtitle}
        </p>
      </div>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t.home.sessionsCount}</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {sessions.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t.home.attemptsCount}</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {quizAttempts.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t.home.avgScore}</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-blue-600 dark:text-blue-400">
            {avgScore === null ? '—' : `${avgScore}%`}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t.linelens.understood}</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {understoodCount}/{concepts.length}
          </p>
        </div>
      </div>

      {quizAttempts.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center">
          <BarChart3 className="h-7 w-7 mx-auto text-slate-400" />
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
            {t.progress.noData}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.progress.scoreTrend}
            </h2>
            <div className="mt-4 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={scoreTrendData} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1E293B' : '#E2E8F0'} vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                      border: `1px solid ${isDark ? '#1E293B' : '#E2E8F0'}`,
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(val) => [`${val}%`, t.quiz.percentageLabel]}
                  />
                  <Line
                    type="monotone"
                    dataKey="percentage"
                    stroke={isDark ? '#3B82F6' : '#2563EB'}
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: isDark ? '#3B82F6' : '#2563EB' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.progress.topicAccuracy}
            </h2>
            <div className="mt-4 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topicAccuracyData} layout="vertical" margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1E293B' : '#E2E8F0'} horizontal={false} />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="topic" width={120} tick={{ fontSize: 11, fill: isDark ? '#CBD5E1' : '#334155' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                      border: `1px solid ${isDark ? '#1E293B' : '#E2E8F0'}`,
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(val) => [`${val}%`, 'Accuracy']}
                  />
                  <Bar dataKey="accuracy" fill={isDark ? '#6366F1' : '#4F46E5'} radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>
      )}

      {quizAttempts.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.progress.recentActivity}
          </h2>
          <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {quizAttempts.slice(0, 6).map((a) => (
              <li key={a.id} className="py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {a.topic}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {formatDateShort(a.createdAt, uiLanguage)} · <span className="capitalize">{a.difficulty}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onInspectAttempt(a)}
                  className="text-sm font-mono tabular-nums font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
                >
                  {a.score}/{a.totalQuestions} ({Math.round(a.percentage)}%)
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
