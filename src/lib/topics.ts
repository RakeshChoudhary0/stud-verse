import type {
  PdfStructureNode,
  QuizAttempt,
  StudyTopicItem,
} from '../types/study';

export interface TopicBreakdownRow {
  topic: string;
  correct: number;
  total: number;
  percentage: number;
  status: 'Strong' | 'Needs revision';
}

export function sliceTextForTopic(
  fullContent: string,
  topics: StudyTopicItem[],
  index: number,
  structure?: PdfStructureNode[]
): string {
  const topic = topics[index];
  if (!topic) return fullContent.slice(0, 75000);

  // If this topic maps directly to a PDF structure node with extracted text, prefer it.
  if (structure && structure.length > 0) {
    const matchedNode = structure.find(
      (n) => n.id === topic.id || (n.title === topic.title && n.pageNumber === topic.pageNumber)
    );
    if (matchedNode && matchedNode.text.trim().length >= 30) {
      return matchedNode.text.trim().slice(0, 75000);
    }
  }

  const len = fullContent.length;
  if (len === 0) return '';

  let start = 0;
  let end = len;

  if (typeof topic.startChar === 'number' && typeof topic.endChar === 'number' && topic.endChar > topic.startChar) {
    start = Math.max(0, Math.min(len - 1, topic.startChar));
    end = Math.max(start + 1, Math.min(len, topic.endChar));
  } else {
    const pos = Math.max(0, Math.min(99, topic.approxPosition ?? 0));
    const nextPos =
      index < topics.length - 1
        ? Math.max(pos + 1, Math.min(100, topics[index + 1].approxPosition ?? 100))
        : 100;
    start = index === 0 ? 0 : Math.floor((pos / 100) * len);
    end = index === topics.length - 1 ? len : Math.floor((nextPos / 100) * len);
  }

  // Expand slightly if slice is too tiny for the backend 30-char minimum
  let slice = fullContent.slice(start, end).trim();
  if (slice.length < 120) {
    const padStart = Math.max(0, start - 200);
    const padEnd = Math.min(len, end + 400);
    slice = fullContent.slice(padStart, padEnd).trim();
  }
  return slice.slice(0, 75000);
}

export function structureToTopics(nodes: PdfStructureNode[]): StudyTopicItem[] {
  const totalLen = nodes.reduce((max, n) => Math.max(max, n.endChar), 0) || 1;
  return nodes.map((n) => ({
    id: n.id,
    title: n.title,
    description:
      n.pageNumber === n.endPage
        ? `Page ${n.pageNumber} · ${n.wordCount} words`
        : `Pages ${n.pageNumber}–${n.endPage} · ${n.wordCount} words`,
    approxPosition: Math.min(99, Math.max(0, Math.round((n.startChar / totalLen) * 100))),
    startChar: n.startChar,
    endChar: n.endChar,
    pageNumber: n.pageNumber,
    endPage: n.endPage,
    level: n.level,
  }));
}

export function allocateProportionalCounts(
  sections: Array<{ id: string; wordCount?: number; charLength?: number; text?: string }>,
  requestedTotal: number
): number[] {
  if (sections.length === 0) return [];
  const targetTotal = Math.max(5, Math.min(45, Math.round(requestedTotal || 10)));

  const weights = sections.map((s) => {
    if (typeof s.wordCount === 'number' && s.wordCount > 0) return s.wordCount;
    if (typeof s.charLength === 'number' && s.charLength > 0) return s.charLength;
    if (typeof s.text === 'string' && s.text.trim().length > 0) {
      return Math.max(1, s.text.trim().split(/\s+/).length);
    }
    return 1;
  });

  const sumWeights = weights.reduce((a, b) => a + b, 0) || sections.length;

  // If more sections than targetTotal, allocate 1 to the largest sections up to targetTotal
  if (sections.length >= targetTotal) {
    const counts = sections.map(() => 0);
    const ranked = weights
      .map((w, i) => ({ w, i }))
      .sort((a, b) => b.w - a.w);
    for (let k = 0; k < targetTotal; k++) {
      counts[ranked[k].i] = 1;
    }
    return counts;
  }

  // Largest remainder method guaranteeing at least 1 question per section
  const counts = sections.map(() => 1);
  let remaining = targetTotal - sections.length;
  if (remaining <= 0) return counts;

  const quotas = weights.map((w, i) => {
    const exact = (w / sumWeights) * remaining;
    const base = Math.floor(exact);
    return { i, base, frac: exact - base };
  });

  for (const q of quotas) {
    counts[q.i] += q.base;
    remaining -= q.base;
  }

  quotas.sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < remaining; k++) {
    counts[quotas[k % quotas.length].i] += 1;
  }

  // Cap individual section at 15 (backend max per call)
  let overflow = 0;
  for (let i = 0; i < counts.length; i++) {
    if (counts[i] > 15) {
      overflow += counts[i] - 15;
      counts[i] = 15;
    }
  }
  if (overflow > 0) {
    for (let i = 0; i < counts.length && overflow > 0; i++) {
      const room = 15 - counts[i];
      if (room > 0) {
        const give = Math.min(room, overflow);
        counts[i] += give;
        overflow -= give;
      }
    }
  }

  return counts;
}

export function computeTopicBreakdown(attempt: QuizAttempt): TopicBreakdownRow[] {
  const buckets = new Map<string, { correct: number; total: number }>();

  for (const q of attempt.quizData.questions) {
    const key = (q.topic || attempt.topic || 'General').trim() || 'General';
    const current = buckets.get(key) || { correct: 0, total: 0 };
    current.total += 1;
    if (attempt.userAnswers[q.id] === q.correctIndex) {
      current.correct += 1;
    }
    buckets.set(key, current);
  }

  return Array.from(buckets.entries())
    .map(([topic, { correct, total }]) => {
      const percentage = total > 0 ? Math.round((correct / total) * 100) : 0;
      const status: 'Strong' | 'Needs revision' =
        percentage >= 70 ? 'Strong' : 'Needs revision';
      return { topic, correct, total, percentage, status };
    })
    .sort((a, b) => a.percentage - b.percentage || b.total - a.total);
}

export function getWrongTopicsFromAttempt(attempt: QuizAttempt): string[] {
  return computeTopicBreakdown(attempt)
    .filter((row) => row.correct < row.total)
    .map((row) => row.topic);
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}
