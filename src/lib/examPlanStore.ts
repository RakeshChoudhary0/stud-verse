import type {
  ExamAnswerConfidence,
  ExamAnswerData,
  ExamPlanPaperPattern,
  ExamPlanStatus,
  ExamQuestionsResult,
  ExamSprintPlanRecord,
  ExamSprintSetup,
  PaperPatternPreset,
  PaperPatternSection,
} from '../types/study';
import { createClientId, getOrCreateAnonymousSessionId } from './storage';
import { buildExamStudyPlan, type ExamStudyPlan } from './examPlan';
import { clonePatternSections } from './paperPattern';

// Legacy single-plan keys (migrated automatically and never lost)
const LEGACY_KEYS = {
  setup: 'studyverse_exam_sprint_setup',
  result: 'studyverse_exam_sprint_result',
  answers: 'studyverse_exam_sprint_answers',
  confidence: 'studyverse_exam_sprint_confidence',
  plan: 'studyverse_exam_sprint_plan',
};

const PLANS_KEY_PREFIX = 'studyverse_exam_plans';
const MIGRATED_KEY_PREFIX = 'studyverse_exam_plans_migrated_v1';
const ACTIVE_PLAN_KEY_PREFIX = 'studyverse_active_exam_plan_id';

function plansStorageKey(anonId: string): string {
  return `${PLANS_KEY_PREFIX}:${anonId}`;
}

function migratedFlagKey(anonId: string): string {
  return `${MIGRATED_KEY_PREFIX}:${anonId}`;
}

