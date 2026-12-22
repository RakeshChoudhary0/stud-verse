import type { CodeMeta, DiagramSpec, DocBlock, RoadmapStep, TopicCard } from '../src/types/workspace.js';

// Markdown/text parsing and block helpers shared by the workspace generator.

export function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export function normalizeKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function shuffleWithSeed<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  let s = seed || 1;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function rotateOptions(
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

export function parseFenceInfo(info: string): { lang?: string; meta?: CodeMeta } {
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

export function splitLongParagraph(text: string): string[] {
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

export type RawBlock = Omit<DocBlock, 'line'>;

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

export function reindex(blocks: RawBlock[] | DocBlock[]): DocBlock[] {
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

export function isParagraphLike(block: DocBlock): boolean {
  return block.kind === 'paragraph' || block.kind === 'example' || block.kind === 'topic';
}

/** Text pieces inside one block, so topic cards feed the same grounding used by plain paragraphs. */
export function blockPieces(block: DocBlock): string[] {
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

export function assignAnchors(blocks: DocBlock[], diagrams: DiagramSpec[]): void {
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

export function deriveRoadmap(blocks: DocBlock[]): RoadmapStep[] {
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

export function flowDiagramFromRoadmap(roadmap: RoadmapStep[], title: string): DiagramSpec {
  const picks = roadmap.slice(0, 6);
  const nodes = picks.map((r, i) => ({ id: `n${i + 1}`, label: clip(r.title, 26) }));
  const edges = nodes.slice(0, -1).map((n, i) => ({ from: n.id, to: nodes[i + 1].id }));
  return { type: 'flow', title, nodes, edges };
}

// ---------------------------------------------------------------------------
// Deterministic seeded content for the common demo query
// ---------------------------------------------------------------------------

