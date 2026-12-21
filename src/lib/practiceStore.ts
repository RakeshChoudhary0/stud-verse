import type { ExamAnswerConfidence, PracticeAttemptRecord } from '../types/study';
import { getOrCreateAnonymousSessionId } from './storage';

const STORAGE_PREFIX = 'studyverse_practice_attempts_v1';

function storageKey(anonId: string): string {
  return `${STORAGE_PREFIX}:${anonId}`;
}

export function getRecommendedSeconds(marks: number): number {
  const safe = Math.max(1, marks);
  return Math.max(60, Math.round(safe * 90)); // ~1.5 minutes per mark
}

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatMarksValue(val: number): string {
  return Number.isInteger(val) ? String(val) : val.toFixed(1).replace(/\.0$/, '');
}

export function formatScoreTrail(attempts: PracticeAttemptRecord[]): string {
  if (attempts.length === 0) return '';
  return [...attempts]
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .map((a) => `${formatMarksValue(a.grade.marksAwarded)}/${formatMarksValue(a.grade.totalMarks)}`)
    .join(' → ');
}

export function suggestStatusFromScore(
  awarded: number,
  total: number
): ExamAnswerConfidence {
  if (total <= 0) return 'dont_know';
  const pct = Math.round((awarded / total) * 100);
  if (pct > 70) return 'know';
  if (pct >= 40) return 'shaky';
  return 'dont_know';
}

export function loadAllPracticeAttemptsMap(
  anonId: string = getOrCreateAnonymousSessionId()
): Record<string, PracticeAttemptRecord[]> {
  try {
    const raw = localStorage.getItem(storageKey(anonId));
    return raw ? (JSON.parse(raw) as Record<string, PracticeAttemptRecord[]>) : {};
  } catch {
    return {};
  }
}

export function loadPracticeAttempts(
  questionKey: string,
  anonId: string = getOrCreateAnonymousSessionId()
): PracticeAttemptRecord[] {
  const all = loadAllPracticeAttemptsMap(anonId);
  const list = all[questionKey] ?? [];
  return [...list].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function savePracticeAttempt(
  record: PracticeAttemptRecord,
  anonId: string = getOrCreateAnonymousSessionId()
): PracticeAttemptRecord[] {
  const all = loadAllPracticeAttemptsMap(anonId);
  const existing = all[record.questionKey] ?? [];
  const nextList = [record, ...existing].slice(0, 20);
  all[record.questionKey] = nextList;
  try {
    localStorage.setItem(storageKey(anonId), JSON.stringify(all));
  } catch {
    // ignore storage quota errors
  }
  return nextList;
}

export function updatePracticeAttemptStatus(
  questionKey: string,
  attemptId: string,
  status: ExamAnswerConfidence,
  anonId: string = getOrCreateAnonymousSessionId()
): PracticeAttemptRecord[] {
  const all = loadAllPracticeAttemptsMap(anonId);
  const existing = all[questionKey] ?? [];
  const nextList = existing.map((a) =>
    a.id === attemptId ? { ...a, appliedStatus: status } : a
  );
  all[questionKey] = nextList;
  try {
    localStorage.setItem(storageKey(anonId), JSON.stringify(all));
  } catch {
    // ignore
  }
  return nextList;
}

export function makeExamPracticeKey(planId: string, questionId: string): string {
  return `exam:${planId}:${questionId}`;
}

export function makeQuickPracticeKey(sessionId: string, questionId: string): string {
  return `quick:${sessionId}:${questionId}`;
}
