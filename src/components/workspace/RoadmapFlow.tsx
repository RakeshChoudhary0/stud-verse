import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Layers,
  Loader2,
  Lock,
  Pin,
  PlayCircle,
  RotateCcw,
  SendHorizonal,
  Target,
  X,
} from 'lucide-react';
import type { NodeLesson, Roadmap, TopicNode } from '../../schemas/learning';
import type { WorkspaceSession } from '../../types/workspace';
import {
  findRoadmapNode,
  flattenRoadmap,
  nodeProgress,
} from '../../lib/curriculum';

export interface PinnedDoubtAnchor {
  sourceNodeId?: string;
  anchorId?: string;
  quote?: string;
}

export interface LearningFlowProps {
  session: WorkspaceSession;
  busy: boolean;
  error: string | null;
  onOpenNode: (nodeId: string) => Promise<void>;
  onClearNodeTag: () => Promise<void>;
  onCompleteNode: (nodeId: string) => Promise<void>;
  onReopenNode: (nodeId: string) => Promise<void>;
  onSendChat: (message: string) => Promise<void>;
  onRevise?: (payload: { instruction?: string }) => Promise<void>;
  onGenerateExamSprint: () => Promise<void>;
  onPinDoubt: (anchor: PinnedDoubtAnchor) => void;
}

const STATUS_LABEL: Record<TopicNode['status'], string> = {
  locked: 'Locked',
  available: 'Ready',
  in_progress: 'In progress',
  completed: 'Completed',
};

function statusClass(status: TopicNode['status']): string {
  if (status === 'completed') return 'border-[#40E0D0] bg-[#40E0D0]/15 text-[#0f766e]';
  if (status === 'in_progress') return 'border-[#00BFFF] bg-[#00BFFF]/10 text-[#0369a1]';
  if (status === 'locked') return 'border-[#E2E8F0] bg-[#F7FAFC] text-slate-400';
  return 'border-[#87CEFA]/70 bg-[#87CEFA]/15 text-[#0369a1]';
}

function StatusIcon({ status }: { status: TopicNode['status'] }) {
  if (status === 'completed') return <CheckCircle2 className="h-3 w-3" />;
  if (status === 'in_progress') return <PlayCircle className="h-3 w-3" />;
  if (status === 'locked') return <Lock className="h-3 w-3" />;
  return <Clock className="h-3 w-3" />;
}

