import mammoth from 'mammoth';
import JSZip from 'jszip';
import { extractPdfWithStructure } from './pdf';
import type { PdfStructureNode } from '../types/study';

export type SupportedDocKind = 'pdf' | 'docx' | 'pptx';

export interface DocumentExtractionResult {
  text: string;
  wordCount: number;
  kind: SupportedDocKind;
  unitLabel: string; // e.g., "4 pages", "6 slides", "Word document"
  mimeType: string;
  pageCount?: number;
  isScanned?: boolean;
  structure?: PdfStructureNode[];
}

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_PPTX_SLIDES = 150;

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

async function extractTextFromDocx(file: File): Promise<DocumentExtractionResult> {
  let arrayBuffer: ArrayBuffer;
  try {
    arrayBuffer = await file.arrayBuffer();
  } catch {
    throw new Error('Could not read the selected Word file. Please try again.');
  }

  let rawText = '';
  try {
    const result = await mammoth.extractRawText({ arrayBuffer });
    rawText = (result.value || '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  } catch {
    throw new Error(
      'This Word document could not be read. Make sure it is a valid, unencrypted .docx file and not a damaged archive.'
    );
  }

  const words = countWords(rawText);
  if (!rawText || words < 5) {
    throw new Error(
      'No readable text was found in this Word document. If it contains only images or scanned pages, please paste the text manually.'
    );
  }

  return {
    text: rawText,
    wordCount: words,
    kind: 'docx',
    unitLabel: 'Word (.docx)',
    mimeType:
      file.type ||
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };
}

function extractParagraphsFromXml(xmlString: string): string[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlString, 'application/xml');
  if (doc.querySelector('parsererror')) {
    return [];
  }

  // PowerPoint DrawingML uses <a:p> for paragraphs and <a:t> for text runs
  const paragraphs: string[] = [];
  const pNodes = Array.from(doc.getElementsByTagNameNS('*', 'p'));

  for (const pNode of pNodes) {
    const tNodes = Array.from(pNode.getElementsByTagNameNS('*', 't'));
    const line = tNodes
      .map((n) => n.textContent || '')
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    if (line) {
      paragraphs.push(line);
    }
  }

  if (paragraphs.length === 0) {
    const fallbackT = Array.from(doc.getElementsByTagNameNS('*', 't'));
    const line = fallbackT
      .map((n) => n.textContent || '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (line) paragraphs.push(line);
  }

  return paragraphs;
}

function extractSlideNumber(path: string): number {
  const match = path.match(/(\d+)\.xml$/i);
  return match ? Number(match[1]) : 0;
}

async function extractTextFromPptx(file: File): Promise<DocumentExtractionResult> {
  let arrayBuffer: ArrayBuffer;
  try {
    arrayBuffer = await file.arrayBuffer();
  } catch {
    throw new Error('Could not read the selected PowerPoint file. Please try again.');
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(arrayBuffer);
  } catch {
    throw new Error(
      'This PowerPoint file could not be read. Make sure it is a valid, unencrypted .pptx file.'
    );
  }

  const slidePaths = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => extractSlideNumber(a) - extractSlideNumber(b))
    .slice(0, MAX_PPTX_SLIDES);

  if (slidePaths.length === 0) {
    throw new Error(
      'No slides were found inside this PowerPoint file. Please upload a valid .pptx presentation.'
    );
  }

  const sections: string[] = [];

  for (const slidePath of slidePaths) {
    const slideNum = extractSlideNumber(slidePath);
    const slideEntry = zip.file(slidePath);
    if (!slideEntry) continue;

    const slideXml = await slideEntry.async('text');
    const slideLines = extractParagraphsFromXml(slideXml);

    // Also include speaker notes when available
    const notesPath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
    const notesEntry = zip.file(notesPath);
    let notesLines: string[] = [];
    if (notesEntry) {
      const notesXml = await notesEntry.async('text');
      notesLines = extractParagraphsFromXml(notesXml).filter(
        (line) => !/^\d+$/.test(line)
      );
    }

    if (slideLines.length > 0 || notesLines.length > 0) {
      const parts = [`Slide ${slideNum}`];
      if (slideLines.length > 0) parts.push(slideLines.join('\n'));
      if (notesLines.length > 0) parts.push(`Speaker notes:\n${notesLines.join('\n')}`);
      sections.push(parts.join('\n'));
    }
  }

  const fullText = sections.join('\n\n').trim();
  const words = countWords(fullText);

  if (!fullText || words < 5) {
    throw new Error(
      'No readable text was found in this PowerPoint presentation. Slides that contain only images require OCR, which is not supported here.'
    );
  }

  return {
    text: fullText,
    wordCount: words,
    kind: 'pptx',
    unitLabel: `${slidePaths.length} ${slidePaths.length === 1 ? 'slide' : 'slides'}`,
    mimeType:
      file.type ||
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  };
}

export async function extractTextFromDocument(file: File): Promise<DocumentExtractionResult> {
  if (!file) {
    throw new Error('No file selected.');
  }

  if (file.size > MAX_FILE_BYTES) {
    throw new Error('File exceeds the 20 MB limit. Please upload a smaller document.');
  }

  const ext = getFileExtension(file.name);
  const type = file.type || '';

  if (ext === 'doc') {
    throw new Error(
      'Legacy binary .doc files are not supported. Please save the document as .docx or PDF and upload it again.'
    );
  }

  if (ext === 'ppt') {
    throw new Error(
      'Legacy binary .ppt files are not supported. Please save the presentation as .pptx or PDF and upload it again.'
    );
  }

  if (ext === 'pdf' || type === 'application/pdf') {
    const res = await extractPdfWithStructure(file);
    return {
      text: res.text,
      wordCount: res.wordCount,
      kind: 'pdf',
      unitLabel: `${res.pageCount} ${res.pageCount === 1 ? 'page' : 'pages'}`,
      mimeType: 'application/pdf',
      pageCount: res.pageCount,
      isScanned: res.isScanned,
      structure: res.structure,
    };
  }

  if (
    ext === 'docx' ||
    type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return extractTextFromDocx(file);
  }

  if (
    ext === 'pptx' ||
    type === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    return extractTextFromPptx(file);
  }

  throw new Error(
    'Unsupported file format. Please upload a .pdf, .docx (Word), or .pptx (PowerPoint) file.'
  );
}
