import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PdfStructureNode, PracticeImagePayload } from '../types/study';
import { countWords } from './topics';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfExtractionResult {
  text: string;
  pageCount: number;
  wordCount: number;
  isScanned: boolean;
  structure: PdfStructureNode[];
}

interface ExtractedLine {
  text: string;
  pageNumber: number;
  fontSize: number;
  isBold: boolean;
}

const CHAPTER_PATTERN = /^(chapter|unit|module|part)\s+([ivxlcdm]+|\d+)\b/i;
const NUMBERED_HEADING_PATTERN = /^\d+(\.\d+){0,2}\s+[A-Z]/;

function isBoldFont(fontName: string, styleMap: Record<string, { fontFamily?: string }>): boolean {
  const lower = (fontName || '').toLowerCase();
  if (/bold|black|heavy|semibold|demibold|extrabold|medi/.test(lower)) return true;
  const family = (styleMap?.[fontName]?.fontFamily || '').toLowerCase();
  return /bold|black|heavy|semibold/.test(family);
}

function median(values: number[]): number {
  if (values.length === 0) return 12;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function classifyHeadingLevel(
  line: ExtractedLine,
  bodyFontSize: number
): 1 | 2 | 3 | null {
  const trimmed = line.text.trim();
  if (!trimmed || trimmed.length < 3 || trimmed.length > 96) return null;
  // Skip bare page numbers, bullets, sentences ending in period that are long
  if (/^\d+$/.test(trimmed)) return null;
  if (/^[-•*]\s/.test(trimmed)) return null;
  if (/[.!?]$/.test(trimmed) && trimmed.length > 55) return null;
  if (trimmed.split(/\s+/).length > 14) return null;

  if (CHAPTER_PATTERN.test(trimmed)) return 1;
  if (bodyFontSize > 0 && line.fontSize >= bodyFontSize * 1.42) return 1;
  if (bodyFontSize > 0 && line.fontSize >= bodyFontSize * 1.18) return 2;
  if (
    line.isBold &&
    trimmed.length <= 82 &&
    (line.fontSize >= bodyFontSize * 0.98 || NUMBERED_HEADING_PATTERN.test(trimmed))
  ) {
    return NUMBERED_HEADING_PATTERN.test(trimmed) && /^\d+\s+/.test(trimmed) ? 2 : 3;
  }
  if (NUMBERED_HEADING_PATTERN.test(trimmed) && trimmed.length <= 72 && !/[.!?]$/.test(trimmed)) {
    return /^\d+\.\d+/.test(trimmed) ? 3 : 2;
  }
  return null;
}

function buildStructureFromLines(
  allLines: ExtractedLine[],
  pageCount: number
): { fullText: string; structure: PdfStructureNode[] } {
  // Compute weighted median body font size across non-trivial lines
  const fontSamples: number[] = [];
  for (const l of allLines) {
    if (l.fontSize > 4 && l.text.length >= 15) {
      const weight = Math.min(4, Math.max(1, Math.floor(l.text.length / 40)));
      for (let i = 0; i < weight; i++) fontSamples.push(l.fontSize);
    }
  }
  const bodySize = median(fontSamples);

  // Build full text with page markers and track line offsets
  const lineOffsets: Array<{ line: ExtractedLine; startChar: number; endChar: number; headingLevel: 1 | 2 | 3 | null }> = [];
  const parts: string[] = [];
  let cursor = 0;

  for (let i = 0; i < allLines.length; i++) {
    const l = allLines[i];
    const prev = i > 0 ? allLines[i - 1] : null;
    if (prev) {
      const sep = prev.pageNumber !== l.pageNumber ? '\n\n' : '\n';
      parts.push(sep);
      cursor += sep.length;
    }
    const startChar = cursor;
    parts.push(l.text);
    cursor += l.text.length;
    lineOffsets.push({
      line: l,
      startChar,
      endChar: cursor,
      headingLevel: classifyHeadingLevel(l, bodySize),
    });
  }

  const fullText = parts.join('').trim();
  const headingIndices: number[] = [];
  for (let i = 0; i < lineOffsets.length; i++) {
    if (lineOffsets[i].headingLevel !== null) {
      // Avoid merging two immediately identical headings
      const prevH = headingIndices.length > 0 ? lineOffsets[headingIndices[headingIndices.length - 1]] : null;
      if (
        prevH &&
        prevH.line.text.toLowerCase() === lineOffsets[i].line.text.toLowerCase() &&
        prevH.line.pageNumber === lineOffsets[i].line.pageNumber
      ) {
        continue;
      }
      headingIndices.push(i);
    }
  }

  // Fallback to page-grouped sections if too few headings detected visually
  if (headingIndices.length === 0) {
    return { fullText, structure: [] };
  }

  // Cap extreme over-detection (e.g. heavily bolded slide decks) to top 36 sections
  const cappedIndices = headingIndices.slice(0, 36);
  const structure: PdfStructureNode[] = [];

  for (let k = 0; k < cappedIndices.length; k++) {
    const idx = cappedIndices[k];
    const entry = lineOffsets[idx];
    const nextIdx = k < cappedIndices.length - 1 ? cappedIndices[k + 1] : lineOffsets.length;
    const endEntry = lineOffsets[Math.max(idx, nextIdx - 1)];

    const sectionStart = entry.startChar;
    const sectionEnd = k < cappedIndices.length - 1 ? lineOffsets[nextIdx].startChar : fullText.length;
    const sectionText = fullText.slice(sectionStart, sectionEnd).trim();
    const wc = countWords(sectionText);

    // Skip empty decorative headings that have almost no body text
    if (wc < 4 && cappedIndices.length > 2) continue;

    structure.push({
      id: `sec-${structure.length + 1}`,
      title: entry.line.text.replace(/\s+/g, ' ').trim(),
      level: entry.headingLevel || 2,
      pageNumber: entry.line.pageNumber,
      endPage: Math.min(pageCount, Math.max(entry.line.pageNumber, endEntry.line.pageNumber)),
      startChar: sectionStart,
      endChar: Math.max(sectionStart + 1, sectionEnd),
      text: sectionText,
      wordCount: wc,
    });
  }

  // If the very first heading starts well after significant intro content, add an Intro node
  if (structure.length > 0 && structure[0].startChar > 250) {
    const introText = fullText.slice(0, structure[0].startChar).trim();
    const introWords = countWords(introText);
    if (introWords >= 25) {
      structure.unshift({
        id: 'sec-intro',
        title: 'Introduction & Opening Notes',
        level: 2,
        pageNumber: 1,
        endPage: structure[0].pageNumber,
        startChar: 0,
        endChar: structure[0].startChar,
        text: introText,
        wordCount: introWords,
      });
    }
  }

  return { fullText, structure };
}

function validatePdfFile(file: File): void {
  if (!file) {
    throw new Error('No file selected.');
  }
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdf) {
    throw new Error('Unsupported file format. Please upload a valid .pdf file.');
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('PDF file exceeds the 20 MB limit. Please upload a smaller document.');
  }
}

