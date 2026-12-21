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

const TEMPERATURE = 0.15;
export const DISCLAIMER_TEXT = 'AI-generated study aid; verify critical details and may contain errors.';

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY;
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

function normalizeKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function shuffleWithSeed<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  let s = seed || 1;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function rotateOptions(
  correct: string,
  wrong: [string, string, string],
  seed: number
): { options: [string, string, string, string]; correctIndex: number } {
  const mixed = shuffleWithSeed([correct, ...wrong], seed);
  return {
    options: [mixed[0], mixed[1], mixed[2], mixed[3]] as [string, string, string, string],
    correctIndex: mixed.indexOf(correct),
  };
}

// ---------------------------------------------------------------------------
// Markdown / plain text parser (supports code meta, examples, notes)
// ---------------------------------------------------------------------------

function parseFenceInfo(info: string): { lang?: string; meta?: CodeMeta } {
  const trimmed = info.trim();
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const lang = tokens[0] && !tokens[0].includes('=') ? tokens[0] : undefined;
  const meta: CodeMeta = {};
  const re = /(input|output|complexity)="([^"]*)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(trimmed))) {
    const key = m[1].toLowerCase() as keyof CodeMeta;
    meta[key] = m[2];
  }
  return { lang, meta: Object.keys(meta).length > 0 ? meta : undefined };
}

function splitLongParagraph(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= 320) return clean ? [clean] : [];
  const sentences = clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [clean];
  const out: string[] = [];
  let current = '';
  for (const s of sentences) {
    const piece = s.trim();
    if (!piece) continue;
    if (current && (current + ' ' + piece).length > 280) {
      out.push(current);
      current = piece;
    } else {
      current = current ? `${current} ${piece}` : piece;
    }
  }
  if (current) out.push(current);
  return out;
}

type RawBlock = Omit<DocBlock, 'line'>;

export function parseMarkdownToBlocks(raw: string): DocBlock[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: RawBlock[] = [];
  let inCode = false;
  let codeLang: string | undefined;
  let codeMeta: CodeMeta | undefined;
  let codeBuffer: string[] = [];

  const flushCode = () => {
    const text = codeBuffer.join('\n').trim();
    if (text) blocks.push({ kind: 'code', text, lang: codeLang, meta: codeMeta });
    codeBuffer = [];
    codeLang = undefined;
    codeMeta = undefined;
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      if (inCode) {
        flushCode();
        inCode = false;
      } else {
        inCode = true;
        const info = parseFenceInfo(trimmed.slice(3));
        codeLang = info.lang;
        codeMeta = info.meta;
      }
      continue;
    }
    if (inCode) {
      codeBuffer.push(rawLine);
      continue;
    }
    if (!trimmed) continue;

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({ kind: 'heading', text: headingMatch[2].trim(), level: headingMatch[1].length });
      continue;
    }
    if (trimmed.startsWith('> ')) {
      for (const piece of splitLongParagraph(trimmed.slice(2))) {
        blocks.push({ kind: 'example', text: piece });
      }
      continue;
    }
    const bulletMatch = trimmed.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/);
    if (bulletMatch) {
      for (const piece of splitLongParagraph(bulletMatch[1])) {
        blocks.push({ kind: 'list', text: piece });
      }
      continue;
    }
    if (/^(note|tip|warning|important)\s*:/i.test(trimmed)) {
      blocks.push({ kind: 'note', text: trimmed });
      continue;
    }
    for (const piece of splitLongParagraph(trimmed)) {
      blocks.push({ kind: 'paragraph', text: piece });
    }
  }
  if (inCode) flushCode();

  return reindex(blocks);
}

function reindex(blocks: RawBlock[] | DocBlock[]): DocBlock[] {
  return blocks
    .filter((b) => b.text && b.text.trim())
    .map((b, i) => {
      const next: DocBlock = {
        kind: b.kind,
        text: b.text.trim(),
        line: i + 1,
      };
      if (b.kind === 'heading') next.level = b.level || 2;
      if (b.lang) next.lang = b.lang;
      if (b.meta) next.meta = b.meta;
      if (b.topic) next.topic = b.topic;
      return next;
    });
}

function isParagraphLike(block: DocBlock): boolean {
  return block.kind === 'paragraph' || block.kind === 'example' || block.kind === 'topic';
}

/** Text pieces inside one block, so topic cards feed the same grounding used by plain paragraphs. */
function blockPieces(block: DocBlock): string[] {
  if (block.kind === 'topic' && block.topic) {
    return [
      block.topic.intuition,
      block.topic.mechanism,
      block.topic.failureStory,
      block.topic.workedExample || '',
    ].filter((t) => Boolean(t && t.trim()));
  }
  return block.text ? [block.text] : [];
}

function assignAnchors(blocks: DocBlock[], diagrams: DiagramSpec[]): void {
  let paragraphCount = 0;
  for (const b of blocks) {
    if (isParagraphLike(b)) {
      paragraphCount += 1;
      b.anchor = `P-${paragraphCount}`;
    } else {
      delete b.anchor;
    }
  }
  diagrams.forEach((d, i) => {
    d.anchor = `D-${i + 1}`;
  });
}

// ---------------------------------------------------------------------------
// Roadmap and diagram builders
// ---------------------------------------------------------------------------

