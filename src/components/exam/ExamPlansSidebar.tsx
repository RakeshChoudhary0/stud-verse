import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Archive,
  CalendarClock,
  Copy,
  FlaskConical,
  FolderOpen,
  Plus,
  RotateCcw,
  Target,
  Trash2,
} from 'lucide-react';
import type { ExamPlanStatus, ExamSprintPlanRecord } from '../../types/study';
import {
  computePlanReadinessPercent,
  getDaysLeftInfo,
  getEffectivePlanStatus,
} from '../../lib/examPlanStore';
import { ConfirmModal } from '../ConfirmModal';
import { CountUpNumber, EmptyBookIllustration } from '../polish/MotionPrimitives';

type SidebarPlanTab = 'active' | 'previous' | 'archived';

interface ExamPlansSidebarProps {
  plans: ExamSprintPlanRecord[];
  activePlanId: string | null;
  onNewPlan: () => void;
  onOpenPlan: (plan: ExamSprintPlanRecord) => void;
  onDuplicatePlan: (plan: ExamSprintPlanRecord) => void;
  onArchivePlan: (id: string) => void;
  onRestorePlan: (id: string) => void;
  onDeletePlan: (plan: ExamSprintPlanRecord) => void;
  onLoadSampleExam: () => void;
}

export function ExamPlansSidebar({
  plans,
  activePlanId,
  onNewPlan,
  onOpenPlan,
  onDuplicatePlan,
  onArchivePlan,
  onRestorePlan,
  onDeletePlan,
  onLoadSampleExam,
}: ExamPlansSidebarProps) {
  const [tab, setTab] = useState<SidebarPlanTab>('active');
  const [deletingPlan, setDeletingPlan] = useState<ExamSprintPlanRecord | null>(null);

  const grouped = useMemo(() => {
    const active: ExamSprintPlanRecord[] = [];
    const previous: ExamSprintPlanRecord[] = [];
    const archived: ExamSprintPlanRecord[] = [];
    for (const plan of plans) {
      const effective: ExamPlanStatus = getEffectivePlanStatus(plan);
      if (effective === 'archived') archived.push(plan);
      else if (effective === 'completed') previous.push(plan);
      else active.push(plan);
    }
    return { active, previous, archived };
  }, [plans]);

  const visible = grouped[tab];
  const tabs: Array<{ id: SidebarPlanTab; label: string; count: number }> = [
    { id: 'active', label: 'Active', count: grouped.active.length },
    { id: 'previous', label: 'Previous', count: grouped.previous.length },
    { id: 'archived', label: 'Archived', count: grouped.archived.length },
  ];

  const handleConfirmDelete = () => {
    if (!deletingPlan) return;
    const target = deletingPlan;
    setDeletingPlan(null);
    onDeletePlan(target);
  };

  const activePlan = plans.find((p) => p.id === activePlanId) ?? null;

  return (
    <aside className="flex h-full min-h-0 w-full shrink-0 flex-col border-b border-[#E2E8F0] bg-white min-[1100px]:w-[260px] min-[1100px]:border-b-0 min-[1100px]:border-r">
      {/* Shifted Exam Sprint card */}
      <div className="shrink-0 border-b border-[#E2E8F0] px-3.5 pt-3.5 pb-3">
        <div className="rounded-xl border border-[#87CEFA] bg-[#87CEFA]/12 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0F172A]">
              <Target className="h-3.5 w-3.5 text-[#0369a1]" />
              Exam Sprint
            </span>
          </div>
          {activePlan ? (
            (() => {
              const daysInfo = getDaysLeftInfo(activePlan.examDate);
              const readiness = computePlanReadinessPercent(activePlan);
              const pct = Math.max(0, Math.min(100, readiness.percent));
              return (
                <button
                  type="button"
                  onClick={() => onOpenPlan(activePlan)}
                  className="mt-2 block w-full text-left cursor-pointer group"
                >
                  <p className="truncate text-[13px] font-semibold text-[#0F172A] group-hover:text-[#0369a1] transition-colors">
                    {activePlan.subjectName.trim() || 'Untitled Exam'}
                  </p>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span className="inline-flex items-center gap-1 truncate">
                      <CalendarClock className="h-3 w-3 shrink-0 text-slate-400" />
                      {daysInfo.label}
                    </span>
                    <span className="font-semibold tabular-nums text-[#0F172A]">
                      {pct}% ready
                    </span>
                  </div>
                  <div
                    className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white"
                    role="progressbar"
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Exam readiness"
                  >
                    <div
                      className="h-full rounded-full bg-[#40E0D0] transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              );
            })()
          ) : (
            <div className="mt-2">
              <p className="text-[11px] leading-4 text-slate-600">
                Rank past papers and track exam readiness.
              </p>
              <button
                type="button"
                onClick={onNewPlan}
                className="mt-2.5 w-full rounded-lg bg-[#00BFFF] px-3 py-1.5 text-[12px] font-semibold text-[#0F172A] transition-colors hover:bg-[#00a6e0] cursor-pointer"
              >
                Create exam plan
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Header + New Plan */}
      <div className="shrink-0 space-y-3 border-b border-[#E2E8F0] px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-[15px] font-bold tracking-tight text-[#0F172A]">
            My Plans
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-slate-400">
            {plans.length}
          </span>
        </div>

        <button
          type="button"
          onClick={onNewPlan}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#00BFFF] px-3 py-2 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#00a6e0] cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          New plan
        </button>

        {/* Active / Previous / Archived tabs with spring pill */}
        <div
          role="tablist"
          aria-label="Exam plan status"
          className="relative grid grid-cols-3 gap-0.5 rounded-[10px] border border-[#E2E8F0] bg-[#F7FAFC] p-0.5"
        >
          {tabs.map((item) => {
            const selected = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setTab(item.id)}
                className={`relative z-10 rounded-[8px] px-1.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  selected ? 'text-[#0F172A]' : 'text-slate-500 hover:text-[#0F172A]'
                }`}
              >
                {selected ? (
                  <motion.span
                    layoutId="exam-plan-status-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-0 -z-10 rounded-[8px] bg-white elev-hairline"
                  />
                ) : null}
                {item.label}{' '}
                <span className="font-mono text-[10px] tabular-nums text-slate-400">
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Plan cards list */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-3">
        {visible.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-[#E2E8F0] bg-[#F7FAFC] px-3 py-6 text-center flex flex-col items-center gap-2">
            <EmptyBookIllustration className="h-12 w-12 opacity-90" />
            <p className="text-[12px] font-semibold text-[#0F172A]">
              No {tab} plans
            </p>
            <p className="text-[12px] leading-4 text-slate-500">
              {tab === 'active'
                ? 'Create a plan or load the sample exam below.'
                : tab === 'previous'
                ? 'Completed exams appear here automatically.'
                : 'Archived plans are stored here.'}
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {visible.map((plan) => {
              const isSelected = activePlanId === plan.id;
              const daysInfo = getDaysLeftInfo(plan.examDate);
              const readiness = computePlanReadinessPercent(plan);
              const effectiveStatus = getEffectivePlanStatus(plan);
              const pct = Math.max(0, Math.min(100, readiness.percent));

              return (
                <li
                  key={plan.id}
                  className="relative rounded-[12px] border border-[#E2E8F0] bg-white p-2.5 transition-colors hover:border-[#87CEFA]/70"
                >
                  {isSelected ? (
                    <motion.div
                      layoutId="exam-active-plan-highlight"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[12px] border border-[#87CEFA] bg-[#87CEFA]/15"
                    />
                  ) : null}
                  <div className="relative z-10">
                  <button
                    type="button"
                    onClick={() => onOpenPlan(plan)}
                    className="block w-full text-left cursor-pointer"
                  >
                    <p className="truncate text-[12.5px] font-semibold text-[#0F172A]">
                      {plan.subjectName.trim() || 'Untitled Exam'}
                    </p>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[10.5px] text-slate-500">
                      <span className="inline-flex min-w-0 items-center gap-1 truncate">
                        <CalendarClock className="h-3 w-3 shrink-0 text-slate-400" />
                        <span
                          className={
                            daysInfo.isOver
                              ? 'text-slate-500'
                              : daysInfo.days !== null && daysInfo.days <= 3
                              ? 'font-medium text-red-600'
                              : 'text-slate-600'
                          }
                        >
                          {daysInfo.label}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono font-semibold tabular-nums text-[#0F172A]">
                        <CountUpNumber value={pct} suffix="%" />
                      </span>
                    </div>
                    <div
                      className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80"
                      role="progressbar"
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`Readiness for ${plan.subjectName || 'Untitled Exam'}`}
                    >
                      <div
                        className="h-full rounded-full bg-[#40E0D0] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>

                  {/* Action bar: Open / Duplicate / Archive or Restore / Delete */}
                  <div className="mt-2 flex items-center justify-between gap-1 border-t border-[#E2E8F0]/70 pt-2">
                    <button
                      type="button"
                      onClick={() => onOpenPlan(plan)}
                      title="Open plan"
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10.5px] font-semibold text-[#0369a1] hover:bg-white transition-colors cursor-pointer"
                    >
                      <FolderOpen className="h-3 w-3" />
                      Open
                    </button>

                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => onDuplicatePlan(plan)}
                        title="Duplicate plan"
                        aria-label={`Duplicate ${plan.subjectName || 'Untitled Exam'}`}
                        className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-[#0F172A] transition-colors cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                      </button>

                      {effectiveStatus === 'archived' ? (
                        <button
                          type="button"
                          onClick={() => onRestorePlan(plan.id)}
                          title="Restore plan"
                          aria-label={`Restore ${plan.subjectName || 'Untitled Exam'}`}
                          className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-[#0f766e] transition-colors cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onArchivePlan(plan.id)}
                          title="Archive plan"
                          aria-label={`Archive ${plan.subjectName || 'Untitled Exam'}`}
                          className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-[#0F172A] transition-colors cursor-pointer"
                        >
                          <Archive className="h-3 w-3" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setDeletingPlan(plan)}
                        title="Delete plan"
                        aria-label={`Delete ${plan.subjectName || 'Untitled Exam'}`}
                        className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Pinned Load sample exam button */}
      <div className="shrink-0 border-t border-[#E2E8F0] bg-[#F7FAFC] p-3">
        <button
          type="button"
          onClick={onLoadSampleExam}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#87CEFA] bg-[#87CEFA]/20 px-3 py-2 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#87CEFA]/35 cursor-pointer"
        >
          <FlaskConical className="h-3.5 w-3.5 text-[#0369a1]" />
          Load sample exam
        </button>
      </div>

      <ConfirmModal
        open={Boolean(deletingPlan)}
        title="Delete exam plan?"
        description="This deletes the plan, answers and progress. This can't be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        destructive
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingPlan(null)}
      />
    </aside>
  );
}
