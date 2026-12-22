import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { normalizeCodeBlock } from '../src/lib/codeCard.js';
import {
  doubtThreadKey,
  type BankItem,
  type CodeMeta,
  type DiagramSpec,
  type DocBlock,
  type DocSummary,
  type DocVersion,
  type DoubtMode,
  type DoubtThreadMessage,
  type FallbackReason,
  type McqQuestion,
  type QuizAttemptRecord,
  type RoadmapStep,
  type SourceMode,
  type TargetRef,
  type TopicCard,
  type TopicCode,
  type TopicTradeoffs,
  type WorkspaceSession,
} from '../src/types/workspace.js';
import { GEMINI_MODEL } from './model.js';
import { runStructuredInteraction } from './ai.js';
import type { RawBlock } from './workspaceBlocks.js';
import {
  clip,
  normalizeKey,
  shuffleWithSeed,
  rotateOptions,
  parseMarkdownToBlocks,
  reindex,
  isParagraphLike,
  blockPieces,
  assignAnchors,
  deriveRoadmap,
  flowDiagramFromRoadmap,
} from './workspaceBlocks.js';
import {
  SYSTEM_DESIGN_SEED,
  SYSTEM_DESIGN_DIAGRAMS,
  isSystemDesignDemo,
  inferTopicFromPrompt,
  genericTopicMarkdown,
  clozeMcqs,
  topicMcqFillers,
  buildInterviewItems,
  buildCompetitiveItems,
  ensureMcqCount,
  ensureBankCount,
} from './workspaceFallback.js';
import {
  DISCLAIMER_TEXT,
  LlmCoreSchema,
  LlmBankSchema,
  GENERATED_JSON_SCHEMA,
  CORE_JSON_SCHEMA,
  BANK_JSON_SCHEMA,
  type LlmCore,
  type LlmBank,
} from './workspacePrompts.js';

export { DISCLAIMER_TEXT } from './workspacePrompts.js';

const TEMPERATURE = 0.15;

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY;
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

export interface GeneratedDocument {
  isGreeting: boolean;
  disclaimer: string;
  title: string;
  track: string;
  rawSource: string;
  blocks: DocBlock[];
  roadmap: RoadmapStep[];
  diagrams: DiagramSpec[];
  mcqs: McqQuestion[];
  interview: BankItem[];
  competitive: BankItem[];
  summary?: DocSummary;
  extractionNotice?: string;
  sourceMode: SourceMode;
  fallbackReason?: FallbackReason;
}

function deriveFallbackSummary(
  blocks: DocBlock[],
  roadmap: RoadmapStep[],
  topic: string
): DocSummary {
  const topicBlocks = blocks.filter((b) => b.kind === 'topic' && b.topic);
  const points: string[] = [];
  const pushPoint = (raw: string) => {
    const clean = clip(raw.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim(), 220);
    if (clean.length >= 16 && !points.some((p) => p.toLowerCase() === clean.toLowerCase())) {
      points.push(clean);
    }
  };

  for (const b of topicBlocks) {
    if (points.length >= 7) break;
    const t = b.topic as TopicCard;
    const lead = t.intuition || t.mechanism.split(/\n+/)[0] || '';
    if (lead) pushPoint(`${t.title}: ${lead}`);
  }
  if (points.length < 5) {
    for (const r of roadmap) {
      if (points.length >= 6) break;
      pushPoint(`${r.title}${r.summary || r.detail ? `: ${r.summary || r.detail}` : ''}`);
    }
  }
  if (points.length < 5) {
    for (const b of blocks) {
      if (points.length >= 5) break;
      if (b.kind === 'paragraph' || b.kind === 'example' || b.kind === 'note') {
        pushPoint(b.text);
      }
    }
  }
  if (points.length === 0) {
    pushPoint(`Core concepts, mechanisms, and practical applications of ${topic}.`);
  }

  const keyTerms: DocSummary['keyTerms'] = [];
  const pushTerm = (termRaw: string, defRaw: string) => {
    const term = clip(termRaw.trim(), 60);
    const definition = clip(defRaw.trim(), 160);
    if (
      term.length >= 2 &&
      !keyTerms.some((k) => k.term.toLowerCase() === term.toLowerCase())
    ) {
      keyTerms.push({
        term,
        definition: definition || `Key concept covered in this ${topic} study document.`,
      });
    }
  };

  for (const b of topicBlocks) {
    if (keyTerms.length >= 6) break;
    const t = b.topic as TopicCard;
    const firstSentence =
      (t.intuition || t.mechanism).split(/(?<=[.!?])\s+/)[0] || t.intuition || '';
    pushTerm(t.title, firstSentence);
  }
  if (keyTerms.length < 4) {
    for (const r of roadmap) {
      if (keyTerms.length >= 6) break;
      pushTerm(r.title, r.summary || r.detail || `Stage ${r.step} in the ${topic} roadmap.`);
    }
  }

  return {
    points: points.slice(0, 7),
    keyTerms: keyTerms.slice(0, 6),
  };
}

function normalizeSummary(
  raw: DocSummary | undefined,
  blocks: DocBlock[],
  roadmap: RoadmapStep[],
  topic: string
): DocSummary {
  const fallback = deriveFallbackSummary(blocks, roadmap, topic);
  if (!raw) return fallback;

  const cleanPoints = (raw.points || [])
    .map((p) => clip(String(p || '').replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim(), 240))
    .filter((p) => p.length >= 8);
  const points = [...cleanPoints];
  for (const fp of fallback.points) {
    if (points.length >= 5) break;
    if (!points.some((p) => p.toLowerCase() === fp.toLowerCase())) points.push(fp);
  }

  const cleanTerms = (raw.keyTerms || [])
    .map((k) => ({
      term: clip(String(k?.term || '').trim(), 60),
      definition: clip(String(k?.definition || '').trim(), 180),
    }))
    .filter((k) => k.term.length >= 2 && k.definition.length >= 4);
  const keyTerms = [...cleanTerms];
  for (const ft of fallback.keyTerms) {
    if (keyTerms.length >= 4) break;
    if (!keyTerms.some((k) => k.term.toLowerCase() === ft.term.toLowerCase())) keyTerms.push(ft);
  }

  return {
    points: points.slice(0, 7),
    keyTerms: keyTerms.slice(0, 6),
  };
}

function inferMcqTopic(
  mcq: McqQuestion,
  blocks: DocBlock[],
  diagrams: DiagramSpec[],
  fallbackTopic: string
): string {
  if (mcq.topic && mcq.topic.trim()) return clip(mcq.topic.trim(), 48);
  const anchor = mcq.anchor?.trim().toUpperCase();
  if (anchor) {
    const matchedBlock = blocks.find((b) => b.anchor?.toUpperCase() === anchor);
    if (matchedBlock?.topic?.title) return clip(matchedBlock.topic.title, 48);
    if (matchedBlock?.kind === 'heading' && matchedBlock.text) return clip(matchedBlock.text, 48);
    const matchedDiagram = diagrams.find((d) => d.anchor?.toUpperCase() === anchor);
    if (matchedDiagram?.title) return clip(matchedDiagram.title, 48);
    if (matchedBlock) {
      const prevHeading = blocks
        .filter((b) => (b.kind === 'heading' || b.kind === 'topic') && b.line <= matchedBlock.line)
        .sort((a, b) => b.line - a.line)[0];
      if (prevHeading?.topic?.title) return clip(prevHeading.topic.title, 48);
      if (prevHeading?.text) return clip(prevHeading.text, 48);
    }
  }
  return clip(fallbackTopic || 'General', 48);
}

type PlacedDiagram = DiagramSpec & { afterHeading?: string };

function resolveDiagramPlacement(diagrams: PlacedDiagram[], blocks: DocBlock[]): DiagramSpec[] {
  const headings = blocks.filter((b) => b.kind === 'heading');
  return diagrams.map((d) => {
    const next = { ...d, nodes: d.nodes, edges: d.edges || [] } as DiagramSpec;
    if (d.afterBlockLine) {
      next.afterBlockLine = d.afterBlockLine;
    } else if (d.afterHeading) {
      const needle = d.afterHeading.toLowerCase();
      const match = headings.find((h) => h.text.toLowerCase().includes(needle));
      if (match) next.afterBlockLine = match.line;
    }
    return next;
  });
}

