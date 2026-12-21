import type {
  ExamAnswerConfidence,
  ExamQuestionCluster,
  ExamQuestionsResult,
  QuizAttempt,
  SavedConcept,
} from '../types/study';
import { proportionalMinutesForMarks } from './paperPattern';

export const EXAM_SETUP_STORAGE_KEY = 'studyverse_exam_sprint_setup';
export const EXAM_RESULT_STORAGE_KEY = 'studyverse_exam_sprint_result';
export const EXAM_ANSWERS_STORAGE_KEY = 'studyverse_exam_sprint_answers';
export const EXAM_CONFIDENCE_STORAGE_KEY = 'studyverse_exam_sprint_confidence';
export const EXAM_PLAN_STORAGE_KEY = 'studyverse_exam_sprint_plan';

export interface ExamPlanDay {
  dayNumber: number;
  date: string; // YYYY-MM-DD
  isRevisionDay: boolean;
  questions: ExamQuestionCluster[];
  totalMarks: number;
  estimatedMinutes: number;
}

export interface ExamStudyPlan {
  daysLeft: number;
  hasExamDate: boolean;
  triageMode: boolean;
  replanned: boolean;
  dailyMarkTarget: number;
  days: ExamPlanDay[];
  totalScheduledQuestions: number;
  totalScheduledMarks: number;
  generatedAt: string;
}

export type UnitReadinessColor = 'green' | 'amber' | 'red';

export interface UnitReadinessSummary {
  unit: string;
  color: UnitReadinessColor;
  totalMarks: number;
  knowMarks: number;
  coveragePercent: number;
  knowCount: number;
  shakyCount: number;
  dontKnowCount: number;
  unmarkedCount: number;
  mustDoCount: number;
  quizMistakes: number;
  difficultSentences: number;
  clickSignals: number;
  mustDoQuestions: ExamQuestionCluster[];
}

export interface ExamReadinessSummary {
  hasExamData: boolean;
  coveredMarks: number;
  totalMarks: number;
  readinessPercent: number;
  units: UnitReadinessSummary[];
  todaysFocus: ExamQuestionCluster[];
}

export function loadExamSprintResult(): ExamQuestionsResult | null {
  try {
    const raw = localStorage.getItem(EXAM_RESULT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ExamQuestionsResult) : null;
  } catch {
    return null;
  }
}

export function loadExamConfidenceMap(): Record<string, ExamAnswerConfidence> {
  try {
    const raw = localStorage.getItem(EXAM_CONFIDENCE_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, ExamAnswerConfidence>) : {};
  } catch {
    return {};
  }
}

export function loadExamPlan(): ExamStudyPlan | null {
  try {
    const raw = localStorage.getItem(EXAM_PLAN_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ExamStudyPlan) : null;
  } catch {
    return null;
  }
}

