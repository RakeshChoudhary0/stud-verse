import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import type {
  LanguageCode,
  QuizDifficulty,
  SummaryData,
  QuizData,
  LineLensExplanation,
  MindMapData,
  TeachBackFeedback,
  FlashcardDeck,
  RevisionRecommendation,
  ExamPriorityTag,
  ExamQuestionCluster,
  ExamQuestionMember,
  ExamQuestionsResult,
  ExamAnswerData,
  ExamAnswerFormatType,
  AnswerGradeResult,
  ExamAnswerConfidence,
  PracticeImagePayload,
  StudyTopicItem,
} from '../src/types/study.js';
import { GEMINI_MODEL } from './model.js';
import { runWithFallback } from './llm/router.js';
import type { LLMMeta, LLMTask } from './llm/types.js';

const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  en: 'English',
  hi: 'Hindi (हिन्दी, Devanagari script)',
  mr: 'Marathi (मराठी, Devanagari script)',
};

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY to your .env file.'
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'studyverse' } },
  });
}

function languageInstruction(lang: LanguageCode): string {
  return [
    `Write all explanatory output strictly in ${LANGUAGE_LABELS[lang]}.`,
    lang !== 'en'
      ? 'Use natural, clear, student-friendly Devanagari script. Keep core English technical terms in parentheses when translating them could obscure meaning (e.g., "गोपनीयता (Confidentiality)").'
      : 'Keep language clear, precise, and student-friendly.',
    'Ground every statement strictly in the supplied academic material. Do not invent facts unsupported by the source.',
    'Never silently alter quoted original sentences.',
  ].join(' ');
}

function safeJsonParse(raw: string): unknown {
  const trimmed = raw.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('AI returned malformed JSON.');
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Exposed for tests. Exponential backoff with jitter, capped at 8 seconds. */
export function computeBackoffDelayMs(rateLimitAttempt: number, retryAfterMs?: number): number {
  const base = Math.min(8000, 500 * Math.pow(2, Math.max(0, rateLimitAttempt - 1)));
  const jitter = Math.floor(Math.random() * 250);
  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    return Math.min(15000, retryAfterMs + jitter);
  }
  return Math.min(8000, base + jitter);
}

function retryAfterFromError(err: unknown): number | undefined {
  const e = err as {
    retryAfter?: number;
    retry_after?: number;
    headers?: Record<string, string | undefined>;
    response?: { headers?: { get?: (name: string) => string | null } };
  };
  const direct = e?.retryAfter ?? e?.retry_after;
  if (typeof direct === 'number' && Number.isFinite(direct)) return direct * 1000;
  const headerVal =
    e?.headers?.['retry-after'] ?? e?.headers?.['Retry-After'] ?? e?.response?.headers?.get?.('retry-after');
  if (headerVal) {
    const seconds = Number(headerVal);
    if (Number.isFinite(seconds)) return seconds * 1000;
  }
  return undefined;
}

export interface StructuredInteractionOptions {
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
  validator: z.ZodType<unknown>;
  maxAttempts?: number;
  task?: LLMTask;
  skipVerification?: boolean;
  cacheTtlMs?: number;
  maxTokens?: number;
  temperature?: number;
}

/** Run one structured interaction and return the normalized provider metadata too. */
export async function runStructuredInteractionWithMeta<T>(opts: {
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
  validator: z.ZodType<T>;
  maxAttempts?: number;
  task?: LLMTask;
  skipVerification?: boolean;
  cacheTtlMs?: number;
  maxTokens?: number;
  temperature?: number;
}): Promise<{ data: T; meta: LLMMeta }> {
  return runWithFallback(
    {
      task: opts.task,
      systemInstruction: opts.systemInstruction,
      prompt: opts.prompt,
      schema: opts.schema,
      skipVerification: opts.skipVerification,
      cacheTtlMs: opts.cacheTtlMs,
      maxTokens: opts.maxTokens,
      temperature: opts.temperature,
    },
    opts.validator
  );
}

/**
 * Run a structured interaction through the multi-provider fallback chain in
 * `server/llm/router.ts`. Every provider output must pass `validator` (Zod).
 */
export async function runStructuredInteraction<T>(opts: {
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
  validator: z.ZodType<T>;
  maxAttempts?: number;
  task?: LLMTask;
  skipVerification?: boolean;
  cacheTtlMs?: number;
  maxTokens?: number;
  temperature?: number;
}): Promise<T> {
  const result = await runStructuredInteractionWithMeta(opts);
  return result.data;
}

function normalizeAiError(err: unknown): Error & { statusCode?: number } {
  const e = err as { status?: number; statusCode?: number; message?: string };
  const msg = e?.message || 'Failed to generate AI content.';
  const statusCode = e?.statusCode || e?.status;

  if (statusCode === 403 || /PERMISSION_DENIED/i.test(msg)) {
    return Object.assign(
      new Error('AI provider permission denied. Please check the server API keys.'),
      { statusCode: 403 }
    );
  }
  if (statusCode === 400 && /API_KEY_INVALID|API key/i.test(msg)) {
    return Object.assign(
      new Error('AI provider key appears invalid. Please verify the server API keys.'),
      { statusCode: 400 }
    );
  }
  if (statusCode === 429 || /RESOURCE_EXHAUSTED|quota/i.test(msg)) {
    return Object.assign(
      new Error('AI provider quota limit reached. Please wait a moment and try again.'),
      { statusCode: 429 }
    );
  }
  return Object.assign(new Error(msg), { statusCode: statusCode && statusCode >= 400 ? statusCode : 500 });
}

// 1. Summary Generation
const SummarySchema = z.object({
  mainTopic: z.string().min(1),
  overview: z.string().min(1),
  importantConcepts: z.array(z.string().min(1)).min(1),
  keyPoints: z.array(z.string().min(1)).min(1),
  definitions: z.array(z.object({ term: z.string().min(1), definition: z.string().min(1) })),
  essentialFacts: z.array(z.string().min(1)),
});

