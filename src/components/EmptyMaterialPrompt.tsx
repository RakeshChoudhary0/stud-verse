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
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 sm:p-12 text-center max-w-2xl mx-auto">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#87CEFA]/20 text-[#0369a1]">
        <BookOpen className="h-6 w-6" />
      </div>
      <h2 className="mt-5 text-xl font-semibold text-[#0F172A]">
        {title}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-slate-600 max-w-md mx-auto">
        {description}
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={onGoToStudySpace}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-[#00BFFF] text-[#0F172A] hover:bg-[#00a6e0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {actionLabel}
          <ArrowRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onLoadDemo}
          className="px-5 py-2.5 text-sm font-medium rounded-lg border border-[#E2E8F0] text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {demoLabel}
        </button>
      </div>
    </div>
  );
};
