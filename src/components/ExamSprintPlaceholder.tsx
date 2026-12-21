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
      <section className="rounded-2xl border border-[#E2E8F0] bg-white p-8 sm:p-12 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#87CEFA]/25 text-[#0369a1]">
          <Timer className="h-6 w-6" />
        </div>
        <p className="mt-5 text-xs font-medium text-[#0369a1]">
          {t.examSprint.comingSoon}
        </p>
        <h1 className="mt-2 text-2xl sm:text-3xl font-semibold text-[#0F172A]">
          {t.examSprint.title}
        </h1>
        <p className="mt-3 text-sm sm:text-base leading-relaxed text-slate-600 max-w-md mx-auto">
          {t.examSprint.subtitle}
        </p>
        <div className="mt-7 flex items-center justify-center">
          <button
            type="button"
            onClick={onGoToQuickStudy}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#00BFFF] text-[#0F172A] hover:bg-[#00a6e0] transition-colors whitespace-nowrap cursor-pointer"
          >
            {t.examSprint.cta}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>
    </div>
  );
};
