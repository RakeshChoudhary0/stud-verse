import { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  Clock,
  Code2,
  ExternalLink,
  Layers,
  Pin,
} from 'lucide-react';
import type { NodeLesson, TopicNode } from '../../schemas/learning';
import type { PinnedDoubtAnchor } from './RoadmapFlow';

function DeepDive({ summary, children }: { summary: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-xl border border-[#E2E8F0] bg-white/85">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-[11.5px] font-semibold text-slate-600 marker:hidden [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90" />
        <span className="min-w-0 flex-1 truncate">{summary}</span>
      </summary>
      <div className="border-t border-[#E2E8F0] px-3 py-2.5">{children}</div>
    </details>
  );
}

function CitationText({ text, onCite }: { text: string; onCite: (id: string) => void }) {
  const chunks = String(text || '').split(/(\[S\d+\])/g);
  return (
    <>
      {chunks.map((chunk, i) => {
        const match = chunk.match(/^\[(S\d+)\]$/);
        if (!match) return <span key={i}>{chunk}</span>;
        return (
          <button
            key={i}
            type="button"
            onClick={() => onCite(match[1])}
            title={`Open source ${match[1]}`}
            className="mx-0.5 inline-flex items-center rounded-full border border-[#00BFFF]/60 bg-[#00BFFF]/10 px-1.5 py-0.5 align-middle font-mono text-[9.5px] font-semibold text-[#0369a1] hover:bg-[#00BFFF]/25"
          >
            {match[1]}
          </button>
        );
      })}
    </>
  );
}

const GROUND_LABEL: Record<NodeLesson['groundingStatus'], string> = {
  grounded: 'Grounded',
  partial: 'Partly grounded',
  model_only: 'Model reasoning',
};

function groundClass(status: NodeLesson['groundingStatus']): string {
  if (status === 'grounded') return 'border-[#40E0D0] bg-[#40E0D0]/15 text-[#0f766e]';
  if (status === 'partial') return 'border-[#87CEFA] bg-[#87CEFA]/15 text-[#0369a1]';
  return 'border-[#E2E8F0] bg-[#F7FAFC] text-slate-500';
}

function citedIdsIn(lesson: NodeLesson): Set<string> {
  const text = [
    lesson.mentalModel,
    ...lesson.sections.map((s) => `${s.heading} ${s.body}`),
    ...lesson.architectureNotes,
    ...lesson.failureModes.map((f) => `${f.name} ${f.description} ${f.example} ${f.mitigation || ''}`),
    ...lesson.codeExamples.map((c) => c.explanation),
    `${lesson.selfCheck.question} ${lesson.selfCheck.answer} ${lesson.selfCheck.explanation}`,
  ].join('\n');
  const ids = new Set<string>();
  for (const m of text.matchAll(/\[(S\d+)\]/g)) ids.add(m[1]);
  return ids;
}

export function LessonPartCard({
  lesson,
  node,
  onPinDoubt,
  onContinuePart,
  busy,
}: {
  lesson: NodeLesson;
  node: TopicNode;
  onPinDoubt: (anchor: PinnedDoubtAnchor) => void;
  onContinuePart?: (nodeId: string, part: number) => Promise<void>;
  busy?: boolean;
}) {
  const [showAnswer, setShowAnswer] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  const sourcesRef = useRef<HTMLDivElement | null>(null);
  const sources = lesson.sources ?? [];
  const further = lesson.furtherReading ?? [];
  const failureModes = lesson.failureModes ?? [];
  const codeExamples = lesson.codeExamples ?? [];
  const rawSources = lesson.rawSources ?? [];
  const cited = useMemo(() => citedIdsIn(lesson), [lesson]);
  const used = sources.filter((s) => cited.has(s.id));
  const usedUrls = new Set(used.map((s) => s.url));
  const referMore: Array<{ title: string; type: string; url?: string; note: string }> = [
    ...further
      .filter((f) => !f.url || !usedUrls.has(f.url))
      .map((f) => ({ title: f.title, type: f.type, url: f.url, note: f.note })),
    ...sources
      .filter((s) => !usedUrls.has(s.url))
      .map((s) => ({ title: s.title, type: 'docs', url: s.url, note: s.snippetOrClaim })),
  ];
  const panelId = `sources-${lesson.nodeId}-${lesson.part}`;
  const openSource = (id: string) => {
    setSourcesOpen(true);
    setHighlight(id);
    window.setTimeout(() => {
      sourcesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };
  const isGrounded = lesson.groundingStatus === 'grounded' || lesson.groundingStatus === 'partial';

  return (
    <article className="rounded-2xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[10.5px] font-semibold text-[#0369a1]">
          {node.id.toUpperCase()}
        </span>
        <span className="rounded-full border border-[#87CEFA]/70 bg-[#87CEFA]/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#0369a1]">
          Part {lesson.part} of {lesson.totalParts}
        </span>
        <span className={`rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold ${groundClass(lesson.groundingStatus)}`}>
          {GROUND_LABEL[lesson.groundingStatus]}
        </span>
        <span className="inline-flex items-center gap-1 text-[10.5px] text-slate-500">
          <Clock className="h-3 w-3" /> {node.estimatedHours}h
        </span>
        <button
          type="button"
          onClick={() =>
            onPinDoubt({
              sourceNodeId: lesson.nodeId,
              anchorId: lesson.nodeId,
              quote: lesson.mentalModel.slice(0, 240),
            })
          }
          className="ml-auto inline-flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-[#F7FAFC] px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-[#87CEFA] hover:bg-white"
        >
          <Pin className="h-3 w-3" /> Pin
        </button>
      </header>

      <h4 className="mt-2.5 font-display text-[16px] font-bold tracking-tight text-[#0F172A]">
        {lesson.title}
      </h4>
      {lesson.partTitle ? (
        <p className="mt-0.5 text-[11px] font-medium text-slate-500">{lesson.partTitle}</p>
      ) : null}

      <section className="mt-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
          Mental model
        </p>
        <p className="mt-1.5 text-[12.5px] leading-5 text-slate-700">
          <CitationText text={lesson.mentalModel} onCite={openSource} />
        </p>
      </section>

      {lesson.sections.length > 0 ? (
        <div className="mt-3 space-y-2">
          {lesson.sections.map((section, i) => (
            <div key={`${section.heading}-${i}`} className="rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                {section.heading}
              </p>
              <p className="mt-1 text-[12.5px] leading-5 text-slate-700">
                <CitationText text={section.body} onCite={openSource} />
              </p>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-3 space-y-1.5">
        {failureModes.length > 0 ? (
          <DeepDive summary={`Failure modes & examples (${failureModes.length})`}>
            <div className="space-y-2">
              {failureModes.map((fm) => (
                <div key={fm.name} className="rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] p-2.5">
                  <p className="text-[12px] font-semibold text-[#0F172A]">
                    <CitationText text={fm.name} onCite={openSource} />
                  </p>
                  <p className="mt-0.5 text-[11.5px] leading-5 text-slate-600">
                    <CitationText text={fm.description} onCite={openSource} />
                  </p>
                  {fm.example ? (
                    <p className="mt-1 text-[11px] leading-4 text-slate-500">
                      Example: <CitationText text={fm.example} onCite={openSource} />
                    </p>
                  ) : null}
                  {fm.mitigation ? (
                    <p className="mt-1 text-[11px] leading-4 text-[#0f766e]">
                      Mitigation: <CitationText text={fm.mitigation} onCite={openSource} />
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </DeepDive>
        ) : null}

        {codeExamples.length > 0 ? (
          <DeepDive summary={`Code & config examples (${codeExamples.length})`}>
            <div className="space-y-2.5">
              {codeExamples.map((ex, i) => (
                <div key={i}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#87CEFA]/20 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-[#0369a1]">
                      <Code2 className="h-3 w-3" />
                      {ex.language}
                      {ex.config ? ' · config' : ''}
                    </span>
                    {ex.explanation ? (
                      <span className="min-w-0 flex-1 text-right text-[10.5px] text-slate-500">
                        <CitationText text={ex.explanation} onCite={openSource} />
                      </span>
                    ) : null}
                  </div>
                  <pre className="mt-1 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] px-3 py-2.5 font-mono text-[11.5px] leading-5 text-slate-800">
                    <code>{ex.code}</code>
                  </pre>
                </div>
              ))}
            </div>
          </DeepDive>
        ) : null}

        {isGrounded ? null : rawSources.length > 0 ? (
          <DeepDive summary={`Earlier source notes (${rawSources.length})`}>
            <ul className="space-y-1">
              {rawSources.map((src, i) => (
                <li key={i} className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11.5px] text-slate-600">
                  <span className="font-semibold text-[#0F172A]">{src.title}</span>
                  {src.quote ? <span> — “{src.quote}”</span> : null}
                </li>
              ))}
            </ul>
          </DeepDive>
        ) : null}
      </div>

      <section className="mt-3 rounded-xl border border-[#40E0D0]/70 bg-[#40E0D0]/10 p-3">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0f766e]">
          <Layers className="h-3 w-3" /> Check question
        </p>
        <p className="mt-1 text-[12.5px] font-medium leading-5 text-[#0F172A]">
          <CitationText text={lesson.selfCheck.question} onCite={openSource} />
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowAnswer((v) => !v)}
            className="rounded-full border border-[#40E0D0] bg-white px-3 py-1 text-[11px] font-semibold text-[#0f766e] hover:bg-[#40E0D0]/15"
          >
            {showAnswer ? 'Hide answer' : 'Show answer'}
          </button>
          <button
            type="button"
            onClick={() =>
              onPinDoubt({
                sourceNodeId: lesson.nodeId,
                anchorId: lesson.nodeId,
                quote: lesson.selfCheck.question,
              })
            }
            className="inline-flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-white px-3 py-1 text-[11px] font-medium text-slate-600 hover:border-[#87CEFA]"
          >
            <Pin className="h-3 w-3" /> Ask in Doubt pane
          </button>
        </div>
        {showAnswer ? (
          <div className="mt-2 text-[12px] leading-5 text-slate-700">
            {(lesson.selfCheck.options ?? []).length > 0 ? (
              <ul className="mb-1.5 list-disc pl-5 text-[11.5px] leading-5 text-slate-600">
                {(lesson.selfCheck.options ?? []).map((opt) => (
                  <li key={opt}>{opt}</li>
                ))}
              </ul>
            ) : null}
            <p className="font-medium text-[#0F172A]">
              <CitationText text={lesson.selfCheck.answer} onCite={openSource} />
            </p>
            {lesson.selfCheck.explanation ? (
              <p className="mt-1 text-slate-500">
                <CitationText text={lesson.selfCheck.explanation} onCite={openSource} />
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      <section ref={sourcesRef} id={panelId} className="mt-3 rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] p-3">
        <button
          type="button"
          onClick={() => setSourcesOpen((v) => !v)}
          aria-expanded={sourcesOpen}
          className="flex w-full items-center gap-2 text-left"
        >
          <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#0369a1]" />
          <span className="min-w-0 flex-1 text-[11px] font-semibold text-[#0F172A]">
            Sources &amp; References ({sources.length})
          </span>
          <ChevronRight
            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${sourcesOpen ? 'rotate-90' : ''}`}
          />
        </button>
        {sourcesOpen ? (
          <div className="mt-2.5 space-y-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                Used for this part
              </p>
              {used.length === 0 ? (
                <p className="mt-1 text-[11.5px] text-slate-500">
                  No source is cited in this part. Claims marked “Model reasoning” come from the model.
                </p>
              ) : (
                <ul className="mt-1.5 space-y-1.5">
                  {used.map((src) => (
                    <li
                      key={src.id}
                      className={`rounded-lg border bg-white px-2.5 py-1.5 ${
                        highlight === src.id ? 'border-[#00BFFF] ring-1 ring-[#00BFFF]/40' : 'border-[#E2E8F0]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full bg-[#00BFFF]/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#0369a1]">
                          {src.id}
                        </span>
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-w-0 items-center gap-1 truncate text-[11.5px] font-semibold text-[#0369a1] underline decoration-[#87CEFA]"
                        >
                          <span className="truncate">{src.title}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      </div>
                      <p className="mt-0.5 text-[10px] text-slate-500">{src.domain}</p>
                      {src.snippetOrClaim ? (
                        <p className="mt-1 text-[11px] leading-4 text-slate-600">{src.snippetOrClaim}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {referMore.length > 0 ? (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                  Refer more
                </p>
                <ul className="mt-1.5 space-y-1">
                  {referMore.map((item, i) => (
                    <li key={`${item.title}-${i}`} className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] text-slate-600">
                      <span className="font-semibold text-[#0F172A]">{item.title}</span>
                      <span className="ml-1 text-[9.5px] uppercase text-slate-400">{item.type}</span>
                      {item.url ? (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-1 inline-flex items-center gap-1 text-[#0369a1] underline decoration-[#87CEFA]"
                        >
                          Open <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      ) : null}
                      {item.note ? <p className="mt-0.5 leading-4 text-slate-500">{item.note}</p> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <footer className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {lesson.groundingStatus === 'model_only' ? (
          <p className="text-[10.5px] text-slate-500">
            No live source was retrieved. Treat numbers and limits as model reasoning.
          </p>
        ) : (
          <p className="text-[10.5px] text-slate-500">
            Citations match the verified https sources listed above.
          </p>
        )}
        {onContinuePart && lesson.part < lesson.totalParts ? (
          <button
            type="button"
            onClick={() => void onContinuePart(lesson.nodeId, lesson.part + 1)}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0F172A] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1e293b] disabled:opacity-50"
          >
            Continue (Part {lesson.part + 1})
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        ) : (
          <span className="rounded-full border border-[#40E0D0] bg-[#40E0D0]/10 px-2.5 py-1 text-[10.5px] font-semibold text-[#0f766e]">
            Final part
          </span>
        )}
      </footer>
    </article>
  );
}