function assembleDoc(args: {
  title: string;
  track: string;
  rawSource: string;
  blocks: DocBlock[];
  roadmap?: Array<Partial<RoadmapStep> & { title: string }>;
  diagrams?: PlacedDiagram[];
  mcqs?: Array<Partial<McqQuestion> & { question: string; options: [string, string, string, string]; correctIndex: number; explanation: string; lineRef?: number }>;
  interview?: BankItem[];
  competitive?: BankItem[];
  summary?: DocSummary;
  extractionNotice?: string;
  topic?: string;
  sourceMode?: SourceMode;
  fallbackReason?: FallbackReason;
  isGreeting?: boolean;
  disclaimer?: string;
}): GeneratedDocument {
  let blocks = reindex(args.blocks);
  const topic = args.topic || args.track || args.title;
  const roadmap: RoadmapStep[] =
    args.roadmap && args.roadmap.length > 0
      ? args.roadmap.map((r, i) => {
          const summary = r.summary || r.detail || '';
          const step: RoadmapStep = { step: r.step ?? i + 1, title: r.title, detail: summary };
          if (summary) step.summary = summary;
          if (r.subtopics && r.subtopics.length > 0) step.subtopics = r.subtopics;
          return step;
        })
      : deriveRoadmap(blocks);

  let diagrams = resolveDiagramPlacement(args.diagrams || [], blocks).filter((d) => d.nodes.length >= 2);
  // Every document renders as topic cards, including local fallback documents.
  blocks = convertMarkdownBlocksToTopics(blocks, diagrams);
  if (diagrams.length === 0) {
    diagrams = [flowDiagramFromRoadmap(roadmap, `${topic}: study flow`)];
    const firstTopic = blocks.find((b) => b.kind === 'topic' && b.topic);
    if (firstTopic?.topic) firstTopic.topic.diagramIndex = 0;
  }
  assignAnchors(blocks, diagrams);

  const paragraphByLine = new Map<number, DocBlock>();
  blocks.forEach((b) => paragraphByLine.set(b.line, b));

  const providedMcqs: McqQuestion[] = (args.mcqs || []).map((m, i) => {
    let anchor: string | undefined = m.anchor;
    if (!anchor && typeof m.lineRef === 'number') {
      anchor = paragraphByLine.get(m.lineRef)?.anchor;
    }
    return {
      id: m.id || `mcq-${i + 1}`,
      question: m.question,
      options: m.options,
      correctIndex: m.correctIndex,
      explanation: m.explanation || 'Review the related paragraph in the document.',
      anchor,
      topic: m.topic?.trim() || undefined,
    };
  });
  const mcqs = ensureMcqCount(providedMcqs, blocks, topic, 10).map((m) => ({
    ...m,
    topic: inferMcqTopic(m, blocks, diagrams, topic),
  }));

  const interview = ensureBankCount(
    args.interview || [],
    buildInterviewItems(topic, blocks, 12),
    'iv',
    10
  );
  const competitive = ensureBankCount(
    args.competitive || [],
    buildCompetitiveItems(topic, blocks, 12),
    'cq',
    10
  );

  const summary = args.isGreeting
    ? undefined
    : normalizeSummary(args.summary, blocks, roadmap, topic);

  return {
    title: args.title,
    track: args.track,
    rawSource: args.rawSource,
    blocks,
    roadmap,
    diagrams,
    mcqs,
    interview,
    competitive,
    summary,
    extractionNotice: args.extractionNotice,
    sourceMode: args.sourceMode || 'fallback',
    fallbackReason: args.fallbackReason,
    isGreeting: args.isGreeting ?? false,
    disclaimer: args.disclaimer || DISCLAIMER_TEXT,
  };
}

const LOCAL_FALLBACK_NOTE =
  'Local fallback: the AI service was not available, so this study document was built from your request with local rules. Verify facts in a trusted source.';

const SYSTEM_DESIGN_FALLBACK_NOTE =
  'Fallback: the AI service was not available, so this is the built-in System Design example document. Set a working GEMINI_API_KEY or try again later. Verify facts in a trusted source.';

const GREETING_NOTE =
  'Greeting detected: this session has no lesson yet. Type a topic or upload a file to build one.';

const GREETING_WORDS = new Set([
  'hello', 'helo', 'hallo', 'hullo', 'hi', 'hii', 'hiii', 'hey', 'heyy', 'heya', 'hiya',
  'yo', 'howdy', 'greetings', 'greets', 'namaste', 'hola', 'sup', 'gm', 'gn',
  'thanks', 'thank you', 'thankyou', 'thx', 'ok', 'okay', 'cool', 'nice', 'test', 'testing',
  'how are you', 'how r u', 'whats up', 'what is up', 'good morning', 'good afternoon',
  'good evening',
]);