export async function generateSummary(content: string, language: LanguageCode): Promise<SummaryData> {
  const result = await runStructuredInteraction({
    systemInstruction: `You are Studyverse, a rigorous academic study assistant. Create concise, structured summaries strictly grounded in the student's supplied material. ${languageInstruction(language)}`,
    prompt: `Summarize the following academic material thoroughly yet concisely. Extract the main topic, a brief 2-3 sentence overview, important concepts, key points, key definitions (term + definition), and essential facts strictly present in the material.\n\nSTUDY MATERIAL:\n${content}`,
    schema: {
      type: 'object',
      properties: {
        mainTopic: { type: 'string' },
        overview: { type: 'string' },
        importantConcepts: { type: 'array', items: { type: 'string' } },
        keyPoints: { type: 'array', items: { type: 'string' } },
        definitions: {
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
        essentialFacts: { type: 'array', items: { type: 'string' } },
      },
      required: ['mainTopic', 'overview', 'importantConcepts', 'keyPoints', 'definitions', 'essentialFacts'],
    },
    validator: SummarySchema,
  });

  return {
    ...result,
    language,
    generatedAt: new Date().toISOString(),
  };
}

// 2. MCQ Quiz Generation
const RawQuizSchema = z.object({
  title: z.string().min(1),
  topic: z.string().min(1),
  questions: z
    .array(
      z.object({
        question: z.string().min(4),
        options: z.array(z.string().min(1)).length(4),
        correctIndex: z.number().int().min(0).max(3),
        explanation: z.string().min(1),
        sourceQuote: z.string().optional().default(''),
        topic: z.string().min(1),
        difficulty: z.enum(['easy', 'medium', 'hard']),
      })
    )
    .min(1),
});

export async function generateQuiz(
  content: string,
  language: LanguageCode,
  difficulty: QuizDifficulty,
  questionCount: number,
  topicLabel?: string,
  allowSmallCount?: boolean
): Promise<QuizData> {
  const minCount = allowSmallCount ? 1 : 5;
  const safeCount = Math.max(minCount, Math.min(15, Math.round(questionCount || 5)));

  const diffText =
    difficulty === 'mixed'
      ? 'Use a balanced mix of easy, medium, and hard questions.'
      : `Make all questions ${difficulty} difficulty.`;

  const topicInstruction = topicLabel?.trim()
    ? `Tag every question's "topic" field as "${topicLabel.trim()}" and test ONLY concepts from this specific topic text.`
    : 'Assign a concise 2-4 word subtopic name in each question\'s "topic" field.';

  const result = await runStructuredInteraction({
    systemInstruction: `You are Studyverse, an academic assessment creator. Generate unambiguous multiple-choice questions strictly based on the supplied academic text. Each question MUST have exactly 4 distinct options, exactly ONE clearly correct answer referenced by 0-based correctIndex (0, 1, 2, or 3), a concise explanation referencing the material, a short verbatim sourceQuote copied directly from the supplied text supporting the correct answer, and its topic. ${topicInstruction} Vary correctIndex positions across questions so they are not always 0. ${languageInstruction(language)}`,
    prompt: `Generate exactly ${safeCount} multiple-choice questions from the study material below. ${diffText}\n\nSTUDY MATERIAL:\n${content}`,
    schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        topic: { type: 'string' },
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              question: { type: 'string' },
              options: { type: 'array', items: { type: 'string' } },
              correctIndex: { type: 'integer' },
              explanation: { type: 'string' },
              sourceQuote: { type: 'string' },
              topic: { type: 'string' },
              difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
            },
            required: ['question', 'options', 'correctIndex', 'explanation', 'sourceQuote', 'topic', 'difficulty'],
          },
        },
      },
      required: ['title', 'topic', 'questions'],
    },
    validator: RawQuizSchema.refine(
      (data) =>
        data.questions.length >= minCount &&
        data.questions.every((q) => {
          const unique = new Set(q.options.map((o) => o.trim().toLowerCase()));
          return unique.size === 4 && q.correctIndex >= 0 && q.correctIndex <= 3;
        }),
      { message: `Return at least ${minCount} MCQs, each with 4 distinct options and a valid correctIndex.` }
    ),
  });

  const normalizedTopic = topicLabel?.trim() || result.topic;
  return {
    title: topicLabel?.trim() ? `${topicLabel.trim()} Quiz` : result.title,
    topic: normalizedTopic,
    difficulty,
    language,
    questions: result.questions.slice(0, safeCount).map((q, idx) => ({
      id: `q-${idx + 1}`,
      question: q.question.trim(),
      options: [q.options[0].trim(), q.options[1].trim(), q.options[2].trim(), q.options[3].trim()],
      correctIndex: q.correctIndex,
      explanation: q.explanation.trim(),
      sourceQuote: (q.sourceQuote || '').trim() || undefined,
      topic: topicLabel?.trim() || q.topic.trim(),
      difficulty: q.difficulty,
    })),
    generatedAt: new Date().toISOString(),
  };
}

// 3. LineLens Sentence Explanation
const LineLensSchema = z.object({
  simpleExplanation: z.string().min(1),
  analogy: z.string().min(1),
  technicalTerms: z.array(
    z.object({
      term: z.string().min(1),
      meaning: z.string().min(1),
    })
  ),
  whyItMatters: z.string().min(1),
  exampleQuestion: z.string().min(1),
  topic: z.string().min(1),
});

export async function explainSentenceLineLens(
  sentence: string,
  fullContext: string,
  language: LanguageCode
): Promise<LineLensExplanation> {
  const result = await runStructuredInteraction({
    systemInstruction: `You are Studyverse LineLens, a focused contextual sentence tutor. Explain one selected sentence in context of the surrounding academic material. Do not imply the student lacks ability; simply clarify clearly. ${languageInstruction(language)}`,
    prompt: `SELECTED SENTENCE (explain this exact sentence):\n"${sentence}"\n\nSURROUNDING STUDY MATERIAL:\n${fullContext.slice(0, 12000)}\n\nProvide:\n1. simpleExplanation: plain-language explanation\n2. analogy: a relatable real-world analogy or concrete example\n3. technicalTerms: key terms from the sentence and their short meanings\n4. whyItMatters: why this concept is important in the broader topic\n5. exampleQuestion: one short practice check question about this sentence\n6. topic: concise 2-4 word topic name`,
    schema: {
      type: 'object',
      properties: {
        simpleExplanation: { type: 'string' },
        analogy: { type: 'string' },
        technicalTerms: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              term: { type: 'string' },
              meaning: { type: 'string' },
            },
            required: ['term', 'meaning'],
          },
        },
        whyItMatters: { type: 'string' },
        exampleQuestion: { type: 'string' },
        topic: { type: 'string' },
      },
      required: ['simpleExplanation', 'analogy', 'technicalTerms', 'whyItMatters', 'exampleQuestion', 'topic'],
    },
    validator: LineLensSchema,
  });

  return {
    originalSentence: sentence,
    ...result,
    language,
  };
}

// 4. MindMap Generation
const MindMapSchema = z.object({
  title: z.string().min(1),
  nodes: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
        parentId: z.string().nullable(),
        description: z.string().min(1),
        relation: z.string(),
        sourceExcerpt: z.string(),
        level: z.number().int().min(0).max(2),
      })
    )
    .min(3),
});

export async function generateMindMap(content: string, language: LanguageCode): Promise<MindMapData> {
  const result = await runStructuredInteraction({
    systemInstruction: `You are Studyverse MindMap Architect. Create a clear hierarchical concept map strictly from the supplied material. Produce exactly ONE level-0 root node (parentId: null), 4 to 6 level-1 main subtopic nodes (parentId = root id), and 1 to 2 level-2 detail nodes per subtopic (total 8-14 nodes). Keep labels concise (2-5 words). ${languageInstruction(language)}`,
    prompt: `Build a structured MindMap from the study material below. Every node needs id, label, parentId (null only for root), description (1-2 clear sentences), relation (short label describing link to parent), sourceExcerpt (short quote from material if applicable), and level (0, 1, or 2).\n\nSTUDY MATERIAL:\n${content}`,
    schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        nodes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string' },
              parentId: { type: 'string', nullable: true },
              description: { type: 'string' },
              relation: { type: 'string' },
              sourceExcerpt: { type: 'string' },
              level: { type: 'integer' },
            },
            required: ['id', 'label', 'parentId', 'description', 'relation', 'sourceExcerpt', 'level'],
          },
        },
      },
      required: ['title', 'nodes'],
    },
    validator: MindMapSchema,
  });

  // Normalize levels and guarantee valid parent links
  const idSet = new Set(result.nodes.map((n) => n.id));
  const root = result.nodes.find((n) => n.level === 0 || !n.parentId) || result.nodes[0];

  const normalizedNodes = result.nodes.map((n) => {
    if (n.id === root.id) {
      return { ...n, parentId: null, level: 0 as const };
    }
    const validParent = n.parentId && idSet.has(n.parentId) && n.parentId !== n.id ? n.parentId : root.id;
    const lvl: 0 | 1 | 2 = validParent === root.id ? 1 : 2;
    return { ...n, parentId: validParent, level: lvl };
  });

  return {
    title: result.title,
    language,
    nodes: normalizedNodes,
    generatedAt: new Date().toISOString(),
  };
}

// 5. TeachBack Evaluation
const TeachBackSchema = z.object({
  encouragement: z.string().min(1),
  explainedCorrectly: z.array(z.string()),
  missedPoints: z.array(z.string()),
  possibleMisunderstandings: z.array(z.string()),
  suggestions: z.array(z.string()).min(1),
  modelExplanation: z.string().min(1),
});

export async function evaluateTeachBack(
  concept: string,
  studentExplanation: string,
  content: string,
  language: LanguageCode
): Promise<TeachBackFeedback> {
  const result = await runStructuredInteraction({
    systemInstruction: `You are Studyverse TeachBack Coach. Evaluate ONLY the student's written explanation against the supplied academic material. Be warm, respectful, and constructive. Never judge or label the student as a person. ${languageInstruction(language)}`,
    prompt: `CONCEPT: ${concept}\n\nSTUDENT'S EXPLANATION:\n${studentExplanation}\n\nREFERENCE STUDY MATERIAL:\n${content}\n\nEvaluate the explanation and return:\n- encouragement: 1-2 supportive sentences\n- explainedCorrectly: points the student captured accurately\n- missedPoints: important source-material points omitted\n- possibleMisunderstandings: gentle clarifications if anything conflicts with the material (empty array if none)\n- suggestions: actionable tips to refine the explanation\n- modelExplanation: concise, accurate model explanation based on the material`,
    schema: {
      type: 'object',
      properties: {
        encouragement: { type: 'string' },
        explainedCorrectly: { type: 'array', items: { type: 'string' } },
        missedPoints: { type: 'array', items: { type: 'string' } },
        possibleMisunderstandings: { type: 'array', items: { type: 'string' } },
        suggestions: { type: 'array', items: { type: 'string' } },
        modelExplanation: { type: 'string' },
      },
      required: [
        'encouragement',
        'explainedCorrectly',
        'missedPoints',
        'possibleMisunderstandings',
        'suggestions',
        'modelExplanation',
      ],
    },
    validator: TeachBackSchema,
  });

  return {
    concept,
    ...result,
    language,
    evaluatedAt: new Date().toISOString(),
  };
}

