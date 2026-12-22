import { randomUUID } from 'crypto';
import { z } from 'zod';
import {
  DoubtAnswerSchema,
  ExamSprintSchema,
  NodeLessonSchema,
  RoadmapSchema,
  TopicNodeSchema,
  type DoubtAnswer,
  type DoubtAnswerMode,
  type ExamSprint,
  type NodeLesson,
  type Roadmap,
  type TopicNode,
} from '../src/schemas/learning.js';
import { runStructuredInteraction, runStructuredInteractionWithMeta } from './ai.js';
import { hasAnyProvider } from './llm/providers.js';
import { buildExamSprintFallback, findRoadmapNode, flattenRoadmap, normalizeRoadmapStatuses } from '../src/lib/curriculum.js';
import { isGreetingInput } from './workspace.js';

/** Pull a timeframe such as "1 month", "2 weeks", "10 days" out of a prompt. */
export function extractTimeframe(prompt: string): string {
  const match = prompt.match(
    /\b(?:in|within|over|for)\s+(\d{1,2})\s*(day|days|week|weeks|month|months)\b/i
  );
  if (match) return `${match[1]} ${match[2].toLowerCase()}`;
  const plain = prompt.match(/\b(\d{1,2})\s*(day|days|week|weeks|month|months)\b/i);
  if (plain) return `${plain[1]} ${plain[2].toLowerCase()}`;
  return '3 months';
}

/** Timeframe in weeks. A month is 4 study weeks. */
function timeframeWeeks(timeframe: string): number {
  const m = timeframe.match(/(\d{1,2})\s*(day|days|week|weeks|month|months)/i);
  const count = m ? Math.max(1, Math.min(60, Number(m[1]))) : 3;
  const unit = m ? m[2].toLowerCase() : 'month';
  if (unit.startsWith('day')) return Math.max(1, Math.ceil(count / 5));
  if (unit.startsWith('week')) return count;
  return count * 4;
}

/** The roadmap is capped at 3 months (12 weeks). Shorter requests stay shorter. */
export function clampTimeframe(timeframe: string): string {
  const trimmed = (timeframe || '').trim();
  if (!trimmed) return '3 months';
  return timeframeWeeks(trimmed) > 12 ? '3 months' : trimmed;
}

function timeframeToShape(timeframe: string): { weeks: number; daysPerWeek: number } {
  const m = timeframe.match(/(\d{1,2})\s*(day|days|week|weeks|month|months)/i);
  const count = m ? Math.max(1, Math.min(60, Number(m[1]))) : 3;
  const unit = m ? m[2].toLowerCase() : 'month';
  if (unit.startsWith('day')) {
    const weeks = Math.max(1, Math.ceil(count / 5));
    return { weeks: Math.min(12, weeks), daysPerWeek: Math.min(5, Math.max(1, count)) };
  }
  if (unit.startsWith('week')) {
    return { weeks: Math.min(12, count), daysPerWeek: 4 };
  }
  return { weeks: Math.min(12, count * 4), daysPerWeek: 4 };
}

