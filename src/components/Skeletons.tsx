import React from 'react';

export const QuestionListSkeleton: React.FC = () => (
  <div className="space-y-3" aria-busy="true" aria-label="Loading questions">
    {[0, 1, 2, 3].map((i) => (
      <div
        key={i}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 animate-pulse space-y-3"
      >
        <div className="flex items-center gap-2">
          <div className="h-3 w-16 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-3 w-36 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-3 w-14 rounded bg-slate-200 dark:bg-slate-800" />
        </div>
        <div className="h-4 w-5/6 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="h-3 w-2/5 rounded bg-slate-100 dark:bg-slate-800/70" />
      </div>
    ))}
  </div>
);

export const AnswerPanelSkeleton: React.FC = () => (
  <div className="space-y-5 animate-pulse" aria-busy="true" aria-label="Drafting answer">
    <div className="space-y-2">
      <div className="h-4 w-full rounded bg-slate-200 dark:bg-slate-800" />
      <div className="h-4 w-11/12 rounded bg-slate-200 dark:bg-slate-800" />
      <div className="h-4 w-3/4 rounded bg-slate-100 dark:bg-slate-800/70" />
    </div>
    {[0, 1, 2].map((i) => (
      <div key={i} className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
        <div className="h-4 w-1/3 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="h-3.5 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
        <div className="h-3.5 w-5/6 rounded bg-slate-100 dark:bg-slate-800/70" />
        <div className="h-3 w-2/3 rounded bg-slate-100 dark:bg-slate-800/60" />
      </div>
    ))}
  </div>
);

export const LineLensSkeleton: React.FC = () => (
  <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Explaining sentence">
    <div className="space-y-2">
      <div className="h-3 w-28 rounded bg-slate-200 dark:bg-slate-800" />
      <div className="h-3.5 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
      <div className="h-3.5 w-4/5 rounded bg-slate-100 dark:bg-slate-800/70" />
    </div>
    <div className="space-y-2">
      <div className="h-3 w-36 rounded bg-slate-200 dark:bg-slate-800" />
      <div className="h-3.5 w-11/12 rounded bg-slate-100 dark:bg-slate-800/70" />
    </div>
    <div className="space-y-2">
      <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
      <div className="h-12 w-full rounded-lg bg-slate-100 dark:bg-slate-800/60" />
    </div>
  </div>
);

export const QuizSkeleton: React.FC = () => (
  <div
    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-5 animate-pulse"
    aria-busy="true"
    aria-label="Generating quiz"
  >
    <div className="h-3 w-32 rounded bg-slate-200 dark:bg-slate-800" />
    <div className="h-5 w-4/5 rounded bg-slate-200 dark:bg-slate-800" />
    <div className="space-y-2.5 pt-2">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-11 w-full rounded-lg bg-slate-100 dark:bg-slate-800/70" />
      ))}
    </div>
  </div>
);