function activePlanKey(anonId: string): string {
  return `${ACTIVE_PLAN_KEY_PREFIX}:${anonId}`;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export interface PaperPatternMetaInput {
  mode?: 'auto' | 'manual';
  preset?: PaperPatternPreset;
  sections?: PaperPatternSection[];
}

export function extractPaperPattern(
  result: ExamQuestionsResult | null,
  meta?: PaperPatternMetaInput | null
): ExamPlanPaperPattern | null {
  const hasSections = Array.isArray(meta?.sections) && meta!.sections!.length > 0;
  if (!result && !hasSections) return null;
  return {
    paperTotalMarks: result?.paperTotalMarks ?? 0,
    usedPastPapers: result?.usedPastPapers ?? false,
    hasQuestionBank: result?.hasQuestionBank ?? false,
    hasSyllabus: result?.hasSyllabus ?? false,
    rankingNote: result?.rankingNote ?? '',
    totalExtracted: result?.totalExtracted ?? 0,
    units: result?.units ?? [],
    ...(meta?.mode ? { mode: meta.mode } : {}),
    ...(meta?.preset ? { preset: meta.preset } : {}),
    ...(meta?.sections ? { sections: meta.sections } : {}),
  };
}

export function isExamDatePassed(examDate: string): boolean {
  if (!examDate || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exam = new Date(`${examDate}T00:00:00`);
  return exam.getTime() < today.getTime();
}

export function getDaysLeftInfo(examDate: string): {
  days: number | null;
  isOver: boolean;
  label: string;
} {
  if (!examDate || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) {
    return { days: null, isOver: false, label: 'No date set' };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exam = new Date(`${examDate}T00:00:00`);
  const diff = Math.ceil((exam.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (!Number.isFinite(diff)) {
    return { days: null, isOver: false, label: 'No date set' };
  }
  if (diff < 0) return { days: diff, isOver: true, label: 'Exam over' };
  if (diff === 0) return { days: 0, isOver: false, label: 'Exam today' };
  if (diff === 1) return { days: 1, isOver: false, label: '1 day left' };
  return { days: diff, isOver: false, label: `${diff} days left` };
}

export function getEffectivePlanStatus(plan: ExamSprintPlanRecord): ExamPlanStatus {
  if (plan.status === 'archived') return 'archived';
  if (plan.status === 'completed' || isExamDatePassed(plan.examDate)) return 'completed';
  return 'active';
}

export function computePlanReadinessPercent(plan: ExamSprintPlanRecord): {
  coveredMarks: number;
  totalMarks: number;
  percent: number;
} {
  const clusters = plan.questions?.clusters ?? [];
  let totalMarks = 0;
  let coveredMarks = 0;
  for (const q of clusters) {
    const m = Math.max(1, q.marks);
    totalMarks += m;
    if (plan.studyStatus[q.id] === 'know') coveredMarks += m;
  }
  return {
    coveredMarks,
    totalMarks,
    percent: totalMarks > 0 ? Math.round((coveredMarks / totalMarks) * 100) : 0,
  };
}

export function emptyPlanSources(): ExamSprintPlanRecord['sources'] {
  return {
    notes: '',
    syllabus: '',
    questionBank: '',
    pastPapers: [],
    totalMarks: 100,
  };
}

export function createEmptyExamPlan(anonId: string): ExamSprintPlanRecord {
  const now = new Date().toISOString();
  return {
    id: createClientId(),
    anonymousSessionId: anonId,
    subjectName: '',
    examDate: '',
    createdAt: now,
    updatedAt: now,
    status: 'active',
    sources: emptyPlanSources(),
    questions: null,
    answers: {},
    studyStatus: {},
    dailyPlan: null,
    paperPattern: null,
  };
}

export function duplicateExamPlan(
  source: ExamSprintPlanRecord,
  anonId: string
): ExamSprintPlanRecord {
  const now = new Date().toISOString();
  return {
    id: createClientId(),
    anonymousSessionId: anonId,
    subjectName: `${source.subjectName.trim() || 'Untitled Exam'} (Copy)`,
    examDate: '',
    createdAt: now,
    updatedAt: now,
    status: 'active',
    sources: {
      ...source.sources,
      pastPapers: source.sources.pastPapers.map((p) => ({
        ...p,
        id: createClientId(),
      })),
    },
    questions: null,
    answers: {},
    studyStatus: {},
    dailyPlan: null,
    paperPattern:
      source.paperPattern &&
      (source.paperPattern.sections?.length || source.paperPattern.preset || source.paperPattern.mode)
        ? {
            paperTotalMarks: source.sources.totalMarks || source.paperPattern.paperTotalMarks || 100,
            usedPastPapers: false,
            hasQuestionBank: false,
            hasSyllabus: false,
            rankingNote: '',
            totalExtracted: 0,
            units: [],
            mode: source.paperPattern.mode,
            preset: source.paperPattern.preset,
            sections: source.paperPattern.sections
              ? clonePatternSections(source.paperPattern.sections)
              : undefined,
          }
        : null,
  };
}

export function planToSetup(plan: ExamSprintPlanRecord): ExamSprintSetup {
  return {
    subjectName: plan.subjectName,
    examDate: plan.examDate,
    totalMarks: plan.sources.totalMarks || 100,
    notes: plan.sources.notes || '',
    notesFileName: plan.sources.notesFileName,
    syllabus: plan.sources.syllabus || '',
    syllabusFileName: plan.sources.syllabusFileName,
    questionBank: plan.sources.questionBank || '',
    questionBankFileName: plan.sources.questionBankFileName,
    pastPapers: Array.isArray(plan.sources.pastPapers) ? plan.sources.pastPapers : [],
    paperPatternMode: plan.paperPattern?.mode,
    paperPatternPreset: plan.paperPattern?.preset,
    paperPatternSections: plan.paperPattern?.sections
      ? plan.paperPattern.sections.map((s) => ({ ...s }))
      : undefined,
  };
}

function migrateLegacySinglePlan(anonId: string): ExamSprintPlanRecord | null {
  try {
    if (localStorage.getItem(migratedFlagKey(anonId)) === '1') return null;
  } catch {
    return null;
  }

  const legacySetup = readJson<Partial<ExamSprintSetup> | null>(LEGACY_KEYS.setup, null);
  const legacyResult = readJson<ExamQuestionsResult | null>(LEGACY_KEYS.result, null);
  const legacyAnswers = readJson<Record<string, ExamAnswerData>>(LEGACY_KEYS.answers, {});
  const legacyConf = readJson<Record<string, ExamAnswerConfidence>>(LEGACY_KEYS.confidence, {});
  const legacyDailyPlan = readJson<ExamStudyPlan | null>(LEGACY_KEYS.plan, null);

  const hasMeaningfulLegacyData = Boolean(
    legacyResult ||
      (legacySetup &&
        ((legacySetup.subjectName && legacySetup.subjectName.trim().length > 0) ||
          (legacySetup.notes && legacySetup.notes.trim().length > 0)))
  );

  try {
    localStorage.setItem(migratedFlagKey(anonId), '1');
  } catch {
    // ignore
  }

  if (!hasMeaningfulLegacyData) return null;

  const subjectName =
    legacyResult?.subjectName || legacySetup?.subjectName?.trim() || 'Migrated Exam Plan';
  const examDate = legacyResult?.examDate || legacySetup?.examDate || '';
  const createdAt = legacyResult?.generatedAt || new Date().toISOString();
  const status: ExamPlanStatus = isExamDatePassed(examDate) ? 'completed' : 'active';

  const dailyPlan =
    legacyDailyPlan ||
    (legacyResult
      ? buildExamStudyPlan({ result: legacyResult, confidenceMap: legacyConf, mode: 'initial' })
      : null);

  return {
    id: createClientId(),
    anonymousSessionId: anonId,
    subjectName,
    examDate,
    createdAt,
    updatedAt: createdAt,
    status,
    sources: {
      notes: legacySetup?.notes || '',
      notesFileName: legacySetup?.notesFileName,
      syllabus: legacySetup?.syllabus || '',
      syllabusFileName: legacySetup?.syllabusFileName,
      questionBank: legacySetup?.questionBank || '',
      questionBankFileName: legacySetup?.questionBankFileName,
      pastPapers: Array.isArray(legacySetup?.pastPapers) ? legacySetup!.pastPapers! : [],
      totalMarks:
        typeof legacySetup?.totalMarks === 'number' && legacySetup.totalMarks > 0
          ? legacySetup.totalMarks
          : legacyResult?.paperTotalMarks || 100,
    },
    questions: legacyResult,
    answers: legacyAnswers,
    studyStatus: legacyConf,
    dailyPlan: dailyPlan ? (dailyPlan as unknown as Record<string, unknown>) : null,
    paperPattern: extractPaperPattern(legacyResult),
  };
}

/**
 * Loads all exam plans for the current session ID, migrating legacy single-plan data if present
 * and auto-transitioning any active plan whose exam date has passed into "completed" (Previous).
 */
export function loadExamPlans(anonId: string = getOrCreateAnonymousSessionId()): ExamSprintPlanRecord[] {
  const key = plansStorageKey(anonId);
  let plans = readJson<ExamSprintPlanRecord[]>(key, []);

  // Run one-time lossless migration from legacy single-plan keys
  const migrated = migrateLegacySinglePlan(anonId);
  if (migrated) {
    plans = [migrated, ...plans];
    writeJson(key, plans);
  }

  // Auto-move expired active plans to Previous ("completed")
  let changed = false;
  const normalized = plans.map((p) => {
    if (p.status === 'active' && isExamDatePassed(p.examDate)) {
      changed = true;
      return { ...p, status: 'completed' as const };
    }
    return p;
  });

  if (changed) {
    writeJson(key, normalized);
  }

  return normalized.sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export function saveExamPlans(
  plans: ExamSprintPlanRecord[],
  anonId: string = getOrCreateAnonymousSessionId()
): void {
  writeJson(plansStorageKey(anonId), plans);
}

export function getActiveExamPlanId(anonId: string = getOrCreateAnonymousSessionId()): string | null {
  try {
    return localStorage.getItem(activePlanKey(anonId));
  } catch {
    return null;
  }
}

export function setActiveExamPlanId(
  id: string | null,
  anonId: string = getOrCreateAnonymousSessionId()
): void {
  try {
    if (id) localStorage.setItem(activePlanKey(anonId), id);
    else localStorage.removeItem(activePlanKey(anonId));
  } catch {
    // ignore
  }
}

export function clearExamPlansForSession(
  anonId: string = getOrCreateAnonymousSessionId()
): void {
  try {
    localStorage.removeItem(plansStorageKey(anonId));
    localStorage.removeItem(activePlanKey(anonId));
    localStorage.removeItem(LEGACY_KEYS.setup);
    localStorage.removeItem(LEGACY_KEYS.result);
    localStorage.removeItem(LEGACY_KEYS.answers);
    localStorage.removeItem(LEGACY_KEYS.confidence);
    localStorage.removeItem(LEGACY_KEYS.plan);
  } catch {
    // ignore
  }
}
