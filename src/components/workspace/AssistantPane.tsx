import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Lightbulb,
  ListChecks,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  Target,
  X,
  XCircle,
} from 'lucide-react';
import {
  doubtThreadKey,
  type AssistantTab,
  type BankItem,
  type DocVersion,
  type DoubtMode,
  type DoubtThreadMessage,
  type QuizAttemptRecord,
  type TargetRef,
  type WorkspaceSession,
} from '../../types/workspace';
import type { ExamAnswerConfidence, ExamSprintPlanRecord } from '../../types/study';
import type { ExamReadinessSummary } from '../../lib/examPlan';
import type { TranslationDict } from '../../i18n/translations';
import { ReadinessOverview } from '../ReadinessOverview';

interface AssistantPaneProps {
  session: WorkspaceSession;
  version: DocVersion | null;
  selectedTargets: TargetRef[];
  onRemoveTarget: (target: TargetRef) => void;
  onClearTargets: () => void;
  activeTab: AssistantTab;
  onTabChange: (tab: AssistantTab) => void;
  onAsk: (
    question: string,
    opts: { mode: DoubtMode; targets: TargetRef[]; thread: DoubtThreadMessage[] }
  ) => Promise<void>;
  onSubmitQuiz: (answers: Record<string, number>) => Promise<QuizAttemptRecord>;
  asking: boolean;
  submittingQuiz: boolean;
  activeExamPlan?: ExamSprintPlanRecord | null;
  examReadiness?: ExamReadinessSummary | null;
  examConfidenceMap?: Record<string, ExamAnswerConfidence>;
  t?: TranslationDict;
  onOpenExamSprint?: () => void;
  onCreateExamPlan?: () => void;
}

const TABS: Array<{ id: AssistantTab; label: string }> = [
  { id: 'doubt', label: 'Doubt Solver' },
  { id: 'mcqs', label: 'MCQs' },
  { id: 'readiness', label: 'Readiness' },
];

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

/** Renders markdown-style section headings and bullets from a tutor answer. */
function AnswerText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5">
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return null;
        if (line.startsWith('## ')) {
          return (
            <p
              key={i}
              className="pt-1.5 font-display text-[12px] font-bold tracking-tight text-[#0F172A]"
            >
              {line.slice(3)}
            </p>
          );
        }
        if (/^[-*]\s+/.test(line)) {
          return (
            <p key={i} className="flex gap-1.5 pl-0.5 text-[12px] leading-5 text-slate-700">
              <span className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-[#40E0D0]" />
              <span className="min-w-0 flex-1">{line.replace(/^[-*]\s+/, '')}</span>
            </p>
          );
        }
        return (
          <p key={i} className="text-[12px] leading-5 text-slate-700">
            {line}
          </p>
        );
      })}
    </div>
  );
}

