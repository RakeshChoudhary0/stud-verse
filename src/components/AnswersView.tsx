import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Loader2,
  Plus,
  Quote,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AnswerStyle,
  AnswersMode,
  ExamAnswerConfidence,
  ExamAnswerData,
  ExamSprintPlanRecord,
  ImportantQuestionItem,
  LanguageCode,
  PracticeAttemptRecord,
  QuestionImportance,
  QuickAnswerEntry,
  SessionAnswersData,
} from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { LANGUAGE_OPTIONS } from '../i18n/translations';
import { api } from '../lib/api';
import { createClientId } from '../lib/storage';
import { textFingerprint } from '../lib/text';
import { formatAllAnswersText, formatSingleAnswerText } from '../lib/answerFormat';
import { getEffectivePlanStatus } from '../lib/examPlanStore';
import {
  formatScoreTrail,
  loadAllPracticeAttemptsMap,
  makeQuickPracticeKey,
} from '../lib/practiceStore';
import { EmptyMaterialPrompt } from './EmptyMaterialPrompt';
import {
  WriteItYourselfModal,
  type WritePracticeTarget,
} from './WriteItYourselfModal';

interface AnswersViewProps {
  t: TranslationDict;
  hasMaterial: boolean;
  title: string;
  content: string;
  explanationLanguage: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  answersData: SessionAnswersData | null;
  onUpdateAnswersData: (next: SessionAnswersData) => void;
  examPlans: ExamSprintPlanRecord[];
  onSaveQuestionToPlan: (
    planId: string | 'new',
    item: ImportantQuestionItem,
    answer: ExamAnswerData,
    confidence?: ExamAnswerConfidence
  ) => string;
  onOpenInReader: (
    questionId: string,
    opts?: { quote?: string | null; studyAll?: boolean }
  ) => void;
  onGoToStudySpace: () => void;
  onLoadDemo: () => void;
}

const MAX_CUSTOM_QUESTIONS = 10;
const CONCURRENCY = 2;

function createInitialData(content: string): SessionAnswersData {
  return {
    mode: 'auto',
    sourceHash: textFingerprint(content),
    questions: [],
    customQuestionsText: '',
    entries: {},
    style: 'exam',
    marksMode: 'auto',
    questionCount: 8,
    updatedAt: new Date().toISOString(),
  };
}

