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
  type LessonProgress,
  type SessionSummary,
  type TargetRef,
  type WorkspaceSession,
} from '../src/types/workspace.js';
import type { NodeLesson } from '../src/schemas/learning.js';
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
import {
  ContinuationChatSchema,
  DoubtRequestSchema,
  NodeLessonRequestSchema,
  RoadmapRequestSchema,
} from '../src/schemas/learning.js';
import {
  applyNodeTransition,
  findRoadmapNode,
  flattenRoadmap,
  normalizeRoadmapStatuses,
} from '../src/lib/curriculum.js';
import {
  buildContextualGreeting,
  extractTimeframe,
  generateDoubtAnswer,
  generateExamSprint,
  generateNodeLesson,
  generateRoadmap,
  isStudyContinuePrompt,
  parseWeekNavigation,
} from './curriculum.js';
import { isGreetingInput } from './workspace.js';
import {
  collectCoveredTopics,
  isNextPartPrompt,
  TOTAL_PLANNED_PARTS,
} from './lessonParts.js';

const MAX_SOURCE_CHARS = 120000;

function progressKey(roadmapId: string, nodeId: string): string {
  return `${roadmapId}::${nodeId}`;
}

/** Save per-node part progress and reuse the verified sources for later parts. */
function recordLessonProgress(session: WorkspaceSession, nodeId: string, lesson: NodeLesson): void {
  if (!session.roadmap) return;
  const key = progressKey(session.roadmap.id, nodeId);
  const prev = session.lessonProgress?.[key];
  const covered = Array.from(
    new Set([...(prev?.coveredTopics ?? []), ...collectCoveredTopics(lesson)])
  ).slice(-30);
  const entry: LessonProgress = {
    currentPart: lesson.part,
    totalPlannedParts: lesson.totalParts,
    coveredTopics: covered,
    citedSourceIds: lesson.sources.map((s) => s.id),
    lastAnchorSummary: lesson.mentalModel.slice(0, 240),
    sources: lesson.sources,
    updatedAt: new Date().toISOString(),
  };
  session.lessonProgress = { ...(session.lessonProgress ?? {}), [key]: entry };
}

function nextPartFor(session: WorkspaceSession, nodeId: string): number {
  if (!session.roadmap) return 1;
  const key = progressKey(session.roadmap.id, nodeId);
  const progress = session.lessonProgress?.[key];
  const history = session.nodeLessons?.[nodeId] ?? [];
  const last = history[history.length - 1];
  const current = progress?.currentPart ?? last?.part ?? 0;
  if (current <= 0) return 1;
  if (current >= TOTAL_PLANNED_PARTS) return 1;
  return current + 1;
}

/** Fill the new learning-flow fields on sessions loaded from older stores. */
function ensureSessionShape(session: WorkspaceSession): WorkspaceSession {
  if (!Array.isArray(session.versions)) session.versions = [];
  if (!Array.isArray(session.doubts)) session.doubts = [];
  if (!Array.isArray(session.attempts)) session.attempts = [];
  if (!session.nodeLessons) session.nodeLessons = {};
  if (!session.lessonProgress || typeof session.lessonProgress !== 'object') session.lessonProgress = {};
  if (!Array.isArray(session.chatMessages)) session.chatMessages = [];
  if (!Array.isArray(session.doubtThreads)) session.doubtThreads = [];
  if (session.roadmap) session.roadmap = normalizeRoadmapStatuses(session.roadmap);
  return session;
}

/** Detect a learning-goal or roadmap request, with or without a timeframe. */
function looksLikeRoadmapRequest(text: string): boolean {
  const t = text.trim();
  if (
    /^(?:i want to learn|i wanna learn|i'd like to learn|i would like to learn|help me learn|teach me|learn|study|prepare for|roadmap for|create (?:a |my )?roadmap|build (?:a |my )?roadmap)\b/i.test(
      t
    )
  ) {
    return true;
  }
  return /\broadmap\b/i.test(t) && /\b(?:for|to learn|learn|study)\b/i.test(t);
}
const WorkspaceSourceTypeSchema = z.enum(['prompt', 'pdf', 'pptx', 'txt', 'docx', 'paste']);

