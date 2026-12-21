import type { ExamAnswerData, ImportantQuestionItem, QuickAnswerEntry } from '../types/study';

export function formatSingleAnswerText(
  question: string,
  marks: number,
  answer: ExamAnswerData
): string {
  const lines: string[] = [];
  lines.push(`${question} (${marks} marks)`);

  if (answer.coverage === 'not_in_notes') {
    lines.push("Coverage: Not in text — This text doesn't cover this question.");
    if (answer.missingParts.length > 0) {
      lines.push(`Missing: ${answer.missingParts.join('; ')}`);
    }
    return lines.join('\n');
  }

  if (answer.coverage === 'partly_covered') {
    lines.push(
      `Coverage: Partial${
        answer.missingParts.length > 0 ? ` (Missing: ${answer.missingParts.join('; ')})` : ''
      }`
    );
  }

  lines.push('');

  if (answer.intro) {
    lines.push(answer.intro);
    lines.push('');
  }

  for (const sec of answer.sections) {
    if (sec.heading) lines.push(sec.heading);
    if (sec.content) lines.push(sec.content);
    for (const pt of sec.points) {
      lines.push(`- ${pt}`);
    }
    if (sec.sourceQuote) {
      lines.push(`  [Source: "${sec.sourceQuote}"]`);
    }
    lines.push('');
  }

  if (answer.diagramText) {
    lines.push('Diagram:');
    lines.push(answer.diagramText);
    lines.push('');
  }

  if (answer.table && answer.table.headers.length > 0) {
    if (answer.table.caption) lines.push(answer.table.caption);
    lines.push(answer.table.headers.join(' | '));
    for (const row of answer.table.rows) {
      lines.push(row.join(' | '));
    }
    lines.push('');
  }

  if (answer.example) {
    lines.push(`Example: ${answer.example}`);
    lines.push('');
  }

  if (answer.conclusion) {
    lines.push(`Conclusion: ${answer.conclusion}`);
    lines.push('');
  }

  return lines.join('\n').trim();
}

export function formatAllAnswersText(
  title: string,
  questions: ImportantQuestionItem[],
  entries: Record<string, QuickAnswerEntry>
): string {
  const parts: string[] = [];
  if (title.trim()) {
    parts.push(`${title.trim()} — Generated Answers`);
    parts.push('='.repeat(Math.min(60, title.trim().length + 22)));
    parts.push('');
  }

  let count = 0;
  for (const q of questions) {
    const entry = entries[q.id];
    if (!entry?.answer) continue;
    count += 1;
    parts.push(`Q${count}. ${formatSingleAnswerText(q.question, q.marks, entry.answer)}`);
    parts.push('');
    parts.push('---');
    parts.push('');
  }

  return parts.join('\n').trim();
}

/**
 * Finds the best character span [start, end] matching a sourceQuote inside the original text.
 * Falls back to normalized substring or leading-words matching so minor punctuation diffs still highlight.
 */
export function findQuoteSpan(
  sourceText: string,
  quote: string
): { start: number; end: number } | null {
  const cleanQuote = quote.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '');
  if (!sourceText || cleanQuote.length < 4) return null;

  const lowerSource = sourceText.toLowerCase();
  const lowerQuote = cleanQuote.toLowerCase();

  // Exact (case-insensitive) match
  const directIdx = lowerSource.indexOf(lowerQuote);
  if (directIdx !== -1) {
    return { start: directIdx, end: directIdx + cleanQuote.length };
  }

  // Try matching the first 6 words if the quote spans slightly altered whitespace/ellipsis
  const words = lowerQuote.split(/\s+/).filter((w) => w.length >= 2);
  if (words.length >= 3) {
    const prefix = words.slice(0, Math.min(6, words.length)).join('\\s+');
    try {
      const re = new RegExp(prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\\s\\\+/g, '\\s+'), 'i');
      const m = re.exec(sourceText);
      if (m) {
        return {
          start: m.index,
          end: Math.min(sourceText.length, m.index + Math.max(m[0].length, Math.min(cleanQuote.length, 160))),
        };
      }
    } catch {
      // ignore regex fallback errors
    }
  }

  // Final fallback: locate the first distinctive 18-char chunk
  const snippet = lowerQuote.slice(0, Math.min(28, lowerQuote.length)).trim();
  if (snippet.length >= 8) {
    const idx = lowerSource.indexOf(snippet);
    if (idx !== -1) {
      return {
        start: idx,
        end: Math.min(sourceText.length, idx + Math.min(cleanQuote.length, 180)),
      };
    }
  }

  return null;
}