const GREETING_FILLERS = new Set([
  'there', 'everyone', 'all', 'team', 'friend', 'buddy', 'bot', 'assistant', 'sir', 'maam',
  'please', 'just', 'a', 'quick', 'question', 'again', 'so', 'much', 'very',
]);

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= a.length; i++) {
      const tmp = dp[i];
      dp[i] = Math.min(dp[i] + 1, dp[i - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[a.length];
}

function isGreetingTypo(word: string): boolean {
  if (word.length < 2 || word.length > 8) return false;
  return ['hello', 'hi', 'hey', 'hallo'].some((g) => editDistance(word, g) <= 1);
}

/** True for greetings and short chitchat, including common typos like "Helo". */
export function isGreetingInput(prompt: string): boolean {
  const key = normalizeKey(prompt);
  if (!key) return false;
  if (GREETING_WORDS.has(key)) return true;
  const words = key.split(' ');
  if (words.length > 4) return false;
  return words.every(
    (w) => GREETING_WORDS.has(w) || GREETING_FILLERS.has(w) || isGreetingTypo(w)
  );
}

function buildGreetingDoc(prompt: string): GeneratedDocument {
  // Short, natural reply. Never dump a long instructional banner.
  const original = prompt;
  const blocks = reindex([
    {
      kind: 'paragraph',
      text: 'Hi! What do you want to learn? Tell me a topic like "I want to learn DevOps", and I will build your roadmap.',
    },
  ]);
  assignAnchors(blocks, []);
  return {
    title: 'Hello',
    track: 'Greeting',
    isGreeting: true,
    disclaimer: DISCLAIMER_TEXT,
    rawSource: original,
    blocks,
    roadmap: [],
    diagrams: [],
    mcqs: [],
    interview: [],
    competitive: [],
    sourceMode: 'fallback',
    fallbackReason: 'greeting',
  };
}

const FALLBACK_REASON_TEXT: Record<Exclude<FallbackReason, 'greeting'>, string> = {
  missing_api_key: 'no working AI API key is set',
  invalid_api_key: 'the AI API key was rejected',
  rate_limited: 'the AI service rate limit was hit (429)',
  network_error: 'the AI service could not be reached (network error)',
  timeout: 'the AI request timed out',
  invalid_response: 'the AI reply was not valid JSON for the required schema',
  api_error: 'the AI service returned an error',
};

function fallbackNotice(reason: FallbackReason): string {
  if (reason === 'greeting') return GREETING_NOTE;
  return `Fallback (${reason}): ${FALLBACK_REASON_TEXT[reason]}. This study document was built by local rules, not by AI. Verify facts in a trusted source.`;
}

// ---------------------------------------------------------------------------
// Deterministic prompt/text builders
// ---------------------------------------------------------------------------

function buildOfflinePromptDoc(prompt: string): GeneratedDocument {
  const key = normalizeKey(prompt);
  if (isSystemDesignDemo(prompt, key)) {
    const blocks = parseMarkdownToBlocks(SYSTEM_DESIGN_SEED);
    return assembleDoc({
      title: 'System Design: From Requirements to Reliable Systems',
      track: 'System Design',
      topic: 'System Design',
      rawSource: prompt,
      blocks,
      diagrams: SYSTEM_DESIGN_DIAGRAMS,
      extractionNotice: SYSTEM_DESIGN_FALLBACK_NOTE,
      sourceMode: 'fallback',
    });
  }
  const topic = inferTopicFromPrompt(prompt) || 'Your Study Topic';
  const markdown = genericTopicMarkdown(topic);
  const blocks = parseMarkdownToBlocks(markdown);
  return assembleDoc({
    title: `${topic}: Study Roadmap`,
    track: topic,
    topic,
    rawSource: prompt,
    blocks,
    extractionNotice: LOCAL_FALLBACK_NOTE,
    sourceMode: 'fallback',
  });
}

function cleanTitleFromText(raw: string, sourceName?: string): string {
  const firstHeading = raw.split('\n').find((l) => /^#{1,3}\s+/.test(l.trim()));
  if (firstHeading) return clip(firstHeading.replace(/^#{1,3}\s+/, ''), 100);
  if (sourceName) return clip(sourceName.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' '), 100);
  const firstLine = raw.split('\n').map((l) => l.trim()).find(Boolean) || 'Study Session';
  return clip(firstLine, 80);
}

function buildOfflineTextDoc(
  text: string,
  sourceName: string | undefined,
  extractionNotice?: string
): GeneratedDocument {
  const rawSource = text.trim();
  let blocks = parseMarkdownToBlocks(rawSource);
  if (blocks.length === 0) {
    blocks = reindex([{ kind: 'paragraph', text: clip(rawSource, 600) }]);
  }
  // Plain text without headings: promote short standalone lines to sub-headings so the
  // roadmap follows the document structure.
  if (!blocks.some((b) => b.kind === 'heading')) {
    const promoted = blocks.map((b) => {
      if (b.kind === 'paragraph' && b.text.length <= 60 && !/[.!?]$/.test(b.text) && b.text.split(/\s+/).length <= 9) {
        return { ...b, kind: 'heading' as const, level: 2 };
      }
      return b;
    });
    blocks = reindex(promoted);
  }
  const title = cleanTitleFromText(rawSource, sourceName);
  const topic = clip(title, 60);
  return assembleDoc({
    title,
    track: topic,
    topic,
    rawSource,
    blocks,
    extractionNotice,
  });
}

// ---------------------------------------------------------------------------
// Prompt cache (common queries stay fast and stable)
// ---------------------------------------------------------------------------

const promptCache = new Map<string, GeneratedDocument>();
const MAX_PROMPT_CACHE = 40;

function cacheGet(key: string): GeneratedDocument | null {
  const hit = promptCache.get(key);
  return hit ? (structuredClone(hit) as GeneratedDocument) : null;
}

function cacheSet(key: string, doc: GeneratedDocument): void {
  if (promptCache.size >= MAX_PROMPT_CACHE) {
    const first = promptCache.keys().next().value;
    if (first !== undefined) promptCache.delete(first);
  }
  promptCache.set(key, structuredClone(doc) as GeneratedDocument);
}

// ---------------------------------------------------------------------------
// Gemini helpers (strict JSON schema, low temperature, always falls back)
// ---------------------------------------------------------------------------

function getGeminiClient(): GoogleGenAI | null {
  if (!isGeminiConfigured()) return null;
  try {
    return new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY as string,
      httpOptions: { headers: { 'User-Agent': 'studyverse' } },
    });
  } catch {
    return null;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Gemini request timed out.')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function safeJsonParse(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) return JSON.parse(candidate.slice(start, end + 1));
    throw new Error('Malformed JSON from model.');
  }
}

interface LiveFailure {
  reason: FallbackReason;
  detail: string;
}

type CallResult<T> = { data: T; failure?: undefined } | { data: null; failure: LiveFailure };

type LiveDocumentResult =
  | { doc: GeneratedDocument; failure?: undefined }
  | { doc: null; failure: LiveFailure };

function errorFields(err: unknown): Record<string, unknown> {
  if (!err || typeof err !== 'object') return { message: String(err) };
  const e = err as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of ['name', 'message', 'status', 'code', 'statusText']) {
    if (e[key] !== undefined) out[key] = e[key];
  }
  for (const container of [e.error, e.response, e.httpMeta]) {
    if (container && typeof container === 'object') {
      const nested = container as Record<string, unknown>;
      for (const key of ['code', 'message', 'status', 'statusText']) {
        if (nested[key] !== undefined) out[`nested.${key}`] = nested[key];
      }
    }
  }
  return out;
}

function classifyLiveError(err: unknown): LiveFailure {
  const fields = errorFields(err);
  const message = String((err as Error)?.message || fields.message || 'Unknown error');
  const searchable = `${message} ${JSON.stringify(fields)}`.toLowerCase();
  const statusRaw = (err as { status?: unknown; code?: unknown })?.status ?? (err as { code?: unknown })?.code;
  const status = typeof statusRaw === 'number' ? statusRaw : Number(statusRaw) || undefined;

  let reason: FallbackReason;
  if (message.includes('timed out')) reason = 'timeout';
  else if (status === 429 || /\b429\b|rate.?limit|resource_exhausted|too many requests|quota/.test(searchable))
    reason = 'rate_limited';
  else if (/api_key_invalid|invalid api key|api key not valid|permission_denied|unauthorized|unauthenticated|\b401\b|\b403\b/.test(searchable))
    reason = 'invalid_api_key';
  else if (/fetch failed|network|enotfound|econnrefused|econnreset|etimedout|eai_again|socket|getaddrinfo|und_err/.test(searchable))
    reason = 'network_error';
  else reason = 'api_error';

  return {
    reason,
    detail: `status=${status ?? 'n/a'} fields=${JSON.stringify(fields)}`,
  };
}

async function geminiCall<T>(
  schema: z.ZodType<T>,
  jsonSchema: typeof CORE_JSON_SCHEMA | typeof BANK_JSON_SCHEMA,
  systemInstruction: string,
  prompt: string,
  maxOutputTokens: number,
  label: string
): Promise<CallResult<T>> {
  try {
    // Uses the shared fallback chain (gemini -> groq -> ...), with one repair
    // retry and strict Zod validation handled inside the router.
    const data = await runStructuredInteraction<T>({
      systemInstruction,
      prompt,
      schema: jsonSchema as unknown as Record<string, unknown>,
      validator: schema,
      maxTokens: maxOutputTokens,
      temperature: TEMPERATURE,
    });
    return { data };
  } catch (err) {
    const status =
      (err as { statusCode?: number; status?: number })?.statusCode ??
      (err as { status?: number })?.status;
    const message = String((err as Error)?.message || err);
    let reason: FallbackReason = 'api_error';
    if (/no ai provider/i.test(message)) reason = 'missing_api_key';
    else if (status === 429 || /quota|rate limit/i.test(message)) reason = 'rate_limited';
    else if (status === 401 || status === 403 || /authentication failed|api key/i.test(message))
      reason = 'invalid_api_key';
    else if (/timed out|timeout/i.test(message)) reason = 'timeout';
    else if (/fetch failed|network|econn|enotfound|socket|getaddrinfo/i.test(message))
      reason = 'network_error';
    else if (/json|schema|validation|all configured ai providers failed/i.test(message))
      reason = 'invalid_response';
    const failure: LiveFailure = {
      reason,
      detail: `status=${status ?? 'n/a'} message=${message.slice(0, 200)}`,
    };
    console.warn(`[Studyverse] AI ${label} failed: reason=${failure.reason} ${failure.detail}`);
    return { data: null, failure };
  }
}

const CORE_PROMPT_SYSTEM =
  'You are an expert curriculum designer for students. Build a complete, accurate, textbook-grade study document from the request. Never write a short summary or filler for the main lesson. First decide if the request is only a greeting or chitchat. For a greeting, set isGreeting true and return empty summary, roadmap, blocks, and diagrams; do not invent a subject name. For a real topic, set isGreeting false and infer the subject track from the request; do not force a fixed syllabus. Include a top-level summary object with 5-7 concise bullet points summarizing the core ideas and 4-6 keyTerms (each with term and a short one-sentence definition). Roadmap comes first: 6-10 concrete stages, each with stage, title, summary, and subtopics. Every paragraph block needs heading, content, intuition, failureStory, tradeoffs (use, avoid, failureMode), workedExample, and pitfalls. Content must cover: intuition and formal definition, step-by-step mechanism, a concrete worked example with numbers, edge cases and failure modes, and a key exam or interview takeaway. When the subject involves code or algorithms, add complete runnable code blocks with language, code, input, output, and complexity (time and space). Add Mermaid diagrams (type "diagram", id D-1, D-2, ...) with title, mermaid source, and caption, tied to real components in the lesson. Set disclaimer to exactly "AI-generated study aid; verify critical details and may contain errors." Use simple, short sentences. Return strict JSON that matches the schema.';

const CORE_TEXT_SYSTEM =
  'You are an expert study editor. Turn raw study material into a clean, deep, textbook-grade study document. Stay strictly grounded in the supplied material; label any extra context you add for completeness. Set isGreeting to false. Infer the subject track from the material. Include a top-level summary object strictly grounded in the source with 5-7 concise bullet points and 4-6 keyTerms (each with term and a short one-sentence definition). Roadmap comes first: 6-10 concrete stages with stage, title, summary, and subtopics. Every paragraph block needs heading, content, intuition, failureStory, tradeoffs (use, avoid, failureMode), workedExample, and pitfalls. Content must cover: intuition and formal definition, step-by-step mechanism, a concrete worked example with numbers, edge cases and failure modes, and a key exam or interview takeaway. Add complete runnable code blocks with language, code, input, output, and complexity when the material has code or algorithms. Add Mermaid diagrams (type "diagram", id D-1, D-2, ...) with title, mermaid source, and caption, tied to real components in the lesson. Set disclaimer to exactly "AI-generated study aid; verify critical details and may contain errors." Use simple, short sentences. Return strict JSON matching the schema.';

const CORE_REVISE_SYSTEM =
  'You are an expert study editor. Apply the requested revision to the study document. Keep the same subject track. Keep facts accurate. Use simple, short sentences. Return the full updated document with strict JSON matching the schema: isGreeting false, track, title, disclaimer, summary (5-7 concise points and 4-6 keyTerms with term and short definition), roadmap (6-10 stages), blocks, and diagrams. Keep the deep notes pattern: every paragraph block has heading, content, intuition, failureStory, tradeoffs (use, avoid, failureMode), workedExample, and pitfalls, and covers intuition, mechanism, a worked example with numbers, edge cases, and a takeaway. Return Mermaid diagrams tied to real components.';

const BANK_SYSTEM =
  'You are an expert examiner and technical interviewer. Using only the tagged paragraphs (P-*) and diagrams (D-*) from the supplied study document, create at least 10 mcqs (id, question, 4 options, correctIndex 0-3, explanation, anchorId, topic), at least 10 interviewQuestions (id, question, keyPoints, followUp, anchorId), and at least 10 competitiveQuestions (id, prompt, constraints, hint, approach, anchorId). Every item must set "anchorId" to one exact P-* or D-* ID from the list. Every MCQ must also set "topic" to a short, consistent topic label (2-4 words) matching the section/topic card it tests so questions group cleanly by topic. Base every question and answer on the tagged content. Use simple, short sentences. Return strict JSON matching the schema. Never claim outputs are error-free.';

function anchorsContext(blocks: DocBlock[], diagrams: DiagramSpec[]): string {
  const lines: string[] = [];
  for (const b of blocks.filter(isParagraphLike)) {
    lines.push(`${b.anchor}: ${clip(b.text, 220)}`);
  }
  for (const d of diagrams) {
    lines.push(`${d.anchor}: Diagram "${d.title}" (${d.type})`);
  }
  return lines.join('\n').slice(0, 14000);
}

function parseMermaidDiagram(source: string): {
  type: DiagramSpec['type'];
  nodes: DiagramSpec['nodes'];
  edges: DiagramSpec['edges'];
} {
  const nodes = new Map<string, DiagramSpec['nodes'][number]>();
  const edges: DiagramSpec['edges'] = [];
  const register = (id: string, label?: string): string => {
    const cleanId = id.trim();
    const cleanLabel = (label || '')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/["'{}]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const existing = nodes.get(cleanId);
    if (!existing) {
      nodes.set(cleanId, { id: cleanId, label: clip(cleanLabel || cleanId, 40) });
    } else if (cleanLabel) {
      existing.label = clip(cleanLabel, 40);
    }
    return cleanId;
  };
  const nodeRe = /([A-Za-z_][\w-]*)\s*(?:\[([^\]]*)\]|\(([^)]*)\)|\{([^}]*)\})?/g;
  const arrowRe = /\s*(-->|---|-\.->|==>)\s*(?:\|([^|]*)\|)?/;
  for (const rawLine of source.split(/\n+/)) {
    const line = rawLine.trim();
    if (!line || /^(graph|flowchart|%%|subgraph|end\b|classDef|class\s|style\s|linkStyle|click)/i.test(line)) {
      continue;
    }
    const parts = line.split(arrowRe);
    let prev: string | null = null;
    let edgeLabel: string | undefined;
    for (let i = 0; i < parts.length; i += 1) {
      const slot = i % 3;
      if (slot === 0) {
        const segment = parts[i].trim();
        if (!segment) continue;
        const refs: Array<{ id: string; label?: string }> = [];
        nodeRe.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = nodeRe.exec(segment))) {
          if (!m[0].trim()) continue;
          refs.push({ id: m[1], label: m[2] ?? m[3] ?? m[4] ?? undefined });
        }
        if (refs.length === 0) continue;
        const first = register(refs[0].id, refs[0].label);
        if (prev) {
          edges.push(edgeLabel ? { from: prev, to: first, label: edgeLabel } : { from: prev, to: first });
        }
        for (let r = 1; r < refs.length; r += 1) {
          const next = register(refs[r].id, refs[r].label);
          edges.push({ from: first, to: next });
        }
        prev = register(refs[refs.length - 1].id, refs[refs.length - 1].label);
        edgeLabel = undefined;
      } else if (slot === 2) {
        const label = parts[i]?.trim();
        if (label) edgeLabel = label;
      }
    }
  }
  const nodeList = Array.from(nodes.values());
  const firstId = nodeList[0]?.id;
  const type: DiagramSpec['type'] =
    firstId !== undefined && edges.some((e) => e.to === firstId && e.from !== firstId)
      ? 'cycle'
      : 'flow';
  return { type, nodes: nodeList, edges };
}