const workspaceSessions = new Map<string, WorkspaceSession>();
let fileLoaded = false;

function hydrateFromFile(): void {
  if (fileLoaded) return;
  fileLoaded = true;
  const saved = loadWorkspaceSessionsFromFile();
  for (const s of saved) {
    if (s && typeof s.id === 'string' && typeof s.anonymousSessionId === 'string') {
      workspaceSessions.set(s.id, ensureSessionShape(s));
    }
  }
  if (saved.length > 0) {
    console.log(`[Studyverse] Loaded ${saved.length} workspace session(s) from data/workspace-sessions.json`);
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
        '[Studyverse] Supabase workspace session save failed; kept in data/workspace-sessions.json:',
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
        '[Studyverse] Supabase workspace session delete failed; removed locally:',
        (err as Error)?.message || err
      );
    }
  }
}

async function findOwnedSessionAsync(sessionId: string, anonId: string): Promise<WorkspaceSession | null> {
  const local = workspaceSessions.get(sessionId);
  if (local) {
    return local.anonymousSessionId === anonId ? ensureSessionShape(local) : null;
  }
  if (isSupabaseConfigured()) {
    try {
      const remote = await getWorkspaceSessionRecord(anonId, sessionId);
      if (remote) {
        const shaped = ensureSessionShape(remote);
        workspaceSessions.set(shaped.id, shaped);
        upsertWorkspaceSessionInFile(shaped);
        return shaped;
      }
    } catch (err) {
      console.warn(
        '[Studyverse] Supabase workspace session lookup failed:',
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
            '[Studyverse] Supabase workspace list failed; using local store:',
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
      const session: WorkspaceSession = ensureSessionShape({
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
        mode: 'learning',
        roadmap: null,
        nodeLessons: {},
        activeNodeId: null,
        chatMessages: [],
        doubtThreads: [],
        examSprint: null,
        createdAt: now,
        updatedAt: now,
      });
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
        // Every real learning goal gets a roadmap. No timeframe means 3 months (12 weeks).
        if (!generated.isGreeting && prompt.length >= 3 && !session.roadmap) {
          try {
            session.roadmap = await generateRoadmap(prompt, extractTimeframe(prompt), session.mode ?? 'learning');
            session.activeNodeId = null;
            session.nodeLessons = {};
            session.examSprint = null;
          } catch (err) {
            console.warn('[Studyverse] Roadmap build failed during ingest:', (err as Error)?.message || err);
          }
        }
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

  // -------------------------------------------------------------------------
  // Aligned learning flow: shared roadmap, node lessons, chat, doubt solver,
  // exam sprint. Learning and Exam paths use the same roadmap node IDs.
  // -------------------------------------------------------------------------

  app.post('/api/sessions/:id/roadmap', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      const session = await findOwnedSessionAsync(String(req.params.id), anonId);
      if (!session) return res.status(404).json({ error: 'Session not found. It may have been deleted.' });
      const parsed = RoadmapRequestSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid roadmap request.' });
      }
      const { prompt, mode } = parsed.data;
      const timeframe = parsed.data.timeframe?.trim() || extractTimeframe(prompt);
      if (isGreetingInput(prompt)) {
        return res.status(400).json({
          error: 'Type a topic and a timeframe, for example "I want to learn System Design in 1 month".',
        });
      }
      session.mode = mode;
      if (!session.roadmap) {
        // First roadmap for this session. Later mode switches keep the same node IDs.
        session.roadmap = await generateRoadmap(prompt, timeframe, mode);
        session.nodeLessons = {};
        session.activeNodeId = null;
        session.examSprint = null;
      }
      session.roadmap = normalizeRoadmapStatuses(session.roadmap);
      session.updatedAt = new Date().toISOString();
      await persistSession(session);
      res.json({ session, roadmap: session.roadmap });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/sessions/:id/active-node', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      const session = await findOwnedSessionAsync(String(req.params.id), anonId);
      if (!session) return res.status(404).json({ error: 'Session not found. It may have been deleted.' });
      const parsed = z.object({ nodeId: z.string().trim().max(80).nullable() }).safeParse(req.body || {});
      if (!parsed.success) return res.status(400).json({ error: 'Invalid active node.' });
      const nodeId = parsed.data.nodeId || null;
      if (nodeId && !findRoadmapNode(session.roadmap, nodeId)) {
        return res.status(404).json({ error: 'Roadmap node not found.' });
      }
      session.activeNodeId = nodeId;
      session.updatedAt = new Date().toISOString();
      await persistSession(session);
      res.json({ session });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/sessions/:id/mode', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      const session = await findOwnedSessionAsync(String(req.params.id), anonId);
      if (!session) return res.status(404).json({ error: 'Session not found. It may have been deleted.' });
      const parsed = z.object({ mode: z.enum(['learning', 'exam']) }).safeParse(req.body || {});
      if (!parsed.success) return res.status(400).json({ error: 'Invalid path mode.' });
      session.mode = parsed.data.mode;
      session.updatedAt = new Date().toISOString();
      await persistSession(session);
      res.json({ session });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/sessions/:id/nodes/:nodeId/lesson', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      const session = await findOwnedSessionAsync(String(req.params.id), anonId);
      if (!session) return res.status(404).json({ error: 'Session not found. It may have been deleted.' });
      const nodeId = String(req.params.nodeId);
      const parsed = NodeLessonRequestSchema.safeParse({
        nodeId,
        roadmapId: (req.body as { roadmapId?: string } | undefined)?.roadmapId || session.roadmap?.id || '',
        mode: (req.body as { mode?: string } | undefined)?.mode || session.mode || 'learning',
        part: (req.body as { part?: number } | undefined)?.part,
      });
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid lesson request.' });
      }
      if (!session.roadmap) {
        return res.status(409).json({ error: 'Generate a roadmap first, then open a node.' });
      }
      if (parsed.data.roadmapId && parsed.data.roadmapId !== session.roadmap.id) {
        return res.status(409).json({ error: 'This node belongs to a different roadmap. Reload the session.' });
      }
      const entry = findRoadmapNode(session.roadmap, nodeId);
      if (!entry) return res.status(404).json({ error: 'Roadmap node not found.' });
      if (entry.node.status === 'locked') {
        return res.status(409).json({ error: 'This node is locked. Complete its prerequisites first.' });
      }

      // Mark the node as started. Locked nodes reject the transition.
      if (entry.node.status !== 'completed') {
        session.roadmap = applyNodeTransition(session.roadmap, nodeId, 'start');
      }
      const history = session.nodeLessons?.[nodeId] ?? [];
      const key = progressKey(session.roadmap.id, nodeId);
      const prevProgress = session.lessonProgress?.[key];
      const lastLesson = history[history.length - 1];
      const requestedPart = parsed.data.part;
      const part = requestedPart ?? (history.length > 0 ? nextPartFor(session, nodeId) : 1);
      const cycled = part === 1 && (prevProgress?.currentPart ?? 0) >= TOTAL_PLANNED_PARTS;
      const lesson = await generateNodeLesson({
        node: entry.node,
        roadmap: session.roadmap,
        mode: parsed.data.mode,
        prompt: session.prompt,
        part,
        coveredTopics: cycled ? [] : prevProgress?.coveredTopics ?? [],
        previousSummary: lastLesson ? `${lastLesson.partTitle || lastLesson.title}: ${lastLesson.mentalModel}` : undefined,
        previousSources: prevProgress?.sources ?? lastLesson?.sources ?? [],
      });
      // Non-destructive: keep earlier lessons for this node and append the new one.
      session.nodeLessons = { ...(session.nodeLessons || {}), [nodeId]: [...history, lesson] };
      recordLessonProgress(session, nodeId, lesson);
      session.activeNodeId = nodeId;
      session.mode = parsed.data.mode;
      session.updatedAt = new Date().toISOString();
      await persistSession(session);
      res.json({ session, lesson });
    } catch (err) {
      const e = err as { statusCode?: number; message?: string };
      if (e?.statusCode === 403) return res.status(403).json({ error: e.message });
      if (typeof e?.statusCode === 'number' && e.statusCode >= 400 && e.statusCode < 500) {
        return res.status(400).json({ error: e.message || 'This node cannot be opened yet.' });
      }
      handleError(res, err);
    }
  });

  const nodeTransitionHandler = (transition: 'complete' | 'reopen') =>
    async (req: Request, res: Response) => {
      try {
        const anonId = getAnonId(req, res);
        if (!anonId) return;
        const session = await findOwnedSessionAsync(String(req.params.id), anonId);
        if (!session) return res.status(404).json({ error: 'Session not found. It may have been deleted.' });
        if (!session.roadmap) return res.status(409).json({ error: 'This session has no roadmap yet.' });
        const nodeId = String(req.params.nodeId);
        if (!findRoadmapNode(session.roadmap, nodeId)) {
          return res.status(404).json({ error: 'Roadmap node not found.' });
        }
        try {
          session.roadmap = applyNodeTransition(session.roadmap, nodeId, transition);
        } catch (transitionErr) {
          return res.status(409).json({ error: (transitionErr as Error).message });
        }
        if (transition === 'complete') session.activeNodeId = nodeId;
        session.updatedAt = new Date().toISOString();
        await persistSession(session);
        res.json({ session, roadmap: session.roadmap });
      } catch (err) {
        handleError(res, err);
      }
    };

  app.post('/api/sessions/:id/nodes/:nodeId/complete', nodeTransitionHandler('complete'));
  app.post('/api/sessions/:id/nodes/:nodeId/reopen', nodeTransitionHandler('reopen'));

  app.post('/api/sessions/:id/chat', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      const session = await findOwnedSessionAsync(String(req.params.id), anonId);
      if (!session) return res.status(404).json({ error: 'Session not found. It may have been deleted.' });
      const parsed = ContinuationChatSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid chat message.' });
      }
      const { message } = parsed.data;
      const roadmapId = parsed.data.roadmapId || session.roadmap?.id || '';
      const activeNodeId = parsed.data.activeNodeId || session.activeNodeId || '';
      if (session.roadmap && roadmapId && roadmapId !== session.roadmap.id) {
        return res.status(409).json({ error: 'This chat belongs to a different roadmap. Reload the session.' });
      }
      if (session.roadmap && activeNodeId && !findRoadmapNode(session.roadmap, activeNodeId)) {
        return res.status(409).json({ error: 'This active node is not part of the current roadmap.' });
      }
      const mode = session.mode ?? 'learning';
      const now = new Date().toISOString();
      let chatActiveNodeId = activeNodeId;
      const push = (role: 'user' | 'assistant', text: string) => {
        session.chatMessages = [
          ...(session.chatMessages || []),
          {
            id: `msg-${randomUUID()}`,
            role,
            text,
            roadmapId: roadmapId || undefined,
            activeNodeId: chatActiveNodeId || undefined,
            createdAt: new Date().toISOString(),
          },
        ].slice(-100);
      };

      const openOrTeachNode = async (nodeId: string): Promise<{ openedNow: boolean; nodeTitle: string }> => {
        const current = findRoadmapNode(session.roadmap, nodeId);
        if (!current) return { openedNow: false, nodeTitle: nodeId };
        if (current.node.status === 'available') {
          session.roadmap = applyNodeTransition(session.roadmap!, nodeId, 'start');
        }
        session.activeNodeId = nodeId;
        chatActiveNodeId = nodeId;
        const existing = session.nodeLessons?.[nodeId] ?? [];
        const fresh = findRoadmapNode(session.roadmap, nodeId)?.node ?? current.node;
        if (existing.length === 0 && fresh.status !== 'locked') {
          const lesson = await generateNodeLesson({
            node: fresh,
            roadmap: session.roadmap!,
            mode,
            prompt: session.prompt,
            part: 1,
          });
          session.nodeLessons = { ...(session.nodeLessons || {}), [nodeId]: [lesson] };
          recordLessonProgress(session, nodeId, lesson);
          return { openedNow: true, nodeTitle: fresh.title };
        }
        return { openedNow: false, nodeTitle: fresh.title };
      };

      let replyText: string;
      let greeting = false;
      const requestedWeek = session.roadmap ? parseWeekNavigation(message) : null;
      const weekTarget = requestedWeek
        ? session.roadmap?.weeks.find((w) => w.week === requestedWeek) ?? null
        : null;
      const studentAsk = session.roadmap && activeNodeId && isStudyContinuePrompt(message);
      const wantsNextPart = session.roadmap && activeNodeId && isNextPartPrompt(message);
      if (weekTarget) {
        const nodes = weekTarget.days.flatMap((d) => d.nodes);
        const target =
          nodes.find((n) => n.status === 'in_progress') ||
          nodes.find((n) => n.status === 'available') ||
          nodes.find((n) => n.status === 'completed') ||
          nodes[0];
        if (target) {
          const opened = await openOrTeachNode(target.id);
          const weekTitle = weekTarget.title.replace(/^Week \d+:\s*/, '');
          replyText = `Week ${weekTarget.week}: ${weekTitle}. Active node is ${target.id.toUpperCase()} ${opened.nodeTitle}${opened.openedNow ? '. Lesson opened.' : '.'}`;
        } else {
          replyText = `Week ${weekTarget.week} has no nodes yet.`;
        }
      } else if (wantsNextPart) {
        const entry = findRoadmapNode(session.roadmap, activeNodeId);
        const history = session.nodeLessons?.[activeNodeId] ?? [];
        if (!entry || history.length === 0) {
          const opened = await openOrTeachNode(activeNodeId);
          replyText = `Opened Part 1 for ${activeNodeId.toUpperCase()} ${opened.nodeTitle}.`;
        } else {
          const key = progressKey(session.roadmap!.id, activeNodeId);
          const progress = session.lessonProgress?.[key];
          const last = history[history.length - 1];
          const nextPart = nextPartFor(session, activeNodeId);
          const cycled = nextPart === 1 && (progress?.currentPart ?? last.part ?? 0) >= TOTAL_PLANNED_PARTS;
          const lesson = await generateNodeLesson({
            node: entry.node,
            roadmap: session.roadmap!,
            mode,
            prompt: session.prompt,
            part: nextPart,
            coveredTopics: cycled ? [] : progress?.coveredTopics ?? [],
            previousSummary: `${last.partTitle || last.title}: ${last.mentalModel}`,
            previousSources: progress?.sources ?? last.sources ?? [],
          });
          session.nodeLessons = { ...(session.nodeLessons || {}), [activeNodeId]: [...history, lesson] };
          recordLessonProgress(session, activeNodeId, lesson);
          replyText = `Part ${lesson.part} of ${lesson.totalParts}: ${lesson.partTitle || lesson.title}. It is open above with its sources.`;
        }
      } else if (studentAsk) {
        const opened = await openOrTeachNode(activeNodeId);
        replyText = opened.openedNow
          ? `Opened ${activeNodeId.toUpperCase()} ${opened.nodeTitle}. Read the core mechanics, then answer the check question in the Doubt pane.`
          : `You are on ${activeNodeId.toUpperCase()} ${opened.nodeTitle}. Its lesson is open above. Try the check question in the Doubt pane.`;
      } else if (isGreetingInput(message)) {
        greeting = true;
        replyText = buildContextualGreeting({
          roadmap: session.roadmap ?? null,
          activeNodeId: activeNodeId || null,
          mode,
        });
      } else if (
        looksLikeRoadmapRequest(message) ||
        !session.roadmap ||
        (session.roadmap && /\broadmap\b/i.test(message) && requestTimeframe(message))
      ) {
        session.roadmap = await generateRoadmap(message, extractTimeframe(message), mode);
        session.nodeLessons = {};
        session.examSprint = null;
        session.mode = mode;
        session.activeNodeId = null;
        chatActiveNodeId = '';
        const weeks = session.roadmap.weeks.length;
        const nodes = flattenRoadmap(session.roadmap).length;
        replyText = `I built your ${session.roadmap.timeframe} roadmap: "${session.roadmap.title}" with ${weeks} week(s) and ${nodes} node(s). Click any roadmap card to tag it and open its lesson.`;
      } else {
        const entry = findRoadmapNode(session.roadmap, activeNodeId);
        // Continuation chat stays fast: one fallback call, no draft -> verify pass.
        const doubt = await generateDoubtAnswer({
          sessionId: session.id,
          question: message,
          mode: 'explain',
          nodeId: activeNodeId || undefined,
          quote: entry?.node.summary || '',
          roadmap: session.roadmap,
          contextText: entry ? `${entry.node.title}: ${entry.node.summary || ''}` : '',
          skipVerification: true,
        });
        replyText = doubt.answer;
      }
      push('user', message);
      push('assistant', replyText);
      session.updatedAt = now;
      await persistSession(session);
      res.json({ session, reply: replyText, greeting, roadmap: session.roadmap ?? null });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/sessions/:id/doubt-answer', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      const session = await findOwnedSessionAsync(String(req.params.id), anonId);
      if (!session) return res.status(404).json({ error: 'Session not found. It may have been deleted.' });
      const parsed = DoubtRequestSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid doubt request.' });
      }
      const question = parsed.data.question;
      const mode = parsed.data.mode;
      const nodeId = parsed.data.nodeId || '';
      const anchorId = parsed.data.anchorId || '';
      const quote = parsed.data.quote || '';
      const roadmapId = parsed.data.roadmapId || session.roadmap?.id || '';
      if (session.roadmap && roadmapId && roadmapId !== session.roadmap.id) {
        return res.status(409).json({ error: 'This doubt belongs to a different roadmap. Reload the session.' });
      }
      if (nodeId && session.roadmap && !findRoadmapNode(session.roadmap, nodeId)) {
        return res.status(409).json({ error: 'This node is not part of the current roadmap.' });
      }
      const entry = findRoadmapNode(session.roadmap, nodeId);
      const contextText = [
        entry ? `${entry.node.title}: ${entry.node.summary || ''}` : '',
        entry ? `Prerequisites: ${entry.node.prerequisites.join(', ') || 'none'}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      const doubt = await generateDoubtAnswer({
        sessionId: session.id,
        question,
        mode,
        nodeId,
        anchorId,
        quote,
        roadmap: session.roadmap,
        contextText,
      });
      // Persisted threads are keyed by (sessionId, nodeId, anchorId).
      session.doubtThreads = [...(session.doubtThreads || []), doubt].slice(-300);
      session.updatedAt = new Date().toISOString();
      await persistSession(session);
      res.json({ session, doubt });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/sessions/:id/exam-sprint', async (req: Request, res: Response) => {
    try {
      const anonId = getAnonId(req, res);
      if (!anonId) return;
      const session = await findOwnedSessionAsync(String(req.params.id), anonId);
      if (!session) return res.status(404).json({ error: 'Session not found. It may have been deleted.' });
      if (!session.roadmap) {
        return res.status(409).json({ error: 'Generate a roadmap first. The Exam Path reuses the same node IDs.' });
      }
      const weak = new Set<string>();
      for (const entry of flattenRoadmap(session.roadmap)) {
        if (entry.node.status !== 'completed') weak.add(entry.node.id);
      }
      for (const doubt of session.doubtThreads || []) {
        if (doubt.nodeId) weak.add(doubt.nodeId);
      }
      const sprint = await generateExamSprint({
        roadmap: session.roadmap,
        weakNodeIds: Array.from(weak),
      });
      session.examSprint = sprint;
      session.mode = 'exam';
      session.updatedAt = new Date().toISOString();
      await persistSession(session);
      res.json({ session, examSprint: sprint });
    } catch (err) {
      handleError(res, err);
    }
  });
}

function requestTimeframe(text: string): string | null {
  const match = text.match(/\b(\d{1,2})\s*(day|days|week|weeks|month|months)\b/i);
  return match ? `${match[1]} ${match[2].toLowerCase()}` : null;
}
