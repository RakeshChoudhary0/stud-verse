export type LanguageCode = 'en' | 'hi' | 'mr';
export type ThemeMode = 'light' | 'dark';
export type QuizDifficulty = 'easy' | 'medium' | 'hard' | 'mixed';

export type NavSection =
  | 'home'
  | 'quickstudy'
  | 'examsprint'
  | 'readiness'
  | 'settings';

export type QuickStudyTab =
  | 'material'
  | 'reader'
  | 'summary'
  | 'quiz'
  | 'answers';

export type ToolSubView =
  | 'reader'
  | 'summary'
  | 'quiz'
  | 'radar'
  | 'mindmap'
  | 'teachback'
  | 'flashcards'
  | 'ask'
  | 'history';

export interface SummaryDefinition {
  term: string;
  definition: string;
}

export interface SummaryData {
  mainTopic: string;
  overview: string;
  importantConcepts: string[];
  keyPoints: string[];
  definitions: SummaryDefinition[];
  essentialFacts: string[];
  language: LanguageCode;
  generatedAt: string;
}

export type QuizRunMode = 'mixed' | 'by_topic';

export interface QuizQuestion {
  id: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  sourceQuote?: string;
  topic: string;
  difficulty: 'easy' | 'medium' | 'hard';
}

export interface QuizData {
  title: string;
  topic: string;
  difficulty: QuizDifficulty;
  language: LanguageCode;
  questions: QuizQuestion[];
  runMode?: QuizRunMode;
  topicOrder?: string[];
  generatedAt: string;
}

export interface StudyTopicItem {
  id: string;
  title: string;
  description: string;
  approxPosition: number; // 0..100 percentage through text
  startChar?: number;
  endChar?: number;
  pageNumber?: number;
  endPage?: number;
  level?: 1 | 2 | 3;
}

export interface PdfStructureNode {
  id: string;
  title: string;
  level: 1 | 2 | 3;
  pageNumber: number;
  endPage: number;
  startChar: number;
  endChar: number;
  text: string;
  wordCount: number;
}

export interface QuizAttempt {
  id: string;
  anonymousSessionId: string;
  studySessionId: string | null;
  topic: string;
  difficulty: QuizDifficulty;
  language: LanguageCode;
  quizData: QuizData;
  userAnswers: Record<string, number>;
  score: number;
  totalQuestions: number;
  percentage: number;
  createdAt: string;
}

export interface LineLensTerm {
  term: string;
  meaning: string;
}

export interface LineLensExplanation {
  originalSentence: string;
  simpleExplanation: string;
  analogy: string;
  technicalTerms: LineLensTerm[];
  whyItMatters: string;
  exampleQuestion: string;
  topic: string;
  language: LanguageCode;
}

export interface SavedConcept {
  id: string;
  anonymousSessionId: string;
  studySessionId: string | null;
  planId?: string | null;
  originalSentence: string;
  explanation: LineLensExplanation;
  topic: string;
  language: LanguageCode;
  isUnderstood: boolean;
  isDifficult: boolean;
  selectionCount: number;
  createdAt: string;
}

export interface MindMapNode {
  id: string;
  label: string;
  parentId: string | null;
  description: string;
  relation: string;
  sourceExcerpt: string;
  level: 0 | 1 | 2;
}

export interface MindMapData {
  title: string;
  language: LanguageCode;
  nodes: MindMapNode[];
  generatedAt: string;
}

export interface TeachBackFeedback {
  concept: string;
  encouragement: string;
  explainedCorrectly: string[];
  missedPoints: string[];
  possibleMisunderstandings: string[];
  suggestions: string[];
  modelExplanation: string;
  language: LanguageCode;
  evaluatedAt: string;
}

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  topic: string;
}

export interface FlashcardDeck {
  title: string;
  language: LanguageCode;
  cards: Flashcard[];
  generatedAt: string;
}

export interface AskMessage {
  id: string;
  question: string;
  answer: string;
  groundedInSource: boolean;
  relevantQuotes: string[];
  language: LanguageCode;
  createdAt: string;
}

export interface RevisionRecommendation {
  topic: string;
  reason: string;
  suggestedActivity: string;
  priority: 'high' | 'medium' | 'low';
}

export interface UploadedDocumentMeta {
  id: string;
  anonymousSessionId: string;
  studySessionId: string | null;
  fileName: string;
  fileType: string;
  wordCount: number;
  createdAt: string;
}

export interface StudySession {
  id: string;
  anonymousSessionId: string;
  title: string;
  originalContent: string;
  preferredLanguage: LanguageCode;
  isDemo?: boolean;
  sourceFileName?: string;
  summaryData?: SummaryData | null;
  mindMapData?: MindMapData | null;
  flashcards?: FlashcardDeck | null;
  answersData?: SessionAnswersData | null;
  pdfStructure?: PdfStructureNode[];
  extractedTopics?: StudyTopicItem[];
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  theme: ThemeMode;
  uiLanguage: LanguageCode;
  explanationLanguage: LanguageCode;
}

export interface ServerHealth {
  ok: boolean;
  geminiConfigured: boolean;
  supabaseConfigured: boolean;
}

export interface PastPaperInput {
  id: string;
  year: string;
  text: string;
  fileName?: string;
}

export type PaperPatternPreset = 'mu_80' | 'internal_40' | 'custom';

export interface PaperPatternSection {
  id: string;
  name: string;
  marksPerQuestion: number;
  totalGiven: number; // M
  toAttempt: number;  // N
}