function StatusPill({ status }: { status: TopicNode['status'] }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold ${statusClass(
        status
      )}`}
    >
      <StatusIcon status={status} />
      {STATUS_LABEL[status]}
    </span>
  );
}

function clipText(text: string, max: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.lastIndexOf(' ', max);
  return `${clean.slice(0, cut > 40 ? cut : max).trim()}…`;
}

/** Core mechanics: mental model, key options/trade-offs, one failure mode + mitigation. */
function buildCoreMechanics(lesson: NodeLesson): string[] {
  const out: string[] = [];
  if (lesson.mentalModel) out.push(`Mental model: ${clipText(lesson.mentalModel, 220)}`);
  for (const note of (lesson.architectureNotes ?? []).slice(0, 4)) {
    out.push(clipText(note, 160));
  }
  const fm = (lesson.failureModes ?? [])[0];
  if (fm) {
    const mit = fm.mitigation ? ` Mitigation: ${clipText(fm.mitigation, 140)}` : '';
    out.push(`Failure mode: ${fm.name} — ${clipText(fm.description, 140)}${mit}`);
  }
  return out.slice(0, 7);
}

function DeepDive({
  summary,
  children,
}: {
  summary: string;
  children: React.ReactNode;
}) {
  return (
    <details className="group rounded-xl border border-[#E2E8F0] bg-white/85">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-[11.5px] font-semibold text-slate-600 marker:hidden [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90" />
        <span className="min-w-0 flex-1 truncate">{summary}</span>
      </summary>
      <div className="border-t border-[#E2E8F0] px-3 py-2.5">{children}</div>
    </details>
  );
}

function LessonCard({
  lesson,
  index,
  node,
  onPinDoubt,
}: {
  lesson: NodeLesson;
  index: number;
  node: TopicNode;
  onPinDoubt: (anchor: PinnedDoubtAnchor) => void;
}) {
  const [showAnswer, setShowAnswer] = useState(false);
  const core = buildCoreMechanics(lesson);
  const failureModes = lesson.failureModes ?? [];
  const codeExamples = lesson.codeExamples ?? [];
  const rawSources = lesson.rawSources ?? [];

  return (
    <article className="rounded-2xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[10.5px] font-semibold text-[#0369a1]">
          {node.id.toUpperCase()}
        </span>
        <StatusPill status={node.status} />
        <span className="inline-flex items-center gap-1 text-[10.5px] text-slate-500">
          <Clock className="h-3 w-3" /> {node.estimatedHours}h
        </span>
        {index > 0 ? (
          <span className="text-[10px] text-slate-400">Lesson {index + 1}</span>
        ) : null}
        <button
          type="button"
          onClick={() =>
            onPinDoubt({
              sourceNodeId: lesson.nodeId,
              anchorId: lesson.nodeId,
              quote: lesson.mentalModel.slice(0, 240),
            })
          }
          className="ml-auto inline-flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-[#F7FAFC] px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-[#87CEFA] hover:bg-white"
        >
          <Pin className="h-3 w-3" /> Pin to doubt solver
        </button>
      </header>

      <h4 className="mt-2.5 font-display text-[16px] font-bold tracking-tight text-[#0F172A]">
        {lesson.title}
      </h4>

      <section className="mt-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
          Core mechanics
        </p>
        <ul className="mt-1.5 space-y-1">
          {core.map((line, i) => (
            <li key={i} className="flex gap-2 text-[12.5px] leading-5 text-slate-700">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#40E0D0]" />
              <span className="min-w-0 flex-1">{line}</span>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-3 space-y-1.5">
        {failureModes.length > 0 ? (
          <DeepDive summary={`Failure modes & examples (${failureModes.length})`}>
            <div className="space-y-2">
              {failureModes.map((fm) => (
                <div key={fm.name} className="rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] p-2.5">
                  <p className="text-[12px] font-semibold text-[#0F172A]">{fm.name}</p>
                  <p className="mt-0.5 text-[11.5px] leading-5 text-slate-600">{fm.description}</p>
                  {fm.example ? (
                    <p className="mt-1 text-[11px] leading-4 text-slate-500">Example: {fm.example}</p>
                  ) : null}
                  {fm.mitigation ? (
                    <p className="mt-1 text-[11px] leading-4 text-[#0f766e]">
                      Mitigation: {fm.mitigation}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </DeepDive>
        ) : null}

        {codeExamples.length > 0 ? (
          <DeepDive summary={`Code & config examples (${codeExamples.length})`}>
            <div className="space-y-2.5">
              {codeExamples.map((ex, i) => (
                <div key={i}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#87CEFA]/20 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-[#0369a1]">
                      <Code2 className="h-3 w-3" />
                      {ex.language}
                      {ex.config ? ' · config' : ''}
                    </span>
                    {ex.explanation ? (
                      <span className="min-w-0 flex-1 truncate text-right text-[10.5px] text-slate-500">
                        {ex.explanation}
                      </span>
                    ) : null}
                  </div>
                  <pre className="mt-1 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] px-3 py-2.5 font-mono text-[11.5px] leading-5 text-slate-800">
                    <code>{ex.code}</code>
                  </pre>
                </div>
              ))}
            </div>
          </DeepDive>
        ) : null}

        {rawSources.length > 0 ? (
          <DeepDive summary={`Sources (${rawSources.length})`}>
            <ul className="space-y-1">
              {rawSources.map((src, i) => (
                <li
                  key={i}
                  className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11.5px] text-slate-600"
                >
                  <span className="font-semibold text-[#0F172A]">{src.title}</span>
                  {src.quote ? <span> — “{src.quote}”</span> : null}
                </li>
              ))}
            </ul>
          </DeepDive>
        ) : null}
      </div>

      <section className="mt-3 rounded-xl border border-[#40E0D0]/70 bg-[#40E0D0]/10 p-3">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0f766e]">
          <Layers className="h-3 w-3" /> Check question
        </p>
        <p className="mt-1 text-[12.5px] font-medium leading-5 text-[#0F172A]">
          {lesson.selfCheck.question}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowAnswer((v) => !v)}
            className="rounded-full border border-[#40E0D0] bg-white px-3 py-1 text-[11px] font-semibold text-[#0f766e] hover:bg-[#40E0D0]/15"
          >
            {showAnswer ? 'Hide answer' : 'Show answer'}
          </button>
          <button
            type="button"
            onClick={() =>
              onPinDoubt({
                sourceNodeId: lesson.nodeId,
                anchorId: lesson.nodeId,
                quote: lesson.selfCheck.question,
              })
            }
            className="inline-flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-white px-3 py-1 text-[11px] font-medium text-slate-600 hover:border-[#87CEFA]"
          >
            <Pin className="h-3 w-3" /> Ask in Doubt pane
          </button>
        </div>
        {showAnswer ? (
          <div className="mt-2 text-[12px] leading-5 text-slate-700">
            {(lesson.selfCheck.options ?? []).length > 0 ? (
              <ul className="mb-1.5 list-disc pl-5 text-[11.5px] leading-5 text-slate-600">
                {(lesson.selfCheck.options ?? []).map((opt) => (
                  <li key={opt}>{opt}</li>
                ))}
              </ul>
            ) : null}
            <p className="font-medium text-[#0F172A]">{lesson.selfCheck.answer}</p>
            {lesson.selfCheck.explanation ? (
              <p className="mt-1 text-slate-500">{lesson.selfCheck.explanation}</p>
            ) : null}
          </div>
        ) : null}
      </section>
    </article>
  );
}

export function RoadmapFlow({
  session,
  busy,
  error,
  onOpenNode,
  onCompleteNode,
  onReopenNode,
  onGenerateExamSprint,
  onPinDoubt,
}: LearningFlowProps) {
  const mode = session.mode ?? 'learning';
  const roadmap: Roadmap | null = session.roadmap ?? null;
  const weeks = roadmap?.weeks ?? [];
  const flat = flattenRoadmap(roadmap);
  const progress = nodeProgress(roadmap);
  const activeNode = flat.find((n) => n.node.id === session.activeNodeId)?.node ?? null;
  const activeWeekNumber = useMemo(() => {
    if (!session.activeNodeId || !roadmap) return null;
    for (const week of roadmap.weeks) {
      if (week.days.some((d) => d.nodes.some((n) => n.id === session.activeNodeId))) {
        return week.week;
      }
    }
    return null;
  }, [roadmap, session.activeNodeId]);
  const defaultOpenWeek = useMemo(() => {
    if (activeWeekNumber) return activeWeekNumber;
    const nextWeek = weeks.find((w) =>
      w.days.some((d) => d.nodes.some((n) => n.status !== 'completed' && n.status !== 'locked'))
    );
    return nextWeek?.week ?? weeks[0]?.week ?? null;
  }, [activeWeekNumber, weeks]);
  const [openWeeks, setOpenWeeks] = useState<Set<number>>(
    () => new Set(defaultOpenWeek ? [defaultOpenWeek] : [])
  );
  const weekRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    setOpenWeeks(new Set(defaultOpenWeek ? [defaultOpenWeek] : []));
  }, [defaultOpenWeek, roadmap?.id]);

  const toggleWeek = (weekNumber: number) => {
    setOpenWeeks((prev) => {
      const next = new Set(prev);
      if (next.has(weekNumber)) next.delete(weekNumber);
      else next.add(weekNumber);
      return next;
    });
  };

  const jumpToActive = () => {
    if (!activeWeekNumber) return;
    setOpenWeeks((prev) => new Set(prev).add(activeWeekNumber));
    window.setTimeout(() => {
      weekRefs.current[activeWeekNumber]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const lessonHistory = session.activeNodeId
    ? session.nodeLessons?.[session.activeNodeId] ?? []
    : [];
  const latestLesson = lessonHistory[lessonHistory.length - 1] ?? null;
  const earlierLessons = lessonHistory.slice(0, -1);
  const sprint = session.examSprint ?? null;

  if (!roadmap) return null;

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-[#E2E8F0] bg-white/90 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-[15px] font-bold tracking-tight text-[#0F172A]">
            {roadmap.title}
          </h3>
          {activeNode ? (
            <button
              type="button"
              onClick={jumpToActive}
              className="inline-flex items-center gap-1 rounded-full border border-[#00BFFF] bg-[#00BFFF]/10 px-2.5 py-1 text-[10.5px] font-semibold text-[#0369a1] hover:bg-[#00BFFF]/20"
            >
              Jump to active
            </button>
          ) : null}
        </div>
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
            <span>{weeks.length} weeks</span>
            <span>·</span>
            <span>{progress.total} nodes</span>
            <span>·</span>
            <span>
              {progress.completed}/{progress.total} completed ({progress.percentage}%)
            </span>
            <span>·</span>
            <span>{roadmap.timeframe}</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
            <div
              className="h-full rounded-full bg-[#40E0D0] transition-[width]"
              style={{ width: `${progress.percentage}%` }}
            />
          </div>
        </div>
        {error ? (
          <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
            {error}
          </p>
        ) : null}
      </section>

      {/* Roadmap weeks -> days -> clickable node cards. Completed and locked weeks fold by default. */}
      <section aria-label="Roadmap" className="space-y-3">
        {weeks.map((week) => {
          const weekNodes = week.days.flatMap((d) => d.nodes);
          const done = weekNodes.filter((n) => n.status === 'completed').length;
          const total = weekNodes.length;
          const allLocked = total > 0 && weekNodes.every((n) => n.status === 'locked');
          const isActiveWeek = activeWeekNumber === week.week;
          const isOpen = openWeeks.has(week.week);
          const shortTitle = week.title.replace(/^Week \d+:\s*/, '');
          return (
            <div
              key={week.id}
              ref={(el) => {
                weekRefs.current[week.week] = el;
              }}
              className={`rounded-2xl border p-3 sm:p-3.5 ${
                isActiveWeek ? 'border-[#00BFFF] bg-white' : 'border-[#E2E8F0] bg-white/85'
              }`}
            >
              <button
                type="button"
                onClick={() => toggleWeek(week.week)}
                aria-expanded={isOpen}
                className="flex w-full items-center gap-2 text-left"
              >
                {isOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                )}
                <span className="min-w-0 flex-1 truncate font-display text-[13.5px] font-bold tracking-tight text-[#0F172A]">
                  Week {week.week}: {shortTitle}
                </span>
                <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-slate-500">
                  {done}/{total} done
                </span>
                {isActiveWeek ? (
                  <span className="shrink-0 rounded-full border border-[#00BFFF] bg-[#00BFFF]/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#0369a1]">
                    Active
                  </span>
                ) : allLocked ? (
                  <span className="shrink-0 rounded-full border border-[#E2E8F0] bg-[#F7FAFC] px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-400">
                    Locked
                  </span>
                ) : null}
              </button>
              {week.focus && isOpen ? (
                <p className="mt-1.5 pl-5 text-[10.5px] text-slate-500">{week.focus}</p>
              ) : null}

              {isOpen ? (
                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  {week.days.flatMap((day) =>
                    day.nodes.map((node) => {
                      const isActive = session.activeNodeId === node.id;
                      const locked = node.status === 'locked';
                      return (
                        <div
                          key={node.id}
                          className={`rounded-xl border p-3 transition-colors ${
                            isActive
                              ? 'border-[#00BFFF] bg-[#00BFFF]/5'
                              : 'border-[#E2E8F0] bg-white'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (locked) return;
                              void onOpenNode(node.id);
                            }}
                            disabled={locked || busy}
                            aria-disabled={locked || busy}
                            title={
                              locked
                                ? 'Locked. Complete the prerequisites first.'
                                : 'Click to open a lesson for this node'
                            }
                            className={`flex w-full items-start gap-2 text-left ${
                              locked ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
                            }`}
                          >
                            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#F7FAFC] font-mono text-[10px] text-slate-500 ring-1 ring-[#E2E8F0]">
                              {flat.findIndex((f) => f.node.id === node.id) + 1}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[12.5px] font-semibold leading-5 text-[#0F172A]">
                                {node.title}
                              </span>
                              <span className="mt-0.5 block text-[10.5px] text-slate-500">
                                Day {day.day} · {node.estimatedHours}h
                                {mode === 'exam' ? ` · Exam weight ${node.examWeight}%` : ''}
                              </span>
                            </span>
                            <StatusPill status={node.status} />
                          </button>

                          {mode === 'exam' ? (
                            <div className="mt-2 space-y-1 rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] px-2.5 py-2 text-[10.5px] leading-4 text-slate-600">
                              {node.questionPatterns && node.questionPatterns.length > 0 ? (
                                <p>
                                  <span className="font-semibold text-[#0F172A]">Patterns: </span>
                                  {node.questionPatterns.join(' · ')}
                                </p>
                              ) : null}
                              <p>
                                <span className="font-semibold text-[#0F172A]">Timed drill: </span>
                                {node.timedDrillMinutes ?? 15} min
                              </p>
                            </div>
                          ) : null}

                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                onPinDoubt({
                                  sourceNodeId: node.id,
                                  anchorId: node.id,
                                  quote: node.title,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-[#F7FAFC] px-2 py-0.5 text-[10px] text-slate-600 hover:border-[#87CEFA] hover:bg-white"
                            >
                              <Pin className="h-3 w-3" /> Pin
                            </button>
                            {node.status === 'in_progress' || node.status === 'available' ? (
                              <button
                                type="button"
                                onClick={() => void onCompleteNode(node.id)}
                                disabled={busy}
                                className="inline-flex items-center gap-1 rounded-full border border-[#40E0D0] bg-[#40E0D0]/10 px-2 py-0.5 text-[10px] font-semibold text-[#0f766e] hover:bg-[#40E0D0]/20 disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Mark complete
                              </button>
                            ) : null}
                            {node.status === 'completed' ? (
                              <button
                                type="button"
                                onClick={() => void onReopenNode(node.id)}
                                disabled={busy}
                                className="inline-flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-[#87CEFA] disabled:opacity-50"
                              >
                                <RotateCcw className="h-3 w-3" /> Reopen
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
      </section>

      {/* Exam path: aligned sprint outputs from the same node IDs */}
      {mode === 'exam' && roadmap ? (
        <details className="rounded-2xl border border-[#40E0D0]/70 bg-[#40E0D0]/10 p-4">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0f766e]">
                Exam Path · same node IDs
              </p>
              <h3 className="mt-0.5 truncate font-display text-[14px] font-bold text-[#0F172A]">
                {sprint ? sprint.title : 'Exam weightings, timed drills, weak-concept sprints'}
              </h3>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#0f766e]" />
          </summary>
          <div className="mt-3">
            <button
              type="button"
              onClick={() => void onGenerateExamSprint()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0F172A] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1e293b] disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Target className="h-3.5 w-3.5" />}
              {sprint ? 'Rebuild exam sprint' : 'Build exam sprint'}
            </button>
            {sprint ? (
              <div className="mt-3 space-y-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                    Weightings
                  </p>
                  <div className="mt-1.5 space-y-1.5">
                    {[...(sprint.weightings ?? [])]
                      .sort((a, b) => b.examWeight - a.examWeight)
                      .slice(0, 6)
                      .map((w) => (
                        <div key={w.nodeId} className="flex items-center gap-2 text-[11.5px]">
                          <span className="w-10 shrink-0 font-mono text-[10px] tabular-nums text-slate-500">
                            {w.examWeight}%
                          </span>
                          <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white">
                            <div
                              className="h-full rounded-full bg-[#00BFFF]"
                              style={{ width: `${Math.min(100, w.examWeight * 3)}%` }}
                            />
                          </div>
                          <span className="min-w-0 max-w-[55%] truncate text-slate-700">
                            {w.title || w.nodeId}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(sprint.timedDrills ?? []).map((drill) => (
                    <div key={drill.id} className="rounded-xl border border-[#E2E8F0] bg-white p-3">
                      <p className="text-[12px] font-semibold text-[#0F172A]">
                        {drill.title} · {drill.minutes} min
                      </p>
                      <p className="mt-1 font-mono text-[10px] text-slate-400">
                        {drill.nodeIds.join(', ')}
                      </p>
                      <ul className="mt-1.5 space-y-1">
                        {(drill.questions ?? []).slice(0, 4).map((q, i) => (
                          <li key={i} className="text-[11px] leading-5 text-slate-600">
                            • {q}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
                {(sprint.weakConceptSprint ?? []).length > 0 ? (
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                      Weak-concept sprint
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {(sprint.weakConceptSprint ?? []).map((w) => (
                        <li
                          key={w.nodeId}
                          className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] leading-5 text-slate-600"
                        >
                          <span className="font-mono text-[10px] text-slate-400">{w.nodeId}</span>{' '}
                          <span className="font-semibold text-[#0F172A]">{w.drill}</span>
                          {w.reason ? <span> — {w.reason}</span> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="mt-2 text-[11.5px] leading-5 text-slate-600">
                Build the sprint to turn this roadmap into exam weightings, timed drills, and a
                weak-concept list. Node IDs stay the same.
              </p>
            )}
          </div>
        </details>
      ) : null}

      {/* Active node lesson stream. Only the latest lesson stays open; older ones fold. */}
      {activeNode ? (
        <section aria-label="Node lessons" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                Active node · {activeNode.id.toUpperCase()}
              </p>
              <h3 className="mt-0.5 truncate font-display text-[14px] font-bold tracking-tight text-[#0F172A]">
                {activeNode.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => void onOpenNode(activeNode.id)}
              disabled={busy || activeNode.status === 'locked'}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#87CEFA]/70 bg-white px-3 py-1.5 text-[11px] font-semibold text-[#0369a1] hover:bg-[#87CEFA]/15 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <BookOpenCheck className="h-3.5 w-3.5" />}
              Generate another lesson
            </button>
          </div>
          {!latestLesson ? (
            <p className="rounded-xl border border-dashed border-[#E2E8F0] bg-white/60 px-3 py-4 text-center text-[11.5px] text-slate-500">
              Click the node to generate its lesson. New lessons are appended; older node notes stay.
            </p>
          ) : (
            <>
              {earlierLessons.map((lesson, i) => (
                <details
                  key={`${lesson.generatedAt}-${i}`}
                  className="group rounded-2xl border border-[#E2E8F0] bg-white/85"
                >
                  <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 [&::-webkit-details-marker]:hidden">
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-open:rotate-90" />
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] font-semibold text-slate-600">
                      {(lesson.nodeId || activeNode.id).toUpperCase()} · {lesson.title}
                    </span>
                    <span className="shrink-0 text-[10px] text-slate-400">Earlier lesson {i + 1}</span>
                  </summary>
                  <div className="border-t border-[#E2E8F0] p-3">
                    <LessonCard
                      lesson={lesson}
                      index={i}
                      node={activeNode}
                      onPinDoubt={onPinDoubt}
                    />
                  </div>
                </details>
              ))}
              <LessonCard
                key={`${latestLesson.generatedAt}-${lessonHistory.length}`}
                lesson={latestLesson}
                index={lessonHistory.length - 1}
                node={activeNode}
                onPinDoubt={onPinDoubt}
              />
            </>
          )}
        </section>
      ) : null}
    </div>
  );
}

export function ContinuationChatDock({
  session,
  busy,
  onSendChat,
  onClearNodeTag,
  onRevise,
}: {
  session: WorkspaceSession;
  busy: boolean;
  onSendChat: (message: string) => Promise<void>;
  onClearNodeTag?: () => Promise<void>;
  onRevise?: (payload: { instruction?: string }) => Promise<void>;
}) {
  const [message, setMessage] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [reviseMode, setReviseMode] = useState(false);
  const activeNodeId = session.activeNodeId || '';
  const activeEntry = findRoadmapNode(session.roadmap, activeNodeId);
  const taggedTitle = activeEntry?.node.title || activeNodeId;

  const send = async () => {
    const text = message.trim();
    if (!text || busy) return;
    setMessage('');
    setChatError(null);
    try {
      if (reviseMode && onRevise) {
        await onRevise({ instruction: text });
      } else {
        await onSendChat(text);
      }
    } catch (err) {
      setMessage(text);
      setChatError((err as Error).message || 'Could not send this message.');
    }
  };

  return (
    <div className="mb-2">
      {activeNodeId && !reviseMode ? (
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
          <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#00BFFF] bg-[#00BFFF]/10 px-2 py-0.5 text-[10.5px] font-semibold text-[#0369a1]">
            <span className="truncate">Tagged: {taggedTitle}</span>
            <button
              type="button"
              onClick={() => void onClearNodeTag?.()}
              aria-label="Remove node tag"
              title="Remove node tag and ask a general question"
              className="rounded-full p-0.5 text-slate-400 hover:bg-white hover:text-slate-700"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
          <span className="text-[10px] text-slate-400">
            Your message will use this node as context.
          </span>
        </div>
      ) : null}

      <div className="flex items-center gap-2">
        {onRevise ? (
          <button
            type="button"
            onClick={() => setReviseMode((v) => !v)}
            aria-pressed={reviseMode}
            title="Switch between chat and document revision"
            className={`inline-flex h-9 shrink-0 items-center rounded-xl border px-2.5 text-[11px] font-semibold transition-colors ${
              reviseMode
                ? 'border-[#00BFFF] bg-[#00BFFF]/15 text-[#0369a1]'
                : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-[#87CEFA]'
            }`}
          >
            {reviseMode ? 'Revise' : 'Chat'}
          </button>
        ) : null}
        <input
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder={
            reviseMode
              ? 'Describe the change you want, e.g. "Make this shorter"...'
              : activeNodeId
                ? `Ask about "${taggedTitle}" or continue the chat...`
                : 'Ask a question, or type a goal like "I want to learn DevOps"...'
          }
          aria-label={reviseMode ? 'Revision instruction' : 'Center chat message'}
          className="h-9 min-w-0 flex-1 rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] px-3 text-[12.5px] text-[#0F172A] placeholder:text-slate-400 focus:border-[#00BFFF] focus:outline-none"
          disabled={busy}
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={busy || !message.trim()}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] bg-[#0F172A] px-3.5 text-[12px] font-semibold text-white transition-colors hover:bg-[#1e293b] disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizonal className="h-4 w-4" />}
          <span className="hidden sm:inline">{reviseMode ? 'Revise' : 'Send'}</span>
        </button>
      </div>
      {chatError ? <p className="mt-1 text-[11px] text-rose-600">{chatError}</p> : null}
    </div>
  );
}