// 6. Flashcards Generation
const FlashcardsSchema = z.object({
  title: z.string().min(1),
  cards: z
    .array(
      z.object({
        front: z.string().min(1),
        back: z.string().min(1),
        topic: z.string().min(1),
      })
    )
    .min(4),
});

export async function generateFlashcards(
  content: string,
  language: LanguageCode,
  count: number
): Promise<FlashcardDeck> {
  const safeCount = Math.max(4, Math.min(16, Math.round(count || 8)));
  const result = await runStructuredInteraction({
    systemInstruction: `You are Studyverse Flashcard Designer. Create focused active-recall flashcards grounded strictly in the supplied academic material. Keep fronts concise (a question or concept) and backs clear and memorable. ${languageInstruction(language)}`,
    prompt: `Generate ${safeCount} flashcards from this study material.\n\nSTUDY MATERIAL:\n${content}`,
    schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        cards: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              front: { type: 'string' },
              back: { type: 'string' },
              topic: { type: 'string' },
            },
            required: ['front', 'back', 'topic'],
          },
        },
      },
      required: ['title', 'cards'],
    },
    validator: FlashcardsSchema,
  });

  return {
    title: result.title,
    language,
    cards: result.cards.slice(0, safeCount).map((c, idx) => ({
      id: `fc-${idx + 1}`,
      front: c.front.trim(),
      back: c.back.trim(),
      topic: c.topic.trim(),
    })),
    generatedAt: new Date().toISOString(),
  };
}

// 7. Ask Your Material
const AskSchema = z.object({
  answer: z.string().min(1),
  groundedInSource: z.boolean(),
  relevantQuotes: z.array(z.string()),
});

export async function askYourMaterial(
  question: string,
  content: string,
  language: LanguageCode
): Promise<{ answer: string; groundedInSource: boolean; relevantQuotes: string[]; language: LanguageCode }> {
  const result = await runStructuredInteraction({
    systemInstruction: `You are Studyverse Ask Your Material. Answer questions strictly based on the provided study material. If the answer is NOT supported by the material, set groundedInSource to false and honestly explain that the supplied material does not cover it—do NOT invent a source-based answer. When grounded, include 1-2 short verbatim quotes from the original text in relevantQuotes. ${languageInstruction(language)}`,
    prompt: `STUDENT QUESTION: ${question}\n\nSTUDY MATERIAL:\n${content}`,
    schema: {
      type: 'object',
      properties: {
        answer: { type: 'string' },
        groundedInSource: { type: 'boolean' },
        relevantQuotes: { type: 'array', items: { type: 'string' } },
      },
      required: ['answer', 'groundedInSource', 'relevantQuotes'],
    },
    validator: AskSchema,
  });

  return { ...result, language };
}

// 8. Revision Recommendations
const RecommendationsSchema = z.object({
  recommendations: z
    .array(
      z.object({
        topic: z.string().min(1),
        reason: z.string().min(1),
        suggestedActivity: z.string().min(1),
        priority: z.enum(['high', 'medium', 'low']),
      })
    )
    .min(1),
});

export async function generateRevisionRecommendations(
  payload: {
    missedTopics: string[];
    difficultConcepts: string[];
    materialExcerpt: string;
  },
  language: LanguageCode
): Promise<RevisionRecommendation[]> {
  const result = await runStructuredInteraction({
    systemInstruction: `You are Studyverse Revision Coach. Suggest practical revision activities based on possible learning signals (quiz mistakes, saved difficult concepts). Use careful, tentative phrasing like "Possible learning gap" or "Recommended for revision"—never claim certainty about the student's understanding. ${languageInstruction(language)}`,
    prompt: `QUIZ TOPICS WITH MISTAKES: ${payload.missedTopics.join(', ') || 'None yet'}\nSAVED DIFFICULT CONCEPTS: ${payload.difficultConcepts.join(' | ') || 'None yet'}\nSTUDY MATERIAL EXCERPT:\n${payload.materialExcerpt.slice(0, 6000)}\n\nReturn 3 to 5 prioritized revision recommendations.`,
    schema: {
      type: 'object',
      properties: {
        recommendations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              topic: { type: 'string' },
              reason: { type: 'string' },
              suggestedActivity: { type: 'string' },
              priority: { type: 'string', enum: ['high', 'medium', 'low'] },
            },
            required: ['topic', 'reason', 'suggestedActivity', 'priority'],
          },
        },
      },
      required: ['recommendations'],
    },
    validator: RecommendationsSchema,
  });

  return result.recommendations;
}

// 9. Exam Sprint: Extract -> Cluster -> Deterministic TypeScript Priority Scoring

const ExtractedQuestionSchema = z.object({
  text: z.string().min(4),
  marks: z.number().nonnegative().max(100),
  year: z.string().nullable(),
  unit: z.string().min(1),
});

const ExtractionResultSchema = z.object({
  questions: z.array(ExtractedQuestionSchema).min(1),
});

const ClusterGroupSchema = z.object({
  canonicalQuestion: z.string().min(4),
  unit: z.string().min(1),
  representativeMarks: z.number().positive().max(100),
  questionIndices: z.array(z.number().int().nonnegative()).min(1),
});

const ClusteringResultSchema = z.object({
  clusters: z.array(ClusterGroupSchema).min(1),
});

function normalizeTokens(text: string): string[] {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'which',
    'into', 'about', 'unit', 'chapter', 'module', 'topic', 'part', 'section',
    'notes', 'overview', 'introduction', 'explain', 'define', 'describe',
    'discuss', 'write', 'short', 'note', 'notes', 'compare', 'differentiate',
  ]);
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 3 && !stop.has(tok));
}

function checkUnitInSyllabus(
  unit: string,
  questionText: string,
  syllabusLower: string,
  syllabusTokens: Set<string>
): boolean {
  if (!syllabusLower) return false;

  const cleanUnit = unit.trim().toLowerCase();
  if (cleanUnit.length >= 4 && cleanUnit !== 'general' && syllabusLower.includes(cleanUnit)) {
    return true;
  }

  const unitToks = normalizeTokens(unit);
  if (unitToks.length > 0) {
    const matched = unitToks.filter((tok) => syllabusTokens.has(tok)).length;
    if (matched >= Math.max(1, Math.ceil(unitToks.length * 0.5))) {
      return true;
    }
  }

  const qToks = normalizeTokens(questionText);
  if (qToks.length >= 2) {
    const qMatched = qToks.filter((tok) => syllabusTokens.has(tok)).length;
    if (qMatched >= 2 && qMatched / qToks.length >= 0.35) {
      return true;
    }
  }

  return false;
}

function extractYearString(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const match = raw.match(/\b(19|20)\d{2}\b/);
  if (match) return match[0];
  const cleaned = raw.trim();
  return cleaned.length > 0 && cleaned.length <= 16 ? cleaned : null;
}

function computeEvidenceLine(
  yearsAppeared: string[],
  marks: number,
  sourceSet: Set<ExamQuestionMember['source']>,
  occurrences: number
): string {
  const marksLabel = marks > 0 ? `${Math.round(marks)} marks` : 'Marks unspecified';
  if (yearsAppeared.length > 0) {
    return `Asked in ${yearsAppeared.join(', ')} - ${marksLabel}`;
  }
  if (sourceSet.has('question_bank')) {
    return occurrences > 1
      ? `In Question Bank (${occurrences} similar entries) - ${marksLabel}`
      : `In Question Bank - ${marksLabel}`;
  }
  return `From your notes - ${marksLabel}`;
}