export interface ExamSprintSetup {
  subjectName: string;
  examDate: string;
  totalMarks: number;
  notes: string;
  notesFileName?: string;
  syllabus: string;
  syllabusFileName?: string;
  questionBank: string;
  questionBankFileName?: string;
  pastPapers: PastPaperInput[];
  paperPatternMode?: 'auto' | 'manual';
  paperPatternPreset?: PaperPatternPreset;
  paperPatternSections?: PaperPatternSection[];
}

export type ExamPriorityTag = 'must' | 'should' | 'if_time';

export interface ExamQuestionMember {
  text: string;
  marks: number;
  year: string | null;
  source: 'question_bank' | 'past_paper' | 'notes';
  unit: string;
}

export interface ExamQuestionCluster {
  id: string;
  question: string;
  unit: string;
  marks: number;
  totalMarks: number;
  yearsAppeared: string[];
  yearsCount: number;
  occurrences: number;
  inSyllabus: boolean;
  priorityScore: number;
  tag: ExamPriorityTag;
  evidenceLine: string;
  members: ExamQuestionMember[];
}

export interface ExamQuestionsResult {
  subjectName: string;
  examDate: string;
  paperTotalMarks: number;
  usedPastPapers: boolean;
  hasQuestionBank: boolean;
  hasSyllabus: boolean;
  rankingNote: string;
  totalExtracted: number;
  units: string[];
  clusters: ExamQuestionCluster[];
  language: LanguageCode;
  generatedAt: string;
}

export type ExamAnswerCoverage = 'full' | 'partly_covered' | 'not_in_notes';
export type ExamAnswerConfidence = 'know' | 'shaky' | 'dont_know';
export type ExamAnswerFormatType = 'short_definition' | 'medium_structured' | 'long_essay';

export interface ExamAnswerSection {
  heading: string;
  content: string;
  points: string[];
  sourceQuote: string;
}

export interface ExamAnswerTable {
  caption: string;
  headers: string[];
  rows: string[][];
}

export interface ExamAnswerData {
  questionId: string;
  question: string;
  marks: number;
  coverage: ExamAnswerCoverage;
  missingParts: string[];
  formatType: ExamAnswerFormatType;
  intro: string;
  sections: ExamAnswerSection[];
  diagramText: string | null;
  table: ExamAnswerTable | null;
  example: string | null;
  conclusion: string | null;
  sourceQuote: string;
  language: LanguageCode;
  generatedAt: string;
}

export type ExamPlanStatus = 'active' | 'completed' | 'archived';

export interface ExamPlanSources {
  notes: string;
  notesFileName?: string;
  syllabus: string;
  syllabusFileName?: string;
  questionBank: string;
  questionBankFileName?: string;
  pastPapers: PastPaperInput[];
  totalMarks: number;
}

export interface ExamPlanPaperPattern {
  paperTotalMarks: number;
  usedPastPapers: boolean;
  hasQuestionBank: boolean;
  hasSyllabus: boolean;
  rankingNote: string;
  totalExtracted: number;
  units: string[];
  mode?: 'auto' | 'manual';
  preset?: PaperPatternPreset;
  sections?: PaperPatternSection[];
}

export interface ExamSprintPlanRecord {
  id: string;
  anonymousSessionId: string;
  subjectName: string;
  examDate: string;
  createdAt: string;
  updatedAt: string;
  status: ExamPlanStatus;
  sources: ExamPlanSources;
  questions: ExamQuestionsResult | null;
  answers: Record<string, ExamAnswerData>;
  studyStatus: Record<string, ExamAnswerConfidence>;
  dailyPlan: Record<string, unknown> | null;
  paperPattern: ExamPlanPaperPattern | null;
  sourceSessionId?: string | null;
  sourceSessionTitle?: string | null;
}

export type AnswerStyle = 'exam' | 'simple';
export type QuestionImportance = 'must' | 'should' | 'good';
export type QuickAnswerStatus = 'idle' | 'waiting' | 'writing' | 'done' | 'failed';
export type AnswersMode = 'auto' | 'custom';

export interface ImportantQuestionItem {
  id: string;
  question: string;
  marks: number;
  topic: string;
  importance: QuestionImportance;
  reason: string;
  selected?: boolean;
}

export interface QuickAnswerEntry {
  questionId: string;
  answer: ExamAnswerData | null;
  status: QuickAnswerStatus;
  error?: string;
  confidence?: ExamAnswerConfidence;
  style: AnswerStyle;
}

export interface SessionAnswersData {
  mode: AnswersMode;
  sourceHash: string;
  questions: ImportantQuestionItem[];
  customQuestionsText: string;
  entries: Record<string, QuickAnswerEntry>;
  style: AnswerStyle;
  marksMode: 'auto' | '1' | '2' | '3' | '5' | '8' | '10';
  questionCount: 5 | 8 | 10 | 15;
  updatedAt: string;
}

export interface PracticeImagePayload {
  mimeType: 'image/jpeg' | 'image/png';
  data: string; // raw base64 without data URL prefix
}

export interface PracticePointFeedback {
  point: string;
  sourceQuote: string;
}

export interface AnswerGradeResult {
  marksAwarded: number;
  totalMarks: number;
  percentage: number;
  reason: string;
  coveredPoints: PracticePointFeedback[];
  missedPoints: PracticePointFeedback[];
  possibleMistakes: string[];
  presentationTips: string[];
  improvedAnswer: string;
  suggestedStatus: ExamAnswerConfidence;
  gradedAt: string;
}

export interface PracticeAttemptRecord {
  id: string;
  questionKey: string;
  question: string;
  marks: number;
  inputMode: 'typed' | 'photo';
  studentAnswer: string;
  grade: AnswerGradeResult;
  appliedStatus?: ExamAnswerConfidence;
  createdAt: string;
}
