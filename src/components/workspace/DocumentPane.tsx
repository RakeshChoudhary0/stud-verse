import { Fragment, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  FileText,
  History,
  Layers,
  Loader2,
  RefreshCw,
  Target,
} from 'lucide-react';
import {
  countParagraphs,
  type DiagramSpec,
  type DocBlock,
  type DocVersion,
  type TargetRef,
  type TargetType,
  type TopicCode,
  type WorkspaceSession,
} from '../../types/workspace';
import { DiagramView } from './DiagramView';
import { useLenisScroll } from '../polish/useLenisScroll';
import { normalizeCodeBlock } from '../../lib/codeCard';
import {
  ContinuationChatDock,
  RoadmapFlow,
  type LearningFlowProps,
  type PinnedDoubtAnchor,
} from './RoadmapFlow';

interface DocumentPaneProps {
  session: WorkspaceSession;
  flow?: LearningFlowProps;
  pdfUrl: string | null;
  selectedTargets: TargetRef[];
  onToggleTarget: (target: TargetRef) => void;
  onRevise: (payload: {
    instruction?: string;
    text?: string;
    sourceName?: string;
    sourceType?: WorkspaceSession['sourceType'];
    file?: File | null;
  }) => Promise<void>;
  onRegenerate: () => Promise<void>;
  revising: boolean;
  onPrepareExam?: () => void;
  scrollToTopicQuery?: { query: string; tick: number } | null;
}

interface SummaryEntry {
  title: string;
  detail: string;
}

