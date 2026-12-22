import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  StudySession,
  SavedConcept,
  QuizAttempt,
  UploadedDocumentMeta,
  ExamSprintPlanRecord,
} from '../src/types/study.js';
import type { WorkspaceSession } from '../src/types/workspace.js';
import { assertSameOwner, isUuid, resolveOwnedRowId } from './ownership.js';

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
  return Boolean(url && serviceKey && url.startsWith('http'));
}

function getClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    const url = process.env.SUPABASE_URL!;
    const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY)!;
    cachedClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cachedClient;
}

function mapSessionRow(row: Record<string, unknown>): StudySession {
  return {
    id: String(row.id),
    anonymousSessionId: String(row.anonymous_session_id),
    title: String(row.title),
    originalContent: String(row.original_content),
    preferredLanguage: (row.preferred_language as StudySession['preferredLanguage']) || 'en',
    summaryData: (row.summary_data as StudySession['summaryData']) || null,
    mindMapData: (row.mindmap_data as StudySession['mindMapData']) || null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapConceptRow(row: Record<string, unknown>): SavedConcept {
  return {
    id: String(row.id),
    anonymousSessionId: String(row.anonymous_session_id),
    studySessionId: row.study_session_id ? String(row.study_session_id) : null,
    originalSentence: String(row.original_sentence),
    explanation: row.explanation as SavedConcept['explanation'],
    topic: String(row.topic || 'General'),
    language: (row.language as SavedConcept['language']) || 'en',
    isUnderstood: Boolean(row.is_understood),
    isDifficult: Boolean(row.is_difficult),
    selectionCount: Number(row.selection_count || 1),
    createdAt: String(row.created_at),
  };
}

function mapAttemptRow(row: Record<string, unknown>): QuizAttempt {
  return {
    id: String(row.id),
    anonymousSessionId: String(row.anonymous_session_id),
    studySessionId: row.study_session_id ? String(row.study_session_id) : null,
    topic: String(row.topic || 'Study Quiz'),
    difficulty: (row.difficulty as QuizAttempt['difficulty']) || 'mixed',
    language: (row.language as QuizAttempt['language']) || 'en',
    quizData: row.quiz_data as QuizAttempt['quizData'],
    userAnswers: (row.user_answers as Record<string, number>) || {},
    score: Number(row.score || 0),
    totalQuestions: Number(row.total_questions || 0),
    percentage: Number(row.percentage || 0),
    createdAt: String(row.created_at),
  };
}

function mapExamPlanRow(row: Record<string, unknown>): ExamSprintPlanRecord {
  const sourcesRaw = (row.sources as ExamSprintPlanRecord['sources']) || {
    notes: '',
    syllabus: '',
    questionBank: '',
    pastPapers: [],
    totalMarks: 100,
  };
  return {
    id: String(row.id),
    anonymousSessionId: String(row.anonymous_session_id),
    subjectName: String(row.subject_name || ''),
    examDate: String(row.exam_date || ''),
    status: (row.status as ExamSprintPlanRecord['status']) || 'active',
    sources: {
      notes: sourcesRaw.notes || '',
      notesFileName: sourcesRaw.notesFileName,
      syllabus: sourcesRaw.syllabus || '',
      syllabusFileName: sourcesRaw.syllabusFileName,
      questionBank: sourcesRaw.questionBank || '',
      questionBankFileName: sourcesRaw.questionBankFileName,
      pastPapers: Array.isArray(sourcesRaw.pastPapers) ? sourcesRaw.pastPapers : [],
      totalMarks: typeof sourcesRaw.totalMarks === 'number' ? sourcesRaw.totalMarks : 100,
    },
    questions: (row.questions as ExamSprintPlanRecord['questions']) || null,
    answers: (row.answers as ExamSprintPlanRecord['answers']) || {},
    studyStatus: (row.study_status as ExamSprintPlanRecord['studyStatus']) || {},
    dailyPlan: (row.daily_plan as ExamSprintPlanRecord['dailyPlan']) || null,
    paperPattern: (row.paper_pattern as ExamSprintPlanRecord['paperPattern']) || null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

/**
 * Check the owner of an existing row before an upsert keyed on `id`.
 * Throws a 403 OwnershipError when the row belongs to a different session.
 */
async function ensureRowOwner(client: SupabaseClient, table: string, id: string, anonId: string): Promise<void> {
  const { data, error } = await client
    .from(table)
    .select('anonymous_session_id')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  assertSameOwner((data as { anonymous_session_id?: string } | null)?.anonymous_session_id ?? null, anonId);
}
async function resolveOwnedId(client: SupabaseClient, table: string, requestedId: string | undefined, anonId: string): Promise<string | undefined> {
  if (!isUuid(requestedId)) return undefined;
  await ensureRowOwner(client, table, requestedId, anonId);
  return resolveOwnedRowId(anonId, requestedId, anonId);
}

export async function syncAllForSession(anonId: string) {
  const client = getClient();
  if (!client) return null;

  const [sessionsRes, conceptsRes, attemptsRes, examPlansRes] = await Promise.all([
    client
      .from('study_sessions')
      .select('*')
      .eq('anonymous_session_id', anonId)
      .order('updated_at', { ascending: false })
      .limit(50),
    client
      .from('saved_concepts')
      .select('*')
      .eq('anonymous_session_id', anonId)
      .order('created_at', { ascending: false })
      .limit(100),
    client
      .from('quiz_attempts')
      .select('*')
      .eq('anonymous_session_id', anonId)
      .order('created_at', { ascending: false })
      .limit(100),
    client
      .from('exam_plans')
      .select('*')
      .eq('anonymous_session_id', anonId)
      .order('updated_at', { ascending: false })
      .limit(50),
  ]);

  if (sessionsRes.error) throw sessionsRes.error;
  if (conceptsRes.error) throw conceptsRes.error;
  if (attemptsRes.error) throw attemptsRes.error;

  return {
    sessions: (sessionsRes.data || []).map(mapSessionRow),
    concepts: (conceptsRes.data || []).map(mapConceptRow),
    quizAttempts: (attemptsRes.data || []).map(mapAttemptRow),
    examPlans: examPlansRes.error ? [] : (examPlansRes.data || []).map(mapExamPlanRow),
  };
}

export async function upsertStudySession(anonId: string, session: StudySession) {
  const client = getClient();
  if (!client) return null;

  const ownedId = await resolveOwnedId(client, 'study_sessions', session.id, anonId);
  const payload: Record<string, unknown> = {
    anonymous_session_id: anonId,
    title: session.title.slice(0, 200),
    original_content: session.originalContent,
    preferred_language: session.preferredLanguage,
    summary_data: session.summaryData ?? null,
    mindmap_data: session.mindMapData ?? null,
  };
  if (ownedId) payload.id = ownedId;

  const { data, error } = await client
    .from('study_sessions')
    .upsert(payload, { onConflict: 'id' })
    .select('*')
    .single();
  if (error) throw error;
  return mapSessionRow(data);
}

export async function deleteStudySession(anonId: string, id: string) {
  const client = getClient();
  if (!client) return;
  const { error } = await client
    .from('study_sessions')
    .delete()
    .eq('id', id)
    .eq('anonymous_session_id', anonId);
  if (error) throw error;
}

export async function saveConceptRecord(anonId: string, concept: SavedConcept) {
  const client = getClient();
  if (!client) return null;
  const ownedId = await resolveOwnedId(client, 'saved_concepts', concept.id, anonId);
  const sessionUuid = isUuid(concept.studySessionId) ? concept.studySessionId : null;

  const payload: Record<string, unknown> = {
    anonymous_session_id: anonId,
    study_session_id: sessionUuid,
    original_sentence: concept.originalSentence,
    explanation: concept.explanation,
    topic: concept.topic,
    language: concept.language,
    is_understood: concept.isUnderstood,
    is_difficult: concept.isDifficult,
    selection_count: concept.selectionCount,
  };
  if (ownedId) payload.id = ownedId;

  const { data, error } = await client
    .from('saved_concepts')
    .upsert(payload, { onConflict: 'id' })
    .select('*')
    .single();
  if (error) throw error;
  return mapConceptRow(data);
}

export async function updateConceptRecord(
  anonId: string,
  id: string,
  updates: { isUnderstood?: boolean; isDifficult?: boolean; selectionCount?: number }
) {
  const client = getClient();
  if (!client) return null;
  const patch: Record<string, unknown> = {};
  if (typeof updates.isUnderstood === 'boolean') patch.is_understood = updates.isUnderstood;
  if (typeof updates.isDifficult === 'boolean') patch.is_difficult = updates.isDifficult;
  if (typeof updates.selectionCount === 'number') patch.selection_count = Math.max(1, updates.selectionCount);

  const { data, error } = await client
    .from('saved_concepts')
    .update(patch)
    .eq('id', id)
    .eq('anonymous_session_id', anonId)
    .select('*')
    .single();
  if (error) throw error;
  return mapConceptRow(data);
}

export async function deleteConceptRecord(anonId: string, id: string) {
  const client = getClient();
  if (!client) return;
  const { error } = await client
    .from('saved_concepts')
    .delete()
    .eq('id', id)
    .eq('anonymous_session_id', anonId);
  if (error) throw error;
}

export async function saveQuizAttemptRecord(anonId: string, attempt: QuizAttempt) {
  const client = getClient();
  if (!client) return null;
  const ownedId = await resolveOwnedId(client, 'quiz_attempts', attempt.id, anonId);
  const sessionUuid = isUuid(attempt.studySessionId) ? attempt.studySessionId : null;

  const payload: Record<string, unknown> = {
    anonymous_session_id: anonId,
    study_session_id: sessionUuid,
    topic: attempt.topic,
    difficulty: attempt.difficulty,
    language: attempt.language,
    quiz_data: attempt.quizData,
    user_answers: attempt.userAnswers,
    score: attempt.score,
    total_questions: attempt.totalQuestions,
    percentage: attempt.percentage,
  };
  if (ownedId) payload.id = ownedId;

  const { data, error } = await client
    .from('quiz_attempts')
    .upsert(payload, { onConflict: 'id' })
    .select('*')
    .single();
  if (error) throw error;
  return mapAttemptRow(data);
}

export async function saveDocumentMeta(anonId: string, doc: UploadedDocumentMeta) {
  const client = getClient();
  if (!client) return null;
  const sessionUuid =
    doc.studySessionId &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(doc.studySessionId)
      ? doc.studySessionId
      : null;

  const { data, error } = await client
    .from('documents')
    .insert({
      anonymous_session_id: anonId,
      study_session_id: sessionUuid,
      file_name: doc.fileName.slice(0, 255),
      file_type: doc.fileType || 'application/pdf',
    })
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

export async function upsertExamPlanRecord(anonId: string, plan: ExamSprintPlanRecord) {
  const client = getClient();
  if (!client) return null;

  const ownedId = await resolveOwnedId(client, 'exam_plans', plan.id, anonId);
  const payload: Record<string, unknown> = {
    anonymous_session_id: anonId,
    subject_name: (plan.subjectName || '').slice(0, 200),
    exam_date: (plan.examDate || '').slice(0, 32),
    status: plan.status === 'completed' || plan.status === 'archived' ? plan.status : 'active',
    sources: plan.sources,
    questions: plan.questions ?? null,
    answers: plan.answers ?? {},
    study_status: plan.studyStatus ?? {},
    daily_plan: plan.dailyPlan ?? null,
    paper_pattern: plan.paperPattern ?? null,
  };
  if (ownedId) payload.id = ownedId;

  const { data, error } = await client
    .from('exam_plans')
    .upsert(payload, { onConflict: 'id' })
    .select('*')
    .single();
  if (error) throw error;
  return mapExamPlanRow(data);
}

export async function deleteExamPlanRecord(anonId: string, id: string) {
  const client = getClient();
  if (!client) return;
  const { error } = await client
    .from('exam_plans')
    .delete()
    .eq('id', id)
    .eq('anonymous_session_id', anonId);
  if (error) throw error;
}

export async function listExamPlans(anonId: string): Promise<ExamSprintPlanRecord[]> {
  const client = getClient();
  if (!client) return [];
  const { data, error } = await client
    .from('exam_plans')
    .select('*')
    .eq('anonymous_session_id', anonId)
    .order('updated_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data || []).map(mapExamPlanRow);
}

function mapWorkspaceSessionRow(row: Record<string, unknown>): WorkspaceSession {
  return {
    id: String(row.id),
    anonymousSessionId: String(row.anonymous_session_id),
    title: String(row.title || 'New Study Session'),
    track: String(row.track || 'New session'),
    sourceType: (row.source_type as WorkspaceSession['sourceType']) || 'prompt',
    sourceName: row.source_name ? String(row.source_name) : undefined,
    prompt: row.prompt ? String(row.prompt) : undefined,
    versions: Array.isArray(row.versions) ? (row.versions as WorkspaceSession['versions']) : [],
    doubts: Array.isArray(row.doubts) ? (row.doubts as WorkspaceSession['doubts']) : [],
    attempts: Array.isArray(row.attempts) ? (row.attempts as WorkspaceSession['attempts']) : [],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listWorkspaceSessions(anonId: string): Promise<WorkspaceSession[]> {
  const client = getClient();
  if (!client) return [];
  const { data, error } = await client
    .from('workspace_sessions')
    .select('*')
    .eq('anonymous_session_id', anonId)
    .order('updated_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data || []).map(mapWorkspaceSessionRow);
}

export async function getWorkspaceSessionRecord(
  anonId: string,
  id: string
): Promise<WorkspaceSession | null> {
  const client = getClient();
  if (!client) return null;
  const { data, error } = await client
    .from('workspace_sessions')
    .select('*')
    .eq('id', id)
    .eq('anonymous_session_id', anonId)
    .maybeSingle();
  if (error) throw error;
  return data ? mapWorkspaceSessionRow(data) : null;
}

export async function upsertWorkspaceSessionRecord(
  anonId: string,
  session: WorkspaceSession
): Promise<WorkspaceSession | null> {
  const client = getClient();
  if (!client) return null;
  // Never let another session take over an existing workspace session row.
  await ensureRowOwner(client, 'workspace_sessions', session.id, anonId);
  const payload = {
    id: session.id,
    anonymous_session_id: anonId,
    title: (session.title || 'New Study Session').slice(0, 200),
    track: session.track || 'New session',
    source_type: session.sourceType || 'prompt',
    source_name: session.sourceName ?? null,
    prompt: session.prompt ?? null,
    versions: session.versions ?? [],
    doubts: session.doubts ?? [],
    attempts: session.attempts ?? [],
    created_at: session.createdAt,
    updated_at: session.updatedAt,
  };
  const { data, error } = await client
    .from('workspace_sessions')
    .upsert(payload, { onConflict: 'id' })
    .select('*')
    .single();
  if (error) throw error;
  return mapWorkspaceSessionRow(data);
}

export async function deleteWorkspaceSessionRecord(anonId: string, id: string): Promise<void> {
  const client = getClient();
  if (!client) return;
  const { error } = await client
    .from('workspace_sessions')
    .delete()
    .eq('id', id)
    .eq('anonymous_session_id', anonId);
  if (error) throw error;
}

export async function resetAllSessionData(anonId: string) {
  const client = getClient();
  if (!client) return;
  await Promise.all([
    client.from('saved_concepts').delete().eq('anonymous_session_id', anonId),
    client.from('quiz_attempts').delete().eq('anonymous_session_id', anonId),
    client.from('documents').delete().eq('anonymous_session_id', anonId),
    client.from('study_sessions').delete().eq('anonymous_session_id', anonId),
    client.from('exam_plans').delete().eq('anonymous_session_id', anonId),
    client.from('workspace_sessions').delete().eq('anonymous_session_id', anonId),
  ]);
}

