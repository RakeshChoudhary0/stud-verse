import React from 'react';
import {
  ArrowRight,
  Upload,
  BookOpen,
  FileText,
  CheckSquare,
  Radar,
  Timer,
  Search,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import type {
  LanguageCode,
  QuizAttempt,
  QuickStudyTab,
  SavedConcept,
  StudySession,
} from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { formatDateShort } from '../lib/text';

interface HomeDashboardProps {
  t: TranslationDict;
  uiLanguage: LanguageCode;
  sessions: StudySession[];
  concepts: SavedConcept[];
  quizAttempts: QuizAttempt[];
  isDark: boolean;
  onStartStudying: () => void;
  onUploadMaterial: () => void;
  onLoadDemo: () => void;
  onOpenSession: (session: StudySession) => void;
  onOpenQuickStudyTab: (tab: QuickStudyTab) => void;
  onOpenReadiness: () => void;
  onOpenExamSprint: () => void;
}

const HERO_LIGHT = '/src/assets/images/studyverse_hero_light_1797762216966.jpg';
const HERO_DARK = '/src/assets/images/studyverse_hero_dark_1797762216406.jpg';

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  t,
  uiLanguage,
  sessions,
  concepts,
  quizAttempts,
  isDark,
  onStartStudying,
  onUploadMaterial,
  onLoadDemo,
  onOpenSession,
  onOpenQuickStudyTab,
  onOpenReadiness,
  onOpenExamSprint,
}) => {
  const avgScore =
    quizAttempts.length > 0
      ? Math.round(
          quizAttempts.reduce((sum, a) => sum + a.percentage, 0) / quizAttempts.length
        )
      : null;

  const difficultConcepts = concepts.filter((c) => c.isDifficult && !c.isUnderstood);

  const chartData = [...quizAttempts]
    .slice(0, 8)
    .reverse()
    .map((a, idx) => ({
      name: `#${idx + 1}`,
      score: Math.round(a.percentage),
      topic: a.topic,
    }));

  const quickTools: Array<{
    key: string;
    label: string;
    desc: string;
    icon: React.FC<{ className?: string }>;
    onClick: () => void;
  }> = [
    { key: 'material', label: t.quickStudy.tabMaterial, desc: 'Paste or upload notes', icon: BookOpen, onClick: () => onOpenQuickStudyTab('material') },
    { key: 'reader', label: t.quickStudy.tabReader, desc: 'Sentence-level context', icon: Search, onClick: () => onOpenQuickStudyTab('reader') },
    { key: 'summary', label: t.quickStudy.tabSummary, desc: 'Key points & definitions', icon: FileText, onClick: () => onOpenQuickStudyTab('summary') },
    { key: 'quiz', label: t.quickStudy.tabQuiz, desc: '5+ MCQ practice test', icon: CheckSquare, onClick: () => onOpenQuickStudyTab('quiz') },
    { key: 'examsprint', label: t.nav.examsprint, desc: t.examSprint.importantQuestions, icon: Timer, onClick: onOpenExamSprint },
    { key: 'readiness', label: t.nav.readiness, desc: 'Radar & quiz history', icon: Radar, onClick: onOpenReadiness },
  ];

  return (
    <div className="space-y-8">
      {/* Hero Split Section */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center">
            <p className="text-xs font-medium tracking-wide text-blue-600 dark:text-blue-400">
              {t.tagline}
            </p>
            <h1 className="mt-3 text-3xl sm:text-4xl lg:text-[2.6rem] font-semibold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.12] [text-wrap:balance]">
              {t.home.welcome}
            </h1>
            <p className="mt-4 text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-xl">
              {t.home.subtitle}
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onStartStudying}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t.home.startStudying}
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onUploadMaterial}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="h-4 w-4" />
                {t.home.uploadMaterial}
              </button>
            </div>
            <div className="mt-5">
              <button
                type="button"
                onClick={onLoadDemo}
                className="text-xs font-medium text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 underline underline-offset-4 transition-colors cursor-pointer"
              >
                {t.common.loadDemo} ({t.common.demoBadge})
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[220px] lg:min-h-[340px] bg-slate-100 dark:bg-slate-950">
            <img
              src={HERO_LIGHT}
              alt="Minimalist glass prisms refracting soft cobalt light over study notebook"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover dark:hidden"
            />
            <img
              src={HERO_DARK}
              alt="Minimalist glass prisms refracting electric blue light on midnight slate surface"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover hidden dark:block"
            />
          </div>
        </div>
      </section>

      {/* Real Learning Activity Row (never fake numbers) */}
      <section aria-label={t.home.activityTitle} className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.home.sessionsCount}
          </p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums font-mono">
            {sessions.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.home.attemptsCount}
          </p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums font-mono">
            {quizAttempts.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.home.avgScore}
          </p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums font-mono">
            {avgScore === null ? '—' : `${avgScore}%`}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.home.conceptsCount}
          </p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums font-mono">
            {concepts.length}
          </p>
        </div>
      </section>

      {/* Main Split: Recent Sessions + Quiz Performance Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.home.recentSessions}
            </h2>
            <button
              type="button"
              onClick={onStartStudying}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.nav.studyspace}
            </button>
          </div>
          {sessions.length === 0 ? (
            <div className="mt-6 py-8 text-center border-t border-slate-100 dark:border-slate-800">
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                {t.home.noSessions}
              </p>
              <button
                type="button"
                onClick={onLoadDemo}
                className="mt-4 px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t.common.loadDemo}
              </button>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {sessions.slice(0, 5).map((s) => (
                <li
                  key={s.id}
                  className="py-3.5 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {s.title}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                      <span>{formatDateShort(s.updatedAt, uiLanguage)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {s.originalContent.trim().split(/\s+/).filter(Boolean).length} {t.common.words}
                      </span>
                      {s.isDemo && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-blue-600 dark:text-blue-400">{t.common.demoBadge}</span>
                        </>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenSession(s)}
                    className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {t.home.openSession}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.home.quizOverview}
          </h2>
          {chartData.length === 0 ? (
            <div className="mt-6 py-10 text-center border-t border-slate-100 dark:border-slate-800">
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                {t.home.noQuizzes}
              </p>
            </div>
          ) : (
            <div className="mt-4 h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <defs>
                    <linearGradient id="scoreGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={isDark ? '#3B82F6' : '#2563EB'} stopOpacity={0.28} />
                      <stop offset="95%" stopColor={isDark ? '#3B82F6' : '#2563EB'} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1E293B' : '#E2E8F0'} vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                      border: `1px solid ${isDark ? '#1E293B' : '#E2E8F0'}`,
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: isDark ? '#F1F5F9' : '#0F172A',
                    }}
                    formatter={(val) => [`${val}%`, t.quiz.percentageLabel]}
                  />
                  <Area
                    type="monotone"
                    dataKey="score"
                    stroke={isDark ? '#3B82F6' : '#2563EB'}
                    strokeWidth={2}
                    fill="url(#scoreGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Saved Difficult Concepts + Quick Access Tools */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.home.savedConceptsTitle}
            </h2>
            <button
              type="button"
              onClick={onOpenReadiness}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.nav.readiness}
            </button>
          </div>
          {difficultConcepts.length === 0 ? (
            <div className="mt-5 py-6 text-center border-t border-slate-100 dark:border-slate-800">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t.home.noConcepts}
              </p>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {difficultConcepts.slice(0, 4).map((c) => (
                <li key={c.id} className="py-3">
                  <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                    {c.topic}
                  </p>
                  <p className="mt-1 text-sm text-slate-700 dark:text-slate-300 line-clamp-2">
                    {c.originalSentence}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.home.quickTools}
          </h2>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
            {quickTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.key}
                  type="button"
                  onClick={tool.onClick}
                  className="group text-left rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 hover:border-blue-500/50 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-colors cursor-pointer"
                >
                  <Icon className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <p className="mt-2.5 text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {tool.label}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                    {tool.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
