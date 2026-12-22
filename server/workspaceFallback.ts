import type { BankItem, DiagramSpec, DocBlock, McqQuestion } from '../src/types/workspace.js';
import {
  normalizeKey,
  shuffleWithSeed,
  rotateOptions,
  parseMarkdownToBlocks,
  clip,
  isParagraphLike,
  blockPieces,
} from './workspaceBlocks.js';

// Deterministic offline content builders and question-bank fillers.

export const SYSTEM_DESIGN_SEED = `# System Design: From Requirements to Reliable Systems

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

export const SYSTEM_DESIGN_DIAGRAMS: Array<DiagramSpec & { afterHeading?: string }> = [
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

export function isSystemDesignDemo(prompt: string, key: string): boolean {
  if (!/\bsystem design\b/.test(key)) return false;
  return key.split(' ').length <= 14 && prompt.length <= 160;
}

export function inferTopicFromPrompt(prompt: string): string {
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

export function genericTopicMarkdown(topic: string): string {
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

export function clozeMcqs(blocks: DocBlock[], limit = 12): McqQuestion[] {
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

export function topicMcqFillers(topic: string): McqQuestion[] {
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

export interface Section {
  title: string;
  paragraphs: DocBlock[];
  allBlocks: DocBlock[];
}

export function collectSections(blocks: DocBlock[]): Section[] {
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

export function buildInterviewItems(topic: string, blocks: DocBlock[], minCount: number): BankItem[] {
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

export function buildCompetitiveItems(topic: string, blocks: DocBlock[], minCount: number): BankItem[] {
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

export function ensureMcqCount(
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

export function ensureBankCount(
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