export async function generateExamQuestions(input: {
  subjectName: string;
  examDate: string;
  totalMarks: number;
  notes: string;
  syllabus: string;
  questionBank: string;
  pastPapers: Array<{ year: string; text: string }>;
  language: LanguageCode;
}): Promise<ExamQuestionsResult> {
  const hasSyllabus = input.syllabus.trim().length > 10;
  const hasQuestionBank = input.questionBank.trim().length > 10;
  const validPastPapers = input.pastPapers.filter((p) => p.text.trim().length > 10);
  const usedPastPapers = validPastPapers.length > 0;

  // Step 1: Extract every question from question bank & each past paper as structured JSON
  const extractedMembers: ExamQuestionMember[] = [];

  const extractSchema = {
    type: 'object',
    properties: {
      questions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            text: { type: 'string' },
            marks: { type: 'number' },
            year: { type: 'string', nullable: true },
            unit: { type: 'string' },
          },
          required: ['text', 'marks', 'year', 'unit'],
        },
      },
    },
    required: ['questions'],
  };

  const syllabusHint = hasSyllabus
    ? `\n\nSYLLABUS UNITS FOR TAGGING (assign each question to the closest matching unit name, or "General" if unclear):\n${input.syllabus.slice(0, 12000)}`
    : '\n\nAssign a concise 2-4 word unit/topic name to every question.';

  if (hasQuestionBank) {
    const qbRes = await runStructuredInteraction({
      systemInstruction: `You are Studyverse Exam Question Extractor. Extract EVERY distinct exam question from the College Question Bank below into structured JSON. Preserve the question meaning clearly. Extract marks as a number (use 5 if unspecified). Set year to null unless explicitly written inside the bank text. ${languageInstruction(input.language)}`,
      prompt: `SUBJECT: ${input.subjectName}\n${syllabusHint}\n\nCOLLEGE QUESTION BANK:\n${input.questionBank.slice(0, 75000)}`,
      schema: extractSchema,
      validator: ExtractionResultSchema,
    });
    qbRes.questions.forEach((q) => {
      extractedMembers.push({
        text: q.text.trim(),
        marks: q.marks > 0 ? q.marks : 5,
        year: extractYearString(q.year),
        source: 'question_bank',
        unit: q.unit.trim() || 'General',
      });
    });
  }

  // Extract each past paper sequentially (safe rate limiting & accurate year stamping)
  for (const paper of validPastPapers) {
    const labelYear = extractYearString(paper.year) || paper.year.trim() || null;
    const ppRes = await runStructuredInteraction({
      systemInstruction: `You are Studyverse Exam Question Extractor. Extract EVERY exam question from this Previous Year Question Paper (${labelYear || 'unknown year'}) as structured JSON. Extract marks as a number (use 5 if not printed beside the question). Always set year to "${labelYear || ''}" (or null if unknown). ${languageInstruction(input.language)}`,
      prompt: `SUBJECT: ${input.subjectName}\nPAPER YEAR: ${labelYear || 'Unspecified'}\n${syllabusHint}\n\nQUESTION PAPER TEXT:\n${paper.text.slice(0, 75000)}`,
      schema: extractSchema,
      validator: ExtractionResultSchema,
    });
    ppRes.questions.forEach((q) => {
      extractedMembers.push({
        text: q.text.trim(),
        marks: q.marks > 0 ? q.marks : 5,
        year: labelYear || extractYearString(q.year),
        source: 'past_paper',
        unit: q.unit.trim() || 'General',
      });
    });
  }

  // Fallback when only Notes (and optionally Syllabus) were supplied
  if (extractedMembers.length === 0) {
    const notesRes = await runStructuredInteraction({
      systemInstruction: `You are Studyverse Exam Analyst. No past papers or question bank were provided, so generate 10 to 15 high-value exam-style questions strictly grounded in the student's Notes${hasSyllabus ? ' and Syllabus' : ''}. Assign realistic marks (e.g., 2, 5, or 10 based on depth), set year to null, and tag each question with a concise unit/topic name. ${languageInstruction(input.language)}`,
      prompt: `SUBJECT: ${input.subjectName}\nPAPER TOTAL MARKS: ${input.totalMarks}\n${syllabusHint}\n\nSTUDENT NOTES:\n${input.notes.slice(0, 75000)}`,
      schema: extractSchema,
      validator: ExtractionResultSchema,
    });
    notesRes.questions.forEach((q) => {
      extractedMembers.push({
        text: q.text.trim(),
        marks: q.marks > 0 ? q.marks : 5,
        year: null,
        source: 'notes',
        unit: q.unit.trim() || 'General',
      });
    });
  }

  // Step 2: Gemini groups same / very similar questions into clusters
  const cappedMembers = extractedMembers.slice(0, 120);
  const indexedList = cappedMembers
    .map(
      (m, i) =>
        `[${i}] (${m.year || m.source}, ${m.marks} marks, unit: ${m.unit}) ${m.text}`
    )
    .join('\n');

  const clusterRes = await runStructuredInteraction({
    systemInstruction: `You are Studyverse Question Clusterer. Group questions that ask the same or very similar concept in different wording into one cluster. Every index from 0 to ${cappedMembers.length - 1} must appear in at least one cluster (do not invent indices outside 0..${cappedMembers.length - 1}). Choose a clear, exam-ready canonicalQuestion wording and a clean unit name for each cluster. ${languageInstruction(input.language)}`,
    prompt: `SUBJECT: ${input.subjectName}\nTOTAL EXTRACTED QUESTIONS: ${cappedMembers.length}\n\nQUESTIONS TO GROUP:\n${indexedList}\n\nReturn JSON with clusters: [{ canonicalQuestion, unit, representativeMarks, questionIndices }].`,
    schema: {
      type: 'object',
      properties: {
        clusters: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              canonicalQuestion: { type: 'string' },
              unit: { type: 'string' },
              representativeMarks: { type: 'number' },
              questionIndices: { type: 'array', items: { type: 'integer' } },
            },
            required: ['canonicalQuestion', 'unit', 'representativeMarks', 'questionIndices'],
          },
        },
      },
      required: ['clusters'],
    },
    validator: ClusteringResultSchema,
  });

  // Step 3: Plain TypeScript computation (NOT AI) for years, marks, syllabus match, and priority score
  const syllabusLower = hasSyllabus ? input.syllabus.toLowerCase() : '';
  const syllabusTokens = new Set(hasSyllabus ? normalizeTokens(input.syllabus) : []);
  const assignedIndices = new Set<number>();

  const computed: ExamQuestionCluster[] = [];

  for (let cIdx = 0; cIdx < clusterRes.clusters.length; cIdx++) {
    const rawCluster = clusterRes.clusters[cIdx];
    const validIndices = Array.from(
      new Set(
        rawCluster.questionIndices.filter(
          (idx) => idx >= 0 && idx < cappedMembers.length
        )
      )
    );
    if (validIndices.length === 0) continue;

    validIndices.forEach((idx) => assignedIndices.add(idx));
    const members = validIndices.map((idx) => cappedMembers[idx]);

    const yearSet = new Set<string>();
    const sourceSet = new Set<ExamQuestionMember['source']>();
    let totalMarks = 0;
    let maxSingleMarks = 0;

    for (const m of members) {
      if (m.year) yearSet.add(m.year);
      sourceSet.add(m.source);
      totalMarks += m.marks;
      if (m.marks > maxSingleMarks) maxSingleMarks = m.marks;
    }

    const yearsAppeared = Array.from(yearSet).sort();
    const yearsCount = yearsAppeared.length;
    const effectiveMarks =
      maxSingleMarks > 0 ? maxSingleMarks : Math.round(rawCluster.representativeMarks || 5);
    const inSyllabus = checkUnitInSyllabus(
      rawCluster.unit,
      rawCluster.canonicalQuestion,
      syllabusLower,
      syllabusTokens
    );

    // Exact requested formula when past papers are present:
    // priority = (years_appeared * 3) + (marks / 5) + (in_syllabus ? 2 : 0)
    // When no past papers were given, rank by syllabus coverage and marks instead.
    const scoreRaw = usedPastPapers
      ? yearsCount * 3 + totalMarks / 5 + (inSyllabus ? 2 : 0)
      : (inSyllabus ? 6 : 0) + totalMarks / 5 + members.length * 1.5;

    const priorityScore = Math.round(scoreRaw * 10) / 10;

    computed.push({
      id: `ec-${cIdx + 1}`,
      question: rawCluster.canonicalQuestion.trim(),
      unit: rawCluster.unit.trim() || 'General',
      marks: Math.round(effectiveMarks),
      totalMarks: Math.round(totalMarks),
      yearsAppeared,
      yearsCount,
      occurrences: members.length,
      inSyllabus,
      priorityScore,
      tag: 'if_time',
      evidenceLine: computeEvidenceLine(
        yearsAppeared,
        effectiveMarks,
        sourceSet,
        members.length
      ),
      members,
    });
  }

  // Ensure any unclustered question isn't silently dropped
  cappedMembers.forEach((m, idx) => {
    if (assignedIndices.has(idx)) return;
    const yearsAppeared = m.year ? [m.year] : [];
    const inSyllabus = checkUnitInSyllabus(m.unit, m.text, syllabusLower, syllabusTokens);
    const scoreRaw = usedPastPapers
      ? yearsAppeared.length * 3 + m.marks / 5 + (inSyllabus ? 2 : 0)
      : (inSyllabus ? 6 : 0) + m.marks / 5 + 1.5;
    computed.push({
      id: `ec-extra-${idx}`,
      question: m.text,
      unit: m.unit || 'General',
      marks: Math.round(m.marks),
      totalMarks: Math.round(m.marks),
      yearsAppeared,
      yearsCount: yearsAppeared.length,
      occurrences: 1,
      inSyllabus,
      priorityScore: Math.round(scoreRaw * 10) / 10,
      tag: 'if_time',
      evidenceLine: computeEvidenceLine(yearsAppeared, m.marks, new Set([m.source]), 1),
      members: [m],
    });
  });

  // Step 4: Sort descending by priority score and tag Must do (top ~30%), Should do (next 40%), If time (rest)
  computed.sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    if (b.yearsCount !== a.yearsCount) return b.yearsCount - a.yearsCount;
    return b.totalMarks - a.totalMarks;
  });

  const n = computed.length;
  const mustCutoff = Math.max(1, Math.ceil(n * 0.3));
  const shouldCutoff = Math.max(mustCutoff, Math.ceil(n * 0.7));

  const tagged: ExamQuestionCluster[] = computed.map((item, idx) => {
    let tag: ExamPriorityTag = 'if_time';
    if (idx < mustCutoff) tag = 'must';
    else if (idx < shouldCutoff) tag = 'should';
    return { ...item, tag };
  });

  const units = Array.from(new Set(tagged.map((c) => c.unit))).sort();

  const rankingNote = usedPastPapers
    ? 'Ranked by repeated appearances across past papers, total marks, and syllabus alignment.'
    : 'No past papers were provided, so questions are ranked by syllabus coverage and marks instead.';

  return {
    subjectName: input.subjectName,
    examDate: input.examDate,
    paperTotalMarks: input.totalMarks,
    usedPastPapers,
    hasQuestionBank,
    hasSyllabus,
    rankingNote,
    totalExtracted: cappedMembers.length,
    units,
    clusters: tagged,
    language: input.language,
    generatedAt: new Date().toISOString(),
  };
}

