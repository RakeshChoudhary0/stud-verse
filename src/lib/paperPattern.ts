import type {
  ExamQuestionCluster,
  PaperPatternPreset,
  PaperPatternSection,
} from '../types/study';
import { createClientId } from './storage';

export const PAPER_MARKS_OPTIONS = [1, 2, 3, 4, 5, 8, 10] as const;

export function getPresetSections(preset: PaperPatternPreset): PaperPatternSection[] {
  if (preset === 'mu_80') {
    return [
      {
        id: createClientId(),
        name: 'Q1 (Short Notes)',
        marksPerQuestion: 5,
        totalGiven: 6,
        toAttempt: 4,
      },
      {
        id: createClientId(),
        name: 'Section B (Long Answers)',
        marksPerQuestion: 10,
        totalGiven: 8,
        toAttempt: 6,
      },
    ];
  }
  if (preset === 'internal_40') {
    return [
      {
        id: createClientId(),
        name: 'Section A (Short Answers)',
        marksPerQuestion: 5,
        totalGiven: 3,
        toAttempt: 2,
      },
      {
        id: createClientId(),
        name: 'Section B (Long Answers)',
        marksPerQuestion: 10,
        totalGiven: 4,
        toAttempt: 3,
      },
    ];
  }
  return [
    {
      id: createClientId(),
      name: 'Section A',
      marksPerQuestion: 5,
      totalGiven: 6,
      toAttempt: 4,
    },
  ];
}

export function clonePatternSections(sections: PaperPatternSection[]): PaperPatternSection[] {
  return sections.map((s) => ({
    ...s,
    id: createClientId(),
  }));
}

export function computePatternTotalMarks(sections: PaperPatternSection[]): number {
  return sections.reduce(
    (sum, s) => sum + Math.max(0, Math.round(s.toAttempt)) * Math.max(0, Math.round(s.marksPerQuestion)),
    0
  );
}

/**
 * Rule: prepare N + 2 buffer questions per section, never exceeding M.
 */
export function computePrepareTarget(section: PaperPatternSection): number {
  const m = Math.max(1, Math.round(section.totalGiven));
  const n = Math.max(1, Math.min(m, Math.round(section.toAttempt)));
  return Math.min(m, n + 2);
}

/**
 * Study time strictly proportional to marks (4 min per mark, min 5 min).
 * e.g. 2 marks -> 8m (rounded 10m), 5 marks -> 20m, 10 marks -> 40m.
 */
export function proportionalMinutesForMarks(marks: number): number {
  const safe = Math.max(1, marks);
  return Math.max(5, Math.round(safe * 4));
}

export interface SectionCoverageSummary {
  section: PaperPatternSection;
  prepareTarget: number;
  matchedQuestions: ExamQuestionCluster[];
  stillNeeded: number;
  marksPossible: number;
  marksSecured: number;
  estimatedMinutes: number;
  summaryLine: string;
}

export interface PatternCoverageReport {
  hasPattern: boolean;
  sections: SectionCoverageSummary[];
  totalPatternMarks: number;
  totalMarksSecured: number;
  totalPrepareTarget: number;
  totalMatched: number;
}

/**
 * Pure TypeScript pattern matcher (zero AI calls).
 * Maps ranked questions into paper sections by closest marks match without duplicating a question across sections.
 */
export function computePatternCoverage(
  sections: PaperPatternSection[] | undefined,
  clusters: ExamQuestionCluster[]
): PatternCoverageReport {
  if (!sections || sections.length === 0) {
    return {
      hasPattern: false,
      sections: [],
      totalPatternMarks: 0,
      totalMarksSecured: 0,
      totalPrepareTarget: 0,
      totalMatched: 0,
    };
  }

  const usedIds = new Set<string>();
  const sortedPool = [...clusters].sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    return b.marks - a.marks;
  });

  // Match higher-mark sections first so long-answer questions aren't swallowed by short sections
  const order = sections
    .map((s, idx) => ({ s, idx }))
    .sort((a, b) => b.s.marksPerQuestion - a.s.marksPerQuestion);

  const resultsByIdx = new Map<number, SectionCoverageSummary>();

  for (const { s, idx } of order) {
    const m = Math.max(1, Math.round(s.totalGiven));
    const n = Math.max(1, Math.min(m, Math.round(s.toAttempt)));
    const marks = Math.max(1, Math.round(s.marksPerQuestion));
    const prepareTarget = computePrepareTarget(s);

    // 1. Exact marks match first
    const matched: ExamQuestionCluster[] = [];
    for (const q of sortedPool) {
      if (matched.length >= prepareTarget) break;
      if (usedIds.has(q.id)) continue;
      if (Math.round(q.marks) === marks) {
        matched.push(q);
        usedIds.add(q.id);
      }
    }

    // 2. Nearby marks match (within 2 marks) if section still needs questions
    if (matched.length < prepareTarget) {
      for (const q of sortedPool) {
        if (matched.length >= prepareTarget) break;
        if (usedIds.has(q.id)) continue;
        if (Math.abs(Math.round(q.marks) - marks) <= 2) {
          matched.push(q);
          usedIds.add(q.id);
        }
      }
    }

    const stillNeeded = Math.max(0, prepareTarget - matched.length);
    const marksPossible = n * marks;
    const marksSecured = Math.min(n, matched.length) * marks;
    const estimatedMinutes = prepareTarget * proportionalMinutesForMarks(marks);
    const summaryLine = `Prepare ${prepareTarget} of ${m} likely questions in ${s.name.trim() || 'Section'} (${n} x ${marks} marks)`;

    resultsByIdx.set(idx, {
      section: s,
      prepareTarget,
      matchedQuestions: matched,
      stillNeeded,
      marksPossible,
      marksSecured,
      estimatedMinutes,
      summaryLine,
    });
  }

  const orderedSummaries = sections.map((_, idx) => resultsByIdx.get(idx)!);
  const totalPatternMarks = orderedSummaries.reduce((acc, r) => acc + r.marksPossible, 0);
  const totalMarksSecured = orderedSummaries.reduce((acc, r) => acc + r.marksSecured, 0);
  const totalPrepareTarget = orderedSummaries.reduce((acc, r) => acc + r.prepareTarget, 0);
  const totalMatched = orderedSummaries.reduce((acc, r) => acc + r.matchedQuestions.length, 0);

  return {
    hasPattern: true,
    sections: orderedSummaries,
    totalPatternMarks,
    totalMarksSecured,
    totalPrepareTarget,
    totalMatched,
  };
}