function topicFromPrompt(prompt: string): string {
  const cleaned = prompt
    .replace(/\b(i want to|i'd like to|help me|please|learn|study|prepare for|in|within|over|for)\b/gi, ' ')
    .replace(/\b\d{1,2}\s*(day|days|week|weeks|month|months)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s:+#.-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 2 ? cleaned.slice(0, 80) : 'Study topic';
}

const SYSTEM_DESIGN_HINTS = [
  'Caching and cache stampedes',
  'Hot keys and load balancing',
  'Replication and split-brain',
  'Queues and async processing',
  'Sharding and data partitioning',
  'Consistency, availability and CAP trade-offs',
  'Rate limiting and backpressure',
  'Observability and failure drills',
];

function fallbackRoadmap(
  prompt: string,
  timeframe: string,
  mode: 'learning' | 'exam'
): Roadmap {
  const topic = topicFromPrompt(prompt);
  const shape = timeframeToShape(timeframe);
  const isSystemDesign = /system\s*design/i.test(prompt);
  const stages = isSystemDesign
    ? SYSTEM_DESIGN_HINTS
    : [
        `${topic} foundations`,
        `${topic} core concepts`,
        `${topic} mechanisms and examples`,
        `${topic} failure modes and edge cases`,
        `${topic} applied practice`,
        `${topic} revision and recall`,
        `${topic} advanced patterns`,
        `${topic} exam-style problems`,
      ];

  let stageIndex = 0;
  let nodeCounter = 0;
  const weeks: Roadmap['weeks'] = [];
  const firstWeekNodes: string[] = [];

  for (let w = 1; w <= shape.weeks; w++) {
    const days: Roadmap['weeks'][number]['days'] = [];
    for (let d = 1; d <= shape.daysPerWeek; d++) {
      const title = stages[stageIndex % stages.length];
      stageIndex += 1;
      nodeCounter += 1;
      const nodeId = `node-w${w}-d${d}-${nodeCounter}`;
      const previous = firstWeekNodes.length > 0 ? firstWeekNodes.slice(-2) : [];
      const prerequisites =
        w === 1 && d === 1 ? [] : previous.length > 0 ? previous : [firstWeekNodes[0] ?? `node-w${w}-d${Math.max(1, d - 1)}-${nodeCounter - 1}`].filter(Boolean);
      const examWeight = isSystemDesign
        ? Math.min(30, 10 + Math.round((stageIndex % 4) * 5))
        : Math.min(25, 8 + Math.round((stageIndex % 5) * 4));
      const node: TopicNode = {
        id: nodeId,
        title: `${title}`,
        prerequisites: prerequisites.filter((p) => p !== nodeId),
        estimatedHours: 2,
        examWeight,
        status: w === 1 && d === 1 ? 'available' : 'locked',
        summary: `Study ${title} for ${topic}. Build the mental model, write one concrete example, and name one failure mode.`,
        questionPatterns:
          mode === 'exam'
            ? ['Define and explain', 'Compare two approaches', 'Solve a short applied question']
            : undefined,
        timedDrillMinutes: mode === 'exam' ? (examWeight >= 20 ? 25 : 15) : undefined,
      };
      days.push({
        id: `day-w${w}-d${d}`,
        day: (w - 1) * shape.daysPerWeek + d,
        title: `Day ${(w - 1) * shape.daysPerWeek + d}: ${title}`,
        nodes: [node],
      });
      if (firstWeekNodes.length < 3) firstWeekNodes.push(nodeId);
    }
    weeks.push({
      id: `week-${w}`,
      week: w,
      title: `Week ${w}: ${w === shape.weeks ? 'Consolidation' : stages[((w - 1) * shape.daysPerWeek) % stages.length]}`,
      focus: `Build and practise ${topic} in a steady weekly rhythm.`,
      days,
    });
  }

  return normalizeRoadmapStatuses({
    id: `roadmap-${randomUUID().slice(0, 8)}`,
    title: `${topic} — ${timeframe} roadmap`,
    timeframe,
    mode,
    weeks,
    createdAt: new Date().toISOString(),
  });
}

// Loose AI shape: IDs and prerequisites are normalized on the server.
const AiRoadmapSchema = z.object({
  title: z.string().trim().min(1).max(200),
  weeks: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        focus: z.string().trim().max(400).optional().default(''),
        days: z
          .array(
            z.object({
              title: z.string().trim().min(1).max(160),
              nodes: z
                .array(
                  z.object({
                    id: z.string().trim().max(80).optional(),
                    title: z.string().trim().min(1).max(160),
                    summary: z.string().trim().max(600).optional().default(''),
                    prerequisites: z.array(z.string().trim().max(80)).max(12).optional().default([]),
                    estimatedHours: z.number().finite().min(0).max(200).optional().default(2),
                    examWeight: z.number().finite().min(0).max(100).optional().default(10),
                  })
                )
                .min(1)
                .max(8),
            })
          )
          .min(1)
          .max(7),
      })
    )
    .min(1)
    .max(12),
});

