import { useMemo, useState } from 'react';
import { Loader2, Pin, SendHorizonal, Sparkles, X } from 'lucide-react';
import type { DoubtAnswer, DoubtAnswerMode } from '../../schemas/learning';
import type { WorkspaceSession } from '../../types/workspace';
import type { PinnedDoubtAnchor } from './RoadmapFlow';

interface DoubtSolverPaneProps {
  session: WorkspaceSession;
  pinned: PinnedDoubtAnchor | null;
  onClearPinned: () => void;
  asking: boolean;
  onAsk: (payload: {
    question: string;
    mode: DoubtAnswerMode;
    nodeId?: string;
    anchorId?: string;
    quote?: string;
    roadmapId?: string;
  }) => Promise<DoubtAnswer>;
}

type PaneTab = 'doubt' | 'ask';

const ASK_STYLES: Array<{ id: DoubtAnswerMode; label: string }> = [
  { id: 'explain', label: 'Explain' },
  { id: 'mcq', label: 'MCQ' },
  { id: 'interview', label: 'Interview' },
  { id: 'competitive', label: 'Competitive' },
];

function threadKey(nodeId: string, anchorId: string): string {
  return `${nodeId || 'general'}::${anchorId || 'none'}`;
}

export function DoubtSolverPane({
  session,
  pinned,
  onClearPinned,
  asking,
  onAsk,
}: DoubtSolverPaneProps) {
  const [tab, setTab] = useState<PaneTab>('doubt');
  const [askMode, setAskMode] = useState<DoubtAnswerMode>('explain');
  const [question, setQuestion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [selectedMcq, setSelectedMcq] = useState<Record<string, number>>({});

  const threads = session.doubtThreads ?? [];
  const nodeId = pinned?.sourceNodeId || session.activeNodeId || '';
  const anchorId = pinned?.anchorId || '';
  const quote = pinned?.quote || '';
  const key = tab === 'ask' ? threadKey('', '') : threadKey(nodeId, anchorId);

  const thread = useMemo(
    () =>
      threads.filter((d) => threadKey(d?.nodeId || '', d?.anchorId || '') === key),
    [threads, key]
  );

  const allKeys = useMemo(() => {
    const keys = new Map<string, { nodeId: string; anchorId: string; count: number }>();
    for (const d of threads) {
      const k = threadKey(d.nodeId || '', d.anchorId || '');
      const existing = keys.get(k);
      if (existing) existing.count += 1;
      else keys.set(k, { nodeId: d.nodeId || '', anchorId: d.anchorId || '', count: 1 });
    }
    return Array.from(keys.entries());
  }, [threads]);

  const submit = async () => {
    const text = question.trim();
    if (text.length < 2) {
      setError('Type a question first.');
      return;
    }
    setError(null);
    try {
      if (tab === 'ask') {
        // Ask mode is always standalone. No tag is needed.
        await onAsk({
          question: text,
          mode: askMode,
          roadmapId: session.roadmap?.id,
        });
      } else {
        // Doubt mode uses the pinned anchor or active node when present, else freeform.
        await onAsk({
          question: text,
          mode: 'explain',
          nodeId: nodeId || undefined,
          anchorId: anchorId || undefined,
          quote: quote || undefined,
          roadmapId: session.roadmap?.id,
        });
      }
      setQuestion('');
    } catch (err) {
      setError((err as Error).message || 'Could not answer this question.');
    }
  };

  return (
    <aside className="flex h-[78vh] min-h-0 min-w-0 flex-col border-l border-[#E2E8F0] bg-white/70 lg:h-full">
      <header className="shrink-0 border-b border-[#E2E8F0] px-4 py-3">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
          <Sparkles className="h-3 w-3 text-[#40E0D0]" /> Study Assistant
        </p>

        <div
          role="tablist"
          aria-label="Assistant modes"
          className="mt-2 grid grid-cols-2 gap-1 rounded-full border border-[#E2E8F0] bg-[#F7FAFC] p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'doubt'}
            onClick={() => setTab('doubt')}
            className={`rounded-full px-3 py-1 text-[11.5px] font-semibold transition-colors ${
              tab === 'doubt'
                ? 'bg-[#00BFFF] text-[#0F172A]'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            Doubt
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ask'}
            onClick={() => setTab('ask')}
            className={`rounded-full px-3 py-1 text-[11.5px] font-semibold transition-colors ${
              tab === 'ask'
                ? 'bg-[#00BFFF] text-[#0F172A]'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            Ask / Query
          </button>
        </div>

        {tab === 'doubt' ? (
          pinned ? (
            <div className="mt-2 rounded-xl border border-[#87CEFA]/70 bg-[#87CEFA]/10 px-2.5 py-2">
              <div className="flex items-start gap-2">
                <Pin className="mt-0.5 h-3 w-3 shrink-0 text-[#0369a1]" />
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#0369a1]">
                    Pinned {pinned.anchorId ? `· ${pinned.anchorId}` : ''}
                  </p>
                  <p className="mt-0.5 line-clamp-3 text-[11px] leading-4 text-slate-700">
                    {pinned.quote || 'Node anchor'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onClearPinned}
                  aria-label="Clear pinned anchor"
                  className="rounded-md p-0.5 text-slate-400 hover:bg-white hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-[10.5px] leading-4 text-slate-500">
              Tag a quote, card, or node from the lesson (optional), or ask directly.
            </p>
          )
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Style
            </span>
            {ASK_STYLES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setAskMode(m.id)}
                aria-pressed={askMode === m.id}
                className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                  askMode === m.id
                    ? 'border-[#00BFFF] bg-[#00BFFF]/15 text-[#0369a1]'
                    : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-[#87CEFA]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        )}
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {allKeys.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {allKeys.map(([k, info]) => (
              <span
                key={k}
                className={`rounded-full border px-2 py-0.5 font-mono text-[9.5px] ${
                  k === key
                    ? 'border-[#00BFFF] bg-white text-[#0369a1]'
                    : 'border-[#E2E8F0] bg-white text-slate-500'
                }`}
              >
                {info.nodeId || 'general'}
                {info.anchorId ? ` · ${info.anchorId}` : ''} ({info.count})
              </span>
            ))}
          </div>
        ) : null}

        {thread.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[#E2E8F0] bg-white/70 px-4 py-5 text-center text-[11.5px] text-slate-500">
            {tab === 'ask' ? 'Ask a question below.' : 'No doubts in this thread yet.'}
          </p>
        ) : (
          thread.map((d) => (
            <DoubtCard key={d.id} doubt={d} selected={selectedMcq} onSelect={setSelectedMcq} />
          ))
        )}
      </div>

      <div className="shrink-0 border-t border-[#E2E8F0] bg-white px-4 py-3">
        {error ? <p className="mb-1.5 text-[11px] text-rose-600">{error}</p> : null}
        <div className="flex items-end gap-2">
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void submit();
              }
            }}
            rows={2}
            placeholder={
              tab === 'ask'
                ? `Ask anything (${askMode})...`
                : quote
                  ? 'Ask about the pinned quote...'
                  : 'Ask a doubt...'
            }
            className="min-h-[38px] min-w-0 flex-1 resize-none rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] px-3 py-2 text-[12px] leading-5 text-[#0F172A] placeholder:text-slate-400 focus:border-[#00BFFF] focus:outline-none"
            disabled={asking}
          />
          <button
            type="button"
            onClick={() => void submit()}
            disabled={asking || !question.trim()}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] bg-[#00BFFF] px-3.5 text-[12px] font-semibold text-[#0F172A] hover:bg-[#00aee8] disabled:opacity-50"
          >
            {asking ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizonal className="h-4 w-4" />}
            <span className="hidden sm:inline">Ask</span>
          </button>
        </div>
      </div>
    </aside>
  );
}

function DoubtCard({
  doubt,
  selected,
  onSelect,
}: {
  doubt: DoubtAnswer;
  selected: Record<string, number>;
  onSelect: React.Dispatch<React.SetStateAction<Record<string, number>>>;
}) {
  const [open, setOpen] = useState(false);
  const mcqs = doubt.mcqs ?? [];
  const followUps = doubt.followUps ?? [];
  const sources = doubt.sources ?? [];
  return (
    <article className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full border border-[#87CEFA]/70 bg-[#87CEFA]/15 px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-[#0369a1]">
          {doubt.mode}
        </span>
        {doubt.anchorId ? (
          <span className="rounded-md border border-[#E2E8F0] bg-[#F7FAFC] px-1.5 py-0.5 font-mono text-[9.5px] text-slate-500">
            {doubt.anchorId}
          </span>
        ) : null}
        <span className="ml-auto text-[9.5px] text-slate-400">
          {new Date(doubt.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>
      <p className="mt-2 text-[12.5px] font-semibold leading-5 text-[#0F172A]">{doubt.question}</p>
      {doubt.quote ? (
        <p className="mt-1.5 rounded-lg border-l-2 border-[#40E0D0] bg-[#40E0D0]/10 px-2.5 py-1.5 text-[11px] leading-4 text-slate-600">
          “{doubt.quote.slice(0, 240)}”
        </p>
      ) : null}
      <div className="mt-2 space-y-1.5 text-[12px] leading-5 text-slate-700">
        {(doubt.answer || '').split('\n').map((line, i) => {
          const trimmed = line.trim();
          if (!trimmed) return null;
          if (/^[-*]\s+/.test(trimmed)) {
            return (
              <p key={i} className="flex gap-1.5 pl-0.5">
                <span className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-[#40E0D0]" />
                <span className="min-w-0 flex-1">{trimmed.replace(/^[-*]\s+/, '')}</span>
              </p>
            );
          }
          return <p key={i}>{trimmed}</p>;
        })}
      </div>

      {mcqs.length > 0 ? (
        <div className="mt-3 space-y-2">
          {mcqs.map((mcq, mi) => {
            const id = `${doubt.id}-mcq-${mi}`;
            const picked = selected[id];
            return (
              <div key={id} className="rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] p-2.5">
                <p className="text-[11.5px] font-semibold leading-5 text-[#0F172A]">{mcq.question}</p>
                <div className="mt-1.5 space-y-1">
                  {(mcq.options ?? []).map((opt, oi) => {
                    const isPicked = picked === oi;
                    const isCorrect = picked !== undefined && oi === mcq.correctIndex;
                    const isWrong = isPicked && oi !== mcq.correctIndex;
                    return (
                      <button
                        key={oi}
                        type="button"
                        disabled={picked !== undefined}
                        onClick={() => onSelect((prev) => ({ ...prev, [id]: oi }))}
                        className={`block w-full rounded-lg border px-2 py-1 text-left text-[11px] leading-4 transition-colors ${
                          isCorrect
                            ? 'border-[#40E0D0] bg-[#40E0D0]/15 text-[#0F172A]'
                            : isWrong
                              ? 'border-rose-300 bg-rose-50 text-rose-800'
                              : 'border-[#E2E8F0] bg-white text-slate-700 hover:border-[#87CEFA]'
                        }`}
                      >
                        {String.fromCharCode(65 + oi)}. {opt}
                      </button>
                    );
                  })}
                </div>
                {picked !== undefined && mcq.explanation ? (
                  <p className="mt-1.5 text-[10.5px] leading-4 text-slate-500">{mcq.explanation}</p>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {followUps.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-1">
          {followUps.slice(0, 4).map((f) => (
            <span
              key={f}
              className="rounded-full border border-[#E2E8F0] bg-[#F7FAFC] px-2 py-0.5 text-[10px] text-slate-600"
            >
              {f}
            </span>
          ))}
        </div>
      ) : null}

      {sources.length > 0 ? (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 hover:text-[#0F172A]"
          >
            {open ? 'Hide sources' : `Sources (${sources.length})`}
          </button>
          {open ? (
            <ul className="mt-1 space-y-1">
              {sources.map((s, i) => (
                <li key={i} className="rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] px-2 py-1 text-[10.5px] leading-4 text-slate-600">
                  “{s.quote}” {s.note ? <span className="text-slate-400">— {s.note}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