function deriveRoadmap(blocks: DocBlock[]): RoadmapStep[] {
  const topicBlocks = blocks.filter((b) => b.kind === 'topic' && b.topic);
  if (topicBlocks.length >= 2) {
    return topicBlocks.slice(0, 10).map((b, i) => {
      const t = b.topic as TopicCard;
      return {
        step: i + 1,
        title: t.title.replace(/^\d+[.)]\s*/, '').trim(),
        detail: clip(t.intuition || t.mechanism, 150),
      };
    });
  }
  const headings = blocks.filter((b) => b.kind === 'heading' && (b.level || 1) >= 2);
  const pool = headings.length >= 2 ? headings : blocks.filter((b) => b.kind === 'heading');
  if (pool.length >= 2) {
    const picked = pool.slice(0, 10);
    return picked.map((h, i) => {
      const end = picked[i + 1]?.line ?? Number.MAX_SAFE_INTEGER;
      const detailBlock = blocks.find(
        (b) => b.line > h.line && b.line < end && (b.kind === 'paragraph' || b.kind === 'example' || b.kind === 'list')
      );
      return {
        step: i + 1,
        title: h.text.replace(/^\d+[.)]\s*/, '').trim(),
        detail: detailBlock
          ? clip(detailBlock.text, 150)
          : 'Study this stage, then test yourself with the question bank.',
      };
    });
  }
  const anchors = blocks.filter(isParagraphLike).map((b) => b.anchor).filter(Boolean) as string[];
  const last = anchors[anchors.length - 1] || 'the notes';
  const mid = anchors[Math.floor(anchors.length / 2)] || last;
  return [
    { step: 1, title: 'Survey and define key terms', detail: `Read ${anchors[0] || 'the material'} and list the terms you must know.` },
    { step: 2, title: 'Read closely and build the model', detail: `Work from ${anchors[0] || 'the start'} to ${mid}. Tag anything unclear.` },
    { step: 3, title: 'Apply with examples and practice', detail: `Cover ${mid} to ${last} and solve the practice questions.` },
    { step: 4, title: 'Recall and test yourself', detail: 'Use the MCQs, interview, and competitive tabs. Review every miss.' },
  ];
}

function flowDiagramFromRoadmap(roadmap: RoadmapStep[], title: string): DiagramSpec {
  const picks = roadmap.slice(0, 6);
  const nodes = picks.map((r, i) => ({ id: `n${i + 1}`, label: clip(r.title, 26) }));
  const edges = nodes.slice(0, -1).map((n, i) => ({ from: n.id, to: nodes[i + 1].id }));
  return { type: 'flow', title, nodes, edges };
}

// ---------------------------------------------------------------------------
// Deterministic seeded content for the common demo query
// ---------------------------------------------------------------------------

const SYSTEM_DESIGN_SEED = `# System Design: From Requirements to Reliable Systems

## 1. What System Design Solves
System design turns a vague product idea into a clear architecture that stays fast, correct, and affordable as it grows.
Every design starts with requirements. Functional requirements list what the system must do, such as letting a user shorten a URL. Non-functional requirements describe how well it must do it: latency, availability, scale, security, and cost.
> Example: A ticket booking site during a flash sale must sell the same seat to only one buyer. That is a correctness requirement under heavy load, not a feature.

## 2. Requirements and Back-of-the-Envelope Numbers
Back-of-the-envelope math estimates traffic, storage, and bandwidth before you draw anything. Write every assumption down so another engineer can check it.
Latency is the time one request takes from the user's point of view. Throughput is how many requests finish each second. A system can have high throughput and still feel slow when p99 latency is poor.
A simple estimate chain: daily active users times actions per user gives requests per day; divide by about 86,400 to get average requests per second; multiply by two or three for peak traffic.
> Example: 10 million daily users each make 5 requests. That is 50 million requests per day, about 580 per second on average, and roughly 1,700 per second at peak.

## 3. Core Building Blocks
A client is the browser or app that sends requests. An API gateway receives each request, checks it, and routes it to the right service.
A load balancer spreads traffic across healthy server instances and removes failed ones from rotation. A service owns one business capability and its own data.
A cache stores hot data in fast memory to cut database reads. A message queue decouples producers from consumers so slow work happens later in the background.
A relational database keeps durable state with transactions. Object storage holds files and large blobs outside the database, and a CDN caches static content close to users.
> Example: On a shopping home page, product listings come from a cache and a CDN. The order button writes to the database through a queue-backed service so a slow email step never blocks checkout.

## 4. Scaling and Caching
Vertical scaling means a bigger machine. It is simple, but it hits a hard ceiling and creates one large failure point.
Horizontal scaling adds more machines behind a load balancer. Stateless services scale easily because any instance can serve any request. Keep session state in a shared store such as Redis, never in one server's memory.
A cache needs an expiry policy and an invalidation plan. Without both, users see stale data and no one knows why.
Sharding splits data across nodes by a partition key. Replication keeps copies of data to serve more reads and survive node failures.
> Example: A read-heavy product page serves most requests from cache. When a price changes, the write path deletes that cache key so the next read loads fresh data.

\`\`\`js input="productId = 42" output="product record, served from cache when present" complexity="One O(1) cache lookup plus at most one database read"
async function getProduct(productId) {
  const key = "product:" + productId;
  const cached = await cache.get(key);
  if (cached) return JSON.parse(cached);
  const row = await db.findProduct(productId);
  await cache.set(key, JSON.stringify(row), { EX: 300 });
  return row;
}
\`\`\`

## 5. Data, Consistency, and Messaging
ACID transactions keep data correct under concurrent writes. Eventual consistency means replicas converge over time, not at the same instant.
The CAP theorem says that during a network partition a distributed system must trade off consistency and availability. Partition tolerance itself is not optional.
Idempotency keys make retried writes safe: the server recognizes a repeated request and returns the first result instead of creating a duplicate.
> Example: A payment API receives the same request twice after a network timeout. With a client order key, it returns the original order instead of charging the card twice.

\`\`\`js input="clientOrderId = 'ord_123', payload = { amount: 499 }" output="the same order id on every retry" complexity="One key lookup plus at most one insert"
async function createOrder(clientOrderId, payload) {
  const existing = await db.orders.findByKey(clientOrderId);
  if (existing) return existing.id;
  return db.orders.insert({ id: clientOrderId, amount: payload.amount });
}
\`\`\`

## 6. Reliability Patterns
A single point of failure is a component whose outage stops the whole system. Add redundancy, health checks, and failover to remove it.
Timeouts stop one slow dependency from blocking every request. Retries need exponential backoff and jitter so clients do not hammer a recovering service.
Circuit breakers stop calls to a failing service for a short time and let it recover. Graceful degradation keeps core features working when optional features fail.
Observability uses logs, metrics, and traces together. Define SLIs and SLOs so the team agrees on what healthy means.
> Example: When the recommendation service times out, the product page still renders without recommendations. The core purchase path stays alive.

\`\`\`js input="a dependency that fails for the first 3 attempts" output="retries near 100 ms, 200 ms, and 400 ms plus random jitter" complexity="O(attempts) time; total wait stays inside the timeout budget"
async function retryWithBackoff(task, attempts = 4) {
  for (let i = 0; i < attempts; i++) {
    try {
      return await task();
    } catch (err) {
      if (i === attempts - 1) throw err;
      const wait = 100 * 2 ** i + Math.random() * 100;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}
\`\`\`

## 7. Common Designs
A URL shortener needs a key generator, a lookup table, and a cache because redirects are read-heavy.
A news feed chooses between fan-out on write, which is fast to read, and fan-out on read, which is cheaper for users with many followers.
A chat service keeps persistent connections and orders messages per conversation. A file upload service uses pre-signed URLs and object storage.
A payment flow needs idempotency, an audit trail, and strong consistency on balances.
> Example: A video app stores uploads in object storage, streams them through a CDN, and keeps only metadata in the database.

## 8. Interview Method and Revision Checklist
Step one: clarify requirements and scale numbers. Step two: sketch the API and data model. Step three: draw the box diagram. Step four: deep dive into one or two bottlenecks. Step five: state trade-offs, failure modes, and monitoring.
A strong answer names trade-offs, not only components. Say what you would measure and what you would change when the numbers grow ten times.
> Example: When asked to scale a read-heavy API, answer in order: cache repeated reads, add read replicas, fix slow queries, then shard only if writes also grow.

Note: AI-generated notes can contain errors. Verify critical facts against your course material.`;

