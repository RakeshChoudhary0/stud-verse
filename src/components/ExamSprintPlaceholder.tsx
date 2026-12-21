import React from 'react';
import { Timer, ArrowRight } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';

interface ExamSprintPlaceholderProps {
  t: TranslationDict;
  onGoToQuickStudy: () => void;
}

export const ExamSprintPlaceholder: React.FC<ExamSprintPlaceholderProps> = ({
  t,
  onGoToQuickStudy,
}) => {
  return (
    <div className="max-w-2xl mx-auto py-8 sm:py-12">
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-12 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
          <Timer className="h-6 w-6" />
        </div>
        <p className="mt-5 text-xs font-medium text-blue-600 dark:text-blue-400">
          {t.examSprint.comingSoon}
        </p>
        <h1 className="mt-2 text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-50">
          {t.examSprint.title}
        </h1>
        <p className="mt-3 text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          {t.examSprint.subtitle}
        </p>
        <div className="mt-7 flex items-center justify-center">
          <button
            type="button"
            onClick={onGoToQuickStudy}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap cursor-pointer"
          >
            {t.examSprint.cta}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>
    </div>
  );
};
