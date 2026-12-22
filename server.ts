import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';



import { z } from 'zod';
import {
  generateSummary,
  generateQuiz,
  explainSentenceLineLens,
  generateMindMap,
  evaluateTeachBack,
  generateFlashcards,
  askYourMaterial,
  generateRevisionRecommendations,
  generateExamQuestions,
  generateExamAnswer,
  generateImportantQuestions,
  detectPaperPattern,
  extractHandwrittenText,
  gradeStudentAnswer,
  extractTopicsFromText,
  classifyExamInput,
  answerExamDoubt,
  generateExamSuggestions,
} from './server/ai.js';
import { registerWorkspaceRoutes } from './server/workspaceRoutes.js';
import { getEnabledProviders } from './server/llm/providers.js';
import { aiRateLimit, dataRateLimit, sessionRateLimit } from './server/rateLimit.js';
import {
  ConceptPatchSchema,
  ConceptWriteSchema,
  DocumentMetaWriteSchema,
  ExamPlanWriteSchema,
  QuizAttemptWriteSchema,
  StudySessionWriteSchema,
} from './src/schemas/learning.js';
import type { StudySession, SavedConcept, QuizAttempt, UploadedDocumentMeta, ExamSprintPlanRecord } from './src/types/study.js';
import {
  isSupabaseConfigured,
  syncAllForSession,
  upsertStudySession,
  deleteStudySession,
  saveConceptRecord,
  updateConceptRecord,
  deleteConceptRecord,
  saveQuizAttemptRecord,
  saveDocumentMeta,
  upsertExamPlanRecord,
  deleteExamPlanRecord,
  listExamPlans,
  resetAllSessionData,
} from './server/supabase.js';
import {
  clearExamPlansForAnonFromFile,
  deleteExamPlanFromFile,
  listExamPlansForAnonFromFile,
  upsertExamPlanInFile,
} from './server/store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_CONTENT_LENGTH = 80000;
const MIN_CONTENT_LENGTH = 30;

export const app = express();
app.disable('x-powered-by');

// Tighter default body limit (2 MB). The handwriting OCR route accepts larger
// image payloads and gets its own explicit limit.
const defaultJson = express.json({ limit: '2mb' });
const imageJson = express.json({ limit: '30mb' });
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.path === '/api/ai/read-handwriting') return next();
  return defaultJson(req, res, next);
});

// JSON error responses for bad or oversized bodies.
app.use((err: Error & { type?: string; status?: number }, _req: Request, res: Response, next: NextFunction) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large.' });
  }
  if (err instanceof SyntaxError && err.status === 400) {
    return res.status(400).json({ error: 'Invalid JSON body.' });
  }
  return next(err);
});

// Abusive-traffic guards for expensive AI, session and data endpoints.
app.use('/api/ai', aiRateLimit);
app.use('/api/sessions', sessionRateLimit);
app.use('/api/data', dataRateLimit);

// Shared validation schemas
const LanguageSchema = z.enum(['en', 'hi', 'mr']).default('en');
const ContentSchema = z
  .string()
  .trim()
  .min(MIN_CONTENT_LENGTH, `Please provide at least ${MIN_CONTENT_LENGTH} characters of study material.`)
  .max(MAX_CONTENT_LENGTH, `Study material is too long (maximum ${MAX_CONTENT_LENGTH.toLocaleString()} characters). Please shorten or split it into smaller sections.`);

const AnonSessionSchema = z
  .string()
  .trim()
  .min(8)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/);

function getAnonId(req: Request, res: Response): string | null {
  const headerVal = req.headers['x-anonymous-session-id'];
  const parsed = AnonSessionSchema.safeParse(typeof headerVal === 'string' ? headerVal : '');
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid or missing anonymous session ID.' });
    return null;
  }
  return parsed.data;
}

function handleError(res: Response, err: unknown) {
  const e = err as { statusCode?: number; message?: string };
  const status = typeof e?.statusCode === 'number' && e.statusCode >= 400 && e.statusCode < 600 ? e.statusCode : 500;
  console.error('[STUDYVERSE API Error]', e?.message || err);
  res.status(status).json({
    error: e?.message || 'An unexpected server error occurred. Please try again.',
  });
}

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  const geminiKey = process.env.GEMINI_API_KEY;
  res.json({
    ok: true,
    geminiConfigured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
    // Provider names only. API keys never leave the server.
    llmProviders: getEnabledProviders(process.env),
    supabaseConfigured: isSupabaseConfigured(),
  });
});

