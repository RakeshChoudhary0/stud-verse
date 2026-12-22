import type {
  DoubtAnswer,
  ExamSprint,
  LessonSource,
  NodeLesson,
  Roadmap,
  TopicNode,
  TopicStatus,
} from '../schemas/learning';

export type { DoubtAnswer, ExamSprint, LessonSource, NodeLesson, Roadmap, TopicNode, TopicStatus };

/** Per-node multi-part progress, keyed by `roadmapId::nodeId`. */
export interface LessonProgress {
  currentPart: number;
  totalPlannedParts: number;
  coveredTopics: string[];
  citedSourceIds: string[];
  lastAnchorSummary: string;
  sources?: LessonSource[];
  updatedAt: string;
}

export type BlockKind =
  | 'heading'
  | 'paragraph'
  | 'code'
  | 'list'
  | 'note'
  | 'example'
  | 'topic';

export interface CodeMeta {
  input?: string;
  output?: string;
  complexity?: string;
}

export interface TopicTradeoffs {
  /** When to use this idea. */
  use: string;
  /** When to avoid it. */
  avoid: string;
  /** What breaks when it is used wrongly. */
  failureMode: string;
}

export interface TopicCode {
  language: string;
  code: string;
  input?: string;
  output?: string;
  complexity?: string;
}

/** One structured topic card: Intuition, Failure Story, Trade-offs, Code, Diagram. */
export interface TopicCard {
  title: string;
  intuition: string;
  /** Formal definition and step-by-step mechanism. */
  mechanism: string;
  failureStory: string;
  workedExample?: string;
  pitfalls?: string[];
  tradeoffs?: TopicTradeoffs;
  code?: TopicCode;
  /** Index into DocVersion.diagrams for the D-* diagram tied to this topic. */
  diagramIndex?: number;
}

export interface DocBlock {
  line: number;
  /** Visible tag anchor: P-1, P-2, ... for paragraphs, examples and topics. */
  anchor?: string;
  kind: BlockKind;
  text: string;
  level?: number;
  lang?: string;
  meta?: CodeMeta;
  /** Set when kind is 'topic'. */
  topic?: TopicCard;
}

export interface RoadmapStep {
  step: number;
  title: string;
  detail: string;
  /** Roadmap stage summary from the AI contract. */
  summary?: string;
  /** Concrete subtopics inside this stage. */
  subtopics?: string[];
}

export interface DiagramNode {
  id: string;
  label: string;
  group?: string;
}

export interface DiagramEdge {
  from: string;
  to: string;
  label?: string;
}

export interface DiagramSpec {
  /** Visible tag anchor: D-1, D-2, ... */
  anchor?: string;
  type: 'flow' | 'layers' | 'cycle';
  title: string;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  /** Render this diagram right after the block with this line number. */
  afterBlockLine?: number;
  /** Mermaid source returned by the AI, when available. */
  mermaid?: string;
  /** Short caption that ties the diagram to the lesson. */
  caption?: string;
}

export interface McqQuestion {
  id: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  anchor?: string;
  topic?: string;
}

export interface DocSummaryTerm {
  term: string;
  definition: string;
}

export interface DocSummary {
  points: string[];
  keyTerms: DocSummaryTerm[];
}

export interface BankItem {
  id: string;
  title: string;
  prompt: string;
  difficulty: 'easy' | 'medium' | 'hard';
  hint: string;
  /** Interview: model answer points. Competitive: approach breakdown steps. */
  points: string[];
  /** Competitive only: constraints of the problem. */
  constraints?: string[];
  /** Interview only: follow-up question. */
  followUp?: string;
  anchor?: string;
}

export type TargetType = 'paragraph' | 'diagram';

export interface TargetRef {
  type: TargetType;
  id: string;
}

export type DoubtMode = 'standard' | 'personal';

export interface DoubtThreadMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface DoubtEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  targets: TargetRef[];
  /** 'personal' keeps a separate follow-up thread on the same tagged anchors. */
  mode?: DoubtMode;
  /** Groups messages into one thread: mode + version + anchors. */
  threadKey?: string;
  revisionId?: string;
  createdAt: string;
}