function BankCard({ item, kind }: { item: BankItem; kind: 'interview' | 'competitive' }) {
  return (
    <article className="rounded-2xl border border-[#E2E8F0] bg-white/90 p-3.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`rounded-full px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide ${
            kind === 'competitive'
              ? 'bg-[#40E0D0]/20 text-[#0f766e]'
              : 'bg-[#87CEFA]/25 text-[#0369a1]'
          }`}
        >
          {kind === 'competitive' ? 'Competitive' : 'Interview'}
        </span>
        <span className="rounded-full border border-[#E2E8F0] bg-[#F7FAFC] px-2 py-0.5 text-[9.5px] font-medium capitalize text-slate-500">
          {item.difficulty}
        </span>
        {item.anchor ? (
          <span className="font-mono text-[9.5px] tabular-nums text-slate-400">{item.anchor}</span>
        ) : null}
      </div>
      <h3 className="mt-2 text-[13px] font-semibold leading-5 text-[#0F172A]">{item.title}</h3>
      <p className="mt-1.5 text-[12px] leading-5 text-slate-600">{item.prompt}</p>

      {kind === 'competitive' && item.constraints && item.constraints.length > 0 ? (
        <div className="mt-2.5 rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] px-3 py-2">
          <p className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            Constraints
          </p>
          <ul className="mt-1 space-y-0.5">
            {item.constraints.map((c, i) => (
              <li key={i} className="text-[11.5px] leading-5 text-slate-600">
                • {c}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <details className="group mt-2.5 rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] px-3 py-2">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[11px] font-semibold text-[#0369a1]">
          <Lightbulb className="h-3.5 w-3.5" />
          Hint
          <span className="ml-auto text-slate-400 transition-transform group-open:rotate-90">›</span>
        </summary>
        <p className="mt-1.5 text-[11.5px] leading-5 text-slate-600">{item.hint}</p>
      </details>

      <details className="group mt-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[11px] font-semibold text-[#0f766e]">
          <CheckCircle2 className="h-3.5 w-3.5" />
          {kind === 'competitive' ? 'Approach breakdown' : 'Model answer'}
          <span className="ml-auto text-slate-400 transition-transform group-open:rotate-90">›</span>
        </summary>
        {kind === 'competitive' ? (
          <ol className="mt-1.5 space-y-1 pl-1">
            {item.points.map((p, i) => (
              <li key={i} className="flex gap-1.5 text-[11.5px] leading-5 text-slate-600">
                <span className="font-mono text-[10px] font-semibold tabular-nums text-[#0369a1]">
                  {i + 1}.
                </span>
                <span className="min-w-0 flex-1">{p}</span>
              </li>
            ))}
          </ol>
        ) : (
          <ul className="mt-1.5 space-y-1 pl-0.5">
            {item.points.map((p, i) => (
              <li key={i} className="flex gap-1.5 text-[11.5px] leading-5 text-slate-600">
                <span className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-[#40E0D0]" />
                <span className="min-w-0 flex-1">{p}</span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </article>
  );
}

export function AssistantPane({
  session,
  version,
  selectedTargets,
  onRemoveTarget,
  onClearTargets,
  activeTab,
  onTabChange,
  onAsk,
  onSubmitQuiz,
  asking,
  submittingQuiz,
  activeExamPlan = null,
  examReadiness = null,
  examConfidenceMap = {},
  t,
  onOpenExamSprint,
  onCreateExamPlan,
}: AssistantPaneProps) {
  const [question, setQuestion] = useState('');
  const [doubtError, setDoubtError] = useState<string | null>(null);
  const [mode, setMode] = useState<DoubtMode>('standard');
  const threadRef = useRef<HTMLDivElement | null>(null);

  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [resultAttemptId, setResultAttemptId] = useState<string | null>(null);
  const [quizError, setQuizError] = useState<string | null>(null);

  const mcqs = version?.mcqs || [];
  const interview = version?.interview || [];
  const competitive = version?.competitive || [];
  const versionId = version?.id || '';
  const quizSig = `${versionId}:${mcqs.map((q) => q.id).join('|')}:${mcqs.map((q) => q.question.length).join(',')}`;

  // Each thread is one mode on one version with the same attached anchors.
  const threadKey = doubtThreadKey(mode, version?.id, selectedTargets);
  const visibleDoubts = session.doubts.filter((entry) => {
    const key =
      entry.threadKey || doubtThreadKey(entry.mode || 'standard', entry.revisionId, entry.targets);
    return key === threadKey;
  });
  const personalBlocked = mode === 'personal' && selectedTargets.length === 0;

  useEffect(() => {
    setAnswers({});
    setResultAttemptId(null);
    setQuizError(null);
  }, [session.id, session.versions.length, quizSig]);

  useEffect(() => {
    setQuestion('');
    setDoubtError(null);
    setMode('standard');
  }, [session.id]);

  useEffect(() => {
    if (activeTab === 'doubt' && threadRef.current) {
      threadRef.current.scrollTop = threadRef.current.scrollHeight;
    }
  }, [session.doubts.length, activeTab, threadKey]);

  const resultAttempt: QuizAttemptRecord | null = resultAttemptId
    ? session.attempts.find((a) => a.id === resultAttemptId) || null
    : null;
  const isGraded = Boolean(resultAttempt);
  const answeredCount = mcqs.filter((q) => answers[q.id] !== undefined).length;

  const resolveMcqTopic = (q: (typeof mcqs)[number]): string => {
    if (q.topic && q.topic.trim()) return q.topic.trim();
    if (version && q.anchor) {
      const target = q.anchor.trim().toUpperCase();
      const block = version.blocks.find((b) => b.anchor?.toUpperCase() === target);
      if (block?.topic?.title) return block.topic.title;
      if (block?.kind === 'heading' && block.text) return block.text;
      const diagram = version.diagrams.find((d) => d.anchor?.toUpperCase() === target);
      if (diagram?.title) return diagram.title;
      if (block) {
        const prev = version.blocks
          .filter((b) => (b.kind === 'heading' || b.kind === 'topic') && b.line <= block.line)
          .sort((a, b) => b.line - a.line)[0];
        if (prev?.topic?.title) return prev.topic.title;
        if (prev?.text) return prev.text;
      }
    }
    return session.track || 'General';
  };

  const topicBreakdown = (() => {
    if (!resultAttempt) return [];
    const map = new Map<string, { topic: string; correct: number; total: number }>();
    for (const q of mcqs) {
      const topic = resolveMcqTopic(q);
      const entry = map.get(topic) || { topic, correct: 0, total: 0 };
      entry.total += 1;
      if (answers[q.id] === q.correctIndex) entry.correct += 1;
      map.set(topic, entry);
    }
    return Array.from(map.values()).map((entry) => ({
      ...entry,
      percentage: entry.total > 0 ? Math.round((entry.correct / entry.total) * 100) : 0,
    }));
  })();

  const handleAsk = async () => {
    if (asking || personalBlocked) return;
    const text = question.trim();
    if (text.length < 2) {
      setDoubtError('Type a question first.');
      return;
    }
    setDoubtError(null);
    try {
      await onAsk(text, {
        mode,
        targets: selectedTargets,
        thread: visibleDoubts.slice(-8).map((e) => ({ role: e.role, text: e.text })),
      });
      setQuestion('');
    } catch (err) {
      setDoubtError((err as Error).message || 'Could not answer right now. Please try again.');
    }
  };

  const handleSubmitQuiz = async () => {
    if (submittingQuiz || isGraded) return;
    if (mcqs.length === 0) return;
    if (answeredCount < mcqs.length) {
      setQuizError(`Answer all ${mcqs.length} questions before you submit.`);
      return;
    }
    setQuizError(null);
    try {
      const attempt = await onSubmitQuiz(answers);
      setResultAttemptId(attempt.id);
    } catch (err) {
      setQuizError((err as Error).message || 'Could not grade the quiz. Please try again.');
    }
  };

  const resetQuiz = () => {
    setAnswers({});
    setResultAttemptId(null);
    setQuizError(null);
  };

  return (
    <aside className="flex h-[82vh] min-h-0 min-w-0 flex-col border-t border-[#E2E8F0] bg-white/70 backdrop-blur-xl lg:h-full lg:border-l lg:border-t-0">
      {/* Tabs */}
      <div className="shrink-0 border-b border-[#E2E8F0] px-3 pt-3">
        <div
          role="tablist"
          aria-label="Study assistant"
          className="flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-white/90 p-1"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTabChange(tab.id)}
                className={`flex flex-1 items-center justify-center rounded-full px-1.5 py-1.5 text-[10.5px] font-semibold leading-none transition-colors ${
                  active
                    ? 'bg-[#00BFFF] text-white shadow-[0_6px_16px_-10px_rgba(0,191,255,0.95)]'
                    : 'text-slate-500 hover:bg-[#87CEFA]/15 hover:text-[#0F172A]'
                }`}
              >
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Anchor context chips + Personal thread toggle */}
        {activeTab !== 'readiness' ? (
          <div className="min-h-[38px] space-y-1.5 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedTargets.length > 0 ? (
                <>
                  {selectedTargets.map((target) => (
                    <span
                      key={`${target.type}-${target.id}`}
                      className="inline-flex items-center gap-1 rounded-full border border-[#87CEFA]/80 bg-[#87CEFA]/20 px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums text-[#0369a1]"
                    >
                      {target.id}
                      <button
                        type="button"
                        onClick={() => onRemoveTarget(target)}
                        aria-label={`Remove ${target.id} context`}
                        className="rounded-full p-0.5 text-[#0369a1]/70 transition-colors hover:bg-white hover:text-[#0F172A]"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                  <button
                    type="button"
                    onClick={onClearTargets}
                    className="ml-0.5 text-[10.5px] font-medium text-slate-400 underline-offset-2 hover:text-slate-600 hover:underline"
                  >
                    Clear
                  </button>
                </>
              ) : (
                <p className="px-1 text-[10.5px] text-slate-400">
                  No anchor attached. Click a P- or D-anchor in the document to attach context.
                </p>
              )}
              <button
                type="button"
                aria-pressed={mode === 'personal'}
                onClick={() => {
                  setMode((prev) => (prev === 'personal' ? 'standard' : 'personal'));
                  setDoubtError(null);
                }}
                title="Personal thread: keep follow-up questions on the same anchor."
                className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition-colors ${
                  mode === 'personal'
                    ? 'border-[#40E0D0] bg-[#40E0D0]/20 text-[#0f766e]'
                    : 'border-[#E2E8F0] bg-white text-slate-500 hover:border-[#87CEFA] hover:text-[#0369a1]'
                }`}
              >
                Personal
              </button>
            </div>
            {mode === 'personal' ? (
              <p className="px-1 text-[10px] leading-4 text-[#0f766e]">
                {selectedTargets.length > 0
                  ? `Personal thread on ${selectedTargets.map((t) => t.id).join(', ')}. Follow-up questions stay on this anchor.`
                  : 'Attach a P- or D-anchor to start a personal thread.'}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="py-2" />
        )}
      </div>

      {!version && activeTab !== 'readiness' ? (
        <div className="flex min-h-0 flex-1 items-center justify-center px-5 text-center text-[12px] text-slate-500">
          This session has no study document yet.
        </div>
      ) : null}

      {/* ---------------- Readiness ---------------- */}
      {activeTab === 'readiness' ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-4">
          {activeExamPlan && examReadiness?.hasExamData && t ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                    Active Exam Plan
                  </p>
                  <p className="truncate text-[13px] font-semibold text-[#0F172A]">
                    {activeExamPlan.subjectName.trim() || 'Untitled Exam'}
                  </p>
                </div>
                {onOpenExamSprint ? (
                  <button
                    type="button"
                    onClick={onOpenExamSprint}
                    className="shrink-0 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0F172A] hover:border-[#87CEFA] hover:bg-[#87CEFA]/15 transition-colors cursor-pointer"
                  >
                    Open Sprint
                  </button>
                ) : null}
              </div>
              <ReadinessOverview
                t={t}
                readiness={examReadiness}
                confidenceMap={examConfidenceMap}
                compact
                onOpenQuestion={onOpenExamSprint ? () => onOpenExamSprint() : undefined}
              />
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[#E2E8F0] bg-white p-5 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-2xl bg-[#87CEFA]/20 text-[#0369a1]">
                <Target className="h-5 w-5" />
              </div>
              <p className="mt-3 text-[13px] font-semibold text-[#0F172A]">
                {activeExamPlan ? 'Plan not ranked yet' : 'No active exam plan'}
              </p>
              <p className="mt-1.5 text-[11.5px] leading-5 text-slate-500">
                {activeExamPlan
                  ? 'Open your Exam Sprint plan to analyze papers or load the sample exam and track readiness here.'
                  : 'Create an Exam Sprint plan or load the sample exam to track unit readiness and weak areas here.'}
              </p>
              <button
                type="button"
                onClick={activeExamPlan ? onOpenExamSprint : onCreateExamPlan}
                className="mt-4 inline-flex items-center justify-center rounded-lg bg-[#00BFFF] px-4 py-2 text-[12px] font-semibold text-[#0F172A] hover:bg-[#00a6e0] transition-colors cursor-pointer"
              >
                {activeExamPlan ? 'Open Exam Sprint' : 'Create exam plan'}
              </button>
            </div>
          )}
        </div>
      ) : null}

      {/* ---------------- Doubt Solver ---------------- */}
      {version && activeTab === 'doubt' ? (
        <>
          <div ref={threadRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {mode === 'personal' && selectedTargets.length > 0 ? (
              <div className="rounded-xl border border-[#40E0D0]/50 bg-[#40E0D0]/10 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#0f766e]">
                  Personal thread
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] text-[#0369a1]">
                  {selectedTargets.map((t) => t.id).join(' · ')} · v{version.version}
                </p>
                <p className="mt-1 text-[10px] leading-4 text-slate-500">
                  Ask follow-up questions here. Each answer builds on the earlier turns for this
                  anchor.
                </p>
              </div>
            ) : null}
            {visibleDoubts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#E2E8F0] bg-white/60 p-5 text-center">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-2xl bg-[#87CEFA]/20 text-[#0284c7]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <p className="mt-3 text-[13px] font-semibold text-[#0F172A]">
                  {mode === 'personal'
                    ? 'Start your personal thread'
                    : 'Ask about any paragraph or diagram'}
                </p>
                <p className="mt-1.5 text-[11.5px] leading-5 text-slate-500">
                  Click an anchor such as P-3 or D-1 in the document. Then ask a question. You will
                  get four detailed parts: Intuition, Step-by-Step, Concrete Example, and Edge
                  Cases. Use Personal for follow-ups on the same anchor.
                </p>
              </div>
            ) : (
              visibleDoubts.map((entry) =>
                entry.role === 'user' ? (
                  <div key={entry.id} className="flex flex-col items-end">
                    <div className="max-w-[90%] rounded-2xl rounded-br-md bg-[#00BFFF] px-3.5 py-2.5 text-[12.5px] leading-5 text-white shadow-[0_10px_24px_-16px_rgba(0,191,255,0.95)]">
                      {entry.targets.length > 0 || entry.mode === 'personal' ? (
                        <div className="mb-1 flex flex-wrap gap-1">
                          {entry.mode === 'personal' ? (
                            <span className="rounded-full bg-white/25 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide">
                              Personal
                            </span>
                          ) : null}
                          {entry.targets.map((t) => (
                            <span
                              key={`${t.type}-${t.id}`}
                              className="rounded-full bg-white/20 px-1.5 py-0.5 font-mono text-[9.5px] tabular-nums"
                            >
                              {t.id}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {entry.text}
                    </div>
                    <span className="mt-1 pr-1 text-[9.5px] text-slate-400">
                      {formatTime(entry.createdAt)}
                    </span>
                  </div>
                ) : (
                  <div key={entry.id} className="flex flex-col items-start">
                    <div className="max-w-[96%] rounded-2xl rounded-bl-md border border-[#E2E8F0] bg-white px-3.5 py-2.5">
                      <AnswerText text={entry.text} />
                    </div>
                    <span className="mt-1 pl-1 text-[9.5px] text-slate-400">
                      Tutor · {formatTime(entry.createdAt)} · 4-part answer
                    </span>
                    <span className="mt-0.5 pl-1 text-[9.5px] leading-4 text-slate-400">
                      AI-generated study aid; verify critical details and may contain errors.
                    </span>
                  </div>
                )
              )
            )}
            {asking ? (
              <div className="flex items-center gap-2 rounded-2xl border border-[#E2E8F0] bg-white/80 px-3.5 py-2.5 text-[11.5px] text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Thinking about the attached anchors...
              </div>
            ) : null}
          </div>

          <div className="shrink-0 border-t border-[#E2E8F0] bg-white/90 p-3">
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#F7FAFC] p-2 focus-within:border-[#00BFFF] focus-within:ring-2 focus-within:ring-[#00BFFF]/15">
              <textarea
                value={question}
                onChange={(e) => {
                  setQuestion(e.target.value);
                  if (doubtError) setDoubtError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleAsk();
                  }
                }}
                rows={2}
                placeholder={
                  selectedTargets.length > 0
                    ? mode === 'personal'
                      ? `Follow up on ${selectedTargets[0].id}...`
                      : `Ask about ${selectedTargets[0].id}...`
                    : mode === 'personal'
                    ? 'Attach an anchor, then ask a follow-up...'
                    : 'Ask a question about this topic...'
                }
                className="w-full resize-none bg-transparent px-1.5 pt-1 text-[12.5px] leading-5 text-[#0F172A] placeholder:text-slate-400 focus:outline-none"
                disabled={asking || personalBlocked}
              />
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="pl-1 text-[10px] text-slate-400">
                  {personalBlocked
                    ? 'Attach a P- or D-anchor to start a personal thread'
                    : selectedTargets.length > 0
                    ? `${selectedTargets.length} anchor${selectedTargets.length > 1 ? 's' : ''} attached${mode === 'personal' ? ' · personal' : ''}`
                    : 'Tip: attach a P- or D-anchor first'}
                </span>
                <button
                  type="button"
                  onClick={() => void handleAsk()}
                  disabled={asking || personalBlocked}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#00BFFF] px-3.5 text-[11.5px] font-semibold text-white shadow-[0_8px_18px_-10px_rgba(0,191,255,0.95)] transition-colors hover:bg-[#00a6e0] disabled:opacity-50"
                >
                  {asking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  Ask
                </button>
              </div>
            </div>
            {doubtError ? (
              <p className="mt-2 text-[11px] leading-4 text-rose-600">{doubtError}</p>
            ) : null}
            <p className="mt-2 text-center text-[9.5px] leading-4 text-slate-400">
              Outputs may contain errors; verify critical details.
            </p>
          </div>
        </>
      ) : null}

      {/* ---------------- MCQs ---------------- */}
      {version && activeTab === 'mcqs' ? (
        <>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                MCQs
              </p>
              <p className="text-[10.5px] tabular-nums text-slate-400">
                {mcqs.length} questions · grouped by topic
              </p>
            </div>

            {resultAttempt ? (
              <div className="rounded-2xl border border-[#40E0D0]/70 bg-[#40E0D0]/10 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0f766e]">
                      Quiz result
                    </p>
                    <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#0F172A]">
                      {resultAttempt.score}/{resultAttempt.total}
                      <span className="ml-2 text-sm font-semibold text-slate-500">
                        {resultAttempt.percentage}%
                      </span>
                    </p>
                  </div>
                  <span
                    className={`flex h-10 w-10 items-center justify-center rounded-2xl ${
                      resultAttempt.percentage >= 60
                        ? 'bg-[#40E0D0]/25 text-[#0f766e]'
                        : 'bg-amber-100 text-amber-700'
                    }`}
                  >
                    {resultAttempt.percentage >= 60 ? (
                      <CheckCircle2 className="h-5 w-5" />
                    ) : (
                      <XCircle className="h-5 w-5" />
                    )}
                  </span>
                </div>
                <p className="mt-2 text-[11.5px] leading-5 text-slate-600">
                  The answer key and explanations are shown under each question.
                </p>

                {topicBreakdown.length > 0 ? (
                  <div className="mt-3 border-t border-[#40E0D0]/40 pt-3">
                    <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#0f766e]">
                      Score by topic
                    </p>
                    <ul className="space-y-2">
                      {topicBreakdown.map((item) => (
                        <li key={item.topic} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="truncate font-medium text-[#0F172A]">
                              {item.topic}
                            </span>
                            <span className="shrink-0 font-mono tabular-nums text-slate-600">
                              {item.correct}/{item.total} ({item.percentage}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                item.percentage >= 60 ? 'bg-[#40E0D0]' : 'bg-amber-500'
                              }`}
                              style={{ width: `${item.percentage}%` }}
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}

            {mcqs.map((q, qIndex) => {
              const chosenIdx = answers[q.id];
              const graded = isGraded;
              const qTopic = resolveMcqTopic(q);
              return (
                <article key={q.id} className="rounded-2xl border border-[#E2E8F0] bg-white/90 p-3.5">
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center rounded-md border border-[#87CEFA]/70 bg-[#87CEFA]/20 px-2 py-0.5 text-[10px] font-semibold text-[#0369a1]">
                      {qTopic}
                    </span>
                    {q.anchor ? (
                      <span className="rounded-md border border-[#E2E8F0] bg-[#F7FAFC] px-1.5 py-0.5 font-mono text-[9.5px] tabular-nums text-slate-500">
                        {q.anchor}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#87CEFA]/25 font-mono text-[10px] font-semibold tabular-nums text-[#0369a1]">
                      {qIndex + 1}
                    </span>
                    <p className="text-[12.5px] font-semibold leading-5 text-[#0F172A]">{q.question}</p>
                  </div>
                  <div className="mt-3 space-y-1.5">
                    {q.options.map((option, optIndex) => {
                      const chosen = chosenIdx === optIndex;
                      const isCorrect = optIndex === q.correctIndex;
                      let cls =
                        'border-[#E2E8F0] bg-white text-slate-700 hover:border-[#87CEFA] hover:bg-[#87CEFA]/10';
                      if (graded) {
                        if (isCorrect) {
                          cls = 'border-[#40E0D0] bg-[#40E0D0]/12 text-[#0F172A]';
                        } else if (chosen) {
                          cls = 'border-rose-300 bg-rose-50 text-rose-800';
                        } else {
                          cls = 'border-[#E2E8F0] bg-white text-slate-400';
                        }
                      } else if (chosen) {
                        cls = 'border-[#00BFFF] bg-[#00BFFF]/10 text-[#0F172A]';
                      }
                      return (
                        <button
                          key={`${q.id}-${optIndex}`}
                          type="button"
                          disabled={graded}
                          onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: optIndex }))}
                          className={`flex w-full items-start gap-2 rounded-xl border px-2.5 py-2 text-left text-[11.5px] leading-5 transition-colors disabled:cursor-default ${cls}`}
                        >
                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[9px] font-bold ${
                              chosen || (graded && isCorrect)
                                ? 'border-transparent bg-[#00BFFF] text-white'
                                : 'border-[#E2E8F0] text-slate-400'
                            }`}
                          >
                            {String.fromCharCode(65 + optIndex)}
                          </span>
                          <span className="min-w-0 flex-1">{option}</span>
                        </button>
                      );
                    })}
                  </div>
                  {graded ? (
                    <div className="mt-2.5 rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] px-2.5 py-2 text-[11px] leading-5 text-slate-600">
                      <p>
                        <span className="font-semibold text-slate-700">Answer key: </span>
                        {String.fromCharCode(65 + q.correctIndex)}. {q.options[q.correctIndex]}
                      </p>
                      <p className="mt-1">
                        <span className="font-semibold text-slate-700">Why: </span>
                        {q.explanation}
                      </p>
                    </div>
                  ) : null}
                </article>
              );
            })}

            {session.attempts.length > 0 ? (
              <div className="rounded-2xl border border-[#E2E8F0] bg-white/70 p-3.5">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                  Attempt history
                </p>
                <ul className="mt-2 space-y-1">
                  {session.attempts.slice(0, 6).map((a) => (
                    <li key={a.id} className="flex items-center justify-between text-[11px] text-slate-500">
                      <span className="tabular-nums">
                        {a.score}/{a.total} correct · {a.percentage}%
                      </span>
                      <span className="text-[10px] text-slate-400">{formatDate(a.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          <div className="shrink-0 border-t border-[#E2E8F0] bg-white/90 p-3">
            {quizError ? <p className="mb-2 text-[11px] leading-4 text-rose-600">{quizError}</p> : null}
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] tabular-nums text-slate-500">
                {answeredCount} of {mcqs.length} answered
              </p>
              {isGraded ? (
                <button
                  type="button"
                  onClick={resetQuiz}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-white px-4 text-[12px] font-semibold text-slate-600 transition-colors hover:border-[#87CEFA] hover:bg-[#87CEFA]/10 hover:text-[#0F172A]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Try again
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSubmitQuiz()}
                  disabled={submittingQuiz || mcqs.length === 0}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#00BFFF] px-4 text-[12px] font-semibold text-[#0F172A] shadow-[0_8px_18px_-10px_rgba(0,191,255,0.95)] transition-colors hover:bg-[#00a6e0] disabled:opacity-50"
                >
                  {submittingQuiz ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ListChecks className="h-3.5 w-3.5" />
                  )}
                  Submit answers
                </button>
              )}
            </div>
            <p className="mt-2 text-center text-[9.5px] leading-4 text-slate-400">
              Outputs may contain errors; verify critical details.
            </p>
          </div>
        </>
      ) : null}

      {/* ---------------- Interview Questions ---------------- */}
      {version && activeTab === 'interview' ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
              Interview Questions
            </p>
            <p className="text-[10.5px] tabular-nums text-slate-400">
              {interview.length} questions (10+ auto-generated)
            </p>
          </div>
          {interview.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-[#E2E8F0] bg-white/60 p-5 text-center text-[12px] text-slate-500">
              No interview questions are ready yet.
            </p>
          ) : (
            <div className="space-y-3">
              <p className="text-[11px] leading-5 text-slate-500">
                Open the hint first. Then compare your answer with the structured model answer.
              </p>
              {interview.map((item) => (
                <BankCard key={item.id} item={item} kind="interview" />
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* ---------------- Competitive Questions ---------------- */}
      {version && activeTab === 'competitive' ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
              Competitive Questions
            </p>
            <p className="text-[10.5px] tabular-nums text-slate-400">
              {competitive.length} problems (10+ auto-generated)
            </p>
          </div>
          {competitive.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-[#E2E8F0] bg-white/60 p-5 text-center text-[12px] text-slate-500">
              No competitive problems are ready yet.
            </p>
          ) : (
            <div className="space-y-3">
              <p className="text-[11px] leading-5 text-slate-500">
                Each problem lists constraints, a hint, and an approach breakdown. Try it before you
                open the approach.
              </p>
              {competitive.map((item) => (
                <BankCard key={item.id} item={item} kind="competitive" />
              ))}
            </div>
          )}
        </div>
      ) : null}
    </aside>
  );
}
