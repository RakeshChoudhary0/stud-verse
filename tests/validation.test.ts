import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ConceptPatchSchema,
  ConceptWriteSchema,
  DocumentMetaWriteSchema,
  DoubtAnswerSchema,
  ExamPlanWriteSchema,
  ExamSprintSchema,
  NodeLessonSchema,
  QuizAttemptWriteSchema,
  RoadmapSchema,
  StudySessionWriteSchema,
} from '../src/schemas/learning.js';
import { computeBackoffDelayMs } from '../server/ai.js';
import { enforceGrounding, sanitizeHttpsUrl } from '../server/grounding.js';

test('data write schemas reject invalid payloads', () => {
  assert.equal(StudySessionWriteSchema.safeParse({ title: 123 }).success, false);
  assert.equal(StudySessionWriteSchema.safeParse({ title: 'Ok', preferredLanguage: 'xx' }).success, false);
  assert.equal(ConceptWriteSchema.safeParse({}).success, false);
  assert.equal(ConceptWriteSchema.safeParse({ originalSentence: 'x', explanation: {}, selectionCount: 0 }).success, false);
  assert.equal(ConceptPatchSchema.safeParse({ selectionCount: -2 }).success, false);
  assert.equal(QuizAttemptWriteSchema.safeParse({ difficulty: 'impossible' }).success, false);
  assert.equal(QuizAttemptWriteSchema.safeParse({ userAnswers: { q1: 9 } }).success, false);
  assert.equal(DocumentMetaWriteSchema.safeParse({}).success, false);
  assert.equal(ExamPlanWriteSchema.safeParse({ status: 'bogus' }).success, false);
  assert.equal(
    ExamPlanWriteSchema.safeParse({ studyStatus: { q1: 'maybe' } }).success,
    false
  );
});

test('data write schemas accept minimal valid payloads', () => {
  assert.equal(StudySessionWriteSchema.safeParse({ title: 'Session' }).success, true);
  assert.equal(
    ConceptWriteSchema.safeParse({ originalSentence: 'A sentence', explanation: { simpleExplanation: 'x' } }).success,
    true
  );
  assert.equal(QuizAttemptWriteSchema.safeParse({ quizData: {}, score: 1 }).success, true);
  assert.equal(DocumentMetaWriteSchema.safeParse({ fileName: 'notes.pdf' }).success, true);
  assert.equal(ExamPlanWriteSchema.safeParse({ subjectName: 'Physics' }).success, true);
});

test('output schemas export for roadmap, node_lesson, doubt_answer and exam_sprint', () => {
  assert.ok(RoadmapSchema);
  assert.ok(NodeLessonSchema);
  assert.ok(DoubtAnswerSchema);
  assert.ok(ExamSprintSchema);
});

test('429 backoff grows and stays capped', () => {
  const first = computeBackoffDelayMs(1);
  const second = computeBackoffDelayMs(2);
  const third = computeBackoffDelayMs(3);
  assert.ok(first >= 500 && first < 800);
  assert.ok(second >= 1000 && second < 1300);
  assert.ok(third >= 2000 && third < 2300);
  const retryAfter = computeBackoffDelayMs(1, 4000);
  assert.ok(retryAfter >= 4000 && retryAfter < 4300);
  assert.ok(computeBackoffDelayMs(50) <= 8000);
});