/** Stable key for one doubt thread: mode, revision, and attached anchors. */
export function doubtThreadKey(
  mode: DoubtMode,
  revisionId: string | undefined,
  targets: TargetRef[]
): string {
  const ids = targets
    .map((t) => `${t.type}:${t.id}`)
    .sort()
    .join(',');
  return `${mode}|${revisionId || 'latest'}|${ids || 'none'}`;
}

export interface QuizAttemptRecord {
  id: string;
  revisionId?: string;
  answers: Record<string, number>;
  score: number;
  total: number;
  percentage: number;
  createdAt: string;
}

export type SourceMode = 'live' | 'cache' | 'fallback';

export type FallbackReason =
  | 'missing_api_key'
  | 'invalid_api_key'
  | 'rate_limited'
  | 'network_error'
  | 'timeout'
  | 'invalid_response'
  | 'api_error'
  | 'greeting';

export interface DocVersion {
  id: string;
  /** True when the input was only a greeting and no lesson was built. */
  isGreeting?: boolean;
  /** Honesty note stored with the document. */
  disclaimer?: string;
  /** How this version was generated: live AI call, cached AI result, or local fallback. */
  sourceMode?: SourceMode;
  /** Why a fallback version exists. Not set for live or cached versions. */
  fallbackReason?: FallbackReason;
  /** 1-based version number: v1, v2, v3 ... */
  version: number;
  kind: 'initial' | 'revision';
  instruction?: string;
  createdAt: string;
  title: string;
  rawSource: string;
  blocks: DocBlock[];
  roadmap: RoadmapStep[];
  diagrams: DiagramSpec[];
  mcqs: McqQuestion[];
  interview: BankItem[];
  competitive: BankItem[];
  summary?: DocSummary;
  extractionNotice?: string;
}

export type WorkspaceSourceType = 'prompt' | 'pdf' | 'pptx' | 'txt' | 'docx' | 'paste';

export interface WorkspaceSession {
  id: string;
  anonymousSessionId: string;
  title: string;
  /** Track inferred from the prompt or uploaded material. Not a fixed list. */
  track: string;
  sourceType: WorkspaceSourceType;
  sourceName?: string;
  prompt?: string;
  /** Set by POST /api/sessions to force live AI generation on the next ingest. */
  forceLive?: boolean;
  versions: DocVersion[];
  doubts: DoubtEntry[];
  attempts: QuizAttemptRecord[];
  /** Active path: both paths reuse the same roadmap node IDs. */
  mode?: 'learning' | 'exam';
  /** Shared curriculum roadmap (weeks -> days -> nodes). */
  roadmap?: Roadmap | null;
  /** Node lessons per node ID. New entries are appended, never overwritten. */
  nodeLessons?: Record<string, NodeLesson[]>;
  /** Multi-part lesson state keyed by `roadmapId::nodeId`. */
  lessonProgress?: Record<string, LessonProgress>;
  /** Currently open node in the center stream. */
  activeNodeId?: string | null;
  /** Continuation chat scoped to (roadmapId, activeNodeId). */
  chatMessages?: Array<{
    id: string;
    role: 'user' | 'assistant';
    text: string;
    roadmapId?: string;
    activeNodeId?: string;
    createdAt: string;
  }>;
  /** Contextual doubt threads keyed by (sessionId, nodeId, anchorId). */
  doubtThreads?: DoubtAnswer[];
  /** Exam-path sprint built from the same roadmap node IDs. */
  examSprint?: ExamSprint | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  track: string;
  sourceType: WorkspaceSourceType;
  sourceName?: string;
  versionCount: number;
  paragraphCount: number;
  updatedAt: string;
  createdAt: string;
}

export type AssistantTab = 'doubt' | 'mcqs' | 'interview' | 'competitive' | 'readiness';

export function latestVersion(session: WorkspaceSession): DocVersion | null {
  return session.versions.length > 0 ? session.versions[session.versions.length - 1] : null;
}

export function countParagraphs(version: DocVersion | null | undefined): number {
  if (!version) return 0;
  return version.blocks.filter(
    (b) => b.kind === 'paragraph' || b.kind === 'example' || b.kind === 'topic'
  ).length;
}

export function countDiagrams(version: DocVersion | null | undefined): number {
  return version ? version.diagrams.length : 0;
}