function finalizeAiRoadmap(
  raw: z.infer<typeof AiRoadmapSchema>,
  prompt: string,
  timeframe: string,
  mode: 'learning' | 'exam'
): Roadmap {
  // Build canonical IDs, then remap prerequisites by the AI's IDs or titles.
  const keyToId = new Map<string, string>();
  const idMap = new Map<string, string>();
  let counter = 0;
  const maxWeeks = timeframeToShape(timeframe).weeks;
  const weeks: Roadmap['weeks'] = raw.weeks.slice(0, maxWeeks).map((week, wi) => ({
    id: `week-${wi + 1}`,
    week: wi + 1,
    title: week.title,
    focus: week.focus || '',
    days: week.days.map((day, di) => ({
      id: `day-w${wi + 1}-d${di + 1}`,
      day: wi * 7 + di + 1,
      title: day.title,
      nodes: day.nodes.map((node, ni) => {
        counter += 1;
        const id = `node-w${wi + 1}-d${di + 1}-${counter}`;
        if (node.id) {
          idMap.set(node.id, id);
          keyToId.set(node.id.toLowerCase(), id);
        }
        keyToId.set(node.title.toLowerCase(), id);
        return {
          id,
          title: node.title,
          prerequisites: [] as string[],
          estimatedHours: node.estimatedHours,
          examWeight: node.examWeight,
          status: 'locked' as const,
          summary: node.summary || undefined,
          questionPatterns:
            mode === 'exam'
              ? ['Define and explain', 'Compare two approaches', 'Solve a short applied question']
              : undefined,
          timedDrillMinutes:
            mode === 'exam' ? (node.examWeight >= 20 ? 25 : 15) : undefined,
          _rawPrereqs: node.prerequisites,
        };
      }),
    })),
  }));

  // Resolve prerequisites after all IDs exist. Drop unknown/self references.
  const allIds = new Set<string>();
  for (const week of weeks) {
    for (const day of week.days) {
      for (const node of day.nodes) allIds.add(node.id);
    }
  }
  for (const week of weeks) {
    for (const day of week.days) {
      for (const node of day.nodes) {
        const rawPrereqs = (node as unknown as { _rawPrereqs?: string[] })._rawPrereqs ?? [];
        const resolved = rawPrereqs
          .map((p) => idMap.get(p) ?? keyToId.get(p.toLowerCase()) ?? (allIds.has(p) ? p : undefined))
          .filter((p): p is string => Boolean(p) && p !== node.id);
        node.prerequisites = Array.from(new Set(resolved)).slice(0, 6);
        delete (node as unknown as { _rawPrereqs?: string[] })._rawPrereqs;
      }
    }
  }

  return normalizeRoadmapStatuses({
    id: `roadmap-${randomUUID().slice(0, 8)}`,
    title: raw.title || `${topicFromPrompt(prompt)} — ${timeframe} roadmap`,
    timeframe,
    mode,
    weeks,
    createdAt: new Date().toISOString(),
  });
}

function hasLlmProvider(): boolean {
  return hasAnyProvider(process.env);
}

export async function generateRoadmap(
  prompt: string,
  timeframeRaw: string,
  mode: 'learning' | 'exam'
): Promise<Roadmap> {
  const timeframe = clampTimeframe(timeframeRaw);
  const fallback = () => fallbackRoadmap(prompt, timeframe, mode);
  if (!hasLlmProvider() || isGreetingInput(prompt)) return fallback();
  try {
    const raw = await runStructuredInteraction({
      task: 'roadmap',
      systemInstruction:
        'You are Studyverse, a curriculum architect. Return a strict JSON roadmap with weeks, each containing days, each containing topic nodes. Use concrete subtopics in study order. Keep the node count practical: 1 node per day. The maximum plan is 3 months (12 weeks). If the requested timeframe is shorter, honor it exactly.',
      prompt: `Create a ${timeframe} roadmap to learn "${prompt}". Mode: ${mode}. The plan must fit the requested timeframe and must not exceed 3 months (12 weeks). Return JSON: { title, weeks: [{ title, focus, days: [{ title, nodes: [{ id, title, summary, prerequisites, estimatedHours, examWeight }] }] }] }. Prerequisites must reference earlier node ids. Include real failure modes and exam-style topics in the node titles.`,
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          weeks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                focus: { type: 'string' },
                days: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      title: { type: 'string' },
                      nodes: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            id: { type: 'string' },
                            title: { type: 'string' },
                            summary: { type: 'string' },
                            prerequisites: { type: 'array', items: { type: 'string' } },
                            estimatedHours: { type: 'number' },
                            examWeight: { type: 'number' },
                          },
                          required: ['id', 'title', 'summary', 'prerequisites', 'estimatedHours', 'examWeight'],
                        },
                      },
                    },
                    required: ['title', 'nodes'],
                  },
                },
              },
              required: ['title', 'focus', 'days'],
            },
          },
        },
        required: ['title', 'weeks'],
      },
      validator: AiRoadmapSchema,
      maxAttempts: 2,
    });
    return RoadmapSchema.parse(finalizeAiRoadmap(raw, prompt, timeframe, mode));
  } catch (err) {
    console.warn('[Studyverse] Roadmap AI failed; using local roadmap:', (err as Error)?.message || err);
    return fallback();
  }
}

