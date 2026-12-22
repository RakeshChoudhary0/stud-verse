import { z } from 'zod';

/**
 * Shared learning schemas. Used by the client and the server so that both
 * sides agree on the exact shape of roadmaps, node lessons, doubt answers
 * and exam sprints.
 */

export const TopicStatusSchema = z.enum(['locked', 'available', 'in_progress', 'completed']);
export type TopicStatus = z.infer<typeof TopicStatusSchema>;

export const TopicNodeSchema = z.object({
  id: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(160),
  prerequisites: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  estimatedHours: z.number().finite().min(0).max(200).default(1),
  examWeight: z.number().finite().min(0).max(100).default(10),
  status: TopicStatusSchema.default('available'),
  summary: z.string().trim().max(600).optional(),
  /** Exam path fields. The node id stays the same in both paths. */
  questionPatterns: z.array(z.string().trim().max(200)).max(8).optional(),
  timedDrillMinutes: z.number().int().min(1).max(240).optional(),
});
export type TopicNode = z.infer<typeof TopicNodeSchema>;

export const ModuleSchema = z.object({
  id: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(160),
  nodeIds: z.array(z.string().trim().min(1).max(80)).min(1).max(40),
});
export type Module = z.infer<typeof ModuleSchema>;

export const RoadmapDaySchema = z.object({
  id: z.string().trim().min(1).max(80),
  day: z.number().int().min(1).max(366),
  title: z.string().trim().min(1).max(160),
  nodes: z.array(TopicNodeSchema).max(12).default([]),
});
export type RoadmapDay = z.infer<typeof RoadmapDaySchema>;

export const RoadmapWeekSchema = z.object({
  id: z.string().trim().min(1).max(80),
  week: z.number().int().min(1).max(60),
  title: z.string().trim().min(1).max(160),
  focus: z.string().trim().max(400).default(''),
  days: z.array(RoadmapDaySchema).max(7).default([]),
});
export type RoadmapWeek = z.infer<typeof RoadmapWeekSchema>;

export const RoadmapSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(200),
    timeframe: z.string().trim().min(1).max(120),
    mode: z.enum(['learning', 'exam']).default('learning'),
    weeks: z.array(RoadmapWeekSchema).max(12).default([]),
    createdAt: z.string().trim().min(1),
  })
  .superRefine((roadmap, ctx) => {
    const ids = new Set<string>();
    for (const week of roadmap.weeks) {
      for (const day of week.days) {
        for (const node of day.nodes) {
          if (ids.has(node.id)) {
            ctx.addIssue({ code: 'custom', message: `Duplicate node id: ${node.id}` });
            return;
          }
          ids.add(node.id);
        }
      }
    }
    for (const week of roadmap.weeks) {
      for (const day of week.days) {
        for (const node of day.nodes) {
          for (const pre of node.prerequisites) {
            if (pre === node.id) {
              ctx.addIssue({ code: 'custom', message: `Node ${node.id} depends on itself.` });
              return;
            }
            if (!ids.has(pre)) {
              ctx.addIssue({ code: 'custom', message: `Node ${node.id} has unknown prerequisite ${pre}.` });
              return;
            }
          }
        }
      }
    }
  });
export type Roadmap = z.infer<typeof RoadmapSchema>;

export const LessonSourceSchema = z.object({
  id: z.string().trim().min(1).max(16),
  title: z.string().trim().min(1).max(240),
  url: z.string().trim().min(1).max(400),
  domain: z.string().trim().min(1).max(120),
  snippetOrClaim: z.string().trim().max(1200).default(''),
  coveredSections: z.array(z.string().trim().max(160)).max(12).default([]),
  retrievedAt: z.string().trim().min(1),
});
export type LessonSource = z.infer<typeof LessonSourceSchema>;

export const FurtherReadingTypeSchema = z.enum(['docs', 'book', 'paper', 'guide']);
export type FurtherReadingType = z.infer<typeof FurtherReadingTypeSchema>;