// 10. Exam Sprint: Model Answer Built Strictly from Student Notes & Shaped by Marks

const ExamAnswerSectionSchema = z.object({
  heading: z.string(),
  content: z.string(),
  points: z.array(z.string()),
  sourceQuote: z.string(),
});

const ExamAnswerTableSchema = z.object({
  caption: z.string(),
  headers: z.array(z.string()),
  rows: z.array(z.array(z.string())),
});

const ExamAnswerResponseSchema = z.object({
  coverage: z.enum(['full', 'partly_covered', 'not_in_notes']),
  missingParts: z.array(z.string()),
  intro: z.string(),
  sections: z.array(ExamAnswerSectionSchema),
  diagramText: z.string().nullable(),
  table: ExamAnswerTableSchema.nullable(),
  example: z.string().nullable(),
  conclusion: z.string().nullable(),
  sourceQuote: z.string(),
});

export async function generateExamAnswer(input: {
  questionId: string;
  question: string;
  marks: number;
  notes: string;
  language: LanguageCode;
  style?: 'exam' | 'simple';
  autoMarks?: boolean;
}): Promise<ExamAnswerData> {
  const safeMarks = Math.max(1, Math.min(100, Math.round(input.marks || 5)));
  const style = input.style ?? 'exam';

  let formatType: ExamAnswerFormatType = 'medium_structured';
  let formatGuide = '';

  if (style === 'simple') {
    formatType = safeMarks <= 2 ? 'short_definition' : safeMarks <= 5 ? 'medium_structured' : 'long_essay';
    formatGuide = [
      `Target style: SIMPLE EXPLANATION (${input.autoMarks ? 'auto-sized to depth' : `${safeMarks} marks`}).`,
      '- Use plain, everyday language and SHORT sentences (no stiff textbook jargon without explaining it simply).',
      '- Write a clear 2-3 sentence `intro` that captures the core idea easily.',
      '- Include 1 to 3 short `sections` with easy headings, bullet `points` using short clear sentences, and a short verbatim `sourceQuote` snippet from the text.',
      '- Include ONE relatable real-life `example` grounded in the concept from the text (do NOT contradict the text; if the text has no facts on the question, return not_in_notes).',
      '- Keep `diagramText` and `table` null unless genuinely helpful. Add a 1-sentence `conclusion` only for longer (8-10 mark) answers.',
    ].join('\n');
  } else if (safeMarks <= 2) {
    formatType = 'short_definition';
    formatGuide = [
      'Target format: 1-2 marks exam answer.',
      '- Write ONLY a concise 2-line definition inside `intro`.',
      '- Set `sections` to [], `diagramText` to null, `table` to null, `example` to null, and `conclusion` to null.',
      '- Put a short verbatim snippet from the text supporting the definition in `sourceQuote`.',
    ].join('\n');
  } else if (safeMarks <= 5) {
    formatType = 'medium_structured';
    formatGuide = [
      'Target format: 3-5 marks exam answer.',
      '- Write a short 1-2 sentence `intro`.',
      '- Include 1 section in `sections` (with a clear heading) containing 4-5 concise bullet `points` and a short verbatim `sourceQuote` from the text.',
      '- Include one concrete `example` drawn from the text (or null if the text gives no example at all — do NOT invent one).',
      '- Set `diagramText` to null, `table` to null, and `conclusion` to null.',
    ].join('\n');
  } else {
    formatType = 'long_essay';
    formatGuide = [
      'Target format: 8-10 marks exam answer (comprehensive).',
      '- Write a clear `intro` (2-3 sentences).',
      '- Include 4 to 6 headed entries in `sections`, each with a clear `heading`, concise `content` sentence (optional if points carry it), bullet `points`, and a short verbatim `sourceQuote` snippet from the text.',
      '- Include a simple text-based diagram in `diagramText` (e.g., ASCII boxes/arrows or step-by-step flow) described strictly from the text, OR null if not applicable.',
      '- Include a small comparison/summary `table` ({ caption, headers, rows }) where useful, OR null if not applicable.',
      '- Include one concrete `example` from the text (or null if none exists).',
      '- Write a crisp 2-3 sentence `conclusion` summarizing the key takeaway from the text.',
    ].join('\n');
  }

  const systemInstruction = [
    'You are Studyverse Exam Answer Coach.',
    'Write an answer built STRICTLY AND ONLY from the provided STUDY TEXT. Do not use outside knowledge.',
    'Reuse the text\'s own terminology and wording wherever possible. NEVER invent external facts, textbook definitions, dates, or claims unsupported by the text.',
    'First evaluate coverage honestly:',
    '- If the text does NOT cover the question at all, set `coverage: "not_in_notes"`, leave `intro: ""`, `sections: []`, `diagramText: null`, `table: null`, `example: null`, `conclusion: null`, `sourceQuote: ""`, and list what is missing in `missingParts`.',
    '- If the text covers only part of the question, set `coverage: "partly_covered"`, list the exact missing sub-parts in `missingParts`, and answer ONLY the parts supported by the text.',
    '- Otherwise set `coverage: "full"` and `missingParts: []`.',
    'Every section MUST include a short verbatim `sourceQuote` snippet copied directly from the study text (exact words so it can be highlighted).',
    'Top-level `sourceQuote` should contain a short verbatim snippet from the study text supporting the intro/definition.',
    languageInstruction(input.language),
  ].join(' ');

  const prompt = [
    `QUESTION (${input.autoMarks ? 'Auto-detect marks based on depth' : `${safeMarks} marks`}, style: ${style === 'simple' ? 'Simple explanation' : 'Exam answer'}):`,
    input.question,
    '',
    formatGuide,
    '',
    'STUDY TEXT (YOUR ONLY ALLOWED SOURCE):',
    input.notes.slice(0, 75000),
  ].join('\n');

  const result = await runStructuredInteraction({
    systemInstruction,
    prompt,
    schema: {
      type: 'object',
      properties: {
        coverage: { type: 'string', enum: ['full', 'partly_covered', 'not_in_notes'] },
        missingParts: { type: 'array', items: { type: 'string' } },
        intro: { type: 'string' },
        sections: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              heading: { type: 'string' },
              content: { type: 'string' },
              points: { type: 'array', items: { type: 'string' } },
              sourceQuote: { type: 'string' },
            },
            required: ['heading', 'content', 'points', 'sourceQuote'],
          },
        },
        diagramText: { type: 'string', nullable: true },
        table: {
          type: 'object',
          nullable: true,
          properties: {
            caption: { type: 'string' },
            headers: { type: 'array', items: { type: 'string' } },
            rows: {
              type: 'array',
              items: { type: 'array', items: { type: 'string' } },
            },
          },
          required: ['caption', 'headers', 'rows'],
        },
        example: { type: 'string', nullable: true },
        conclusion: { type: 'string', nullable: true },
        sourceQuote: { type: 'string' },
      },
      required: [
        'coverage',
        'missingParts',
        'intro',
        'sections',
        'diagramText',
        'table',
        'example',
        'conclusion',
        'sourceQuote',
      ],
    },
    validator: ExamAnswerResponseSchema,
  });

  // Safety guard: never return invented answer text when marked not_in_notes
  if (result.coverage === 'not_in_notes') {
    return {
      questionId: input.questionId,
      question: input.question,
      marks: safeMarks,
      coverage: 'not_in_notes',
      missingParts: result.missingParts,
      formatType,
      intro: '',
      sections: [],
      diagramText: null,
      table: null,
      example: null,
      conclusion: null,
      sourceQuote: '',
      language: input.language,
      generatedAt: new Date().toISOString(),
    };
  }

  // Normalize table shape so mismatched row lengths won't break UI rendering
  const cleanTable =
    result.table && result.table.headers.length > 0 && result.table.rows.length > 0
      ? {
          caption: result.table.caption.trim(),
          headers: result.table.headers.map((h) => h.trim()),
          rows: result.table.rows.map((r) =>
            result.table!.headers.map((_, idx) => (r[idx] ?? '').trim())
          ),
        }
      : null;

  return {
    questionId: input.questionId,
    question: input.question,
    marks: safeMarks,
    coverage: result.coverage,
    missingParts: result.missingParts.map((m) => m.trim()).filter(Boolean),
    formatType,
    intro: result.intro.trim(),
    sections: result.sections
      .map((s) => ({
        heading: s.heading.trim(),
        content: s.content.trim(),
        points: s.points.map((p) => p.trim()).filter(Boolean),
        sourceQuote: s.sourceQuote.trim(),
      }))
      .filter((s) => s.heading || s.content || s.points.length > 0),
    diagramText: result.diagramText && result.diagramText.trim() ? result.diagramText.trim() : null,
    table: cleanTable,
    example: result.example && result.example.trim() ? result.example.trim() : null,
    conclusion: result.conclusion && result.conclusion.trim() ? result.conclusion.trim() : null,
    sourceQuote: result.sourceQuote.trim(),
    language: input.language,
    generatedAt: new Date().toISOString(),
  };
}