function fallbackLesson(node: TopicNode, roadmap: Roadmap, mode: 'learning' | 'exam'): NodeLesson {
  const title = node.title;
  const isCaching = /cach|stampede|hot key/i.test(title);
  const isConsistency = /replic|split-brain|consisten/i.test(title);
  const isQueue = /queue|async|backpressure|rate limit/i.test(title);
  const failureModes = isCaching
    ? [
        {
          name: 'Cache stampede',
          description:
            'A hot key expires and many requests rebuild the same value at the same time. The database gets overloaded.',
          example: '10,000 requests hit an expired key at once and all miss the cache.',
        },
        {
          name: 'Hot key',
          description: 'One key gets most of the traffic and overloads the single node that stores it.',
          example: 'A celebrity profile key is read millions of times per minute.',
        },
        {
          name: 'Stale reads',
          description: 'The cache keeps an old value after the source of truth changes.',
          example: 'A price update takes minutes to show on the product page.',
        },
      ]
    : isConsistency
      ? [
          {
            name: 'Split-brain',
            description:
              'Two replicas both believe they are the leader after a network partition. Both accept writes.',
            example: 'Two data centers accept conflicting writes for the same account.',
          },
          {
            name: 'Stale replica read',
            description: 'A read reaches a replica that has not applied the latest write yet.',
            example: 'A comment is saved on the leader, then missing on the next read.',
          },
        ]
      : isQueue
        ? [
            {
              name: 'Queue backlog',
              description: 'Producers add work faster than consumers can drain it.',
              example: 'A flash sale fills the order queue faster than workers process it.',
            },
            {
              name: 'Poison message',
              description: 'A bad job fails again and again and blocks the queue.',
              example: 'One malformed event retries forever at the head of the queue.',
            },
          ]
        : [
            {
              name: 'Missing prerequisite',
              description: 'The topic is used before its prerequisite idea is clear.',
              example: `Applying ${title} without its earlier concepts leads to wrong assumptions.`,
            },
            {
              name: 'Boundary confusion',
              description: 'The mechanism is used outside the case where it is valid.',
              example: `Using ${title} in a setting with different constraints breaks the expected result.`,
            },
          ];

  return {
    nodeId: node.id,
    roadmapId: roadmap.id,
    title: `${title} — ${mode === 'exam' ? 'Exam lesson' : 'Lesson'}`,
    mentalModel: `Think of ${title} as a small system with an input, a decision rule, and an output. First name the rule. Then test it with one normal case and one failure case.`,
    failureModes: failureModes.map((fm) => ({
      ...fm,
      mitigation: `Add a check and a fallback for "${fm.name}" before launch, and test the failure path.`,
    })),
    architectureNotes: [
      `Where ${title} sits in the wider ${roadmap.title.replace(/\s+—.*$/, '')} path.`,
      `Trade-off: ${title} adds power, but it also adds one operational cost you must monitor.`,
      `Exam focus: state the definition, draw the flow, and name one concrete failure mode.`,
    ],
    codeExamples: isCaching
      ? [
          {
            language: 'ts',
            code: "// Single-flight cache fill to avoid a stampede\nconst inflight = new Map<string, Promise<string>>();\n\nexport function getCached(key: string, load: () => Promise<string>): Promise<string> {\n  const existing = inflight.get(key);\n  if (existing) return existing;\n  const p = load().finally(() => inflight.delete(key));\n  inflight.set(key, p);\n  return p;\n}",
            explanation: 'Only one request rebuilds the value. The other requests wait for the same promise.',
            config: false,
          },
        ]
      : [
          {
            language: 'ts',
            code: `// A tiny check for ${title}\nfunction check(input: string): boolean {\n  return input.trim().length > 0;\n}`,
            explanation: 'Replace this sketch with the real decision rule for the topic.',
            config: false,
          },
        ],
    rawSources: [
      {
        title: `Your study session: ${node.summary || title}`,
        quote: node.summary || '',
        url: '',
      },
    ],
    selfCheck: {
      question: `In one minute: what is ${title}, and what is one failure mode?`,
      options: [],
      answer: `Define ${title}, name its mechanism, and give one concrete failure mode such as the ones listed above.`,
      explanation: 'If you can give a concrete example, you understand the idea well enough to apply it.',
    },
    generatedAt: new Date().toISOString(),
  };
}