function placeDiagramNearHeading(diagram: DiagramSpec, blocks: DocBlock[]): void {
  const headings = blocks.filter((b) => b.kind === 'heading' && (b.level || 2) >= 2);
  const haystack = `${diagram.title} ${diagram.nodes.map((n) => n.label).join(' ')}`.toLowerCase();
  let best: DocBlock | undefined;
  let bestScore = 0;
  for (const h of headings) {
    const tokens = h.text.toLowerCase().split(/\W+/).filter((w) => w.length >= 4);
    const score = tokens.filter((t) => haystack.includes(t)).length;
    if (score >= 2 && score > bestScore) {
      best = h;
      bestScore = score;
    }
  }
  if (best) diagram.afterBlockLine = best.line;
}

const FAILURE_WORDS_RE =
  /fail|breaks?|wrong|stale|outage|crash|error|slow|down|bug|risk|mistake|pitfall|lost|leak|overload|deadlock|timeout|duplicate/i;

function cleanInline(text?: string): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function shortSummary(text: string, max = 220): string {
  const clean = cleanInline(text);
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return end > 60 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
}

function pickFailureText(texts: string[]): string {
  return texts.find((t) => FAILURE_WORDS_RE.test(t)) || '';
}

function buildTopicTradeoffs(args: {
  use?: string;
  avoid?: string;
  failureMode?: string;
  intuition: string;
  failureStory: string;
  pitfalls: string[];
}): TopicTradeoffs {
  const use =
    cleanInline(args.use) ||
    shortSummary(args.intuition, 200) ||
    'Use it where the idea fits the problem in this lesson.';
  const avoid =
    cleanInline(args.avoid) ||
    (args.pitfalls.length > 0
      ? args.pitfalls.join(' ')
      : 'Avoid it when the assumptions in this lesson do not hold.');
  const failureMode =
    cleanInline(args.failureMode) ||
    shortSummary(args.failureStory, 220) ||
    'The result is wrong or slow when the input or the assumption changes.';
  return { use, avoid, failureMode };
}

function topicText(topic: TopicCard): string {
  return [
    topic.intuition,
    topic.mechanism,
    topic.failureStory,
    topic.workedExample || '',
    ...(topic.pitfalls || []),
  ]
    .filter(Boolean)
    .join('\n');
}

function topicTokens(topic: TopicCard): string[] {
  return `${topic.title} ${topic.intuition} ${topic.mechanism}`
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length >= 4);
}

function coreToParts(core: LlmCore): { blocks: DocBlock[]; diagrams: DiagramSpec[] } {
  const raw: RawBlock[] = [];
  let lastTopic: TopicCard | null = null;

  for (const b of core.blocks) {
    if (b.type === 'paragraph') {
      const paragraphs = b.content
        .split(/\n+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const contentParagraphs = paragraphs.length > 0 ? paragraphs : [b.content.trim()].filter(Boolean);
      const pitfalls = b.pitfalls.map((p) => p.trim()).filter(Boolean);
      const intuition =
        cleanInline(b.intuition) || shortSummary(contentParagraphs[0] || b.content, 320);
      const failureStory = cleanInline(b.failureStory) || pickFailureText(contentParagraphs) || '';
      const topic: TopicCard = {
        title: cleanInline(b.heading) || 'Untitled topic',
        intuition,
        mechanism: contentParagraphs.join('\n'),
        failureStory,
        workedExample: cleanInline(b.workedExample) || undefined,
        pitfalls: pitfalls.length > 0 ? pitfalls : undefined,
        tradeoffs: buildTopicTradeoffs({
          use: b.tradeoffs?.use,
          avoid: b.tradeoffs?.avoid,
          failureMode: b.tradeoffs?.failureMode,
          intuition,
          failureStory,
          pitfalls,
        }),
      };
      lastTopic = topic;
      raw.push({ kind: 'topic', text: topicText(topic), topic });
    } else {
      const norm = normalizeCodeBlock({
        language: b.language,
        code: b.code,
        input: b.input,
        output: b.output,
        complexity: b.complexity,
      });
      const codeCard: TopicCode = {
        language: norm.language,
        code: norm.code,
        input: norm.input || undefined,
        output: norm.output || undefined,
        complexity: norm.complexity || undefined,
      };
      if (lastTopic) {
        // Code stays inline inside the topic card it belongs to.
        if (!lastTopic.code) lastTopic.code = codeCard;
        lastTopic = null;
      } else {
        raw.push({
          kind: 'code',
          text: norm.code,
          lang: norm.language,
          meta: {
            input: norm.input || undefined,
            output: norm.output || undefined,
            complexity: norm.complexity || undefined,
          },
        });
      }
    }
  }

  const blocks = reindex(raw);

  const diagrams: DiagramSpec[] = [];
  for (const d of core.diagrams) {
    const parsed = parseMermaidDiagram(d.mermaid);
    if (parsed.nodes.length < 2) continue;
    const spec: DiagramSpec = {
      type: parsed.type,
      title: clip(d.title, 80),
      nodes: parsed.nodes,
      edges: parsed.edges,
      mermaid: d.mermaid.trim(),
      caption: d.caption.trim() || undefined,
    };
    placeDiagramNearHeading(spec, blocks);
    diagrams.push(spec);
  }

  // Attach each parsed diagram to the topic card whose words match its title and nodes.
  const topics = blocks.filter((b) => b.kind === 'topic' && b.topic);
  diagrams.forEach((diagram, di) => {
    const haystack = `${diagram.title} ${diagram.nodes.map((n) => n.label).join(' ')}`.toLowerCase();
    let best: DocBlock | undefined;
    let bestScore = 0;
    for (const t of topics) {
      const score = topicTokens(t.topic as TopicCard).filter((w) => haystack.includes(w)).length;
      if (score > bestScore) {
        best = t;
        bestScore = score;
      }
    }
    const target =
      (best && bestScore > 0 ? best : undefined) ||
      topics.find((t) => (t.topic as TopicCard).diagramIndex === undefined) ||
      topics[0];
    if (target && target.topic && target.topic.diagramIndex === undefined) {
      target.topic.diagramIndex = di;
      delete diagram.afterBlockLine;
    }
  });

  return { blocks, diagrams };
}

const LIST_MARKER_RE = /^(?:[-*•]|Pitfall:|\d+[.)])\s*/i;

