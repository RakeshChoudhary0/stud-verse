import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import {
  answerDoubt,
  generateFromPrompt,
  generateFromText,
  gradeQuiz,
  reviseDocument,
  type GeneratedDocument,
} from './workspace.js';
import {
  doubtThreadKey,
  type DocVersion,
  type SessionSummary,
  type TargetRef,
  type WorkspaceSession,
} from '../src/types/workspace.js';
import {
  deleteWorkspaceSessionFromFile,
  loadWorkspaceSessionsFromFile,
  upsertWorkspaceSessionInFile,
} from './store.js';
import {
  deleteWorkspaceSessionRecord,
  getWorkspaceSessionRecord,
  isSupabaseConfigured,
  listWorkspaceSessions,
  upsertWorkspaceSessionRecord,
} from './supabase.js';

const MAX_SOURCE_CHARS = 120000;
const WorkspaceSourceTypeSchema = z.enum(['prompt', 'pdf', 'pptx', 'txt', 'docx', 'paste']);

const workspaceSessions = new Map<string, WorkspaceSession>();
let fileLoaded = false;

function hydrateFromFile(): void {
  if (fileLoaded) return;
  fileLoaded = true;
  const saved = loadWorkspaceSessionsFromFile();
  for (const s of saved) {
    if (s && typeof s.id === 'string' && typeof s.anonymousSessionId === 'string') {
      workspaceSessions.set(s.id, s);
    }
  }
  if (saved.length > 0) {
    console.log(`[Learning Curve] Loaded ${saved.length} workspace session(s) from data/workspace-sessions.json`);
  }
}

async function persistSession(session: WorkspaceSession): Promise<void> {
  workspaceSessions.set(session.id, session);
  upsertWorkspaceSessionInFile(session);
  if (isSupabaseConfigured()) {
    try {
      await upsertWorkspaceSessionRecord(session.anonymousSessionId, session);
    } catch (err) {
      console.warn(
        '[Learning Curve] Supabase workspace session save failed; kept in data/workspace-sessions.json:',
        (err as Error)?.message || err
      );
    }
  }
}

async function removeSession(anonId: string, id: string): Promise<void> {
  workspaceSessions.delete(id);
  deleteWorkspaceSessionFromFile(anonId, id);
  if (isSupabaseConfigured()) {
    try {
      await deleteWorkspaceSessionRecord(anonId, id);
    } catch (err) {
      console.warn(
        '[Learning Curve] Supabase workspace session delete failed; removed locally:',
        (err as Error)?.message || err
      );
    }
  }
}

async function findOwnedSessionAsync(sessionId: string, anonId: string): Promise<WorkspaceSession | null> {
  const local = workspaceSessions.get(sessionId);
  if (local) {
    return local.anonymousSessionId === anonId ? local : null;
  }
  if (isSupabaseConfigured()) {
    try {
      const remote = await getWorkspaceSessionRecord(anonId, sessionId);
      if (remote) {
        workspaceSessions.set(remote.id, remote);
        upsertWorkspaceSessionInFile(remote);
        return remote;
      }
    } catch (err) {
      console.warn(
        '[Learning Curve] Supabase workspace session lookup failed:',
        (err as Error)?.message || err
      );
    }
  }
  return null;
}

