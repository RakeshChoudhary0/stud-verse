import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  CheckCircle2,
  Keyboard,
  Maximize2,
  Minimize2,
  PanelRightOpen,
  RotateCcw,
  Search,
  X,
  XCircle,
} from "lucide-react";
import { BrandSplash } from "./components/polish/BrandSplash";
import { CommandPalette } from "./components/polish/CommandPalette";
import { ShortcutsHelpModal } from "./components/polish/ShortcutsHelpModal";
import {
  CountUpNumber,
  EmptyBookIllustration,
  fireCelebrationConfetti,
} from "./components/polish/MotionPrimitives";
import { Onboarding } from "./components/workspace/Onboarding";
import { Sidebar } from "./components/workspace/Sidebar";
import { DocumentPane } from "./components/workspace/DocumentPane";
import { DoubtSolverPane } from "./components/workspace/DoubtSolverPane";
import type {
  LearningFlowProps,
  PinnedDoubtAnchor,
} from "./components/workspace/RoadmapFlow";
import type { DoubtAnswerMode } from "./schemas/learning";
const ExamSprintView = lazy(() =>
  import("./components/ExamSprintView").then((m) => ({ default: m.ExamSprintView })),
);
import { ExamPlansSidebar } from "./components/exam/ExamPlansSidebar";
import {
  ExamRightPanel,
  type ExamRightPanelTab,
  type TutorFollowUpMessage,
} from "./components/exam/ExamRightPanel";
import { QuickAnswersPanel } from "./components/exam/QuickAnswersPanel";
import { ExamChatComposer } from "./components/exam/ExamChatComposer";
import { ExamChatFeed } from "./components/exam/ExamChatFeed";
import { NotesHighlightModal } from "./components/exam/NotesHighlightModal";
import { ExamAnswerPanel } from "./components/ExamAnswerPanel";
import {
  buildFallbackSuggestions,
  getChatThreadKey,
  heuristicClassifyInput,
  loadAllExamChatThreads,
  saveAllExamChatThreads,
  type AttachedNotesSource,
  type ExamChatAnswerItem,
  type ExamChatDoubtItem,
  type ExamChatItem,
  type ExamChatMode,
  type ExamChatResolvedMode,
  type ExamDoubtSourceRef,
  type ExamMarksChoice,
} from "./lib/examChatStore";
import {
  loadCachedSessionSummaries,
  loadCachedWorkspaceSession,
  removeCachedWorkspaceSession,
  saveCachedSessionSummaries,
  workspaceApi,
} from "./lib/workspaceApi";
import { api } from "./lib/api";
import {
  ANSWERS_DATA_KEY,
  EXPLANATION_LANG_KEY,
  ONBOARDING_KEY,
  SECTION_KEY,
  hasCompletedOnboarding,
  loadExplanationLanguage,
  loadSavedAnswersData,
  loadSavedSection,
  summaryFromSession,
  type TopSection,
} from "./lib/appPrefs";
import { AppHeader } from "./components/AppHeader";
import { translations } from "./i18n/translations";
import {
  createClientId,
  getOrCreateAnonymousSessionId,
  localStore,
} from "./lib/storage";
import {
  createEmptyExamPlan,
  duplicateExamPlan,
  extractPaperPattern,
  getActiveExamPlanId,
  getEffectivePlanStatus,
  loadExamPlans,
  saveExamPlans,
  setActiveExamPlanId,
} from "./lib/examPlanStore";
import { buildUnitQuizMaterial, computeExamReadiness } from "./lib/examPlan";
import {
  createSampleExamBundle,
  createSampleUnitQuiz,
  getCachedLineLensFallback,
} from "./data/sampleExam";
import { sentenceHash, textFingerprint } from "./lib/text";
import type {
  AnswerStyle,
  ExamAnswerConfidence,
  ExamAnswerData,
  ExamQuestionCluster,
  ExamSprintPlanRecord,
  ImportantQuestionItem,
  LanguageCode,
  LineLensExplanation,
  QuizAttempt,
  QuizData,
  QuizDifficulty,
  QuizRunMode,
  SavedConcept,
  SessionAnswersData,
} from "./types/study";
import {
  latestVersion,
  type AssistantTab,
  type DoubtMode,
  type DoubtThreadMessage,
  type QuizAttemptRecord,
  type SessionSummary,
  type TargetRef,
  type WorkspaceSession,
} from "./types/workspace";

type ExamSubTab = "sprint" | "answers";

type ExamSprintCommand =
  | { action: "list"; tick: number }
  | {
      action: "setup";
      prefill?: {
        subjectName: string;
        notes: string;
        sourceSessionId?: string;
        sourceSessionTitle?: string;
      };
      tick: number;
    }
  | { action: "open"; planId: string; tick: number }
  | {
      action: "question";
      planId: string;
      question: ExamQuestionCluster;
      tick: number;
    }
  | { action: "back"; tick: number };