const SYSTEM_DESIGN_DIAGRAMS: Array<DiagramSpec & { afterHeading?: string }> = [
  {
    type: 'layers',
    title: 'Request Path in a Typical Web System',
    afterHeading: 'Core Building Blocks',
    nodes: [
      { id: 'client', label: 'Client / Browser', group: 'Edge' },
      { id: 'cdn', label: 'CDN + Load Balancer', group: 'Edge' },
      { id: 'gateway', label: 'API Gateway', group: 'Service' },
      { id: 'service', label: 'Stateless Services', group: 'Service' },
      { id: 'cache', label: 'Cache (Redis)', group: 'Data' },
      { id: 'db', label: 'Primary DB + Replica', group: 'Data' },
    ],
    edges: [],
  },
  {
    type: 'cycle',
    title: 'Reliability Feedback Loop',
    afterHeading: 'Reliability Patterns',
    nodes: [
      { id: 'detect', label: 'Detect' },
      { id: 'diagnose', label: 'Diagnose' },
      { id: 'mitigate', label: 'Mitigate' },
      { id: 'learn', label: 'Learn' },
      { id: 'improve', label: 'Improve' },
    ],
    edges: [],
  },
];

function isSystemDesignDemo(prompt: string, key: string): boolean {
  if (!/\bsystem design\b/.test(key)) return false;
  return key.split(' ').length <= 14 && prompt.length <= 160;
}

function inferTopicFromPrompt(prompt: string): string {
  let text = prompt
    .replace(/\s+/g, ' ')
    .replace(/[?!.]+$/g, '')
    .trim();
  const patterns = [
    /^(?:please\s+)?(?:i\s+(?:want|would like|need)\s+to\s+(?:learn|study|master|revise|understand)|i\s+want\s+a\s+roadmap\s+(?:for|on|to)|teach\s+me|help\s+me\s+(?:learn|study|understand)|give\s+me\s+(?:a\s+)?(?:proper\s+)?(?:roadmap|notes|study\s+(?:plan|notes))\s+(?:for|on|about)|learn|study|roadmap\s+for|notes\s+on|about)\s+/i,
  ];
  for (const pattern of patterns) {
    const m = text.match(pattern);
    if (m) {
      text = text.slice(m[0].length);
      break;
    }
  }
  text = text
    .replace(/\s*,?\s*(?:give\s+me|with|including|and)\b.*$/i, '')
    .replace(/^(?:the|a|an)\s+/i, '')
    .replace(/\s+(?:from\s+scratch|for\s+beginners?|in\s+\d+\s+days?)$/i, '')
    .trim();
  if (!text) text = prompt.replace(/\s+/g, ' ').trim();
  if (text.length > 60) text = clip(text, 60);
  return text.replace(/\b\w/g, (c) => c.toUpperCase());
}