export const FurtherReadingSchema = z.object({
  title: z.string().trim().min(1).max(240),
  type: FurtherReadingTypeSchema.default('guide'),
  url: z.string().trim().max(400).optional(),
  note: z.string().trim().max(600).default(''),
});
export type FurtherReading = z.infer<typeof FurtherReadingSchema>;

export const GroundingStatusSchema = z.enum(['grounded', 'partial', 'model_only']);
export type GroundingStatus = z.infer<typeof GroundingStatusSchema>;

export const LessonSectionSchema = z.object({
  heading: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(2400),
});
export type LessonSection = z.infer<typeof LessonSectionSchema>;

export const NodeLessonSchema = z.object({
  nodeId: z.string().trim().min(1).max(80),
  part: z.number().int().min(1).max(12).default(1),
  totalParts: z.number().int().min(1).max(12).default(3),
  partTitle: z.string().trim().max(200).default(''),
  sections: z.array(LessonSectionSchema).max(10).default([]),
  sources: z.array(LessonSourceSchema).max(8).default([]),
  groundingStatus: GroundingStatusSchema.default('model_only'),
  furtherReading: z.array(FurtherReadingSchema).max(10).default([]),

  roadmapId: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(200),
  mentalModel: z.string().trim().min(1).max(4000),
  failureModes: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(160),
        description: z.string().trim().min(1).max(2000),
        example: z.string().trim().max(1200).default(''),
        mitigation: z.string().trim().max(800).optional(),
      })
    )
    .min(1)
    .max(10),
  architectureNotes: z.array(z.string().trim().min(1).max(1200)).min(1).max(12),
  codeExamples: z
    .array(
      z.object({
        language: z.string().trim().min(1).max(40),
        code: z.string().min(1).max(8000),
        explanation: z.string().trim().max(1200).default(''),
        config: z.boolean().optional(),
      })
    )
    .max(6)
    .default([]),
  rawSources: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        quote: z.string().trim().max(1200).default(''),
        url: z.string().trim().max(400).default(''),
      })
    )
    .max(8)
    .default([]),
  selfCheck: z.object({
    question: z.string().trim().min(1).max(600),
    options: z.array(z.string().trim().min(1).max(300)).max(4).default([]),
    answer: z.string().trim().min(1).max(1200),
    explanation: z.string().trim().max(1200).default(''),
  }),
  generatedAt: z.string().trim().min(1),
});
export type NodeLesson = z.infer<typeof NodeLessonSchema>;

/** Optional provider metadata attached to high-stakes answers for a subtle UI badge. */
export const ResponseMetaSchema = z.object({
  providerUsed: z.string().nullable().default(null),
  fallbackUsed: z.boolean().default(false),
  verified: z.boolean().default(false),
});
export type ResponseMeta = z.infer<typeof ResponseMetaSchema>;

export const DoubtAnswerModeSchema = z.enum(['explain', 'mcq', 'interview', 'competitive']);
export type DoubtAnswerMode = z.infer<typeof DoubtAnswerModeSchema>;

export const DoubtAnchorSchema = z.object({
  sourceNodeId: z.string().trim().max(80).nullable().optional(),
  anchorId: z.string().trim().max(80).nullable().optional(),
  quote: z.string().trim().max(2000).nullable().optional(),
});
export type DoubtAnchor = z.infer<typeof DoubtAnchorSchema>;

export const DoubtAnswerSchema = z.object({
  id: z.string().trim().min(1).max(80),
  sessionId: z.string().trim().max(80).optional(),
  nodeId: z.string().trim().max(80).default(''),
  anchorId: z.string().trim().max(80).default(''),
  quote: z.string().trim().max(2000).default(''),
  mode: DoubtAnswerModeSchema,
  question: z.string().trim().min(1).max(2000),
  answer: z.string().trim().min(1).max(12000),
  mcqs: z
    .array(
      z.object({
        question: z.string().min(1).max(600),
        options: z.array(z.string().min(1).max(300)).length(4),
        correctIndex: z.number().int().min(0).max(3),
        explanation: z.string().max(1200).default(''),
      })
    )
    .max(5)
    .default([]),
  followUps: z.array(z.string().trim().max(300)).max(6).default([]),
  sources: z
    .array(z.object({ quote: z.string().max(1200), note: z.string().max(400).default('') }))
    .max(6)
    .default([]),
  meta: ResponseMetaSchema.optional(),
  createdAt: z.string().trim().min(1),
});
export type DoubtAnswer = z.infer<typeof DoubtAnswerSchema>;

