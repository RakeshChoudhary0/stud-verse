export const MAX_PRACTICE_IMAGES = 4;
export const MAX_RAW_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB
export const MAX_IMAGE_DIMENSION = 1600; // px

export interface ResizedPracticeImage {
  id: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png';
  dataUrl: string;
  base64: string;
  width: number;
  height: number;
  sizeBytes: number;
}

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png']);

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode this image. Please try a JPG or PNG photo.'));
    img.src = src;
  });
}

/**
 * Validates a JPG/PNG image (<= 5MB) and resizes it in the browser so its longest edge is <= 1600px.
 */
export async function resizePracticeImage(
  file: File,
  id: string
): Promise<ResizedPracticeImage> {
  const mimeLower = (file.type || '').toLowerCase();
  const isAllowedByExt = /\.(jpe?g|png)$/i.test(file.name);

  if (!ALLOWED_TYPES.has(mimeLower) && !isAllowedByExt) {
    throw new Error(`"${file.name}" is not supported. Please choose a JPG or PNG image.`);
  }

  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error(`"${file.name}" exceeds the 5MB limit. Please choose a smaller photo.`);
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  if (!origW || !origH) {
    throw new Error(`Could not determine dimensions for "${file.name}".`);
  }

  const longest = Math.max(origW, origH);
  const scale = longest > MAX_IMAGE_DIMENSION ? MAX_IMAGE_DIMENSION / longest : 1;
  const targetW = Math.max(1, Math.round(origW * scale));
  const targetH = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Image resizing is unavailable in this browser.');
  }

  // Paint a clean white background so transparent PNGs stay legible after JPEG compression
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  // Use JPEG for compact payloads (keep PNG only if it's already small)
  const usePng = mimeLower === 'image/png' && file.size < 450 * 1024 && scale === 1;
  const outputMime: 'image/jpeg' | 'image/png' = usePng ? 'image/png' : 'image/jpeg';
  const outDataUrl = usePng
    ? canvas.toDataURL('image/png')
    : canvas.toDataURL('image/jpeg', 0.85);

  const commaIdx = outDataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? outDataUrl.slice(commaIdx + 1) : outDataUrl;
  const approxBytes = Math.ceil((base64.length * 3) / 4);

  if (approxBytes > MAX_RAW_IMAGE_BYTES) {
    const fallbackUrl = canvas.toDataURL('image/jpeg', 0.65);
    const fbComma = fallbackUrl.indexOf(',');
    const fbBase64 = fbComma >= 0 ? fallbackUrl.slice(fbComma + 1) : fallbackUrl;
    return {
      id,
      fileName: file.name,
      mimeType: 'image/jpeg',
      dataUrl: fallbackUrl,
      base64: fbBase64,
      width: targetW,
      height: targetH,
      sizeBytes: Math.ceil((fbBase64.length * 3) / 4),
    };
  }

  return {
    id,
    fileName: file.name,
    mimeType: outputMime,
    dataUrl: outDataUrl,
    base64,
    width: targetW,
    height: targetH,
    sizeBytes: approxBytes,
  };
}