function genericTopicMarkdown(topic: string): string {
  return `# ${topic}: Study Roadmap

> Example: You asked to learn ${topic}. This local outline gives you a structure to fill with your own notes.

## 1. Orientation
${topic} becomes easier when you can name its main ideas and see how they connect.
Write down what you already know about ${topic}, then list three questions you want to answer.
This outline is a local fallback because the AI service was not available. Treat it as a study plan, not as a source of facts.

## 2. Key Questions to Answer
What problem does ${topic} solve, and for whom?
Which terms appear again and again in the material on ${topic}? Define each one in your own words.
Which parts of ${topic} are skills, and which parts are facts to remember?

## 3. Core Concepts to Master
Break ${topic} into small parts and study one part at a time.
After each part, close the notes and write a short summary from memory.
Link every new idea in ${topic} to one clear example you can picture.

## 4. A Worked Example
> Example: Teach one idea from ${topic} to a classmate in two minutes. Then ask the classmate to explain it back to you.
Note: Replace this practice step with a worked example from your textbook or lecture notes.

## 5. Practice Plan
Solve two or three short problems on ${topic} without looking at the notes.
Check each answer against your source and mark where your reasoning went wrong.
Review the marked items the next day and again after a week.

## 6. Common Mistakes
Passive re-reading feels productive but builds weak memory. Practise recall instead.
Skipping the basics of ${topic} makes later topics feel harder than they are.
Never trust a single AI summary. Check key facts in your course material.

## 7. Advanced Topics and Next Steps
After the basics, look for links between ${topic} and topics you studied before.
Build one small project, explanation, or question set that uses ${topic} in a new way.

## 8. Revision Checklist
Can you explain the main idea of ${topic} in three sentences?
Can you give one example and one counter-example from ${topic}?
Can you list two mistakes you made and how you fixed them?`;
}

// ---------------------------------------------------------------------------
// Question bank generators (deterministic, grounded in the document)
// ---------------------------------------------------------------------------

function clozeMcqs(blocks: DocBlock[], limit = 12): McqQuestion[] {
  const source = blocks
    .flatMap((b) => {
      if (!isParagraphLike(b)) return [];
      const pieces = b.kind === 'topic' ? blockPieces(b) : [b.text];
      return pieces.map((text, i) => ({ text, anchor: b.anchor, line: b.line * 10 + i }));
    })
    .filter((b) => b.text.split(/\s+/).length >= 7 && b.text.split(/\s+/).length <= 80);
  const vocabulary = Array.from(
    new Set(
      blocks
        .flatMap((b) => b.text.match(/[A-Za-z][A-Za-z-]{4,}/g) || [])
        .map((w) => w.toLowerCase())
    )
  );
  const fillers = ['process', 'system', 'method', 'result', 'data', 'feature'];
  const out: McqQuestion[] = [];
  const step = Math.max(1, Math.floor(source.length / limit));
  const usedTargets = new Set<string>();
  for (let i = 0; i < source.length && out.length < limit; i += step) {
    const block = source[i];
    const words = block.text.match(/[A-Za-z][A-Za-z-]{4,}/g) || [];
    if (words.length === 0) continue;
    const target = [...words].sort((a, b) => b.length - a.length)[0];
    if (usedTargets.has(target.toLowerCase())) continue;
    usedTargets.add(target.toLowerCase());
    const blanked = block.text.replace(
      new RegExp(`\\b${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`),
      '____'
    );
    const distractors: string[] = [];
    const offset = (i * 7) % Math.max(1, vocabulary.length);
    for (let k = 0; k < 9 && distractors.length < 3; k++) {
      const candidate = vocabulary[(offset + k * 13) % vocabulary.length];
      if (
        candidate &&
        candidate !== target.toLowerCase() &&
        !distractors.includes(candidate) &&
        !block.text.toLowerCase().split(/\W+/).includes(candidate)
      ) {
        distractors.push(candidate);
      }
    }
    for (const f of fillers) {
      if (distractors.length >= 3) break;
      if (f !== target.toLowerCase() && !distractors.includes(f)) distractors.push(f);
    }
    const { options, correctIndex } = rotateOptions(
      target,
      [distractors[0], distractors[1], distractors[2]],
      block.line * 17 + 3
    );
    out.push({
      id: `mcq-${out.length + 1}`,
      question: `Read ${block.anchor || `block ${block.line}`}: "${blanked}" — which word fills the blank?`,
      options,
      correctIndex,
      explanation: `${block.anchor || `Block ${block.line}`} says: "${block.text}"`,
      anchor: block.anchor,
    });
  }
  return out;
}

function topicMcqFillers(topic: string): McqQuestion[] {
  const templates: Array<[string, string, [string, string, string]]> = [
    ['What is the best first step when you start to learn a new topic?', 'Map the main ideas and key terms', ['Memorise every sentence from the last page', 'Skip all examples', 'Read only the summary']],
    ['Which habit best shows that you understand a topic?', 'Explaining it in your own words without notes', ['Highlighting the whole page', 'Copying the text into a new file', 'Reading the title twice']],
    ['You get a practice question wrong. What should you do next?', 'Read the explanation, then retry after a short break', ['Ignore it and move on', 'Delete the question', 'Change the subject']],
    ['Why must you check AI-generated notes against a trusted source?', 'AI outputs can contain errors', ['AI notes are always too short', 'AI cannot read text', 'AI notes cost more']],
    ['What makes spaced review effective?', 'Reviewing at growing intervals over time', ['Reviewing once for many hours', 'Only reviewing before the exam', 'Never reviewing after the first read']],
    ['Which is a good way to make a new idea stick?', 'Connect it to an example you already know', ['Read it ten times quickly', 'Write it down once and hide it', 'Skip the definition']],
    ['What should you write first when you plan a revision session?', 'The two or three topics you find hardest', ['The topics you already know well', 'A list of every page number', 'Nothing, just start reading']],
    ['How should you use the roadmap in this workspace?', 'Work through one stage at a time and test yourself after each', ['Ignore it and jump to the MCQs', 'Read only the last stage', 'Treat it as the final answer']],
    ['Which action is the strongest sign of active learning?', 'Solving a new problem without looking at the notes', ['Re-reading the same paragraph', 'Watching a video at double speed', 'Copying the diagram by hand']],
    ['When is the best time to review a topic you just learned?', 'Shortly after learning it, then again on later days', ['Only the night before the exam', 'Never, if it felt easy', 'Once a year']],
    ['What should you do when the AI notes mention a fact you need for an exam?', 'Verify it in your textbook or course material', ['Trust it without checking', 'Delete the whole session', 'Ask the same question again and pick the shortest answer']],
    ['Which study plan is most likely to keep you consistent?', 'Short focused sessions with a clear goal for each one', ['One very long session the night before', 'No plan at all', 'Only reading when you feel motivated']],
  ];
  return templates.map(([question, correct, wrong], i) => {
    const { options, correctIndex } = rotateOptions(correct, wrong, i * 31 + 5);
    return {
      id: `mcq-f-${i + 1}`,
      question: `${question} (${topic})`,
      options,
      correctIndex,
      explanation: `Best choice: "${correct}". ${question}`,
    };
  });
}