export const ExamSprintSchema = z.object({
  id: z.string().trim().min(1).max(80),
  roadmapId: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(200),
  weightings: z
    .array(
      z.object({
        nodeId: z.string().trim().min(1).max(80),
        title: z.string().trim().max(160).default(''),
        examWeight: z.number().finite().min(0).max(100),
        questionPatterns: z.array(z.string().trim().max(200)).max(8).default([]),
      })
    )
    .min(1),
  timedDrills: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(80),
        title: z.string().trim().min(1).max(200),
        minutes: z.number().int().min(1).max(240),
        nodeIds: z.array(z.string().trim().min(1).max(80)).min(1).max(12),
        questions: z.array(z.string().trim().max(600)).max(20).default([]),
      })
    )
    .min(1),
  weakConceptSprint: z
    .array(
      z.object({
        nodeId: z.string().trim().min(1).max(80),
        reason: z.string().trim().max(400).default(''),
        drill: z.string().trim().max(600).default(''),
      })
    )
    .default([]),
  meta: ResponseMetaSchema.optional(),
  createdAt: z.string().trim().min(1),
});
export type ExamSprint = z.infer<typeof ExamSprintSchema>;

/** Client request schema for generating a roadmap from a prompt + timeframe. */
export const RoadmapRequestSchema = z.object({
  prompt: z.string().trim().min(2, 'Type what you want to learn.').max(2000),
  timeframe: z.string().trim().max(120).default('3 months'),
  mode: z.enum(['learning', 'exam']).default('learning'),
});
export type RoadmapRequest = z.infer<typeof RoadmapRequestSchema>;

export const NodeLessonRequestSchema = z.object({
  nodeId: z.string().trim().min(1).max(80),
  roadmapId: z.string().trim().min(1).max(80),
  mode: z.enum(['learning', 'exam']).default('learning'),
  part: z.number().int().min(1).max(12).optional(),
});
export type NodeLessonRequest = z.infer<typeof NodeLessonRequestSchema>;

export const DoubtRequestSchema = z.object({
  question: z.string().trim().min(2, 'Type a question first.').max(2000),
  mode: DoubtAnswerModeSchema.default('explain'),
  nodeId: z.string().trim().max(80).optional(),
  anchorId: z.string().trim().max(80).optional(),
  quote: z.string().trim().max(2000).optional(),
  roadmapId: z.string().trim().max(80).optional(),
  thread: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().trim().min(1).max(6000),
      })
    )
    .max(12)
    .optional(),
});
export type DoubtRequest = z.infer<typeof DoubtRequestSchema>;

export const ContinuationChatSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  roadmapId: z.string().trim().max(80).optional().default(''),
  activeNodeId: z.string().trim().max(80).optional().default(''),
  thread: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().max(6000),
      })
    )
    .max(12)
    .optional()
    .default([]),
});
export type ContinuationChat = z.infer<typeof ContinuationChatSchema>;

// ---------------------------------------------------------------------------
// /api/data/* payload schemas
// ---------------------------------------------------------------------------

const ShortText = z.string().trim().max(300);
const SafeId = z.string().trim().min(1).max(128);

export const StudySessionWriteSchema = z.object({
  id: SafeId.optional(),
  anonymousSessionId: z.string().trim().max(128).optional(),
  title: z.string().trim().max(200).default('Untitled session'),
  originalContent: z.string().max(500000).default(''),
  preferredLanguage: z.enum(['en', 'hi', 'mr']).default('en'),
  summaryData: z.unknown().nullable().optional().default(null),
  mindMapData: z.unknown().nullable().optional().default(null),
  isDemo: z.boolean().optional(),
  sourceFileName: ShortText.optional(),
  createdAt: z.string().max(64).optional(),
  updatedAt: z.string().max(64).optional(),
});
export type StudySessionWrite = z.infer<typeof StudySessionWriteSchema>;

