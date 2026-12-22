import { z } from 'zod';

// Zod validators and JSON schemas for the live Gemini document prompts.

export const DISCLAIMER_TEXT = 'AI-generated study aid; verify critical details and may contain errors.';

export const PointsSchema = z
  .union([z.array(z.string().min(1)), z.string().min(1)])
  .transform((v) => (Array.isArray(v) ? v : [v]));

export const LlmParagraphBlockSchema = z.object({
  id: z.string().optional(),
  type: z.literal('paragraph'),
  heading: z.string().min(1),
  content: z.string().min(1),
  intuition: z.string().optional().default(''),
  failureStory: z.string().optional().default(''),
  tradeoffs: z
    .object({
      use: z.string().optional().default(''),
      avoid: z.string().optional().default(''),
      failureMode: z.string().optional().default(''),
    })
    .optional(),
  workedExample: z.string().optional().default(''),
  pitfalls: z
    .union([z.array(z.string()), z.string()])
    .optional()
    .transform((v) => (Array.isArray(v) ? v : v ? [v] : [])),
});

export const LlmCodeBlockSchema = z.object({
  id: z.string().optional(),
  type: z.literal('code'),
  language: z.string().min(1),
  code: z.string().min(1),
  input: z.string().optional().default(''),
  output: z.string().optional().default(''),
  complexity: z.string().optional().default(''),
});

export const LlmBlockSchema = z.discriminatedUnion('type', [LlmParagraphBlockSchema, LlmCodeBlockSchema]);

export const LlmDiagramSchema = z.object({
  id: z.string().optional(),
  type: z.literal('diagram'),
  title: z.string().min(1),
  mermaid: z.string().min(1),
  caption: z.string().optional().default(''),
});

export const LlmRoadmapSchema = z.object({
  stage: z.number().int().min(1).optional(),
  title: z.string().min(1),
  summary: z.string().optional().default(''),
  subtopics: z.array(z.string()).optional().default([]),
});

export const LlmMcqSchema = z.object({
  id: z.string().optional(),
  question: z.string().min(3),
  options: z.array(z.string().min(1)).length(4),
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string().default(''),
  anchorId: z.string().optional(),
  topic: z.string().optional(),
});

export const LlmSummarySchema = z.object({
  points: z.array(z.string().min(1)).default([]),
  keyTerms: z
    .array(
      z.object({
        term: z.string().min(1),
        definition: z.string().min(1),
      })
    )
    .default([]),
});

export const LlmInterviewSchema = z.object({
  id: z.string().optional(),
  question: z.string().min(3),
  keyPoints: PointsSchema,
  followUp: z.string().optional().default(''),
  anchorId: z.string().optional(),
});

export const LlmCompetitiveSchema = z.object({
  id: z.string().optional(),
  prompt: z.string().min(3),
  constraints: PointsSchema,
  hint: z.string().optional().default(''),
  approach: PointsSchema,
  anchorId: z.string().optional(),
});

export const LlmCoreSchema = z
  .object({
    isGreeting: z.boolean().default(false),
    track: z.string().min(1).max(80),
    title: z.string().min(1).max(160),
    disclaimer: z.string().min(1).default(DISCLAIMER_TEXT),
    summary: LlmSummarySchema.optional(),
    roadmap: z.array(LlmRoadmapSchema).max(12),
    blocks: z.array(LlmBlockSchema),
    diagrams: z.array(LlmDiagramSchema).default([]),
  })
  .superRefine((doc, ctx) => {
    // A greeting has empty arrays. A real lesson needs a full roadmap and body.
    if (doc.isGreeting) return;
    if (doc.roadmap.length < 6) {
      ctx.addIssue({
        code: 'too_small',
        origin: 'array',
        minimum: 6,
        inclusive: true,
        path: ['roadmap'],
        message: 'A real lesson needs at least 6 roadmap stages.',
      });
    }
    if (doc.blocks.length < 8) {
      ctx.addIssue({
        code: 'too_small',
        origin: 'array',
        minimum: 8,
        inclusive: true,
        path: ['blocks'],
        message: 'A real lesson needs at least 8 content blocks.',
      });
    }
  });

export const LlmBankSchema = z.object({
  mcqs: z.array(LlmMcqSchema).default([]),
  interviewQuestions: z.array(LlmInterviewSchema).default([]),
  competitiveQuestions: z.array(LlmCompetitiveSchema).default([]),
});