export function saveExamPlan(plan: ExamStudyPlan | null): void {
  try {
    if (!plan) {
      localStorage.removeItem(EXAM_PLAN_STORAGE_KEY);
    } else {
      localStorage.setItem(EXAM_PLAN_STORAGE_KEY, JSON.stringify(plan));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(base: Date, offset: number): Date {
  const next = new Date(base);
  next.setDate(next.getDate() + offset);
  return next;
}

export function computeDaysLeft(examDate: string): { daysLeft: number; hasExamDate: boolean } {
  if (!examDate || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) {
    return { daysLeft: 7, hasExamDate: false };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exam = new Date(`${examDate}T00:00:00`);
  const diff = Math.ceil((exam.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  return {
    daysLeft: Number.isFinite(diff) ? Math.max(1, diff) : 7,
    hasExamDate: true,
  };
}

export function estimateMinutesForMarks(marks: number): number {
  return proportionalMinutesForMarks(marks);
}

export function formatStudyDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export function formatPlanDate(iso: string, lang: 'en' | 'hi' | 'mr'): string {
  try {
    const locale = lang === 'hi' ? 'hi-IN' : lang === 'mr' ? 'mr-IN' : 'en-US';
    return new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(new Date(`${iso}T00:00:00`));
  } catch {
    return iso;
  }
}

const TAG_ORDER: Record<ExamQuestionCluster['tag'], number> = {
  must: 0,
  should: 1,
  if_time: 2,
};

const CONF_URGENCY: Record<string, number> = {
  dont_know: 0,
  shaky: 1,
  unmarked: 2,
  know: 3,
};

/**
 * Pure TypeScript deterministic study planner (zero AI calls).
 * - Spreads questions across `daysLeft`, reserving the final day for revision (when daysLeft >= 2).
 * - Initial plan: puts "Must do" first, grouped by unit.
 * - Replan: takes only unfinished questions (not "know"), puts Shaky & Don't know first.
 * - Caps each day at ~40-60 marks of study.
 * - Activates Triage mode (only Must do items) when exam is close.
 */
export function buildExamStudyPlan(params: {
  result: ExamQuestionsResult;
  confidenceMap: Record<string, ExamAnswerConfidence>;
  mode?: 'initial' | 'replan';
}): ExamStudyPlan {
  const mode = params.mode ?? 'initial';
  const { daysLeft, hasExamDate } = computeDaysLeft(params.result.examDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Reserve the last day for revision whenever there are at least 2 days
  const studyDayCount = daysLeft >= 2 ? daysLeft - 1 : 1;
  const totalAllMarks = params.result.clusters.reduce((acc, q) => acc + Math.max(1, q.marks), 0);

  // Activate Triage mode when the exam is close (<= 2 days away, or <= 3 days with heavy load)
  const triageMode =
    hasExamDate && (daysLeft <= 2 || (daysLeft <= 3 && totalAllMarks > studyDayCount * 55));

  // Filter candidate questions
  let candidates = [...params.result.clusters];

  if (mode === 'replan') {
    const unfinished = candidates.filter((q) => params.confidenceMap[q.id] !== 'know');
    candidates = unfinished;
  }

  if (triageMode) {
    const mustOnly = candidates.filter((q) => q.tag === 'must');
    if (mustOnly.length > 0) {
      candidates = mustOnly;
    }
  }

  // Sort candidates
  if (mode === 'replan') {
    // Replan: Shaky & Don't know FIRST, then Must do, then unit, then priority
    candidates.sort((a, b) => {
      const confA = CONF_URGENCY[params.confidenceMap[a.id] ?? 'unmarked'];
      const confB = CONF_URGENCY[params.confidenceMap[b.id] ?? 'unmarked'];
      if (confA !== confB) return confA - confB;
      if (TAG_ORDER[a.tag] !== TAG_ORDER[b.tag]) return TAG_ORDER[a.tag] - TAG_ORDER[b.tag];
      if (a.unit !== b.unit) return a.unit.localeCompare(b.unit);
      return b.priorityScore - a.priorityScore;
    });
  } else {
    // Initial: Must do FIRST, grouped by unit (highest-mark unit first)
    const unitWeight = new Map<string, number>();
    for (const q of candidates) {
      if (q.tag === 'must') {
        unitWeight.set(q.unit, (unitWeight.get(q.unit) ?? 0) + q.marks);
      }
    }
    candidates.sort((a, b) => {
      if (TAG_ORDER[a.tag] !== TAG_ORDER[b.tag]) return TAG_ORDER[a.tag] - TAG_ORDER[b.tag];
      if (a.unit !== b.unit) {
        const wDiff = (unitWeight.get(b.unit) ?? 0) - (unitWeight.get(a.unit) ?? 0);
        if (wDiff !== 0) return wDiff;
        return a.unit.localeCompare(b.unit);
      }
      return b.priorityScore - a.priorityScore;
    });
  }

  // Spread across studyDayCount with a realistic 40–60 marks/day target
  const totalCandidateMarks = candidates.reduce((acc, q) => acc + Math.max(1, q.marks), 0);
  const idealPerDay = Math.ceil(totalCandidateMarks / studyDayCount);
  const dailyMarkTarget = Math.min(60, Math.max(40, idealPerDay || 45));
  const softMaxPerDay = 60;

  const studyBuckets: ExamQuestionCluster[][] = Array.from(
    { length: studyDayCount },
    () => []
  );
  const bucketMarks: number[] = Array(studyDayCount).fill(0);

  let dayIdx = 0;
  for (const q of candidates) {
    const qMarks = Math.max(1, q.marks);

    // Advance to next day when adding this question would exceed the daily target (40-60)
    if (
      dayIdx < studyDayCount - 1 &&
      studyBuckets[dayIdx].length > 0 &&
      (bucketMarks[dayIdx] >= dailyMarkTarget || bucketMarks[dayIdx] + qMarks > softMaxPerDay)
    ) {
      dayIdx += 1;
    }

    studyBuckets[dayIdx].push(q);
    bucketMarks[dayIdx] += qMarks;
  }

  const days: ExamPlanDay[] = studyBuckets.map((questions, idx) => {
    const marksSum = questions.reduce((acc, q) => acc + Math.max(1, q.marks), 0);
    const estMins = questions.reduce((acc, q) => acc + estimateMinutesForMarks(q.marks), 0);
    return {
      dayNumber: idx + 1,
      date: toIsoDate(addDays(today, idx)),
      isRevisionDay: false,
      questions,
      totalMarks: marksSum,
      estimatedMinutes: estMins,
    };
  });

  // Reserve last day explicitly for revision (when daysLeft >= 2)
  if (daysLeft >= 2) {
    const revisionItems = params.result.clusters
      .filter((q) => {
        const c = params.confidenceMap[q.id];
        return c === 'dont_know' || c === 'shaky' || q.tag === 'must';
      })
      .sort((a, b) => {
        const cA = CONF_URGENCY[params.confidenceMap[a.id] ?? 'unmarked'];
        const cB = CONF_URGENCY[params.confidenceMap[b.id] ?? 'unmarked'];
        if (cA !== cB) return cA - cB;
        return b.priorityScore - a.priorityScore;
      })
      .slice(0, 8);

    const revMarks = revisionItems.reduce((acc, q) => acc + Math.max(1, q.marks), 0);
    days.push({
      dayNumber: daysLeft,
      date: toIsoDate(addDays(today, daysLeft - 1)),
      isRevisionDay: true,
      questions: revisionItems,
      totalMarks: revMarks,
      estimatedMinutes: Math.max(30, Math.round(revMarks * 1.5)),
    });
  }

  return {
    daysLeft,
    hasExamDate,
    triageMode,
    replanned: mode === 'replan',
    dailyMarkTarget,
    days,
    totalScheduledQuestions: candidates.length,
    totalScheduledMarks: totalCandidateMarks,
    generatedAt: new Date().toISOString(),
  };
}

const MATCH_STOP_WORDS = new Set([
  'unit', 'chapter', 'module', 'part', 'topic', 'section', 'paper',
  'exam', 'quiz', 'practice', 'with', 'from', 'that', 'this', 'into',
  'about', 'overview', 'introduction', 'fundamentals', 'basics', 'general',
  'security', 'control', 'principles',
]);

function topicsLooselyMatch(a: string, b: string): boolean {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const xTokens = x
    .split(/[\s,:/\-()]+/)
    .filter((t) => t.length >= 4 && !MATCH_STOP_WORDS.has(t));
  const ySet = new Set(
    y
      .split(/[\s,:/\-()]+/)
      .filter((t) => t.length >= 4 && !MATCH_STOP_WORDS.has(t))
  );
  return xTokens.some((tok) => ySet.has(tok));
}

export function computeExamReadiness(params: {
  result: ExamQuestionsResult | null;
  confidenceMap: Record<string, ExamAnswerConfidence>;
  savedConcepts: SavedConcept[];
  quizAttempts: QuizAttempt[];
}): ExamReadinessSummary {
  const { result, confidenceMap, savedConcepts, quizAttempts } = params;
  if (!result || result.clusters.length === 0) {
    return {
      hasExamData: false,
      coveredMarks: 0,
      totalMarks: 0,
      readinessPercent: 0,
      units: [],
      todaysFocus: [],
    };
  }

  let totalMarks = 0;
  let coveredMarks = 0;

  for (const q of result.clusters) {
    const m = Math.max(1, q.marks);
    totalMarks += m;
    if (confidenceMap[q.id] === 'know') {
      coveredMarks += m;
    }
  }

  const readinessPercent =
    totalMarks > 0 ? Math.round((coveredMarks / totalMarks) * 100) : 0;

  const unresolvedConcepts = savedConcepts.filter((c) => !c.isUnderstood);

  const units: UnitReadinessSummary[] = result.units.map((unit) => {
    const unitQs = result.clusters.filter((q) => q.unit === unit);
    const mustDoQuestions = unitQs.filter((q) => q.tag === 'must');
    const unitTotalMarks = unitQs.reduce((acc, q) => acc + Math.max(1, q.marks), 0);
    const knowMarks = unitQs
      .filter((q) => confidenceMap[q.id] === 'know')
      .reduce((acc, q) => acc + Math.max(1, q.marks), 0);

    const knowCount = unitQs.filter((q) => confidenceMap[q.id] === 'know').length;
    const shakyCount = unitQs.filter((q) => confidenceMap[q.id] === 'shaky').length;
    const dontKnowCount = unitQs.filter((q) => confidenceMap[q.id] === 'dont_know').length;
    const unmarkedCount = unitQs.length - knowCount - shakyCount - dontKnowCount;

    let quizMistakes = 0;
    for (const attempt of quizAttempts) {
      for (const qq of attempt.quizData.questions) {
        if (attempt.userAnswers[qq.id] !== qq.correctIndex) {
          if (
            topicsLooselyMatch(qq.topic || '', unit) ||
            topicsLooselyMatch(attempt.topic || '', unit)
          ) {
            quizMistakes += 1;
          }
        }
      }
    }

    let difficultSentences = 0;
    let clickSignals = 0;
    for (const c of unresolvedConcepts) {
      const matchedUnit =
        topicsLooselyMatch(c.topic, unit) ||
        unitQs.some((q) => topicsLooselyMatch(c.topic, q.question));
      if (matchedUnit) {
        if (c.isDifficult) difficultSentences += 1;
        if (c.selectionCount > 1) clickSignals += c.selectionCount;
      }
    }

    const coveragePercent =
      unitTotalMarks > 0 ? Math.round((knowMarks / unitTotalMarks) * 100) : 0;

    let color: UnitReadinessColor = 'amber';
    if (
      coveragePercent >= 70 &&
      dontKnowCount === 0 &&
      quizMistakes === 0
    ) {
      color = 'green';
    } else if (
      dontKnowCount > 0 ||
      quizMistakes >= 2 ||
      (coveragePercent < 35 && (shakyCount > 0 || difficultSentences > 0 || quizMistakes > 0))
    ) {
      color = 'red';
    } else if (coveragePercent === 0 && knowCount === 0) {
      color = 'red';
    }

    return {
      unit,
      color,
      totalMarks: unitTotalMarks,
      knowMarks,
      coveragePercent,
      knowCount,
      shakyCount,
      dontKnowCount,
      unmarkedCount,
      mustDoCount: mustDoQuestions.length,
      quizMistakes,
      difficultSentences,
      clickSignals,
      mustDoQuestions,
    };
  });

  // Today's focus: next 3 questions from Shaky + Don't know + Must do (excluding Know)
  const focusPool = result.clusters.filter((q) => confidenceMap[q.id] !== 'know');
  focusPool.sort((a, b) => {
    const score = (q: ExamQuestionCluster) => {
      const conf = confidenceMap[q.id];
      const isMust = q.tag === 'must';
      if (conf === 'dont_know' && isMust) return 0;
      if (conf === 'shaky' && isMust) return 1;
      if (conf === 'dont_know') return 2;
      if (conf === 'shaky') return 3;
      if (isMust) return 4;
      if (q.tag === 'should') return 5;
      return 6;
    };
    const sA = score(a);
    const sB = score(b);
    if (sA !== sB) return sA - sB;
    return b.priorityScore - a.priorityScore;
  });

  return {
    hasExamData: true,
    coveredMarks,
    totalMarks,
    readinessPercent,
    units,
    todaysFocus: focusPool.slice(0, 3),
  };
}

/**
 * Extracts a focused study text for a unit's Must do topics so the quiz generator
 * creates 5+ MCQs strictly from that unit's Must do topics.
 */
export function buildUnitQuizMaterial(
  unit: string,
  mustDoQuestions: ExamQuestionCluster[],
  allUnitQuestions: ExamQuestionCluster[],
  notes: string
): string {
  const targetQs = mustDoQuestions.length > 0 ? mustDoQuestions : allUnitQuestions;
  const keywords = new Set(
    [unit, ...targetQs.map((q) => q.question)]
      .join(' ')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4)
  );

  const paragraphs = notes
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const scored = paragraphs
    .map((p) => {
      const lower = p.toLowerCase();
      let hits = 0;
      keywords.forEach((kw) => {
        if (lower.includes(kw)) hits += 1;
      });
      return { p, hits };
    })
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits);

  const selectedNotes =
    scored.length > 0
      ? scored
          .slice(0, 18)
          .map((x) => x.p)
          .join('\n\n')
      : notes.slice(0, 12000);

  const headerLines = [
    `UNIT FOCUS: ${unit}`,
    'IMPORTANT RULE: Generate MCQs ONLY from the Must-do topics listed below for this unit. Set each question\'s "topic" field exactly to the unit name shown above.',
    '',
    'MUST-DO TOPICS FOR THIS UNIT:',
    ...targetQs.map((q, i) => `${i + 1}. ${q.question}`),
    '',
    'RELEVANT NOTES EXCERPT:',
    selectedNotes,
  ];

  return headerLines.join('\n').slice(0, 45000);
}