/** Find a week number in a short navigation message such as "move with the Week 2nd". */
export function parseWeekNavigation(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (!t || t.length > 90) return null;
  const ordinals: Record<string, number> = {
    first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6,
    seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12,
  };
  const navVerb = /\b(?:move|go|jump|switch|open|start|continue|study|show|take|next|back|lets|let's)\b/.test(t);
  const numeric = t.match(/\b(?:week\s*#?\s*(\d{1,2})(?:st|nd|rd|th)?|(\d{1,2})(?:st|nd|rd|th)?\s*week)\b/);
  if (numeric) {
    const n = Number(numeric[1] || numeric[2]);
    if (navVerb || t.length <= 30) return n >= 1 && n <= 60 ? n : null;
  }
  for (const [word, n] of Object.entries(ordinals)) {
    if (new RegExp(`\\b${word}\\s+week\\b`).test(t) && (navVerb || t.length <= 30)) return n;
  }
  return null;
}

/** Detect short prompts that mean "teach the active node now". */
export function isStudyContinuePrompt(text: string): boolean {
  const t = text.trim().toLowerCase().replace(/[.!?]+$/, '');
  return /^(?:(?:let'?s|lets|let us)\s+)?(?:study|learn|start|continue|resume|open|proceed|go on|move on|next)(?:\s+(?:this|it|here|node|lesson|this node|this lesson))?$/.test(
    t
  );
}

export async function generateNodeLesson(args: {
  node: TopicNode;
  roadmap: Roadmap;
  mode: 'learning' | 'exam';
  prompt?: string;
}): Promise<NodeLesson> {
  const { node, roadmap, mode } = args;
  const fallback = () => fallbackLesson(node, roadmap, mode);
  if (!hasLlmProvider()) return fallback();
  try {
    const raw = await runStructuredInteraction({
      task: 'node_lesson',
      systemInstruction:
        'You are Studyverse, a rigorous teacher. Return one strict, compact JSON lesson for the requested roadmap node. Keep it scannable: mentalModel is 1-2 sentences. failureModes has 1-2 items, each with a concrete example and a concrete mitigation. architectureNotes has 3-5 short bullets that cover key options and trade-offs. selfCheck has one short recall or edge-case question. Raw sources must be quotes or references from the supplied context; do not invent URLs.',
      prompt: `Roadmap: ${roadmap.title}. Node ID: ${node.id}. Node title: "${node.title}". Summary: ${node.summary || ''}. Mode: ${mode}. Return compact JSON matching the schema. Use concrete numbers. Keep the total lesson short enough to scan in under one minute.`,
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          mentalModel: { type: 'string' },
          failureModes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                description: { type: 'string' },
                example: { type: 'string' },
                mitigation: { type: 'string' },
              },
              required: ['name', 'description', 'example', 'mitigation'],
            },
          },
          architectureNotes: { type: 'array', items: { type: 'string' } },
          codeExamples: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                language: { type: 'string' },
                code: { type: 'string' },
                explanation: { type: 'string' },
                config: { type: 'boolean' },
              },
              required: ['language', 'code', 'explanation'],
            },
          },
          rawSources: {
            type: 'array',
            items: {
              type: 'object',
              properties: { title: { type: 'string' }, quote: { type: 'string' }, url: { type: 'string' } },
              required: ['title', 'quote', 'url'],
            },
          },
          selfCheck: {
            type: 'object',
            properties: {
              question: { type: 'string' },
              options: { type: 'array', items: { type: 'string' } },
              answer: { type: 'string' },
              explanation: { type: 'string' },
            },
            required: ['question', 'options', 'answer', 'explanation'],
          },
        },
        required: ['title', 'mentalModel', 'failureModes', 'architectureNotes', 'codeExamples', 'rawSources', 'selfCheck'],
      },
      validator: z.object({
        title: z.string().min(1),
        mentalModel: z.string().min(1),
        failureModes: z
          .array(
            z.object({
              name: z.string().min(1),
              description: z.string().min(1),
              example: z.string(),
              mitigation: z.string().default(''),
            })
          )
          .min(1),
        architectureNotes: z.array(z.string().min(1)).min(1),
        codeExamples: z
          .array(
            z.object({
              language: z.string().min(1),
              code: z.string().min(1),
              explanation: z.string(),
              config: z.boolean().optional(),
            })
          )
          .default([]),
        rawSources: z
          .array(z.object({ title: z.string().min(1), quote: z.string(), url: z.string() }))
          .default([]),
        selfCheck: z.object({
          question: z.string().min(1),
          options: z.array(z.string()).default([]),
          answer: z.string().min(1),
          explanation: z.string().default(''),
        }),
      }),
      maxAttempts: 2,
    });
    return NodeLessonSchema.parse({
      ...raw,
      nodeId: node.id,
      roadmapId: roadmap.id,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('[Studyverse] Node lesson AI failed; using local lesson:', (err as Error)?.message || err);
    return fallback();
  }
}