export async function extractPdfWithStructure(file: File): Promise<PdfExtractionResult> {
  validatePdfFile(file);

  let arrayBuffer: ArrayBuffer;
  try {
    arrayBuffer = await file.arrayBuffer();
  } catch {
    throw new Error('Could not read the selected file. Please try again.');
  }

  let doc: pdfjsLib.PDFDocumentProxy;
  try {
    doc = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
  } catch {
    throw new Error(
      'This PDF appears damaged, encrypted, or unsupported. Please try another PDF or paste your text manually.'
    );
  }

  const allLines: ExtractedLine[] = [];

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const textContent = await page.getTextContent();
    const styleMap = (textContent.styles || {}) as Record<string, { fontFamily?: string }>;

    let currentText = '';
    let maxFontSize = 0;
    let anyBold = false;
    let totalChars = 0;
    let boldChars = 0;
    let lastY: number | null = null;

    const flushLine = () => {
      const cleaned = currentText.replace(/\s+/g, ' ').trim();
      if (cleaned) {
        allLines.push({
          text: cleaned,
          pageNumber: pageNum,
          fontSize: maxFontSize || 12,
          isBold: anyBold && totalChars > 0 && boldChars / totalChars >= 0.6,
        });
      }
      currentText = '';
      maxFontSize = 0;
      anyBold = false;
      totalChars = 0;
      boldChars = 0;
    };

    for (const rawItem of textContent.items) {
      if (!('str' in rawItem)) continue;
      const str = rawItem.str;
      const trimmed = str.trim();
      const transform = 'transform' in rawItem ? rawItem.transform : null;
      const y = transform ? transform[5] : null;
      const fontSize = transform
        ? Math.max(Math.hypot(transform[0], transform[1]), Math.abs(transform[3]))
        : 12;

      // Break line if vertical position jumps noticeably
      if (lastY !== null && y !== null && Math.abs(y - lastY) > Math.max(4, fontSize * 0.45) && currentText.trim()) {
        flushLine();
      }

      if (trimmed) {
        const fontName = 'fontName' in rawItem ? String(rawItem.fontName || '') : '';
        const bold = isBoldFont(fontName, styleMap);
        currentText += (currentText && !currentText.endsWith(' ') && !str.startsWith(' ') ? ' ' : '') + str;
        if (fontSize > maxFontSize) maxFontSize = fontSize;
        totalChars += trimmed.length;
        if (bold) {
          anyBold = true;
          boldChars += trimmed.length;
        }
      }

      if (y !== null) lastY = y;
      if ('hasEOL' in rawItem && rawItem.hasEOL && currentText.trim()) {
        flushLine();
        lastY = null;
      }
    }
    flushLine();
  }

  const { fullText, structure } = buildStructureFromLines(allLines, doc.numPages);
  const wordCount = countWords(fullText);

  if (!fullText || wordCount < 15) {
    return {
      text: fullText,
      pageCount: doc.numPages,
      wordCount,
      isScanned: true,
      structure: [],
    };
  }

  return {
    text: fullText,
    pageCount: doc.numPages,
    wordCount,
    isScanned: false,
    structure,
  };
}

