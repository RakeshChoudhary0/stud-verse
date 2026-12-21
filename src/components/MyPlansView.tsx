import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  MoreVertical,
  FolderOpen,
  Copy,
  Pencil,
  Archive,
  RotateCcw,
  Trash2,
  Calendar,
  Clock,
  BookOpen,
  X,
} from 'lucide-react';
import type { ExamPlanStatus, ExamSprintPlanRecord, LanguageCode } from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import {
  computePlanReadinessPercent,
  getDaysLeftInfo,
  getEffectivePlanStatus,
} from '../lib/examPlanStore';
import { ConfirmModal } from './ConfirmModal';

interface MyPlansViewProps {
  t: TranslationDict;
  uiLanguage: LanguageCode;
  plans: ExamSprintPlanRecord[];
  onCreateNew: () => void;
  onLoadSampleExam: () => void;
  onOpenPlan: (plan: ExamSprintPlanRecord) => void;
  onDuplicatePlan: (plan: ExamSprintPlanRecord) => void;
  onRenamePlan: (id: string, nextName: string) => void;
  onArchivePlan: (id: string) => void;
  onRestorePlan: (id: string) => void;
  onDeletePlan: (plan: ExamSprintPlanRecord) => void;
}

function formatDate(isoOrDate: string, lang: LanguageCode): string {
  if (!isoOrDate) return '—';
  const locale = lang === 'hi' ? 'hi-IN' : lang === 'mr' ? 'mr-IN' : 'en-US';
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)
    ? new Date(`${isoOrDate}T00:00:00`)
    : new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return isoOrDate;
  return parsed.toLocaleDateString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatRelativeOrDate(iso: string, lang: LanguageCode): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  const diffMs = Date.now() - parsed.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return formatDate(iso, lang);
}

type PlanTab = 'active' | 'previous' | 'archived';