function isShortGreeting(text: string): boolean {
  return isGreetingInput(text);
}

export interface ContinuationReply {
  text: string;
  greeting: boolean;
}

/** Contextual reply for short greetings in the workspace chat. */
export function buildContextualGreeting(args: {
  roadmap: Roadmap | null;
  activeNodeId?: string | null;
  mode: 'learning' | 'exam';
}): string {
  const entry = findRoadmapNode(args.roadmap, args.activeNodeId);
  if (entry) {
    return `Hello. You are on "${entry.node.title}" (${args.mode === 'exam' ? 'Exam Path' : 'Learning Path'}). Click the node again for a lesson, or ask a doubt about it here.`;
  }
  if (args.roadmap) {
    const available = flattenRoadmap(args.roadmap).find((n) => n.node.status === 'available');
    return `Hello. Your roadmap "${args.roadmap.title}" is ready. ${available ? `Start with "${available.node.title}", or ` : ''}pick any unlocked node to begin.`;
  }
  return 'Hi! What do you want to learn? Try "I want to learn DevOps" and I will build your roadmap.';
}

export async function generateDoubtAnswer(args: {
  sessionId: string;
  question: string;
  mode: DoubtAnswerMode;
  nodeId?: string;
  anchorId?: string;
  quote?: string;
  roadmap?: Roadmap | null;
  contextText?: string;
  /** Set true for fast continuation chat: single call, no draft -> verify pass. */
  skipVerification?: boolean;
}): Promise<DoubtAnswer> {
  const { question, mode } = args;
  const entry = findRoadmapNode(args.roadmap, args.nodeId);
  const nodeTitle = entry?.node.title || 'General';
  const quote = (args.quote || '').trim();
  const contextBits = [
    entry ? `Node: ${entry.node.title}. ${entry.node.summary || ''}` : '',
    quote ? `Pinned quote: "${quote}"` : '',
    (args.contextText || '').slice(0, 1500),
  ]
    .filter(Boolean)
    .join('\n');

  const fallback = (): DoubtAnswer => {
    const baseAnswer =
      mode === 'mcq'
        ? `Here is a quick check on ${nodeTitle}.`
        : mode === 'interview'
          ? `Interview framing for ${nodeTitle}: state the definition, explain the mechanism, then give one trade-off and one failure mode.`
          : mode === 'competitive'
            ? `Problem-solving framing for ${nodeTitle}: restate the input, list constraints, choose a structure, then check time and space cost.`
            : `${nodeTitle}: ${quote ? `"${quote.slice(0, 200)}" asks about ` : ''}${question.trim()} Start from the definition, then apply it to a concrete example. If the idea fails, name the failure mode and the condition that caused it.`;
    return DoubtAnswerSchema.parse({
      id: `doubt-${randomUUID()}`,
      sessionId: args.sessionId,
      nodeId: args.nodeId || '',
      anchorId: args.anchorId || '',
      quote,
      mode,
      question,
      answer: baseAnswer,
      mcqs:
        mode === 'mcq'
          ? [
              {
                question: `Which statement best describes ${nodeTitle}?`,
                options: [
                  `It has a clear mechanism and a known failure mode.`,
                  `It works without any trade-off.`,
                  `It never fails under load.`,
                  `It removes the need to check prerequisites.`,
                ],
                correctIndex: 0,
                explanation: 'Strong answers pair the mechanism with a concrete failure mode.',
              },
            ]
          : [],
      followUps: [
        `Give a concrete example of ${nodeTitle}.`,
        `What is one failure mode of ${nodeTitle}?`,
      ],
      sources: quote ? [{ quote, note: 'Pinned from the center pane' }] : [],
      createdAt: new Date().toISOString(),
    });
  };

  if (!hasLlmProvider()) return fallback();
  try {
    const { data: raw, meta } = await runStructuredInteractionWithMeta({
      task: 'doubt_answer',
      skipVerification: args.skipVerification,
      systemInstruction:
        'You are Studyverse, a contextual doubt solver. Answer only from the supplied question, pinned quote, and node context. Return strict JSON.',
      prompt: `Doubt mode: ${mode}. Question: "${question}".\nContext:\n${contextBits || 'No extra context.'}\nReturn JSON: { answer, mcqs: [{ question, options (4 strings), correctIndex (0-3), explanation }], followUps: [strings], sources: [{ quote, note }] }. Use mcqs only for mode "mcq" (1-3 items), else [].`,
      schema: {
        type: 'object',
        properties: {
          answer: { type: 'string' },
          mcqs: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                question: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
                correctIndex: { type: 'integer' },
                explanation: { type: 'string' },
              },
              required: ['question', 'options', 'correctIndex', 'explanation'],
            },
          },
          followUps: { type: 'array', items: { type: 'string' } },
          sources: {
            type: 'array',
            items: {
              type: 'object',
              properties: { quote: { type: 'string' }, note: { type: 'string' } },
              required: ['quote', 'note'],
            },
          },
        },
        required: ['answer', 'mcqs', 'followUps', 'sources'],
      },
      validator: z.object({
        answer: z.string().min(1),
        mcqs: z
          .array(
            z.object({
              question: z.string().min(1),
              options: z.array(z.string().min(1)).length(4),
              correctIndex: z.number().int().min(0).max(3),
              explanation: z.string().default(''),
            })
          )
          .default([]),
        followUps: z.array(z.string()).default([]),
        sources: z.array(z.object({ quote: z.string(), note: z.string().default('') })).default([]),
      }),
      maxAttempts: 2,
    });
    return DoubtAnswerSchema.parse({
      ...raw,
      id: `doubt-${randomUUID()}`,
      sessionId: args.sessionId,
      nodeId: args.nodeId || '',
      anchorId: args.anchorId || '',
      quote,
      mode,
      question,
      meta: {
        providerUsed: meta.providerUsed,
        fallbackUsed: meta.fallbackUsed,
        verified: meta.verified,
      },
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('[Studyverse] Doubt AI failed; using local answer:', (err as Error)?.message || err);
    return fallback();
  }
}