function stripListMarker(text: string): string {
  return text.replace(LIST_MARKER_RE, '').trim();
}

/** Turns plain markdown sections into topic cards, so fallback documents use the same card layout. */
function convertMarkdownBlocksToTopics(blocks: DocBlock[], diagrams: DiagramSpec[]): DocBlock[] {
  if (blocks.some((b) => b.kind === 'topic')) return blocks;

  interface Group {
    title: string;
    headingLine: number;
    items: DocBlock[];
  }
  const groups: Group[] = [];
  const notes: DocBlock[] = [];
  let current: Group | null = null;
  for (const b of blocks) {
    if (b.kind === 'note') {
      notes.push(b);
      continue;
    }
    if (b.kind === 'heading') {
      current = {
        title: b.text.replace(/^\d+[.)]\s*/, '').trim(),
        headingLine: b.line,
        items: [],
      };
      groups.push(current);
      continue;
    }
    if (!current) {
      current = { title: 'Overview', headingLine: 0, items: [] };
      groups.push(current);
    }
    current.items.push(b);
  }

  const raw: RawBlock[] = [];
  groups.forEach((group, gi) => {
    if (group.items.length === 0) return;
    const nextStart = groups[gi + 1]?.headingLine ?? Number.MAX_SAFE_INTEGER;
    const paragraphs = group.items.filter((b) => b.kind === 'paragraph' || b.kind === 'example');
    const examples = group.items.filter((b) => b.kind === 'example');
    const lists = group.items.filter((b) => b.kind === 'list');
    const codeBlock = group.items.find((b) => b.kind === 'code');
    const texts = paragraphs.map((p) => p.text);
    const intuition = texts[0] || '';
    const failureStory = pickFailureText(texts) || '';
    const pitfalls = lists.map((l) => stripListMarker(l.text)).filter(Boolean);
    const workedExample = examples.map((e) => stripListMarker(e.text)).join('\n');
    const topic: TopicCard = {
      title: group.title || 'Topic',
      intuition: intuition || 'See the notes below for this lesson.',
      mechanism: texts.join('\n') || intuition,
      failureStory,
      workedExample: workedExample || undefined,
      pitfalls: pitfalls.length > 0 ? pitfalls : undefined,
      tradeoffs: buildTopicTradeoffs({ intuition, failureStory, pitfalls }),
    };
    if (codeBlock) {
      const norm = normalizeCodeBlock({
        language: codeBlock.lang,
        code: codeBlock.text,
        input: codeBlock.meta?.input,
        output: codeBlock.meta?.output,
        complexity: codeBlock.meta?.complexity,
      });
      topic.code = {
        language: norm.language,
        code: norm.code,
        input: norm.input || undefined,
        output: norm.output || undefined,
        complexity: norm.complexity || undefined,
      };
    }
    const diagramIndex = diagrams.findIndex(
      (d) =>
        (typeof d.afterBlockLine === 'number' &&
          d.afterBlockLine >= group.headingLine &&
          d.afterBlockLine < nextStart) ||
        (Boolean(d.title && group.title) &&
          (d.title.toLowerCase().includes(group.title.toLowerCase()) ||
            group.title.toLowerCase().includes(d.title.toLowerCase())))
    );
    if (diagramIndex >= 0) {
      topic.diagramIndex = diagramIndex;
      delete diagrams[diagramIndex].afterBlockLine;
    }
    raw.push({ kind: 'topic', text: topicText(topic), topic });
  });

  for (const n of notes) raw.push({ kind: 'note', text: n.text });
  const out = reindex(raw);
  return out.length > 0 ? out : blocks;
}