/** Turn a "- Title:: detail" line into a clean card entry. */
function parseSummaryEntry(raw: string): SummaryEntry | null {
  const cleaned = String(raw || '')
    .replace(/^\s*[-*•]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  const idx = cleaned.indexOf('::');
  if (idx === -1) return null;
  const title = cleaned.slice(0, idx).replace(/[:：]\s*$/, '').trim();
  const detail = cleaned.slice(idx + 2).trim();
  if (!title) return null;
  return { title, detail };
}

function cleanBullet(raw: string): string {
  return String(raw || '')
    .replace(/^\s*[-*•]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isTargetActive(targets: TargetRef[], type: TargetType, id: string): boolean {
  return targets.some((t) => t.type === type && t.id === id);
}

function AnchorButton({
  id,
  type,
  active,
  interactive,
  onToggle,
}: {
  id: string;
  type: TargetType;
  active: boolean;
  interactive: boolean;
  onToggle?: (target: TargetRef) => void;
}) {
  return (
    <button
      type="button"
      disabled={!interactive}
      onClick={() => onToggle?.({ type, id })}
      aria-pressed={interactive ? active : undefined}
      aria-label={interactive ? `Attach ${id} to the Doubt Solver` : id}
      title={
        interactive
          ? active
            ? `Remove ${id} from the doubt context`
            : `Attach ${id} to the Doubt Solver`
          : id
      }
      className={`anchor-tag shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums transition-colors ${
        active
          ? 'bg-[#40E0D0]/25 font-semibold text-[#0369a1] ring-1 ring-[#40E0D0]/60'
          : interactive
          ? 'text-slate-400 hover:bg-[#87CEFA]/25 hover:text-[#00BFFF]'
          : 'cursor-default text-slate-400 opacity-60'
      }`}
    >
      {id}
    </button>
  );
}

function DiagramFigure({
  diagram,
  interactive,
  active,
  onToggle,
}: {
  diagram: DiagramSpec;
  interactive: boolean;
  active: boolean;
  onToggle?: (target: TargetRef) => void;
}) {
  const id = diagram.anchor || 'D-?';
  return (
    <figure
      className={`glass rounded-2xl border border-[#E2E8F0] bg-white/80 p-4 transition-colors ${
        active ? 'line-active' : interactive ? 'hover:border-[#87CEFA]' : ''
      }`}
    >
      <figcaption className="mb-2 flex flex-wrap items-center gap-2">
        <AnchorButton
          id={id}
          type="diagram"
          active={active}
          interactive={interactive}
          onToggle={onToggle}
        />
        <span className="text-[12px] font-semibold text-[#0F172A]">{diagram.title}</span>
        <span className="ml-auto text-[9.5px] font-medium uppercase tracking-[0.14em] text-slate-400">
          {diagram.type} diagram
        </span>
      </figcaption>
      <DiagramView diagram={diagram} />
      {diagram.caption ? (
        <p className="mt-2 text-[11px] leading-4 text-slate-500">{diagram.caption}</p>
      ) : null}
    </figure>
  );
}

function CodeMetaRow({
  input,
  output,
  complexity,
}: {
  input?: string;
  output?: string;
  complexity?: string;
}) {
  const items: Array<[string, string]> = [
    ['Input', input || '—'],
    ['Output', output || '—'],
    ['Complexity', complexity || '—'],
  ];
  return (
    <div className="mt-2 grid gap-1.5 sm:grid-cols-3">
      {items.map(([label, value]) => (
        <div
          key={label}
          className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5"
        >
          <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            {label}
          </p>
          <p className="mt-0.5 break-words text-[11px] leading-4 text-slate-600">{value}</p>
        </div>
      ))}
    </div>
  );
}

function CardLabel({
  label,
  anchor,
  interactive,
  active,
  onToggle,
}: {
  label: string;
  anchor?: string;
  interactive: boolean;
  active: boolean;
  onToggle?: (target: TargetRef) => void;
}) {
  return (
    <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
      <span className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-slate-400">
        {label}
      </span>
      {anchor ? (
        <AnchorButton
          id={anchor}
          type="paragraph"
          active={active}
          interactive={interactive}
          onToggle={onToggle}
        />
      ) : null}
    </div>
  );
}

function CardText({ text }: { text: string }) {
  const paragraphs = text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <div className="space-y-1.5">
      {paragraphs.map((p, i) => (
        <p key={i} className="text-[12.5px] leading-6 text-slate-700">
          {p}
        </p>
      ))}
    </div>
  );
}

function CodeCardView({
  code,
  anchor,
  interactive,
  active,
  onToggle,
}: {
  code: TopicCode;
  anchor?: string;
  interactive: boolean;
  active: boolean;
  onToggle?: (target: TargetRef) => void;
}) {
  const norm = normalizeCodeBlock({
    language: code.language,
    code: code.code,
    input: code.input,
    output: code.output,
    complexity: code.complexity,
  });
  return (
    <article
      className={`rounded-xl border bg-white/85 p-3 ${
        active ? 'border-[#40E0D0]' : 'border-[#E2E8F0]'
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-slate-400">
          Code
        </span>
        {anchor ? (
          <AnchorButton
            id={anchor}
            type="paragraph"
            active={active}
            interactive={interactive}
            onToggle={onToggle}
          />
        ) : null}
        <span className="ml-auto rounded-md bg-[#87CEFA]/20 px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-wide text-[#0369a1]">
          {norm.language}
        </span>
      </div>
      <pre className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] px-3 py-2.5 font-mono text-[11.5px] leading-5 text-slate-800">
        <code>{norm.code}</code>
      </pre>
      <CodeMetaRow input={norm.input} output={norm.output} complexity={norm.complexity} />
    </article>
  );
}

function TopicCardView({
  block,
  version,
  interactive,
  selectedTargets,
  onToggleTarget,
}: {
  block: DocBlock;
  version: DocVersion;
  interactive: boolean;
  selectedTargets: TargetRef[];
  onToggleTarget?: (target: TargetRef) => void;
}) {
  const topic = block.topic;
  if (!topic) return null;
  const anchor = block.anchor;
  const active = anchor ? isTargetActive(selectedTargets, 'paragraph', anchor) : false;
  const diagram =
    typeof topic.diagramIndex === 'number' ? version.diagrams[topic.diagramIndex] : undefined;
  const cardBase = 'rounded-xl border border-[#E2E8F0] bg-white/85 p-3';
  const cardLabel = (label: string) => (
    <CardLabel
      label={label}
      anchor={anchor}
      interactive={interactive}
      active={active}
      onToggle={onToggleTarget}
    />
  );
  const missing = (text: string) => (
    <p className="text-[11.5px] italic leading-5 text-slate-400">{text}</p>
  );
  const tradeoffs: Array<[string, string]> = [
    ['Use', topic.tradeoffs?.use || 'Not stated in this source.'],
    ['Avoid', topic.tradeoffs?.avoid || 'Not stated in this source.'],
    ['Failure Mode', topic.tradeoffs?.failureMode || 'Not stated in this source.'],
  ];
  return (
    <details
      aria-label={topic.title}
      data-topic-title={topic.title.toLowerCase()}
      className={`glass group rounded-2xl border bg-white/70 transition-colors ${
        active ? 'line-active border-[#40E0D0]' : 'border-[#E2E8F0]'
      }`}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 p-3.5 sm:p-4 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-90" />
        {anchor ? (
          <span className="shrink-0 font-mono text-[10.5px] font-semibold text-[#0369a1]">
            {anchor}
          </span>
        ) : null}
        <h3 className="min-w-0 flex-1 font-display text-[15px] font-bold leading-6 tracking-tight text-[#0F172A]">
          {topic.title}
        </h3>
      </summary>
      <div className="space-y-3 border-t border-[#E2E8F0] p-3.5 sm:p-4">
        {anchor ? (
          <div className="flex items-center gap-1.5">
            <span className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Topic
            </span>
            <AnchorButton
              id={anchor}
              type="paragraph"
              active={active}
              interactive={interactive}
              onToggle={onToggleTarget}
            />
          </div>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <article className={cardBase}>
            {cardLabel('Intuition')}
            {topic.intuition ? (
              <CardText text={topic.intuition} />
            ) : (
              missing('No intuition is stated in this source.')
            )}
          </article>
          <article className={cardBase}>
            {cardLabel('Failure Story')}
            {topic.failureStory ? (
              <CardText text={topic.failureStory} />
            ) : (
              missing('No failure story is stated in this source.')
            )}
          </article>
        </div>

        <article className={cardBase}>
          {cardLabel('Definition and Mechanism')}
          {topic.mechanism ? (
            <CardText text={topic.mechanism} />
          ) : (
            missing('No mechanism is stated in this source.')
          )}
        </article>

        {topic.workedExample ? (
          <details className="group rounded-xl border border-[#E2E8F0] bg-white/85">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-[11.5px] font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
              <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90" />
              Worked example
            </summary>
            <div className="border-t border-[#E2E8F0] p-3">
              <CardText text={topic.workedExample} />
            </div>
          </details>
        ) : null}

        <article className={cardBase}>
          {cardLabel('Trade-offs')}
          <div className="grid gap-2 sm:grid-cols-3">
            {tradeoffs.map(([label, value]) => (
              <div
                key={label}
                className="rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] px-2.5 py-2"
              >
                <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                  {label}
                </p>
                <p className="mt-1 text-[11.5px] leading-5 text-slate-600">{value}</p>
              </div>
            ))}
          </div>
        </article>

        {topic.pitfalls && topic.pitfalls.length > 0 ? (
          <article className={cardBase}>
            {cardLabel('Pitfalls')}
            <ul className="space-y-1">
              {topic.pitfalls.map((p, i) => (
                <li key={i} className="flex gap-2 text-[12px] leading-5 text-slate-700">
                  <span className="mt-[8px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#40E0D0]" />
                  <span className="min-w-0 flex-1">{p}</span>
                </li>
              ))}
            </ul>
          </article>
        ) : null}

        {topic.code ? (
          <details className="group rounded-xl border border-[#E2E8F0] bg-white/85">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-[11.5px] font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
              <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90" />
              Code example · {topic.code.language}
            </summary>
            <div className="border-t border-[#E2E8F0] p-3">
              <CodeCardView
                code={topic.code}
                anchor={anchor}
                interactive={interactive}
                active={active}
                onToggle={onToggleTarget}
              />
            </div>
          </details>
        ) : null}

        {diagram ? (
          <details className="group rounded-xl border border-[#E2E8F0] bg-white/85">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-[11.5px] font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
              <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90" />
              {diagram.anchor || 'Diagram'} · {diagram.title}
            </summary>
            <div className="border-t border-[#E2E8F0] p-3">
              <DiagramFigure
                diagram={diagram}
                interactive={interactive}
                active={
                  diagram.anchor
                    ? isTargetActive(selectedTargets, 'diagram', diagram.anchor)
                    : false
                }
                onToggle={onToggleTarget}
              />
            </div>
          </details>
        ) : null}
      </div>
    </details>
  );
}

function BlockRow({
  block,
  interactive,
  selectedTargets,
  onToggleTarget,
  onPin,
}: {
  block: DocBlock;
  interactive: boolean;
  selectedTargets: TargetRef[];
  onToggleTarget?: (target: TargetRef) => void;
  onPin?: (anchor: PinnedDoubtAnchor) => void;
}) {
  const kind = block.kind;

  if (kind === 'heading') {
    const level = block.level || 2;
    return (
      <div
        data-topic-title={(block.text || '').toLowerCase()}
        className={level === 1 ? 'mt-2 first:mt-0' : 'mt-6 first:mt-0'}
      >
        <p
          className={`font-display font-bold tracking-tight text-[#0F172A] ${
            level === 1
              ? 'text-[21px] leading-8'
              : level === 2
              ? 'border-b border-[#E2E8F0] pb-1.5 text-[16px] leading-6'
              : 'text-[13.5px] leading-5'
          }`}
        >
          {block.text}
        </p>
      </div>
    );
  }

  if (kind === 'code') {
    const norm = normalizeCodeBlock({
      language: block.lang,
      code: block.text,
      input: block.meta?.input,
      output: block.meta?.output,
      complexity: block.meta?.complexity,
    });
    return (
      <div>
        <pre className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] px-3 py-2.5 font-mono text-[11.5px] leading-5 text-slate-800">
          <code>{norm.code}</code>
        </pre>
        {norm.language ? (
          <span className="mt-1 inline-block rounded-md bg-[#87CEFA]/20 px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-wide text-[#0369a1]">
            {norm.language}
          </span>
        ) : null}
        <CodeMetaRow input={norm.input} output={norm.output} complexity={norm.complexity} />
      </div>
    );
  }

  if (kind === 'list') {
    return (
      <p className="flex gap-2 text-[13px] leading-6 text-slate-700">
        <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#40E0D0]" />
        <span>{block.text}</span>
      </p>
    );
  }

  if (kind === 'note') {
    return (
      <p className="rounded-xl border border-[#87CEFA]/60 bg-[#87CEFA]/12 px-3 py-2 text-[12.5px] leading-6 text-slate-700">
        {block.text}
      </p>
    );
  }

  const isExample = kind === 'example';
  const anchor = block.anchor;
  const active = anchor ? isTargetActive(selectedTargets, 'paragraph', anchor) : false;

  return (
    <div
      className={`flex items-start gap-2.5 rounded-xl px-1.5 py-1.5 transition-colors sm:gap-3 sm:px-2 ${
        active ? 'line-active' : interactive && anchor ? 'hover:bg-[#87CEFA]/10' : ''
      }`}
    >
      {anchor ? (
        <span className="mt-[3px] w-8 shrink-0 text-right">
          <AnchorButton
            id={anchor}
            type="paragraph"
            active={active}
            interactive={interactive}
            onToggle={onToggleTarget}
          />
        </span>
      ) : (
        <span className="w-8 shrink-0" />
      )}
      {isExample ? (
        <p className="min-w-0 flex-1 rounded-r-lg border-l-2 border-[#40E0D0] bg-[#40E0D0]/10 px-3 py-1.5 text-[13px] leading-6 text-slate-700">
          {block.text}
        </p>
      ) : (
        <p className="min-w-0 flex-1 text-[13.5px] leading-7 text-slate-700">{block.text}</p>
      )}
      {anchor && onPin && interactive ? (
        <button
          type="button"
          onClick={() => onPin({ anchorId: anchor, quote: block.text.slice(0, 600) })}
          title="Pin this paragraph to the doubt solver"
          aria-label={`Pin paragraph ${anchor} to the doubt solver`}
          className="mt-1 shrink-0 rounded-md border border-[#E2E8F0] bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500 hover:border-[#87CEFA] hover:text-[#0369a1]"
        >
          Pin
        </button>
      ) : null}
    </div>
  );
}

function StudyContent({
  version,
  interactive,
  selectedTargets,
  onToggleTarget,
  onPin,
}: {
  version: DocVersion;
  interactive: boolean;
  selectedTargets: TargetRef[];
  onToggleTarget?: (target: TargetRef) => void;
  onPin?: (anchor: PinnedDoubtAnchor) => void;
}) {
  const consumedDiagrams = new Set<number>();
  for (const b of version.blocks) {
    if (b.kind === 'topic' && typeof b.topic?.diagramIndex === 'number') {
      consumedDiagrams.add(b.topic.diagramIndex);
    }
  }
  const blockLines = new Set(version.blocks.map((b) => b.line));
  const topDiagrams = version.diagrams.filter(
    (d, i) =>
      !consumedDiagrams.has(i) && (!d.afterBlockLine || !blockLines.has(d.afterBlockLine))
  );

  const summaryPoints = version.summary?.points ?? [];
  const summaryTerms = version.summary?.keyTerms ?? [];
  const summary =
    !version.isGreeting && (summaryPoints.length > 0 || summaryTerms.length > 0)
      ? { points: summaryPoints, keyTerms: summaryTerms }
      : null;

  return (
    <div className="space-y-5">
      {/* Summary card at the top of Structured Study */}
      {summary ? (
        <details
          aria-label="Summary"
          className="group rounded-2xl border border-[#E2E8F0] bg-white"
        >
          <summary className="flex cursor-pointer list-none items-center gap-2 p-4 [&::-webkit-details-marker]:hidden">
            <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-90" />
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#87CEFA]/20 text-[#0369a1]">
              <BookOpen className="h-3.5 w-3.5" />
            </span>
            <h3 className="min-w-0 flex-1 font-display text-[14px] font-bold tracking-tight text-[#0F172A]">
              Summary & key terms
            </h3>
            <span className="shrink-0 text-[10.5px] text-slate-500">
              {summary.points.length} points · {summary.keyTerms.length} key terms
            </span>
          </summary>
          <div className="border-t border-[#E2E8F0] px-4 py-3 sm:px-5">

          {summary.points.length > 0 ? (
            (() => {
              const entries = summary.points
                .map((p) => parseSummaryEntry(p))
                .filter((e): e is SummaryEntry => Boolean(e));
              const bullets = summary.points
                .filter((p) => !parseSummaryEntry(p))
                .map(cleanBullet)
                .filter(Boolean);
              return (
                <>
                  {entries.length > 0 ? (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {entries.map((entry, idx) => (
                        <div
                          key={`${entry.title}-${idx}`}
                          className="rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] px-3 py-2"
                        >
                          <p className="text-[11.5px] font-semibold text-[#0F172A]">{entry.title}</p>
                          {entry.detail ? (
                            <p className="mt-0.5 text-[11px] leading-4 text-slate-600">{entry.detail}</p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {bullets.length > 0 ? (
                    <ul className="mt-3 space-y-1.5">
                      {bullets.map((point, idx) => (
                        <li key={idx} className="flex gap-2.5 text-[12.5px] leading-5 text-slate-700">
                          <span className="mt-[8px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#40E0D0]" />
                          <span className="min-w-0 flex-1">{point}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              );
            })()
          ) : null}

          {summary.keyTerms.length > 0 ? (
            <div className="mt-4 border-t border-[#E2E8F0] pt-3.5">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                Key terms
              </p>
              <dl className="grid gap-2 sm:grid-cols-2">
                {summary.keyTerms.map((item, idx) => {
                  const termRaw = cleanBullet(item.term || '');
                  const split = termRaw.includes('::') ? parseSummaryEntry(termRaw) : null;
                  const term = split ? split.title : termRaw;
                  const definition = split
                    ? split.detail
                    : cleanBullet(item.definition || '');
                  return (
                    <div
                      key={`${term}-${idx}`}
                      className="rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] px-3 py-2"
                    >
                      <dt className="text-[11.5px] font-semibold text-[#0F172A]">{term}</dt>
                      {definition ? (
                        <dd className="mt-0.5 text-[11px] leading-4 text-slate-600">{definition}</dd>
                      ) : null}
                    </div>
                  );
                })}
              </dl>
            </div>
          ) : null}
          </div>
        </details>
      ) : null}

      {/* Roadmap / Syllabus */}
      {version.roadmap.length > 0 ? (
        <section aria-label="Roadmap and syllabus">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
              Roadmap / Syllabus
            </p>
            <p className="text-[10px] text-slate-400">{version.roadmap.length} stages</p>
          </div>
          <ol className="flex gap-2.5 overflow-x-auto pb-2">
            {version.roadmap.map((step) => (
              <li
                key={step.step}
                className="min-w-[190px] max-w-[240px] shrink-0 rounded-2xl border border-[#E2E8F0] bg-white/90 p-3"
              >
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#00BFFF]/12 font-mono text-[10px] font-semibold tabular-nums text-[#0284c7] ring-1 ring-[#87CEFA]/60">
                    {step.step}
                  </span>
                  <p className="line-clamp-2 text-[12px] font-semibold leading-4 text-[#0F172A]">
                    {step.title}
                  </p>
                </div>
                {step.detail ? (
                  <p className="mt-2 line-clamp-3 text-[10.5px] leading-4 text-slate-500">
                    {step.detail}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {topDiagrams.map((diagram, i) => (
        <details
          key={`top-${diagram.anchor || i}`}
          className="group rounded-2xl border border-[#E2E8F0] bg-white/85"
        >
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-[12px] font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
            <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90" />
            <span className="min-w-0 flex-1 truncate">
              {diagram.anchor || 'Diagram'} · {diagram.title}
            </span>
          </summary>
          <div className="border-t border-[#E2E8F0] p-3">
            <DiagramFigure
              diagram={diagram}
              interactive={interactive}
              active={diagram.anchor ? isTargetActive(selectedTargets, 'diagram', diagram.anchor) : false}
              onToggle={onToggleTarget}
            />
          </div>
        </details>
      ))}

      <div className="space-y-3">
        {version.blocks.map((block) => {
          if (block.kind === 'topic') {
            return (
              <TopicCardView
                key={`${block.line}-${block.kind}`}
                block={block}
                version={version}
                interactive={interactive}
                selectedTargets={selectedTargets}
                onToggleTarget={onToggleTarget}
              />
            );
          }
          const after = version.diagrams.filter((d) => d.afterBlockLine === block.line);
          return (
            <Fragment key={`${block.line}-${block.kind}`}>
              <BlockRow
                block={block}
                interactive={interactive}
                selectedTargets={selectedTargets}
                onToggleTarget={onToggleTarget}
                onPin={onPin}
              />
              {after.map((diagram, i) => (
                <DiagramFigure
                  key={`d-${block.line}-${diagram.anchor || i}`}
                  diagram={diagram}
                  interactive={interactive}
                  active={
                    diagram.anchor ? isTargetActive(selectedTargets, 'diagram', diagram.anchor) : false
                  }
                  onToggle={onToggleTarget}
                />
              ))}
            </Fragment>
          );
        })}
      </div>
      {version.disclaimer ? (
        <p className="border-t border-[#E2E8F0] pt-3 text-[10.5px] leading-4 text-slate-400">
          {version.disclaimer}
        </p>
      ) : null}
    </div>
  );
}

function firstLineSummary(text: string, max = 110): string {
  const firstLine = String(text || '')
    .split(/\n+/)
    .map((line) => line.replace(/[#*_`>-]+/g, ' ').replace(/\s+/g, ' ').trim())
    .find(Boolean);
  if (!firstLine) return 'Reply';
  return firstLine.length > max ? `${firstLine.slice(0, max).trim()}…` : firstLine;
}

function ChatMessage({
  message,
}: {
  message: NonNullable<WorkspaceSession['chatMessages']>[number];
}) {
  if (message.role === 'user') {
    return (
      <div className="ml-auto max-w-[88%] rounded-2xl bg-[#87CEFA]/20 px-3.5 py-2 text-[12.5px] leading-5 text-[#0F172A]">
        {message.text}
      </div>
    );
  }
  return (
    <details className="group mr-auto max-w-[92%] rounded-2xl border border-[#E2E8F0] bg-white">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-open:rotate-90" />
        <span className="min-w-0 flex-1 truncate text-[12px] text-slate-600">
          {firstLineSummary(message.text)}
        </span>
      </summary>
      <div className="whitespace-pre-wrap border-t border-[#E2E8F0] px-3.5 py-2.5 text-[12.5px] leading-5 text-slate-700">
        {message.text}
      </div>
    </details>
  );
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function DocumentPane({
  session,
  flow,
  pdfUrl,
  selectedTargets,
  onToggleTarget,
  onRevise,
  onRegenerate,
  revising,
  onPrepareExam,
  scrollToTopicQuery,
}: DocumentPaneProps) {
  const [view, setView] = useState<'structured' | 'raw'>('structured');
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const prevVersionCount = useRef(session.versions.length);

  const versions = session.versions;
  const latest = versions[versions.length - 1] || null;
  const roadmapId = session.roadmap?.id;
  const activeNodeId = session.activeNodeId || '';
  const chatMessages = (session.chatMessages ?? [])
    .filter(
      (m) =>
        (!m.roadmapId || !roadmapId || m.roadmapId === roadmapId) &&
        (!activeNodeId || !m.activeNodeId || m.activeNodeId === activeNodeId || m.activeNodeId === '')
    )
    .slice(-30);
  let lastAssistantIdx = -1;
  for (let i = chatMessages.length - 1; i >= 0; i -= 1) {
    if (chatMessages[i].role === 'assistant') {
      lastAssistantIdx = i;
      break;
    }
  }
  let currentStart = lastAssistantIdx;
  while (currentStart > 0 && chatMessages[currentStart - 1].role === 'user') currentStart -= 1;
  const earlierChat = lastAssistantIdx >= 0 ? chatMessages.slice(0, currentStart) : chatMessages;
  const currentChat = lastAssistantIdx >= 0 ? chatMessages.slice(currentStart) : [];

  const studyContent = latest ? (
    <StudyContent
      version={latest}
      interactive
      selectedTargets={selectedTargets}
      onToggleTarget={onToggleTarget}
      onPin={
        flow
          ? (anchor) =>
              flow.onPinDoubt({
                ...anchor,
                sourceNodeId: session.activeNodeId ?? anchor.sourceNodeId,
              })
          : undefined
      }
    />
  ) : null;
  const [readingProgressPct, setReadingProgressPct] = useState(0);
  const totalDocPages = Math.max(
    1,
    latest ? Math.ceil(countParagraphs(latest) / 3) : 1
  );
  const currentDocPage = Math.max(
    1,
    Math.min(totalDocPages, Math.ceil((readingProgressPct / 100) * totalDocPages) || 1)
  );

  useLenisScroll(bodyRef, view === 'structured');

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const onScroll = () => {
      const max = el.scrollHeight - el.clientHeight;
      if (max <= 0) {
        setReadingProgressPct(100);
        return;
      }
      setReadingProgressPct(Math.max(0, Math.min(100, Math.round((el.scrollTop / max) * 100))));
    };
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [session.id, versions.length, view]);

  useEffect(() => {
    if (session.versions.length > prevVersionCount.current && bodyRef.current) {
      bodyRef.current.scrollTo({ top: bodyRef.current.scrollHeight, behavior: 'smooth' });
    }
    prevVersionCount.current = session.versions.length;
  }, [session.versions.length]);

  useEffect(() => {
    if (!scrollToTopicQuery?.query || !bodyRef.current) return;
    setView('structured');
    const tokens = scrollToTopicQuery.query
      .toLowerCase()
      .split(/[\s,:/\-()]+/)
      .filter((tok) => tok.length >= 3);
    if (tokens.length === 0) return;

    const timer = window.setTimeout(() => {
      const container = bodyRef.current;
      if (!container) return;
      const candidates = Array.from(
        container.querySelectorAll<HTMLElement>('[data-topic-title]')
      );
      let bestEl: HTMLElement | null = null;
      let bestScore = 0;
      for (const el of candidates) {
        const title = el.dataset.topicTitle || '';
        let score = 0;
        if (title.includes(scrollToTopicQuery.query.toLowerCase())) score += 5;
        for (const tok of tokens) {
          if (title.includes(tok)) score += 1;
        }
        if (score > bestScore) {
          bestScore = score;
          bestEl = el;
        }
      }
      if (bestEl) {
        bestEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        bestEl.classList.add('sentence-sweep');
        window.setTimeout(() => bestEl?.classList.remove('sentence-sweep'), 1400);
      }
    }, 120);

    return () => window.clearTimeout(timer);
  }, [scrollToTopicQuery?.tick, scrollToTopicQuery?.query]);

  return (
    <section className="flex h-[78vh] min-h-0 min-w-0 flex-col bg-white/60 lg:h-full">
      {/* Header */}
      <header className="glass flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] px-5 py-3.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate font-display text-[17px] font-bold leading-tight tracking-tight text-[#0F172A]">
              {session.title}
            </h2>
            <span className="rounded-full border border-[#87CEFA]/70 bg-[#87CEFA]/20 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#0369a1]">
              {session.track}
            </span>
          </div>
          {latest ? (
            <p className="mt-1 truncate text-[11px] text-slate-400">
              {countParagraphs(latest)} paragraphs · {(latest.diagrams ?? []).length} diagrams
              {session.sourceName
                ? ` · ${session.sourceName}`
                : session.sourceType === 'prompt'
                ? ' · AI roadmap'
                : ''}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {onPrepareExam && latest && latest.rawSource.trim().length > 0 ? (
            <button
              type="button"
              onClick={onPrepareExam}
              title="Open a new Exam Sprint plan with this session's source text as My Notes"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#40E0D0] bg-[#40E0D0]/15 px-3 py-1.5 text-[11px] font-semibold text-[#0F172A] transition-colors hover:bg-[#40E0D0]/30 cursor-pointer"
            >
              <Target className="h-3 w-3 text-[#0f766e]" />
              Prepare for exam from this
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void onRegenerate()}
            disabled={revising || !latest}
            title="Regenerate this document with live AI. This adds a new version and skips the cache."
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#87CEFA]/70 bg-white px-3 py-1.5 text-[11px] font-semibold text-[#0369a1] transition-colors hover:bg-[#87CEFA]/15 disabled:opacity-50"
          >
            {revising ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            Regenerate with AI
          </button>
        </div>

        <div
          className="inline-flex shrink-0 items-center rounded-full border border-[#E2E8F0] bg-white p-1"
          role="tablist"
          aria-label="Document view"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === 'structured'}
            onClick={() => setView('structured')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold transition-colors ${
              view === 'structured'
                ? 'bg-[#00BFFF] text-[#0F172A]'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />
            Structured Study
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'raw'}
            onClick={() => setView('raw')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold transition-colors ${
              view === 'raw'
                ? 'bg-[#00BFFF] text-[#0F172A]'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />
            Raw Source
          </button>
        </div>
      </header>

      {/* Thin reading-progress bar at top of page area */}
      <div className="h-[2px] w-full shrink-0 bg-[#E2E8F0]/70" aria-hidden="true">
        <div
          className="h-full bg-[#40E0D0] transition-[width] duration-150 ease-out"
          style={{ width: `${readingProgressPct}%` }}
        />
      </div>

      {/* Body */}
      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-7 sm:py-6">
        {view === 'raw' ? (
          session.sourceType === 'pdf' ? (
            pdfUrl ? (
              <div className="space-y-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                  Uploaded PDF pages · {session.sourceName || 'source.pdf'}
                </p>
                <iframe
                  title={`PDF source: ${session.sourceName || 'uploaded PDF'}`}
                  src={`${pdfUrl}#view=FitH`}
                  className="h-[68vh] w-full rounded-2xl border border-[#E2E8F0] bg-white"
                />
              </div>
            ) : (
              <div className="space-y-3">
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] leading-5 text-amber-800">
                  The PDF page preview is kept in the browser tab where you uploaded it. The
                  extracted text is shown below.
                </p>
                <pre className="whitespace-pre-wrap break-words rounded-2xl border border-[#E2E8F0] bg-white/85 p-4 font-mono text-[12px] leading-6 text-slate-700 sm:p-5">
                  {latest?.rawSource || 'No extracted text is stored for this session.'}
                </pre>
              </div>
            )
          ) : latest?.rawSource ? (
            <div className="rounded-2xl border border-[#E2E8F0] bg-white/85 p-4 sm:p-5">
              <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                {session.sourceType === 'prompt'
                  ? 'Exact prompt before processing'
                  : 'Raw source before processing'}
              </p>
              <pre className="whitespace-pre-wrap break-words font-mono text-[12px] leading-6 text-slate-700">
                {latest.rawSource}
              </pre>
            </div>
          ) : (
            <p className="rounded-2xl border border-dashed border-[#E2E8F0] bg-white/60 p-6 text-sm text-slate-500">
              No raw source is stored for this session.
            </p>
          )
        ) : (
          <div className="mx-auto max-w-3xl space-y-6">
            {flow ? <RoadmapFlow {...flow} /> : null}
            {latest ? (
              session.roadmap ? (
                <details
                  key={`source-${latest.id}`}
                  className="group rounded-2xl border border-[#E2E8F0] bg-white/60"
                >
                  <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden">
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-90" />
                    <span className="min-w-0 flex-1 truncate font-display text-[13.5px] font-bold tracking-tight text-[#0F172A]">
                      {latest.title}
                    </span>
                    <span className="shrink-0 text-[10.5px] text-slate-500">
                      {countParagraphs(latest)} topics · folded source lesson
                    </span>
                  </summary>
                  <div className="border-t border-[#E2E8F0] p-5 sm:p-8">
                    <div className="mx-auto max-w-[68ch] font-serif-reading text-[18px] leading-[1.8]">
                      {studyContent}
                    </div>
                  </div>
                </details>
              ) : (
                <section
                  key={latest.id}
                  className="book-page animate-fade-up p-5 sm:p-8"
                  aria-label="Study content"
                >
                  <div className="mx-auto max-w-[68ch] font-serif-reading text-[18px] leading-[1.8]">
                    {studyContent}
                  </div>
                </section>
              )
            ) : null}

            {chatMessages.length > 0 ? (
              <section aria-label="Conversation" className="space-y-2.5">
                {earlierChat.length > 0 ? (
                  <details className="group rounded-2xl border border-[#E2E8F0] bg-white/70">
                    <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 [&::-webkit-details-marker]:hidden">
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-open:rotate-90" />
                      <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold text-slate-600">
                        Earlier turns · {earlierChat.length} messages
                      </span>
                    </summary>
                    <div className="space-y-2 border-t border-[#E2E8F0] p-3">
                      {earlierChat.map((m) => (
                        <ChatMessage key={m.id} message={m} />
                      ))}
                    </div>
                  </details>
                ) : null}
                {currentChat.map((m) => (
                  <ChatMessage key={m.id} message={m} />
                ))}
              </section>
            ) : null}
          </div>
        )}
      </div>

      {/* The single bottom-docked input bar in the center pane. */}
      {flow ? (
        <div className="shrink-0 border-t border-[#E2E8F0] bg-[#F7FAFC]/90 px-4 pt-3 backdrop-blur-sm sm:px-5">
          <ContinuationChatDock
            session={session}
            busy={flow.busy || revising}
            onSendChat={flow.onSendChat}
            onClearNodeTag={flow.onClearNodeTag}
            onRevise={flow.onRevise ?? onRevise}
          />
        </div>
      ) : null}
    </section>
  );
}
