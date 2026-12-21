import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Upload,
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  Info,
  PenLine,
  Edit3,
  CheckSquare,
} from 'lucide-react';
import type {
  ExamAnswerConfidence,
  ExamPriorityTag,
  ExamQuestionCluster,
  ExamSprintPlanRecord,
  ExamSprintSetup,
  LanguageCode,
  LineLensExplanation,
  PastPaperInput,
  QuizAttempt,
  QuizDifficulty,
  QuizRunMode,
  SavedConcept,
} from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { LANGUAGE_OPTIONS } from '../i18n/translations';
import { extractTextFromDocument } from '../lib/documents';
import { api } from '../lib/api';
import { createClientId } from '../lib/storage';
import {
  buildExamStudyPlan,
  computeExamReadiness,
  type ExamStudyPlan,
} from '../lib/examPlan';
import {
  createEmptyExamPlan,
  extractPaperPattern,
  getDaysLeftInfo,
  getEffectivePlanStatus,
  planToSetup,
} from '../lib/examPlanStore';
import { ExamAnswerPanel } from './ExamAnswerPanel';
import { ExamSprintPlanTab } from './ExamSprintPlanTab';
import { MyPlansView } from './MyPlansView';
import { PreviousPlanSummary } from './PreviousPlanSummary';
import { PaperPatternEditor } from './PaperPatternEditor';
import { ExamTopicQuizPicker } from './ExamTopicQuizPicker';
import { QuestionListSkeleton } from './Skeletons';
import { createSampleExamBundle } from '../data/sampleExam';
import { computePatternCoverage } from '../lib/paperPattern';
import {
  WriteItYourselfModal,
  type WritePracticeTarget,
} from './WriteItYourselfModal';
import {
  formatScoreTrail,
  loadAllPracticeAttemptsMap,
  makeExamPracticeKey,
} from '../lib/practiceStore';
import { formatSingleAnswerText } from '../lib/answerFormat';
import type { PracticeAttemptRecord } from '../types/study';

const MAX_SOURCE_CHARS = 80000;

function emptySetup(): ExamSprintSetup {
  return {
    subjectName: '',
    examDate: '',
    totalMarks: 100,
    notes: '',
    syllabus: '',
    questionBank: '',
    pastPapers: [],
    paperPatternMode: 'manual',
    paperPatternPreset: 'custom',
    paperPatternSections: [],
  };
}

function setupToSources(setup: ExamSprintSetup): ExamSprintPlanRecord['sources'] {
  return {
    notes: setup.notes,
    notesFileName: setup.notesFileName,
    syllabus: setup.syllabus,
    syllabusFileName: setup.syllabusFileName,
    questionBank: setup.questionBank,
    questionBankFileName: setup.questionBankFileName,
    pastPapers: setup.pastPapers,
    totalMarks: setup.totalMarks > 0 ? setup.totalMarks : 100,
  };
}

interface SourceFieldProps {
  id: string;
  label: string;
  required?: boolean;
  optionalLabel: string;
  requiredLabel: string;
  placeholder: string;
  value: string;
  fileName?: string;
  onChangeText: (val: string) => void;
  onFileExtracted: (text: string, fileName: string) => void;
}

