import type {
  AnswerGradeResult,
  AnswerStyle,
  ExamAnswerData,
  ExamQuestionsResult,
  ExamSprintPlanRecord,
  FlashcardDeck,
  ImportantQuestionItem,
  LanguageCode,
  LineLensExplanation,
  MindMapData,
  PracticeImagePayload,
  QuizAttempt,
  QuizData,
  QuizDifficulty,
  RevisionRecommendation,
  SavedConcept,
  ServerHealth,
  StudySession,
  StudyTopicItem,
  SummaryData,
  TeachBackFeedback,
  UploadedDocumentMeta,
} from '../types/study';
import { getOrCreateAnonymousSessionId } from './storage';

function toFriendlyError(status: number, rawMessage: string | null): string {
  const msg = (rawMessage || '').trim();
  if (status === 429 || /quota|rate|resource_exhausted/i.test(msg)) {
    return 'The AI service is busy right now. Please wait a moment and tap Retry.';
  }
  if (status === 503 || /GEMINI_API_KEY|not configured|permission|invalid/i.test(msg)) {
    return 'The AI service is temporarily unavailable. You can still use the sample exam or tap Retry.';
  }
  if (status === 400 && msg && msg.length < 140 && !/json|zod|schema|stack/i.test(msg)) {
    return msg;
  }
  if (/malformed|json|validation|unexpected|fetch|network/i.test(msg)) {
    return 'We could not finish that request right now. Please tap Retry.';
  }
  if (status >= 500) {
    return 'The AI service ran into a temporary issue. Please tap Retry.';
  }
  return msg && msg.length < 140 ? msg : 'Something went wrong. Please tap Retry.';
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const anonId = getOrCreateAnonymousSessionId();
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  headers.set('x-anonymous-session-id', anonId);

  let response: Response;
  try {
    response = await fetch(url, { ...init, headers });
  } catch {
    throw new Error('Could not reach the server. Check your connection and tap Retry.');
  }

  let payload: Record<string, unknown> | null = null;
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const rawMsg = payload && typeof payload.error === 'string' ? payload.error : null;
    throw new Error(toFriendlyError(response.status, rawMsg));
  }
  return payload as T;
}