// 11. Quick Study Answers: Pick Important Questions Strictly from Pasted Study Text
const ImportantQuestionItemSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(6),
  marks: z.number().finite().min(1).max(20),
  topic: z.string().min(1),
  importance: z.enum(['must', 'should', 'good']),
  reason: z.string().min(4),
});

const ImportantQuestionsResponseSchema = z.object({
  questions: z.array(ImportantQuestionItemSchema).min(1),
});

export async function generateImportantQuestions(input: {
  content: string;
  count: number;
  marksMode: 'auto' | '2' | '5' | '10';
  language: LanguageCode;
}): Promise<Array<z.infer<typeof ImportantQuestionItemSchema>>> {
  const safeCount = Math.max(3, Math.min(20, Math.round(input.count || 8)));
  const marksInstruction =
    input.marksMode === 'auto'
      ? 'Suggest realistic marks from how deeply the text covers each topic: short definition = 2, single concept/explanation = 5, major multi-part topic = 10.'
      : `Set \`marks\` to ${Number(input.marksMode)} for EVERY question and choose questions appropriate for ${Number(input.marksMode)}-mark depth.`;

  const systemInstruction = [
    'You are Studyverse Exam Question Strategist.',
    'Analyze ONLY the supplied study text and pick the most likely exam questions that can be answered strictly from it.',
    'Create a balanced mix of question types: define, explain, differentiate, write short notes, and advantages/disadvantages (where supported by the text).',
    'Spread questions across ALL major topics/sections in the text—do not cluster them all in one paragraph.',
    marksInstruction,
    'Tag each question with `importance`: "must" (core/frequently emphasized topics), "should" (strong supporting concepts), or "good" (useful secondary details).',
    'Include a crisp one-line `reason` (e.g., "Core definition, repeated across 3 sections").',
    'Assign concise 2-4 word `topic` labels so questions can be grouped in Confusion Radar.',
    'Return exactly the requested number of distinct questions (or slightly fewer only if the text is very short).',
    languageInstruction(input.language),
  ].join(' ');

  const prompt = [
    `Pick ${safeCount} important exam questions strictly from the study text below.`,
    `Marks mode: ${input.marksMode === 'auto' ? 'Auto (2, 5, or 10 based on depth)' : `Fixed ${input.marksMode} marks`}`,
    '',
    'STUDY TEXT:',
    input.content.slice(0, 75000),
  ].join('\n');

  const result = await runStructuredInteraction({
    systemInstruction,
    prompt,
    schema: {
      type: 'object',
      properties: {
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              question: { type: 'string' },
              marks: { type: 'number' },
              topic: { type: 'string' },
              importance: { type: 'string', enum: ['must', 'should', 'good'] },
              reason: { type: 'string' },
            },
            required: ['id', 'question', 'marks', 'topic', 'importance', 'reason'],
          },
        },
      },
      required: ['questions'],
    },
    validator: ImportantQuestionsResponseSchema,
    maxAttempts: 2,
  });

  const importanceRank: Record<'must' | 'should' | 'good', number> = {
    must: 0,
    should: 1,
    good: 2,
  };

  return result.questions
    .slice(0, safeCount)
    .map((q, idx) => ({
      id: `iq-${idx + 1}-${q.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || idx}`,
      question: q.question.trim(),
      marks:
        input.marksMode === 'auto'
          ? Math.max(1, Math.min(10, Math.round(q.marks)))
          : Number(input.marksMode),
      topic: q.topic.trim() || 'General',
      importance: q.importance,
      reason: q.reason.trim(),
    }))
    .sort((a, b) => {
      if (importanceRank[a.importance] !== importanceRank[b.importance]) {
        return importanceRank[a.importance] - importanceRank[b.importance];
      }
      return b.marks - a.marks;
    });
}

// 12. Exam Sprint: Detect Paper Pattern (Sections, Marks, Attempt N of M)
const DetectedSectionSchema = z.object({
  name: z.string().min(1),
  marksPerQuestion: z.number().finite().positive().max(100),
  totalGiven: z.number().int().positive().max(50),
  toAttempt: z.number().int().positive().max(50),
});

const DetectedPatternResponseSchema = z.object({
  detectedTotalMarks: z.number().finite().nonnegative().max(1000),
  sections: z.array(DetectedSectionSchema).min(1),
});