export const MyPlansView: React.FC<MyPlansViewProps> = ({
  t,
  uiLanguage,
  plans,
  onCreateNew,
  onLoadSampleExam,
  onOpenPlan,
  onDuplicatePlan,
  onRenamePlan,
  onArchivePlan,
  onRestorePlan,
  onDeletePlan,
}) => {
  const [activeTab, setActiveTab] = useState<PlanTab>('active');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [renamingPlan, setRenamingPlan] = useState<ExamSprintPlanRecord | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deletingPlan, setDeletingPlan] = useState<ExamSprintPlanRecord | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  // Close kebab menu on outside click or Escape
  useEffect(() => {
    if (!openMenuId) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuId(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openMenuId]);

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

  const visiblePlans = grouped[activeTab];

  const startRename = (plan: ExamSprintPlanRecord) => {
    setOpenMenuId(null);
    setRenameDraft(plan.subjectName || '');
    setRenamingPlan(plan);
  };

  const submitRename = (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingPlan) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    onRenamePlan(renamingPlan.id, trimmed);
    setRenamingPlan(null);
  };

  const confirmDelete = () => {
    if (!deletingPlan) return;
    const target = deletingPlan;
    setDeletingPlan(null);
    onDeletePlan(target);
  };

  const tabs: Array<{ id: PlanTab; label: string; count: number }> = [
    { id: 'active', label: t.myPlans.tabActive, count: grouped.active.length },
    { id: 'previous', label: t.myPlans.tabPrevious, count: grouped.previous.length },
    { id: 'archived', label: t.myPlans.tabArchived, count: grouped.archived.length },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-50">
            {t.myPlans.title}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t.myPlans.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onLoadSampleExam}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70 transition-colors cursor-pointer whitespace-nowrap"
          >
            {t.examSprint.loadSampleExam}
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            {t.myPlans.newPlanBtn}
          </button>
        </div>
      </header>

      {/* Tabs: Active / Previous / Archived */}
      <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        <div className="flex items-center gap-6" role="tablist" aria-label="Exam plan categories">
          {tabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`relative pb-3 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer flex items-center gap-2 ${
                  selected
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span>{tab.label}</span>
                <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
                  {tab.count}
                </span>
                {selected && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-full" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty State — No plans exist at all */}
      {plans.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/60 px-6 py-14 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
            <BookOpen className="h-6 w-6" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
              {t.myPlans.emptyTitle}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {t.myPlans.emptyDesc}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onCreateNew}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {t.myPlans.newPlanBtn}
            </button>
            <button
              type="button"
              onClick={onLoadSampleExam}
              className="px-5 py-2.5 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {t.examSprint.loadSampleExam}
            </button>
          </div>
        </div>
      ) : visiblePlans.length === 0 ? (
        /* Empty tab state */
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
          {activeTab === 'active'
            ? t.myPlans.emptyActive
            : activeTab === 'previous'
            ? t.myPlans.emptyPrevious
            : t.myPlans.emptyArchived}
        </div>
      ) : (
        /* Plan Cards Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visiblePlans.map((plan) => {
            const daysInfo = getDaysLeftInfo(plan.examDate);
            const readiness = computePlanReadinessPercent(plan);
            const effectiveStatus = getEffectivePlanStatus(plan);
            const isMenuOpen = openMenuId === plan.id;
            const totalQuestions = plan.questions?.clusters.length ?? 0;
            const barColor =
              readiness.percent >= 70
                ? 'bg-emerald-500'
                : readiness.percent >= 35
                ? 'bg-amber-500'
                : 'bg-blue-600 dark:bg-blue-500';

            return (
              <article
                key={plan.id}
                className="group relative flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 transition-colors hover:border-blue-300 dark:hover:border-blue-800/80"
              >
                {/* Top row: Subject + Kebab Menu */}
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenPlan(plan)}
                    className="text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate">
                      {plan.subjectName.trim() || t.myPlans.untitled}
                    </h2>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3 shrink-0" />
                        {plan.examDate ? formatDate(plan.examDate, uiLanguage) : 'No date'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-medium tabular-nums ${
                          daysInfo.isOver
                            ? 'text-slate-600 dark:text-slate-300'
                            : daysInfo.days !== null && daysInfo.days <= 3
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-blue-700 dark:text-blue-400'
                        }`}
                      >
                        {daysInfo.label}
                      </span>
                    </p>
                  </button>

                  {/* Action Menu */}
                  <div
                    className="relative shrink-0"
                    ref={isMenuOpen ? menuContainerRef : undefined}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId(isMenuOpen ? null : plan.id);
                      }}
                      aria-label={`Actions for ${plan.subjectName || t.myPlans.untitled}`}
                      aria-haspopup="menu"
                      aria-expanded={isMenuOpen}
                      className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>

                    {isMenuOpen && (
                      <div
                        role="menu"
                        className="absolute right-0 top-9 z-30 w-44 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 shadow-lg"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null);
                            onOpenPlan(plan);
                          }}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                          {t.myPlans.actionOpen}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null);
                            onDuplicatePlan(plan);
                          }}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          {t.myPlans.actionDuplicate}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => startRename(plan)}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          {t.myPlans.actionRename}
                        </button>
                        {effectiveStatus === 'archived' ? (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
                              onRestorePlan(plan.id);
                            }}
                            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            {t.myPlans.actionRestore}
                          </button>
                        ) : (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
                              onArchivePlan(plan.id);
                            }}
                            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Archive className="h-3.5 w-3.5" />
                            {t.myPlans.actionArchive}
                          </button>
                        )}
                        <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null);
                            setDeletingPlan(plan);
                          }}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {t.myPlans.actionDelete}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Readiness Progress */}
                <button
                  type="button"
                  onClick={() => onOpenPlan(plan)}
                  className="mt-5 w-full text-left space-y-2 cursor-pointer"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">
                      {t.myPlans.readinessLabel}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {readiness.percent}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${readiness.percent}%` }}
                    />
                  </div>
                </button>

                {/* Footer metadata */}
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-400 dark:text-slate-500">
                  <span className="inline-flex items-center gap-1 truncate">
                    <Clock className="h-3 w-3 shrink-0" />
                    {t.myPlans.updatedLabel} {formatRelativeOrDate(plan.updatedAt, uiLanguage)}
                  </span>
                  <span className="font-mono tabular-nums shrink-0">
                    {totalQuestions > 0
                      ? `${totalQuestions} Qs`
                      : plan.sources.notes.trim().length > 0
                      ? 'Draft'
                      : 'Empty'}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Rename Modal */}
      {renamingPlan && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rename-plan-title"
          onClick={() => setRenamingPlan(null)}
        >
          <form
            onSubmit={submitRename}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-4">
              <h3
                id="rename-plan-title"
                className="text-lg font-semibold text-slate-900 dark:text-slate-100"
              >
                {t.myPlans.renameTitle}
              </h3>
              <button
                type="button"
                onClick={() => setRenamingPlan(null)}
                aria-label={t.common.cancel}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label
                htmlFor="rename-plan-input"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
              >
                {t.examSprint.subjectLabel}
              </label>
              <input
                id="rename-plan-input"
                type="text"
                autoFocus
                required
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>
            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => setRenamingPlan(null)}
                className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
              >
                {t.common.save}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal — exact required message */}
      <ConfirmModal
        open={Boolean(deletingPlan)}
        title={t.myPlans.deleteTitle}
        description="This deletes the plan, answers and progress. This can't be undone."
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        destructive
        onConfirm={confirmDelete}
        onCancel={() => setDeletingPlan(null)}
      />
    </div>
  );
};