function splitToLines(value: string | string[] | undefined): string[] {
  const arr = Array.isArray(value) ? value : value ? [value] : [];
  return arr
    .flatMap((v) => v.split(/\n+/))
    .map((s) => s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
}

function liveDocFromCore(
  core: LlmCore,
  bank: LlmBank | null,
  base: { rawSource: string; topic?: string; extractionNotice?: string }
): GeneratedDocument {
  const { blocks, diagrams } = coreToParts(core);
  const probeBlocks = blocks.map((b) => ({ ...b }));
  const probeDiagrams = diagrams.map((d) => ({ ...d }));
  assignAnchors(probeBlocks, probeDiagrams);
  const validAnchors = new Set<string>();
  probeBlocks.forEach((b) => b.anchor && validAnchors.add(b.anchor.toUpperCase()));
  probeDiagrams.forEach((d) => d.anchor && validAnchors.add(d.anchor.toUpperCase()));
  const fixAnchor = (anchor?: string): string | undefined => {
    const id = anchor?.trim().toUpperCase();
    return id && validAnchors.has(id) ? id : undefined;
  };

  const mcqs = (bank?.mcqs || []).map((m) => ({
    question: m.question,
    options: [m.options[0], m.options[1], m.options[2], m.options[3]] as [
      string,
      string,
      string,
      string,
    ],
    correctIndex: m.correctIndex,
    explanation: m.explanation || 'Review the related paragraph in the document.',
    anchor: fixAnchor(m.anchorId),
    topic: m.topic?.trim() || undefined,
  }));
  const interview: BankItem[] = (bank?.interviewQuestions || []).map((b, i) => ({
    id: `iv-${i + 1}`,
    title: clip(b.question, 70),
    prompt: b.question,
    difficulty: i < 2 ? 'easy' : i < 5 ? 'medium' : 'hard',
    hint: b.followUp ? `Follow-up: ${b.followUp}` : 'Break the answer into simple steps.',
    points: b.keyPoints,
    followUp: b.followUp || undefined,
    anchor: fixAnchor(b.anchorId),
  }));
  const competitive: BankItem[] = (bank?.competitiveQuestions || []).map((b, i) => {
    const constraints = splitToLines(b.constraints);
    const approach = splitToLines(b.approach);
    return {
      id: `cq-${i + 1}`,
      title: clip(b.prompt, 70),
      prompt: b.prompt,
      difficulty: 'medium' as const,
      hint: b.hint || 'Break the problem into smaller steps.',
      points: approach.length > 0 ? approach : ['Break the problem into smaller steps.'],
      constraints: constraints.length > 0 ? constraints : undefined,
      anchor: fixAnchor(b.anchorId),
    };
  });

  const topic = clip(core.track || base.topic || 'Study Topic', 60);
  return assembleDoc({
    title: clip(core.title, 140) || topic,
    track: topic,
    topic,
    rawSource: base.rawSource,
    blocks,
    roadmap: core.roadmap.map((r, i) => ({
      step: r.stage ?? i + 1,
      title: r.title,
      detail: r.summary,
      summary: r.summary,
      subtopics: r.subtopics,
    })),
    diagrams,
    mcqs,
    interview,
    competitive,
    summary: core.summary,
    extractionNotice: base.extractionNotice,
    disclaimer: core.disclaimer || DISCLAIMER_TEXT,
    isGreeting: false,
    sourceMode: 'live',
  });
}

async function generateLiveDocument(args: {
  coreSystem: string;
  coreInput: string;
  rawSource: string;
  topic?: string;
  extractionNotice?: string;
  greetingSource?: string;
}): Promise<LiveDocumentResult> {
  // Call A: contract check, roadmap, deep paragraph blocks, code blocks, and Mermaid diagrams.
  const coreRes = await geminiCall(
    LlmCoreSchema,
    CORE_JSON_SCHEMA,
    args.coreSystem,
    args.coreInput,
    32768,
    'core'
  );
  if (!coreRes.data) return { doc: null, failure: coreRes.failure };
  const core = coreRes.data;

  // The model can also mark chitchat as a greeting. Never turn it into a fake lesson.
  if (core.isGreeting && args.greetingSource !== undefined) {
    return { doc: buildGreetingDoc(args.greetingSource) };
  }

  // Assign the P-* and D-* anchors before call B so the question banks can cite them.
  const { blocks, diagrams } = coreToParts(core);
  const probeBlocks = blocks.map((b) => ({ ...b }));
  const probeDiagrams = diagrams.map((d) => ({ ...d }));
  assignAnchors(probeBlocks, probeDiagrams);
  const tagged = anchorsContext(probeBlocks, probeDiagrams);

  // Call B: MCQs, interview, and competitive banks anchored to those IDs.
  const bankRes = await geminiCall(
    LlmBankSchema,
    BANK_JSON_SCHEMA,
    BANK_SYSTEM,
    `Topic: ${core.track}\nRoadmap: ${core.roadmap.map((r) => r.title).join(' -> ')}\n\nTAGGED CONTENT (use only these IDs in "anchorId"):\n${tagged}\n\nCreate at least 10 mcqs, 10 interviewQuestions, and 10 competitiveQuestions. Set "anchorId" to one exact P-* or D-* ID from the list above. Use the exact schema fields: mcqs have id, question, options, correctIndex, explanation, anchorId, topic; interviewQuestions have id, question, keyPoints, followUp, anchorId; competitiveQuestions have id, prompt, constraints, hint, approach, anchorId. Return strict JSON matching the schema.`,
    24576,
    'bank'
  );
  if (!bankRes.data) {
    // Call A succeeded; answer banks fall back to local rules and are padded to 10.
    console.warn(
      `[Studyverse] Bank call failed; using local question generators. reason=${bankRes.failure.reason}`
    );
  }

  return { doc: liveDocFromCore(core, bankRes.data, args) };
}

// ---------------------------------------------------------------------------
// Public generators used by routes
// ---------------------------------------------------------------------------

export async function generateFromPrompt(
  prompt: string,
  opts: { forceLive?: boolean } = {}
): Promise<GeneratedDocument> {
  // Greetings and chitchat get a short guidance reply, not a fake lesson.
  if (isGreetingInput(prompt)) {
    return buildGreetingDoc(prompt);
  }

  const key = normalizeKey(prompt);
  if (!opts.forceLive) {
    const cached = cacheGet(key);
    if (cached) {
      cached.sourceMode = 'cache';
      cached.fallbackReason = undefined;
      return cached;
    }
  }

  const offline = buildOfflinePromptDoc(prompt);
  // With a configured key, always try the live path first; forceLive skips the cache.
  const live = await generateLiveDocument({
    coreSystem: CORE_PROMPT_SYSTEM,
    coreInput: `Create a study document for this learner request: "${prompt}".
Rules:
- If the request is only a greeting or chitchat, set isGreeting true and return empty roadmap, blocks, and diagrams. Do not invent a subject name.
- For a real study topic, set isGreeting false.
- Infer "track" as a short subject name from the request (for example "Operating Systems", "Physics: Optics", "Rust"). It is not a fixed list.
- disclaimer: exactly "${DISCLAIMER_TEXT}".
- summary: { points: 5-7 concise bullet points, keyTerms: 4-6 items with { term, definition } }.
- roadmap: 6-10 concrete stages in study order, each with stage, title, summary, and subtopics.
- blocks: use one paragraph block per section with heading, intuition, content, failureStory, tradeoffs {use, avoid, failureMode}, workedExample, and pitfalls. Never write a short summary. Content must cover: intuition and formal definition, step-by-step mechanism, edge cases and failure modes, and a key exam or interview takeaway. workedExample must use concrete numbers. Each paragraph under 320 characters.
- When the subject involves code or algorithms, add complete runnable code blocks with language, code, input, output, and complexity (time and space).
- diagrams: 1-3 Mermaid diagrams with id D-1, D-2, type "diagram", title, mermaid flowchart source, and caption. Tie each diagram to real components in the lesson.
- Ground every fact carefully. Do not invent statistics.`,
    rawSource: prompt,
    topic: offline.track,
    greetingSource: prompt,
  });
  if (!live.doc) {
    // Explicit fallback: missing key, 429, network error, timeout, or invalid JSON.
    offline.sourceMode = 'fallback';
    offline.fallbackReason = live.failure.reason;
    offline.extractionNotice = fallbackNotice(live.failure.reason);
    return offline;
  }
  cacheSet(key, live.doc);
  return structuredClone(live.doc) as GeneratedDocument;
}

export async function generateFromText(
  text: string,
  sourceName: string | undefined,
  mode: 'ingest' | 'revise' = 'ingest',
  extractionNotice?: string
): Promise<GeneratedDocument> {
  const offline = buildOfflineTextDoc(text, sourceName, extractionNotice);
  const excerpt = text.slice(0, 28000);
  const live = await generateLiveDocument({
    coreSystem: CORE_TEXT_SYSTEM,
    coreInput: `${mode === 'revise' ? 'Reorganise and improve' : 'Structure'} the following study material. Source name: ${sourceName || 'pasted text'}. Keep all important facts and terms. Set isGreeting false. Infer "track" as a short subject name from the content. disclaimer: exactly "${DISCLAIMER_TEXT}". summary: { points: 5-7 concise points grounded in the source, keyTerms: 4-6 items with { term, definition } }. Roadmap: 6-10 concrete stages with stage, title, summary, and subtopics. Paragraph blocks: heading, intuition, content (formal definition, step-by-step mechanism, edge cases and failure modes, key exam or interview takeaway), failureStory, tradeoffs {use, avoid, failureMode}, workedExample with numbers, and pitfalls. Label any context you add beyond the material. Add runnable code blocks with language, code, input, output, and complexity when code or algorithms appear, and Mermaid diagrams tied to the material. Source material:\n\n${excerpt}`,
    rawSource: offline.rawSource,
    topic: offline.track,
    extractionNotice,
  });
  if (!live.doc) {
    offline.sourceMode = 'fallback';
    offline.fallbackReason = live.failure.reason;
    offline.extractionNotice = [extractionNotice, fallbackNotice(live.failure.reason)]
      .filter(Boolean)
      .join(' ');
    return offline;
  }
  return live.doc;
}

export async function reviseDocument(
  session: WorkspaceSession,
  current: DocVersion,
  opts: { instruction?: string; text?: string; sourceName?: string }
): Promise<GeneratedDocument> {
  const instruction = (opts.instruction || '').trim();
  if (opts.text && opts.text.trim().length >= 30) {
    const regen = await generateFromText(opts.text, opts.sourceName || session.sourceName, 'revise', current.extractionNotice);
    if (!instruction) return regen;
    return {
      ...regen,
      blocks: reindex([{ kind: 'note', text: `Revision note: ${clip(instruction, 300)}` }, ...regen.blocks]),
    };
  }

  const currentText = current.rawSource || current.blocks.map((b) => b.text).join('\n');
  const live = await generateLiveDocument({
    coreSystem: CORE_REVISE_SYSTEM,
    coreInput: `Track: ${session.track}. Revision request: "${instruction}". Set isGreeting false, keep disclaimer "${DISCLAIMER_TEXT}", keep a 6-10 stage roadmap with subtopics, and return paragraph blocks with heading, content, workedExample, and pitfalls plus Mermaid diagrams tied to the lesson. Current document:\n\n${currentText.slice(0, 24000)}`,
    rawSource: current.rawSource,
    topic: session.track,
    extractionNotice: current.extractionNotice,
  });
  if (live.doc) return live.doc;
  const failureReason = live.failure.reason;

  // Deterministic fallback revision: keep the earlier content and apply a clear, honest change.
  const concise = /short|concise|brief|summar|simplif/i.test(instruction);
  const noteBlock: RawBlock = {
    kind: 'note',
    text: `Revision applied: ${clip(instruction, 300) || 'refreshed layout'}`,
  };
  let nextBlocks: DocBlock[];
  if (concise) {
    const trimmed: RawBlock[] = [];
    let keptInSection = 0;
    for (const b of current.blocks) {
      if (b.kind === 'heading') {
        trimmed.push({ kind: b.kind, text: b.text, level: b.level });
        keptInSection = 0;
      } else if (keptInSection < 2) {
        trimmed.push({
          kind: b.kind,
          text: b.text,
          level: b.level,
          lang: b.lang,
          meta: b.meta,
          topic: b.topic,
        });
        keptInSection += 1;
      }
    }
    nextBlocks = reindex([noteBlock, ...trimmed]);
  } else {
    nextBlocks = reindex([noteBlock, ...current.blocks]);
  }

  // Keep diagrams in the same sections after blocks shift or get trimmed.
  const remappedDiagrams: DiagramSpec[] = current.diagrams.map((d) => {
    const next: DiagramSpec = {
      type: d.type,
      title: d.title,
      nodes: d.nodes.map((n) => ({ ...n })),
      edges: d.edges.map((e) => ({ ...e })),
    };
    if (d.afterBlockLine) {
      const oldHeading = current.blocks
        .filter((b) => b.kind === 'heading' && b.line <= (d.afterBlockLine as number))
        .sort((a, b) => b.line - a.line)[0];
      if (oldHeading) {
        const match = nextBlocks.find((b) => b.kind === 'heading' && b.text === oldHeading.text);
        if (match) next.afterBlockLine = match.line;
      }
    }
    return next;
  });

  return assembleDoc({
    title: current.title,
    track: session.track,
    topic: session.track,
    rawSource: current.rawSource,
    blocks: nextBlocks,
    diagrams: remappedDiagrams,
    interview: current.interview,
    competitive: current.competitive,
    extractionNotice: current.extractionNotice,
    sourceMode: 'fallback',
    fallbackReason: failureReason,
  });
}

// ---------------------------------------------------------------------------
// Doubt solver
// ---------------------------------------------------------------------------

const DOUBT_SECTION_ALIASES: Array<[RegExp, string]> = [
  [/^intuition|big idea|main idea/i, 'Intuition'],
  [/step|mechanism|walk.?through|how it works|breakdown/i, 'Step-by-Step'],
  [/example|worked|practical|practice/i, 'Concrete Example'],
  [/edge|pitfall|failure|mistake|limit|risk/i, 'Edge Cases'],
];
const DOUBT_SECTION_NAMES = ['Intuition', 'Step-by-Step', 'Concrete Example', 'Edge Cases'] as const;

function canonicalDoubtHeading(raw: string): string | null {
  const clean = raw.replace(/^[#*\s]+/, '').replace(/[*:\s]+$/, '').trim();
  const hit = DOUBT_SECTION_ALIASES.find(([re]) => re.test(clean));
  return hit ? hit[1] : null;
}

/** Accepts only a detailed four-part tutor answer, in a fixed order, with the AI error disclaimer. */
function normalizeDoubtAnswer(raw: string): string | null {
  const buckets: Record<string, string[]> = {};
  let current: string | null = null;
  for (const line of raw.replace(/\r\n/g, '\n').split('\n')) {
    const heading =
      line.match(/^\s*#{1,4}\s+(.+?)\s*$/) || line.match(/^\s*\*\*([^*]+)\*\*\s*:?\s*$/);
    if (heading) {
      const name = canonicalDoubtHeading(heading[1]);
      if (name) {
        current = name;
        buckets[current] = buckets[current] || [];
        continue;
      }
    }
    if (current) buckets[current].push(line);
  }
  const bodies: string[] = [];
  for (const name of DOUBT_SECTION_NAMES) {
    const body = (buckets[name] || []).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (body.length < 60) return null;
    if (name === 'Step-by-Step' && !/(?:1[.)]|(^|\n)\s*[-*•]\s)/.test(body)) return null;
    bodies.push(`## ${name}\n${body}`);
  }
  let out = bodies.join('\n\n');
  if (out.length < 900) return null;
  if (!/may contain errors/i.test(out)) out += `\n\n${DISCLAIMER_TEXT}`;
  return out;
}

async function geminiAnswerDoubt(
  track: string,
  question: string,
  contextText: string,
  mode: DoubtMode,
  thread: DoubtThreadMessage[]
): Promise<string | null> {
  const ai = getGeminiClient();
  if (!ai) return null;
  const history = thread
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${clip(m.text, 900)}`)
    .join('\n');
  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You are a patient study tutor. Answer the student question using only the tagged paragraphs or diagrams and the nearby context. Write full, detailed explanations in simple, short sentences. Never write a short summary, a one-line reply, or filler. Use exactly these four markdown "##" headings, in this order: "## Intuition", "## Step-by-Step", "## Concrete Example", "## Edge Cases". Rules for every answer: each section has at least 4 full sentences and at least 70 words; "Step-by-Step" is a numbered list with at least 4 steps; "Concrete Example" uses real numbers, a concrete input, and a concrete output; "Edge Cases" lists at least 3 failure modes or pitfalls. End the answer with the exact line: "' +
          DISCLAIMER_TEXT +
          '". Cite anchors like (P-3) or (D-1) when you refer to them. If the context is not enough, say what is missing. Do not invent facts. Never say the answer is guaranteed to be correct.' +
          (mode === 'personal'
            ? ' This is PERSONAL mode: it is a follow-up thread on the same anchor. Build on the earlier turns in the thread and answer the new question directly and deeply.'
            : ''),
        input: `Track: ${track}\nMode: ${mode}\n\nTAGGED CONTEXT:\n${contextText}\n\n${history ? `EARLIER THREAD:\n${history}\n\n` : ''}STUDENT QUESTION:\n${question}`,
        store: false,
        response_format: { type: 'text' },
        generation_config: { temperature: TEMPERATURE, thinking_level: 'low' },
      }),
      45000
    );
    const text = (interaction.output_text || '').trim();
    if (!text) return null;
    const normalized = normalizeDoubtAnswer(text);
    if (!normalized) {
      console.warn(
        '[Studyverse] Doubt answer rejected: not a detailed four-part answer. Using the local detailed builder.'
      );
      return null;
    }
    return normalized;
  } catch (err) {
    console.warn('[Studyverse] Doubt fallback used:', (err as Error)?.message || 'unknown error');
    return null;
  }
}

export async function answerDoubt(
  session: WorkspaceSession,
  version: DocVersion,
  targets: TargetRef[],
  question: string,
  opts: { mode?: DoubtMode; thread?: DoubtThreadMessage[] } = {}
): Promise<string> {
  const mode: DoubtMode = opts.mode || 'standard';
  const thread = (opts.thread || []).filter((m) => m.text && m.text.trim()).slice(-8);

  const paragraphByAnchor = new Map<string, DocBlock>();
  const paragraphIndex = new Map<string, number>();
  const paragraphs = version.blocks.filter(isParagraphLike);
  paragraphs.forEach((b, i) => {
    if (b.anchor) {
      paragraphByAnchor.set(b.anchor, b);
      paragraphIndex.set(b.anchor, i);
    }
  });
  const diagramByAnchor = new Map<string, DiagramSpec>();
  version.diagrams.forEach((d) => {
    if (d.anchor) diagramByAnchor.set(d.anchor, d);
  });

  const validTargets: TargetRef[] = [];
  for (const t of targets) {
    const exists = t.type === 'paragraph' ? paragraphByAnchor.has(t.id) : diagramByAnchor.has(t.id);
    if (exists && !validTargets.some((v) => v.type === t.type && v.id === t.id)) {
      validTargets.push(t);
    }
  }

  const contextLines: string[] = [];
  for (const t of validTargets) {
    if (t.type === 'paragraph') {
      const block = paragraphByAnchor.get(t.id);
      if (!block) continue;
      contextLines.push(`[${t.id}] ${block.text}`);
      const idx = paragraphIndex.get(t.id) ?? -1;
      for (const offset of [-1, 1]) {
        const neighbor = paragraphs[idx + offset];
        if (neighbor?.anchor) {
          contextLines.push(`[${neighbor.anchor} · nearby] ${blockPieces(neighbor).join(' ')}`);
        }
      }
    } else {
      const diagram = diagramByAnchor.get(t.id);
      if (!diagram) continue;
      const steps = describeDiagram(diagram);
      contextLines.push(`[${t.id}] Diagram "${diagram.title}" (${diagram.type}): ${steps.join(' -> ')}`);
    }
  }

  const llmAnswer = await geminiAnswerDoubt(
    session.track,
    question,
    contextLines.slice(0, 12).join('\n') ||
      'No anchor is attached. Answer from general knowledge and tell the learner to attach a paragraph or diagram for exact context.',
    mode,
    thread
  );
  if (llmAnswer) return llmAnswer;

  return buildLocalDoubtAnswer({
    version,
    paragraphs,
    paragraphByAnchor,
    paragraphIndex,
    diagramByAnchor,
    validTargets,
    question,
    mode,
    thread,
  });
}

/** Detailed local answer with the same four-part contract used for live AI answers. */
function buildLocalDoubtAnswer(args: {
  version: DocVersion;
  paragraphs: DocBlock[];
  paragraphByAnchor: Map<string, DocBlock>;
  paragraphIndex: Map<string, number>;
  diagramByAnchor: Map<string, DiagramSpec>;
  validTargets: TargetRef[];
  question: string;
  mode: DoubtMode;
  thread: DoubtThreadMessage[];
}): string {
  const {
    version,
    paragraphs,
    paragraphByAnchor,
    paragraphIndex,
    diagramByAnchor,
    validTargets,
    question,
    mode,
    thread,
  } = args;
  const lines: string[] = [];
  const labels = validTargets.map((t) => t.id);
  const anchorLabel = labels.length > 0 ? labels.join(', ') : 'no anchor';
  const earlierUser = [...thread].reverse().find((m) => m.role === 'user');
  const earlierTutor = [...thread].reverse().find((m) => m.role === 'assistant');
  const isPersonal = mode === 'personal';

  lines.push('## Intuition');
  if (validTargets.length === 0) {
    lines.push(
      `No paragraph or diagram anchor is attached, so this is a general guide for "${clip(version.title, 80)}". Attach a P- or D-anchor in the document to get an answer tied to exact text. In simple words, a strong answer first names the idea, then shows how it works step by step, then tests it on a small case with real numbers.`
    );
    const road = version.roadmap
      .slice(0, 3)
      .map((r) => r.title)
      .join(' → ');
    if (road) lines.push(`The roadmap puts this lesson in this order: ${road}.`);
  } else {
    for (const t of validTargets) {
      if (t.type === 'paragraph') {
        const block = paragraphByAnchor.get(t.id);
        if (!block) continue;
        if (block.kind === 'topic' && block.topic) {
          lines.push(`(${t.id}) "${clip(block.topic.title, 70)}": ${clip(block.topic.intuition, 320)}`);
          if (block.topic.failureStory) {
            lines.push(`The failure story around ${t.id} is: ${clip(block.topic.failureStory, 240)}`);
          }
        } else {
          lines.push(`(${t.id}) ${clip(block.text, 320)}`);
        }
      } else {
        const diagram = diagramByAnchor.get(t.id);
        if (diagram) {
          lines.push(
            `(${t.id}) "${diagram.title}" shows this path: ${describeDiagram(diagram).slice(0, 7).join(' → ')}.`
          );
        }
      }
    }
  }
  if (isPersonal) {
    lines.push(
      `This is your personal thread on ${anchorLabel}. Because it is a follow-up, the answer stays on the same anchor and adds new detail instead of repeating the whole lesson.`
    );
    if (earlierUser) {
      lines.push(`Your earlier question in this thread was: "${clip(earlierUser.text, 180)}". This answer builds on it.`);
    }
  }
  if (lines.length < 3) {
    lines.push('Read the tagged anchor first, then match each sentence to your question.');
  }
  lines.push('');

  lines.push('## Step-by-Step');
  let stepNo = 1;
  const addStep = (text: string) => {
    lines.push(`${stepNo}. ${text}`);
    stepNo += 1;
  };
  if (validTargets.length === 0) {
    addStep(`Read your question again: "${clip(question, 200)}". Underline the key term you must explain.`);
    for (const r of version.roadmap.slice(0, 2)) {
      addStep(`Use stage ${r.step} ("${r.title}"): ${clip(r.detail || r.summary || '', 180)}`);
    }
    addStep('Attach the exact P- or D-anchor in the document, then ask again for a focused walk-through.');
  } else {
    for (const t of validTargets) {
      if (t.type === 'paragraph') {
        const block = paragraphByAnchor.get(t.id);
        if (!block) continue;
        const pieces = blockPieces(block);
        const mechanism = block.kind === 'topic' && block.topic ? block.topic.mechanism : block.text;
        const steps = mechanism
          .split(/\n+|(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 25)
          .slice(0, 4);
        for (const s of steps) addStep(`(${t.id}) ${clip(s, 200)}`);
        if (steps.length === 0 && pieces[0]) addStep(`(${t.id}) Read the idea: ${clip(pieces[0], 200)}`);
        const idx = paragraphIndex.get(t.id) ?? -1;
        const prev = paragraphs[idx - 1];
        const next = paragraphs[idx + 1];
        if (prev?.anchor) {
          addStep(`Connect to the previous idea (${prev.anchor}): ${clip(blockPieces(prev)[0] || prev.text, 160)}`);
        }
        if (next?.anchor) {
          addStep(`Connect to the next idea (${next.anchor}): ${clip(blockPieces(next)[0] || next.text, 160)}`);
        }
        if (block.topic?.pitfalls?.length) {
          addStep(`Check the pitfall for ${t.id}: ${clip(block.topic.pitfalls[0], 180)}`);
        }
      } else {
        const diagram = diagramByAnchor.get(t.id);
        if (diagram) {
          for (const s of describeDiagram(diagram).slice(0, 5)) {
            addStep(`(${t.id}) Follow the diagram step: ${clip(s, 180)}`);
          }
        }
      }
    }
    addStep(`Answer your exact question in one sentence: "${clip(question, 200)}". Use the steps above as proof.`);
    if (isPersonal && earlierTutor) {
      addStep(
        `Compare with the earlier answer in this thread: "${clip(earlierTutor.text.replace(/\s+/g, ' '), 160)}". Add the new point this follow-up needs.`
      );
    }
  }
  while (stepNo <= 4) {
    addStep('Re-read the anchor and write one question you still cannot answer.');
  }
  lines.push('');

  lines.push('## Concrete Example');
  const firstParagraphTarget = validTargets.find((t) => t.type === 'paragraph');
  const firstBlock = firstParagraphTarget ? paragraphByAnchor.get(firstParagraphTarget.id) : undefined;
  const topicExampleBlock =
    (firstBlock?.kind === 'topic' && firstBlock.topic?.workedExample ? firstBlock : undefined) ||
    version.blocks.find((b) => b.kind === 'topic' && b.topic?.workedExample);
  const exampleBlock = topicExampleBlock || paragraphs.find((b) => b.kind === 'example');
  if (exampleBlock?.kind === 'topic' && exampleBlock.topic?.workedExample) {
    lines.push(
      `Worked example from ${exampleBlock.anchor || 'the lesson'}: ${clip(exampleBlock.topic.workedExample, 420)}`
    );
  } else if (exampleBlock) {
    lines.push(`Worked example from ${exampleBlock.anchor || 'the lesson'}: ${clip(exampleBlock.text, 420)}`);
  }
  if (firstBlock) {
    const topicCode = firstBlock.topic?.code;
    if (topicCode?.input || topicCode?.output) {
      lines.push(
        `Run a small case on the code in ${firstParagraphTarget?.id}: input "${clip(topicCode.input || 'one small input', 120)}" gives output "${clip(topicCode.output || 'one result', 120)}".`
      );
      if (topicCode.complexity) lines.push(`Cost check: ${clip(topicCode.complexity, 160)}.`);
    }
    lines.push(
      `To test yourself, take 3 small cases for ${firstParagraphTarget?.id}: one normal case, one edge case, and one broken case. For each case, write the input and the expected output in one line. Start from "${clip(blockPieces(firstBlock)[0] || firstBlock.text, 180)}" and change one number or one assumption. Compare what changes in the output.`
    );
  } else {
    lines.push(
      'Use this concrete case: take one small scenario from your own study or project and write the input, the 3 steps, and the output. Then change one input to see how the result moves. A worked example needs numbers, so write at least two values and compare them.'
    );
  }
  lines.push('');

  lines.push('## Edge Cases');
  const edgePoints: string[] = [];
  for (const t of validTargets) {
    if (t.type === 'paragraph') {
      const block = paragraphByAnchor.get(t.id);
      if (block?.topic?.pitfalls?.length) {
        for (const p of block.topic.pitfalls.slice(0, 3)) edgePoints.push(`(${t.id}) ${clip(p, 200)}`);
      }
      if (block?.topic?.tradeoffs?.failureMode) {
        edgePoints.push(`(${t.id}) Failure mode: ${clip(block.topic.tradeoffs.failureMode, 200)}`);
      }
    } else {
      const diagram = diagramByAnchor.get(t.id);
      if (diagram) {
        edgePoints.push(
          `(${t.id}) The diagram has ${diagram.nodes.length} nodes. If one node is missing or slow, the path after it stops or waits.`
        );
      }
    }
  }
  edgePoints.push(
    '- A common mistake is to memorise the words without checking what happens when the input is empty, very large, or invalid.'
  );
  edgePoints.push('- Another mistake is to trust one explanation without checking it against the source material.');
  edgePoints.push(`- AI answers can be wrong. ${DISCLAIMER_TEXT}`);
  edgePoints.slice(0, 6).forEach((p) => lines.push(p.startsWith('- ') ? p : `- ${p}`));
  lines.push('');
  lines.push(DISCLAIMER_TEXT);
  return lines.join('\n');
}

function describeDiagram(diagram: DiagramSpec): string[] {
  const labelById = new Map(diagram.nodes.map((n) => [n.id, n.label]));
  if (diagram.type === 'layers' || diagram.edges.length === 0) {
    return diagram.nodes.map((n, i) => `${i + 1}) ${n.label}`);
  }
  const steps: string[] = [];
  const seen = new Set<string>();
  for (const e of diagram.edges) {
    const from = labelById.get(e.from) || e.from;
    const to = labelById.get(e.to) || e.to;
    const text = e.label ? `${from} → ${to} (${e.label})` : `${from} → ${to}`;
    if (!seen.has(text)) {
      seen.add(text);
      steps.push(text);
    }
  }
  return steps.length > 0 ? steps : diagram.nodes.map((n) => n.label);
}

// ---------------------------------------------------------------------------
// Quiz grading
// ---------------------------------------------------------------------------

export function gradeQuiz(
  version: DocVersion,
  answers: Record<string, number>
): { attempt: QuizAttemptRecord } {
  let score = 0;
  for (const q of version.mcqs) {
    if (answers[q.id] === q.correctIndex) score += 1;
  }
  const total = version.mcqs.length || 0;
  const percentage = total > 0 ? Math.round((score / total) * 1000) / 10 : 0;
  return {
    attempt: {
      id: `attempt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      revisionId: version.id,
      answers,
      score,
      total,
      percentage,
      createdAt: new Date().toISOString(),
    },
  };
}

export const TRACK_LABEL_MAX = 60;