export async function detectPaperPattern(input: {
  paperText: string;
  language: LanguageCode;
}): Promise<{
  detectedTotalMarks: number;
  sections: Array<{
    name: string;
    marksPerQuestion: number;
    totalGiven: number;
    toAttempt: number;
  }>;
}> {
  const result = await runStructuredInteraction({
    systemInstruction: [
      'You are Studyverse Question Paper Pattern Analyzer.',
      'Inspect the provided past exam paper and extract its structural marking scheme as JSON.',
      'Identify every section or question group (e.g., "Q1", "Section A", "Section B", "Long Answers").',
      'For each section, extract:',
      '- `name`: concise section label',
      '- `marksPerQuestion`: numeric marks awarded for EACH question in that section',
      '- `totalGiven`: M, the total number of questions given/printed in that section',
      '- `toAttempt`: N, how many questions the student must attempt (e.g., "attempt any 5 out of 8" -> totalGiven: 8, toAttempt: 5; if all are compulsory -> toAttempt === totalGiven).',
      'If a paper gives "either/or" sub-questions worth the same marks, reflect the actual M given and N to attempt cleanly.',
      'Ensure `toAttempt <= totalGiven` for every section and compute `detectedTotalMarks` as the sum of `toAttempt * marksPerQuestion`.',
    ].join(' '),
    prompt: `Detect the paper pattern from this past question paper:\n\n${input.paperText.slice(0, 40000)}`,
    schema: {
      type: 'object',
      properties: {
        detectedTotalMarks: { type: 'number' },
        sections: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              marksPerQuestion: { type: 'number' },
              totalGiven: { type: 'integer' },
              toAttempt: { type: 'integer' },
            },
            required: ['name', 'marksPerQuestion', 'totalGiven', 'toAttempt'],
          },
        },
      },
      required: ['detectedTotalMarks', 'sections'],
    },
    validator: DetectedPatternResponseSchema,
    maxAttempts: 2,
  });

  const normalizedSections = result.sections.map((sec) => {
    const m = Math.max(1, Math.round(sec.totalGiven));
    const n = Math.max(1, Math.min(m, Math.round(sec.toAttempt)));
    const marks = Math.max(1, Math.round(sec.marksPerQuestion));
    return {
      name: sec.name.trim(),
      marksPerQuestion: marks,
      totalGiven: m,
      toAttempt: n,
    };
  });

  const computedTotal = normalizedSections.reduce(
    (sum, s) => sum + s.toAttempt * s.marksPerQuestion,
    0
  );

  return {
    detectedTotalMarks: computedTotal,
    sections: normalizedSections,
  };
}

// 13. Write-it-yourself: Multimodal Handwriting OCR
export async function extractHandwrittenText(input: {
  images: PracticeImagePayload[];
  language: LanguageCode;
}): Promise<{ text: string }> {
  const ai = getGeminiClient();

  const imageBlocks = input.images.map((img) => ({
    type: 'image' as const,
    mime_type: img.mimeType,
    data: img.data,
  }));

  const promptText = [
    'Transcribe ALL handwritten (and any printed) answer text from these page images in reading order.',
    'If there are multiple images, treat them as consecutive pages of the same student answer and join them cleanly with a blank line between pages.',
    'Rules:',
    '- Preserve the student\'s exact wording, spelling, definitions, equations, and bullet structure faithfully.',
    '- Do NOT fix grammar, do NOT expand ideas, and do NOT grade or comment.',
    '- If a word is truly illegible, mark it as [unclear].',
    '- If a simple diagram is drawn, briefly describe it in brackets like [Diagram: ...].',
    '- Return ONLY the transcribed text.',
  ].join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction:
        'You are an accurate handwriting transcription engine for student exam answers. Output only the literal transcribed text.',
      input: [
        ...imageBlocks,
        {
          type: 'text' as const,
          text: promptText,
        },
      ],
      store: false,
      generation_config: {
        thinking_level: 'low',
      },
    });

    const text = interaction.output_text?.trim() || '';
    if (!text) {
      throw Object.assign(
        new Error('We could not read any text from those photos. Please upload clearer photos or type your answer.'),
        { statusCode: 422 }
      );
    }
    return { text };
  } catch (err) {
    throw normalizeAiError(err);
  }
}

// 14. Write-it-yourself: Grade Student Answer Against Model Answer / Notes
const PracticePointSchema = z.object({
  point: z.string().min(1),
  sourceQuote: z.string(),
});

const AnswerGradeSchema = z.object({
  marksAwarded: z.number().finite().min(0),
  reason: z.string().min(1),
  coveredPoints: z.array(PracticePointSchema),
  missedPoints: z.array(PracticePointSchema),
  possibleMistakes: z.array(z.string()),
  presentationTips: z.array(z.string()),
  improvedAnswer: z.string().min(1),
});

export function suggestConfidenceFromPercentage(percentage: number): ExamAnswerConfidence {
  if (percentage > 70) return 'know';
  if (percentage >= 40) return 'shaky';
  return 'dont_know';
}

export async function gradeStudentAnswer(input: {
  question: string;
  marks: number;
  studentAnswer: string;
  modelAnswer?: string;
  notes?: string;
  language: LanguageCode;
}): Promise<AnswerGradeResult> {
  const safeMarks = Math.max(1, Math.min(100, Math.round(input.marks)));

  const presentationGuide =
    safeMarks <= 2
      ? 'For 1-2 marks: expect a sharp 2-line definition using key terms.'
      : safeMarks <= 5
      ? 'For 3-5 marks: expect a short intro, 4-5 clear bullet points, and one concrete example.'
      : 'For 8-10 marks: expect an intro, 4-6 headed sections, a simple diagram or comparison table where helpful, an example, and a short conclusion.';

  const referenceParts: string[] = [];
  if (input.modelAnswer && input.modelAnswer.trim().length > 0) {
    referenceParts.push(`MODEL ANSWER REFERENCE:\n${input.modelAnswer.trim().slice(0, 20000)}`);
  }
  if (input.notes && input.notes.trim().length > 0) {
    referenceParts.push(`STUDENT NOTES (source sentences for citations):\n${input.notes.trim().slice(0, 60000)}`);
  }

  const systemInstruction = [
    'You are Studyverse Answer Grader — a fair, constructive academic examiner.',
    `Grade the student's written answer out of ${safeMarks} marks using ONLY the provided reference (model answer and/or notes).`,
    'Scoring rules:',
    `- Award marksAwarded between 0 and ${safeMarks} (use increments of 0.5 or whole numbers).`,
    '- Give a crisp one-line `reason` explaining the mark.',
    '- In `coveredPoints`, list key points the student got right, each paired with a short verbatim `sourceQuote` from the notes/model answer.',
    '- In `missedPoints`, list important expected points the student omitted, each paired with a short verbatim `sourceQuote` from the notes/model answer.',
    '- In `possibleMistakes`, list factual errors, mix-ups, or vague/confusing statements (empty array if none).',
    `- In \`presentationTips\`, give 2-4 concrete exam-presentation tips for ${safeMarks} marks (headings, diagram, example, keywords). ${presentationGuide}`,
    '- In `improvedAnswer`, rewrite the student\'s OWN answer so it keeps their voice and correct points while filling the gaps and structuring it neatly for full marks.',
    'Do NOT invent facts not present in the reference notes/model answer.',
    languageInstruction(input.language),
  ].join(' ');

  const prompt = [
    `QUESTION (${safeMarks} marks):`,
    input.question,
    '',
    `STUDENT'S ANSWER:`,
    input.studentAnswer.trim().slice(0, 20000),
    '',
    referenceParts.join('\n\n'),
  ].join('\n');

  const result = await runStructuredInteraction({
    systemInstruction,
    prompt,
    schema: {
      type: 'object',
      properties: {
        marksAwarded: { type: 'number' },
        reason: { type: 'string' },
        coveredPoints: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              point: { type: 'string' },
              sourceQuote: { type: 'string' },
            },
            required: ['point', 'sourceQuote'],
          },
        },
        missedPoints: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              point: { type: 'string' },
              sourceQuote: { type: 'string' },
            },
            required: ['point', 'sourceQuote'],
          },
        },
        possibleMistakes: { type: 'array', items: { type: 'string' } },
        presentationTips: { type: 'array', items: { type: 'string' } },
        improvedAnswer: { type: 'string' },
      },
      required: [
        'marksAwarded',
        'reason',
        'coveredPoints',
        'missedPoints',
        'possibleMistakes',
        'presentationTips',
        'improvedAnswer',
      ],
    },
    validator: AnswerGradeSchema,
    maxAttempts: 2,
  });

  // Clamp and round marksAwarded to nearest 0.5
  const clampedMarks = Math.min(
    safeMarks,
    Math.max(0, Math.round(result.marksAwarded * 2) / 2)
  );
  const percentage = Math.round((clampedMarks / safeMarks) * 100);
  const suggestedStatus = suggestConfidenceFromPercentage(percentage);

  return {
    marksAwarded: clampedMarks,
    totalMarks: safeMarks,
    percentage,
    reason: result.reason.trim(),
    coveredPoints: result.coveredPoints
      .map((p) => ({ point: p.point.trim(), sourceQuote: p.sourceQuote.trim() }))
      .filter((p) => p.point.length > 0),
    missedPoints: result.missedPoints
      .map((p) => ({ point: p.point.trim(), sourceQuote: p.sourceQuote.trim() }))
      .filter((p) => p.point.length > 0),
    possibleMistakes: result.possibleMistakes.map((m) => m.trim()).filter(Boolean),
    presentationTips: result.presentationTips.map((t) => t.trim()).filter(Boolean),
    improvedAnswer: result.improvedAnswer.trim(),
    suggestedStatus,
    gradedAt: new Date().toISOString(),
  };
}

