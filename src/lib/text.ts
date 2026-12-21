export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export interface TextParagraph {
  id: string;
  heading?: boolean;
  sentences: string[];
}

export function splitIntoSentences(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  // Handles English (., !, ?) and Devanagari danda (।, ॥) while keeping abbreviations mostly intact
  const parts = normalized.match(/[^.!?।\n]+(?:[.!?।]+|$)/g);
  if (!parts) return [normalized];
  return parts
    .map((p) => p.trim())
    .filter((p) => p.length > 1);
}

export function parseStudyParagraphs(content: string): TextParagraph[] {
  const blocks = content
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const paragraphs: TextParagraph[] = [];

  blocks.forEach((block, blockIdx) => {
    const lines = block
      .split(/\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    lines.forEach((line, lineIdx) => {
      const looksLikeHeading =
        line.length < 75 &&
        !line.endsWith('.') &&
        !line.endsWith('?') &&
        !line.endsWith('!') &&
        !line.endsWith('।') &&
        line.split(/\s+/).length <= 10;

      if (looksLikeHeading) {
        paragraphs.push({
          id: `p-${blockIdx}-${lineIdx}`,
          heading: true,
          sentences: [line],
        });
      } else {
        const sentences = splitIntoSentences(line);
        if (sentences.length > 0) {
          paragraphs.push({
            id: `p-${blockIdx}-${lineIdx}`,
            heading: false,
            sentences,
          });
        }
      }
    });
  });

  return paragraphs;
}

export function sentenceHash(sentence: string): string {
  const s = sentence.trim().toLowerCase().replace(/\s+/g, ' ');
  let hash = 0;
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0;
  }
  return `s_${Math.abs(hash).toString(36)}`;
}

export function textFingerprint(text: string): string {
  const normalized = text.trim();
  let h1 = 5381;
  let h2 = 52711;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = ((h1 << 5) + h1 + ch) >>> 0;
    h2 = ((h2 << 5) + h2 ^ ch) >>> 0;
  }
  return `${normalized.length}_${h1.toString(36)}_${h2.toString(36)}`;
}

export function formatDateShort(iso: string, lang: 'en' | 'hi' | 'mr'): string {
  try {
    const locale = lang === 'hi' ? 'hi-IN' : lang === 'mr' ? 'mr-IN' : 'en-US';
    return new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}