export const api = {
  getHealth: () => requestJson<ServerHealth>('/api/health'),

  generateSummary: async (content: string, language: LanguageCode): Promise<SummaryData> => {
    const res = await requestJson<{ summary: SummaryData }>('/api/ai/summary', {
      method: 'POST',
      body: JSON.stringify({ content, language }),
    });
    return res.summary;
  },

  generateQuiz: async (
    content: string,
    language: LanguageCode,
    difficulty: QuizDifficulty,
    questionCount: number,
    options?: { topicLabel?: string; allowSmallCount?: boolean }
  ): Promise<QuizData> => {
    const res = await requestJson<{ quiz: QuizData }>('/api/ai/quiz', {
      method: 'POST',
      body: JSON.stringify({
        content,
        language,
        difficulty,
        questionCount,
        topicLabel: options?.topicLabel,
        allowSmallCount: options?.allowSmallCount,
      }),
    });
    return res.quiz;
  },

  extractTopics: async (
    content: string,
    language: LanguageCode
  ): Promise<StudyTopicItem[]> => {
    const res = await requestJson<{ topics: StudyTopicItem[] }>('/api/ai/extract-topics', {
      method: 'POST',
      body: JSON.stringify({ content, language }),
    });
    return res.topics;
  },

  explainSentence: async (
    sentence: string,
    context: string,
    language: LanguageCode
  ): Promise<LineLensExplanation> => {
    const res = await requestJson<{ explanation: LineLensExplanation }>('/api/ai/linelens', {
      method: 'POST',
      body: JSON.stringify({ sentence, context, language }),
    });
    return res.explanation;
  },

  generateMindMap: async (content: string, language: LanguageCode): Promise<MindMapData> => {
    const res = await requestJson<{ mindMap: MindMapData }>('/api/ai/mindmap', {
      method: 'POST',
      body: JSON.stringify({ content, language }),
    });
    return res.mindMap;
  },

  evaluateTeachBack: async (
    concept: string,
    studentExplanation: string,
    content: string,
    language: LanguageCode
  ): Promise<TeachBackFeedback> => {
    const res = await requestJson<{ feedback: TeachBackFeedback }>('/api/ai/teachback', {
      method: 'POST',
      body: JSON.stringify({ concept, studentExplanation, content, language }),
    });
    return res.feedback;
  },

  generateFlashcards: async (
    content: string,
    language: LanguageCode,
    count: number
  ): Promise<FlashcardDeck> => {
    const res = await requestJson<{ deck: FlashcardDeck }>('/api/ai/flashcards', {
      method: 'POST',
      body: JSON.stringify({ content, language, count }),
    });
    return res.deck;
  },

  askMaterial: async (
    question: string,
    content: string,
    language: LanguageCode
  ): Promise<{
    answer: string;
    groundedInSource: boolean;
    relevantQuotes: string[];
    language: LanguageCode;
  }> => {
    return requestJson('/api/ai/ask', {
      method: 'POST',
      body: JSON.stringify({ question, content, language }),
    });
  },

  getRecommendations: async (
    missedTopics: string[],
    difficultConcepts: string[],
    materialExcerpt: string,
    language: LanguageCode
  ): Promise<RevisionRecommendation[]> => {
    const res = await requestJson<{ recommendations: RevisionRecommendation[] }>(
      '/api/ai/recommendations',
      {
        method: 'POST',
        body: JSON.stringify({ missedTopics, difficultConcepts, materialExcerpt, language }),
      }
    );
    return res.recommendations;
  },

  generateExamQuestions: async (payload: {
    subjectName: string;
    examDate: string;
    totalMarks: number;
    notes: string;
    syllabus: string;
    questionBank: string;
    pastPapers: Array<{ year: string; text: string }>;
    language: LanguageCode;
  }): Promise<ExamQuestionsResult> => {
    const res = await requestJson<{ result: ExamQuestionsResult }>(
      '/api/ai/exam-questions',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return res.result;
  },

  generateImportantQuestions: async (payload: {
    content: string;
    count: 5 | 8 | 10 | 15;
    marksMode: 'auto' | '2' | '5' | '10';
    language: LanguageCode;
  }): Promise<ImportantQuestionItem[]> => {
    const res = await requestJson<{ questions: ImportantQuestionItem[] }>(
      '/api/ai/important-questions',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return res.questions;
  },

  detectPaperPattern: async (
    paperText: string,
    language: LanguageCode
  ): Promise<{
    detectedTotalMarks: number;
    sections: Array<{
      name: string;
      marksPerQuestion: number;
      totalGiven: number;
      toAttempt: number;
    }>;
  }> => {
    const res = await requestJson<{
      pattern: {
        detectedTotalMarks: number;
        sections: Array<{
          name: string;
          marksPerQuestion: number;
          totalGiven: number;
          toAttempt: number;
        }>;
      };
    }>('/api/ai/paper-pattern', {
      method: 'POST',
      body: JSON.stringify({ paperText, language }),
    });
    return res.pattern;
  },

  generateExamAnswer: async (payload: {
    questionId: string;
    question: string;
    marks: number;
    notes: string;
    language: LanguageCode;
    style?: AnswerStyle;
    autoMarks?: boolean;
  }): Promise<ExamAnswerData> => {
    const res = await requestJson<{ answer: ExamAnswerData }>('/api/ai/exam-answer', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.answer;
  },

  readHandwriting: async (
    images: PracticeImagePayload[],
    language: LanguageCode
  ): Promise<string> => {
    const res = await requestJson<{ text: string }>('/api/ai/read-handwriting', {
      method: 'POST',
      body: JSON.stringify({ images, language }),
    });
    return res.text;
  },

  gradeAnswer: async (payload: {
    question: string;
    marks: number;
    studentAnswer: string;
    modelAnswer?: string;
    notes?: string;
    language: LanguageCode;
  }): Promise<AnswerGradeResult> => {
    const res = await requestJson<{ grade: AnswerGradeResult }>('/api/ai/grade-answer', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.grade;
  },

  classifyExamInput: async (
    text: string,
    language: LanguageCode
  ): Promise<{ mode: 'question' | 'doubt'; reason: string }> => {
    return requestJson('/api/ai/classify-exam-input', {
      method: 'POST',
      body: JSON.stringify({ text, language }),
    });
  },

  askExamDoubt: async (payload: {
    question: string;
    notes: string;
    language: LanguageCode;
    style?: AnswerStyle;
    thread?: Array<{ role: 'user' | 'assistant'; text: string }>;
  }): Promise<{
    answer: string;
    groundedInSource: boolean;
    sources: Array<{ quote: string; lineRef: string }>;
    language: LanguageCode;
  }> => {
    return requestJson('/api/ai/exam-doubt', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getExamSuggestions: async (
    notes: string,
    language: LanguageCode
  ): Promise<string[]> => {
    const res = await requestJson<{ prompts: string[] }>('/api/ai/exam-suggestions', {
      method: 'POST',
      body: JSON.stringify({ notes, language }),
    });
    return res.prompts;
  },

  // Optional Supabase cloud sync helpers (fail silently into local fallback)
  syncData: () =>
    requestJson<{
      configured: boolean;
      data: {
        sessions: StudySession[];
        concepts: SavedConcept[];
        quizAttempts: QuizAttempt[];
        examPlans?: ExamSprintPlanRecord[];
      } | null;
    }>('/api/data/sync'),

  listExamPlansCloud: () =>
    requestJson<{ configured: boolean; storage?: 'supabase' | 'file'; plans: ExamSprintPlanRecord[] }>(
      '/api/data/exam-plans'
    ),

  saveExamPlanCloud: (plan: ExamSprintPlanRecord) =>
    requestJson<{ configured: boolean; plan: ExamSprintPlanRecord | null }>('/api/data/exam-plans', {
      method: 'POST',
      body: JSON.stringify(plan),
    }).catch(() => ({ configured: false, plan: null })),

  deleteExamPlanCloud: (id: string) =>
    requestJson('/api/data/exam-plans/' + encodeURIComponent(id), { method: 'DELETE' }).catch(
      () => null
    ),

  saveSessionCloud: (session: StudySession) =>
    requestJson<{ configured: boolean; session: StudySession | null }>('/api/data/sessions', {
      method: 'POST',
      body: JSON.stringify(session),
    }).catch(() => ({ configured: false, session: null })),

  deleteSessionCloud: (id: string) =>
    requestJson('/api/data/sessions/' + encodeURIComponent(id), { method: 'DELETE' }).catch(() => null),

  saveConceptCloud: (concept: SavedConcept) =>
    requestJson('/api/data/concepts', {
      method: 'POST',
      body: JSON.stringify(concept),
    }).catch(() => null),

  updateConceptCloud: (
    id: string,
    updates: { isUnderstood?: boolean; isDifficult?: boolean; selectionCount?: number }
  ) =>
    requestJson('/api/data/concepts/' + encodeURIComponent(id), {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }).catch(() => null),

  deleteConceptCloud: (id: string) =>
    requestJson('/api/data/concepts/' + encodeURIComponent(id), { method: 'DELETE' }).catch(() => null),

  saveQuizAttemptCloud: (attempt: QuizAttempt) =>
    requestJson('/api/data/quiz-attempts', {
      method: 'POST',
      body: JSON.stringify(attempt),
    }).catch(() => null),

  saveDocumentCloud: (doc: UploadedDocumentMeta) =>
    requestJson('/api/data/documents', {
      method: 'POST',
      body: JSON.stringify(doc),
    }).catch(() => null),

  resetCloud: () =>
    requestJson('/api/data/reset', { method: 'DELETE' }).catch(() => null),
};
