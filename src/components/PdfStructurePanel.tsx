import React, { useState } from 'react';
import {
  BookOpen,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  FileText,
  Layers,
  Loader2,
  Sparkles,
} from 'lucide-react';
import type { PdfStructureNode } from '../types/study';

interface PdfStructurePanelProps {
  structure: PdfStructureNode[];
  onOpenSectionReader: (node: PdfStructureNode) => void;
  onSectionSummary: (node: PdfStructureNode) => void;
  onSectionMcqs: (node: PdfStructureNode) => void;
  onSectionAnswers: (node: PdfStructureNode) => void;
  onWholePdfMcqs: () => void;
  onDetectWithAi?: () => void;
  detectingWithAi?: boolean;
  detectError?: string | null;
}

export const PdfStructurePanel: React.FC<PdfStructurePanelProps> = ({
  structure,
  onOpenSectionReader,
  onSectionSummary,
  onSectionMcqs,
  onSectionAnswers,
  onWholePdfMcqs,
  onDetectWithAi,
  detectingWithAi = false,
  detectError = null,
}) => {
  const [collapsed, setCollapsed] = useState(false);

  const pageLabel = (node: PdfStructureNode) =>
    node.pageNumber === node.endPage
      ? `p. ${node.pageNumber}`
      : `pp. ${node.pageNumber}–${node.endPage}`;

  const indentClass = (level: 1 | 2 | 3) => {
    if (level === 1) return 'pl-2';
    if (level === 2) return 'pl-6';
    return 'pl-10';
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="flex items-center gap-2 text-left cursor-pointer group"
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          )}
          <Layers className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Structure
          </span>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            ({structure.length} {structure.length === 1 ? 'section' : 'sections'})
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {onDetectWithAi && (
            <button
              type="button"
              disabled={detectingWithAi}
              onClick={onDetectWithAi}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              {detectingWithAi ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {structure.length === 0 ? 'Detect sections with AI' : 'Re-detect with AI'}
            </button>
          )}
          {structure.length > 0 && (
            <button
              type="button"
              onClick={onWholePdfMcqs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <CheckSquare className="h-3.5 w-3.5" />
              Whole PDF
            </button>
          )}
        </div>
      </div>

      {detectError && (
        <div className="px-4 py-2.5 text-xs text-red-700 dark:text-red-300 bg-red-50/80 dark:bg-red-950/30 border-b border-red-200 dark:border-red-900/60">
          {detectError}
        </div>
      )}

      {!collapsed && (
        <>
          {structure.length === 0 ? (
            <div className="px-4 py-5 text-xs text-slate-500 dark:text-slate-400">
              No clear font-based headings were detected in this PDF. Click{' '}
              <strong className="text-slate-700 dark:text-slate-200">
                Detect sections with AI
              </strong>{' '}
              to build an outline tree automatically.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
              {structure.map((node) => (
                <li
                  key={node.id}
                  className={`pr-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${indentClass(
                    node.level
                  )}`}
                >
                  <button
                    type="button"
                    onClick={() => onOpenSectionReader(node)}
                    className="flex items-center gap-2 min-w-0 text-left flex-1 cursor-pointer group"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                        node.level === 1
                          ? 'bg-blue-600 dark:bg-blue-400'
                          : node.level === 2
                          ? 'bg-slate-400 dark:bg-slate-500'
                          : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    />
                    <span
                      className={`truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors ${
                        node.level === 1
                          ? 'text-sm font-semibold text-slate-900 dark:text-slate-100'
                          : node.level === 2
                          ? 'text-xs font-medium text-slate-800 dark:text-slate-200'
                          : 'text-xs text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {node.title}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                      {pageLabel(node)}
                    </span>
                  </button>

                  <div className="flex items-center gap-1.5 pl-4 sm:pl-0 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSectionSummary(node)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <BookOpen className="h-3 w-3" />
                      Summary
                    </button>
                    <button
                      type="button"
                      onClick={() => onSectionMcqs(node)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:border-blue-300 dark:hover:border-blue-800 hover:text-blue-700 dark:hover:text-blue-300 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <CheckSquare className="h-3 w-3" />
                      MCQs
                    </button>
                    <button
                      type="button"
                      onClick={() => onSectionAnswers(node)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <FileText className="h-3 w-3" />
                      Answers
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
};
