import {
  NodeLessonSchema,
  type LessonSource,
  type NodeLesson,
  type Roadmap,
  type TopicNode,
} from '../src/schemas/learning.js';
import { z } from 'zod';
import { runStructuredInteraction } from './ai.js';
import { hasAnyProvider } from './llm/providers.js';
import { enforceGrounding, retrieveSources, type RetrievedSource } from './grounding.js';

export const TOTAL_PLANNED_PARTS = 3;

export const PART_TITLES = [
  'Core concepts, architecture and example',
  'Failure modes, edge cases and debugging',
  'Hands-on lab, exam angle and self-check',
] as const;

/** Detect prompts that ask to move to the next part of the active lesson. */
export function isNextPartPrompt(text: string): boolean {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[\s.!?,]+$/g, '')
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ');
  if (!t || t.length > 80) return false;
  if (/^(?:(?:let'?s|lets|let us)\s+)?move\s*forward$/.test(t)) return true;
  if (/^(?:next|continue|go on|move on|forward|next part|next lesson|part\s*\d+)(?:\s+part)?$/.test(t)) return true;
  if (/^(?:explain|teach|show)\s+(?:the\s+)?next\s+part$/.test(t)) return true;
  if (/^(?:lets|let'?s)\s+(?:do|go|move)\s+(?:the\s+)?next\s+part$/.test(t)) return true;
  return false;
}

/** Build a compact summary of what each part already covered. */
export function collectCoveredTopics(lesson: NodeLesson): string[] {
  const out = new Set<string>();
  if (lesson.partTitle) out.add(`Part ${lesson.part}: ${lesson.partTitle}`);
  for (const section of lesson.sections) out.add(section.heading);
  for (const fm of lesson.failureModes) out.add(fm.name);
  for (const note of lesson.architectureNotes.slice(0, 2)) out.add(note.slice(0, 80));
  return Array.from(out).filter(Boolean).slice(0, 24);
}

function fallbackPartContent(
  node: TopicNode,
  part: number,
  sources: LessonSource[]
): { mentalModel: string; sections: Array<{ heading: string; body: string }>; notes: string[] } {
  const title = node.title;
  const cite = sources.length > 0 ? ' [S1]' : '';
  const sourceNote =
    sources.length > 0
      ? `Background from ${sources[0].title}: ${sources[0].snippetOrClaim || sources[0].title}${cite}`
      : 'Model reasoning: no live source was available, so verify key numbers before you rely on them.';
  if (part === 2) {
    return {
      mentalModel: `${title} fails at the edges. Name the input that breaks the rule, then name the signal you would watch.${cite}`,
      sections: [
        {
          heading: 'Edge cases',
          body: `List the boundary inputs for ${title}: empty input, very large input, duplicate input, and input during a partial failure.${cite}`,
        },
        {
          heading: 'Debugging and observability',
          body: `Log one request id, one error counter, and one latency number for ${title}. Compare the normal path with the failing path. Check ${sources[0]?.domain || 'official docs'} for current limits.`,
        },
      ],
      notes: [sourceNote, 'Model reasoning: pair each failure with the metric that detects it.'],
    };
  }
  if (part === 3) {
    return {
      mentalModel: `${title} lab: build the smallest working example, then break it on purpose.${cite}`,
      sections: [
        {
          heading: 'Hands-on lab',
          body: `Write a 20-line demo of ${title}. Add one failing case. Measure the result before and after your fix.${cite}`,
        },
        {
          heading: 'Exam and interview angle',
          body: `State the definition of ${title}, draw the data flow, name one trade-off, and give one failure mode with a mitigation.`,
        },
      ],
      notes: [sourceNote, 'Model reasoning: practise a one-minute spoken answer.'],
    };
  }
  return {
    mentalModel: `Think of ${title} as a small system with an input, a decision rule, and an output. First name the rule.${cite}`,
    sections: [
      {
        heading: 'Architecture and data flow',
        body: `Input enters one component, the decision rule runs, and the result leaves with one status. Trace that path for ${title}.${cite}`,
      },
      {
        heading: 'Concrete example',
        body: 'Use a small example: one normal request and one failing request. Write the expected output for both.',
      },
      {
        heading: 'Trade-offs',
        body: `For ${title}, name what you gain and one operational cost you must monitor.${cite}`,
      },
    ],
    notes: [sourceNote, 'Model reasoning: replace the sketch with the real decision rule for your stack.'],
  };
}

export function fallbackLesson(
  node: TopicNode,
  roadmap: Roadmap,
  _mode: 'learning' | 'exam',
  opts: { part?: number; sources?: LessonSource[] } = {}
): NodeLesson {
  const part = Math.max(1, Math.min(TOTAL_PLANNED_PARTS, opts.part ?? 1));
  const sources = opts.sources ?? [];
  const title = node.title;
  const isCaching = /cach|stampede|hot key/i.test(title);
  const isConsistency = /replic|split-brain|consisten/i.test(title);
  const isQueue = /queue|async|backpressure|rate limit/i.test(title);
  const failureModes = isCaching
    ? [
        { name: 'Cache stampede', description: 'A hot key expires and many requests rebuild the same value at the same time. The database gets overloaded.', example: '10,000 requests hit an expired key at once and all miss the cache.' },
        { name: 'Hot key', description: 'One key gets most of the traffic and overloads the single node that stores it.', example: 'A celebrity profile key is read millions of times per minute.' },
        { name: 'Stale reads', description: 'The cache keeps an old value after the source of truth changes.', example: 'A price update takes minutes to show on the product page.' },
      ]
    : isConsistency
      ? [
          { name: 'Split-brain', description: 'Two replicas both believe they are the leader after a network partition. Both accept writes.', example: 'Two data centers accept conflicting writes for the same account.' },
          { name: 'Stale replica read', description: 'A read reaches a replica that has not applied the latest write yet.', example: 'A comment is saved on the leader, then missing on the next read.' },
        ]
      : isQueue
        ? [
            { name: 'Queue backlog', description: 'Producers add work faster than consumers can drain it.', example: 'A flash sale fills the order queue faster than workers process it.' },
            { name: 'Poison message', description: 'A bad job fails again and again and blocks the queue.', example: 'One malformed event retries forever at the head of the queue.' },
          ]
        : [
            { name: 'Missing prerequisite', description: 'The topic is used before its prerequisite idea is clear.', example: `Applying ${title} without its earlier concepts leads to wrong assumptions.` },
            { name: 'Boundary confusion', description: 'The mechanism is used outside the case where it is valid.', example: `Using ${title} in a different constraint setting breaks the expected result.` },
          ];
  const content = fallbackPartContent(node, part, sources);
  const cite = sources.length > 0 ? ' [S1]' : '';
  const codeExamples =
    isCaching && part !== 3
      ? [{ language: 'ts', code: "// Single-flight cache fill to avoid a stampede\nconst inflight = new Map<string, Promise<string>>();\n\nexport function getCached(key: string, load: () => Promise<string>): Promise<string> {\n  const existing = inflight.get(key);\n  if (existing) return existing;\n  const p = load().finally(() => inflight.delete(key));\n  inflight.set(key, p);\n  return p;\n}", explanation: 'Only one request rebuilds the value. The other requests wait for the same promise.', config: false }]
      : [{ language: 'ts', code: `// Part ${part} sketch for ${title}\nfunction check(input: string): boolean {\n  return input.trim().length > 0;\n}`, explanation: 'Replace this sketch with the real decision rule for the topic.', config: false }];
  const selfCheck =
    part === 3
      ? { question: `Lab check: build a small example of ${title}, then state one failure mode and how you detect it.${cite}`, options: [] as string[], answer: 'Show the working example, name one failure mode, and give the metric that detects it.', explanation: 'If you can demo it and measure it, you can use it in an interview or exam.' }
      : part === 2
        ? { question: `Which edge case breaks ${title} first, and what signal shows it?`, options: [] as string[], answer: `Name the boundary input, the failing component, and one metric or log line that shows the failure.${cite}`, explanation: 'Debugging starts from a signal, not a guess.' }
        : { question: `In one minute: what is ${title}, its data flow, and one trade-off?`, options: [] as string[], answer: `Define ${title}, trace input to output, and name one trade-off with its operational cost.${cite}`, explanation: 'If you can give a concrete example, you understand the idea well enough to apply it.' };
  const draft = NodeLessonSchema.parse({
    nodeId: node.id,
    roadmapId: roadmap.id,
    title: `${title} — Part ${part}: ${PART_TITLES[part - 1]}`,
    part,
    totalParts: TOTAL_PLANNED_PARTS,
    partTitle: PART_TITLES[part - 1],
    sections: content.sections,
    mentalModel: content.mentalModel,
    failureModes: failureModes.map((fm) => ({ ...fm, mitigation: `Add a check and a fallback for "${fm.name}" before launch, and test the failure path.` })),
    architectureNotes: [
      ...content.notes,
      `Where ${title} sits in the wider ${roadmap.title.replace(/\s+—.*$/, '')} path.`,
      'Exam focus: state the definition, draw the flow, and name one concrete failure mode.',
    ],
    codeExamples,
    rawSources: sources.map((s) => ({ title: s.title, quote: s.snippetOrClaim, url: s.url })),
    selfCheck,
    generatedAt: new Date().toISOString(),
  });
  return enforceGrounding({ lesson: draft, retrieved: sources as RetrievedSource[] }).lesson;
}

export async function generateNodeLesson(args: {
  node: TopicNode;
  roadmap: Roadmap;
  mode: 'learning' | 'exam';
  prompt?: string;
  part?: number;
  coveredTopics?: string[];
  previousSummary?: string;
  previousSources?: LessonSource[];
}): Promise<NodeLesson> {
  const { node, roadmap, mode } = args;
  const part = Math.max(1, Math.min(TOTAL_PLANNED_PARTS, args.part ?? 1));
  const covered = (args.coveredTopics ?? []).filter(Boolean).slice(-20);
  let retrieved: RetrievedSource[] = (args.previousSources ?? [])
    .filter((s) => Boolean(s.url))
    .map((s, i) => ({ ...s, id: `S${i + 1}` }));
  if (retrieved.length === 0) {
    try {
      retrieved = await retrieveSources(`${node.title} ${roadmap.title.replace(/\s+—.*$/, '')}`);
    } catch {
      retrieved = [];
    }
  }
  const fallback = () => fallbackLesson(node, roadmap, mode, { part, sources: retrieved });
  if (!hasAnyProvider(process.env)) return fallback();
  const sourceBlock =
    retrieved.length > 0
      ? retrieved.map((s) => `[${s.id}] ${s.title} (${s.url}) — ${s.snippetOrClaim || 'No snippet.'}`).join('\n')
      : 'No sources were retrieved. Do not cite [S#]. Mark inference with "Model reasoning:".';
  const partInstruction =
    part === 1
      ? 'Part 1 of 3: core concepts, architecture/data flow, one concrete example or code, and trade-offs.'
      : part === 2
        ? 'Part 2 of 3: failure modes, edge cases, debugging and observability. Do not repeat topics from earlier parts.'
        : 'Part 3 of 3: hands-on lab, exam/interview angle, and one pin-ready self-check question. Do not repeat earlier parts.';
  try {
    const raw = await runStructuredInteraction({
      task: 'node_lesson',
      systemInstruction:
        'You are Studyverse, a rigorous teacher. Return one strict JSON lesson part for the requested roadmap node. Put [S#] citations after factual claims, benchmarks, protocol details and code patterns, using only the supplied source ids. If a claim is not from a source, write "Model reasoning:" before it. Never invent URLs. Keep the total lesson scannable in under two minutes.',
      prompt: `Roadmap: ${roadmap.title}. Node ID: ${node.id}. Node title: "${node.title}". Summary: ${node.summary || ''}. Mode: ${mode}.
${partInstruction}
Already covered in earlier parts (do not repeat): ${covered.length > 0 ? covered.join('; ') : 'none'}.
Earlier part summary: ${args.previousSummary || 'none'}.
Sources:
${sourceBlock}
Return JSON: { title, partTitle, mentalModel, sections: [{heading, body}], failureModes: [{name, description, example, mitigation}], architectureNotes: [strings], codeExamples: [{language, code, explanation, config}], rawSources: [{title, quote, url}], selfCheck: {question, options, answer, explanation}, furtherReading: [{title, type, url, note}] }. Set rawSources urls and furtherReading urls to empty unless the URL is listed above.`,
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          partTitle: { type: 'string' },
          mentalModel: { type: 'string' },
          sections: { type: 'array', items: { type: 'object', properties: { heading: { type: 'string' }, body: { type: 'string' } }, required: ['heading', 'body'] } },
          failureModes: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, example: { type: 'string' }, mitigation: { type: 'string' } }, required: ['name', 'description', 'example', 'mitigation'] } },
          architectureNotes: { type: 'array', items: { type: 'string' } },
          codeExamples: { type: 'array', items: { type: 'object', properties: { language: { type: 'string' }, code: { type: 'string' }, explanation: { type: 'string' }, config: { type: 'boolean' } }, required: ['language', 'code', 'explanation'] } },
          rawSources: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, quote: { type: 'string' }, url: { type: 'string' } }, required: ['title', 'quote', 'url'] } },
          selfCheck: { type: 'object', properties: { question: { type: 'string' }, options: { type: 'array', items: { type: 'string' } }, answer: { type: 'string' }, explanation: { type: 'string' } }, required: ['question', 'options', 'answer', 'explanation'] },
          furtherReading: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, type: { type: 'string' }, url: { type: 'string' }, note: { type: 'string' } }, required: ['title', 'type', 'url', 'note'] } },
        },
        required: ['title', 'mentalModel', 'failureModes', 'architectureNotes', 'codeExamples', 'rawSources', 'selfCheck'],
      },
      validator: z.object({
        title: z.string().min(1),
        partTitle: z.string().default(''),
        mentalModel: z.string().min(1),
        sections: z.array(z.object({ heading: z.string().min(1), body: z.string().min(1) })).default([]),
        failureModes: z.array(z.object({ name: z.string().min(1), description: z.string().min(1), example: z.string().default(''), mitigation: z.string().default('') })).min(1),
        architectureNotes: z.array(z.string().min(1)).min(1),
        codeExamples: z.array(z.object({ language: z.string().min(1), code: z.string().min(1), explanation: z.string().default(''), config: z.boolean().optional() })).default([]),
        rawSources: z.array(z.object({ title: z.string().min(1), quote: z.string().default(''), url: z.string().default('') })).default([]),
        selfCheck: z.object({ question: z.string().min(1), options: z.array(z.string()).default([]), answer: z.string().min(1), explanation: z.string().default('') }),
        furtherReading: z.array(z.object({ title: z.string().min(1), type: z.enum(['docs', 'book', 'paper', 'guide']).default('guide'), url: z.string().default(''), note: z.string().default('') })).default([]),
      }),
      maxAttempts: 2,
    });
    const parsed = NodeLessonSchema.parse({
      ...raw,
      nodeId: node.id,
      roadmapId: roadmap.id,
      part,
      totalParts: TOTAL_PLANNED_PARTS,
      partTitle: raw.partTitle || PART_TITLES[part - 1],
      title: raw.title || `${node.title} — Part ${part}`,
      furtherReading: (raw.furtherReading ?? []).map((r) => ({ title: r.title, type: r.type, url: r.url || undefined, note: r.note })),
      sources: [],
      groundingStatus: 'model_only',
      generatedAt: new Date().toISOString(),
    });
    return enforceGrounding({ lesson: parsed, retrieved }).lesson;
  } catch (err) {
    console.warn('[Studyverse] Node lesson AI failed; using local lesson:', (err as Error)?.message || err);
    return fallback();
  }
}