export const AnswersView: React.FC<AnswersViewProps> = ({
  t,
  hasMaterial,
  title,
  content,
  explanationLanguage,
  onChangeLanguage,
  answersData,
  onUpdateAnswersData,
  examPlans,
  onSaveQuestionToPlan,
  onOpenInReader,
  onGoToStudySpace,
  onLoadDemo,
}) => {
  const data = useMemo(
    () => answersData ?? createInitialData(content),
    [answersData, content]
  );

  const currentHash = useMemo(() => textFingerprint(content), [content]);
  const textChanged = Boolean(
    hasMaterial &&
      answersData &&
      answersData.sourceHash &&
      answersData.sourceHash !== currentHash &&
      (answersData.questions.length > 0 || Object.keys(answersData.entries).length > 0)
  );

  const [finding, setFinding] = useState(false);
  const [findError, setFindError] = useState<string | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);
  const [isGeneratingBatch, setIsGeneratingBatch] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);

  // Save-to-plan modal state
  const [savingTarget, setSavingTarget] = useState<{
    item: ImportantQuestionItem;
    answer: ExamAnswerData;
    confidence?: ExamAnswerConfidence;
  } | null>(null);
  const [savedNoticeId, setSavedNoticeId] = useState<string | null>(null);
  const [practiceTarget, setPracticeTarget] = useState<WritePracticeTarget | null>(null);
  const [attemptsMap, setAttemptsMap] = useState<Record<string, PracticeAttemptRecord[]>>(() =>
    loadAllPracticeAttemptsMap()
  );

  const activePlans = useMemo(
    () => examPlans.filter((p) => getEffectivePlanStatus(p) !== 'archived'),
    [examPlans]
  );

  if (!hasMaterial) {
    return (
      <EmptyMaterialPrompt
        title={t.common.noMaterialTitle}
        description={t.common.noMaterialDesc}
        actionLabel={t.common.goToStudySpace}
        demoLabel={t.common.loadDemo}
        onGoToStudySpace={onGoToStudySpace}
        onLoadDemo={onLoadDemo}
      />
    );
  }

  const commit = (patch: Partial<SessionAnswersData>, keepHash = true) => {
    onUpdateAnswersData({
      ...data,
      ...patch,
      sourceHash: keepHash ? data.sourceHash || currentHash : currentHash,
      updatedAt: new Date().toISOString(),
    });
  };

  // Keep a mutable latest-snapshot ref pattern inside async concurrency loops
  const runBatch = async (
    targetQuestions: ImportantQuestionItem[],
    baseData: SessionAnswersData,
    style: AnswerStyle,
    autoMarks: boolean
  ) => {
    if (targetQuestions.length === 0) return;

    setIsGeneratingBatch(true);
    let latestEntries: Record<string, QuickAnswerEntry> = { ...baseData.entries };

    for (const q of targetQuestions) {
      latestEntries[q.id] = {
        questionId: q.id,
        answer: latestEntries[q.id]?.answer ?? null,
        status: 'waiting',
        error: undefined,
        confidence: latestEntries[q.id]?.confidence,
        style,
      };
    }

    const pushState = () => {
      onUpdateAnswersData({
        ...baseData,
        sourceHash: currentHash,
        style,
        entries: { ...latestEntries },
        updatedAt: new Date().toISOString(),
      });
    };

    pushState();

    // Concurrency pool: exactly 2 requests at a time
    let cursor = 0;
    const worker = async () => {
      while (cursor < targetQuestions.length) {
        const idx = cursor++;
        const q = targetQuestions[idx];

        latestEntries[q.id] = {
          ...latestEntries[q.id],
          status: 'writing',
          error: undefined,
        };
        pushState();

        try {
          const answer = await api.generateExamAnswer({
            questionId: q.id,
            question: q.question,
            marks: q.marks,
            notes: content,
            language: explanationLanguage,
            style,
            autoMarks,
          });
          latestEntries[q.id] = {
            ...latestEntries[q.id],
            answer,
            status: 'done',
            error: undefined,
            style,
          };
        } catch (err) {
          latestEntries[q.id] = {
            ...latestEntries[q.id],
            status: 'failed',
            error: (err as Error).message || 'Could not generate answer.',
            style,
          };
        }
        pushState();
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, targetQuestions.length) }, () => worker())
    );
    setIsGeneratingBatch(false);
  };

  const handleFindQuestions = async () => {
    setFinding(true);
    setFindError(null);
    const marksModeForApi: 'auto' | '2' | '5' | '10' =
      data.marksMode === '2' || data.marksMode === '5' || data.marksMode === '10'
        ? data.marksMode
        : 'auto';

    try {
      const picked = await api.generateImportantQuestions({
        content,
        count: data.questionCount,
        marksMode: marksModeForApi,
        language: explanationLanguage,
      });
      const prepared = picked.map((q) => ({ ...q, selected: true }));
      commit(
        {
          mode: 'auto',
          questions: prepared,
          entries: {},
        },
        false
      );
    } catch (err) {
      setFindError((err as Error).message || 'Could not pick important questions.');
    } finally {
      setFinding(false);
    }
  };

  const handleGenerateSelected = async () => {
    const selected = data.questions.filter(
      (q) => q.selected !== false && q.question.trim().length >= 3
    );
    if (selected.length === 0) return;
    await runBatch(selected, data, data.style, data.marksMode === 'auto');
  };

  const handleGenerateCustom = async () => {
    const lines = data.customQuestionsText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      setCustomError(t.answersTab.customEmptyError);
      return;
    }
    if (lines.length > MAX_CUSTOM_QUESTIONS) {
      setCustomError(t.answersTab.customMaxError);
      return;
    }
    setCustomError(null);

    const autoMarks = data.marksMode === 'auto';
    const fixedMarks = autoMarks ? 5 : Number(data.marksMode) || 5;

    const customItems: ImportantQuestionItem[] = lines.map((qText, i) => ({
      id: `cq-${createClientId().slice(0, 8)}-${i + 1}`,
      question: qText,
      marks: fixedMarks,
      topic: title.trim() || 'Custom Question',
      importance: 'should',
      reason: 'Added by you',
      selected: true,
    }));

    const nextBase: SessionAnswersData = {
      ...data,
      mode: 'custom',
      sourceHash: currentHash,
      questions: customItems,
      entries: {},
      updatedAt: new Date().toISOString(),
    };
    onUpdateAnswersData(nextBase);
    await runBatch(customItems, nextBase, data.style, autoMarks);
  };

  const handleRetryOrRegenerate = async (item: ImportantQuestionItem) => {
    await runBatch([item], data, data.style, data.marksMode === 'auto');
  };

  const handleUpdateQuestion = (id: string, patch: Partial<ImportantQuestionItem>) => {
    commit({
      questions: data.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    });
  };

  const handleDeleteQuestion = (id: string) => {
    const nextEntries = { ...data.entries };
    delete nextEntries[id];
    commit({
      questions: data.questions.filter((q) => q.id !== id),
      entries: nextEntries,
    });
  };

  const handleAddOwnQuestion = () => {
    const newItem: ImportantQuestionItem = {
      id: `own-${createClientId().slice(0, 8)}`,
      question: '',
      marks: data.marksMode === 'auto' ? 5 : Number(data.marksMode) || 5,
      topic: title.trim() || 'General',
      importance: 'should',
      reason: 'Added by you',
      selected: true,
    };
    commit({ questions: [...data.questions, newItem] });
  };

  const handleSetConfidence = (questionId: string, confidence: ExamAnswerConfidence) => {
    const entry = data.entries[questionId];
    if (!entry) return;
    commit({
      entries: {
        ...data.entries,
        [questionId]: { ...entry, confidence },
      },
    });
  };

  const handleCopyOne = async (item: ImportantQuestionItem, answer: ExamAnswerData) => {
    try {
      await navigator.clipboard.writeText(
        formatSingleAnswerText(item.question, item.marks, answer)
      );
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyAll = async () => {
    const txt = formatAllAnswersText(title, data.questions, data.entries);
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleDownloadTxt = () => {
    const txt = formatAllAnswersText(title, data.questions, data.entries);
    if (!txt) return;
    const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = (title.trim() || 'studyverse-answers')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    a.download = `${slug || 'studyverse'}-answers.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Batch progress metrics
  const trackedEntries = data.questions
    .map((q) => data.entries[q.id])
    .filter((e): e is QuickAnswerEntry => Boolean(e));
  const totalTracked = trackedEntries.length;
  const doneCount = trackedEntries.filter((e) => e.status === 'done').length;
  const failedCount = trackedEntries.filter((e) => e.status === 'failed').length;
  const completedCount = doneCount + failedCount;
  const progressPct = totalTracked > 0 ? Math.round((completedCount / totalTracked) * 100) : 0;

  const answeredQuestions = data.questions.filter((q) => Boolean(data.entries[q.id]?.answer));
  const selectedCount = data.questions.filter(
    (q) => q.selected !== false && q.question.trim().length >= 3
  ).length;

  const importanceStyle: Record<QuestionImportance, { label: string; cls: string }> = {
    must: {
      label: t.answersTab.importanceMust,
      cls: 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-200/80 dark:border-red-900/60',
    },
    should: {
      label: t.answersTab.importanceShould,
      cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-900/60',
    },
    good: {
      label: t.answersTab.importanceGood,
      cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    },
  };

  const coverageStyle = (cov: ExamAnswerData['coverage']) => {
    if (cov === 'full') {
      return {
        label: t.answersTab.coverageFull,
        cls: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-900/60',
      };
    }
    if (cov === 'partly_covered') {
      return {
        label: t.answersTab.coveragePartial,
        cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-900/60',
      };
    }
    return {
      label: t.answersTab.coverageNotInText,
      cls: 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-200/80 dark:border-red-900/60',
    };
  };

  const confidenceOptions: Array<{
    value: ExamAnswerConfidence;
    label: string;
    activeClass: string;
  }> = [
    {
      value: 'know',
      label: t.examSprint.confKnow,
      activeClass:
        'border-emerald-500/50 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300',
    },
    {
      value: 'shaky',
      label: t.examSprint.confShaky,
      activeClass:
        'border-amber-500/50 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300',
    },
    {
      value: 'dont_know',
      label: t.examSprint.confDontKnow,
      activeClass:
        'border-red-500/50 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300',
    },
  ];

  const customLineCount = data.customQuestionsText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean).length;

  return (
    <div className="space-y-6">
      {/* Header + Explanation Language */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {t.answersTab.title}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t.answersTab.subtitle}
          </p>
        </div>

        <select
          aria-label={t.common.explanationLang}
          value={explanationLanguage}
          onChange={(e) => onChangeLanguage(e.target.value as LanguageCode)}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer self-start sm:self-auto"
        >
          {LANGUAGE_OPTIONS.map((opt) => (
            <option key={opt.code} value={opt.code}>
              {opt.native} ({opt.label})
            </option>
          ))}
        </select>
      </div>

      {/* Stale-text banner */}
      {textChanged && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-300/80 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            {t.answersTab.textChangedBanner}
          </span>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                data.mode === 'auto' ? handleFindQuestions() : handleGenerateCustom()
              }
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 cursor-pointer whitespace-nowrap"
            >
              {t.common.regenerate}
            </button>
            <button
              type="button"
              onClick={() => commit({ sourceHash: currentHash }, false)}
              className="text-xs font-medium underline cursor-pointer whitespace-nowrap"
            >
              Keep current
            </button>
          </div>
        </div>
      )}

      {/* Mode Toggle */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
        {(
          [
            { id: 'auto', label: t.answersTab.modeAuto },
            { id: 'custom', label: t.answersTab.modeCustom },
          ] as Array<{ id: AnswersMode; label: string }>
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => commit({ mode: m.id })}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              data.mode === m.id
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* MODE 1: AUTO PICK IMPORTANT QUESTIONS */}
      {data.mode === 'auto' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.answersTab.numQuestions}
                </span>
                <select
                  value={data.questionCount}
                  onChange={(e) =>
                    commit({ questionCount: Number(e.target.value) as 5 | 8 | 10 | 15 })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 cursor-pointer"
                >
                  {[5, 8, 10, 15].map((n) => (
                    <option key={n} value={n}>
                      {n} questions
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.answersTab.styleLabel}
                </span>
                <select
                  value={data.style}
                  onChange={(e) => commit({ style: e.target.value as AnswerStyle })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 cursor-pointer"
                >
                  <option value="exam">{t.answersTab.styleExam}</option>
                  <option value="simple">{t.answersTab.styleSimple}</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.answersTab.marksLabel}
                </span>
                <select
                  value={
                    data.marksMode === '2' || data.marksMode === '5' || data.marksMode === '10'
                      ? data.marksMode
                      : 'auto'
                  }
                  onChange={(e) =>
                    commit({
                      marksMode: e.target.value as SessionAnswersData['marksMode'],
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 cursor-pointer"
                >
                  <option value="auto">{t.answersTab.marksAuto}</option>
                  <option value="2">2 marks</option>
                  <option value="5">5 marks</option>
                  <option value="10">10 marks</option>
                </select>
              </label>
            </div>

            <button
              type="button"
              disabled={finding || isGeneratingBatch}
              onClick={handleFindQuestions}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {finding && <Loader2 className="h-4 w-4 animate-spin" />}
              {finding ? t.answersTab.finding : t.answersTab.findBtn}
            </button>
          </div>

          {findError && (
            <div className="flex items-start justify-between gap-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 text-sm text-red-700 dark:text-red-300">
              <span className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                {findError}
              </span>
              <button
                type="button"
                onClick={handleFindQuestions}
                className="text-xs font-semibold underline cursor-pointer shrink-0"
              >
                {t.common.retry}
              </button>
            </div>
          )}

          {/* Review / Edit list shown immediately */}
          {data.questions.length > 0 && (
            <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t.answersTab.disclaimerLabel}
                </p>
                <button
                  type="button"
                  onClick={handleAddOwnQuestion}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t.answersTab.addOwnQuestion}
                </button>
              </div>

              <div className="space-y-2.5">
                {data.questions.map((q) => {
                  const imp = importanceStyle[q.importance];
                  const entry = data.entries[q.id];
                  return (
                    <div
                      key={q.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5 space-y-2"
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={q.selected !== false}
                          onChange={(e) =>
                            handleUpdateQuestion(q.id, { selected: e.target.checked })
                          }
                          aria-label={`Select question ${q.question}`}
                          className="mt-2 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                        />

                        <div className="flex-1 min-w-0 space-y-2">
                          <input
                            type="text"
                            value={q.question}
                            onChange={(e) =>
                              handleUpdateQuestion(q.id, { question: e.target.value })
                            }
                            placeholder="Write your question..."
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                          />
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className={`px-2 py-0.5 rounded border font-medium ${imp.cls}`}>
                              {imp.label}
                            </span>
                            <span>{q.topic}</span>
                            {q.reason && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate max-w-md">{q.reason}</span>
                              </>
                            )}
                            {entry?.status && entry.status !== 'idle' && (
                              <span
                                className={`ml-auto font-medium ${
                                  entry.status === 'done'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : entry.status === 'writing'
                                    ? 'text-blue-600 dark:text-blue-400'
                                    : entry.status === 'failed'
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {entry.status === 'waiting'
                                  ? t.answersTab.statusWaiting
                                  : entry.status === 'writing'
                                  ? `${t.answersTab.statusWriting}...`
                                  : entry.status === 'done'
                                  ? t.answersTab.statusDone
                                  : t.answersTab.statusFailed}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <label className="sr-only" htmlFor={`marks-${q.id}`}>
                            Marks
                          </label>
                          <input
                            id={`marks-${q.id}`}
                            type="number"
                            min={1}
                            max={10}
                            value={q.marks}
                            onChange={(e) =>
                              handleUpdateQuestion(q.id, {
                                marks: Math.max(1, Math.min(10, Number(e.target.value) || 2)),
                              })
                            }
                            className="w-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-mono tabular-nums text-center text-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => handleDeleteQuestion(q.id)}
                            aria-label="Delete question"
                            className="rounded-lg p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {selectedCount} selected
                </span>
                <button
                  type="button"
                  disabled={isGeneratingBatch || selectedCount === 0}
                  onClick={handleGenerateSelected}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {isGeneratingBatch && <Loader2 className="h-4 w-4 animate-spin" />}
                  {t.answersTab.generateSelected}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* MODE 2: MY QUESTIONS */}
      {data.mode === 'custom' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="custom-questions-input"
                className="text-sm font-medium text-slate-900 dark:text-slate-100"
              >
                {t.answersTab.modeCustom}
              </label>
              <span
                className={`text-xs font-mono tabular-nums ${
                  customLineCount > MAX_CUSTOM_QUESTIONS
                    ? 'text-red-600 dark:text-red-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {customLineCount}/{MAX_CUSTOM_QUESTIONS}
              </span>
            </div>
            <textarea
              id="custom-questions-input"
              rows={5}
              value={data.customQuestionsText}
              onChange={(e) => {
                commit({ customQuestionsText: e.target.value });
                if (customError) setCustomError(null);
              }}
              placeholder={t.answersTab.customPlaceholder}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 resize-y"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 max-w-md">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.answersTab.marksLabel}
                </span>
                <select
                  value={data.marksMode}
                  onChange={(e) =>
                    commit({
                      marksMode: e.target.value as SessionAnswersData['marksMode'],
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 cursor-pointer"
                >
                  <option value="auto">{t.answersTab.marksAutoDetect}</option>
                  <option value="1">1 mark</option>
                  <option value="2">2 marks</option>
                  <option value="3">3 marks</option>
                  <option value="5">5 marks</option>
                  <option value="8">8 marks</option>
                  <option value="10">10 marks</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.answersTab.styleLabel}
                </span>
                <select
                  value={data.style}
                  onChange={(e) => commit({ style: e.target.value as AnswerStyle })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 cursor-pointer"
                >
                  <option value="exam">{t.answersTab.styleExam}</option>
                  <option value="simple">{t.answersTab.styleSimple}</option>
                </select>
              </label>
            </div>

            <button
              type="button"
              disabled={isGeneratingBatch}
              onClick={handleGenerateCustom}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              {isGeneratingBatch && <Loader2 className="h-4 w-4 animate-spin" />}
              {t.answersTab.generateCustom}
            </button>
          </div>

          {customError && (
            <p className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              {customError}
            </p>
          )}
        </section>
      )}

      {/* Progress Bar (2 at a time) */}
      {totalTracked > 0 && (isGeneratingBatch || completedCount < totalTracked || failedCount > 0) && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-medium">
            <span className="text-slate-700 dark:text-slate-200 tabular-nums">
              {t.answersTab.progressLabel
                .replace('{done}', String(doneCount))
                .replace('{total}', String(totalTracked))}
              {failedCount > 0 ? ` · ${failedCount} failed` : ''}
            </span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {progressPct}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-blue-600 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Results Toolbar */}
      {answeredQuestions.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={() => onOpenInReader(answeredQuestions[0].id, { studyAll: true })}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="h-3.5 w-3.5" />
            {t.answersTab.studyAllBtn}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              {copiedAll ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedAll ? t.common.copied : t.answersTab.copyAll}
            </button>
            <button
              type="button"
              onClick={handleDownloadTxt}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              {t.answersTab.downloadTxt}
            </button>
          </div>
        </div>
      )}

      {/* Result Cards — appear as soon as each answer finishes */}
      <div className="space-y-4">
        {data.questions.map((item) => {
          const entry = data.entries[item.id];
          if (!entry || entry.status === 'idle') return null;

          const imp = importanceStyle[item.importance];
          const answer = entry.answer;
          const cov = answer ? coverageStyle(answer.coverage) : null;

          return (
            <article
              key={`result-${item.id}`}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4"
            >
              {/* Card Header: badges + question */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                    {item.marks} marks
                  </span>
                  {data.mode === 'auto' && (
                    <span className={`px-2 py-0.5 rounded border font-medium ${imp.cls}`}>
                      {imp.label}
                    </span>
                  )}
                  {cov && (
                    <span className={`px-2 py-0.5 rounded border font-medium ${cov.cls}`}>
                      {cov.label}
                    </span>
                  )}
                  <span className="text-slate-500 dark:text-slate-400">{item.topic}</span>
                </div>

                <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-50 leading-snug">
                  {item.question}
                </h2>
                {(() => {
                  const practiceKey = makeQuickPracticeKey(
                    currentHash.slice(0, 16) || 'session',
                    item.id
                  );
                  const trail = formatScoreTrail(attemptsMap[practiceKey] ?? []);
                  if (!trail) return null;
                  return (
                    <p className="text-[11px] font-mono tabular-nums text-blue-700 dark:text-blue-400">
                      Practice: {trail}
                    </p>
                  );
                })()}
              </div>

              {/* Writing / Waiting state */}
              {(entry.status === 'waiting' || entry.status === 'writing') && (
                <div className="flex items-center gap-2.5 text-sm text-slate-500 dark:text-slate-400 py-3">
                  <Loader2
                    className={`h-4 w-4 ${entry.status === 'writing' ? 'animate-spin text-blue-600' : ''}`}
                  />
                  <span>
                    {entry.status === 'waiting'
                      ? t.answersTab.statusWaiting
                      : `${t.answersTab.statusWriting}...`}
                  </span>
                </div>
              )}

              {/* Failed state with Retry */}
              {entry.status === 'failed' && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3.5 text-sm text-red-700 dark:text-red-300">
                  <span className="flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {entry.error || 'Could not generate this answer.'}
                  </span>
                  <button
                    type="button"
                    disabled={isGeneratingBatch}
                    onClick={() => handleRetryOrRegenerate(item)}
                    className="text-xs font-semibold underline cursor-pointer"
                  >
                    {t.common.retry}
                  </button>
                </div>
              )}

              {/* Generated Answer */}
              {answer && entry.status === 'done' && (
                <>
                  {answer.coverage === 'not_in_notes' ? (
                    <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-1.5">
                      <p className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        {t.answersTab.notInTextWarning}
                      </p>
                      {answer.missingParts.length > 0 && (
                        <p className="text-xs text-amber-800 dark:text-amber-300 pl-6">
                          {t.answersTab.missingLabel}: {answer.missingParts.join(' · ')}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {answer.coverage === 'partly_covered' && answer.missingParts.length > 0 && (
                        <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                          <strong className="font-semibold">{t.answersTab.missingLabel}:</strong>{' '}
                          {answer.missingParts.join(' · ')}
                        </div>
                      )}

                      {answer.intro && (
                        <div className="space-y-1.5">
                          <p className="text-[15px] leading-[1.75] text-slate-800 dark:text-slate-200">
                            {answer.intro}
                          </p>
                          {answer.sourceQuote && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenInReader(item.id, { quote: answer.sourceQuote })
                              }
                              title={t.answersTab.sourceQuoteHint}
                              className="flex items-start gap-1.5 text-left text-xs italic text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 pl-3 border-l-2 border-slate-200 dark:border-slate-700 hover:border-blue-400 transition-colors cursor-pointer"
                            >
                              <Quote className="h-3 w-3 shrink-0 mt-0.5" />
                              <span>“{answer.sourceQuote}”</span>
                            </button>
                          )}
                        </div>
                      )}

                      {answer.sections.map((sec, sIdx) => (
                        <div
                          key={sIdx}
                          className="space-y-1.5 pt-3 border-t border-slate-100 dark:border-slate-800"
                        >
                          {sec.heading && (
                            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                              {sec.heading}
                            </h3>
                          )}
                          {sec.content && <p>{sec.content}</p>}
                          {sec.points.length > 0 && (
                            <ul className="list-disc pl-5 space-y-1">
                              {sec.points.map((pt, pIdx) => (
                                <li key={pIdx}>{pt}</li>
                              ))}
                            </ul>
                          )}
                          {sec.sourceQuote && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenInReader(item.id, { quote: sec.sourceQuote })
                              }
                              title={t.answersTab.sourceQuoteHint}
                              className="flex items-start gap-1.5 text-left text-xs italic text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 pl-3 border-l-2 border-slate-200 dark:border-slate-700 hover:border-blue-400 transition-colors cursor-pointer"
                            >
                              <Quote className="h-3 w-3 shrink-0 mt-0.5" />
                              <span>“{sec.sourceQuote}”</span>
                            </button>
                          )}
                        </div>
                      ))}

                      {answer.diagramText && (
                        <pre className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3.5 text-xs font-mono overflow-x-auto whitespace-pre-wrap">
                          {answer.diagramText}
                        </pre>
                      )}

                      {answer.table && answer.table.headers.length > 0 && (
                        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead className="bg-slate-50 dark:bg-slate-950/70">
                              <tr>
                                {answer.table.headers.map((h, i) => (
                                  <th
                                    key={i}
                                    className="px-3 py-2 font-semibold border-b border-slate-200 dark:border-slate-700"
                                  >
                                    {h}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {answer.table.rows.map((row, rIdx) => (
                                <tr key={rIdx}>
                                  {row.map((cell, cIdx) => (
                                    <td key={cIdx} className="px-3 py-2 align-top">
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {answer.example && (
                        <p className="rounded-lg bg-blue-50/50 dark:bg-blue-950/25 border border-blue-100 dark:border-blue-900/50 p-3 text-xs sm:text-sm">
                          <strong className="text-blue-700 dark:text-blue-300">
                            {t.examSprint.exampleLabel}:{' '}
                          </strong>
                          {answer.example}
                        </p>
                      )}

                      {answer.conclusion && (
                        <p>
                          <strong className="text-slate-900 dark:text-slate-100">
                            {t.examSprint.conclusionLabel}:{' '}
                          </strong>
                          {answer.conclusion}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Card Actions */}
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setPracticeTarget({
                            questionKey: makeQuickPracticeKey(
                              currentHash.slice(0, 16) || 'session',
                              item.id
                            ),
                            questionId: item.id,
                            question: item.question,
                            marks: item.marks,
                            unitOrTopic: item.topic,
                            notes: content,
                            modelAnswerText:
                              answer.coverage !== 'not_in_notes'
                                ? formatSingleAnswerText(item.question, item.marks, answer)
                                : '',
                            currentConfidence: entry.confidence,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer whitespace-nowrap"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Write it yourself
                      </button>

                      {answer.coverage !== 'not_in_notes' && (
                        <button
                          type="button"
                          onClick={() => onOpenInReader(item.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70 cursor-pointer whitespace-nowrap"
                        >
                          <BookOpen className="h-3.5 w-3.5" />
                          {t.answersTab.openInReader}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleCopyOne(item, answer)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                      >
                        {copiedId === item.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedId === item.id ? t.common.copied : t.common.copy}
                      </button>

                      <button
                        type="button"
                        disabled={isGeneratingBatch}
                        onClick={() => handleRetryOrRegenerate(item)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {t.common.regenerate}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setSavingTarget({
                            item,
                            answer,
                            confidence: entry.confidence,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                      >
                        {savedNoticeId === item.id ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <BookmarkPlus className="h-3.5 w-3.5" />
                        )}
                        {savedNoticeId === item.id
                          ? t.answersTab.savedToPlan
                          : t.answersTab.saveToPlan}
                      </button>
                    </div>

                    {/* Know / Shaky / Don't know */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {confidenceOptions.map((opt) => {
                        const active = entry.confidence === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => handleSetConfidence(item.id, opt.value)}
                            className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                              active
                                ? opt.activeClass
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </article>
          );
        })}
      </div>

      {/* Save to a Plan Modal */}
      {savingTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setSavingTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-4">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                {t.answersTab.saveToPlan}
              </h3>
              <button
                type="button"
                onClick={() => setSavingTarget(null)}
                aria-label={t.common.close}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
              {savingTarget.item.question}
            </p>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {activePlans.map((plan) => (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => {
                    onSaveQuestionToPlan(
                      plan.id,
                      savingTarget.item,
                      savingTarget.answer,
                      savingTarget.confidence
                    );
                    const savedId = savingTarget.item.id;
                    setSavingTarget(null);
                    setSavedNoticeId(savedId);
                    setTimeout(
                      () => setSavedNoticeId((prev) => (prev === savedId ? null : prev)),
                      2200
                    );
                  }}
                  className="w-full text-left rounded-lg border border-slate-200 dark:border-slate-700 hover:border-blue-400 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 px-3.5 py-2.5 transition-colors cursor-pointer"
                >
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {plan.subjectName.trim() || t.myPlans.untitled}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {plan.examDate || 'No date set'} ·{' '}
                    {plan.questions?.clusters.length ?? 0} questions
                  </p>
                </button>
              ))}

              <button
                type="button"
                onClick={() => {
                  onSaveQuestionToPlan(
                    'new',
                    savingTarget.item,
                    savingTarget.answer,
                    savingTarget.confidence
                  );
                  const savedId = savingTarget.item.id;
                  setSavingTarget(null);
                  setSavedNoticeId(savedId);
                  setTimeout(
                    () => setSavedNoticeId((prev) => (prev === savedId ? null : prev)),
                    2200
                  );
                }}
                className="w-full flex items-center gap-2 rounded-lg border border-dashed border-blue-300 dark:border-blue-800 px-3.5 py-2.5 text-sm font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-50/60 dark:hover:bg-blue-950/30 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Create new exam plan from this session
              </button>
            </div>
          </div>
        </div>
      )}
      {practiceTarget && (
        <WriteItYourselfModal
          t={t}
          target={practiceTarget}
          explanationLanguage={explanationLanguage}
          onApplyStatus={(qId, status) => handleSetConfidence(qId, status)}
          onAttemptSaved={(key, list) =>
            setAttemptsMap((prev) => ({ ...prev, [key]: list }))
          }
          onClose={() => setPracticeTarget(null)}
        />
      )}
    </div>
  );
};
