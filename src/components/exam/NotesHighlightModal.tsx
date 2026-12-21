import { useEffect, useMemo, useRef } from 'react';
import { FileText, X } from 'lucide-react';
import type { ExamDoubtSourceRef } from '../../lib/examChatStore';

interface NotesHighlightModalProps {
  notesName: string;
  notesText: string;
  highlight: ExamDoubtSourceRef;
  onClose: () => void;
}

function parseLineNumber(lineRef: string): number | null {
  const match = lineRef.match(/(\d+)/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num >= 1 ? num : null;
}

export function NotesHighlightModal({
  notesName,
  notesText,
  highlight,
  onClose,
}: NotesHighlightModalProps) {
  const targetRef = useRef<HTMLDivElement | null>(null);

  const lines = useMemo(() => notesText.split(/\r?\n/), [notesText]);

  const matchedLineIndices = useMemo(() => {
    const matched = new Set<number>();
    const needle = highlight.quote.trim().toLowerCase();
    const shortNeedle = needle.slice(0, 38);

    if (needle.length >= 4) {
      lines.forEach((line, idx) => {
        const lower = line.toLowerCase();
        if (lower.includes(needle) || (shortNeedle.length >= 12 && lower.includes(shortNeedle))) {
          matched.add(idx);
        }
      });
    }

    if (matched.size === 0) {
      const parsed = parseLineNumber(highlight.lineRef);
      if (parsed && parsed <= lines.length) {
        matched.add(parsed - 1);
      }
    }

    return matched;
  }, [lines, highlight.quote, highlight.lineRef]);

  const firstMatchedIndex = useMemo(() => {
    if (matchedLineIndices.size === 0) return -1;
    return Math.min(...Array.from(matchedLineIndices));
  }, [matchedLineIndices]);

  useEffect(() => {
    if (targetRef.current) {
      targetRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [firstMatchedIndex]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Source highlight in notes"
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-[#E2E8F0] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#87CEFA]/25 text-[#0369a1]">
              <FileText className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[#0F172A]">
                {notesName}
              </p>
              <p className="truncate text-[11px] text-slate-500">
                Highlighted reference: {highlight.lineRef}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close source preview"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#F7FAFC] hover:text-[#0F172A] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[#40E0D0]/50 bg-[#40E0D0]/12 px-5 py-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#0f766e]">
            Cited quote · {highlight.lineRef}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[#0F172A]">
            &ldquo;{highlight.quote}&rdquo;
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 font-mono text-[11.5px] leading-6">
          {lines.map((line, idx) => {
            const isMatch = matchedLineIndices.has(idx);
            const isFirst = idx === firstMatchedIndex;
            return (
              <div
                key={idx}
                ref={isFirst ? targetRef : undefined}
                className={`flex gap-3 rounded-md px-2 py-0.5 transition-colors ${
                  isMatch
                    ? 'sentence-sweep border border-[#40E0D0] text-[#0F172A] font-medium'
                    : 'text-slate-600'
                }`}
              >
                <span className="w-8 shrink-0 select-none text-right text-[10px] tabular-nums text-slate-400">
                  {idx + 1}
                </span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">
                  {line || ' '}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