export async function extractTextFromPdf(file: File): Promise<PdfExtractionResult> {
  const res = await extractPdfWithStructure(file);
  if (res.isScanned) {
    throw new Error(
      'No selectable text was found in this PDF. It appears to be a scanned PDF — use Quick Study to read up to 10 pages with AI vision, or paste the text manually.'
    );
  }
  return res;
}

export async function renderPdfPagesAsImages(
  file: File,
  maxPages = 10,
  onProgress?: (current: number, total: number) => void
): Promise<{ images: PracticeImagePayload[]; renderedPages: number; totalPages: number }> {
  validatePdfFile(file);
  const arrayBuffer = await file.arrayBuffer();
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
  const totalPages = doc.numPages;
  const pagesToRender = Math.min(Math.max(1, maxPages), totalPages);
  const images: PracticeImagePayload[] = [];
  const MAX_EDGE = 1600;

  for (let pageNum = 1; pageNum <= pagesToRender; pageNum++) {
    onProgress?.(pageNum, pagesToRender);
    const page = await doc.getPage(pageNum);
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = Math.min(2, MAX_EDGE / Math.max(baseViewport.width, baseViewport.height, 1));
    const viewport = page.getViewport({ scale: Math.max(0.5, scale) });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize canvas to read scanned PDF pages.');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const base64 = dataUrl.split(',')[1] || '';
    if (base64) {
      images.push({ mimeType: 'image/jpeg', data: base64 });
    }
  }

  return { images, renderedPages: pagesToRender, totalPages };
}
