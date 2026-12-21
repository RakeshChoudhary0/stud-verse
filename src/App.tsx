import { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { Onboarding } from './components/workspace/Onboarding';
import { Sidebar } from './components/workspace/Sidebar';
import { DocumentPane } from './components/workspace/DocumentPane';
import { AssistantPane } from './components/workspace/AssistantPane';
import { workspaceApi } from './lib/workspaceApi';
import {
  latestVersion,
  type AssistantTab,
  type DoubtMode,
  type DoubtThreadMessage,
  type QuizAttemptRecord,
  type SessionSummary,
  type TargetRef,
  type WorkspaceSession,
} from './types/workspace';

const ONBOARDING_KEY = 'learningcurve_onboarded_v1';

function hasOnboarded(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_KEY) === '1';
  } catch {
    return false;
  }
}

function summaryFromSession(session: WorkspaceSession): SessionSummary {
  const latest = latestVersion(session);
  return {
    id: session.id,
    title: session.title,
    track: session.track,
    sourceType: session.sourceType,
    sourceName: session.sourceName,
    versionCount: session.versions.length,
    paragraphCount: latest
      ? latest.blocks.filter(
          (b) => b.kind === 'paragraph' || b.kind === 'example' || b.kind === 'topic'
        ).length
      : 0,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

export default function App() {
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => !hasOnboarded());
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [active, setActive] = useState<WorkspaceSession | null>(null);
  const [selectedTargets, setSelectedTargets] = useState<TargetRef[]>([]);
  const [assistantTab, setAssistantTab] = useState<AssistantTab>('doubt');
  const [creating, setCreating] = useState(false);
  const [revising, setRevising] = useState(false);
  const [asking, setAsking] = useState(false);
  const [submittingQuiz, setSubmittingQuiz] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const pdfUrlsRef = useRef<Record<string, string>>({});
  const [pdfTick, setPdfTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await workspaceApi.listSessions();
        if (!cancelled) setSessions(list);
      } catch (err) {
        if (!cancelled) setLoadError((err as Error).message || 'Could not load sessions.');
      } finally {
        if (!cancelled) setSessionsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const upsertSummary = useCallback((session: WorkspaceSession) => {
    const summary = summaryFromSession(session);
    setSessions((prev) => [summary, ...prev.filter((s) => s.id !== summary.id)]);
  }, []);

  const setPdfUrl = useCallback((sessionId: string, file: File | null | undefined) => {
    if (!file) return;
    if (pdfUrlsRef.current[sessionId]) {
      URL.revokeObjectURL(pdfUrlsRef.current[sessionId]);
    }
    pdfUrlsRef.current[sessionId] = URL.createObjectURL(file);
    setPdfTick((n) => n + 1);
  }, []);

  const handleContinue = () => {
    try {
      localStorage.setItem(ONBOARDING_KEY, '1');
    } catch {
      // ignore storage errors
    }
    setShowOnboarding(false);
  };

  const handleCreate = async (payload: {
    prompt?: string;
    text?: string;
    sourceName?: string;
    sourceType?: WorkspaceSession['sourceType'];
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
      if (payload.file && payload.sourceType === 'pdf') {
        setPdfUrl(ingested.id, payload.file);
      }
      setActive(ingested);
      upsertSummary(ingested);
      setSelectedTargets([]);
      setAssistantTab('doubt');
    } finally {
      setCreating(false);
    }
  };

  const handleSelect = async (id: string) => {
    setLoadError(null);
    try {
      const session = await workspaceApi.getSession(id);
      setActive(session);
      setSelectedTargets([]);
      setAssistantTab('doubt');
    } catch (err) {
      setLoadError((err as Error).message || 'Could not open this session.');
    }
  };

  const handleDelete = async (id: string) => {
    setLoadError(null);
    try {
      await workspaceApi.deleteSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (pdfUrlsRef.current[id]) {
        URL.revokeObjectURL(pdfUrlsRef.current[id]);
        delete pdfUrlsRef.current[id];
      }
      if (active?.id === id) {
        setActive(null);
        setSelectedTargets([]);
      }
    } catch (err) {
      setLoadError((err as Error).message || 'Could not delete this session.');
    }
  };

  const handleToggleTarget = (target: TargetRef) => {
    setSelectedTargets((prev) =>
      prev.some((t) => t.type === target.type && t.id === target.id)
        ? prev.filter((t) => !(t.type === target.type && t.id === target.id))
        : [...prev, target]
    );
  };

  const handleRemoveTarget = (target: TargetRef) => {
    setSelectedTargets((prev) => prev.filter((t) => !(t.type === target.type && t.id === target.id)));
  };

  const handleRevise = async (payload: {
    instruction?: string;
    text?: string;
    sourceName?: string;
    sourceType?: WorkspaceSession['sourceType'];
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
      if (payload.file && payload.sourceType === 'pdf') {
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
      const isPrompt = active.sourceType === 'prompt' && Boolean(active.prompt);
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
      setLoadError((err as Error).message || 'Could not regenerate with AI.');
    } finally {
      setRevising(false);
    }
  };

  const handleAsk = async (
    question: string,
    opts: { mode: DoubtMode; targets: TargetRef[]; thread: DoubtThreadMessage[] }
  ) => {
    if (!active) return;
    const version = latestVersion(active);
    if (!version) throw new Error('This session has no study document yet.');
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
    answers: Record<string, number>
  ): Promise<QuizAttemptRecord> => {
    if (!active) {
      throw new Error('Open a session first.');
    }
    const version = latestVersion(active);
    if (!version) {
      throw new Error('This session has no MCQs yet.');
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

  if (showOnboarding) {
    return <Onboarding onContinue={handleContinue} />;
  }

  const activeVersion = active ? latestVersion(active) : null;
  const pdfUrl = active ? pdfUrlsRef.current[active.id] || null : null;
  void pdfTick;

  return (
    <div
      className={`flex min-h-screen flex-col bg-[#F7FAFC] text-[#0F172A] lg:grid lg:h-screen lg:overflow-hidden ${
        active ? 'lg:grid-cols-[300px_minmax(0,1fr)_420px]' : 'lg:grid-cols-[300px_minmax(0,1fr)]'
      }`}
    >
      <Sidebar
        sessions={sessions}
        activeId={active?.id || null}
        onSelect={(id) => void handleSelect(id)}
        onDelete={(id) => void handleDelete(id)}
        onCreate={handleCreate}
        onReplayIntro={() => setShowOnboarding(true)}
        creating={creating}
        sessionsLoading={sessionsLoading}
      />

      {active ? (
        <>
          <DocumentPane
            key={active.id}
            session={active}
            pdfUrl={pdfUrl}
            selectedTargets={selectedTargets}
            onToggleTarget={handleToggleTarget}
            onRevise={handleRevise}
            onRegenerate={handleRegenerate}
            revising={revising}
          />
          <AssistantPane
            key={`${active.id}-assistant`}
            session={active}
            version={activeVersion}
            selectedTargets={selectedTargets}
            onRemoveTarget={handleRemoveTarget}
            onClearTargets={() => setSelectedTargets([])}
            activeTab={assistantTab}
            onTabChange={setAssistantTab}
            onAsk={handleAsk}
            onSubmitQuiz={handleSubmitQuiz}
            asking={asking}
            submittingQuiz={submittingQuiz}
          />
        </>
      ) : (
        <main className="flex min-h-[70vh] items-center justify-center bg-[#F7FAFC] px-5 py-10 lg:col-span-2 lg:min-h-0">
          <div className="animate-fade-up w-full max-w-lg rounded-[26px] border border-[#E2E8F0] bg-white/80 p-8 text-center shadow-[0_24px_60px_-42px_rgba(15,23,42,0.25)] backdrop-blur-xl sm:p-10">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#87CEFA]/25 text-[#0284c7] ring-1 ring-[#87CEFA]/60">
              <Sparkles className="h-5 w-5" />
            </div>
            <h1 className="mt-5 font-display text-2xl font-bold tracking-tight text-[#0F172A]">
              A calm place to master concepts
            </h1>
            <p className="mt-3 text-sm leading-6 text-slate-500">
              Pick a saved session on the left, or start a new one. Type any topic, or attach a PDF,
              PPTX, or TXT file. The track and roadmap are built from your request.
            </p>
            <div className="mt-6 rounded-2xl border border-[#E2E8F0] bg-[#F7FAFC] px-4 py-3 text-left">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                Example prompt
              </p>
              <p className="mt-1.5 font-mono text-[11.5px] leading-5 text-slate-600">
                I want to learn System Design
              </p>
            </div>
            <p className="mt-5 text-[10.5px] leading-4 text-slate-400">
              Your roadmap, study document, doubt thread, and question bank open here after you
              choose or create a session. AI outputs may contain errors; verify critical details.
            </p>
          </div>
        </main>
      )}

      {loadError ? (
        <div
          role="alert"
          className="fixed left-1/2 top-4 z-50 flex max-w-[92vw] -translate-x-1/2 items-start gap-2 rounded-2xl border border-rose-200 bg-white px-4 py-2.5 text-[12px] text-rose-700 shadow-[0_18px_40px_-20px_rgba(15,23,42,0.35)]"
        >
          <span className="min-w-0 flex-1">{loadError}</span>
          <button
            type="button"
            onClick={() => setLoadError(null)}
            aria-label="Dismiss error"
            className="rounded-md p-0.5 text-rose-400 hover:bg-rose-50 hover:text-rose-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
