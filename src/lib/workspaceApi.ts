import type {
  DoubtMode,
  DoubtThreadMessage,
  QuizAttemptRecord,
  SessionSummary,
  TargetRef,
  WorkspaceSession,
} from '../types/workspace';
import { getOrCreateAnonymousSessionId } from './storage';

function friendly(status: number, raw: string | null): string {
  const msg = (raw || '').trim();
  if (status === 404) return msg || 'Session not found. It may have expired after a server restart.';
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
    return res.sessions || [];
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
    return res.session;
  },

  getSession: async (id: string): Promise<WorkspaceSession> => {
    const res = await requestJson<{ session: WorkspaceSession }>(
      `/api/sessions/${encodeURIComponent(id)}`
    );
    return res.session;
  },

  deleteSession: async (id: string): Promise<void> => {
    await requestJson(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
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
    return res.session;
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
    return res.session;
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
    return res.session;
  },

  submitQuiz: async (
    id: string,
    payload: { answers: Record<string, number>; revisionId?: string }
  ): Promise<{ session: WorkspaceSession; attempt: QuizAttemptRecord }> => {
    return requestJson<{ session: WorkspaceSession; attempt: QuizAttemptRecord }>(
      `/api/sessions/${encodeURIComponent(id)}/quiz/submit`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },
};