export async function generateExamSprint(args: {
  roadmap: Roadmap;
  weakNodeIds?: string[];
  title?: string;
}): Promise<ExamSprint> {
  const base = buildExamSprintFallback(args.roadmap, {
    weakNodeIds: args.weakNodeIds,
    title: args.title,
  });
  if (!hasLlmProvider()) return ExamSprintSchema.parse(base);
  try {
    const { data: raw, meta } = await runStructuredInteractionWithMeta({
      task: 'exam_sprint',
      systemInstruction:
        'You are Studyverse, an exam strategist. Build an exam sprint from the supplied roadmap. Reuse the exact node IDs. Return strict JSON.',
      prompt: `Roadmap: ${JSON.stringify(
        flattenRoadmap(args.roadmap).map((n) => ({
          id: n.node.id,
          title: n.node.title,
          examWeight: n.node.examWeight,
          prerequisites: n.node.prerequisites,
          status: n.node.status,
        }))
      )}. Weak nodes: ${JSON.stringify(args.weakNodeIds ?? [])}. Return { title, weightings: [{ nodeId, title, examWeight, questionPatterns }], timedDrills: [{ id, title, minutes, nodeIds, questions }], weakConceptSprint: [{ nodeId, reason, drill }] }. Every nodeId must come from the roadmap.`,
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          weightings: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                nodeId: { type: 'string' },
                title: { type: 'string' },
                examWeight: { type: 'number' },
                questionPatterns: { type: 'array', items: { type: 'string' } },
              },
              required: ['nodeId', 'title', 'examWeight', 'questionPatterns'],
            },
          },
          timedDrills: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                title: { type: 'string' },
                minutes: { type: 'integer' },
                nodeIds: { type: 'array', items: { type: 'string' } },
                questions: { type: 'array', items: { type: 'string' } },
              },
              required: ['id', 'title', 'minutes', 'nodeIds', 'questions'],
            },
          },
          weakConceptSprint: {
            type: 'array',
            items: {
              type: 'object',
              properties: { nodeId: { type: 'string' }, reason: { type: 'string' }, drill: { type: 'string' } },
              required: ['nodeId', 'reason', 'drill'],
            },
          },
        },
        required: ['title', 'weightings', 'timedDrills', 'weakConceptSprint'],
      },
      validator: z.object({
        title: z.string().min(1),
        weightings: z
          .array(
            z.object({
              nodeId: z.string().min(1),
              title: z.string().default(''),
              examWeight: z.number().min(0).max(100),
              questionPatterns: z.array(z.string()).default([]),
            })
          )
          .min(1),
        timedDrills: z
          .array(
            z.object({
              id: z.string().min(1),
              title: z.string().min(1),
              minutes: z.number().int().min(1).max(240),
              nodeIds: z.array(z.string().min(1)).min(1),
              questions: z.array(z.string()).default([]),
            })
          )
          .min(1),
        weakConceptSprint: z
          .array(z.object({ nodeId: z.string().min(1), reason: z.string().default(''), drill: z.string().default('') }))
          .default([]),
      }),
      maxAttempts: 2,
    });
    const validIds = new Set(flattenRoadmap(args.roadmap).map((n) => n.node.id));
    const filtered = {
      id: base.id,
      roadmapId: args.roadmap.id,
      title: raw.title,
      weightings: raw.weightings.filter((w) => validIds.has(w.nodeId)),
      timedDrills: raw.timedDrills
        .map((d) => ({ ...d, nodeIds: d.nodeIds.filter((id) => validIds.has(id)) }))
        .filter((d) => d.nodeIds.length > 0),
      weakConceptSprint: raw.weakConceptSprint.filter((w) => validIds.has(w.nodeId)),
      meta: {
        providerUsed: meta.providerUsed,
        fallbackUsed: meta.fallbackUsed,
        verified: meta.verified,
      },
      createdAt: new Date().toISOString(),
    };
    const parsed = ExamSprintSchema.safeParse(filtered);
    return parsed.success ? parsed.data : ExamSprintSchema.parse(base);
  } catch (err) {
    console.warn('[Studyverse] Exam sprint AI failed; using local sprint:', (err as Error)?.message || err);
    return ExamSprintSchema.parse(base);
  }
}

export { isShortGreeting, TopicNodeSchema };