// 14. Topic / Section Extraction for Topic-Wise MCQs and PDF Structure Fallback
const TopicsResponseSchema = z.object({
  topics: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(2),
        description: z.string().min(2),
        approxPosition: z.number().min(0).max(100),
      })
    )
    .min(1),
});

export async function extractTopicsFromText(
  content: string,
  language: LanguageCode
): Promise<StudyTopicItem[]> {
  const result = await runStructuredInteraction({
    systemInstruction: `You are Studyverse Study Architect. Extract the logical topics/sections from the supplied academic material in reading order. Use existing headings where present; otherwise group by coherent theme. For each topic return a short unique id (t-1, t-2, ...), concise title (3-8 words), 1-line description of what it covers, and approxPosition (integer 0 to 95 estimating where the topic starts as a percentage of the full text). Aim for 2 to 10 distinct non-overlapping topics. ${languageInstruction(language)}`,
    prompt: `Extract the ordered list of topics/sections from the study material below.\n\nSTUDY MATERIAL:\n${content.slice(0, 75000)}`,
    schema: {
      type: 'object',
      properties: {
        topics: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              description: { type: 'string' },
              approxPosition: { type: 'integer' },
            },
            required: ['id', 'title', 'description', 'approxPosition'],
          },
        },
      },
      required: ['topics'],
    },
    validator: TopicsResponseSchema,
  });

  const sorted = [...result.topics].sort((a, b) => a.approxPosition - b.approxPosition);
  const totalLen = content.length;
  return sorted.slice(0, 12).map((t, idx) => {
    const pos = Math.max(0, Math.min(99, Math.round(t.approxPosition)));
    const nextPos = idx < sorted.length - 1
      ? Math.max(pos + 1, Math.min(100, Math.round(sorted[idx + 1].approxPosition)))
      : 100;
    const startChar = idx === 0 ? 0 : Math.floor((pos / 100) * totalLen);
    const endChar = idx === sorted.length - 1 ? totalLen : Math.floor((nextPos / 100) * totalLen);
    return {
      id: `topic-${idx + 1}`,
      title: t.title.trim(),
      description: t.description.trim(),
      approxPosition: pos,
      startChar,
      endChar: Math.max(startChar + 1, endChar),
    };
  });
}

// 11. Exam Chat Composer Helpers (Auto classification, Grounded Doubt Reply, Suggested Prompts)

const ClassifyExamInputSchema = z.object({
  mode: z.enum(['question', 'doubt']),
  reason: z.string().min(1),
});

export async function classifyExamInput(
  text: string,
  language: LanguageCode
): Promise<{ mode: 'question' | 'doubt'; reason: string }> {
  const result = await runStructuredInteraction({
    systemInstruction: `You classify student messages in an exam prep chat into exactly one of two modes:
- "question": an exam-style prompt expecting a structured marks-based answer (e.g., "Define...", "Explain...", "Differentiate X and Y", "Write a short note on...", "List advantages of...", "Compare...", "State and prove...").
- "doubt": a conversational follow-up, confusion, clarification, "why/how does this work?", "I didn't get...", "explain simply...", or quick factual check.
Return mode ("question" | "doubt") and a very short reason (<= 10 words) in ${LANGUAGE_LABELS[language]}.`,
    prompt: `Classify this student input:\n"${text.trim()}"`,
    schema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['question', 'doubt'] },
        reason: { type: 'string' },
      },
      required: ['mode', 'reason'],
    },
    validator: ClassifyExamInputSchema,
    maxAttempts: 1,
  });

  return {
    mode: result.mode,
    reason: result.reason.trim().slice(0, 120),
  };
}

const ExamDoubtReplySchema = z.object({
  answer: z.string().min(1),
  groundedInSource: z.boolean(),
  sources: z.array(
    z.object({
      quote: z.string().min(1),
      lineRef: z.string().min(1),
    })
  ),
});

function addLineNumbersForPrompt(raw: string): string {
  const lines = raw.split(/\r?\n/);
  const maxLines = 400;
  return lines
    .slice(0, maxLines)
    .map((line, i) => `[L${i + 1}] ${line}`)
    .join('\n')
    .slice(0, 55000);
}

export async function answerExamDoubt(input: {
  question: string;
  notes: string;
  language: LanguageCode;
  style?: 'exam' | 'simple';
  thread?: Array<{ role: 'user' | 'assistant'; text: string }>;
}): Promise<{
  answer: string;
  groundedInSource: boolean;
  sources: Array<{ quote: string; lineRef: string }>;
  language: LanguageCode;
}> {
  const style = input.style ?? 'exam';
  const numberedNotes = addLineNumbersForPrompt(input.notes);
  const toneGuide =
    style === 'simple'
      ? 'Use plain, everyday, friendly language and short sentences.'
      : 'Use concise, accurate academic exam terminology while staying brief and clear.';

  const threadText = (input.thread ?? [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.text}`)
    .join('\n');

  const result = await runStructuredInteraction({
    systemInstruction: `You are Studyverse Exam Doubt Tutor. Answer the student's doubt briefly (3-6 sentences or 3-5 short bullets) strictly grounded in the numbered study notes. ${toneGuide} If the notes do NOT cover the doubt, set groundedInSource to false and clearly say the attached notes do not cover it (do NOT invent facts outside the notes). When grounded, return 1-3 short exact quotes copied verbatim from the notes (without the [L#] prefix) paired with their lineRef (e.g. "Line 14" or "Lines 14-15") in sources. ${languageInstruction(input.language)}`,
    prompt: [
      threadText ? `RECENT CONVERSATION:\n${threadText}\n` : '',
      `STUDENT DOUBT: ${input.question.trim()}`,
      `\nNUMBERED STUDY NOTES:\n${numberedNotes}`,
    ]
      .filter(Boolean)
      .join('\n'),
    schema: {
      type: 'object',
      properties: {
        answer: { type: 'string' },
        groundedInSource: { type: 'boolean' },
        sources: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              quote: { type: 'string' },
              lineRef: { type: 'string' },
            },
            required: ['quote', 'lineRef'],
          },
        },
      },
      required: ['answer', 'groundedInSource', 'sources'],
    },
    validator: ExamDoubtReplySchema,
  });

  return {
    answer: result.answer.trim(),
    groundedInSource: result.groundedInSource,
    sources: result.sources
      .slice(0, 4)
      .map((s) => ({
        quote: s.quote.replace(/^\[L\d+\]\s*/, '').trim().slice(0, 220),
        lineRef: s.lineRef.trim().slice(0, 40),
      }))
      .filter((s) => s.quote.length > 0),
    language: input.language,
  };
}

const ExamSuggestionsSchema = z.object({
  prompts: z.array(z.string().min(4)).min(1).max(4),
});

export async function generateExamSuggestions(
  notes: string,
  language: LanguageCode
): Promise<string[]> {
  const result = await runStructuredInteraction({
    systemInstruction: `You suggest up to 4 short, high-yield exam study prompts based STRICTLY on the supplied notes. Mix exam questions (e.g. "Differentiate TCP and UDP", "Write short note on firewall") and quick doubts (e.g. "Why is handshake needed?"). Keep each prompt under 60 characters and strictly in ${LANGUAGE_LABELS[language]}.`,
    prompt: `Generate exactly 4 concise suggested prompts from these notes:\n\n${notes.slice(0, 12000)}`,
    schema: {
      type: 'object',
      properties: {
        prompts: { type: 'array', items: { type: 'string' } },
      },
      required: ['prompts'],
    },
    validator: ExamSuggestionsSchema,
    maxAttempts: 1,
  });

  return result.prompts
    .map((p) => p.trim())
    .filter((p) => p.length >= 4 && p.length <= 100)
    .slice(0, 4);
}


