import type {
  AnswerStyle,
  ExamAnswerConfidence,
  ExamAnswerData,
  LanguageCode,
} from '../types/study';

export type ExamChatMode = 'auto' | 'question' | 'doubt';
export type ExamChatResolvedMode = 'question' | 'doubt';
export type ExamMarksChoice = 'auto' | 2 | 5 | 10;

export interface ExamDoubtSourceRef {
  quote: string;
  lineRef: string;
}

export interface AttachedNotesSource {
  name: string;
  text: string;
  origin: 'plan' | 'learning' | 'file' | 'photo';
}

export interface ExamChatAnswerItem {
  id: string;
  kind: 'answer';
  question: string;
  marks: number;
  autoMarks: boolean;
  marksChoice: ExamMarksChoice;
  answer: ExamAnswerData | null;
  loading?: boolean;
  error?: string | null;
  confidence?: ExamAnswerConfidence;
  savedToPlan?: boolean;
  style: AnswerStyle;
  language: LanguageCode;
  detectedFromAuto?: boolean;
  createdAt: string;
}

export interface ExamChatDoubtItem {
  id: string;
  kind: 'doubt';
  question: string;
  reply: string;
  groundedInSource: boolean;
  sources: ExamDoubtSourceRef[];
  loading?: boolean;
  error?: string | null;
  language: LanguageCode;
  style: AnswerStyle;
  detectedFromAuto?: boolean;
  convertedAnswerId?: string | null;
  createdAt: string;
}

export type ExamChatItem = ExamChatAnswerItem | ExamChatDoubtItem;

const STORAGE_KEY = 'studyverse_exam_chat_threads_v1';

export function getChatThreadKey(planId: string | null | undefined): string {
  return planId ? `plan:${planId}` : 'general';
}

export function loadAllExamChatThreads(): Record<string, ExamChatItem[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ExamChatItem[]>;
    if (!parsed || typeof parsed !== 'object') return {};
    const cleaned: Record<string, ExamChatItem[]> = {};
    for (const [key, list] of Object.entries(parsed)) {
      if (Array.isArray(list)) {
        // Clear any interrupted loading flags after refresh
        cleaned[key] = list.map((item) => ({ ...item, loading: false }));
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

export function saveAllExamChatThreads(
  threads: Record<string, ExamChatItem[]>
): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(threads));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Deterministic fallback classifier used when Auto mode cannot reach the server
 * or as a quick sanity check.
 */
export function heuristicClassifyInput(text: string): {
  mode: ExamChatResolvedMode;
  reason: string;
} {
  const lower = text.trim().toLowerCase();
  const examPatterns = [
    /\b(define|explain|describe|discuss|elaborate|state|list|enumerate|outline|illustrate)\b/,
    /\b(differentiate|distinguish|compare|contrast|difference between)\b/,
    /\b(write (a )?(short )?note|short note on|essay on|notes on)\b/,
    /\b(advantages|disadvantages|merits|demerits|features|types|steps|phases|working of|architecture of|applications of)\b/,
    /\b(\d+\s*marks?|for\s*\d+\s*m)\b/,
  ];
  const doubtPatterns = [
    /^(why|how come|what does|wait|so does|is it true|can you|could you|please explain|i don't|i didn't|didn't understand|confused)/,
    /\?$/,
    /\b(in simple|simply|meaning of|what do you mean|clarify|still not clear|example of)\b/,
  ];

  const isExam = examPatterns.some((re) => re.test(lower));
  const isDoubt = doubtPatterns.some((re) => re.test(lower));

  if (isExam && !/^why\b|^how come\b/.test(lower)) {
    return { mode: 'question', reason: 'Looks like an exam prompt' };
  }
  if (isDoubt) {
    return { mode: 'doubt', reason: 'Looks like a quick doubt' };
  }
  if (lower.split(/\s+/).length >= 8) {
    return { mode: 'question', reason: 'Structured answer request' };
  }
  return { mode: 'doubt', reason: 'Conversational clarification' };
}

/**
 * Extracts up to 4 concise study prompts directly from the attached notes
 * so suggested chips work instantaneously and offline.
 */
export function buildFallbackSuggestions(notes: string): string[] {
  const clean = notes.trim();
  if (clean.length < 30) return [];

  const lines = clean
    .split(/\r?\n/)
    .map((l) => l.replace(/^[#*\-\d.)\s]+/, '').trim())
    .filter((l) => l.length >= 4 && l.length <= 60);

  const headings: string[] = [];
  for (const line of lines) {
    if (
      /^(unit|chapter|module|section)\s+\d+/i.test(line) ||
      (/^[A-Z]/.test(line) &&
        !line.endsWith('.') &&
        line.split(/\s+/).length <= 6 &&
        /[a-zA-Z]{3,}/.test(line))
    ) {
      const stripped = line.replace(/:$/, '').trim();
      if (
        stripped.length >= 4 &&
        !headings.some((h) => h.toLowerCase() === stripped.toLowerCase())
      ) {
        headings.push(stripped);
      }
    }
    if (headings.length >= 6) break;
  }

  // Fallback to capitalized noun phrases if no clear headings exist
  if (headings.length < 2) {
    const matches = clean.match(/\b([A-Z]{2,6}|[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/g) || [];
    const stop = new Set([
      'The', 'This', 'That', 'When', 'Where', 'What', 'Which', 'With', 'From',
      'Into', 'There', 'These', 'Those', 'Note', 'Example', 'Unit', 'Page', 'Slide',
    ]);
    for (const m of matches) {
      if (!stop.has(m) && !headings.some((h) => h.toLowerCase() === m.toLowerCase())) {
        headings.push(m);
      }
      if (headings.length >= 6) break;
    }
  }

  const prompts: string[] = [];
  if (headings.length >= 2) {
    prompts.push(`Differentiate ${headings[0]} and ${headings[1]}`);
  }
  if (headings[0]) {
    prompts.push(`Write short note on ${headings[0]}`);
  }
  if (headings[1]) {
    prompts.push(`Explain ${headings[1]} with an example`);
  }
  if (headings[2]) {
    prompts.push(`Why is ${headings[2]} important?`);
  } else if (headings[0]) {
    prompts.push(`Key points to remember on ${headings[0]}`);
  }

  return prompts.slice(0, 4);
}