interface Section {
  title: string;
  paragraphs: DocBlock[];
  allBlocks: DocBlock[];
}

function collectSections(blocks: DocBlock[]): Section[] {
  const sections: Section[] = [];
  let current: Section | null = null;
  for (const b of blocks) {
    if (b.kind === 'heading') {
      current = { title: b.text.replace(/^\d+[.)]\s*/, '').trim(), paragraphs: [], allBlocks: [] };
      sections.push(current);
      continue;
    }
    if (!current) {
      current = { title: 'Overview', paragraphs: [], allBlocks: [] };
      sections.push(current);
    }
    current.allBlocks.push(b);
    if (isParagraphLike(b)) current.paragraphs.push(b);
  }
  return sections.filter((s) => s.paragraphs.length > 0 || s.allBlocks.length > 0);
}

function buildInterviewItems(topic: string, blocks: DocBlock[], minCount: number): BankItem[] {
  const sections = collectSections(blocks);
  const items: BankItem[] = [];
  for (const section of sections.slice(0, 8)) {
    const points = section.paragraphs
      .slice(0, 3)
      .map((p) => `${p.anchor ? `${p.anchor}: ` : ''}${clip(blockPieces(p)[0] || p.text, 240)}`);
    if (points.length === 0) {
      points.push(...section.allBlocks.slice(0, 2).map((b) => clip(b.text, 200)));
    }
    if (points.length === 0) continue;
    items.push({
      id: `iv-${items.length + 1}`,
      title: `Explain: ${clip(section.title, 60)}`,
      prompt: `In an interview, explain "${section.title}" as it applies to ${topic}. Give the main idea, one concrete example, and one common mistake.`,
      difficulty: items.length < 2 ? 'easy' : items.length < 5 ? 'medium' : 'hard',
      hint: `Start from the key points under "${section.title}" in this document.`,
      points,
      anchor: section.paragraphs[0]?.anchor,
    });
  }

  const paragraphs = blocks.filter(isParagraphLike);
  const support = (start: number): string[] => {
    const out: string[] = [];
    for (let k = 0; k < 3 && paragraphs.length > 0; k++) {
      const p = paragraphs[(start + k * 3) % paragraphs.length];
      out.push(`${p.anchor ? `${p.anchor}: ` : ''}${clip(blockPieces(p)[0] || p.text, 220)}`);
    }
    return out.length > 0 ? out : ['Use the key points from this document and verify them in your source.'];
  };

  const fillers: Array<[string, string, string, 'easy' | 'medium' | 'hard']> = [
    [`How would you explain ${topic} to a complete beginner?`, `Give a one-minute explanation of ${topic} with no jargon. Then add one everyday analogy.`, 'Start with the problem the topic solves, then give one example.', 'easy'],
    [`Walk through a real-world use of ${topic}. What would you do first?`, `Describe a real situation where ${topic} matters. List your first three actions in order.`, 'Name the goal, the constraint, and the first concrete step.', 'medium'],
    [`What are three common mistakes people make in ${topic}?`, `List three mistakes, explain why each happens, and say how to avoid it.`, 'Connect each mistake to a step or idea in the roadmap.', 'medium'],
    [`Compare two ideas inside ${topic}. When would you pick each?`, `Pick two ideas from ${topic}. Compare them on one example and state when each is the better choice.`, 'Use a simple table: idea, strength, weakness, best use.', 'hard'],
    [`How would you test whether someone truly understands ${topic}?`, `Design a five-minute check for ${topic} that uses recall, an example, and one new problem.`, 'Ask for an explanation, then a transfer task on a new case.', 'medium'],
    [`Give a five-minute summary of ${topic}.`, `Summarise ${topic} in five minutes: the main idea, the key parts, one example, and one open question.`, 'Follow the roadmap stages in order.', 'easy'],
  ];
  let fi = 0;
  while (items.length < minCount) {
    const [title, prompt, hint, difficulty] = fillers[fi % fillers.length];
    const round = Math.floor(fi / fillers.length);
    items.push({
      id: `iv-${items.length + 1}`,
      title: round === 0 ? title : `${title} (set ${round + 1})`,
      prompt,
      difficulty,
      hint,
      points: support(fi * 2),
      anchor: paragraphs[(fi * 2) % Math.max(1, paragraphs.length)]?.anchor,
    });
    fi += 1;
  }
  return items.slice(0, Math.max(minCount, 12));
}

