import { extractTextFromDocument } from './documents';

const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;

export interface ExtractedUpload {
  text: string;
  sourceName: string;
  sourceType: 'pdf' | 'pptx' | 'txt' | 'docx';
  note?: string;
}

/**
 * Extract selectable text from a PDF, PPTX, DOCX or TXT file.
 * Reuses the existing client-side extractors and adds plain-text support.
 * Every failure gives a clear notice for locked or image-only files.
 */
export async function extractUploadText(file: File): Promise<ExtractedUpload> {
  const name = file.name || 'upload';
  const lower = name.toLowerCase();

  if (lower.endsWith('.txt') || lower.endsWith('.md') || file.type === 'text/plain') {
    if (file.size > MAX_TEXT_FILE_BYTES) {
      throw new Error('Text file is larger than 2 MB. Please shorten it and try again.');
    }
    const text = (await file.text()).replace(/\r\n/g, '\n').trim();
    if (text.length < 30) {
      throw new Error('This file has too little text (minimum 30 characters). Paste the content in the composer instead.');
    }
    return { text, sourceName: name, sourceType: 'txt' };
  }

  if (lower.endsWith('.ppt')) {
    throw new Error('Old .ppt files are not supported. Save the deck as .pptx or PDF, then upload again.');
  }

  if (
    !lower.endsWith('.pdf') &&
    !lower.endsWith('.pptx') &&
    !lower.endsWith('.docx')
  ) {
    throw new Error('Unsupported file. Use PDF, PPTX, DOCX or TXT.');
  }

  try {
    const res = await extractTextFromDocument(file);
    if (res.isScanned || !res.text || res.text.trim().length < 30) {
      if (lower.endsWith('.pdf')) {
        throw new Error(
          'This PDF has no readable text. It may be scanned, image-only, or locked. Save an unlocked text PDF, or paste the text in the composer.'
        );
      }
      throw new Error('No readable text was found in this file. Paste the content in the composer instead.');
    }
    return {
      text: res.text,
      sourceName: name,
      sourceType: res.kind,
    };
  } catch (err) {
    const message = (err as Error).message || 'Could not read this file.';
    if (lower.endsWith('.pptx')) {
      throw new Error(`${message} If slides contain only images, copy the text and paste it in the composer.`);
    }
    if (lower.endsWith('.pdf') && /damaged|encrypted|unsupported|password/i.test(message)) {
      throw new Error(
        'This PDF is locked, encrypted, or damaged. Remove the password or export a new PDF, then upload again.'
      );
    }
    throw new Error(message);
  }
}