export type LlmCore = z.infer<typeof LlmCoreSchema>;
export type LlmBank = z.infer<typeof LlmBankSchema>;

export const GENERATED_JSON_SCHEMA = {
  type: 'object',
  properties: {
    isGreeting: { type: 'boolean' },
    track: { type: 'string' },
    title: { type: 'string' },
    disclaimer: { type: 'string' },
    roadmap: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          stage: { type: 'integer' },
          title: { type: 'string' },
          summary: { type: 'string' },
          subtopics: { type: 'array', items: { type: 'string' } },
        },
        required: ['stage', 'title', 'summary', 'subtopics'],
      },
    },
    blocks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          type: { type: 'string', enum: ['paragraph', 'code'] },
          heading: { type: 'string' },
          content: { type: 'string' },
          intuition: { type: 'string' },
          failureStory: { type: 'string' },
          tradeoffs: {
            type: 'object',
            properties: {
              use: { type: 'string' },
              avoid: { type: 'string' },
              failureMode: { type: 'string' },
            },
            required: ['use', 'avoid', 'failureMode'],
          },
          workedExample: { type: 'string' },
          pitfalls: { type: 'array', items: { type: 'string' } },
          language: { type: 'string' },
          code: { type: 'string' },
          input: { type: 'string' },
          output: { type: 'string' },
          complexity: { type: 'string' },
        },
        required: ['id', 'type'],
      },
    },
    diagrams: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          type: { type: 'string', enum: ['diagram'] },
          title: { type: 'string' },
          mermaid: { type: 'string' },
          caption: { type: 'string' },
        },
        required: ['id', 'type', 'title', 'mermaid', 'caption'],
      },
    },
    mcqs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          correctIndex: { type: 'integer' },
          explanation: { type: 'string' },
          anchorId: { type: 'string' },
          topic: { type: 'string' },
        },
        required: ['id', 'question', 'options', 'correctIndex', 'explanation', 'anchorId', 'topic'],
      },
    },
    interviewQuestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          question: { type: 'string' },
          keyPoints: { type: 'array', items: { type: 'string' } },
          followUp: { type: 'string' },
          anchorId: { type: 'string' },
        },
        required: ['id', 'question', 'keyPoints', 'followUp', 'anchorId'],
      },
    },
    competitiveQuestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          prompt: { type: 'string' },
          constraints: { type: 'string' },
          hint: { type: 'string' },
          approach: { type: 'string' },
          anchorId: { type: 'string' },
        },
        required: ['id', 'prompt', 'constraints', 'hint', 'approach', 'anchorId'],
      },
    },
  },
  required: [
    'isGreeting',
    'track',
    'title',
    'disclaimer',
    'roadmap',
    'blocks',
    'diagrams',
    'mcqs',
    'interviewQuestions',
    'competitiveQuestions',
  ],
};

// Call A (roadmap + deep content) and call B (question banks) each get a strict schema.
export const CORE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    isGreeting: GENERATED_JSON_SCHEMA.properties.isGreeting,
    track: GENERATED_JSON_SCHEMA.properties.track,
    title: GENERATED_JSON_SCHEMA.properties.title,
    disclaimer: GENERATED_JSON_SCHEMA.properties.disclaimer,
    summary: {
      type: 'object',
      properties: {
        points: { type: 'array', items: { type: 'string' } },
        keyTerms: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              term: { type: 'string' },
              definition: { type: 'string' },
            },
            required: ['term', 'definition'],
          },
        },
      },
      required: ['points', 'keyTerms'],
    },
    roadmap: GENERATED_JSON_SCHEMA.properties.roadmap,
    blocks: GENERATED_JSON_SCHEMA.properties.blocks,
    diagrams: GENERATED_JSON_SCHEMA.properties.diagrams,
  },
  required: ['isGreeting', 'track', 'title', 'disclaimer', 'summary', 'roadmap', 'blocks', 'diagrams'],
};

export const BANK_JSON_SCHEMA = {
  type: 'object',
  properties: {
    mcqs: GENERATED_JSON_SCHEMA.properties.mcqs,
    interviewQuestions: GENERATED_JSON_SCHEMA.properties.interviewQuestions,
    competitiveQuestions: GENERATED_JSON_SCHEMA.properties.competitiveQuestions,
  },
  required: ['mcqs', 'interviewQuestions', 'competitiveQuestions'],
};

