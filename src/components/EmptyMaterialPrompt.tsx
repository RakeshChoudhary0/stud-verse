import React from 'react';
import { BookOpen, ArrowRight } from 'lucide-react';

interface EmptyMaterialPromptProps {
  title: string;
  description: string;
  actionLabel: string;
  demoLabel: string;
  onGoToStudySpace: () => void;
  onLoadDemo: () => void;
}

export const EmptyMaterialPrompt: React.FC<EmptyMaterialPromptProps> = ({
  title,
  description,
  actionLabel,
  demoLabel,
  onGoToStudySpace,
  onLoadDemo,
}) => {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-12 text-center max-w-2xl mx-auto">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
        <BookOpen className="h-6 w-6" />
      </div>
      <h2 className="mt-5 text-xl font-semibold text-slate-900 dark:text-slate-100">
        {title}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400 max-w-md mx-auto">
        {description}
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={onGoToStudySpace}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {actionLabel}
          <ArrowRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onLoadDemo}
          className="px-5 py-2.5 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {demoLabel}
        </button>
      </div>
    </div>
  );
};