// AI Routes
app.post('/api/ai/summary', async (req: Request, res: Response) => {
  try {
    const parsed = z.object({ content: ContentSchema, language: LanguageSchema }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input.' });
    }
    const summary = await generateSummary(parsed.data.content, parsed.data.language);
    res.json({ summary });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/quiz', async (req: Request, res: Response) => {
  try {
    const parsed = z
      .object({
        content: ContentSchema,
        language: LanguageSchema,
        difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']).default('mixed'),
        questionCount: z.number().int().min(1).max(15).default(5),
        topicLabel: z.string().trim().max(160).optional(),
        allowSmallCount: z.boolean().optional().default(false),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid quiz request.' });
    }
    const quiz = await generateQuiz(
      parsed.data.content,
      parsed.data.language,
      parsed.data.difficulty,
      parsed.data.questionCount,
      parsed.data.topicLabel,
      parsed.data.allowSmallCount
    );
    res.json({ quiz });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/extract-topics', async (req: Request, res: Response) => {
  try {
    const parsed = z
      .object({
        content: ContentSchema,
        language: LanguageSchema,
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid topic extraction request.' });
    }
    const topics = await extractTopicsFromText(parsed.data.content, parsed.data.language);
    res.json({ topics });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/linelens', async (req: Request, res: Response) => {
  try {
    const parsed = z
      .object({
        sentence: z.string().trim().min(5).max(1500),
        context: z.string().trim().min(10).max(MAX_CONTENT_LENGTH),
        language: LanguageSchema,
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please select a complete sentence.' });
    }
    const explanation = await explainSentenceLineLens(
      parsed.data.sentence,
      parsed.data.context,
      parsed.data.language
    );
    res.json({ explanation });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/mindmap', async (req: Request, res: Response) => {
  try {
    const parsed = z.object({ content: ContentSchema, language: LanguageSchema }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input.' });
    }
    const mindMap = await generateMindMap(parsed.data.content, parsed.data.language);
    res.json({ mindMap });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/teachback', async (req: Request, res: Response) => {
  try {
    const parsed = z
      .object({
        concept: z.string().trim().min(2).max(200),
        studentExplanation: z.string().trim().min(10, 'Write at least a short sentence explaining the concept.').max(6000),
        content: ContentSchema,
        language: LanguageSchema,
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid TeachBack request.' });
    }
    const feedback = await evaluateTeachBack(
      parsed.data.concept,
      parsed.data.studentExplanation,
      parsed.data.content,
      parsed.data.language
    );
    res.json({ feedback });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/flashcards', async (req: Request, res: Response) => {
  try {
    const parsed = z
      .object({
        content: ContentSchema,
        language: LanguageSchema,
        count: z.number().int().min(4).max(16).default(8),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid flashcard request.' });
    }
    const deck = await generateFlashcards(parsed.data.content, parsed.data.language, parsed.data.count);
    res.json({ deck });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/ask', async (req: Request, res: Response) => {
  try {
    const parsed = z
      .object({
        question: z.string().trim().min(3).max(1000),
        content: ContentSchema,
        language: LanguageSchema,
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please enter a valid question.' });
    }
    const result = await askYourMaterial(parsed.data.question, parsed.data.content, parsed.data.language);
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/recommendations', async (req: Request, res: Response) => {
  try {
    const parsed = z
      .object({
        missedTopics: z.array(z.string()).max(40).default([]),
        difficultConcepts: z.array(z.string()).max(40).default([]),
        materialExcerpt: z.string().max(MAX_CONTENT_LENGTH).default(''),
        language: LanguageSchema,
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid recommendation request.' });
    }
    const recommendations = await generateRevisionRecommendations(parsed.data, parsed.data.language);
    res.json({ recommendations });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/exam-questions', async (req: Request, res: Response) => {
  try {
    const OptionalSourceSchema = z
      .string()
      .max(MAX_CONTENT_LENGTH, `Each source is limited to ${MAX_CONTENT_LENGTH.toLocaleString()} characters.`)
      .default('');

    const PastPaperSchema = z.object({
      year: z.string().trim().max(24).default(''),
      text: z.string().max(MAX_CONTENT_LENGTH, `Each past paper is limited to ${MAX_CONTENT_LENGTH.toLocaleString()} characters.`),
    });

    const parsed = z
      .object({
        subjectName: z.string().trim().min(1, 'Please enter a subject name.').max(150),
        examDate: z.string().trim().max(32).default(''),
        totalMarks: z.number().finite().positive().max(1000).default(100),
        notes: z
          .string()
          .trim()
          .min(MIN_CONTENT_LENGTH, `Please provide at least ${MIN_CONTENT_LENGTH} characters in My Notes.`)
          .max(MAX_CONTENT_LENGTH, `My Notes is limited to ${MAX_CONTENT_LENGTH.toLocaleString()} characters.`),
        syllabus: OptionalSourceSchema,
        questionBank: OptionalSourceSchema,
        pastPapers: z.array(PastPaperSchema).max(12).default([]),
        language: LanguageSchema,
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid Exam Sprint request.',
      });
    }

    const result = await generateExamQuestions(parsed.data);
    res.json({ result });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/important-questions', async (req: Request, res: Response) => {
  try {
    const parsed = z
      .object({
        content: ContentSchema,
        count: z.union([z.literal(5), z.literal(8), z.literal(10), z.literal(15)]).default(8),
        marksMode: z.enum(['auto', '2', '5', '10']).default('auto'),
        language: LanguageSchema,
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid important questions request.',
      });
    }

    const questions = await generateImportantQuestions(parsed.data);
    res.json({ questions });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/paper-pattern', async (req: Request, res: Response) => {
  try {
    const parsed = z
      .object({
        paperText: z
          .string()
          .trim()
          .min(MIN_CONTENT_LENGTH, `Please provide at least ${MIN_CONTENT_LENGTH} characters of a past paper.`)
          .max(MAX_CONTENT_LENGTH, `Paper text is limited to ${MAX_CONTENT_LENGTH.toLocaleString()} characters.`),
        language: LanguageSchema,
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid paper pattern request.',
      });
    }

    const pattern = await detectPaperPattern(parsed.data);
    res.json({ pattern });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/exam-answer', async (req: Request, res: Response) => {
  try {
    const parsed = z
      .object({
        questionId: z.string().trim().min(1).max(80),
        question: z.string().trim().min(3, 'Question text is required.').max(2000),
        marks: z.number().finite().min(1).max(100),
        notes: ContentSchema,
        language: LanguageSchema,
        style: z.enum(['exam', 'simple']).optional().default('exam'),
        autoMarks: z.boolean().optional().default(false),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid exam answer request.',
      });
    }

    const answer = await generateExamAnswer(parsed.data);
    res.json({ answer });
  } catch (err) {
    handleError(res, err);
  }
});

const MAX_PRACTICE_IMAGES = 4;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB per image

app.post('/api/ai/read-handwriting', imageJson, async (req: Request, res: Response) => {
  try {
    const ImageSchema = z.object({
      mimeType: z.enum(['image/jpeg', 'image/png']),
      data: z
        .string()
        .trim()
        .min(20, 'Image data is empty.')
        .regex(/^[A-Za-z0-9+/=\s]+$/, 'Invalid image encoding.'),
    });

    const parsed = z
      .object({
        images: z
          .array(ImageSchema)
          .min(1, 'Please upload at least one photo.')
          .max(MAX_PRACTICE_IMAGES, `You can upload up to ${MAX_PRACTICE_IMAGES} images at a time.`),
        language: LanguageSchema,
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid handwriting image request.',
      });
    }

    const cleanedImages = parsed.data.images.map((img) => {
      const compact = img.data.replace(/\s+/g, '');
      const approxBytes = Math.ceil((compact.length * 3) / 4);
      if (approxBytes > MAX_IMAGE_BYTES) {
        throw Object.assign(new Error('Each image must be 5MB or smaller.'), { statusCode: 400 });
      }
      return { mimeType: img.mimeType, data: compact };
    });

    const result = await extractHandwrittenText({
      images: cleanedImages,
      language: parsed.data.language,
    });
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/grade-answer', async (req: Request, res: Response) => {
  try {
    const parsed = z
      .object({
        question: z.string().trim().min(3, 'Question text is required.').max(2000),
        marks: z.number().finite().min(1).max(100),
        studentAnswer: z
          .string()
          .trim()
          .min(5, 'Please write or confirm at least a short answer before grading.')
          .max(25000),
        modelAnswer: z.string().max(40000).optional().default(''),
        notes: z.string().max(MAX_CONTENT_LENGTH).optional().default(''),
        language: LanguageSchema,
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid grading request.',
      });
    }

    if (!parsed.data.modelAnswer.trim() && !parsed.data.notes.trim()) {
      return res.status(400).json({
        error: 'Reference notes or a model answer are required to grade your answer.',
      });
    }

    const grade = await gradeStudentAnswer(parsed.data);
    res.json({ grade });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/classify-exam-input', async (req: Request, res: Response) => {
  try {
    const parsed = z
      .object({
        text: z.string().trim().min(2, 'Enter a question or doubt first.').max(2000),
        language: LanguageSchema,
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input.' });
    }
    const result = await classifyExamInput(parsed.data.text, parsed.data.language);
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/exam-doubt', async (req: Request, res: Response) => {
  try {
    const parsed = z
      .object({
        question: z.string().trim().min(2, 'Type a doubt first.').max(2000),
        notes: ContentSchema,
        language: LanguageSchema,
        style: z.enum(['exam', 'simple']).optional().default('exam'),
        thread: z
          .array(
            z.object({
              role: z.enum(['user', 'assistant']),
              text: z.string().max(4000),
            })
          )
          .max(12)
          .optional()
          .default([]),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid doubt request.' });
    }
    const result = await answerExamDoubt(parsed.data);
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/ai/exam-suggestions', async (req: Request, res: Response) => {
  try {
    const parsed = z
      .object({
        notes: ContentSchema,
        language: LanguageSchema,
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid suggestions request.' });
    }
    const prompts = await generateExamSuggestions(parsed.data.notes, parsed.data.language);
    res.json({ prompts });
  } catch (err) {
    handleError(res, err);
  }
});

// Learning Curve workspace routes (in-memory store, scoped by anonymous ID)
registerWorkspaceRoutes(app, { getAnonId, handleError });

// Optional Supabase Persistence Routes
app.get('/api/data/sync', async (req: Request, res: Response) => {
  try {
    if (!isSupabaseConfigured()) {
      return res.json({ configured: false, data: null });
    }
    const anonId = getAnonId(req, res);
    if (!anonId) return;
    const data = await syncAllForSession(anonId);
    res.json({ configured: true, data });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/data/sessions', async (req: Request, res: Response) => {
  try {
    const anonId = getAnonId(req, res);
    if (!anonId) return;
    const parsed = StudySessionWriteSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid study session.' });
    }
    if (!isSupabaseConfigured()) return res.json({ configured: false, session: null });
    const now = new Date().toISOString();
    const session: StudySession = {
      id: parsed.data.id || '',
      anonymousSessionId: anonId,
      title: parsed.data.title,
      originalContent: parsed.data.originalContent,
      preferredLanguage: parsed.data.preferredLanguage,
      summaryData: (parsed.data.summaryData as StudySession['summaryData']) ?? null,
      mindMapData: (parsed.data.mindMapData as StudySession['mindMapData']) ?? null,
      isDemo: parsed.data.isDemo,
      sourceFileName: parsed.data.sourceFileName,
      createdAt: parsed.data.createdAt || now,
      updatedAt: parsed.data.updatedAt || now,
    };
    const saved = await upsertStudySession(anonId, session);
    res.json({ configured: true, session: saved });
  } catch (err) {
    handleError(res, err);
  }
});

app.delete('/api/data/sessions/:id', async (req: Request, res: Response) => {
  try {
    if (!isSupabaseConfigured()) return res.json({ configured: false });
    const anonId = getAnonId(req, res);
    if (!anonId) return;
    await deleteStudySession(anonId, String(req.params.id));
    res.json({ configured: true, ok: true });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/data/concepts', async (req: Request, res: Response) => {
  try {
    const anonId = getAnonId(req, res);
    if (!anonId) return;
    const parsed = ConceptWriteSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid concept.' });
    }
    if (!isSupabaseConfigured()) return res.json({ configured: false, concept: null });
    const now = new Date().toISOString();
    const concept: SavedConcept = {
      id: parsed.data.id || '',
      anonymousSessionId: anonId,
      studySessionId: parsed.data.studySessionId ?? null,
      originalSentence: parsed.data.originalSentence,
      explanation: parsed.data.explanation as SavedConcept['explanation'],
      topic: parsed.data.topic,
      language: parsed.data.language,
      isUnderstood: parsed.data.isUnderstood,
      isDifficult: parsed.data.isDifficult,
      selectionCount: parsed.data.selectionCount,
      createdAt: now,
    };
    const saved = await saveConceptRecord(anonId, concept);
    res.json({ configured: true, concept: saved });
  } catch (err) {
    handleError(res, err);
  }
});

app.patch('/api/data/concepts/:id', async (req: Request, res: Response) => {
  try {
    const anonId = getAnonId(req, res);
    if (!anonId) return;
    const parsed = ConceptPatchSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid concept update.' });
    }
    if (!isSupabaseConfigured()) return res.json({ configured: false, concept: null });
    const concept = await updateConceptRecord(anonId, String(req.params.id), parsed.data);
    res.json({ configured: true, concept });
  } catch (err) {
    handleError(res, err);
  }
});

app.delete('/api/data/concepts/:id', async (req: Request, res: Response) => {
  try {
    if (!isSupabaseConfigured()) return res.json({ configured: false });
    const anonId = getAnonId(req, res);
    if (!anonId) return;
    await deleteConceptRecord(anonId, String(req.params.id));
    res.json({ configured: true, ok: true });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/data/quiz-attempts', async (req: Request, res: Response) => {
  try {
    const anonId = getAnonId(req, res);
    if (!anonId) return;
    const parsed = QuizAttemptWriteSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid quiz attempt.' });
    }
    if (!isSupabaseConfigured()) return res.json({ configured: false, attempt: null });
    const attempt: QuizAttempt = {
      id: parsed.data.id || '',
      anonymousSessionId: anonId,
      studySessionId: parsed.data.studySessionId ?? null,
      topic: parsed.data.topic,
      difficulty: parsed.data.difficulty,
      language: parsed.data.language,
      quizData: parsed.data.quizData as QuizAttempt['quizData'],
      userAnswers: parsed.data.userAnswers,
      score: parsed.data.score,
      totalQuestions: parsed.data.totalQuestions,
      percentage: parsed.data.percentage,
      createdAt: new Date().toISOString(),
    };
    const saved = await saveQuizAttemptRecord(anonId, attempt);
    res.json({ configured: true, attempt: saved });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/data/documents', async (req: Request, res: Response) => {
  try {
    const anonId = getAnonId(req, res);
    if (!anonId) return;
    const parsed = DocumentMetaWriteSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid document metadata.' });
    }
    if (!isSupabaseConfigured()) return res.json({ configured: false });
    const doc: UploadedDocumentMeta = {
      id: '',
      anonymousSessionId: anonId,
      studySessionId: parsed.data.studySessionId ?? null,
      fileName: parsed.data.fileName,
      fileType: parsed.data.fileType,
      wordCount: parsed.data.wordCount,
      createdAt: new Date().toISOString(),
    };
    await saveDocumentMeta(anonId, doc);
    res.json({ configured: true, ok: true });
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/data/exam-plans', async (req: Request, res: Response) => {
  try {
    const anonId = getAnonId(req, res);
    if (!anonId) return;
    if (isSupabaseConfigured()) {
      try {
        const plans = await listExamPlans(anonId);
        return res.json({ configured: true, storage: 'supabase', plans });
      } catch (err) {
        console.warn(
          '[STUDYVERSE] Supabase exam plans load failed; falling back to data/exam-plans.json:',
          (err as Error)?.message || err
        );
      }
    }
    const plans = listExamPlansForAnonFromFile(anonId);
    res.json({ configured: true, storage: 'file', plans });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/data/exam-plans', async (req: Request, res: Response) => {
  try {
    const anonId = getAnonId(req, res);
    if (!anonId) return;
    const parsed = ExamPlanWriteSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid exam plan.' });
    }
    const now = new Date().toISOString();
    const payload: ExamSprintPlanRecord = {
      id: parsed.data.id || `plan-${Date.now()}`,
      anonymousSessionId: anonId,
      subjectName: parsed.data.subjectName,
      examDate: parsed.data.examDate,
      createdAt: parsed.data.createdAt || now,
      updatedAt: parsed.data.updatedAt || now,
      status: parsed.data.status,
      sources: parsed.data.sources,
      questions: (parsed.data.questions as ExamSprintPlanRecord['questions']) ?? null,
      answers: (parsed.data.answers as ExamSprintPlanRecord['answers']) || {},
      studyStatus: parsed.data.studyStatus as ExamSprintPlanRecord['studyStatus'],
      dailyPlan: (parsed.data.dailyPlan as ExamSprintPlanRecord['dailyPlan']) ?? null,
      paperPattern: (parsed.data.paperPattern as ExamSprintPlanRecord['paperPattern']) ?? null,
      sourceSessionId: parsed.data.sourceSessionId ?? null,
      sourceSessionTitle: parsed.data.sourceSessionTitle ?? null,
    };
    const savedLocal = upsertExamPlanInFile(anonId, payload);
    if (isSupabaseConfigured()) {
      try {
        const plan = await upsertExamPlanRecord(anonId, savedLocal);
        return res.json({ configured: true, storage: 'supabase', plan });
      } catch (err) {
        console.warn(
          '[STUDYVERSE] Supabase exam plan save failed; kept in data/exam-plans.json:',
          (err as Error)?.message || err
        );
      }
    }
    res.json({ configured: true, storage: 'file', plan: savedLocal });
  } catch (err) {
    handleError(res, err);
  }
});

app.delete('/api/data/exam-plans/:id', async (req: Request, res: Response) => {
  try {
    const anonId = getAnonId(req, res);
    if (!anonId) return;
    const id = String(req.params.id);
    deleteExamPlanFromFile(anonId, id);
    if (isSupabaseConfigured()) {
      try {
        await deleteExamPlanRecord(anonId, id);
        return res.json({ configured: true, storage: 'supabase', ok: true });
      } catch (err) {
        console.warn(
          '[STUDYVERSE] Supabase exam plan delete failed; removed locally:',
          (err as Error)?.message || err
        );
      }
    }
    res.json({ configured: true, storage: 'file', ok: true });
  } catch (err) {
    handleError(res, err);
  }
});

app.delete('/api/data/reset', async (req: Request, res: Response) => {
  try {
    const anonId = getAnonId(req, res);
    if (!anonId) return;
    clearExamPlansForAnonFromFile(anonId);
    if (!isSupabaseConfigured()) return res.json({ configured: false, ok: true });
    await resetAllSessionData(anonId);
    res.json({ configured: true, ok: true });
  } catch (err) {
    handleError(res, err);
  }
});

// JSON error fallback for /api/*
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

export async function startServer(): Promise<import('http').Server> {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT) || 3000;
  // Bind to loopback by default. Set HOST=0.0.0.0 only when you need external access
  // (for example inside a container), because anonymous IDs are the only access control.
  const host = process.env.HOST?.trim() || '127.0.0.1';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexFile = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexFile)) {
      throw new Error(
        'Production start failed: dist/index.html is missing. Run "npm run build" first, then start with NODE_ENV=production.'
      );
    }
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API endpoint not found.' });
      }
      return res.sendFile(indexFile);
    });
  }

  // Global error guard
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[Unhandled Server Error]', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  });

  const server = app.listen(port, host, () => {
    console.log(`Studyverse server listening on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
    if (host === '0.0.0.0') {
      console.warn('[Studyverse] HOST=0.0.0.0 exposes the server on all interfaces. There is no login; anonymous session IDs are the only access control.');
    }
  });
  return server;
  
}

const isMainModule =
  typeof process.argv[1] === 'string' && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  startServer().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
