import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { RoadmapSchema, type Roadmap } from '../src/schemas/learning.js';

const ANON_A = 'anon-test-aaaa1111';
const ANON_B = 'anon-test-bbbb2222';

let server: Server;
let baseUrl = '';
let tmpDir = '';
let originalCwd = '';
let app: typeof import('../server.js').app;

function headers(anonId?: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(anonId ? { 'x-anonymous-session-id': anonId } : {}),
  };
}

async function post(url: string, body: unknown, anonId?: string) {
  return fetch(`${baseUrl}${url}`, {
    method: 'POST',
    headers: headers(anonId),
    body: JSON.stringify(body),
  });
}

async function patch(url: string, body: unknown, anonId?: string) {
  return fetch(`${baseUrl}${url}`, {
    method: 'PATCH',
    headers: headers(anonId),
    body: JSON.stringify(body),
  });
}

async function get(url: string, anonId?: string) {
  return fetch(`${baseUrl}${url}`, { headers: headers(anonId) });
}

function flatten(roadmap: Roadmap) {
  return roadmap.weeks.flatMap((w) => w.days.flatMap((d) => d.nodes));
}

before(async () => {
  originalCwd = process.cwd();
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyverse-test-'));
  process.chdir(tmpDir);
  // dotenv does not override existing keys, so these keep tests offline.
  process.env.GEMINI_API_KEY = '';
  process.env.GROUNDING_DISABLED = '1';
  process.env.SUPABASE_URL = '';
  process.env.SUPABASE_SERVICE_ROLE_KEY = '';
  process.env.SUPABASE_ANON_KEY = '';
  const mod = await import('../server.js');
  app = mod.app;
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  process.chdir(originalCwd);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('GET /api/health responds ok', async () => {
  const res = await get('/api/health');
  assert.equal(res.status, 200);
  const body = (await res.json()) as { ok: boolean };
  assert.equal(body.ok, true);
});

test('/api/data/* write routes reject invalid bodies with 400 (Zod)', async () => {
  const cases: Array<[string, unknown, string]> = [
    ['/api/data/sessions', { title: 123 }, 'POST'],
    ['/api/data/concepts', {}, 'POST'],
    ['/api/data/concepts/abc', { selectionCount: -1 }, 'PATCH'],
    ['/api/data/quiz-attempts', { difficulty: 'impossible' }, 'POST'],
    ['/api/data/documents', {}, 'POST'],
    ['/api/data/exam-plans', { status: 'bogus' }, 'POST'],
  ];
  for (const [url, body, method] of cases) {
    const res =
      method === 'PATCH'
        ? await patch(url, body, ANON_A)
        : await post(url, body, ANON_A);
    assert.equal(res.status, 400, `${method} ${url} should return 400`);
  }
  // Missing anonymous ID is also rejected.
  const noAnon = await post('/api/data/exam-plans', { status: 'bogus' });
  assert.equal(noAnon.status, 400);
});

test('session ownership: another anonymous ID cannot read or delete a session', async () => {
  const created = await post('/api/sessions', { prompt: 'I want to learn System Design in 1 month' }, ANON_A);
  assert.equal(created.status, 201);
  const { session } = (await created.json()) as { session: { id: string } };

  const otherGet = await get(`/api/sessions/${session.id}`, ANON_B);
  assert.equal(otherGet.status, 404);
  const otherDelete = await fetch(`${baseUrl}/api/sessions/${session.id}`, {
    method: 'DELETE',
    headers: headers(ANON_B),
  });
  assert.equal(otherDelete.status, 404);
  const stillThere = await get(`/api/sessions/${session.id}`, ANON_A);
  assert.equal(stillThere.status, 200);
});

test('roadmap, click-to-teach, chat, doubt solver and exam sprint flow', async () => {
  const created = await post('/api/sessions', { prompt: 'I want to learn System Design in 1 month' }, ANON_A);
  const { session: baseSession } = (await created.json()) as { session: { id: string } };
  const sid = baseSession.id;

  // A greeting does not produce a roadmap.
  const greetingRoadmap = await post(`/api/sessions/${sid}/roadmap`, { prompt: 'hello' }, ANON_A);
  assert.equal(greetingRoadmap.status, 400);

  // Ingest builds the document and a strict roadmap for timeframe requests.
  const ingest = await post(`/api/sessions/${sid}/ingest`, { prompt: 'I want to learn System Design in 1 month' }, ANON_A);
  assert.equal(ingest.status, 200);
  const ingested = (await ingest.json()) as { session: { roadmap: unknown } };
  const roadmap = RoadmapSchema.parse(ingested.session.roadmap);
  assert.ok(roadmap.weeks.length >= 1);
  assert.ok(roadmap.weeks[0].days.length >= 1);
  assert.equal(roadmap.mode, 'learning');
  assert.ok(roadmap.weeks[0].days[0].nodes[0].id);

  const nodes = flatten(roadmap);
  const first = nodes[0];
  const locked = nodes.find((n) => n.status === 'locked');
  assert.equal(first.status, 'available');
  assert.ok(locked, 'fallback roadmap should contain a locked node');

  // Locked node is rejected.
  const lockedRes = await post(`/api/sessions/${sid}/nodes/${locked.id}/lesson`, {}, ANON_A);
  assert.equal(lockedRes.status, 409);

  // Click-to-teach appends lessons without overwriting earlier notes.
  const lesson1 = await post(`/api/sessions/${sid}/nodes/${first.id}/lesson`, {}, ANON_A);
  assert.equal(lesson1.status, 200);
  const lesson2 = await post(`/api/sessions/${sid}/nodes/${first.id}/lesson`, {}, ANON_A);
  assert.equal(lesson2.status, 200);
  const afterLessons = (await lesson2.json()) as {
    session: {
      nodeLessons: Record<string, unknown[]>;
      activeNodeId: string;
      roadmap: Roadmap;
    };
    lesson: { nodeId: string; mentalModel: string };
  };
  assert.equal(afterLessons.lesson.nodeId, first.id);
  assert.equal(afterLessons.session.nodeLessons[first.id].length, 2);
  assert.equal(afterLessons.session.activeNodeId, first.id);

  // "Lets move Forward.." advances to the next part and saves lessonProgress.
  const forward = await post(`/api/sessions/${sid}/chat`, { message: 'Lets move Forward..', activeNodeId: first.id }, ANON_A);
  assert.equal(forward.status, 200);
  const forwardBody = (await forward.json()) as {
    session: {
      nodeLessons: Record<string, Array<{ part: number; totalParts: number }>>;
      activeNodeId: string;
      lessonProgress?: Record<string, { currentPart: number; coveredTopics: string[]; receivedSources?: unknown[] }>;
    };
    reply: string;
  };
  const progressKey = `${roadmap.id}::${first.id}`;
  assert.equal(forwardBody.session.nodeLessons[first.id].length, 3);
  assert.equal(forwardBody.session.nodeLessons[first.id][2].part, 3);
  assert.equal(forwardBody.session.lessonProgress?.[progressKey]?.currentPart, 3);
  assert.ok((forwardBody.session.lessonProgress?.[progressKey]?.coveredTopics.length ?? 0) >= 1);
  assert.equal(forwardBody.session.activeNodeId, first.id);

  // Complete transitions the node and unlocks the next one.
  const complete = await post(`/api/sessions/${sid}/nodes/${first.id}/complete`, {}, ANON_A);
  assert.equal(complete.status, 200);
  const completed = (await complete.json()) as { session: { roadmap: Roadmap } };
  const completedFirst = flatten(completed.session.roadmap).find((n) => n.id === first.id);
  assert.equal(completedFirst?.status, 'completed');
  const unlockedCount = flatten(completed.session.roadmap).filter((n) => n.status === 'available').length;
  assert.ok(unlockedCount >= 1);

  // Reopen is allowed only for completed nodes.
  const reopen = await post(`/api/sessions/${sid}/nodes/${first.id}/reopen`, {}, ANON_A);
  assert.equal(reopen.status, 200);

  // Greeting in continuation chat gives a contextual prompt, not boilerplate.
  const chatGreeting = await post(`/api/sessions/${sid}/chat`, { message: 'hello', activeNodeId: first.id }, ANON_A);
  assert.equal(chatGreeting.status, 200);
  const greetingBody = (await chatGreeting.json()) as { greeting: boolean; reply: string };
  assert.equal(greetingBody.greeting, true);
  assert.match(greetingBody.reply, /Hello/i);
  assert.match(greetingBody.reply, /Learning Path/i);

  // Regular continuation chat is scoped to the roadmap.
  const wrongRoadmap = await post(`/api/sessions/${sid}/chat`, { message: 'Explain caching', roadmapId: 'other-roadmap' }, ANON_A);
  assert.equal(wrongRoadmap.status, 409);
  const chat = await post(`/api/sessions/${sid}/chat`, { message: 'Explain cache stampede', activeNodeId: first.id }, ANON_A);
  assert.equal(chat.status, 200);
  const chatBody = (await chat.json()) as { session: { chatMessages: Array<{ role: string; activeNodeId?: string }> } };
  assert.ok(chatBody.session.chatMessages.length >= 4);
  assert.ok(chatBody.session.chatMessages.every((m) => !m.activeNodeId || m.activeNodeId === first.id));

  // Doubt solver: modes, anchors, persistence by (session, node, anchor).
  const doubt1 = await post(
    `/api/sessions/${sid}/doubt-answer`,
    {
      question: 'What is cache stampede?',
      mode: 'explain',
      nodeId: first.id,
      anchorId: first.id,
      quote: first.title,
    },
    ANON_A
  );
  assert.equal(doubt1.status, 200);
  const doubt1Body = (await doubt1.json()) as {
    doubt: { mode: string; nodeId: string; anchorId: string; quote: string };
    session: { doubtThreads: Array<{ nodeId: string; anchorId: string }> };
  };
  assert.equal(doubt1Body.doubt.mode, 'explain');
  assert.equal(doubt1Body.doubt.nodeId, first.id);
  assert.equal(doubt1Body.doubt.anchorId, first.id);

  const doubt2 = await post(
    `/api/sessions/${sid}/doubt-answer`,
    { question: 'Give me an MCQ', mode: 'mcq', nodeId: first.id, anchorId: first.id },
    ANON_A
  );
  assert.equal(doubt2.status, 200);
  const doubt2Body = (await doubt2.json()) as {
    doubt: { mode: string; mcqs: unknown[] };
    session: { doubtThreads: Array<{ nodeId: string; anchorId: string }> };
  };
  assert.equal(doubt2Body.doubt.mode, 'mcq');
  assert.ok(doubt2Body.doubt.mcqs.length >= 1);
  const thread = doubt2Body.session.doubtThreads.filter(
    (d) => d.nodeId === first.id && d.anchorId === first.id
  );
  assert.equal(thread.length, 2);

  // Exam sprint reuses the exact roadmap node IDs.
  const sprintRes = await post(`/api/sessions/${sid}/exam-sprint`, {}, ANON_A);
  assert.equal(sprintRes.status, 200);
  const sprintBody = (await sprintRes.json()) as {
    examSprint: { roadmapId: string; weightings: Array<{ nodeId: string }>; timedDrills: Array<{ nodeIds: string[] }> };
  };
  const ids = new Set(flatten(roadmap).map((n) => n.id));
  assert.equal(sprintBody.examSprint.roadmapId, roadmap.id);
  for (const w of sprintBody.examSprint.weightings) assert.ok(ids.has(w.nodeId));
  for (const d of sprintBody.examSprint.timedDrills) {
    for (const id of d.nodeIds) assert.ok(ids.has(id));
  }
});

test('/api/data/exam-plans blocks cross-session ID takeover in the file store', async () => {
  const own = await post('/api/data/exam-plans', { id: 'plan-shared-1', subjectName: 'Physics' }, ANON_A);
  assert.equal(own.status, 200);
  const ownBody = (await own.json()) as { storage: string };
  assert.equal(ownBody.storage, 'file');

  const hijack = await post('/api/data/exam-plans', { id: 'plan-shared-1', subjectName: 'Hijacked' }, ANON_B);
  assert.equal(hijack.status, 403);

  const plansA = await get('/api/data/exam-plans', ANON_A);
  const listA = (await plansA.json()) as { plans: Array<{ id: string; subjectName: string }> };
  assert.equal(listA.plans[0]?.subjectName, 'Physics');
});