function buildCompetitiveItems(topic: string, blocks: DocBlock[], minCount: number): BankItem[] {
  const items: BankItem[] = [];
  const codeBlocks = blocks.filter((b) => b.kind === 'code');
  const paragraphs = blocks.filter(isParagraphLike);

  codeBlocks.slice(0, 4).forEach((code, i) => {
    items.push({
      id: `cq-${items.length + 1}`,
      title: `Code task ${i + 1}: trace and analyse the ${code.lang || 'code'} snippet`,
      prompt: `Without running it, explain what the snippet in the document does. State its time and space cost, and give one input that could break it.${code.meta?.input ? ` Example input: ${code.meta.input}.` : ''}${code.meta?.output ? ` Expected result: ${code.meta.output}.` : ''}`,
      difficulty: i === 0 ? 'easy' : 'medium',
      constraints: [
        'Time limit: 10 minutes',
        'Do not run the code',
        'State time and space complexity',
        'Name one failing or edge input',
      ],
      hint: code.meta?.complexity || 'Trace one small input by hand, line by line.',
      points: [
        'Read the function signature and identify its inputs and output.',
        'Trace the loop or call path with the smallest useful input.',
        `Compare your trace with the note: ${code.meta?.complexity || 'state the complexity in your own words'}.`,
        'List edge cases: empty input, one item, and very large input.',
        code.text.split('\n').slice(0, 3).join(' ').trim().slice(0, 140),
      ],
      anchor: paragraphs[Math.min(i, Math.max(0, paragraphs.length - 1))]?.anchor,
    });
  });

  const sections = collectSections(blocks).slice(0, 6);
  for (const section of sections) {
    const sourceText = section.paragraphs[0]?.text || section.allBlocks[0]?.text || '';
    items.push({
      id: `cq-${items.length + 1}`,
      title: `Applied problem: ${clip(section.title, 52)}`,
      prompt: `You have 15 minutes. Using only ideas from "${section.title}", solve a small unseen problem about ${topic} and explain each step of your reasoning.`,
      difficulty: items.length % 3 === 0 ? 'hard' : 'medium',
      constraints: [
        'Time limit: 15 minutes',
        `Use the definitions from "${section.title}"`,
        'Write the steps before the final answer',
      ],
      hint: clip(sourceText, 180) || 'Restate the problem first, then list the concepts that apply.',
      points: [
        'Restate the problem in one sentence and name the goal.',
        'List the two or three ideas from this section that apply.',
        `Sketch the solution using: ${clip(sourceText, 200) || 'the key idea of this section'}.`,
        'Check edge cases and state one assumption you made.',
      ],
      anchor: section.paragraphs[0]?.anchor,
    });
  }

  const fillers: Array<[string, string, string[], string, string[]]> = [
    [
      `Design challenge: a mini-project that uses ${topic}`,
      `You have 20 minutes. Plan a small project or study artefact that uses ${topic}. State the goal, the inputs, the steps, and how you would check that it works.`,
      ['Time limit: 20 minutes', 'Use at most one page', 'Include one example and one check question'],
      'Start from one roadmap stage and keep the scope small.',
      ['State the goal in one sentence.', 'List the inputs and the expected output.', 'Break the work into 3-4 ordered steps.', 'Define one check that proves the result is correct.'],
    ],
    [
      `Debug challenge: find the weak point in a ${topic} plan`,
      `A classmate shares a study plan for ${topic} that only re-reads the notes. In 10 minutes, list three weaknesses and rewrite the plan so it builds real skill.`,
      ['Time limit: 10 minutes', 'List exactly three weaknesses', 'Rewrite each one as an action'],
      'Think about recall, examples, and feedback.',
      ['Name the weakness in one sentence.', 'Explain why it fails to build understanding.', 'Replace it with an active task from this document.', 'Say how you would measure improvement.'],
    ],
    [
      `Teach-back challenge: explain ${topic} in 5 minutes`,
      `Write a five-minute explanation of ${topic} for a classmate. Cover the main idea, one worked example, and two facts the classmate must verify in a trusted source.`,
      ['Time limit: 5 minutes', 'Use simple sentences', 'Include one example and two facts to verify'],
      'Use the roadmap stages as your outline.',
      ['Open with the problem the topic solves.', 'Give the main idea in two sentences.', 'Add one example grounded in the document.', 'Close with two facts to verify and one question.'],
    ],
  ];
  let fi = 0;
  while (items.length < minCount) {
    const [title, prompt, constraints, hint, points] = fillers[fi % fillers.length];
    const round = Math.floor(fi / fillers.length);
    items.push({
      id: `cq-${items.length + 1}`,
      title: round === 0 ? title : `${title} (set ${round + 1})`,
      prompt,
      difficulty: 'medium',
      constraints,
      hint,
      points,
      anchor: paragraphs[fi % Math.max(1, paragraphs.length)]?.anchor,
    });
    fi += 1;
  }
  return items.slice(0, Math.max(minCount, 12));
}

function ensureMcqCount(
  provided: McqQuestion[],
  blocks: DocBlock[],
  topic: string,
  minCount = 10
): McqQuestion[] {
  const out = [...provided];
  if (out.length < minCount) {
    for (const item of clozeMcqs(blocks, 12)) {
      if (out.length >= minCount) break;
      if (!out.some((q) => q.question === item.question)) out.push(item);
    }
  }
  if (out.length < minCount) {
    for (const item of topicMcqFillers(topic)) {
      if (out.length >= minCount) break;
      if (!out.some((q) => q.question === item.question)) out.push(item);
    }
  }
  return out.slice(0, Math.max(minCount, 12)).map((q, i) => ({ ...q, id: `mcq-${i + 1}` }));
}

function ensureBankCount(
  provided: BankItem[],
  generated: BankItem[],
  prefix: 'iv' | 'cq',
  minCount = 10
): BankItem[] {
  const out = [...provided];
  for (const item of generated) {
    if (out.length >= minCount) break;
    if (!out.some((x) => x.title.toLowerCase() === item.title.toLowerCase())) out.push(item);
  }
  return out.slice(0, Math.max(minCount, 12)).map((item, i) => ({ ...item, id: `${prefix}-${i + 1}` }));
}

