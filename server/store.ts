import fs from 'fs';
import path from 'path';
import type { WorkspaceSession } from '../src/types/workspace.js';
import type { ExamSprintPlanRecord } from '../src/types/study.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const WORKSPACE_SESSIONS_FILE = path.join(DATA_DIR, 'workspace-sessions.json');
const EXAM_PLANS_FILE = path.join(DATA_DIR, 'exam-plans.json');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJsonArray<T>(filePath: string, label: string): T[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      console.warn(`[store] Expected array in ${label}; starting empty.`);
      return [];
    }
    return parsed as T[];
  } catch (err) {
    console.warn(`[store] Failed to read ${label}:`, (err as Error)?.message || err);
    return [];
  }
}

function writeJsonArrayAtomic<T>(filePath: string, items: T[], label: string): void {
  try {
    ensureDataDir();
    const tmpPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(items, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    console.error(`[store] Failed to write ${label}:`, (err as Error)?.message || err);
  }
}

// ---------------------------------------------------------------------------
// Workspace sessions (file-backed fallback when Supabase is not configured)
// ---------------------------------------------------------------------------

export function loadWorkspaceSessionsFromFile(): WorkspaceSession[] {
  return readJsonArray<WorkspaceSession>(WORKSPACE_SESSIONS_FILE, 'workspace-sessions.json');
}

export function saveWorkspaceSessionsToFile(sessions: WorkspaceSession[]): void {
  writeJsonArrayAtomic(WORKSPACE_SESSIONS_FILE, sessions, 'workspace-sessions.json');
}

export function upsertWorkspaceSessionInFile(session: WorkspaceSession): void {
  const all = loadWorkspaceSessionsFromFile();
  const idx = all.findIndex((s) => s.id === session.id);
  if (idx >= 0) {
    // Never let a session overwrite a row that belongs to another anonymous ID.
    if (all[idx].anonymousSessionId !== session.anonymousSessionId) return;
    all[idx] = session;
  } else {
    all.unshift(session);
  }
  saveWorkspaceSessionsToFile(all);
}

export function deleteWorkspaceSessionFromFile(anonId: string, id: string): void {
  const all = loadWorkspaceSessionsFromFile();
  const next = all.filter((s) => !(s.id === id && s.anonymousSessionId === anonId));
  if (next.length !== all.length) {
    saveWorkspaceSessionsToFile(next);
  }
}

// ---------------------------------------------------------------------------
// Exam plans (file-backed fallback when Supabase is not configured)
// ---------------------------------------------------------------------------

export function loadExamPlansFromFile(): ExamSprintPlanRecord[] {
  return readJsonArray<ExamSprintPlanRecord>(EXAM_PLANS_FILE, 'exam-plans.json');
}

export function saveExamPlansToFile(plans: ExamSprintPlanRecord[]): void {
  writeJsonArrayAtomic(EXAM_PLANS_FILE, plans, 'exam-plans.json');
}

export function listExamPlansForAnonFromFile(anonId: string): ExamSprintPlanRecord[] {
  return loadExamPlansFromFile()
    .filter((p) => p.anonymousSessionId === anonId)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export function upsertExamPlanInFile(
  anonId: string,
  plan: ExamSprintPlanRecord
): ExamSprintPlanRecord {
  const now = new Date().toISOString();
  const safeId =
    typeof plan.id === 'string' && plan.id.trim().length > 0 && plan.id.length <= 128
      ? plan.id.trim()
      : `plan-${Date.now()}`;
  const normalized: ExamSprintPlanRecord = {
    ...plan,
    id: safeId,
    anonymousSessionId: anonId,
    subjectName: String(plan.subjectName || '').slice(0, 200),
    examDate: String(plan.examDate || '').slice(0, 32),
    status:
      plan.status === 'completed' || plan.status === 'archived' ? plan.status : 'active',
    createdAt: plan.createdAt || now,
    updatedAt: plan.updatedAt || now,
  };
  const all = loadExamPlansFromFile();
  const sameIdOtherOwner = all.find(
    (p) => p.id === normalized.id && p.anonymousSessionId !== anonId
  );
  if (sameIdOtherOwner) {
    throw Object.assign(new Error('Forbidden: this plan belongs to another session.'), { statusCode: 403 });
  }
  const idx = all.findIndex((p) => p.id === normalized.id && p.anonymousSessionId === anonId);
  if (idx >= 0) {
    all[idx] = normalized;
  } else {
    all.unshift(normalized);
  }
  saveExamPlansToFile(all);
  return normalized;
}

export function deleteExamPlanFromFile(anonId: string, id: string): void {
  const all = loadExamPlansFromFile();
  const next = all.filter((p) => !(p.id === id && p.anonymousSessionId === anonId));
  if (next.length !== all.length) {
    saveExamPlansToFile(next);
  }
}

export function clearExamPlansForAnonFromFile(anonId: string): void {
  const all = loadExamPlansFromFile();
  const next = all.filter((p) => p.anonymousSessionId !== anonId);
  if (next.length !== all.length) {
    saveExamPlansToFile(next);
  }
}