export default function App() {
  const [completedOnboarding, setCompletedOnboarding] = useState<boolean>(() =>
    hasCompletedOnboarding(),
  );
  const [showOnboarding, setShowOnboarding] = useState<boolean>(
    () => !hasCompletedOnboarding(),
  );
  const [activeSection, setActiveSection] = useState<TopSection>(() =>
    loadSavedSection(),
  );
  const learningTabRef = useRef<HTMLButtonElement | null>(null);
  const examTabRef = useRef<HTMLButtonElement | null>(null);

  // Learning workspace state
  const [sessions, setSessions] = useState<SessionSummary[]>(() =>
    loadCachedSessionSummaries(),
  );
  const [sessionsLoading, setSessionsLoading] = useState(
    () => loadCachedSessionSummaries().length === 0,
  );
  const [active, setActive] = useState<WorkspaceSession | null>(null);
  const [selectedTargets, setSelectedTargets] = useState<TargetRef[]>([]);
  const [assistantTab, setAssistantTab] = useState<AssistantTab>("doubt");
  const [creating, setCreating] = useState(false);
  const [revising, setRevising] = useState(false);
  const [asking, setAsking] = useState(false);
  const [submittingQuiz, setSubmittingQuiz] = useState(false);
  const [flowBusy, setFlowBusy] = useState(false);
  const [flowError, setFlowError] = useState<string | null>(null);
  const [pinnedDoubt, setPinnedDoubt] = useState<PinnedDoubtAnchor | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scrollToTopicQuery, setScrollToTopicQuery] = useState<{
    query: string;
    tick: number;
  } | null>(null);
  const pdfUrlsRef = useRef<Record<string, string>>({});
  const [pdfTick, setPdfTick] = useState(0);

  // Exam section state (local-first so sample exam works offline)
  const [anonymousSessionId] = useState<string>(() =>
    getOrCreateAnonymousSessionId(),
  );
  const [examPlans, setExamPlans] = useState<ExamSprintPlanRecord[]>(() =>
    loadExamPlans(getOrCreateAnonymousSessionId()),
  );
  const [activeExamPlanId, setActiveExamPlanIdState] = useState<string | null>(
    () => {
      const anonId = getOrCreateAnonymousSessionId();
      const saved = loadExamPlans(anonId);
      const storedId = getActiveExamPlanId(anonId);
      if (storedId && saved.some((p) => p.id === storedId)) return storedId;
      const firstActive = saved.find(
        (p) => getEffectivePlanStatus(p) === "active",
      );
      return firstActive?.id ?? saved[0]?.id ?? null;
    },
  );
  const [examSubTab, setExamSubTab] = useState<ExamSubTab>("sprint");
  const [examCommand, setExamCommand] = useState<ExamSprintCommand | null>(
    null,
  );
  const [examSprintAnswerOpen, setExamSprintAnswerOpen] = useState(false);
  const [quickReaderOpen, setQuickReaderOpen] = useState(false);

  // Exam right panel (Line Tutor | Readiness)
  const [examRightTab, setExamRightTab] =
    useState<ExamRightPanelTab>("readiness");
  const [examRightDrawerOpen, setExamRightDrawerOpen] = useState(false);
  const [tutorSentence, setTutorSentence] = useState<string | null>(null);
  const [tutorContext, setTutorContext] = useState<string>("");
  const [tutorTopic, setTutorTopic] = useState<string>("");
  const [tutorExplanation, setTutorExplanation] =
    useState<LineLensExplanation | null>(null);
  const [tutorLoading, setTutorLoading] = useState(false);
  const [tutorError, setTutorError] = useState<string | null>(null);
  const [tutorFollowUpsMap, setTutorFollowUpsMap] = useState<
    Record<string, TutorFollowUpMessage[]>
  >({});
  const [tutorFollowUpLoading, setTutorFollowUpLoading] = useState(false);
  const [tutorFollowUpError, setTutorFollowUpError] = useState<string | null>(
    null,
  );

  // Delete undo toast
  const [undoDeletedPlan, setUndoDeletedPlan] =
    useState<ExamSprintPlanRecord | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  // Shared study data
  const [explanationLanguage, setExplanationLanguage] = useState<LanguageCode>(
    () => loadExplanationLanguage(),
  );
  const [savedConcepts, setSavedConcepts] = useState<SavedConcept[]>(() =>
    localStore.getConcepts(),
  );
  const [selectionCounts, setSelectionCounts] = useState<
    Record<string, number>
  >(() => localStore.getSelectionCounts());
  const [quizAttempts, setQuizAttempts] = useState<QuizAttempt[]>(() =>
    localStore.getQuizAttempts(),
  );
  const [answersData, setAnswersData] = useState<SessionAnswersData | null>(
    () => loadSavedAnswersData(),
  );
  const [practicingUnit, setPracticingUnit] = useState<string | null>(null);
  const [practiceQuiz, setPracticeQuiz] = useState<QuizData | null>(null);
  const [practiceQuizAnswers, setPracticeQuizAnswers] = useState<
    Record<string, number>
  >({});
  const [practiceQuizGraded, setPracticeQuizGraded] = useState(false);
  const [practiceQuizNotice, setPracticeQuizNotice] = useState<string | null>(
    null,
  );

  // Exam bottom-docked chat composer & per-plan threads
  const [examChatThreads, setExamChatThreads] = useState<
    Record<string, ExamChatItem[]>
  >(() => loadAllExamChatThreads());
  const [examChatMode, setExamChatMode] = useState<ExamChatMode>("auto");
  const [examChatMarks, setExamChatMarks] = useState<ExamMarksChoice>("auto");
  const [examChatDraft, setExamChatDraft] = useState("");
  const [examChatStyle, setExamChatStyle] = useState<AnswerStyle>(
    () => loadSavedAnswersData()?.style ?? "exam",
  );
  const [examChatCustomNotes, setExamChatCustomNotes] =
    useState<AttachedNotesSource | null>(null);
  const [examChatSending, setExamChatSending] = useState(false);
  const [examChatError, setExamChatError] = useState<string | null>(null);
  const [examChatLastDetected, setExamChatLastDetected] = useState<{
    mode: ExamChatResolvedMode;
    reason: string;
    prompt: string;
    itemId?: string;
  } | null>(null);
  const [examChatSuggestionsMap, setExamChatSuggestionsMap] = useState<
    Record<string, string[]>
  >({});
  const [examChatSuggestionsLoading, setExamChatSuggestionsLoading] =
    useState(false);
  const [examHighlightSource, setExamHighlightSource] =
    useState<ExamDoubtSourceRef | null>(null);
  const [examChatReaderItemId, setExamChatReaderItemId] = useState<
    string | null
  >(null);
  const examChatBottomRef = useRef<HTMLDivElement | null>(null);

  // Visual polish controls (strictly UI state)
  const [focusMode, setFocusMode] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = useState(false);

  const switchSection = useCallback((next: TopSection) => {
    setActiveSection(next);
    try {
      localStorage.setItem(SECTION_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSectionKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const next: TopSection =
        activeSection === "learning" ? "exam" : "learning";
      switchSection(next);
      window.requestAnimationFrame(() => {
        if (next === "learning") learningTabRef.current?.focus();
        else examTabRef.current?.focus();
      });
    } else if (e.key === "Home") {
      e.preventDefault();
      switchSection("learning");
      window.requestAnimationFrame(() => learningTabRef.current?.focus());
    } else if (e.key === "End") {
      e.preventDefault();
      switchSection("exam");
      window.requestAnimationFrame(() => examTabRef.current?.focus());
    }
  };

  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isEditable =
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        Boolean(target?.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
        setShortcutsHelpOpen(false);
        return;
      }

      if (e.key === "Escape") {
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
          return;
        }
        if (shortcutsHelpOpen) {
          setShortcutsHelpOpen(false);
          return;
        }
        return;
      }

      if (isEditable || e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === "f") {
        e.preventDefault();
        setFocusMode((prev) => !prev);
      } else if (e.key === "?") {
        e.preventDefault();
        setShortcutsHelpOpen((prev) => !prev);
      } else if ((key === "j" || key === "k") && activeSection === "exam") {
        const panel = document.getElementById("section-panel-exam");
        if (!panel) return;
        const targetLabel = key === "j" ? "next answer" : "previous answer";
        const buttons = Array.from(panel.querySelectorAll("button")).filter(
          (btn) =>
            !btn.disabled &&
            btn.offsetParent !== null &&
            btn.textContent?.trim().toLowerCase().includes(targetLabel),
        );
        const btn = buttons[0];
        if (btn) {
          e.preventDefault();
          btn.click();
        }
      }
    };

    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, [activeSection, commandPaletteOpen, shortcutsHelpOpen]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const remoteList = await workspaceApi.listSessions();
        if (cancelled) return;
        const localList = loadCachedSessionSummaries();
        const mergedMap = new Map<string, SessionSummary>();
        for (const item of remoteList) mergedMap.set(item.id, item);
        for (const local of localList) {
          if (
            !mergedMap.has(local.id) &&
            loadCachedWorkspaceSession(local.id)
          ) {
            mergedMap.set(local.id, local);
          }
        }
        const merged = Array.from(mergedMap.values()).sort(
          (a, b) =>
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
        );
        saveCachedSessionSummaries(merged);
        setSessions(merged);
      } catch (err) {
        if (!cancelled) {
          const cached = loadCachedSessionSummaries();
          if (cached.length > 0) {
            setSessions(cached);
            setLoadError(
              "Could not reach the server right now. Showing your locally saved sessions.",
            );
          } else {
            setLoadError(
              (err as Error).message ||
                "Could not load your saved sessions right now. You can still start a session or open Exam.",
            );
          }
        }
      } finally {
        if (!cancelled) setSessionsLoading(false);
      }
    })();

    (async () => {
      try {
        const res = await api.listExamPlansCloud();
        if (cancelled || !Array.isArray(res.plans)) return;
        setExamPlans((prev) => {
          const mergedMap = new Map<string, ExamSprintPlanRecord>();
          for (const local of prev) mergedMap.set(local.id, local);
          for (const remote of res.plans) {
            const existing = mergedMap.get(remote.id);
            if (
              !existing ||
              new Date(remote.updatedAt).getTime() >=
                new Date(existing.updatedAt).getTime()
            ) {
              mergedMap.set(remote.id, remote);
            }
          }
          const merged = Array.from(mergedMap.values()).sort(
            (a, b) =>
              new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
          );
          saveExamPlans(merged, anonymousSessionId);
          return merged;
        });
      } catch {
        // Keep localStorage exam plans quietly when offline/server unavailable
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [anonymousSessionId]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const upsertSummary = useCallback((session: WorkspaceSession) => {
    const summary = summaryFromSession(session);
    setSessions((prev) => {
      const next = [summary, ...prev.filter((s) => s.id !== summary.id)];
      saveCachedSessionSummaries(next);
      return next;
    });
  }, []);

  const setPdfUrl = useCallback(
    (sessionId: string, file: File | null | undefined) => {
      if (!file) return;
      if (pdfUrlsRef.current[sessionId]) {
        URL.revokeObjectURL(pdfUrlsRef.current[sessionId]);
      }
      pdfUrlsRef.current[sessionId] = URL.createObjectURL(file);
      setPdfTick((n) => n + 1);
    },
    [],
  );

  const handleContinue = () => {
    try {
      localStorage.setItem(ONBOARDING_KEY, "true");
    } catch {
      // ignore storage errors
    }
    setCompletedOnboarding(true);
    setShowOnboarding(false);
  };

  // ---------------- Learning section handlers ----------------
  const handleCreate = async (payload: {
    prompt?: string;
    text?: string;
    sourceName?: string;
    sourceType?: WorkspaceSession["sourceType"];
    file?: File | null;
    forceLive?: boolean;
  }) => {
    setCreating(true);
    setLoadError(null);
    try {
      const created = await workspaceApi.createSession({
        prompt: payload.prompt,
        rawSource: payload.text,
        sourceName: payload.sourceName,
        sourceType: payload.sourceType,
        forceLive: payload.forceLive,
      });
      const ingested = await workspaceApi.ingest(created.id, {
        text: payload.text,
        prompt: payload.prompt,
        sourceName: payload.sourceName,
        sourceType: payload.sourceType,
        forceLive: payload.forceLive,
      });
      if (payload.file && payload.sourceType === "pdf") {
        setPdfUrl(ingested.id, payload.file);
      }
      setActive(ingested);
      upsertSummary(ingested);
      setSelectedTargets([]);
      setPinnedDoubt(null);
      setFlowError(null);
      setAssistantTab("doubt");
      switchSection("learning");
    } finally {
      setCreating(false);
    }
  };

  const handleSelect = async (id: string) => {
    setLoadError(null);
    switchSection("learning");
    try {
      const session = await workspaceApi.getSession(id);
      setActive(session);
      setSelectedTargets([]);
      setPinnedDoubt(null);
      setFlowError(null);
      setAssistantTab("doubt");
    } catch (err) {
      const cached = loadCachedWorkspaceSession(id);
      if (cached) {
        setActive(cached);
        setSelectedTargets([]);
        setAssistantTab("doubt");
        setLoadError(
          "Could not reach the server for this session. Showing the saved local copy.",
        );
      } else {
        setLoadError(
          (err as Error).message ||
            "Could not open this session. Please try again or start a new one.",
        );
      }
    }
  };

  const handleDelete = async (id: string) => {
    setLoadError(null);
    try {
      await workspaceApi.deleteSession(id);
    } catch (err) {
      const msg = (err as Error).message || "";
      if (!/not found|could not reach/i.test(msg)) {
        setLoadError(msg || "Could not delete this session.");
        return;
      }
    }
    removeCachedWorkspaceSession(id);
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      saveCachedSessionSummaries(next);
      return next;
    });
    if (pdfUrlsRef.current[id]) {
      URL.revokeObjectURL(pdfUrlsRef.current[id]);
      delete pdfUrlsRef.current[id];
    }
    if (active?.id === id) {
      setActive(null);
      setSelectedTargets([]);
    }
  };

  const handleToggleTarget = (target: TargetRef) => {
    setSelectedTargets((prev) =>
      prev.some((t) => t.type === target.type && t.id === target.id)
        ? prev.filter((t) => !(t.type === target.type && t.id === target.id))
        : [...prev, target],
    );
  };

  const handleRemoveTarget = (target: TargetRef) => {
    setSelectedTargets((prev) =>
      prev.filter((t) => !(t.type === target.type && t.id === target.id)),
    );
  };

  const handleRevise = async (payload: {
    instruction?: string;
    text?: string;
    sourceName?: string;
    sourceType?: WorkspaceSession["sourceType"];
    file?: File | null;
  }) => {
    if (!active) return;
    setRevising(true);
    setLoadError(null);
    try {
      const updated = await workspaceApi.revise(active.id, {
        instruction: payload.instruction,
        text: payload.text,
        sourceName: payload.sourceName,
        sourceType: payload.sourceType,
      });
      if (payload.file && payload.sourceType === "pdf") {
        setPdfUrl(updated.id, payload.file);
      }
      setActive(updated);
      upsertSummary(updated);
      setSelectedTargets([]);
    } finally {
      setRevising(false);
    }
  };

  const handleRegenerate = async () => {
    if (!active) return;
    const version = latestVersion(active);
    if (!version) return;
    setRevising(true);
    setLoadError(null);
    try {
      const isPrompt = active.sourceType === "prompt" && Boolean(active.prompt);
      const updated = await workspaceApi.ingest(active.id, {
        prompt: isPrompt ? active.prompt : undefined,
        text: isPrompt ? undefined : version.rawSource,
        sourceName: active.sourceName,
        sourceType: active.sourceType,
        forceLive: true,
      });
      setActive(updated);
      upsertSummary(updated);
      setSelectedTargets([]);
    } catch (err) {
      setLoadError((err as Error).message || "Could not regenerate with AI.");
    } finally {
      setRevising(false);
    }
  };

  const handleAsk = async (
    question: string,
    opts: {
      mode: DoubtMode;
      targets: TargetRef[];
      thread: DoubtThreadMessage[];
    },
  ) => {
    if (!active) return;
    const version = latestVersion(active);
    if (!version) throw new Error("This session has no study document yet.");
    setAsking(true);
    try {
      const primary = opts.targets[0];
      const updated = await workspaceApi.askDoubt(active.id, {
        question,
        mode: opts.mode,
        targets: opts.targets,
        thread: opts.thread,
        targetType: primary?.type,
        targetId: primary?.id,
        revisionId: version.id,
      });
      setActive(updated);
      upsertSummary(updated);
    } finally {
      setAsking(false);
    }
  };

  const handleSubmitQuiz = async (
    answers: Record<string, number>,
  ): Promise<QuizAttemptRecord> => {
    if (!active) {
      throw new Error("Open a session first.");
    }
    const version = latestVersion(active);
    if (!version) {
      throw new Error("This session has no MCQs yet.");
    }
    setSubmittingQuiz(true);
    try {
      const res = await workspaceApi.submitQuiz(active.id, {
        answers,
        revisionId: version.id,
      });
      setActive(res.session);
      upsertSummary(res.session);
      return res.attempt;
    } finally {
      setSubmittingQuiz(false);
    }
  };

  // ---------------- Aligned learning flow handlers ----------------
  const handleFlowClearNodeTag = async () => {
    if (!active) return;
    setFlowError(null);
    try {
      const updated = await workspaceApi.setActiveNode(active.id, null);
      setActive(updated);
      upsertSummary(updated);
    } catch (err) {
      setFlowError((err as Error).message || "Could not clear the node tag.");
    }
  };

  const handleFlowSetMode = async (mode: "learning" | "exam") => {
    if (!active) return;
    setFlowBusy(true);
    setFlowError(null);
    try {
      const updated = await workspaceApi.setPathMode(active.id, mode);
      setActive(updated);
      upsertSummary(updated);
    } catch (err) {
      setFlowError((err as Error).message || "Could not switch the path.");
    } finally {
      setFlowBusy(false);
    }
  };

  const handleFlowOpenNode = async (nodeId: string, part?: number) => {
    if (!active) return;
    setFlowBusy(true);
    setFlowError(null);
    try {
      const res = await workspaceApi.openNodeLesson(active.id, nodeId, {
        roadmapId: active.roadmap?.id,
        mode: active.mode ?? "learning",
        part,
      });
      setActive(res.session);
      upsertSummary(res.session);
    } catch (err) {
      setFlowError(
        (err as Error).message || "Could not open this node yet.",
      );
    } finally {
      setFlowBusy(false);
    }
  };

  const handleFlowCompleteNode = async (nodeId: string) => {
    if (!active) return;
    setFlowBusy(true);
    setFlowError(null);
    try {
      const updated = await workspaceApi.completeNode(active.id, nodeId);
      setActive(updated);
      upsertSummary(updated);
    } catch (err) {
      setFlowError((err as Error).message || "Could not complete this node.");
    } finally {
      setFlowBusy(false);
    }
  };

  const handleFlowReopenNode = async (nodeId: string) => {
    if (!active) return;
    setFlowBusy(true);
    setFlowError(null);
    try {
      const updated = await workspaceApi.reopenNode(active.id, nodeId);
      setActive(updated);
      upsertSummary(updated);
    } catch (err) {
      setFlowError((err as Error).message || "Could not reopen this node.");
    } finally {
      setFlowBusy(false);
    }
  };

  const handleFlowSendChat = async (message: string) => {
    if (!active) return;
    setFlowBusy(true);
    setFlowError(null);
    try {
      const res = await workspaceApi.sendChat(active.id, {
        message,
        roadmapId: active.roadmap?.id,
        activeNodeId: active.activeNodeId ?? undefined,
      });
      const roadmapChanged = (res.session.roadmap?.id ?? null) !== (active.roadmap?.id ?? null);
      setActive(res.session);
      upsertSummary(res.session);
      if (roadmapChanged) {
        setPinnedDoubt(null);
        setSelectedTargets([]);
      }
    } catch (err) {
      setFlowError((err as Error).message || "Could not send this message.");
      throw err;
    } finally {
      setFlowBusy(false);
    }
  };

  const handleFlowGenerateExamSprint = async () => {
    if (!active) return;
    setFlowBusy(true);
    setFlowError(null);
    try {
      const res = await workspaceApi.generateExamSprint(active.id);
      setActive(res.session);
      upsertSummary(res.session);
    } catch (err) {
      setFlowError((err as Error).message || "Could not build the exam sprint.");
    } finally {
      setFlowBusy(false);
    }
  };

  const handleFlowAskDoubt = async (payload: {
    question: string;
    mode: DoubtAnswerMode;
    nodeId?: string;
    anchorId?: string;
    quote?: string;
    roadmapId?: string;
  }) => {
    if (!active) throw new Error("Open a session first.");
    setAsking(true);
    setFlowError(null);
    try {
      const res = await workspaceApi.askDoubtAnswer(active.id, payload);
      setActive(res.session);
      upsertSummary(res.session);
      return res.doubt;
    } finally {
      setAsking(false);
    }
  };

  const handlePinDoubt = (anchor: PinnedDoubtAnchor) => {
    setPinnedDoubt(anchor);
  };

  // ---------------- Exam section handlers ----------------
  const t = translations[explanationLanguage] ?? translations.en;

  const activeExamPlan = useMemo<ExamSprintPlanRecord | null>(() => {
    if (examPlans.length === 0) return null;
    if (activeExamPlanId) {
      const match = examPlans.find((p) => p.id === activeExamPlanId);
      if (match) return match;
    }
    return (
      examPlans.find((p) => getEffectivePlanStatus(p) === "active") ??
      examPlans[0] ??
      null
    );
  }, [examPlans, activeExamPlanId]);

  const examReadiness = useMemo(
    () =>
      computeExamReadiness({
        result: activeExamPlan?.questions ?? null,
        confidenceMap: activeExamPlan?.studyStatus ?? {},
        savedConcepts,
        quizAttempts,
      }),
    [activeExamPlan, savedConcepts, quizAttempts],
  );

  const sendExamCommand = useCallback((cmd: ExamSprintCommand) => {
    setExamSubTab("sprint");
    setExamCommand(cmd);
  }, []);

  const handleSelectExamPlan = useCallback(
    (id: string | null) => {
      setActiveExamPlanIdState(id);
      setActiveExamPlanId(id, anonymousSessionId);
    },
    [anonymousSessionId],
  );

  const handleSaveExamPlan = useCallback(
    (plan: ExamSprintPlanRecord) => {
      const stamped: ExamSprintPlanRecord = {
        ...plan,
        anonymousSessionId,
        updatedAt: new Date().toISOString(),
      };
      setExamPlans((prev) => {
        const exists = prev.some((p) => p.id === stamped.id);
        const next = exists
          ? prev.map((p) => (p.id === stamped.id ? stamped : p))
          : [stamped, ...prev];
        saveExamPlans(next, anonymousSessionId);
        return next;
      });
      void api.saveExamPlanCloud(stamped);
    },
    [anonymousSessionId],
  );

  const handleDuplicateExamPlan = useCallback(
    (plan: ExamSprintPlanRecord): ExamSprintPlanRecord => {
      const copy = duplicateExamPlan(plan, anonymousSessionId);
      setExamPlans((prev) => {
        const next = [copy, ...prev];
        saveExamPlans(next, anonymousSessionId);
        return next;
      });
      void api.saveExamPlanCloud(copy);
      return copy;
    },
    [anonymousSessionId],
  );

  const handleRenameExamPlan = useCallback(
    (id: string, nextName: string) => {
      const trimmed = nextName.trim();
      if (!trimmed) return;
      setExamPlans((prev) => {
        const next = prev.map((p) =>
          p.id === id
            ? {
                ...p,
                subjectName: trimmed,
                updatedAt: new Date().toISOString(),
              }
            : p,
        );
        saveExamPlans(next, anonymousSessionId);
        const updated = next.find((p) => p.id === id);
        if (updated) void api.saveExamPlanCloud(updated);
        return next;
      });
    },
    [anonymousSessionId],
  );

  const handleArchiveExamPlan = useCallback(
    (id: string) => {
      setExamPlans((prev) => {
        const next = prev.map((p) =>
          p.id === id
            ? {
                ...p,
                status: "archived" as const,
                updatedAt: new Date().toISOString(),
              }
            : p,
        );
        saveExamPlans(next, anonymousSessionId);
        const updated = next.find((p) => p.id === id);
        if (updated) void api.saveExamPlanCloud(updated);
        return next;
      });
    },
    [anonymousSessionId],
  );

  const handleRestoreExamPlan = useCallback(
    (id: string) => {
      setExamPlans((prev) => {
        const next = prev.map((p) =>
          p.id === id
            ? {
                ...p,
                status: "active" as const,
                updatedAt: new Date().toISOString(),
              }
            : p,
        );
        saveExamPlans(next, anonymousSessionId);
        const updated = next.find((p) => p.id === id);
        if (updated) void api.saveExamPlanCloud(updated);
        return next;
      });
    },
    [anonymousSessionId],
  );

  const handleDeleteExamPlan = useCallback(
    (plan: ExamSprintPlanRecord) => {
      setExamPlans((prev) => {
        const next = prev.filter((p) => p.id !== plan.id);
        saveExamPlans(next, anonymousSessionId);
        if (activeExamPlanId === plan.id) {
          const fallbackId =
            next.find((p) => getEffectivePlanStatus(p) === "active")?.id ??
            next[0]?.id ??
            null;
          setActiveExamPlanIdState(fallbackId);
          setActiveExamPlanId(fallbackId, anonymousSessionId);
        }
        return next;
      });
      void api.deleteExamPlanCloud(plan.id);

      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      setUndoDeletedPlan(plan);
      undoTimerRef.current = window.setTimeout(() => {
        setUndoDeletedPlan(null);
      }, 8000);
    },
    [activeExamPlanId, anonymousSessionId],
  );

  const handleUndoDeletePlan = useCallback(() => {
    if (!undoDeletedPlan) return;
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    const restored = undoDeletedPlan;
    setUndoDeletedPlan(null);
    handleSaveExamPlan(restored);
    handleSelectExamPlan(restored.id);
  }, [undoDeletedPlan, handleSaveExamPlan, handleSelectExamPlan]);

  const openExamSprintFromLearning = useCallback(
    (mode: "list" | "setup" | "active") => {
      switchSection("exam");
      if (mode === "list") {
        sendExamCommand({ action: "list", tick: Date.now() });
      } else if (mode === "setup") {
        sendExamCommand({ action: "setup", tick: Date.now() });
      } else if (activeExamPlan) {
        sendExamCommand({
          action: "open",
          planId: activeExamPlan.id,
          tick: Date.now(),
        });
      } else {
        sendExamCommand({ action: "list", tick: Date.now() });
      }
    },
    [activeExamPlan, sendExamCommand, switchSection],
  );

  // Bridge: Learning -> Exam ("Prepare for exam from this")
  const handlePrepareExamFromSession = useCallback(() => {
    if (!active) return;
    const version = latestVersion(active);
    if (!version) return;
    switchSection("exam");
    setExamRightTab("readiness");
    sendExamCommand({
      action: "setup",
      prefill: {
        subjectName: active.title,
        notes: version.rawSource,
        sourceSessionId: active.id,
        sourceSessionTitle: active.title,
      },
      tick: Date.now(),
    });
  }, [active, sendExamCommand, switchSection]);

  // Bridge: Exam -> Learning ("Open in Learning")
  const handleOpenInLearning = useCallback(
    async (sessionId: string, unit: string, question: string) => {
      switchSection("learning");
      const query = unit && unit !== "General" ? unit : question;
      if (!active || active.id !== sessionId) {
        await handleSelect(sessionId);
      }
      setScrollToTopicQuery({ query, tick: Date.now() });
    },
    [active, switchSection],
  );

  const handleChangeLanguage = useCallback((lang: LanguageCode) => {
    setExplanationLanguage(lang);
    try {
      localStorage.setItem(EXPLANATION_LANG_KEY, lang);
    } catch {
      // ignore
    }
  }, []);

  const handleRecordSelection = useCallback((sentence: string): number => {
    const key = sentence.trim().slice(0, 120);
    let nextCount = 1;
    setSelectionCounts((prev) => {
      nextCount = (prev[key] ?? 0) + 1;
      const next = { ...prev, [key]: nextCount };
      localStore.saveSelectionCounts(next);
      return next;
    });
    return nextCount;
  }, []);

  const handleSaveConcept = useCallback(
    (
      explanation: LineLensExplanation,
      opts: {
        isUnderstood?: boolean;
        isDifficult?: boolean;
        planId?: string | null;
        topicOverride?: string;
      },
    ) => {
      const nextItem: SavedConcept = {
        id: createClientId(),
        anonymousSessionId,
        studySessionId: active?.id ?? null,
        planId: opts.planId ?? activeExamPlan?.id ?? null,
        originalSentence: explanation.originalSentence,
        explanation,
        topic:
          (opts.topicOverride || explanation.topic || "").trim() || "General",
        language: explanation.language,
        isUnderstood: Boolean(opts.isUnderstood),
        isDifficult: Boolean(opts.isDifficult),
        selectionCount:
          selectionCounts[explanation.originalSentence.trim().slice(0, 120)] ??
          1,
        createdAt: new Date().toISOString(),
      };
      setSavedConcepts((prev) => {
        const filtered = prev.filter(
          (c) => c.originalSentence !== nextItem.originalSentence,
        );
        const next = [nextItem, ...filtered];
        localStore.saveConcepts(next);
        return next;
      });
    },
    [active?.id, activeExamPlan?.id, anonymousSessionId, selectionCounts],
  );

  const handleToggleConceptStatus = useCallback(
    (
      id: string,
      updates: { isUnderstood?: boolean; isDifficult?: boolean },
    ) => {
      setSavedConcepts((prev) => {
        const next = prev.map((c) => (c.id === id ? { ...c, ...updates } : c));
        localStore.saveConcepts(next);
        return next;
      });
    },
    [],
  );

  // ---------------- Line Tutor (Right Panel) handlers ----------------
  const runExamLineTutor = useCallback(
    async (sentence: string, contextText: string, topic: string) => {
      setTutorSentence(sentence);
      setTutorContext(contextText);
      setTutorTopic(topic);
      setTutorError(null);
      setTutorFollowUpError(null);
      setExamRightTab("tutor");
      setExamRightDrawerOpen(true);

      const existing = savedConcepts.find(
        (c) =>
          sentenceHash(c.originalSentence) === sentenceHash(sentence) &&
          c.language === explanationLanguage,
      );
      if (existing) {
        setTutorExplanation(existing.explanation);
        setTutorLoading(false);
        return;
      }

      setTutorLoading(true);
      setTutorExplanation(null);
      try {
        const res = await api.explainSentence(
          sentence,
          contextText,
          explanationLanguage,
        );
        setTutorExplanation(res);
      } catch (err) {
        const fallback =
          explanationLanguage === "en"
            ? getCachedLineLensFallback(sentence)
            : null;
        if (fallback) {
          setTutorExplanation(fallback);
        } else {
          setTutorError(
            (err as Error).message ||
              "Could not explain this sentence. Please tap Retry.",
          );
        }
      } finally {
        setTutorLoading(false);
      }
    },
    [explanationLanguage, savedConcepts],
  );

  const activeTutorThreadKey = tutorSentence ? sentenceHash(tutorSentence) : "";
  const activeTutorFollowUps = activeTutorThreadKey
    ? (tutorFollowUpsMap[activeTutorThreadKey] ?? [])
    : [];

  const handleSendTutorFollowUp = useCallback(
    async (question: string) => {
      if (!tutorSentence) return;
      const threadKey = sentenceHash(tutorSentence);
      const userMsg: TutorFollowUpMessage = {
        id: createClientId(),
        role: "user",
        text: question,
        createdAt: new Date().toISOString(),
      };
      const prior = tutorFollowUpsMap[threadKey] ?? [];
      setTutorFollowUpsMap((prev) => ({
        ...prev,
        [threadKey]: [...prior, userMsg],
      }));
      setTutorFollowUpLoading(true);
      setTutorFollowUpError(null);

      try {
        let replyText = "";
        const linkedSessionId = activeExamPlan?.sourceSessionId;
        const contextualQuestion = [
          `Selected sentence: "${tutorSentence}"`,
          tutorTopic ? `Topic: ${tutorTopic}` : "",
          `Student follow-up question: ${question}`,
        ]
          .filter(Boolean)
          .join("\n");

        // Reuse the existing doubt-thread endpoint when linked to a Learning session
        if (linkedSessionId && active && active.id === linkedSessionId) {
          const version = latestVersion(active);
          if (version) {
            const updatedSession = await workspaceApi.askDoubt(
              linkedSessionId,
              {
                question: contextualQuestion,
                mode: "standard",
                targets: [],
                thread: prior
                  .slice(-6)
                  .map((m) => ({ role: m.role, text: m.text })),
                revisionId: version.id,
              },
            );
            setActive(updatedSession);
            upsertSummary(updatedSession);
            const lastAssistant = [...updatedSession.doubts]
              .reverse()
              .find((d) => d.role === "assistant");
            if (lastAssistant) replyText = lastAssistant.text;
          }
        }

        if (!replyText) {
          const historyText = prior
            .slice(-4)
            .map((m) => `${m.role === "user" ? "Student" : "Tutor"}: ${m.text}`)
            .join("\n");
          const res = await api.askMaterial(
            contextualQuestion,
            [
              tutorContext.slice(0, 6000),
              historyText ? `Previous turns:\n${historyText}` : "",
            ]
              .filter(Boolean)
              .join("\n\n"),
            explanationLanguage,
          );
          replyText = res.answer;
        }

        const assistantMsg: TutorFollowUpMessage = {
          id: createClientId(),
          role: "assistant",
          text: replyText,
          createdAt: new Date().toISOString(),
        };
        setTutorFollowUpsMap((prev) => ({
          ...prev,
          [threadKey]: [...(prev[threadKey] ?? []), assistantMsg],
        }));
      } catch (err) {
        setTutorFollowUpError(
          (err as Error).message ||
            "Could not answer this follow-up right now. Please try again.",
        );
      } finally {
        setTutorFollowUpLoading(false);
      }
    },
    [
      active,
      activeExamPlan?.sourceSessionId,
      explanationLanguage,
      tutorContext,
      tutorFollowUpsMap,
      tutorSentence,
      tutorTopic,
      upsertSummary,
    ],
  );

  // ---------------- Practice MCQs handlers ----------------
  const handlePracticeUnit = useCallback(
    async (
      unit: string,
      mustDoQuestions: ExamQuestionCluster[],
      allUnitQuestions: ExamQuestionCluster[],
      notes: string,
    ) => {
      setPracticingUnit(unit);
      setPracticeQuizNotice(null);
      setPracticeQuizAnswers({});
      setPracticeQuizGraded(false);
      try {
        const focusedText = buildUnitQuizMaterial(
          unit,
          mustDoQuestions,
          allUnitQuestions,
          notes,
        );
        const quiz = await api.generateQuiz(
          focusedText,
          explanationLanguage,
          "medium",
          6,
          { topicLabel: unit, allowSmallCount: true },
        );
        setPracticeQuiz(quiz);
      } catch {
        const fallback = createSampleUnitQuiz(unit);
        setPracticeQuiz(fallback);
        setPracticeQuizNotice(
          "Showing an offline practice quiz because the live quiz service is unreachable.",
        );
      } finally {
        setPracticingUnit(null);
      }
    },
    [explanationLanguage],
  );

  const handlePracticeMultipleUnits = useCallback(
    async (opts: {
      units: string[];
      questionsPerUnit: 5 | 10 | 15;
      difficulty: QuizDifficulty;
      runMode: QuizRunMode;
      allClusters: ExamQuestionCluster[];
      notes: string;
    }) => {
      const label =
        opts.units.length === 1
          ? opts.units[0]
          : `${opts.units.length} selected units`;
      setPracticingUnit(label);
      setPracticeQuizNotice(null);
      setPracticeQuizAnswers({});
      setPracticeQuizGraded(false);
      try {
        const selectedClusters = opts.allClusters.filter((c) =>
          opts.units.includes(c.unit),
        );
        const mustDo = selectedClusters.filter((c) => c.tag === "must");
        const focusedText = buildUnitQuizMaterial(
          label,
          mustDo,
          selectedClusters,
          opts.notes,
        );
        const total = Math.min(20, opts.units.length * opts.questionsPerUnit);
        const quiz = await api.generateQuiz(
          focusedText,
          explanationLanguage,
          opts.difficulty,
          total,
          { topicLabel: label, allowSmallCount: true },
        );
        setPracticeQuiz({
          ...quiz,
          runMode: opts.runMode,
          topicOrder: opts.units,
        });
      } catch {
        const fallback = createSampleUnitQuiz(opts.units[0] || label);
        setPracticeQuiz(fallback);
        setPracticeQuizNotice(
          "Showing an offline practice quiz because the live quiz service is unreachable.",
        );
      } finally {
        setPracticingUnit(null);
      }
    },
    [explanationLanguage],
  );

  const handleSubmitPracticeQuiz = () => {
    if (!practiceQuiz || practiceQuizGraded) return;
    let score = 0;
    practiceQuiz.questions.forEach((q) => {
      if (practiceQuizAnswers[q.id] === q.correctIndex) score += 1;
    });
    const totalQuestions = practiceQuiz.questions.length;
    const percentage =
      totalQuestions > 0 ? Math.round((score / totalQuestions) * 100) : 0;
    const attempt: QuizAttempt = {
      id: createClientId(),
      anonymousSessionId,
      studySessionId: active?.id ?? null,
      topic: practiceQuiz.topic,
      difficulty: practiceQuiz.difficulty,
      language: practiceQuiz.language,
      quizData: practiceQuiz,
      userAnswers: practiceQuizAnswers,
      score,
      totalQuestions,
      percentage,
      createdAt: new Date().toISOString(),
    };
    setQuizAttempts((prev) => {
      const next = [attempt, ...prev];
      localStore.saveQuizAttempts(next);
      return next;
    });
    setPracticeQuizGraded(true);
    if (percentage >= 80) {
      void fireCelebrationConfetti();
    }
  };

  const practiceQuizTopicBreakdown = useMemo(() => {
    if (!practiceQuiz || !practiceQuizGraded) return [];
    const map = new Map<
      string,
      { topic: string; correct: number; total: number }
    >();
    for (const q of practiceQuiz.questions) {
      const topic = (q.topic || practiceQuiz.topic || "General").trim();
      const entry = map.get(topic) ?? { topic, correct: 0, total: 0 };
      entry.total += 1;
      if (practiceQuizAnswers[q.id] === q.correctIndex) entry.correct += 1;
      map.set(topic, entry);
    }
    return Array.from(map.values()).map((entry) => ({
      ...entry,
      pct:
        entry.total > 0 ? Math.round((entry.correct / entry.total) * 100) : 0,
    }));
  }, [practiceQuiz, practiceQuizGraded, practiceQuizAnswers]);

  const handleUpdateAnswersData = useCallback((next: SessionAnswersData) => {
    setAnswersData(next);
    try {
      localStorage.setItem(ANSWERS_DATA_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }, []);

  const handleLoadSampleExamDirect = useCallback(() => {
    const bundle = createSampleExamBundle();
    const now = new Date().toISOString();
    const samplePlan: ExamSprintPlanRecord = {
      id: createClientId(),
      anonymousSessionId,
      subjectName: bundle.setup.subjectName,
      examDate: bundle.setup.examDate,
      createdAt: now,
      updatedAt: now,
      status: "active",
      sources: {
        notes: bundle.setup.notes,
        notesFileName: bundle.setup.notesFileName,
        syllabus: bundle.setup.syllabus,
        syllabusFileName: bundle.setup.syllabusFileName,
        questionBank: bundle.setup.questionBank,
        questionBankFileName: bundle.setup.questionBankFileName,
        pastPapers: bundle.setup.pastPapers,
        totalMarks: bundle.setup.totalMarks,
      },
      questions: bundle.result,
      answers: bundle.answers,
      studyStatus: bundle.confidenceMap,
      dailyPlan: bundle.plan as unknown as Record<string, unknown>,
      paperPattern: extractPaperPattern(bundle.result),
    };
    handleSaveExamPlan(samplePlan);
    handleSelectExamPlan(samplePlan.id);
    switchSection("exam");
    setExamRightTab("readiness");
    sendExamCommand({
      action: "open",
      planId: samplePlan.id,
      tick: Date.now(),
    });
  }, [
    anonymousSessionId,
    handleSaveExamPlan,
    handleSelectExamPlan,
    sendExamCommand,
    switchSection,
  ]);

  const handleSaveQuestionToPlan = useCallback(
    (
      planId: string | "new",
      item: ImportantQuestionItem,
      answer: ExamAnswerData,
      confidence?: ExamAnswerConfidence,
    ): string => {
      const now = new Date().toISOString();
      const targetPlan =
        planId === "new"
          ? createEmptyExamPlan(anonymousSessionId)
          : (examPlans.find((p) => p.id === planId) ??
            createEmptyExamPlan(anonymousSessionId));

      const existingClusters = targetPlan.questions?.clusters ?? [];
      const newClusterId = `qa-${createClientId().slice(0, 8)}`;
      const cluster: ExamQuestionCluster = {
        id: newClusterId,
        question: item.question,
        unit: item.topic || "General",
        marks: item.marks,
        totalMarks: item.marks,
        yearsAppeared: [],
        yearsCount: 0,
        occurrences: 1,
        inSyllabus: true,
        priorityScore:
          item.importance === "must"
            ? 90
            : item.importance === "should"
              ? 65
              : 40,
        tag:
          item.importance === "must"
            ? "must"
            : item.importance === "should"
              ? "should"
              : "if_time",
        evidenceLine: item.reason || "Saved from Quick Answers",
        members: [],
      };
      const nextClusters = [...existingClusters, cluster];
      const nextUnits = Array.from(new Set(nextClusters.map((c) => c.unit)));
      const nextResult = targetPlan.questions
        ? {
            ...targetPlan.questions,
            clusters: nextClusters,
            units: nextUnits,
            totalExtracted: nextClusters.length,
          }
        : {
            subjectName: targetPlan.subjectName || "Saved Answers",
            examDate: targetPlan.examDate || "",
            paperTotalMarks: Math.max(
              20,
              nextClusters.reduce((s, c) => s + c.marks, 0),
            ),
            usedPastPapers: false,
            hasQuestionBank: false,
            hasSyllabus: false,
            rankingNote: "Saved questions from Quick Answers.",
            totalExtracted: nextClusters.length,
            units: nextUnits,
            clusters: nextClusters,
            language: explanationLanguage,
            generatedAt: now,
          };

      const nextPlan: ExamSprintPlanRecord = {
        ...targetPlan,
        subjectName: targetPlan.subjectName || "Saved Answers",
        updatedAt: now,
        questions: nextResult,
        answers: {
          ...targetPlan.answers,
          [`${newClusterId}::${explanationLanguage}`]: {
            ...answer,
            questionId: newClusterId,
          },
        },
        studyStatus: confidence
          ? { ...targetPlan.studyStatus, [newClusterId]: confidence }
          : targetPlan.studyStatus,
        paperPattern: extractPaperPattern(nextResult),
      };
      handleSaveExamPlan(nextPlan);
      handleSelectExamPlan(nextPlan.id);
      return nextPlan.id;
    },
    [
      anonymousSessionId,
      examPlans,
      explanationLanguage,
      handleSaveExamPlan,
      handleSelectExamPlan,
    ],
  );

  const activeVersion = active ? latestVersion(active) : null;
  const pdfUrl = active ? pdfUrlsRef.current[active.id] || null : null;
  void pdfTick;

  const answersMaterial =
    activeVersion?.rawSource || activeExamPlan?.sources.notes || "";
  const answersTitle =
    active?.title || activeExamPlan?.subjectName || "Study material";

  // Active notes source for the bottom-docked Exam chat composer
  const activeChatNotes = useMemo<AttachedNotesSource | null>(() => {
    if (examChatCustomNotes && examChatCustomNotes.text.trim().length >= 20) {
      return examChatCustomNotes;
    }
    if (
      activeExamPlan?.sources.notes &&
      activeExamPlan.sources.notes.trim().length >= 20
    ) {
      return {
        name:
          activeExamPlan.sources.notesFileName?.trim() ||
          activeExamPlan.subjectName.trim() ||
          "Active Exam Plan",
        text: activeExamPlan.sources.notes,
        origin: "plan",
      };
    }
    if (
      activeVersion?.rawSource &&
      activeVersion.rawSource.trim().length >= 20
    ) {
      return {
        name:
          active?.sourceName?.trim() ||
          active?.title ||
          "Learning session notes",
        text: activeVersion.rawSource,
        origin: "learning",
      };
    }
    return null;
  }, [examChatCustomNotes, activeExamPlan, activeVersion, active]);

  const activeChatThreadKey = getChatThreadKey(activeExamPlan?.id);
  const activeChatItems = examChatThreads[activeChatThreadKey] ?? [];
  const activeChatReaderItem = useMemo(
    () =>
      examChatReaderItemId
        ? (activeChatItems.find(
            (i): i is ExamChatAnswerItem =>
              i.id === examChatReaderItemId && i.kind === "answer",
          ) ?? null)
        : null,
    [activeChatItems, examChatReaderItemId],
  );

  const updateChatThread = useCallback(
    (threadKey: string, updater: (prev: ExamChatItem[]) => ExamChatItem[]) => {
      setExamChatThreads((prev) => {
        const nextList = updater(prev[threadKey] ?? []);
        const next = { ...prev, [threadKey]: nextList };
        saveAllExamChatThreads(next);
        return next;
      });
    },
    [],
  );

  // Generate suggested prompt chips from active notes (max 4, cached by fingerprint + language)
  const activeNotesFingerprint = useMemo(
    () =>
      activeChatNotes
        ? `${textFingerprint(activeChatNotes.text).slice(0, 18)}::${explanationLanguage}`
        : "",
    [activeChatNotes, explanationLanguage],
  );

  const requestedSuggestionsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (activeSection !== "exam" || !activeChatNotes || !activeNotesFingerprint)
      return;
    if (requestedSuggestionsRef.current.has(activeNotesFingerprint)) return;
    requestedSuggestionsRef.current.add(activeNotesFingerprint);

    const fallback = buildFallbackSuggestions(activeChatNotes.text);
    if (fallback.length > 0) {
      setExamChatSuggestionsMap((prev) => ({
        ...prev,
        [activeNotesFingerprint]: prev[activeNotesFingerprint] ?? fallback,
      }));
    }

    let cancelled = false;
    setExamChatSuggestionsLoading(true);
    api
      .getExamSuggestions(activeChatNotes.text, explanationLanguage)
      .then((prompts) => {
        if (!cancelled && Array.isArray(prompts) && prompts.length > 0) {
          setExamChatSuggestionsMap((prev) => ({
            ...prev,
            [activeNotesFingerprint]: prompts.slice(0, 4),
          }));
        }
      })
      .catch(() => {
        // Keep local fallback suggestion chips when offline/unreachable
      })
      .finally(() => {
        if (!cancelled) setExamChatSuggestionsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeSection,
    activeChatNotes,
    activeNotesFingerprint,
    explanationLanguage,
  ]);

  const executeExamAnswer = useCallback(
    async (opts: {
      itemId: string;
      threadKey: string;
      question: string;
      marksChoice: ExamMarksChoice;
      style: AnswerStyle;
      notesText: string;
      clearDraftOnSuccess?: boolean;
    }): Promise<boolean> => {
      const numericMarks = opts.marksChoice === "auto" ? 5 : opts.marksChoice;
      const autoMarks = opts.marksChoice === "auto";
      try {
        const answer = await api.generateExamAnswer({
          questionId: opts.itemId,
          question: opts.question,
          marks: numericMarks,
          notes: opts.notesText,
          language: explanationLanguage,
          style: opts.style,
          autoMarks,
        });
        updateChatThread(opts.threadKey, (prev) =>
          prev.map((it) =>
            it.id === opts.itemId && it.kind === "answer"
              ? {
                  ...it,
                  answer,
                  marks: answer.marks || numericMarks,
                  loading: false,
                  error: null,
                }
              : it,
          ),
        );
        if (opts.clearDraftOnSuccess) setExamChatDraft("");
        setExamChatError(null);
        return true;
      } catch (err) {
        const msg =
          (err as Error).message ||
          "Could not generate an answer. Please tap Retry.";
        updateChatThread(opts.threadKey, (prev) =>
          prev.map((it) =>
            it.id === opts.itemId && it.kind === "answer"
              ? { ...it, loading: false, error: msg }
              : it,
          ),
        );
        setExamChatError(msg);
        return false;
      }
    },
    [explanationLanguage, updateChatThread],
  );

  const executeExamDoubt = useCallback(
    async (opts: {
      itemId: string;
      threadKey: string;
      question: string;
      style: AnswerStyle;
      notesText: string;
      priorThread: Array<{ role: "user" | "assistant"; text: string }>;
      clearDraftOnSuccess?: boolean;
    }): Promise<boolean> => {
      try {
        const res = await api.askExamDoubt({
          question: opts.question,
          notes: opts.notesText,
          language: explanationLanguage,
          style: opts.style,
          thread: opts.priorThread.slice(-6),
        });
        updateChatThread(opts.threadKey, (prev) =>
          prev.map((it) =>
            it.id === opts.itemId && it.kind === "doubt"
              ? {
                  ...it,
                  reply: res.answer,
                  groundedInSource: res.groundedInSource,
                  sources: res.sources ?? [],
                  loading: false,
                  error: null,
                }
              : it,
          ),
        );
        if (opts.clearDraftOnSuccess) setExamChatDraft("");
        setExamChatError(null);
        return true;
      } catch (err) {
        const msg =
          (err as Error).message ||
          "Could not answer your doubt. Please tap Retry.";
        updateChatThread(opts.threadKey, (prev) =>
          prev.map((it) =>
            it.id === opts.itemId && it.kind === "doubt"
              ? { ...it, loading: false, error: msg }
              : it,
          ),
        );
        setExamChatError(msg);
        return false;
      }
    },
    [explanationLanguage, updateChatThread],
  );

  const handleSendExamChat = useCallback(
    async (overrideMode?: ExamChatResolvedMode, overrideText?: string) => {
      const prompt = (overrideText ?? examChatDraft).trim();
      if (!activeChatNotes || activeChatNotes.text.trim().length < 20) {
        setExamChatError(
          "Attach notes first to get answers from your material.",
        );
        return;
      }
      if (prompt.length < 2 || examChatSending) return;

      const threadKey = activeChatThreadKey;
      const notesText = activeChatNotes.text;
      const style = examChatStyle;
      const marksChoice = examChatMarks;
      const numericMarks = marksChoice === "auto" ? 5 : marksChoice;

      setExamChatSending(true);
      setExamChatError(null);

      try {
        let resolvedMode: ExamChatResolvedMode;
        let detectedFromAuto = false;
        if (overrideMode) {
          resolvedMode = overrideMode;
        } else if (examChatMode === "auto") {
          detectedFromAuto = true;
          try {
            const cls = await api.classifyExamInput(
              prompt,
              explanationLanguage,
            );
            resolvedMode = cls.mode;
            setExamChatLastDetected({
              mode: cls.mode,
              reason: cls.reason,
              prompt,
            });
          } catch {
            const fallback = heuristicClassifyInput(prompt);
            resolvedMode = fallback.mode;
            setExamChatLastDetected({
              mode: fallback.mode,
              reason: fallback.reason,
              prompt,
            });
          }
        } else {
          resolvedMode = examChatMode;
          setExamChatLastDetected(null);
        }

        const itemId = `chat-${createClientId().slice(0, 10)}`;
        const now = new Date().toISOString();

        if (detectedFromAuto) {
          setExamChatLastDetected((prev) =>
            prev ? { ...prev, itemId } : prev,
          );
        }

        if (resolvedMode === "question") {
          const placeholder: ExamChatAnswerItem = {
            id: itemId,
            kind: "answer",
            question: prompt,
            marks: numericMarks,
            autoMarks: marksChoice === "auto",
            marksChoice,
            answer: null,
            loading: true,
            error: null,
            style,
            language: explanationLanguage,
            detectedFromAuto,
            createdAt: now,
          };
          updateChatThread(threadKey, (prev) => [...prev, placeholder]);
          window.requestAnimationFrame(() =>
            examChatBottomRef.current?.scrollIntoView({
              behavior: "smooth",
              block: "end",
            }),
          );
          await executeExamAnswer({
            itemId,
            threadKey,
            question: prompt,
            marksChoice,
            style,
            notesText,
            clearDraftOnSuccess: !overrideText,
          });
        } else {
          const priorThread = activeChatItems.flatMap((it) =>
            it.kind === "doubt" && it.reply
              ? [
                  { role: "user" as const, text: it.question },
                  { role: "assistant" as const, text: it.reply },
                ]
              : [],
          );
          const placeholder: ExamChatDoubtItem = {
            id: itemId,
            kind: "doubt",
            question: prompt,
            reply: "",
            groundedInSource: true,
            sources: [],
            loading: true,
            error: null,
            language: explanationLanguage,
            style,
            detectedFromAuto,
            createdAt: now,
          };
          updateChatThread(threadKey, (prev) => [...prev, placeholder]);
          window.requestAnimationFrame(() =>
            examChatBottomRef.current?.scrollIntoView({
              behavior: "smooth",
              block: "end",
            }),
          );
          await executeExamDoubt({
            itemId,
            threadKey,
            question: prompt,
            style,
            notesText,
            priorThread,
            clearDraftOnSuccess: !overrideText,
          });
        }
      } finally {
        setExamChatSending(false);
      }
    },
    [
      activeChatItems,
      activeChatNotes,
      activeChatThreadKey,
      examChatDraft,
      examChatMarks,
      examChatMode,
      examChatSending,
      examChatStyle,
      executeExamAnswer,
      executeExamDoubt,
      explanationLanguage,
      updateChatThread,
    ],
  );

  const handleSaveChatAnswerToPlan = useCallback(
    (item: ExamChatAnswerItem) => {
      if (!item.answer) return;
      const now = new Date().toISOString();
      const targetPlan =
        activeExamPlan ?? createEmptyExamPlan(anonymousSessionId);
      const existingClusters = targetPlan.questions?.clusters ?? [];
      const newClusterId = `manual-${createClientId().slice(0, 8)}`;
      const cluster: ExamQuestionCluster = {
        id: newClusterId,
        question: item.question,
        unit: "Added by me",
        marks: item.answer.marks || item.marks,
        totalMarks: item.answer.marks || item.marks,
        yearsAppeared: [],
        yearsCount: 0,
        occurrences: 1,
        inSyllabus: true,
        priorityScore: 70,
        tag: "should",
        evidenceLine: "Added by me",
        members: [
          {
            text: item.question,
            marks: item.answer.marks || item.marks,
            year: null,
            source: "notes",
            unit: "Added by me",
          },
        ],
      };
      const nextClusters = [...existingClusters, cluster];
      const nextUnits = Array.from(new Set(nextClusters.map((c) => c.unit)));
      const nextResult = targetPlan.questions
        ? {
            ...targetPlan.questions,
            clusters: nextClusters,
            units: nextUnits,
            totalExtracted: nextClusters.length,
          }
        : {
            subjectName:
              targetPlan.subjectName ||
              activeChatNotes?.name ||
              "My Exam Notes",
            examDate: targetPlan.examDate || "",
            paperTotalMarks: Math.max(
              20,
              nextClusters.reduce((s, c) => s + c.marks, 0),
            ),
            usedPastPapers: false,
            hasQuestionBank: false,
            hasSyllabus: false,
            rankingNote: "Questions added manually from your notes.",
            totalExtracted: nextClusters.length,
            units: nextUnits,
            clusters: nextClusters,
            language: explanationLanguage,
            generatedAt: now,
          };

      const nextPlan: ExamSprintPlanRecord = {
        ...targetPlan,
        subjectName:
          targetPlan.subjectName || activeChatNotes?.name || "My Exam Notes",
        sources: targetPlan.sources.notes.trim()
          ? targetPlan.sources
          : {
              ...targetPlan.sources,
              notes: activeChatNotes?.text || "",
              notesFileName: activeChatNotes?.name,
            },
        updatedAt: now,
        questions: nextResult,
        answers: {
          ...targetPlan.answers,
          [`${newClusterId}::${item.answer.language}`]: {
            ...item.answer,
            questionId: newClusterId,
          },
        },
        studyStatus: item.confidence
          ? { ...targetPlan.studyStatus, [newClusterId]: item.confidence }
          : targetPlan.studyStatus,
        paperPattern: extractPaperPattern(nextResult),
      };
      handleSaveExamPlan(nextPlan);
      handleSelectExamPlan(nextPlan.id);
      updateChatThread(activeChatThreadKey, (prev) =>
        prev.map((it) =>
          it.id === item.id && it.kind === "answer"
            ? { ...it, savedToPlan: true }
            : it,
        ),
      );
    },
    [
      activeChatNotes,
      activeChatThreadKey,
      activeExamPlan,
      anonymousSessionId,
      explanationLanguage,
      handleSaveExamPlan,
      handleSelectExamPlan,
      updateChatThread,
    ],
  );

  const handleTurnDoubtIntoAnswer = useCallback(
    async (doubtItem: ExamChatDoubtItem) => {
      if (!activeChatNotes || examChatSending) return;
      const newId = `chat-${createClientId().slice(0, 10)}`;
      const marksChoice = examChatMarks;
      const numericMarks = marksChoice === "auto" ? 5 : marksChoice;
      const placeholder: ExamChatAnswerItem = {
        id: newId,
        kind: "answer",
        question: doubtItem.question,
        marks: numericMarks,
        autoMarks: marksChoice === "auto",
        marksChoice,
        answer: null,
        loading: true,
        error: null,
        style: "exam",
        language: explanationLanguage,
        createdAt: new Date().toISOString(),
      };
      updateChatThread(activeChatThreadKey, (prev) => [
        ...prev.map((it) =>
          it.id === doubtItem.id && it.kind === "doubt"
            ? { ...it, convertedAnswerId: newId }
            : it,
        ),
        placeholder,
      ]);
      window.requestAnimationFrame(() =>
        examChatBottomRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "end",
        }),
      );
      setExamChatSending(true);
      try {
        await executeExamAnswer({
          itemId: newId,
          threadKey: activeChatThreadKey,
          question: doubtItem.question,
          marksChoice,
          style: "exam",
          notesText: activeChatNotes.text,
        });
      } finally {
        setExamChatSending(false);
      }
    },
    [
      activeChatNotes,
      activeChatThreadKey,
      examChatMarks,
      examChatSending,
      executeExamAnswer,
      explanationLanguage,
      updateChatThread,
    ],
  );

  const handleSwitchChatItemMode = useCallback(
    async (item: ExamChatItem) => {
      if (!activeChatNotes || examChatSending) return;
      const nextMode: ExamChatResolvedMode =
        item.kind === "answer" ? "doubt" : "question";
      updateChatThread(activeChatThreadKey, (prev) =>
        prev.filter((it) => it.id !== item.id),
      );
      await handleSendExamChat(nextMode, item.question);
    },
    [
      activeChatNotes,
      activeChatThreadKey,
      examChatSending,
      handleSendExamChat,
      updateChatThread,
    ],
  );

  // Right panel in Exam is visible only when something is selected
  const showExamRightPanel = Boolean(
    activeExamPlan ||
    examSprintAnswerOpen ||
    quickReaderOpen ||
    activeChatReaderItem ||
    tutorSentence,
  );

  // Keep the onboarding return after every hook so the hook order stays stable.
  if (showOnboarding || !completedOnboarding) {
    return <Onboarding onContinue={handleContinue} />;
  }

  return (
    <MotionConfig reducedMotion="user">
      <BrandSplash />
      <div className="flex min-h-screen flex-col bg-transparent text-[#0F172A] lg:h-screen lg:overflow-hidden">
        <AppHeader
          activeSection={activeSection}
          switchSection={switchSection}
          learningTabRef={learningTabRef}
          examTabRef={examTabRef}
          handleSectionKeyDown={handleSectionKeyDown}
          setCommandPaletteOpen={setCommandPaletteOpen}
          focusMode={focusMode}
          setFocusMode={setFocusMode}
          setShortcutsHelpOpen={setShortcutsHelpOpen}
          showExamRightPanel={showExamRightPanel}
          examRightTab={examRightTab}
          setExamRightDrawerOpen={setExamRightDrawerOpen}
        />

        {/* SECTION 1: LEARNING (mounted permanently to preserve state & scroll) */}
        <div
          id="section-panel-learning"
          role="tabpanel"
          aria-labelledby="section-tab-learning"
          className={
            activeSection === "learning"
              ? `flex min-h-0 flex-1 flex-col lg:grid lg:overflow-hidden ${
                  focusMode
                    ? "lg:grid-cols-[minmax(0,1fr)]"
                    : active
                      ? "lg:grid-cols-[300px_minmax(0,1fr)_420px]"
                      : "lg:grid-cols-[300px_minmax(0,1fr)]"
                }`
              : "hidden"
          }
        >
          <div className={focusMode ? "hidden" : "contents"}>
            <Sidebar
              sessions={sessions}
              activeId={active?.id || null}
              onSelect={(id) => void handleSelect(id)}
              onDelete={(id) => void handleDelete(id)}
              onCreate={handleCreate}
              onReplayIntro={() => setShowOnboarding(true)}
              creating={creating}
              sessionsLoading={sessionsLoading}
              mode={active?.mode ?? "learning"}
              onSetMode={handleFlowSetMode}
            />
          </div>

          {active ? (
            <>
              <DocumentPane
                key={active.id}
                session={active}
                flow={
                  {
                    session: active,
                    busy: flowBusy,
                    error: flowError,
                    onOpenNode: handleFlowOpenNode,
                    onClearNodeTag: handleFlowClearNodeTag,
                    onCompleteNode: handleFlowCompleteNode,
                    onReopenNode: handleFlowReopenNode,
                    onSendChat: handleFlowSendChat,
                    onRevise: handleRevise,
                    onGenerateExamSprint: handleFlowGenerateExamSprint,
                    onPinDoubt: handlePinDoubt,
                    onContinuePart: handleFlowOpenNode,
                  } satisfies LearningFlowProps
                }
                pdfUrl={pdfUrl}
                selectedTargets={selectedTargets}
                onToggleTarget={handleToggleTarget}
                onRevise={handleRevise}
                onRegenerate={handleRegenerate}
                revising={revising}
                onPrepareExam={handlePrepareExamFromSession}
                scrollToTopicQuery={scrollToTopicQuery}
              />
              <div
                className={
                  focusMode
                    ? "hidden"
                    : "flex min-h-0 min-w-0 flex-col border-t border-[#E2E8F0] lg:h-full lg:border-l lg:border-t-0"
                }
              >
                <DoubtSolverPane
                  key={`${active.id}-study-pane`}
                  session={active}
                  pinned={pinnedDoubt}
                  onClearPinned={() => setPinnedDoubt(null)}
                  asking={asking}
                  onAsk={handleFlowAskDoubt}
                />
              </div>
            </>
          ) : (
            <main className="flex min-h-[70vh] items-center justify-center px-5 py-10 lg:min-h-0">
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="w-full max-w-lg rounded-[16px] border border-[#E2E8F0] bg-white p-8 text-center elev-soft sm:p-10"
              >
                <EmptyBookIllustration className="mx-auto h-16 w-20" />
                <h1 className="mt-5 font-display text-[22px] font-bold tracking-[-0.02em] text-[#0F172A] text-balance">
                  A calm place to master concepts
                </h1>
                <p className="mt-3 text-[15px] leading-6 text-slate-600">
                  Pick a saved session on the left, or start a new one. Type any
                  topic, or attach a PDF, PPTX, or TXT file. The track and
                  roadmap are built from your request.
                </p>
                <div className="mt-6 rounded-[12px] border border-[#E2E8F0] bg-[#F7FAFC] px-4 py-3 text-left">
                  <p className="font-mono text-[12px] font-medium uppercase tracking-[0.12em] text-slate-500">
                    Example prompt
                  </p>
                  <p className="mt-1.5 font-mono text-[13px] leading-5 text-[#0F172A]">
                    I want to learn System Design
                  </p>
                </div>
                <p className="mt-5 text-[12px] leading-4 text-slate-500">
                  Your roadmap, study document, doubt thread, and question bank
                  open here after you choose or create a session. AI outputs may
                  contain errors; verify critical details.
                </p>
              </motion.div>
            </main>
          )}
        </div>

        {/* SECTION 2: EXAM (mounted permanently to preserve state & open plans) */}
        <div
          id="section-panel-exam"
          role="tabpanel"
          aria-labelledby="section-tab-exam"
          className={
            activeSection === "exam"
              ? "flex min-h-0 flex-1 flex-col bg-[#F7FAFC] min-[1100px]:flex-row min-[1100px]:overflow-hidden"
              : "hidden"
          }
        >
          <div className={focusMode ? "hidden" : "contents"}>
            <ExamPlansSidebar
              plans={examPlans}
              activePlanId={activeExamPlan?.id ?? null}
              onNewPlan={() =>
                sendExamCommand({ action: "setup", tick: Date.now() })
              }
              onOpenPlan={(plan) => {
                handleSelectExamPlan(plan.id);
                setExamRightTab("readiness");
                sendExamCommand({
                  action: "open",
                  planId: plan.id,
                  tick: Date.now(),
                });
              }}
              onDuplicatePlan={(plan) => {
                const copy = handleDuplicateExamPlan(plan);
                handleSelectExamPlan(copy.id);
                sendExamCommand({
                  action: "open",
                  planId: copy.id,
                  tick: Date.now(),
                });
              }}
              onArchivePlan={handleArchiveExamPlan}
              onRestorePlan={handleRestoreExamPlan}
              onDeletePlan={handleDeleteExamPlan}
              onLoadSampleExam={handleLoadSampleExamDirect}
            />
          </div>

          {/* Center Exam area with Exam Sprint | Quick Answers sub-tab bar */}
          <main className="flex min-h-0 min-w-0 flex-1 flex-col min-[1100px]:overflow-hidden">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] bg-white px-4 sm:px-6 py-2.5">
              <div
                role="tablist"
                aria-label="Exam views"
                className="relative inline-flex items-center gap-1 rounded-[10px] border border-[#E2E8F0] bg-[#F7FAFC] p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={examSubTab === "sprint"}
                  onClick={() => setExamSubTab("sprint")}
                  className={`relative z-10 rounded-[8px] px-3.5 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    examSubTab === "sprint"
                      ? "text-[#0F172A]"
                      : "text-slate-600 hover:text-[#0F172A]"
                  }`}
                >
                  {examSubTab === "sprint" ? (
                    <motion.span
                      layoutId="exam-subtab-pill"
                      transition={{
                        type: "spring",
                        stiffness: 440,
                        damping: 34,
                      }}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 -z-10 rounded-[8px] bg-[#00BFFF] elev-hairline"
                    />
                  ) : null}
                  Exam Sprint
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={examSubTab === "answers"}
                  onClick={() => setExamSubTab("answers")}
                  className={`relative z-10 rounded-[8px] px-3.5 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    examSubTab === "answers"
                      ? "text-[#0F172A]"
                      : "text-slate-600 hover:text-[#0F172A]"
                  }`}
                >
                  {examSubTab === "answers" ? (
                    <motion.span
                      layoutId="exam-subtab-pill"
                      transition={{
                        type: "spring",
                        stiffness: 440,
                        damping: 34,
                      }}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 -z-10 rounded-[8px] bg-[#00BFFF] elev-hairline"
                    />
                  ) : null}
                  Quick Answers
                </button>
              </div>

              {showExamRightPanel ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setExamRightTab("tutor");
                      setExamRightDrawerOpen(true);
                    }}
                    className={`hidden sm:inline-flex min-[1100px]:hidden items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      examRightTab === "tutor"
                        ? "border-[#00BFFF] bg-[#87CEFA]/20 text-[#0F172A]"
                        : "border-[#E2E8F0] bg-white text-slate-700"
                    }`}
                  >
                    Line Tutor
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExamRightTab("readiness");
                      setExamRightDrawerOpen(true);
                    }}
                    className={`hidden sm:inline-flex min-[1100px]:hidden items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      examRightTab === "readiness"
                        ? "border-[#00BFFF] bg-[#87CEFA]/20 text-[#0F172A]"
                        : "border-[#E2E8F0] bg-white text-slate-700"
                    }`}
                  >
                    Readiness
                  </button>
                </div>
              ) : null}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-6 py-5">
              <div className="mx-auto max-w-5xl">
                {activeChatReaderItem && activeChatReaderItem.answer ? (
                  <ExamAnswerPanel
                    t={t}
                    question={{
                      id: activeChatReaderItem.id,
                      question: activeChatReaderItem.question,
                      unit: "Added by me",
                      marks:
                        activeChatReaderItem.answer.marks ||
                        activeChatReaderItem.marks,
                      totalMarks:
                        activeChatReaderItem.answer.marks ||
                        activeChatReaderItem.marks,
                      yearsAppeared: [],
                      yearsCount: 0,
                      occurrences: 1,
                      inSyllabus: true,
                      priorityScore: 70,
                      tag: "should",
                      evidenceLine: "Added by me",
                      members: [],
                    }}
                    notes={activeChatNotes?.text || ""}
                    answer={activeChatReaderItem.answer}
                    loading={Boolean(activeChatReaderItem.loading)}
                    error={activeChatReaderItem.error ?? null}
                    confidence={activeChatReaderItem.confidence}
                    explanationLanguage={explanationLanguage}
                    onChangeLanguage={handleChangeLanguage}
                    onRegenerate={() => {
                      if (!activeChatNotes) return;
                      updateChatThread(activeChatThreadKey, (prev) =>
                        prev.map((it) =>
                          it.id === activeChatReaderItem.id &&
                          it.kind === "answer"
                            ? { ...it, loading: true, error: null }
                            : it,
                        ),
                      );
                      void executeExamAnswer({
                        itemId: activeChatReaderItem.id,
                        threadKey: activeChatThreadKey,
                        question: activeChatReaderItem.question,
                        marksChoice: activeChatReaderItem.marksChoice,
                        style: activeChatReaderItem.style,
                        notesText: activeChatNotes.text,
                      });
                    }}
                    onSetConfidence={(status) =>
                      updateChatThread(activeChatThreadKey, (prev) =>
                        prev.map((it) =>
                          it.id === activeChatReaderItem.id &&
                          it.kind === "answer"
                            ? { ...it, confidence: status }
                            : it,
                        ),
                      )
                    }
                    onBack={() => setExamChatReaderItemId(null)}
                    selectionCounts={selectionCounts}
                    savedConcepts={savedConcepts}
                    onRecordSelection={handleRecordSelection}
                    onSaveConcept={handleSaveConcept}
                    onToggleConceptStatus={handleToggleConceptStatus}
                    externalLineLens
                    selectedSentenceExternal={tutorSentence}
                    onSelectSentenceExternal={(sentence, ctx, topic) =>
                      void runExamLineTutor(sentence, ctx, topic)
                    }
                  />
                ) : (
                  <>
                    <div className={examSubTab === "sprint" ? "" : "hidden"}>
                      <Suspense fallback={<div className="p-4 text-xs text-slate-500">Loading Exam Sprint...</div>}>
                      <ExamSprintView
                        initialMode={activeExamPlan ? "active" : "list"}
                        t={t}
                        uiLanguage={explanationLanguage}
                        explanationLanguage={explanationLanguage}
                        anonymousSessionId={anonymousSessionId}
                        plans={examPlans}
                        activePlanId={activeExamPlan?.id ?? null}
                        onSelectPlan={handleSelectExamPlan}
                        onSavePlan={handleSaveExamPlan}
                        onDuplicatePlan={handleDuplicateExamPlan}
                        onRenamePlan={handleRenameExamPlan}
                        onArchivePlan={handleArchiveExamPlan}
                        onRestorePlan={handleRestoreExamPlan}
                        onDeletePlan={handleDeleteExamPlan}
                        onChangeLanguage={handleChangeLanguage}
                        selectionCounts={selectionCounts}
                        savedConcepts={savedConcepts}
                        quizAttempts={quizAttempts}
                        practicingUnit={practicingUnit}
                        onPracticeUnit={(unit, mustDo, allUnit, notes) =>
                          void handlePracticeUnit(unit, mustDo, allUnit, notes)
                        }
                        onPracticeMultipleUnits={(opts) =>
                          void handlePracticeMultipleUnits(opts)
                        }
                        onRecordSelection={handleRecordSelection}
                        onSaveConcept={handleSaveConcept}
                        onToggleConceptStatus={handleToggleConceptStatus}
                        externalLineLens
                        selectedSentenceExternal={tutorSentence}
                        onSelectSentenceExternal={(sentence, ctx, topic) =>
                          void runExamLineTutor(sentence, ctx, topic)
                        }
                        onOpenInLearning={(sessionId, unit, question) =>
                          void handleOpenInLearning(sessionId, unit, question)
                        }
                        onAnswerModeChange={setExamSprintAnswerOpen}
                        externalCommand={examCommand}
                      />
                      </Suspense>
                    </div>

                    <div className={examSubTab === "answers" ? "" : "hidden"}>
                      <QuickAnswersPanel
                        t={t}
                        defaultTitle={answersTitle}
                        defaultContent={answersMaterial}
                        explanationLanguage={explanationLanguage}
                        onChangeLanguage={handleChangeLanguage}
                        answersData={answersData}
                        onUpdateAnswersData={handleUpdateAnswersData}
                        examPlans={examPlans}
                        onSaveQuestionToPlan={handleSaveQuestionToPlan}
                        onGoToLearning={() => switchSection("learning")}
                        onLoadDemo={handleLoadSampleExamDirect}
                        selectionCounts={selectionCounts}
                        savedConcepts={savedConcepts}
                        onRecordSelection={handleRecordSelection}
                        onSaveConcept={handleSaveConcept}
                        onToggleConceptStatus={handleToggleConceptStatus}
                        selectedSentenceExternal={tutorSentence}
                        onSelectSentenceExternal={(sentence, ctx, topic) =>
                          void runExamLineTutor(sentence, ctx, topic)
                        }
                        onReaderOpenChange={setQuickReaderOpen}
                      />
                    </div>

                    {/* Manual Answer Cards & Grounded Doubt Replies + Collapsible Chat History */}
                    <ExamChatFeed
                      items={activeChatItems}
                      hasActivePlan={Boolean(activeExamPlan)}
                      notesName={activeChatNotes?.name || "your notes"}
                      onOpenLineReader={(item) =>
                        setExamChatReaderItemId(item.id)
                      }
                      onRegenerateAnswer={(item) => {
                        if (!activeChatNotes || examChatSending) return;
                        updateChatThread(activeChatThreadKey, (prev) =>
                          prev.map((it) =>
                            it.id === item.id && it.kind === "answer"
                              ? { ...it, loading: true, error: null }
                              : it,
                          ),
                        );
                        setExamChatSending(true);
                        void executeExamAnswer({
                          itemId: item.id,
                          threadKey: activeChatThreadKey,
                          question: item.question,
                          marksChoice: item.marksChoice,
                          style: item.style,
                          notesText: activeChatNotes.text,
                        }).finally(() => setExamChatSending(false));
                      }}
                      onSaveToPlan={handleSaveChatAnswerToPlan}
                      onSetConfidence={(itemId, status) =>
                        updateChatThread(activeChatThreadKey, (prev) =>
                          prev.map((it) =>
                            it.id === itemId && it.kind === "answer"
                              ? { ...it, confidence: status }
                              : it,
                          ),
                        )
                      }
                      onRetryItem={(item) => {
                        if (!activeChatNotes || examChatSending) return;
                        updateChatThread(activeChatThreadKey, (prev) =>
                          prev.map((it) =>
                            it.id === item.id
                              ? { ...it, loading: true, error: null }
                              : it,
                          ),
                        );
                        setExamChatSending(true);
                        if (item.kind === "answer") {
                          void executeExamAnswer({
                            itemId: item.id,
                            threadKey: activeChatThreadKey,
                            question: item.question,
                            marksChoice: item.marksChoice,
                            style: item.style,
                            notesText: activeChatNotes.text,
                          }).finally(() => setExamChatSending(false));
                        } else {
                          const prior = activeChatItems
                            .filter(
                              (it) =>
                                it.id !== item.id &&
                                it.kind === "doubt" &&
                                it.reply,
                            )
                            .flatMap((it) =>
                              it.kind === "doubt"
                                ? [
                                    {
                                      role: "user" as const,
                                      text: it.question,
                                    },
                                    {
                                      role: "assistant" as const,
                                      text: it.reply,
                                    },
                                  ]
                                : [],
                            );
                          void executeExamDoubt({
                            itemId: item.id,
                            threadKey: activeChatThreadKey,
                            question: item.question,
                            style: item.style,
                            notesText: activeChatNotes.text,
                            priorThread: prior,
                          }).finally(() => setExamChatSending(false));
                        }
                      }}
                      onSwitchItemMode={(item) =>
                        void handleSwitchChatItemMode(item)
                      }
                      onTurnDoubtIntoAnswer={(item) =>
                        void handleTurnDoubtIntoAnswer(item)
                      }
                      onHighlightSource={(src) => setExamHighlightSource(src)}
                      onDeleteItem={(itemId) => {
                        if (examChatReaderItemId === itemId)
                          setExamChatReaderItemId(null);
                        updateChatThread(activeChatThreadKey, (prev) =>
                          prev.filter((it) => it.id !== itemId),
                        );
                      }}
                      onClearThread={() => {
                        setExamChatReaderItemId(null);
                        updateChatThread(activeChatThreadKey, () => []);
                      }}
                    />
                    <div ref={examChatBottomRef} />
                  </>
                )}
              </div>
            </div>

            {/* Bottom-docked Exam Chat Composer (NEVER on top, pinned above footer line) */}
            <ExamChatComposer
              mode={examChatMode}
              onModeChange={(next) => {
                setExamChatMode(next);
                if (next !== "auto") setExamChatLastDetected(null);
              }}
              lastDetectedMode={
                examChatLastDetected
                  ? {
                      mode: examChatLastDetected.mode,
                      reason: examChatLastDetected.reason,
                      prompt: examChatLastDetected.prompt,
                    }
                  : null
              }
              onSwitchLastDetected={(nextMode) => {
                if (!examChatLastDetected) return;
                const targetItem = examChatLastDetected.itemId
                  ? activeChatItems.find(
                      (i) => i.id === examChatLastDetected.itemId,
                    )
                  : null;
                if (targetItem) {
                  void handleSwitchChatItemMode(targetItem);
                } else {
                  void handleSendExamChat(
                    nextMode,
                    examChatLastDetected.prompt,
                  );
                }
              }}
              marks={examChatMarks}
              onMarksChange={setExamChatMarks}
              draft={examChatDraft}
              onDraftChange={setExamChatDraft}
              style={examChatStyle}
              onStyleChange={(nextStyle) => {
                setExamChatStyle(nextStyle);
                if (answersData) {
                  handleUpdateAnswersData({
                    ...answersData,
                    style: nextStyle,
                    updatedAt: new Date().toISOString(),
                  });
                }
              }}
              explanationLanguage={explanationLanguage}
              activeNotes={activeChatNotes}
              hasCustomAttachment={Boolean(examChatCustomNotes)}
              onAttachNotes={(source) => {
                setExamChatCustomNotes(source);
                setExamChatError(null);
              }}
              onClearCustomAttachment={() => setExamChatCustomNotes(null)}
              suggestedPrompts={
                activeNotesFingerprint
                  ? (examChatSuggestionsMap[activeNotesFingerprint] ?? [])
                  : []
              }
              suggestionsLoading={examChatSuggestionsLoading}
              sending={examChatSending}
              sendError={examChatError}
              onRetrySend={() => void handleSendExamChat()}
              onDismissError={() => setExamChatError(null)}
              onSend={() => void handleSendExamChat()}
            />

            {/* Subtle footer line beneath the bottom-docked composer */}
            <footer className="shrink-0 flex items-center justify-between gap-2 border-t border-[#E2E8F0] bg-white px-4 py-1.5 text-[10.5px] text-slate-400">
              <span>Grounded strictly in your attached notes</span>
              <span className="hidden sm:inline">
                AI outputs may contain errors; verify critical details before
                exams.
              </span>
            </footer>
          </main>

          {/* Right Panel (380px on >=1100px, drawer on <1100px) */}
          <div className={focusMode ? "hidden" : "contents"}>
            <ExamRightPanel
              t={t}
              activeTab={examRightTab}
              onTabChange={setExamRightTab}
              open={showExamRightPanel}
              drawerOpen={examRightDrawerOpen}
              onCloseDrawer={() => setExamRightDrawerOpen(false)}
              selectedSentence={tutorSentence}
              selectedTopic={tutorTopic}
              selectedContext={tutorContext}
              explanation={tutorExplanation}
              lensLoading={tutorLoading}
              lensError={tutorError}
              onRetryLineLens={() => {
                if (tutorSentence) {
                  void runExamLineTutor(
                    tutorSentence,
                    tutorContext,
                    tutorTopic,
                  );
                }
              }}
              explanationLanguage={explanationLanguage}
              selectionCounts={selectionCounts}
              savedConcepts={savedConcepts}
              activePlanId={activeExamPlan?.id ?? null}
              onSaveConcept={handleSaveConcept}
              onToggleConceptStatus={handleToggleConceptStatus}
              followUps={activeTutorFollowUps}
              followUpLoading={tutorFollowUpLoading}
              followUpError={tutorFollowUpError}
              onSendFollowUp={handleSendTutorFollowUp}
              activePlan={activeExamPlan}
              readiness={examReadiness}
              confidenceMap={activeExamPlan?.studyStatus ?? {}}
              practicingUnit={practicingUnit}
              onPracticeUnit={(unit, mustDo) => {
                if (!activeExamPlan) return;
                const allUnit =
                  activeExamPlan.questions?.clusters.filter(
                    (q) => q.unit === unit,
                  ) ?? [];
                void handlePracticeUnit(
                  unit,
                  mustDo,
                  allUnit,
                  activeExamPlan.sources.notes,
                );
              }}
              onOpenQuestion={(q) => {
                if (!activeExamPlan) return;
                setExamSubTab("sprint");
                sendExamCommand({
                  action: "question",
                  planId: activeExamPlan.id,
                  question: q,
                  tick: Date.now(),
                });
              }}
            />
          </div>
        </div>

        {/* Topic-wise Practice Quiz Modal (shows per-topic score & updates readiness) */}
        {practiceQuiz ? (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            aria-label={practiceQuiz.title}
          >
            <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
              <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-[#0F172A] truncate">
                    {practiceQuiz.title}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {practiceQuiz.questions.length} questions ·{" "}
                    {practiceQuiz.difficulty}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPracticeQuiz(null)}
                  aria-label="Close quiz"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-[#F7FAFC] hover:text-[#0F172A] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
                {practiceQuizNotice ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    {practiceQuizNotice}
                  </div>
                ) : null}

                {practiceQuizGraded ? (
                  <div className="rounded-xl border border-[#40E0D0] bg-[#40E0D0]/15 px-4 py-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-[#0f766e]">
                          Practice result saved · readiness updated
                        </p>
                        <p className="mt-0.5 text-[22px] font-bold font-mono tabular-nums text-[#0F172A]">
                          <CountUpNumber
                            value={
                              practiceQuiz.questions.filter(
                                (q) =>
                                  practiceQuizAnswers[q.id] === q.correctIndex,
                              ).length
                            }
                          />{" "}
                          / {practiceQuiz.questions.length}
                          <span className="ml-2 text-[15px] font-semibold text-slate-600">
                            (
                            <CountUpNumber
                              value={
                                practiceQuiz.questions.length > 0
                                  ? Math.round(
                                      (practiceQuiz.questions.filter(
                                        (q) =>
                                          practiceQuizAnswers[q.id] ===
                                          q.correctIndex,
                                      ).length /
                                        practiceQuiz.questions.length) *
                                        100,
                                    )
                                  : 0
                              }
                              suffix="%"
                            />
                            )
                          </span>
                        </p>
                      </div>
                      <CheckCircle2 className="h-6 w-6 text-[#0f766e]" />
                    </div>

                    {practiceQuizTopicBreakdown.length > 0 ? (
                      <div className="border-t border-[#40E0D0]/40 pt-2.5 space-y-2">
                        <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#0f766e]">
                          Score by topic
                        </p>
                        {practiceQuizTopicBreakdown.map((item) => (
                          <div key={item.topic} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-[#0F172A]">
                                {item.topic}
                              </span>
                              <span className="font-mono tabular-nums text-slate-600">
                                {item.correct}/{item.total} ({item.pct}%)
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  item.pct >= 60
                                    ? "bg-[#40E0D0]"
                                    : "bg-amber-500"
                                }`}
                                style={{ width: `${item.pct}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {practiceQuiz.questions.map((q, idx) => {
                  const chosen = practiceQuizAnswers[q.id];
                  return (
                    <div
                      key={q.id}
                      className="rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        {q.topic ? (
                          <span className="rounded-md border border-[#87CEFA]/70 bg-[#87CEFA]/20 px-2 py-0.5 text-[10px] font-semibold text-[#0369a1]">
                            {q.topic}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-sm font-medium text-[#0F172A]">
                        <span className="font-mono text-xs text-slate-500 mr-1.5">
                          {idx + 1}.
                        </span>
                        {q.question}
                      </p>
                      <div className="space-y-1.5">
                        {q.options.map((opt, optIdx) => {
                          const isChosen = chosen === optIdx;
                          const isCorrect = optIdx === q.correctIndex;
                          let cls =
                            "border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#87CEFA]";
                          if (practiceQuizGraded) {
                            if (isCorrect) {
                              cls =
                                "border-[#40E0D0] bg-[#40E0D0]/15 text-[#0F172A]";
                            } else if (isChosen) {
                              cls = "border-red-300 bg-red-50 text-red-800";
                            }
                          } else if (isChosen) {
                            cls =
                              "border-[#00BFFF] bg-[#87CEFA]/25 text-[#0F172A]";
                          }
                          return (
                            <button
                              key={`${q.id}-${optIdx}`}
                              type="button"
                              disabled={practiceQuizGraded}
                              onClick={() =>
                                setPracticeQuizAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: optIdx,
                                }))
                              }
                              className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer disabled:cursor-default ${cls}`}
                            >
                              <span className="font-mono font-semibold text-slate-500 shrink-0">
                                {String.fromCharCode(65 + optIdx)}.
                              </span>
                              <span className="flex-1">{opt}</span>
                              {practiceQuizGraded && isCorrect ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                              ) : null}
                              {practiceQuizGraded && isChosen && !isCorrect ? (
                                <XCircle className="h-3.5 w-3.5 text-red-600 shrink-0" />
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                      {practiceQuizGraded ? (
                        <p className="text-xs text-slate-600 pt-1 leading-relaxed">
                          <span className="font-semibold text-[#0F172A]">
                            Why:{" "}
                          </span>
                          {q.explanation}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#E2E8F0] px-5 py-3">
                <button
                  type="button"
                  onClick={() => setPracticeQuiz(null)}
                  className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F7FAFC] cursor-pointer"
                >
                  {practiceQuizGraded ? "Done" : "Cancel"}
                </button>
                {!practiceQuizGraded ? (
                  <button
                    type="button"
                    onClick={handleSubmitPracticeQuiz}
                    className="rounded-lg bg-[#00BFFF] px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#00a6e0] cursor-pointer"
                  >
                    Check answers
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {/* Undo toast after deleting an exam plan */}
        <AnimatePresence>
          {undoDeletedPlan ? (
            <motion.div
              key="undo-toast"
              role="status"
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-[16px] border border-[#E2E8F0] bg-white px-4 py-2.5 text-[12px] text-[#0F172A] elev-lifted"
            >
              <span>
                Deleted{" "}
                <strong>
                  {undoDeletedPlan.subjectName || "Untitled Exam"}
                </strong>
                .
              </span>
              <button
                type="button"
                onClick={handleUndoDeletePlan}
                className="inline-flex items-center gap-1 rounded-[10px] bg-[#00BFFF] px-2.5 py-1 text-[12px] font-semibold text-[#0F172A] hover:bg-[#00a6e0] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                Undo
              </button>
              <button
                type="button"
                onClick={() => setUndoDeletedPlan(null)}
                aria-label="Dismiss"
                className="rounded-[8px] p-1 text-slate-400 hover:bg-[#F7FAFC] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <AnimatePresence>
          {loadError ? (
            <motion.div
              key="load-error-toast"
              role="alert"
              initial={{ opacity: 0, y: -12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className="fixed left-1/2 top-16 z-50 flex max-w-[92vw] -translate-x-1/2 items-start gap-2 rounded-[16px] border border-rose-200 bg-white px-4 py-2.5 text-[12px] text-rose-700 elev-lifted"
            >
              <span className="min-w-0 flex-1">{loadError}</span>
              <button
                type="button"
                onClick={() => setLoadError(null)}
                aria-label="Dismiss error"
                className="rounded-[8px] p-0.5 text-rose-400 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* Source highlight modal for clicked doubt source chips */}
        {examHighlightSource && activeChatNotes ? (
          <NotesHighlightModal
            notesName={activeChatNotes.name}
            notesText={activeChatNotes.text}
            highlight={examHighlightSource}
            onClose={() => setExamHighlightSource(null)}
          />
        ) : null}

        <CommandPalette
          open={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
          sessions={sessions}
          plans={examPlans}
          onSwitchSection={switchSection}
          onSelectSession={(id) => {
            switchSection("learning");
            void handleSelect(id);
          }}
          onSelectPlan={(plan) => {
            switchSection("exam");
            handleSelectExamPlan(plan.id);
            setExamRightTab("readiness");
            sendExamCommand({
              action: "open",
              planId: plan.id,
              tick: Date.now(),
            });
          }}
          onToggleFocus={() => setFocusMode((prev) => !prev)}
          onOpenShortcuts={() => setShortcutsHelpOpen(true)}
        />

        <ShortcutsHelpModal
          open={shortcutsHelpOpen}
          onClose={() => setShortcutsHelpOpen(false)}
        />
      </div>
    </MotionConfig>
  );
}