// ---------------------------------------------------------------------------
// Document assembly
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
  // Keep the learner's exact text in rawSource and in the reply; never rewrite it.
  const original = prompt;
  const blocks = reindex([
    { kind: 'heading', text: 'Start with a topic or a file', level: 1 },
    {
      kind: 'paragraph',
      text: `You wrote: "${clip(original, 80)}". That looks like a greeting, so no lesson or roadmap was made.`,
    },
    {
      kind: 'paragraph',
      text: 'Type a topic to study, such as "Explain how DNS works" or "I want to learn System Design".',
    },
    {
      kind: 'paragraph',
      text: 'Or upload a PDF, PPTX, or TXT file in the left sidebar. The roadmap and notes are built from that file.',
    },
    { kind: 'note', text: 'No AI call was made for this message, and no question banks were made.' },
  ]);
  assignAnchors(blocks, []);
  return {
    title: 'Greeting: name a topic or upload a file',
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
    extractionNotice: GREETING_NOTE,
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

const PointsSchema = z
  .union([z.array(z.string().min(1)), z.string().min(1)])
  .transform((v) => (Array.isArray(v) ? v : [v]));

const LlmParagraphBlockSchema = z.object({
  id: z.string().optional(),
  type: z.literal('paragraph'),
  heading: z.string().min(1),
  content: z.string().min(1),
  intuition: z.string().optional().default(''),
  failureStory: z.string().optional().default(''),
  tradeoffs: z
    .object({
      use: z.string().optional().default(''),
      avoid: z.string().optional().default(''),
      failureMode: z.string().optional().default(''),
    })
    .optional(),
  workedExample: z.string().optional().default(''),
  pitfalls: z
    .union([z.array(z.string()), z.string()])
    .optional()
    .transform((v) => (Array.isArray(v) ? v : v ? [v] : [])),
});

const LlmCodeBlockSchema = z.object({
  id: z.string().optional(),
  type: z.literal('code'),
  language: z.string().min(1),
  code: z.string().min(1),
  input: z.string().optional().default(''),
  output: z.string().optional().default(''),
  complexity: z.string().optional().default(''),
});

const LlmBlockSchema = z.discriminatedUnion('type', [LlmParagraphBlockSchema, LlmCodeBlockSchema]);

const LlmDiagramSchema = z.object({
  id: z.string().optional(),
  type: z.literal('diagram'),
  title: z.string().min(1),
  mermaid: z.string().min(1),
  caption: z.string().optional().default(''),
});

const LlmRoadmapSchema = z.object({
  stage: z.number().int().min(1).optional(),
  title: z.string().min(1),
  summary: z.string().optional().default(''),
  subtopics: z.array(z.string()).optional().default([]),
});

const LlmMcqSchema = z.object({
  id: z.string().optional(),
  question: z.string().min(3),
  options: z.array(z.string().min(1)).length(4),
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string().default(''),
  anchorId: z.string().optional(),
  topic: z.string().optional(),
});

const LlmSummarySchema = z.object({
  points: z.array(z.string().min(1)).default([]),
  keyTerms: z
    .array(
      z.object({
        term: z.string().min(1),
        definition: z.string().min(1),
      })
    )
    .default([]),
});

const LlmInterviewSchema = z.object({
  id: z.string().optional(),
  question: z.string().min(3),
  keyPoints: PointsSchema,
  followUp: z.string().optional().default(''),
  anchorId: z.string().optional(),
});

const LlmCompetitiveSchema = z.object({
  id: z.string().optional(),
  prompt: z.string().min(3),
  constraints: PointsSchema,
  hint: z.string().optional().default(''),
  approach: PointsSchema,
  anchorId: z.string().optional(),
});

const LlmCoreSchema = z.object({
  isGreeting: z.boolean().default(false),
  track: z.string().min(1).max(80),
  title: z.string().min(1).max(160),
  disclaimer: z.string().min(1).default(DISCLAIMER_TEXT),
  summary: LlmSummarySchema.optional(),
  roadmap: z.array(LlmRoadmapSchema).min(6).max(12),
  blocks: z.array(LlmBlockSchema).min(8),
  diagrams: z.array(LlmDiagramSchema).default([]),
});

const LlmBankSchema = z.object({
  mcqs: z.array(LlmMcqSchema).default([]),
  interviewQuestions: z.array(LlmInterviewSchema).default([]),
  competitiveQuestions: z.array(LlmCompetitiveSchema).default([]),
});

type LlmCore = z.infer<typeof LlmCoreSchema>;
type LlmBank = z.infer<typeof LlmBankSchema>;

const GENERATED_JSON_SCHEMA = {
  type: 'object',
  properties: {
    isGreeting: { type: 'boolean' },
    track: { type: 'string' },
    title: { type: 'string' },
    disclaimer: { type: 'string' },
    roadmap: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          stage: { type: 'integer' },
          title: { type: 'string' },
          summary: { type: 'string' },
          subtopics: { type: 'array', items: { type: 'string' } },
        },
        required: ['stage', 'title', 'summary', 'subtopics'],
      },
    },
    blocks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          type: { type: 'string', enum: ['paragraph', 'code'] },
          heading: { type: 'string' },
          content: { type: 'string' },
          intuition: { type: 'string' },
          failureStory: { type: 'string' },
          tradeoffs: {
            type: 'object',
            properties: {
              use: { type: 'string' },
              avoid: { type: 'string' },
              failureMode: { type: 'string' },
            },
            required: ['use', 'avoid', 'failureMode'],
          },
          workedExample: { type: 'string' },
          pitfalls: { type: 'array', items: { type: 'string' } },
          language: { type: 'string' },
          code: { type: 'string' },
          input: { type: 'string' },
          output: { type: 'string' },
          complexity: { type: 'string' },
        },
        required: ['id', 'type'],
      },
    },
    diagrams: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          type: { type: 'string', enum: ['diagram'] },
          title: { type: 'string' },
          mermaid: { type: 'string' },
          caption: { type: 'string' },
        },
        required: ['id', 'type', 'title', 'mermaid', 'caption'],
      },
    },
    mcqs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          correctIndex: { type: 'integer' },
          explanation: { type: 'string' },
          anchorId: { type: 'string' },
          topic: { type: 'string' },
        },
        required: ['id', 'question', 'options', 'correctIndex', 'explanation', 'anchorId', 'topic'],
      },
    },
    interviewQuestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          question: { type: 'string' },
          keyPoints: { type: 'array', items: { type: 'string' } },
          followUp: { type: 'string' },
          anchorId: { type: 'string' },
        },
        required: ['id', 'question', 'keyPoints', 'followUp', 'anchorId'],
      },
    },
    competitiveQuestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          prompt: { type: 'string' },
          constraints: { type: 'string' },
          hint: { type: 'string' },
          approach: { type: 'string' },
          anchorId: { type: 'string' },
        },
        required: ['id', 'prompt', 'constraints', 'hint', 'approach', 'anchorId'],
      },
    },
  },
  required: [
    'isGreeting',
    'track',
    'title',
    'disclaimer',
    'roadmap',
    'blocks',
    'diagrams',
    'mcqs',
    'interviewQuestions',
    'competitiveQuestions',
  ],
};