export const ConceptWriteSchema = z.object({
  id: SafeId.optional(),
  anonymousSessionId: z.string().trim().max(128).optional(),
  studySessionId: z.string().trim().max(128).nullable().optional().default(null),
  originalSentence: z.string().trim().min(1).max(2000),
  explanation: z.unknown(),
  topic: z.string().trim().max(160).default('General'),
  language: z.enum(['en', 'hi', 'mr']).default('en'),
  isUnderstood: z.boolean().default(false),
  isDifficult: z.boolean().default(false),
  selectionCount: z.number().int().min(1).max(10000).default(1),
});
export type ConceptWrite = z.infer<typeof ConceptWriteSchema>;

export const ConceptPatchSchema = z.object({
  isUnderstood: z.boolean().optional(),
  isDifficult: z.boolean().optional(),
  selectionCount: z.number().int().min(1).max(10000).optional(),
});

export const QuizAttemptWriteSchema = z.object({
  id: SafeId.optional(),
  anonymousSessionId: z.string().trim().max(128).optional(),
  studySessionId: z.string().trim().max(128).nullable().optional().default(null),
  topic: z.string().trim().max(200).default('Study Quiz'),
  difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']).default('mixed'),
  language: z.enum(['en', 'hi', 'mr']).default('en'),
  quizData: z.unknown(),
  userAnswers: z.record(z.string().max(80), z.number().int().min(0).max(3)).default({}),
  score: z.number().finite().min(0).default(0),
  totalQuestions: z.number().int().min(0).max(200).default(0),
  percentage: z.number().finite().min(0).max(100).default(0),
});
export type QuizAttemptWrite = z.infer<typeof QuizAttemptWriteSchema>;

export const DocumentMetaWriteSchema = z.object({
  anonymousSessionId: z.string().trim().max(128).optional(),
  studySessionId: z.string().trim().max(128).nullable().optional().default(null),
  fileName: z.string().trim().min(1).max(255),
  fileType: z.string().trim().max(120).default('application/pdf'),
  wordCount: z.number().int().min(0).max(10_000_000).default(0),
});

export const ExamPlanWriteSchema = z.object({
  id: SafeId.optional(),
  anonymousSessionId: z.string().trim().max(128).optional(),
  subjectName: z.string().trim().max(200).default(''),
  examDate: z.string().trim().max(32).default(''),
  status: z.enum(['active', 'completed', 'archived']).default('active'),
  sources: z
    .object({
      notes: z.string().max(500000).default(''),
      notesFileName: ShortText.optional(),
      syllabus: z.string().max(500000).default(''),
      syllabusFileName: ShortText.optional(),
      questionBank: z.string().max(500000).default(''),
      questionBankFileName: ShortText.optional(),
      pastPapers: z
        .array(z.object({ id: z.string().max(80), year: z.string().max(24), text: z.string().max(200000), fileName: z.string().max(200).optional() }))
        .max(30)
        .default([]),
      totalMarks: z.number().finite().min(1).max(10000).default(100),
    })
    .default({ notes: '', syllabus: '', questionBank: '', pastPapers: [], totalMarks: 100 }),
  questions: z.unknown().nullable().optional().default(null),
  answers: z.record(z.string().max(160), z.unknown()).default({}),
  studyStatus: z.record(z.string().max(160), z.enum(['know', 'shaky', 'dont_know'])).default({}),
  dailyPlan: z.unknown().nullable().optional().default(null),
  paperPattern: z.unknown().nullable().optional().default(null),
  sourceSessionId: z.string().max(128).nullable().optional().default(null),
  sourceSessionTitle: ShortText.nullable().optional().default(null),
  createdAt: z.string().max(64).optional(),
  updatedAt: z.string().max(64).optional(),
});
export type ExamPlanWrite = z.infer<typeof ExamPlanWriteSchema>;
