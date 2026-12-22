import {
  latestVersion,
  type DoubtMode,
  type DoubtThreadMessage,
  type QuizAttemptRecord,
  type SessionSummary,
  type TargetRef,
  type WorkspaceSession,
} from '../types/workspace';
import { getOrCreateAnonymousSessionId } from './storage';
import type {
  DoubtAnswer,
  DoubtRequest,
  ExamSprint,
  NodeLesson,
  Roadmap,
  RoadmapRequest,
} from '../schemas/learning';
import {
  normalizeDoubt,
  normalizeLesson,
  normalizeRoadmap,
  normalizeSession,
  normalizeSessionSummary,
  normalizeSprint,
} from './workspaceAdapter';

const SUMMARIES_KEY_PREFIX = 'studyverse_ws_summaries_v1_';
const SESSION_KEY_PREFIX = 'studyverse_ws_session_v1_';

function summaryFromSession(session: WorkspaceSession): SessionSummary {
  const latest = latestVersion(session);
  return {
    id: session.id,
    title: session.title,
    track: session.track,
    sourceType: session.sourceType,
    sourceName: session.sourceName,
    versionCount: session.versions.length,
    paragraphCount: latest
      ? latest.blocks.filter(
          (b) => b.kind === 'paragraph' || b.kind === 'example' || b.kind === 'topic'
        ).length
      : 0,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

function summariesKey(): string {
  return `${SUMMARIES_KEY_PREFIX}${getOrCreateAnonymousSessionId()}`;
}

function sessionKey(id: string): string {
  return `${SESSION_KEY_PREFIX}${getOrCreateAnonymousSessionId()}_${id}`;
}

export function loadCachedSessionSummaries(): SessionSummary[] {
  try {
    const raw = localStorage.getItem(summariesKey());
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map(normalizeSessionSummary).filter((s): s is SessionSummary => Boolean(s))
      : [];
  } catch {
    return [];
  }
}

export function saveCachedSessionSummaries(list: SessionSummary[]): void {
  try {
    localStorage.setItem(summariesKey(), JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCachedWorkspaceSession(id: string): WorkspaceSession | null {
  try {
    const raw = localStorage.getItem(sessionKey(id));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || typeof (parsed as { id?: unknown }).id !== 'string') {
      return null;
    }
    return normalizeSession(parsed);
  } catch {
    return null;
  }
}

export function saveCachedWorkspaceSession(session: WorkspaceSession): void {
  try {
    localStorage.setItem(sessionKey(session.id), JSON.stringify(session));
  } catch {
    // ignore storage quota errors
  }
  const summary = summaryFromSession(session);
  const existing = loadCachedSessionSummaries();
  const next = [summary, ...existing.filter((s) => s.id !== summary.id)];
  saveCachedSessionSummaries(next);
}

export function removeCachedWorkspaceSession(id: string): void {
  try {
    localStorage.removeItem(sessionKey(id));
  } catch {
    // ignore
  }
  const existing = loadCachedSessionSummaries();
  saveCachedSessionSummaries(existing.filter((s) => s.id !== id));
}

function friendly(status: number, raw: string | null): string {
  const msg = (raw || '').trim();
  if (status === 404) return msg || 'Session not found. It may have been deleted.';
  if (status === 429) return 'The AI service is busy. Wait a moment and try again.';
  if (status >= 500) return 'The server had a temporary problem. Please try again.';
  if (msg && msg.length < 180 && !/json|zod|schema|stack/i.test(msg)) return msg;
  return 'Something went wrong. Please try again.';
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  headers.set('x-anonymous-session-id', getOrCreateAnonymousSessionId());

  let response: Response;
  try {
    response = await fetch(url, { ...init, headers });
  } catch {
    throw new Error('Could not reach the server. Check that the app is running and try again.');
  }

  let payload: Record<string, unknown> | null = null;
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const raw = payload && typeof payload.error === 'string' ? payload.error : null;
    throw new Error(friendly(response.status, raw));
  }
  return payload as T;
}

export const workspaceApi = {
  listSessions: async (): Promise<SessionSummary[]> => {
    const res = await requestJson<{ sessions: SessionSummary[] }>('/api/sessions');
    const list = (Array.isArray(res.sessions) ? res.sessions : [])
      .map(normalizeSessionSummary)
      .filter((s): s is SessionSummary => Boolean(s));
    saveCachedSessionSummaries(list);
    return list;
  },

  createSession: async (payload: {
    prompt?: string;
    rawSource?: string;
    sourceName?: string;
    sourceType?: WorkspaceSession['sourceType'];
    forceLive?: boolean;
  }): Promise<WorkspaceSession> => {
    const res = await requestJson<{ session: WorkspaceSession }>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return session;
  },

  getSession: async (id: string): Promise<WorkspaceSession> => {
    const res = await requestJson<{ session: WorkspaceSession }>(
      `/api/sessions/${encodeURIComponent(id)}`
    );
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return session;
  },

  deleteSession: async (id: string): Promise<void> => {
    await requestJson(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    removeCachedWorkspaceSession(id);
  },

  ingest: async (
    id: string,
    payload: {
      text?: string;
      prompt?: string;
      sourceName?: string;
      sourceType?: WorkspaceSession['sourceType'];
      forceLive?: boolean;
    }
  ): Promise<WorkspaceSession> => {
    const res = await requestJson<{ session: WorkspaceSession }>(
      `/api/sessions/${encodeURIComponent(id)}/ingest`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return session;
  },

  revise: async (
    id: string,
    payload: {
      instruction?: string;
      text?: string;
      sourceName?: string;
      sourceType?: WorkspaceSession['sourceType'];
    }
  ): Promise<WorkspaceSession> => {
    const res = await requestJson<{ session: WorkspaceSession }>(
      `/api/sessions/${encodeURIComponent(id)}/revise`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return session;
  },

  askDoubt: async (
    id: string,
    payload: {
      question: string;
      mode?: DoubtMode;
      targets?: TargetRef[];
      thread?: DoubtThreadMessage[];
      targetType?: TargetRef['type'];
      targetId?: string;
      revisionId?: string;
    }
  ): Promise<WorkspaceSession> => {
    const res = await requestJson<{ session: WorkspaceSession }>(
      `/api/sessions/${encodeURIComponent(id)}/doubt`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return session;
  },

  submitQuiz: async (
    id: string,
    payload: { answers: Record<string, number>; revisionId?: string }
  ): Promise<{ session: WorkspaceSession; attempt: QuizAttemptRecord }> => {
    const res = await requestJson<{ session: WorkspaceSession; attempt: QuizAttemptRecord }>(
      `/api/sessions/${encodeURIComponent(id)}/quiz/submit`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return {
      session,
      attempt: (res.attempt && typeof res.attempt === 'object'
        ? res.attempt
        : { id: 'attempt', answers: {}, score: 0, total: 0, percentage: 0, createdAt: new Date().toISOString() }) as QuizAttemptRecord,
    };
  },

  // Aligned learning flow helpers
  generateRoadmap: async (
    id: string,
    payload: RoadmapRequest
  ): Promise<{ session: WorkspaceSession; roadmap: Roadmap }> => {
    const res = await requestJson<{ session: WorkspaceSession; roadmap: Roadmap }>(
      `/api/sessions/${encodeURIComponent(id)}/roadmap`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return { session, roadmap: normalizeRoadmap(res.roadmap) ?? session.roadmap! };
  },

  setActiveNode: async (id: string, nodeId: string | null): Promise<WorkspaceSession> => {
    const res = await requestJson<{ session: WorkspaceSession }>(
      `/api/sessions/${encodeURIComponent(id)}/active-node`,
      { method: 'PATCH', body: JSON.stringify({ nodeId }) }
    );
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return session;
  },

  setPathMode: async (id: string, mode: 'learning' | 'exam'): Promise<WorkspaceSession> => {
    const res = await requestJson<{ session: WorkspaceSession }>(
      `/api/sessions/${encodeURIComponent(id)}/mode`,
      { method: 'PATCH', body: JSON.stringify({ mode }) }
    );
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return session;
  },

  openNodeLesson: async (
    id: string,
    nodeId: string,
    payload: { roadmapId?: string; mode?: 'learning' | 'exam'; part?: number }
  ): Promise<{ session: WorkspaceSession; lesson: NodeLesson }> => {
    const res = await requestJson<{ session: WorkspaceSession; lesson: NodeLesson }>(
      `/api/sessions/${encodeURIComponent(id)}/nodes/${encodeURIComponent(nodeId)}/lesson`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return { session, lesson: normalizeLesson(res.lesson, nodeId, session.roadmap?.id ?? '') };
  },

  completeNode: async (id: string, nodeId: string): Promise<WorkspaceSession> => {
    const res = await requestJson<{ session: WorkspaceSession }>(
      `/api/sessions/${encodeURIComponent(id)}/nodes/${encodeURIComponent(nodeId)}/complete`,
      { method: 'POST', body: JSON.stringify({}) }
    );
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return session;
  },

  reopenNode: async (id: string, nodeId: string): Promise<WorkspaceSession> => {
    const res = await requestJson<{ session: WorkspaceSession }>(
      `/api/sessions/${encodeURIComponent(id)}/nodes/${encodeURIComponent(nodeId)}/reopen`,
      { method: 'POST', body: JSON.stringify({}) }
    );
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return session;
  },

  sendChat: async (
    id: string,
    payload: {
      message: string;
      roadmapId?: string;
      activeNodeId?: string;
      thread?: DoubtThreadMessage[];
    }
  ): Promise<{ session: WorkspaceSession; reply: string; greeting: boolean; roadmap: Roadmap | null }> => {
    const res = await requestJson<{
      session: WorkspaceSession;
      reply: string;
      greeting: boolean;
      roadmap: Roadmap | null;
    }>(`/api/sessions/${encodeURIComponent(id)}/chat`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return {
      session,
      reply: typeof res.reply === 'string' ? res.reply : '',
      greeting: res.greeting === true,
      roadmap: normalizeRoadmap(res.roadmap) ?? session.roadmap ?? null,
    };
  },

  askDoubtAnswer: async (
    id: string,
    payload: DoubtRequest
  ): Promise<{ session: WorkspaceSession; doubt: DoubtAnswer }> => {
    const res = await requestJson<{ session: WorkspaceSession; doubt: DoubtAnswer }>(
      `/api/sessions/${encodeURIComponent(id)}/doubt-answer`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return { session, doubt: normalizeDoubt(res.doubt) };
  },

  generateExamSprint: async (
    id: string
  ): Promise<{ session: WorkspaceSession; examSprint: ExamSprint }> => {
    const res = await requestJson<{ session: WorkspaceSession; examSprint: ExamSprint }>(
      `/api/sessions/${encodeURIComponent(id)}/exam-sprint`,
      { method: 'POST', body: JSON.stringify({}) }
    );
    const session = normalizeSession(res.session);
    saveCachedWorkspaceSession(session);
    return { session, examSprint: normalizeSprint(res.examSprint) ?? session.examSprint! };
  },
};