// Call A (roadmap + deep content) and call B (question banks) each get a strict schema.
const CORE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    isGreeting: GENERATED_JSON_SCHEMA.properties.isGreeting,
    track: GENERATED_JSON_SCHEMA.properties.track,
    title: GENERATED_JSON_SCHEMA.properties.title,
    disclaimer: GENERATED_JSON_SCHEMA.properties.disclaimer,
    summary: {
      type: 'object',
      properties: {
        points: { type: 'array', items: { type: 'string' } },
        keyTerms: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              term: { type: 'string' },
              definition: { type: 'string' },
            },
            required: ['term', 'definition'],
          },
        },
      },
      required: ['points', 'keyTerms'],
    },
    roadmap: GENERATED_JSON_SCHEMA.properties.roadmap,
    blocks: GENERATED_JSON_SCHEMA.properties.blocks,
    diagrams: GENERATED_JSON_SCHEMA.properties.diagrams,
  },
  required: ['isGreeting', 'track', 'title', 'disclaimer', 'summary', 'roadmap', 'blocks', 'diagrams'],
};

const BANK_JSON_SCHEMA = {
  type: 'object',
  properties: {
    mcqs: GENERATED_JSON_SCHEMA.properties.mcqs,
    interviewQuestions: GENERATED_JSON_SCHEMA.properties.interviewQuestions,
    competitiveQuestions: GENERATED_JSON_SCHEMA.properties.competitiveQuestions,
  },
  required: ['mcqs', 'interviewQuestions', 'competitiveQuestions'],
};

function getGeminiClient(): GoogleGenAI | null {
  if (!isGeminiConfigured()) return null;
  try {
    return new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY as string,
      httpOptions: { headers: { 'User-Agent': 'learning-curve' } },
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
  const ai = getGeminiClient();
  if (!ai) {
    const failure: LiveFailure = {
      reason: 'missing_api_key',
      detail: 'GEMINI_API_KEY is empty or not set.',
    };
    console.warn(`[Learning Curve] Gemini ${label} skipped: reason=${failure.reason} ${failure.detail}`);
    return { data: null, failure };
  }
  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction: systemInstruction,
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: jsonSchema,
        },
        generation_config: {
          temperature: TEMPERATURE,
          thinking_level: 'low',
          max_output_tokens: maxOutputTokens,
        },
      }),
      60000
    );
    const text = interaction.output_text;
    if (!text) {
      const failure: LiveFailure = { reason: 'invalid_response', detail: 'empty output_text' };
      console.warn(`[Learning Curve] Gemini ${label} failed: reason=${failure.reason} ${failure.detail}`);
      return { data: null, failure };
    }
    let raw: unknown;
    try {
      raw = safeJsonParse(text);
    } catch (err) {
      const failure: LiveFailure = {
        reason: 'invalid_response',
        detail: `JSON parse error: ${(err as Error)?.message || 'unknown'}`,
      };
      console.warn(`[Learning Curve] Gemini ${label} failed: reason=${failure.reason} ${failure.detail}`);
      return { data: null, failure };
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      const failure: LiveFailure = {
        reason: 'invalid_response',
        detail: `schema validation: ${parsed.error.issues[0]?.message || 'invalid'}`,
      };
      console.warn(`[Learning Curve] Gemini ${label} failed: reason=${failure.reason} ${failure.detail}`);
      return { data: null, failure };
    }
    return { data: parsed.data };
  } catch (err) {
    const failure = classifyLiveError(err);
    console.warn(
      `[Learning Curve] Gemini ${label} failed: reason=${failure.reason} ${failure.detail}`
    );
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
      `[Learning Curve] Bank call failed; using local question generators. reason=${bankRes.failure.reason}`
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
        '[Learning Curve] Doubt answer rejected: not a detailed four-part answer. Using the local detailed builder.'
      );
      return null;
    }
    return normalized;
  } catch (err) {
    console.warn('[Learning Curve] Doubt fallback used:', (err as Error)?.message || 'unknown error');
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
