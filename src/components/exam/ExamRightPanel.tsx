import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Loader2,
  Search,
  Send,
  X,
} from 'lucide-react';
import type {
  ExamAnswerConfidence,
  ExamQuestionCluster,
  ExamSprintPlanRecord,
  LanguageCode,
  LineLensExplanation,
  SavedConcept,
} from '../../types/study';
import type { ExamReadinessSummary } from '../../lib/examPlan';
import type { TranslationDict } from '../../i18n/translations';
import { sentenceHash } from '../../lib/text';
import { ReadinessOverview } from '../ReadinessOverview';
import { LineLensSkeleton } from '../Skeletons';

export type ExamRightPanelTab = 'tutor' | 'readiness';

export interface TutorFollowUpMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}

interface ExamRightPanelProps {
  t: TranslationDict;
  activeTab: ExamRightPanelTab;
  onTabChange: (tab: ExamRightPanelTab) => void;
  open: boolean;
  drawerOpen?: boolean;
  onCloseDrawer: () => void;
  // Line Tutor state
  selectedSentence: string | null;
  selectedTopic: string;
  selectedContext: string;
  explanation: LineLensExplanation | null;
  lensLoading: boolean;
  lensError: string | null;
  onRetryLineLens: () => void;
  explanationLanguage: LanguageCode;
  selectionCounts: Record<string, number>;
  savedConcepts: SavedConcept[];
  activePlanId: string | null;
  onSaveConcept: (
    explanation: LineLensExplanation,
    opts: { isUnderstood?: boolean; isDifficult?: boolean; planId?: string | null; topicOverride?: string }
  ) => void;
  onToggleConceptStatus: (
    id: string,
    updates: { isUnderstood?: boolean; isDifficult?: boolean }
  ) => void;
  // Follow-up doubt thread scoped to selected sentence
  followUps: TutorFollowUpMessage[];
  followUpLoading: boolean;
  followUpError: string | null;
  onSendFollowUp: (question: string) => Promise<void>;
  // Readiness state
  activePlan: ExamSprintPlanRecord | null;
  readiness: ExamReadinessSummary;
  confidenceMap: Record<string, ExamAnswerConfidence>;
  practicingUnit: string | null;
  onPracticeUnit: (unit: string, mustDoQuestions: ExamQuestionCluster[]) => void;
  onOpenQuestion: (question: ExamQuestionCluster) => void;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function ExamRightPanel({
  t,
  activeTab,
  onTabChange,
  open,
  drawerOpen = false,
  onCloseDrawer,
  selectedSentence,
  selectedTopic,
  explanation,
  lensLoading,
  lensError,
  onRetryLineLens,
  selectionCounts,
  savedConcepts,
  activePlanId,
  onSaveConcept,
  onToggleConceptStatus,
  followUps,
  followUpLoading,
  followUpError,
  onSendFollowUp,
  activePlan,
  readiness,
  confidenceMap,
  practicingUnit,
  onPracticeUnit,
  onOpenQuestion,
}: ExamRightPanelProps) {
  const [followUpDraft, setFollowUpDraft] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLocalError(null);
  }, [selectedSentence]);

  useEffect(() => {
    if (activeTab === 'tutor' && followUps.length > 0 && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [followUps.length, activeTab]);

  const activeSaved = selectedSentence
    ? savedConcepts.find(
        (c) => sentenceHash(c.originalSentence) === sentenceHash(selectedSentence)
      )
    : undefined;

  const activeSelectionCount = selectedSentence
    ? selectionCounts[selectedSentence.trim().slice(0, 120)] ||
      selectionCounts[sentenceHash(selectedSentence)] ||
      1
    : 0;

  const handleSubmitFollowUp = async () => {
    if (followUpLoading || !selectedSentence) return;
    const text = followUpDraft.trim();
    if (text.length < 2) {
      setLocalError('Type a follow-up question first.');
      return;
    }
    setLocalError(null);
    setFollowUpDraft('');
    await onSendFollowUp(text);
  };

  const panelBody = (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {/* Header tabs: Line Tutor | Readiness */}
      <div className="shrink-0 flex items-center gap-2 border-b border-[#E2E8F0] px-3 py-2.5">
        <div
          role="tablist"
          aria-label="Exam assistant"
          className="flex flex-1 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tutor'}
            onClick={() => onTabChange('tutor')}
            className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'tutor'
                ? 'bg-[#00BFFF] text-[#0F172A]'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            Line Tutor
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'readiness'}
            onClick={() => onTabChange('readiness')}
            className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'readiness'
                ? 'bg-[#00BFFF] text-[#0F172A]'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            Readiness
          </button>
        </div>

        <button
          type="button"
          onClick={onCloseDrawer}
          aria-label="Close panel"
          className="min-[1100px]:hidden rounded-lg p-1.5 text-slate-500 hover:bg-[#F7FAFC] hover:text-[#0F172A] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Tab content */}
      {activeTab === 'readiness' ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-4">
          {activePlan && readiness.hasExamData ? (
            <div className="space-y-3">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                  Active Plan
                </p>
                <p className="truncate text-sm font-semibold text-[#0F172A]">
                  {activePlan.subjectName.trim() || 'Untitled Exam'}
                </p>
              </div>
              <ReadinessOverview
                t={t}
                readiness={readiness}
                confidenceMap={confidenceMap}
                practicingUnit={practicingUnit}
                onPracticeUnit={onPracticeUnit}
                onOpenQuestion={onOpenQuestion}
                compact
              />
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F7FAFC] p-5 text-center">
              <p className="text-sm font-semibold text-[#0F172A]">
                {activePlan ? 'No ranked questions yet' : 'No plan selected'}
              </p>
              <p className="mt-1.5 text-xs leading-5 text-slate-500">
                Open a ranked exam plan or click &ldquo;Load sample exam&rdquo; to track unit readiness and weak spots here.
              </p>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-4">
            {!selectedSentence ? (
              <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F7FAFC] px-4 py-10 text-center">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-[#87CEFA]/25 text-[#0369a1]">
                  <Search className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-semibold text-[#0F172A]">
                  Click any sentence to explain it
                </p>
                <p className="mt-1.5 text-xs leading-5 text-slate-500">
                  Open an answer from Exam Sprint or Quick Answers, then tap any sentence for simple meaning, a real-life example, key terms, and follow-up doubts.
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                      Selected sentence
                    </p>
                    {selectedTopic ? (
                      <span className="truncate rounded-md border border-[#87CEFA]/70 bg-[#87CEFA]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#0369a1]">
                        {selectedTopic}
                      </span>
                    ) : null}
                  </div>
                  <p className="rounded-lg border border-[#40E0D0]/60 bg-[#40E0D0]/12 p-3 text-xs leading-relaxed text-[#0F172A]">
                    {selectedSentence}
                  </p>
                  {activeSelectionCount >= 2 ? (
                    <p className="text-[11px] text-amber-700">
                      You clicked this sentence {activeSelectionCount} times. Mark it difficult to review before the exam.
                    </p>
                  ) : null}
                </div>

                {lensLoading ? <LineLensSkeleton /> : null}

                {lensError && !lensLoading ? (
                  <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="space-y-1.5">
                      <p>{lensError}</p>
                      <button
                        type="button"
                        onClick={onRetryLineLens}
                        className="font-semibold underline cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  </div>
                ) : null}

                {explanation && !lensLoading ? (
                  <div className="space-y-3.5 text-xs leading-relaxed">
                    <div>
                      <h3 className="font-semibold text-[#0369a1]">Simple meaning</h3>
                      <p className="mt-1 text-slate-700">{explanation.simpleExplanation}</p>
                    </div>

                    <div>
                      <h3 className="font-semibold text-[#0F172A]">Real-life example</h3>
                      <p className="mt-1 text-slate-600">{explanation.analogy}</p>
                    </div>

                    {explanation.technicalTerms.length > 0 ? (
                      <div>
                        <h3 className="font-semibold text-[#0F172A]">Key terms</h3>
                        <dl className="mt-1.5 space-y-1.5">
                          {explanation.technicalTerms.map((term, i) => (
                            <div
                              key={`${term.term}-${i}`}
                              className="rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] px-3 py-2"
                            >
                              <dt className="font-semibold text-[#0F172A]">{term.term}</dt>
                              <dd className="mt-0.5 text-slate-600">{term.meaning}</dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    ) : null}

                    <div>
                      <h3 className="font-semibold text-[#0F172A]">Why it matters</h3>
                      <p className="mt-1 text-slate-600">{explanation.whyItMatters}</p>
                    </div>

                    {explanation.exampleQuestion ? (
                      <div className="rounded-lg border border-[#87CEFA] bg-[#87CEFA]/20 p-3">
                        <h3 className="font-semibold text-[#0369a1]">Possible exam prompt</h3>
                        <p className="mt-1 text-[#0F172A]">{explanation.exampleQuestion}</p>
                      </div>
                    ) : null}

                    {/* Save as difficult / Understood / Save */}
                    <div className="flex flex-wrap gap-2 border-t border-[#E2E8F0] pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          if (activeSaved) {
                            onToggleConceptStatus(activeSaved.id, {
                              isDifficult: !activeSaved.isDifficult,
                              isUnderstood: !activeSaved.isDifficult
                                ? false
                                : activeSaved.isUnderstood,
                            });
                          } else {
                            onSaveConcept(explanation, {
                              isDifficult: true,
                              isUnderstood: false,
                              planId: activePlanId,
                              topicOverride: selectedTopic || explanation.topic,
                            });
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          activeSaved?.isDifficult && !activeSaved?.isUnderstood
                            ? 'border-amber-500/60 bg-amber-50 text-amber-800'
                            : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:border-amber-400 hover:bg-amber-50/70'
                        }`}
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {activeSaved?.isDifficult && !activeSaved?.isUnderstood
                          ? 'Saved as difficult'
                          : 'Save as difficult'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (activeSaved) {
                            onToggleConceptStatus(activeSaved.id, {
                              isUnderstood: !activeSaved.isUnderstood,
                              isDifficult: !activeSaved.isUnderstood
                                ? false
                                : activeSaved.isDifficult,
                            });
                          } else {
                            onSaveConcept(explanation, {
                              isUnderstood: true,
                              isDifficult: false,
                              planId: activePlanId,
                              topicOverride: selectedTopic || explanation.topic,
                            });
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          activeSaved?.isUnderstood
                            ? 'border-[#40E0D0] bg-[#40E0D0]/20 text-[#0f766e]'
                            : 'border-[#E2E8F0] bg-white text-slate-700 hover:bg-[#F7FAFC]'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {activeSaved?.isUnderstood ? 'Understood' : 'Mark understood'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (!activeSaved) {
                            onSaveConcept(explanation, {
                              planId: activePlanId,
                              topicOverride: selectedTopic || explanation.topic,
                            });
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          activeSaved
                            ? 'border-[#87CEFA] bg-[#87CEFA]/20 text-[#0369a1]'
                            : 'border-[#E2E8F0] bg-white text-slate-700 hover:bg-[#F7FAFC]'
                        }`}
                      >
                        {activeSaved ? (
                          <BookmarkCheck className="h-3.5 w-3.5" />
                        ) : (
                          <Bookmark className="h-3.5 w-3.5" />
                        )}
                        {activeSaved ? 'Saved' : 'Save'}
                      </button>
                    </div>
                  </div>
                ) : null}

                {/* Follow-up doubt thread for this sentence */}
                {followUps.length > 0 || followUpLoading ? (
                  <div className="space-y-2.5 border-t border-[#E2E8F0] pt-3">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                      Follow-up thread
                    </p>
                    {followUps.map((msg) =>
                      msg.role === 'user' ? (
                        <div key={msg.id} className="flex flex-col items-end">
                          <div className="max-w-[92%] rounded-xl rounded-br-sm bg-[#00BFFF] px-3 py-2 text-xs leading-5 text-[#0F172A]">
                            {msg.text}
                          </div>
                          <span className="mt-0.5 text-[9.5px] text-slate-400">
                            {formatTime(msg.createdAt)}
                          </span>
                        </div>
                      ) : (
                        <div key={msg.id} className="flex flex-col items-start">
                          <div className="max-w-[96%] rounded-xl rounded-bl-sm border border-[#E2E8F0] bg-[#F7FAFC] px-3 py-2 text-xs leading-5 text-slate-700 whitespace-pre-wrap">
                            {msg.text}
                          </div>
                          <span className="mt-0.5 text-[9.5px] text-slate-400">
                            Tutor · {formatTime(msg.createdAt)}
                          </span>
                        </div>
                      )
                    )}
                    {followUpLoading ? (
                      <div className="flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] px-3 py-2 text-xs text-slate-500">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Answering with this sentence as context...
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div ref={bottomRef} />
              </>
            )}
          </div>

          {/* Follow-up question composer pinned at the bottom */}
          <div className="shrink-0 border-t border-[#E2E8F0] bg-white p-3">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] p-2 focus-within:border-[#00BFFF] focus-within:ring-2 focus-within:ring-[#00BFFF]/20">
              <textarea
                rows={2}
                value={followUpDraft}
                onChange={(e) => {
                  setFollowUpDraft(e.target.value);
                  if (localError) setLocalError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSubmitFollowUp();
                  }
                }}
                disabled={!selectedSentence || followUpLoading}
                placeholder={
                  selectedSentence
                    ? 'Ask a follow-up about this sentence...'
                    : 'Click a sentence first to ask a follow-up...'
                }
                className="w-full resize-none bg-transparent px-1 text-xs leading-5 text-[#0F172A] placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed"
              />
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="truncate px-1 text-[10px] text-slate-400">
                  Uses this sentence as context
                </span>
                <button
                  type="button"
                  disabled={!selectedSentence || followUpLoading}
                  onClick={() => void handleSubmitFollowUp()}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#00BFFF] px-3 text-[11px] font-semibold text-[#0F172A] hover:bg-[#00a6e0] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {followUpLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Send className="h-3 w-3" />
                  )}
                  Ask
                </button>
              </div>
            </div>
            {localError ? (
              <p className="mt-1.5 text-[11px] text-red-600">{localError}</p>
            ) : null}
            {followUpError ? (
              <p className="mt-1.5 text-[11px] text-red-600">{followUpError}</p>
            ) : null}
          </div>
        </>
      )}
    </div>
  );

  if (!open) return null;

  return (
    <>
      {/* Desktop 380px docked right panel */}
      <aside
        aria-label="Exam Line Tutor and Readiness panel"
        className="hidden min-[1100px]:flex h-full min-h-0 w-[380px] shrink-0 flex-col border-l border-[#E2E8F0] bg-white"
      >
        {panelBody}
      </aside>

      {/* Responsive drawer below 1100px */}
      {drawerOpen ? (
        <div className="min-[1100px]:hidden fixed inset-0 z-40 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/30 backdrop-blur-[1px]"
            onClick={onCloseDrawer}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Exam Line Tutor and Readiness panel"
            className="relative z-10 flex h-full w-full max-w-[380px] flex-col border-l border-[#E2E8F0] bg-white shadow-2xl"
          >
            {panelBody}
          </aside>
        </div>
      ) : null}
    </>
  );
}
