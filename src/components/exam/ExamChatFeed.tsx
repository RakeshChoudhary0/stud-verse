import { useState } from 'react';
import {
  AlertCircle,
  BookmarkCheck,
  BookmarkPlus,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  History,
  MessageSquare,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type {
  ExamAnswerConfidence,
  ExamAnswerCoverage,
} from '../../types/study';
import type {
  ExamChatAnswerItem,
  ExamChatDoubtItem,
  ExamChatItem,
  ExamDoubtSourceRef,
} from '../../lib/examChatStore';
import { formatSingleAnswerText } from '../../lib/answerFormat';
import { RotatingStatusLine, useSpotlightHandlers } from '../polish/MotionPrimitives';

interface ExamChatFeedProps {
  items: ExamChatItem[];
  hasActivePlan: boolean;
  notesName: string;
  onOpenLineReader: (item: ExamChatAnswerItem) => void;
  onRegenerateAnswer: (item: ExamChatAnswerItem) => void;
  onSaveToPlan: (item: ExamChatAnswerItem) => void;
  onSetConfidence: (itemId: string, status: ExamAnswerConfidence) => void;
  onRetryItem: (item: ExamChatItem) => void;
  onSwitchItemMode: (item: ExamChatItem) => void;
  onTurnDoubtIntoAnswer: (item: ExamChatDoubtItem) => void;
  onHighlightSource: (source: ExamDoubtSourceRef) => void;
  onDeleteItem: (itemId: string) => void;
  onClearThread: () => void;
}

function CoverageBadge({ coverage }: { coverage: ExamAnswerCoverage }) {
  if (coverage === 'full') {
    return (
      <span className="inline-flex items-center rounded-md border border-[#40E0D0]/80 bg-[#40E0D0]/15 px-2 py-0.5 text-[10px] font-semibold text-[#0f766e]">
        Full
      </span>
    );
  }
  if (coverage === 'partly_covered') {
    return (
      <span className="inline-flex items-center rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
        Partial
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
      Not in text
    </span>
  );
}

function formatTimeShort(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function ExamChatFeed({
  items,
  hasActivePlan,
  notesName,
  onOpenLineReader,
  onRegenerateAnswer,
  onSaveToPlan,
  onSetConfidence,
  onRetryItem,
  onSwitchItemMode,
  onTurnDoubtIntoAnswer,
  onHighlightSource,
  onDeleteItem,
  onClearThread,
}: ExamChatFeedProps) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const spotlightHandlers = useSpotlightHandlers();

  if (items.length === 0) return null;

  const handleCopy = async (item: ExamChatAnswerItem) => {
    if (!item.answer || item.answer.coverage === 'not_in_notes') return;
    try {
      await navigator.clipboard.writeText(
        formatSingleAnswerText(item.question, item.answer.marks, item.answer)
      );
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const scrollToItem = (id: string) => {
    const el = document.getElementById(`exam-chat-item-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <section
      aria-label="Exam chat answers and doubts"
      className="mt-6 space-y-4 border-t border-[#E2E8F0] pt-5"
    >
      {/* Header + collapsible Chat history */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-2.5">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            className="flex flex-1 items-center gap-2 text-left text-xs font-semibold text-[#0F172A] cursor-pointer"
          >
            <History className="h-3.5 w-3.5 text-[#0369a1]" />
            <span>Chat history</span>
            <span className="rounded-full bg-[#F7FAFC] border border-[#E2E8F0] px-2 py-0.5 font-mono text-[10px] text-slate-600">
              {items.length}
            </span>
            {historyOpen ? (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            )}
          </button>

          <button
            type="button"
            onClick={onClearThread}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
            Clear
          </button>
        </div>

        {historyOpen ? (
          <div className="max-h-56 overflow-y-auto border-t border-[#E2E8F0] divide-y divide-[#E2E8F0] bg-[#F7FAFC]">
            {items.map((item) => (
              <div
                key={`hist-${item.id}`}
                className="flex items-center justify-between gap-2 px-4 py-2 hover:bg-white transition-colors"
              >
                <button
                  type="button"
                  onClick={() => scrollToItem(item.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                >
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-semibold uppercase ${
                      item.kind === 'answer'
                        ? 'bg-[#87CEFA]/25 text-[#0369a1]'
                        : 'bg-[#40E0D0]/20 text-[#0f766e]'
                    }`}
                  >
                    {item.kind === 'answer' ? `${item.marks}m` : 'Doubt'}
                  </span>
                  <span className="truncate text-xs text-[#0F172A]">
                    {item.question}
                  </span>
                </button>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-[10px] text-slate-400">
                    {formatTimeShort(item.createdAt)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteItem(item.id)}
                    aria-label="Remove item"
                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* Cards list */}
      <div className="space-y-4">
        {items.map((item) => {
          if (item.kind === 'answer') {
            const ans = item.answer;
            const notInNotes = ans?.coverage === 'not_in_notes';
            return (
              <article
                key={item.id}
                id={`exam-chat-item-${item.id}`}
                onMouseMove={spotlightHandlers.onMouseMove}
                className="spotlight-card rounded-[16px] border border-[#E2E8F0] bg-white elev-hairline overflow-hidden"
              >
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E2E8F0] bg-[#F7FAFC]/70 px-4 py-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-[#00BFFF]/20 border border-[#00BFFF]/40 px-2 py-0.5 text-[10px] font-semibold text-[#0F172A] tabular-nums">
                        {item.autoMarks ? `Auto · ${item.marks} marks` : `${item.marks} marks`}
                      </span>
                      {ans ? <CoverageBadge coverage={ans.coverage} /> : null}
                      {item.savedToPlan ? (
                        <span className="rounded-md border border-[#87CEFA] bg-[#87CEFA]/20 px-2 py-0.5 text-[10px] font-semibold text-[#0369a1]">
                          Added by me
                        </span>
                      ) : null}
                      {item.detectedFromAuto ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-white px-2 py-0.5 text-[10px] text-slate-600">
                          Auto → Answer
                          <button
                            type="button"
                            onClick={() => onSwitchItemMode(item)}
                            className="font-semibold text-[#0369a1] hover:underline cursor-pointer"
                          >
                            Ask as doubt
                          </button>
                        </span>
                      ) : null}
                    </div>
                    <h3 className="text-sm font-semibold text-[#0F172A] leading-snug">
                      {item.question}
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDeleteItem(item.id)}
                    aria-label="Delete answer card"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Body */}
                <div className="px-4 py-4 space-y-3">
                  {item.loading ? (
                    <div className="space-y-3">
                      <RotatingStatusLine
                        messages={[
                          `Reading ${notesName}...`,
                          'Checking key points...',
                          'Writing structured answer...',
                        ]}
                      />
                      <div className="space-y-2">
                        <div className="h-3 w-3/4 rounded-full skeleton-shimmer" />
                        <div className="h-3 w-full rounded-full skeleton-shimmer" />
                        <div className="h-3 w-5/6 rounded-full skeleton-shimmer" />
                        <div className="h-3 w-2/3 rounded-full skeleton-shimmer" />
                      </div>
                    </div>
                  ) : item.error ? (
                    <div className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                      <span className="flex items-start gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                        <span>{item.error}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => onRetryItem(item)}
                        className="shrink-0 rounded-md border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  ) : notInNotes && ans ? (
                    <div className="rounded-lg border border-slate-200 bg-[#F7FAFC] p-3.5 space-y-1.5">
                      <p className="text-xs font-semibold text-[#0F172A]">
                        Not found in your attached notes
                      </p>
                      <p className="text-xs leading-relaxed text-slate-600">
                        {ans.intro ||
                          'Your attached notes do not cover this question, so no answer was invented. Attach additional notes or try a different question.'}
                      </p>
                    </div>
                  ) : ans ? (
                    <div className="space-y-3 text-xs leading-relaxed text-slate-700">
                      {ans.coverage === 'partly_covered' && ans.missingParts.length > 0 ? (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                          <span className="font-semibold">Partly covered in notes. </span>
                          Missing: {ans.missingParts.join('; ')}
                        </div>
                      ) : null}

                      {ans.intro ? <p className="text-[#0F172A]">{ans.intro}</p> : null}

                      {ans.sections.map((sec, idx) => (
                        <div key={`${item.id}-sec-${idx}`} className="space-y-1">
                          {sec.heading ? (
                            <h4 className="font-semibold text-[#0F172A]">{sec.heading}</h4>
                          ) : null}
                          {sec.content ? <p>{sec.content}</p> : null}
                          {sec.points.length > 0 ? (
                            <ul className="list-disc pl-4 space-y-1">
                              {sec.points.map((pt, pIdx) => (
                                <li key={`${item.id}-pt-${idx}-${pIdx}`}>{pt}</li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      ))}

                      {ans.table && ans.table.headers.length > 0 ? (
                        <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
                          <table className="w-full text-left text-[11.5px]">
                            <thead className="bg-[#F7FAFC] text-[#0F172A]">
                              <tr>
                                {ans.table.headers.map((h, i) => (
                                  <th key={i} className="px-2.5 py-1.5 font-semibold border-b border-[#E2E8F0]">
                                    {h}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E2E8F0]">
                              {ans.table.rows.map((row, rIdx) => (
                                <tr key={rIdx}>
                                  {row.map((cell, cIdx) => (
                                    <td key={cIdx} className="px-2.5 py-1.5 text-slate-700">
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : null}

                      {ans.diagramText ? (
                        <pre className="overflow-x-auto rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] p-3 font-mono text-[11px] leading-5 text-[#0F172A]">
                          {ans.diagramText}
                        </pre>
                      ) : null}

                      {ans.example ? (
                        <div className="rounded-lg border border-[#87CEFA] bg-[#87CEFA]/15 px-3 py-2">
                          <span className="font-semibold text-[#0369a1]">Example: </span>
                          <span className="text-[#0F172A]">{ans.example}</span>
                        </div>
                      ) : null}

                      {ans.conclusion ? (
                        <p className="border-t border-[#E2E8F0] pt-2 text-[#0F172A]">
                          <span className="font-semibold">Conclusion: </span>
                          {ans.conclusion}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {/* Actions bar */}
                {!item.loading && ans ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] bg-[#F7FAFC]/60 px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!notInNotes ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenLineReader(item)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#00BFFF] px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] hover:bg-[#00a6e0] cursor-pointer"
                          >
                            <BookOpen className="h-3 w-3" />
                            Line reader
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopy(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F172A] hover:bg-[#F7FAFC] cursor-pointer"
                          >
                            {copiedId === item.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-600" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy
                              </>
                            )}
                          </button>
                        </>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => onRegenerateAnswer(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F172A] hover:bg-[#F7FAFC] cursor-pointer"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Regenerate
                      </button>

                      <button
                        type="button"
                        disabled={item.savedToPlan}
                        onClick={() => onSaveToPlan(item)}
                        title={
                          hasActivePlan
                            ? 'Add to active plan Important Questions as "Added by me"'
                            : 'Save to a new exam plan as "Added by me"'
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer disabled:cursor-default ${
                          item.savedToPlan
                            ? 'border-[#87CEFA] bg-[#87CEFA]/20 text-[#0369a1]'
                            : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#87CEFA]'
                        }`}
                      >
                        {item.savedToPlan ? (
                          <>
                            <BookmarkCheck className="h-3 w-3" />
                            Saved to plan
                          </>
                        ) : (
                          <>
                            <BookmarkPlus className="h-3 w-3" />
                            Save to plan
                          </>
                        )}
                      </button>
                    </div>

                    {/* Know / Shaky / Don't know */}
                    <div className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white p-0.5">
                      {(
                        [
                          { id: 'know', label: 'Know', activeCls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
                          { id: 'shaky', label: 'Shaky', activeCls: 'bg-amber-50 text-amber-800 border-amber-200' },
                          { id: 'dont_know', label: "Don't know", activeCls: 'bg-rose-50 text-rose-700 border-rose-200' },
                        ] as const
                      ).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => onSetConfidence(item.id, c.id)}
                          className={`rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition-colors cursor-pointer ${
                            item.confidence === c.id
                              ? c.activeCls
                              : 'border-transparent text-slate-500 hover:bg-[#F7FAFC] hover:text-[#0F172A]'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </article>
            );
          }

          // Doubt reply card
          return (
            <article
              key={item.id}
              id={`exam-chat-item-${item.id}`}
              className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#40E0D0]/70 bg-[#40E0D0]/15 px-2 py-0.5 text-[10px] font-semibold text-[#0f766e]">
                      <MessageSquare className="h-2.5 w-2.5" />
                      Doubt
                    </span>
                    {!item.loading && !item.error && !item.groundedInSource ? (
                      <span className="rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        Not in notes
                      </span>
                    ) : null}
                    {item.detectedFromAuto ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F7FAFC] px-2 py-0.5 text-[10px] text-slate-600">
                        Auto → Doubt
                        <button
                          type="button"
                          onClick={() => onSwitchItemMode(item)}
                          className="font-semibold text-[#0369a1] hover:underline cursor-pointer"
                        >
                          Answer as question
                        </button>
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs font-semibold text-[#0F172A]">
                    {item.question}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteItem(item.id)}
                  aria-label="Delete doubt"
                  className="rounded-lg p-1 text-slate-400 hover:bg-[#F7FAFC] hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              {item.loading ? (
                <div className="space-y-2.5">
                  <RotatingStatusLine
                    messages={[
                      `Checking ${notesName}...`,
                      'Finding exact source line...',
                      'Writing short reply...',
                    ]}
                  />
                  <div className="space-y-2">
                    <div className="h-3 w-4/5 rounded-full skeleton-shimmer" />
                    <div className="h-3 w-2/3 rounded-full skeleton-shimmer" />
                  </div>
                </div>
              ) : item.error ? (
                <div className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  <span className="flex items-start gap-2">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>{item.error}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onRetryItem(item)}
                    className="shrink-0 rounded-md border border-red-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <>
                  <p className="text-xs leading-relaxed text-slate-700 whitespace-pre-wrap">
                    {item.reply}
                  </p>

                  {/* Clickable source chips */}
                  {item.sources.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.sources.map((src, i) => (
                        <button
                          key={`${item.id}-src-${i}`}
                          type="button"
                          onClick={() => onHighlightSource(src)}
                          title={`Click to highlight "${src.quote}" in notes`}
                          className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#87CEFA] bg-[#87CEFA]/15 px-2.5 py-1 text-[10.5px] font-medium text-[#0369a1] hover:bg-[#87CEFA]/30 transition-colors cursor-pointer"
                        >
                          <FileText className="h-3 w-3 shrink-0" />
                          <span className="font-semibold shrink-0">{src.lineRef}</span>
                          <span className="truncate max-w-[200px] text-[#0F172A]">
                            &ldquo;{src.quote}&rdquo;
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-2.5">
                    <button
                      type="button"
                      onClick={() => onTurnDoubtIntoAnswer(item)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#00BFFF] px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] hover:bg-[#00a6e0] cursor-pointer"
                    >
                      <BookOpen className="h-3 w-3" />
                      Turn into exam answer
                    </button>
                    <span className="text-[10px] text-slate-400">
                      {formatTimeShort(item.createdAt)}
                    </span>
                  </div>
                </>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