test('node lesson schema accepts sources, groundingStatus and furtherReading with safe defaults', () => {
  const base = {
    nodeId: 'node-1',
    roadmapId: 'rm-1',
    title: 'Caching',
    mentalModel: 'Think of a cache. [S1]',
    failureModes: [{ name: 'Stampede', description: 'Many rebuilds.', example: 'Hot key expires.' }],
    architectureNotes: ['Cache aside. [S1]'],
    selfCheck: { question: 'What is a stampede?', answer: 'Many concurrent rebuilds.' },
    generatedAt: new Date().toISOString(),
  };
  const parsed = NodeLessonSchema.parse(base);
  assert.equal(parsed.part, 1);
  assert.equal(parsed.totalParts, 3);
  assert.deepEqual(parsed.sources, []);
  assert.equal(parsed.groundingStatus, 'model_only');
  assert.deepEqual(parsed.furtherReading, []);

  const full = NodeLessonSchema.parse({
    ...base,
    part: 2,
    partTitle: 'Failure modes',
    sources: [{
      id: 'S1',
      title: 'Caching overview',
      url: 'https://en.wikipedia.org/wiki/Cache_stampede',
      domain: 'en.wikipedia.org',
      snippetOrClaim: 'A stampede happens when a cache expires.',
      coveredSections: ['Core concepts'],
      retrievedAt: new Date().toISOString(),
    }],
    groundingStatus: 'grounded',
    furtherReading: [{ title: 'Cache docs', type: 'docs', url: 'https://example.com/docs', note: 'Read limits.' }],
  });
  assert.equal(full.sources.length, 1);
  assert.equal(full.groundingStatus, 'grounded');
  assert.equal(full.furtherReading[0].type, 'docs');
  assert.equal(NodeLessonSchema.safeParse({ ...base, groundingStatus: 'invented' }).success, false);
});

test('URL sanitization allows only clean public https links', () => {
  assert.equal(sanitizeHttpsUrl('https://en.wikipedia.org/wiki/Caching'), 'https://en.wikipedia.org/wiki/Caching');
  assert.equal(sanitizeHttpsUrl('http://en.wikipedia.org/wiki/Caching'), null);
  assert.equal(sanitizeHttpsUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeHttpsUrl('https://localhost/secret'), null);
  assert.equal(sanitizeHttpsUrl('https://127.0.0.1/admin'), null);
  assert.equal(sanitizeHttpsUrl('https://user:pass@example.com/x'), null);
  assert.equal(sanitizeHttpsUrl('ftp://example.com/file'), null);
});

test('grounding strips unknown citations and unverified URLs', () => {
  const retrieved = [{
    id: 'S1',
    title: 'Cache stampede',
    url: 'https://en.wikipedia.org/wiki/Cache_stampede',
    domain: 'en.wikipedia.org',
    snippetOrClaim: 'A cache stampede is a type of failure.',
    coveredSections: [],
    retrievedAt: new Date().toISOString(),
  }];
  const lesson = NodeLessonSchema.parse({
    nodeId: 'node-1',
    roadmapId: 'rm-1',
    title: 'Caching',
    mentalModel: 'A stampede overloads the DB [S1][S9]. See https://invented.example.com/x',
    failureModes: [{ name: 'Stampede', description: 'Many rebuilds.', example: 'Hot key expires.' }],
    architectureNotes: ['Model reasoning: single-flight fill helps.'],
    rawSources: [{ title: 'Made up', quote: 'q', url: 'https://invented.example.com/x' }],
    furtherReading: [
      { title: 'Invented link', type: 'docs', url: 'https://invented.example.com/x', note: '' },
      { title: 'A book on caching', type: 'book', note: 'Read chapter 1.' },
    ],
    selfCheck: { question: 'What is a stampede?', answer: 'Many concurrent rebuilds.' },
    generatedAt: new Date().toISOString(),
  });
  const result = enforceGrounding({ lesson, retrieved });
  assert.equal(result.groundingStatus, 'grounded');
  assert.deepEqual(result.citedIds, ['S1']);
  assert.match(result.lesson.mentalModel, /\[S1\]/);
  assert.doesNotMatch(result.lesson.mentalModel, /\[S9\]/);
  assert.doesNotMatch(result.lesson.mentalModel, /invented\.example\.com/);
  assert.equal(result.lesson.sources.length, 1);
  assert.equal(result.lesson.rawSources[0].url, '');
  assert.ok(result.lesson.furtherReading.some((r) => r.title === 'A book on caching' && !r.url));
  assert.ok(result.lesson.furtherReading.every((r) => !r.url || r.url === 'https://en.wikipedia.org/wiki/Cache_stampede'));
});