function toSummary(session: WorkspaceSession): SessionSummary {
  const latest = session.versions[session.versions.length - 1];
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

function makeVersion(
  session: WorkspaceSession,
  generated: GeneratedDocument,
  kind: DocVersion['kind'],
  instruction?: string
): DocVersion {
  const version: DocVersion = {
    id: `ver-${randomUUID()}`,
    version: session.versions.length + 1,
    sourceMode: generated.sourceMode,
    fallbackReason: generated.fallbackReason,
    isGreeting: generated.isGreeting,
    disclaimer: generated.disclaimer,
    kind,
    instruction: instruction?.trim() || undefined,
    createdAt: new Date().toISOString(),
    title: generated.title || session.title,
    rawSource: generated.rawSource,
    blocks: generated.blocks,
    roadmap: generated.roadmap,
    diagrams: generated.diagrams,
    mcqs: generated.mcqs,
    interview: generated.interview,
    competitive: generated.competitive,
    summary: generated.summary,
    extractionNotice: generated.extractionNotice,
  };
  session.versions.push(version);
  session.title = version.title;
  if (generated.track) session.track = generated.track;
  session.updatedAt = version.createdAt;
  return version;
}

function parseTargets(body: {
  targetType?: 'paragraph' | 'diagram';
  targetId?: string;
  targets?: TargetRef[];
}): TargetRef[] {
  const out: TargetRef[] = [];
  const push = (t: TargetRef) => {
    if (!out.some((x) => x.type === t.type && x.id === t.id)) out.push(t);
  };
  if (body.targetType && body.targetId) push({ type: body.targetType, id: body.targetId });
  if (Array.isArray(body.targets)) {
    for (const t of body.targets) push({ type: t.type, id: t.id });
  }
  return out.slice(0, 12);
}

export function registerWorkspaceRoutes(
  app: Express,
  deps: {
    getAnonId: (req: Request, res: Response) => string | null;
    handleError: (res: Response, err: unknown) => void;
  }
): void {
  const { getAnonId, handleError } = deps;
  hydrateFromFile();

  app.get('/api/sessions', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      if (isSupabaseConfigured()) {
        try {
          const remoteList = await listWorkspaceSessions(anonId);
          for (const remote of remoteList) {
            const existing = workspaceSessions.get(remote.id);
            if (
              !existing ||
              new Date(remote.updatedAt).getTime() >= new Date(existing.updatedAt).getTime()
            ) {
              workspaceSessions.set(remote.id, remote);
            }
          }
        } catch (err) {
          console.warn(
            '[Learning Curve] Supabase workspace list failed; using local store:',
            (err as Error)?.message || err
          );
        }
      }
      const sessions = Array.from(workspaceSessions.values())
        .filter((s) => s.anonymousSessionId === anonId)
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .map(toSummary);
      res.json({ sessions });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/sessions', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      const parsed = z
        .object({
          prompt: z.string().trim().max(8000).optional(),
          rawSource: z.string().max(MAX_SOURCE_CHARS).optional(),
          sourceName: z.string().trim().max(200).optional(),
          sourceType: WorkspaceSourceTypeSchema.optional(),
          forceLive: z.boolean().optional(),
        })
        .safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid session request.' });
      }
      const now = new Date().toISOString();
      const prompt = parsed.data.prompt?.trim() || '';
      const sourceType = parsed.data.sourceType || (prompt ? 'prompt' : 'paste');
      const fallbackTitle =
        prompt && prompt.length <= 70
          ? prompt
          : prompt
          ? `${prompt.slice(0, 67).trim()}...`
          : parsed.data.sourceName?.replace(/\.[a-z0-9]+$/i, '') || 'New Study Session';
      const session: WorkspaceSession = {
        id: `ws_${randomUUID()}`,
        anonymousSessionId: anonId,
        title: fallbackTitle || 'New Study Session',
        track: 'New session',
        sourceType,
        sourceName: parsed.data.sourceName,
        prompt: prompt || undefined,
        forceLive: parsed.data.forceLive ? true : undefined,
        versions: [],
        doubts: [],
        attempts: [],
        createdAt: now,
        updatedAt: now,
      };
      await persistSession(session);
      res.status(201).json({ session, summary: toSummary(session) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/sessions/:id', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      const session = await findOwnedSessionAsync(String(req.params.id), anonId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found. It may have been deleted.' });
      }
      res.json({ session });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/sessions/:id', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      const session = await findOwnedSessionAsync(String(req.params.id), anonId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found. It may have been deleted.' });
      }
      await removeSession(anonId, session.id);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/sessions/:id/ingest', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      const session = await findOwnedSessionAsync(String(req.params.id), anonId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found. It may have been deleted.' });
      }
      const parsed = z
        .object({
          text: z.string().max(MAX_SOURCE_CHARS).optional(),
          prompt: z.string().trim().max(8000).optional(),
          sourceName: z.string().trim().max(200).optional(),
          sourceType: WorkspaceSourceTypeSchema.optional(),
          forceLive: z.boolean().optional(),
        })
        .safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid ingest request.' });
      }

      const forceLive = parsed.data.forceLive ?? session.forceLive ?? false;
      const text = (parsed.data.text || '').trim();
      const prompt = (parsed.data.prompt || session.prompt || '').trim();
      const kind = session.versions.length === 0 ? 'initial' : 'revision';
      let sourceMode: GeneratedDocument['sourceMode'];
      let createdVersion: DocVersion;

      if (text.length >= 30) {
        const sourceName = parsed.data.sourceName || session.sourceName;
        const generated = await generateFromText(text, sourceName, 'ingest');
        sourceMode = generated.sourceMode;
        if (sourceName) session.sourceName = sourceName;
        if (parsed.data.sourceType) session.sourceType = parsed.data.sourceType;
        if (prompt) session.prompt = prompt;
        createdVersion = makeVersion(session, generated, kind);
      } else if (prompt.length >= 3) {
        const generated = await generateFromPrompt(prompt, { forceLive });
        sourceMode = generated.sourceMode;
        session.prompt = prompt;
        session.sourceType = 'prompt';
        createdVersion = makeVersion(session, generated, kind);
      } else {
        return res.status(400).json({
          error: 'Add a study prompt or upload readable material (at least 30 characters).',
        });
      }
      session.forceLive = undefined;
      await persistSession(session);
      res.json({
        session,
        sourceMode,
        isGreeting: createdVersion.isGreeting || false,
        disclaimer: createdVersion.disclaimer,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/sessions/:id/revise', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      const session = await findOwnedSessionAsync(String(req.params.id), anonId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found. It may have been deleted.' });
      }
      const parsed = z
        .object({
          instruction: z.string().trim().max(8000).optional(),
          text: z.string().max(MAX_SOURCE_CHARS).optional(),
          sourceName: z.string().trim().max(200).optional(),
          sourceType: WorkspaceSourceTypeSchema.optional(),
        })
        .safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid revision request.' });
      }
      const current = session.versions[session.versions.length - 1];
      if (!current) {
        return res.status(400).json({ error: 'Create the first version before you revise.' });
      }
      const instruction = (parsed.data.instruction || '').trim();
      const replacement = (parsed.data.text || '').trim();
      if (!instruction && replacement.length < 30) {
        return res.status(400).json({
          error: 'Describe the change you want, or upload a replacement file with at least 30 characters.',
        });
      }

      const generated = await reviseDocument(session, current, {
        instruction,
        text: replacement.length >= 30 ? replacement : undefined,
        sourceName: parsed.data.sourceName,
      });
      if (replacement.length >= 30) {
        if (parsed.data.sourceName) session.sourceName = parsed.data.sourceName;
        if (parsed.data.sourceType) session.sourceType = parsed.data.sourceType;
      }
      const version = makeVersion(session, generated, 'revision', instruction || 'Replaced with new material');
      await persistSession(session);
      res.json({
        session,
        version,
        sourceMode: generated.sourceMode,
        isGreeting: generated.isGreeting,
        disclaimer: generated.disclaimer,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/sessions/:id/doubt', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      const session = await findOwnedSessionAsync(String(req.params.id), anonId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found. It may have been deleted.' });
      }
      const parsed = z
        .object({
          mode: z.enum(['standard', 'personal']).optional().default('standard'),
          targetType: z.enum(['paragraph', 'diagram']).optional(),
          targetId: z.string().trim().max(16).optional(),
          revisionId: z.string().trim().max(80).optional(),
          targets: z
            .array(
              z.object({
                type: z.enum(['paragraph', 'diagram']),
                id: z.string().trim().max(16),
              })
            )
            .max(12)
            .optional(),
          thread: z
            .array(
              z.object({
                role: z.enum(['user', 'assistant']),
                text: z.string().trim().min(1).max(8000),
              })
            )
            .max(16)
            .optional()
            .default([]),
          question: z.string().trim().min(2, 'Type a question first.').max(2000),
        })
        .safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid doubt request.' });
      }
      const version = parsed.data.revisionId
        ? session.versions.find((v) => v.id === parsed.data.revisionId) || null
        : session.versions[session.versions.length - 1] || null;
      if (!version) {
        return res.status(400).json({ error: 'This session has no study document yet.' });
      }

      const mode = parsed.data.mode;
      const targets = parseTargets(parsed.data);
      const question = parsed.data.question.trim();
      if (mode === 'personal' && targets.length === 0) {
        return res.status(400).json({ error: 'Attach a P- or D-anchor to start a personal doubt thread.' });
      }
      const threadKey = doubtThreadKey(mode, version.id, targets);
      const createdAt = new Date().toISOString();
      const answer = await answerDoubt(session, version, targets, question, {
        mode,
        thread: parsed.data.thread,
      });
      session.doubts.push(
        {
          id: `doubt-${randomUUID()}`,
          role: 'user',
          text: question,
          targets,
          mode,
          threadKey,
          revisionId: version.id,
          createdAt,
        },
        {
          id: `doubt-${randomUUID()}`,
          role: 'assistant',
          text: answer,
          targets,
          mode,
          threadKey,
          revisionId: version.id,
          createdAt: new Date().toISOString(),
        }
      );
      session.updatedAt = createdAt;
      await persistSession(session);
      res.json({ session });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/sessions/:id/quiz/submit', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      const session = await findOwnedSessionAsync(String(req.params.id), anonId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found. It may have been deleted.' });
      }
      const parsed = z
        .object({
          answers: z.record(z.string(), z.number().int().min(0).max(3)),
          revisionId: z.string().trim().max(80).optional(),
        })
        .safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid quiz submission.' });
      }
      const version = parsed.data.revisionId
        ? session.versions.find((v) => v.id === parsed.data.revisionId) || null
        : session.versions[session.versions.length - 1] || null;
      if (!version) {
        return res.status(400).json({ error: 'This session has no MCQs yet.' });
      }
      const { attempt } = gradeQuiz(version, parsed.data.answers);
      session.attempts = [attempt, ...session.attempts].slice(0, 30);
      session.updatedAt = attempt.createdAt;
      await persistSession(session);
      res.json({ session, attempt });
    } catch (err) {
      handleError(res, err);
    }
  });
}