const SourceField: React.FC<SourceFieldProps> = ({
  id,
  label,
  required = false,
  optionalLabel,
  requiredLabel,
  placeholder,
  value,
  fileName,
  onChangeText,
  onFileExtracted,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const count = value.length;
  const overLimit = count > MAX_SOURCE_CHARS;

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const res = await extractTextFromDocument(file);
      onFileExtracted(res.text.slice(0, MAX_SOURCE_CHARS), file.name);
    } catch (err) {
      setError((err as Error).message || 'Could not extract text from this file.');
    } finally {
      setLoading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-2 pt-5 first:pt-0 border-t first:border-t-0 border-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="text-sm font-medium text-[#0F172A] flex items-center gap-2"
        >
          <span>{label}</span>
          <span
            className={`text-xs font-normal ${ required ? 'text-[#0369a1]' : 'text-slate-400' }`}
          >
            {required ? requiredLabel : optionalLabel}
          </span>
          {fileName && (
            <span className="text-xs font-normal text-slate-500 truncate max-w-[180px]">
              · {fileName}
            </span>
          )}
        </label>

        <div className="flex items-center gap-3">
          <span
            className={`text-xs font-mono tabular-nums ${ overLimit ? 'text-red-600' : 'text-slate-500' }`}
          >
            {count.toLocaleString()}/{MAX_SOURCE_CHARS.toLocaleString()}
          </span>

          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.docx,.pptx,.doc,.ppt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation"
            onChange={handleFile}
            className="hidden"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] text-slate-700 hover:bg-slate-100 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            Upload PDF/DOCX
          </button>
        </div>
      </div>

      <textarea
        id={id}
        rows={required ? 6 : 4}
        value={value}
        onChange={(e) => {
          onChangeText(e.target.value);
          if (error) setError(null);
        }}
        placeholder={placeholder}
        className="w-full rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] px-3.5 py-2.5 text-sm leading-relaxed text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#87CEFA]/50 resize-y"
      />

      {error && (
        <p className="flex items-start gap-1.5 text-xs text-red-600">
          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
};

interface PastPaperRowProps {
  paper: PastPaperInput;
  onUpdate: (patch: Partial<PastPaperInput>) => void;
  onRemove: () => void;
}

const PastPaperRow: React.FC<PastPaperRowProps> = ({ paper, onUpdate, onRemove }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = paper.text.length;

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const res = await extractTextFromDocument(file);
      const inferredYear = file.name.match(/\b(19|20)\d{2}\b/)?.[0];
      onUpdate({
        text: res.text.slice(0, MAX_SOURCE_CHARS),
        fileName: file.name,
        year: paper.year.trim() || inferredYear || '',
      });
    } catch (err) {
      setError((err as Error).message || 'Could not extract text from this paper.');
    } finally {
      setLoading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <input
            type="text"
            value={paper.year}
            onChange={(e) => onUpdate({ year: e.target.value })}
            placeholder="Year (e.g., 2024)"
            aria-label="Paper year"
            className="w-36 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#87CEFA]/50"
          />
          {paper.fileName && (
            <span className="text-xs text-slate-500 truncate max-w-[160px]">
              {paper.fileName}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className={`text-xs font-mono tabular-nums ${ count > MAX_SOURCE_CHARS ? 'text-red-600' : 'text-slate-500' }`}
          >
            {count.toLocaleString()}/{MAX_SOURCE_CHARS.toLocaleString()}
          </span>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.docx,.pptx,.doc,.ppt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation"
            onChange={handleFile}
            className="hidden"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E2E8F0] bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            PDF/DOCX
          </button>
          <button
            type="button"
            onClick={onRemove}
            aria-label="Remove paper"
            className="rounded-lg p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <textarea
        rows={3}
        value={paper.text}
        onChange={(e) => {
          onUpdate({ text: e.target.value });
          if (error) setError(null);
        }}
        placeholder="Paste the previous year paper text here, or upload PDF/DOCX above..."
        className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm leading-relaxed text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#87CEFA]/50 resize-y"
      />

      {error && (
        <p className="flex items-start gap-1.5 text-xs text-red-600">
          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
};

interface ExamSprintViewProps {
  t: TranslationDict;
  uiLanguage: LanguageCode;
  explanationLanguage: LanguageCode;
  anonymousSessionId: string;
  plans: ExamSprintPlanRecord[];
  activePlanId: string | null;
  onSelectPlan: (id: string | null) => void;
  onSavePlan: (plan: ExamSprintPlanRecord) => void;
  onDuplicatePlan: (plan: ExamSprintPlanRecord) => ExamSprintPlanRecord;
  onRenamePlan: (id: string, nextName: string) => void;
  onArchivePlan: (id: string) => void;
  onRestorePlan: (id: string) => void;
  onDeletePlan: (plan: ExamSprintPlanRecord) => void;
  onChangeLanguage: (lang: LanguageCode) => void;
  selectionCounts: Record<string, number>;
  savedConcepts: SavedConcept[];
  quizAttempts: QuizAttempt[];
  practicingUnit: string | null;
  onPracticeUnit: (
    unit: string,
    mustDoQuestions: ExamQuestionCluster[],
    allUnitQuestions: ExamQuestionCluster[],
    notes: string
  ) => void;
  onPracticeMultipleUnits?: (opts: {
    units: string[];
    questionsPerUnit: 5 | 10 | 15;
    difficulty: QuizDifficulty;
    runMode: QuizRunMode;
    allClusters: ExamQuestionCluster[];
    notes: string;
  }) => void;
  onRecordSelection: (sentence: string) => number;
  onSaveConcept: (
    explanation: LineLensExplanation,
    opts: { isUnderstood?: boolean; isDifficult?: boolean }
  ) => void;
  onToggleConceptStatus: (
    id: string,
    updates: { isUnderstood?: boolean; isDifficult?: boolean }
  ) => void;
  initialMode?: 'list' | 'setup' | 'active';
  externalLineLens?: boolean;
  selectedSentenceExternal?: string | null;
  onSelectSentenceExternal?: (sentence: string, contextText: string, topic: string) => void;
  onOpenInLearning?: (sessionId: string, unit: string, question: string) => void;
  onAnswerModeChange?: (isOpen: boolean) => void;
  externalCommand?:
    | { action: 'list'; tick: number }
    | {
        action: 'setup';
        prefill?: { subjectName: string; notes: string; sourceSessionId?: string; sourceSessionTitle?: string };
        tick: number;
      }
    | { action: 'open'; planId: string; tick: number }
    | { action: 'question'; planId: string; question: ExamQuestionCluster; tick: number }
    | { action: 'back'; tick: number }
    | null;
}

export const ExamSprintView: React.FC<ExamSprintViewProps> = ({
  t,
  uiLanguage,
  explanationLanguage,
  anonymousSessionId,
  plans,
  activePlanId,
  onSelectPlan,
  onSavePlan,
  onDuplicatePlan,
  onRenamePlan,
  onArchivePlan,
  onRestorePlan,
  onDeletePlan,
  onChangeLanguage,
  selectionCounts,
  savedConcepts,
  quizAttempts,
  practicingUnit,
  onPracticeUnit,
  onPracticeMultipleUnits,
  onRecordSelection,
  onSaveConcept,
  onToggleConceptStatus,
  initialMode = 'list',
  externalLineLens = false,
  selectedSentenceExternal,
  onSelectSentenceExternal,
  onOpenInLearning,
  onAnswerModeChange,
  externalCommand = null,
}) => {
  const initialActivePlan =
    initialMode === 'active'
      ? plans.find((p) => p.id === activePlanId) ?? null
      : null;

  const [mode, setMode] = useState<'list' | 'setup' | 'results' | 'previous' | 'answer'>(() => {
    if (initialMode === 'setup') return 'setup';
    if (initialMode === 'active' && initialActivePlan) {
      const effective = getEffectivePlanStatus(initialActivePlan);
      if (effective === 'completed') return 'previous';
      return initialActivePlan.questions ? 'results' : 'setup';
    }
    return 'list';
  });
  const [setupDraft, setSetupDraft] = useState<ExamSprintSetup>(() =>
    initialActivePlan ? planToSetup(initialActivePlan) : emptySetup()
  );
  const [draftSourceSession, setDraftSourceSession] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(() =>
    initialActivePlan ? initialActivePlan.id : null
  );
  const [activeSubTab, setActiveSubTab] = useState<'questions' | 'plan' | 'pattern'>('questions');
  const [activeQuestion, setActiveQuestion] = useState<ExamQuestionCluster | null>(null);
  const [answerLoading, setAnswerLoading] = useState(false);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastCommandTickRef = useRef<number>(0);

  // Filters
  const [tagFilter, setTagFilter] = useState<'all' | ExamPriorityTag>('all');
  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Write it yourself practice modal + cached attempts
  const [practiceTarget, setPracticeTarget] = useState<WritePracticeTarget | null>(null);
  const [attemptsMap, setAttemptsMap] = useState<Record<string, PracticeAttemptRecord[]>>(() =>
    loadAllPracticeAttemptsMap(anonymousSessionId)
  );

  const openPlan = useMemo(
    () => plans.find((p) => p.id === (editingPlanId ?? activePlanId)) ?? null,
    [plans, editingPlanId, activePlanId]
  );

  const result = openPlan?.questions ?? null;
  const answersMap = openPlan?.answers ?? {};
  const confidenceMap = openPlan?.studyStatus ?? {};

  const activeDailyPlan = useMemo<ExamStudyPlan | null>(() => {
    if (!openPlan) return null;
    if (openPlan.dailyPlan && typeof openPlan.dailyPlan === 'object' && 'days' in openPlan.dailyPlan) {
      return openPlan.dailyPlan as unknown as ExamStudyPlan;
    }
    if (!openPlan.questions) return null;
    return buildExamStudyPlan({
      result: openPlan.questions,
      confidenceMap: openPlan.studyStatus,
      mode: 'initial',
    });
  }, [openPlan]);

  const handleOpenMyPlans = () => {
    setMode('list');
    setActiveQuestion(null);
    setError(null);
    setAnswerError(null);
  };

  const handleStartNewPlan = (prefill?: {
    subjectName: string;
    notes: string;
    sourceSessionId?: string;
    sourceSessionTitle?: string;
  }) => {
    setEditingPlanId(null);
    setSetupDraft({
      ...emptySetup(),
      ...(prefill?.subjectName ? { subjectName: prefill.subjectName } : {}),
      ...(prefill?.notes ? { notes: prefill.notes } : {}),
    });
    setDraftSourceSession(
      prefill?.sourceSessionId
        ? { id: prefill.sourceSessionId, title: prefill.sourceSessionTitle || prefill.subjectName }
        : null
    );
    setActiveQuestion(null);
    setError(null);
    setMode('setup');
  };

  const handleOpenExistingPlan = (plan: ExamSprintPlanRecord) => {
    onSelectPlan(plan.id);
    setEditingPlanId(plan.id);
    setSetupDraft(planToSetup(plan));
    setActiveQuestion(null);
    setError(null);
    setAnswerError(null);
    setTagFilter('all');
    setUnitFilter('all');
    setActiveSubTab('questions');

    const effective = getEffectivePlanStatus(plan);
    if (effective === 'completed') {
      setMode('previous');
    } else if (plan.questions) {
      // Restore everything verbatim — no regeneration or re-billing
      setMode('results');
    } else {
      setMode('setup');
    }
  };

  const handleDuplicateAndOpen = (plan: ExamSprintPlanRecord) => {
    const copy = onDuplicatePlan(plan);
    onSelectPlan(copy.id);
    setEditingPlanId(copy.id);
    setSetupDraft(planToSetup(copy));
    setError(null);
    setMode('setup');
  };

  const handleLoadSampleExam = () => {
    const bundle = createSampleExamBundle();
    const now = new Date().toISOString();
    const samplePlan: ExamSprintPlanRecord = {
      id: createClientId(),
      anonymousSessionId,
      subjectName: bundle.setup.subjectName,
      examDate: bundle.setup.examDate,
      createdAt: now,
      updatedAt: now,
      status: 'active',
      sources: setupToSources(bundle.setup),
      questions: bundle.result,
      answers: bundle.answers,
      studyStatus: bundle.confidenceMap,
      dailyPlan: bundle.plan as unknown as Record<string, unknown>,
      paperPattern: extractPaperPattern(bundle.result),
    };
    onSavePlan(samplePlan);
    onSelectPlan(samplePlan.id);
    setEditingPlanId(samplePlan.id);
    setSetupDraft(planToSetup(samplePlan));
    setActiveQuestion(null);
    setError(null);
    setTagFilter('all');
    setUnitFilter('all');
    setActiveSubTab('questions');
    setMode('results');
  };

  const updateSetup = (patch: Partial<ExamSprintSetup>) => {
    setSetupDraft((prev) => {
      const next = { ...prev, ...patch };
      // Keep an existing draft/plan in sync without overwriting other plans
      if (editingPlanId) {
        const existing = plans.find((p) => p.id === editingPlanId);
        if (existing) {
          onSavePlan({
            ...existing,
            subjectName: next.subjectName,
            examDate: next.examDate,
            sources: setupToSources(next),
            paperPattern: extractPaperPattern(existing.questions, {
              mode: next.paperPatternMode,
              preset: next.paperPatternPreset,
              sections: next.paperPatternSections,
            }),
            updatedAt: new Date().toISOString(),
          });
        }
      }
      return next;
    });
  };

  const addPastPaper = () => {
    const nextYear = String(new Date().getFullYear() - setupDraft.pastPapers.length);
    const paper: PastPaperInput = {
      id: createClientId(),
      year: nextYear,
      text: '',
    };
    updateSetup({ pastPapers: [...setupDraft.pastPapers, paper] });
  };

  const updatePastPaper = (id: string, patch: Partial<PastPaperInput>) => {
    updateSetup({
      pastPapers: setupDraft.pastPapers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    });
  };

  const removePastPaper = (id: string) => {
    updateSetup({
      pastPapers: setupDraft.pastPapers.filter((p) => p.id !== id),
    });
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupDraft.subjectName.trim()) {
      setError('Please enter the subject name.');
      return;
    }
    if (setupDraft.notes.trim().length < 30) {
      setError('Please provide at least 30 characters in My Notes.');
      return;
    }
    if (
      setupDraft.notes.length > MAX_SOURCE_CHARS ||
      setupDraft.syllabus.length > MAX_SOURCE_CHARS ||
      setupDraft.questionBank.length > MAX_SOURCE_CHARS ||
      setupDraft.pastPapers.some((p) => p.text.length > MAX_SOURCE_CHARS)
    ) {
      setError(`Each source must be ${MAX_SOURCE_CHARS.toLocaleString()} characters or fewer.`);
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const res = await api.generateExamQuestions({
        subjectName: setupDraft.subjectName.trim(),
        examDate: setupDraft.examDate,
        totalMarks: setupDraft.totalMarks > 0 ? setupDraft.totalMarks : 100,
        notes: setupDraft.notes.trim(),
        syllabus: setupDraft.syllabus.trim(),
        questionBank: setupDraft.questionBank.trim(),
        pastPapers: setupDraft.pastPapers
          .filter((p) => p.text.trim().length > 10)
          .map((p) => ({ year: p.year.trim(), text: p.text.trim() })),
        language: explanationLanguage,
      });

      const freshPlan = buildExamStudyPlan({
        result: res,
        confidenceMap: {},
        mode: 'initial',
      });

      const existing = editingPlanId ? plans.find((p) => p.id === editingPlanId) : null;
      const base = existing ?? createEmptyExamPlan(anonymousSessionId);
      const now = new Date().toISOString();

      const savedPlan: ExamSprintPlanRecord = {
        ...base,
        subjectName: setupDraft.subjectName.trim(),
        examDate: setupDraft.examDate,
        updatedAt: now,
        status: existing?.status === 'archived' ? 'archived' : 'active',
        sources: setupToSources(setupDraft),
        questions: res,
        answers: {},
        studyStatus: {},
        dailyPlan: freshPlan as unknown as Record<string, unknown>,
        paperPattern: extractPaperPattern(res, {
          mode: setupDraft.paperPatternMode,
          preset: setupDraft.paperPatternPreset,
          sections: setupDraft.paperPatternSections,
        }),
        sourceSessionId: existing?.sourceSessionId ?? draftSourceSession?.id ?? null,
        sourceSessionTitle: existing?.sourceSessionTitle ?? draftSourceSession?.title ?? null,
      };

      onSavePlan(savedPlan);
      onSelectPlan(savedPlan.id);
      setEditingPlanId(savedPlan.id);
      setDraftSourceSession(null);
      setActiveQuestion(null);
      setTagFilter('all');
      setUnitFilter('all');
      setActiveSubTab('questions');
      setMode('results');
    } catch (err) {
      setError((err as Error).message || 'Could not analyze exam questions.');
    } finally {
      setLoading(false);
    }
  };

  const getAnswerKey = (questionId: string, lang: LanguageCode) => `${questionId}::${lang}`;

  const fetchAnswer = async (
    q: ExamQuestionCluster,
    lang: LanguageCode,
    force = false
  ) => {
    if (!openPlan) return;
    const key = getAnswerKey(q.id, lang);
    setActiveQuestion(q);
    setMode('answer');
    setAnswerError(null);

    if (!force && openPlan.answers[key]) {
      setAnswerLoading(false);
      return;
    }

    const notesText = openPlan.sources.notes.trim();
    if (notesText.length < 30) {
      setAnswerError('Please ensure My Notes contains at least 30 characters in Setup.');
      return;
    }

    setAnswerLoading(true);
    try {
      const answer = await api.generateExamAnswer({
        questionId: q.id,
        question: q.question,
        marks: q.marks,
        notes: notesText,
        language: lang,
      });
      onSavePlan({
        ...openPlan,
        answers: { ...openPlan.answers, [key]: answer },
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setAnswerError((err as Error).message || 'Could not generate answer from your notes.');
    } finally {
      setAnswerLoading(false);
    }
  };

  const setQuestionConfidence = (questionId: string, status: ExamAnswerConfidence) => {
    if (!openPlan) return;
    onSavePlan({
      ...openPlan,
      studyStatus: { ...openPlan.studyStatus, [questionId]: status },
      updatedAt: new Date().toISOString(),
    });
  };

  const openPracticeForQuestion = (q: ExamQuestionCluster) => {
    if (!openPlan) return;
    const answerKey = getAnswerKey(q.id, explanationLanguage);
    const existingAnswer = openPlan.answers[answerKey];
    const modelText =
      existingAnswer && existingAnswer.coverage !== 'not_in_notes'
        ? formatSingleAnswerText(q.question, q.marks, existingAnswer)
        : '';
    setPracticeTarget({
      questionKey: makeExamPracticeKey(openPlan.id, q.id),
      questionId: q.id,
      question: q.question,
      marks: q.marks,
      unitOrTopic: q.unit,
      notes: openPlan.sources.notes,
      modelAnswerText: modelText,
      currentConfidence: openPlan.studyStatus[q.id],
    });
  };

  const handleReplan = () => {
    if (!openPlan || !openPlan.questions) return;
    const nextPlan = buildExamStudyPlan({
      result: openPlan.questions,
      confidenceMap: openPlan.studyStatus,
      mode: 'replan',
    });
    onSavePlan({
      ...openPlan,
      dailyPlan: nextPlan as unknown as Record<string, unknown>,
      updatedAt: new Date().toISOString(),
    });
  };

  const readiness = useMemo(
    () =>
      computeExamReadiness({
        result,
        confidenceMap,
        savedConcepts,
        quizAttempts,
      }),
    [result, confidenceMap, savedConcepts, quizAttempts]
  );

  const patternCoverage = useMemo(
    () =>
      computePatternCoverage(
        openPlan?.paperPattern?.sections,
        result?.clusters ?? []
      ),
    [openPlan?.paperPattern?.sections, result?.clusters]
  );

  const counts = useMemo(() => {
    const list = result?.clusters || [];
    return {
      all: list.length,
      must: list.filter((c) => c.tag === 'must').length,
      should: list.filter((c) => c.tag === 'should').length,
      if_time: list.filter((c) => c.tag === 'if_time').length,
    };
  }, [result]);

  const filteredClusters = useMemo<ExamQuestionCluster[]>(() => {
    if (!result) return [];
    return result.clusters.filter((c) => {
      if (tagFilter !== 'all' && c.tag !== tagFilter) return false;
      if (unitFilter !== 'all' && c.unit !== unitFilter) return false;
      return true;
    });
  }, [result, tagFilter, unitFilter]);

  useEffect(() => {
    onAnswerModeChange?.(mode === 'answer' && Boolean(activeQuestion));
  }, [mode, activeQuestion, onAnswerModeChange]);

  useEffect(() => {
    if (!externalCommand || externalCommand.tick === lastCommandTickRef.current) return;
    lastCommandTickRef.current = externalCommand.tick;
    if (externalCommand.action === 'list') {
      handleOpenMyPlans();
    } else if (externalCommand.action === 'setup') {
      handleStartNewPlan(externalCommand.prefill);
    } else if (externalCommand.action === 'open') {
      const target = plans.find((p) => p.id === externalCommand.planId);
      if (target) handleOpenExistingPlan(target);
    } else if (externalCommand.action === 'question') {
      const target = plans.find((p) => p.id === externalCommand.planId);
      if (target) {
        onSelectPlan(target.id);
        setEditingPlanId(target.id);
        setSetupDraft(planToSetup(target));
        setActiveQuestion(externalCommand.question);
        setMode('answer');
        void fetchAnswer(externalCommand.question, explanationLanguage);
      }
    } else if (externalCommand.action === 'back' && mode === 'answer') {
      setMode('results');
      setActiveQuestion(null);
    }
  });

  const tagMeta: Record<ExamPriorityTag, { label: string; className: string }> = {
    must: {
      label: t.examSprint.tagMust,
      className: 'text-red-700 font-semibold',
    },
    should: {
      label: t.examSprint.tagShould,
      className: 'text-amber-700 font-semibold',
    },
    if_time: {
      label: t.examSprint.tagIfTime,
      className: 'text-slate-600 font-medium',
    },
  };

  // LANDING VIEW: My Plans
  if (mode === 'list') {
    return (
      <MyPlansView
        t={t}
        uiLanguage={uiLanguage}
        plans={plans}
        onCreateNew={handleStartNewPlan}
        onLoadSampleExam={handleLoadSampleExam}
        onOpenPlan={handleOpenExistingPlan}
        onDuplicatePlan={(plan) => {
          onDuplicatePlan(plan);
        }}
        onRenamePlan={onRenamePlan}
        onArchivePlan={onArchivePlan}
        onRestorePlan={onRestorePlan}
        onDeletePlan={onDeletePlan}
      />
    );
  }

  // READ-ONLY PREVIOUS / EXPIRED PLAN SUMMARY
  if (mode === 'previous' && openPlan) {
    return (
      <PreviousPlanSummary
        t={t}
        uiLanguage={uiLanguage}
        plan={openPlan}
        quizAttempts={quizAttempts}
        onBack={handleOpenMyPlans}
        onDuplicateForNewExam={handleDuplicateAndOpen}
      />
    );
  }

  // ANSWER READING VIEW with LineLens side panel
  if (mode === 'answer' && activeQuestion && openPlan) {
    const answerKey = getAnswerKey(activeQuestion.id, explanationLanguage);
    const activeTrail = formatScoreTrail(
      attemptsMap[makeExamPracticeKey(openPlan.id, activeQuestion.id)] ?? []
    );
    const allQuestions = result?.clusters ?? [];
    const currentIdx = allQuestions.findIndex((q) => q.id === activeQuestion.id);
    const prevQ = currentIdx > 0 ? allQuestions[currentIdx - 1] : null;
    const nextQ =
      currentIdx >= 0 && currentIdx < allQuestions.length - 1
        ? allQuestions[currentIdx + 1]
        : null;
    const railList = allQuestions.map((q) => ({
      id: q.id,
      question: q.question,
      marks: q.marks,
      unit: q.unit,
      hasAnswer: Boolean(answersMap[getAnswerKey(q.id, explanationLanguage)]),
    }));

    return (
      <>
        <ExamAnswerPanel
          t={t}
          question={activeQuestion}
          notes={openPlan.sources.notes}
          answer={answersMap[answerKey] || null}
          loading={answerLoading}
          error={answerError}
          confidence={confidenceMap[activeQuestion.id]}
          explanationLanguage={explanationLanguage}
          onChangeLanguage={onChangeLanguage}
          onRegenerate={(lang) => fetchAnswer(activeQuestion, lang, true)}
          onSetConfidence={(status) => setQuestionConfidence(activeQuestion.id, status)}
          onBack={() => {
            setMode('results');
            setActiveQuestion(null);
          }}
          onOpenPractice={() => openPracticeForQuestion(activeQuestion)}
          scoreTrail={activeTrail}
          selectionCounts={selectionCounts}
          savedConcepts={savedConcepts}
          onRecordSelection={onRecordSelection}
          onSaveConcept={onSaveConcept}
          onToggleConceptStatus={onToggleConceptStatus}
          externalLineLens={externalLineLens}
          selectedSentenceExternal={selectedSentenceExternal}
          onSelectSentenceExternal={onSelectSentenceExternal}
          questionList={railList}
          onSelectQuestionById={(id) => {
            const match = allQuestions.find((q) => q.id === id);
            if (match) void fetchAnswer(match, explanationLanguage);
          }}
          hasPrevQuestion={Boolean(prevQ)}
          hasNextQuestion={Boolean(nextQ)}
          onPrevQuestion={
            prevQ ? () => void fetchAnswer(prevQ, explanationLanguage) : undefined
          }
          onNextQuestion={
            nextQ ? () => void fetchAnswer(nextQ, explanationLanguage) : undefined
          }
          onOpenInLearning={
            openPlan.sourceSessionId && onOpenInLearning
              ? () =>
                  onOpenInLearning(
                    openPlan.sourceSessionId!,
                    activeQuestion.unit,
                    activeQuestion.question
                  )
              : undefined
          }
        />
        {practiceTarget && (
          <WriteItYourselfModal
            t={t}
            target={practiceTarget}
            explanationLanguage={explanationLanguage}
            onApplyStatus={(qId, status) => setQuestionConfidence(qId, status)}
            onAttemptSaved={(key, list) =>
              setAttemptsMap((prev) => ({ ...prev, [key]: list }))
            }
            onClose={() => setPracticeTarget(null)}
          />
        )}
      </>
    );
  }

  // RESULTS VIEW: Important Questions & Plan Tabs
  if (mode === 'results' && openPlan && result) {
    const daysInfo = getDaysLeftInfo(openPlan.examDate);
    const triggerUnitQuiz = (unit: string, mustDoQuestions?: ExamQuestionCluster[]) => {
      const allUnitQs = result.clusters.filter((q) => q.unit === unit);
      const mustQs =
        mustDoQuestions && mustDoQuestions.length > 0
          ? mustDoQuestions
          : allUnitQs.filter((q) => q.tag === 'must');
      onPracticeUnit(unit, mustQs, allUnitQs, openPlan.sources.notes);
    };

    return (
      <div className="space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3 mb-2">
              <button
                type="button"
                onClick={handleOpenMyPlans}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0369a1] hover:underline cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {t.myPlans.backToPlans}
              </button>
              <span className="text-xs text-slate-300" aria-hidden="true">
                |
              </span>
              <button
                type="button"
                onClick={() => {
                  setSetupDraft(planToSetup(openPlan));
                  setEditingPlanId(openPlan.id);
                  setMode('setup');
                }}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
              >
                {t.examSprint.editSetup}
              </button>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold text-[#0F172A]">
              {activeSubTab === 'plan' ? t.examSprint.planHeading : t.examSprint.importantQuestions}
            </h1>
            <p className="mt-1 text-sm text-slate-600 flex flex-wrap items-center gap-2">
              <span className="font-medium text-slate-800">
                {openPlan.subjectName || result.subjectName}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums font-mono">{result.paperTotalMarks} marks</span>
              {openPlan.examDate && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{daysInfo.label}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="tabular-nums font-mono">
                {readiness.readinessPercent}% ready
              </span>
            </p>
          </div>

          {/* Three-tab switcher: Important Questions / Plan / Paper Pattern */}
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 border border-[#E2E8F0] self-start sm:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setActiveSubTab('questions')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${ activeSubTab === 'questions' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-slate-600 hover:text-slate-900' }`}
            >
              {t.examSprint.tabQuestions}
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('plan')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${ activeSubTab === 'plan' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-slate-600 hover:text-slate-900' }`}
            >
              {t.examSprint.tabPlan}
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('pattern')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${ activeSubTab === 'pattern' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-slate-600 hover:text-slate-900' }`}
            >
              Paper Pattern
            </button>
          </div>
        </header>

        {activeSubTab === 'pattern' ? (
          <PaperPatternEditor
            mode={openPlan.paperPattern?.mode ?? setupDraft.paperPatternMode ?? 'manual'}
            preset={openPlan.paperPattern?.preset ?? setupDraft.paperPatternPreset ?? 'custom'}
            sections={openPlan.paperPattern?.sections ?? setupDraft.paperPatternSections ?? []}
            totalPaperMarks={openPlan.sources.totalMarks || result.paperTotalMarks || 100}
            pastPapers={openPlan.sources.pastPapers}
            language={explanationLanguage}
            onChangeMode={(nextMode) => updateSetup({ paperPatternMode: nextMode })}
            onChangePreset={(nextPreset) => updateSetup({ paperPatternPreset: nextPreset })}
            onChangeSections={(nextSections) =>
              updateSetup({ paperPatternSections: nextSections })
            }
          />
        ) : activeSubTab === 'plan' && activeDailyPlan ? (
          <ExamSprintPlanTab
            t={t}
            uiLanguage={uiLanguage}
            plan={activeDailyPlan}
            readiness={readiness}
            confidenceMap={confidenceMap}
            practicingUnit={practicingUnit}
            patternCoverage={patternCoverage}
            units={result.units}
            onReplan={handleReplan}
            onOpenQuestion={(q) => fetchAnswer(q, explanationLanguage)}
            onPracticeUnit={(unit, mustQs) => triggerUnitQuiz(unit, mustQs)}
            onPracticeMultipleUnits={
              onPracticeMultipleUnits
                ? (opts) =>
                    onPracticeMultipleUnits({
                      ...opts,
                      allClusters: result.clusters,
                      notes: openPlan.sources.notes,
                    })
                : undefined
            }
          />
        ) : (
          <>
            {/* Predicted pattern note & ranking basis */}
            <div className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-3.5 space-y-1.5 text-xs text-slate-600">
              <p className="flex items-start gap-2">
                <Info className="h-4 w-4 shrink-0 text-[#0369a1] mt-0.5" />
                <span>
                  <strong className="font-semibold text-[#0F172A]">
                    {t.examSprint.disclaimer}
                  </strong>{' '}
                  {result.rankingNote}
                </span>
              </p>
            </div>

            {/* Paper Pattern Coverage Bar & Per-Section Needed Count */}
            {patternCoverage.hasPattern && patternCoverage.sections.length > 0 && (
              <section className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#0F172A]">
                    Marks secured if you prepare these: {patternCoverage.totalMarksSecured} /{' '}
                    {patternCoverage.totalPatternMarks}
                  </p>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {patternCoverage.totalMatched} / {patternCoverage.totalPrepareTarget} questions ready
                  </span>
                </div>

                <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${ patternCoverage.totalPatternMarks > 0 && patternCoverage.totalMarksSecured >= patternCoverage.totalPatternMarks ? 'bg-emerald-500' : 'bg-[#40E0D0]' }`}
                    style={{
                      width: `${
                        patternCoverage.totalPatternMarks > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (patternCoverage.totalMarksSecured /
                                  patternCoverage.totalPatternMarks) *
                                  100
                              )
                            )
                          : 0
                      }%`,
                    }}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                  {patternCoverage.sections.map((sec) => (
                    <div
                      key={sec.section.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-[#F7FAFC] px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-slate-800 truncate">
                        {sec.section.name || 'Section'} ({sec.section.marksPerQuestion}m)
                      </span>
                      <span
                        className={`font-mono tabular-nums shrink-0 ${ sec.stillNeeded === 0 ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold' }`}
                      >
                        {sec.stillNeeded === 0
                          ? `${sec.matchedQuestions.length}/${sec.prepareTarget} ready`
                          : `${sec.stillNeeded} more needed`}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Filters + Practice this unit */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/70 border border-[#E2E8F0]">
                {(
                  [
                    { id: 'all', label: `All (${counts.all})` },
                    { id: 'must', label: `${t.examSprint.tagMust} (${counts.must})` },
                    { id: 'should', label: `${t.examSprint.tagShould} (${counts.should})` },
                    { id: 'if_time', label: `${t.examSprint.tagIfTime} (${counts.if_time})` },
                  ] as Array<{ id: 'all' | ExamPriorityTag; label: string }>
                ).map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => setTagFilter(btn.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer tabular-nums ${ tagFilter === btn.id ? 'bg-white text-[#0F172A] shadow-sm' : 'text-slate-600 hover:text-slate-900' }`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                <select
                  aria-label="Filter by unit"
                  value={unitFilter}
                  onChange={(e) => setUnitFilter(e.target.value)}
                  className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-slate-800 cursor-pointer"
                >
                  <option value="all">{t.examSprint.allUnits}</option>
                  {result.units.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>

                {unitFilter !== 'all' && (
                  <button
                    type="button"
                    disabled={Boolean(practicingUnit)}
                    onClick={() => triggerUnitQuiz(unitFilter)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#00BFFF] text-[#0F172A] hover:bg-[#00a6e0] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {practicingUnit === unitFilter ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckSquare className="h-3.5 w-3.5" />
                    )}
                    {t.examSprint.practiceUnitBtn}
                  </button>
                )}
              </div>
            </div>

            {onPracticeMultipleUnits && result.units.length > 0 && (
              <ExamTopicQuizPicker
                units={result.units}
                disabled={Boolean(practicingUnit)}
                onStart={(opts) =>
                  onPracticeMultipleUnits({
                    ...opts,
                    allClusters: result.clusters,
                    notes: openPlan.sources.notes,
                  })
                }
              />
            )}

            {/* Questions List */}
            {filteredClusters.length === 0 ? (
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-center text-sm text-slate-500">
                No questions match the selected filters.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredClusters.map((item) => {
                  const meta = tagMeta[item.tag];
                  const isExpanded = expandedId === item.id;
                  return (
                    <article
                      key={item.id}
                      className="rounded-xl border border-[#E2E8F0] bg-white p-5 transition-colors"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-2 min-w-0 flex-1">
                          <p className="text-xs flex flex-wrap items-center gap-2 text-slate-500">
                            <span className={meta.className}>{meta.label}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.unit}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-slate-700">
                              {item.marks} marks
                            </span>
                            {result.hasSyllabus && item.inSyllabus && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" />
                                  In syllabus
                                </span>
                              </>
                            )}
                          </p>

                          <h2 className="text-[15px] sm:text-base font-medium text-[#0F172A] leading-snug">
                            {item.question}
                          </h2>

                          <p className="text-xs text-slate-500">
                            {item.evidenceLine}
                            {confidenceMap[item.id] && (
                              <>
                                <span className="mx-2" aria-hidden="true">·</span>
                                <span
                                  className={
                                    confidenceMap[item.id] === 'know'
                                      ? 'text-emerald-700 font-medium'
                                      : confidenceMap[item.id] === 'shaky'
                                      ? 'text-amber-700 font-medium'
                                      : 'text-red-700 font-medium'
                                  }
                                >
                                  {confidenceMap[item.id] === 'know'
                                    ? t.examSprint.confKnow
                                    : confidenceMap[item.id] === 'shaky'
                                    ? t.examSprint.confShaky
                                    : t.examSprint.confDontKnow}
                                </span>
                              </>
                            )}
                          </p>
                          {(() => {
                            const trail = formatScoreTrail(
                              attemptsMap[makeExamPracticeKey(openPlan.id, item.id)] ?? []
                            );
                            if (!trail) return null;
                            return (
                              <p className="text-[11px] font-mono tabular-nums text-[#0369a1]">
                                Practice: {trail}
                              </p>
                            );
                          })()}
                        </div>

                        <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2.5 shrink-0">
                          <div className="text-right">
                            <span className="block text-[11px] text-slate-400">
                              Priority
                            </span>
                            <span className="font-mono tabular-nums text-sm font-semibold text-[#0F172A]">
                              {item.priorityScore}
                            </span>
                          </div>

                          <div className="flex flex-wrap sm:flex-col items-center sm:items-end gap-2">
                            <button
                              type="button"
                              onClick={() => fetchAnswer(item, explanationLanguage)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#87CEFA] bg-[#87CEFA]/20 text-[#0369a1] hover:bg-[#87CEFA]/25 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <PenLine className="h-3.5 w-3.5" />
                              {answersMap[getAnswerKey(item.id, explanationLanguage)]
                                ? t.examSprint.viewAnswer
                                : t.examSprint.writeAnswer}
                            </button>

                            <button
                              type="button"
                              onClick={() => openPracticeForQuestion(item)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E2E8F0] bg-white text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Write it yourself
                            </button>

                            {openPlan.sourceSessionId && onOpenInLearning ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenInLearning(
                                    openPlan.sourceSessionId!,
                                    item.unit,
                                    item.question
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#87CEFA] bg-white text-[#0369a1] hover:bg-[#87CEFA]/15 transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <BookOpen className="h-3.5 w-3.5" />
                                Open in Learning
                              </button>
                            ) : null}

                            {item.members.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setExpandedId(isExpanded ? null : item.id)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#0369a1] hover:underline cursor-pointer whitespace-nowrap"
                              >
                                {item.members.length} variants
                                {isExpanded ? (
                                  <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {isExpanded && item.members.length > 1 && (
                        <div className="mt-4 pt-3 border-t border-slate-100 space-y-2">
                          {item.members.map((m, idx) => (
                            <p
                              key={idx}
                              className="text-xs leading-relaxed text-slate-600"
                            >
                              <span className="font-mono text-slate-400 mr-2">
                                {m.year || (m.source === 'question_bank' ? 'QB' : 'Notes')} · {m.marks}m
                              </span>
                              {m.text}
                            </p>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}

        {practiceTarget && (
          <WriteItYourselfModal
            t={t}
            target={practiceTarget}
            explanationLanguage={explanationLanguage}
            onApplyStatus={(qId, status) => setQuestionConfidence(qId, status)}
            onAttemptSaved={(key, list) =>
              setAttemptsMap((prev) => ({ ...prev, [key]: list }))
            }
            onClose={() => setPracticeTarget(null)}
          />
        )}
      </div>
    );
  }

  // SETUP SCREEN — One clean card (empty for + New Plan, prefilled for editing/duplicate)
  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={handleOpenMyPlans}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0369a1] hover:underline mb-2 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t.myPlans.backToPlans}
          </button>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#0F172A]">
            {editingPlanId ? t.examSprint.title : t.myPlans.newPlanBtn}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {t.examSprint.setupSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleLoadSampleExam}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#87CEFA] bg-[#87CEFA]/20 text-[#0369a1] hover:bg-[#87CEFA]/25 transition-colors cursor-pointer whitespace-nowrap"
          >
            {t.examSprint.loadSampleExam}
          </button>
          {openPlan?.questions && (
            <button
              type="button"
              onClick={() => setMode('results')}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E2E8F0] text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              View Saved Questions
            </button>
          )}
          <select
            aria-label={t.common.explanationLang}
            value={explanationLanguage}
            onChange={(e) => onChangeLanguage(e.target.value as LanguageCode)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-slate-800 cursor-pointer"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.native}
              </option>
            ))}
          </select>
        </div>
      </header>

      {loading && (
        <div className="space-y-3">
          <p className="text-xs font-medium text-slate-500">
            {t.examSprint.analyzing}
          </p>
          <QuestionListSkeleton />
        </div>
      )}

      <form
        onSubmit={handleGenerate}
        className="rounded-2xl border border-[#E2E8F0] bg-white p-6 sm:p-8 space-y-6"
      >
        {/* Paper Details */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="exam-subject"
              className="block text-xs font-medium text-slate-600 mb-1.5"
            >
              {t.examSprint.subjectLabel}
            </label>
            <input
              id="exam-subject"
              type="text"
              required
              value={setupDraft.subjectName}
              onChange={(e) => updateSetup({ subjectName: e.target.value })}
              placeholder="e.g., Operating Systems"
              className="w-full rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#87CEFA]/50"
            />
          </div>

          <div>
            <label
              htmlFor="exam-date"
              className="block text-xs font-medium text-slate-600 mb-1.5"
            >
              {t.examSprint.examDateLabel}
            </label>
            <input
              id="exam-date"
              type="date"
              value={setupDraft.examDate}
              onChange={(e) => updateSetup({ examDate: e.target.value })}
              className="w-full rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#87CEFA]/50"
            />
          </div>

          <div>
            <label
              htmlFor="exam-total-marks"
              className="block text-xs font-medium text-slate-600 mb-1.5"
            >
              {t.examSprint.totalMarksLabel}
            </label>
            <input
              id="exam-total-marks"
              type="number"
              min={1}
              max={1000}
              value={setupDraft.totalMarks}
              onChange={(e) =>
                updateSetup({ totalMarks: Math.max(1, Number(e.target.value) || 100) })
              }
              className="w-full rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] px-3.5 py-2.5 text-sm font-mono tabular-nums text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#87CEFA]/50"
            />
          </div>
        </div>

        {/* Source Inputs */}
        <div className="space-y-5 pt-2 border-t border-slate-100">
          <SourceField
            id="exam-notes"
            label={t.examSprint.notesLabel}
            required
            requiredLabel="Required"
            optionalLabel="Optional"
            placeholder="Paste your lecture notes or upload PDF/DOCX..."
            value={setupDraft.notes}
            fileName={setupDraft.notesFileName}
            onChangeText={(notes) => updateSetup({ notes })}
            onFileExtracted={(notes, notesFileName) => updateSetup({ notes, notesFileName })}
          />

          <SourceField
            id="exam-syllabus"
            label={t.examSprint.syllabusLabel}
            requiredLabel="Required"
            optionalLabel="Optional"
            placeholder="Paste your official syllabus units and topics (optional)..."
            value={setupDraft.syllabus}
            fileName={setupDraft.syllabusFileName}
            onChangeText={(syllabus) => updateSetup({ syllabus })}
            onFileExtracted={(syllabus, syllabusFileName) =>
              updateSetup({ syllabus, syllabusFileName })
            }
          />

          <SourceField
            id="exam-qbank"
            label={t.examSprint.questionBankLabel}
            requiredLabel="Required"
            optionalLabel="Optional"
            placeholder="Paste questions from your college question bank (optional)..."
            value={setupDraft.questionBank}
            fileName={setupDraft.questionBankFileName}
            onChangeText={(questionBank) => updateSetup({ questionBank })}
            onFileExtracted={(questionBank, questionBankFileName) =>
              updateSetup({ questionBank, questionBankFileName })
            }
          />

          {/* Previous Year Papers (multiple, labelled by year) */}
          <div className="space-y-3 pt-5 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-[#0F172A] flex items-center gap-2">
                <span>{t.examSprint.pastPapersLabel}</span>
                <span className="text-xs font-normal text-slate-400">
                  Optional
                </span>
              </p>
              <button
                type="button"
                onClick={addPastPaper}
                disabled={setupDraft.pastPapers.length >= 12}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E2E8F0] text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                {t.examSprint.addPaperBtn}
              </button>
            </div>

            {setupDraft.pastPapers.length === 0 ? (
              <p className="text-xs text-slate-500">
                Add one or more past papers labelled by year for stronger repetition ranking. If left empty, questions are ranked by syllabus coverage and marks.
              </p>
            ) : (
              <div className="space-y-3">
                {setupDraft.pastPapers.map((paper) => (
                  <PastPaperRow
                    key={paper.id}
                    paper={paper}
                    onUpdate={(patch) => updatePastPaper(paper.id, patch)}
                    onRemove={() => removePastPaper(paper.id)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Paper Pattern Step (Mode A: Auto Detect / Mode B: Manual) */}
        <PaperPatternEditor
          mode={setupDraft.paperPatternMode ?? 'manual'}
          preset={setupDraft.paperPatternPreset ?? 'custom'}
          sections={setupDraft.paperPatternSections ?? []}
          totalPaperMarks={setupDraft.totalMarks > 0 ? setupDraft.totalMarks : 100}
          pastPapers={setupDraft.pastPapers}
          language={explanationLanguage}
          onChangeMode={(nextMode) => updateSetup({ paperPatternMode: nextMode })}
          onChangePreset={(nextPreset) => updateSetup({ paperPatternPreset: nextPreset })}
          onChangeSections={(nextSections) =>
            updateSetup({ paperPatternSections: nextSections })
          }
        />

        {error && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
            <div className="flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            <div className="flex items-center gap-3 shrink-0 pl-6 sm:pl-0">
              <button
                type="submit"
                className="text-xs font-semibold underline cursor-pointer whitespace-nowrap"
              >
                {t.common.retry}
              </button>
              <button
                type="button"
                onClick={handleLoadSampleExam}
                className="text-xs font-medium text-[#0369a1] underline cursor-pointer whitespace-nowrap"
              >
                {t.examSprint.loadSampleExam}
              </button>
            </div>
          </div>
        )}

        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-xs text-slate-500">
            {t.examSprint.disclaimer}
          </p>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-medium rounded-lg bg-[#00BFFF] text-[#0F172A] hover:bg-[#00a6e0] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {loading ? t.examSprint.analyzing : t.examSprint.generateBtn}
          </button>
        </div>
      </form>
    </div>
  );
};
