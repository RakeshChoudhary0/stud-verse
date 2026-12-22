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
