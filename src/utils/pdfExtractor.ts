import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  buildPdfTitleKey,
  extractSourcePageTextExcerpt,
  normalizePdfTitleKey,
} from './sourceLookup';

export { buildPdfTitleKey, extractSourcePageTextExcerpt, normalizePdfTitleKey };

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfExtractionProgress {
  currentPage: number;
  totalPages: number;
  charCount: number;
}

export interface PdfExtractionResult {
  text: string;
  pageCount: number;
  charCount: number;
  isLikelyScanned: boolean;
}

export interface OcrImagePayload {
  label: string;
  mimeType: string;
  base64Data: string;
}

export async function extractTextFromPdfFile(
  file: File,
  onProgress?: (progress: PdfExtractionProgress) => void
): Promise<PdfExtractionResult> {
  const arrayBuffer = await file.slice().arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages;

  const extractedPages: Array<{ pageNum: number; pageText: string }> = [];
  let charCount = 0;

  for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();

    const lines: string[] = [];
    let currentLineTokens: string[] = [];
    let lastY: number | null = null;

    for (const item of content.items) {
      if (!('str' in item)) continue;
      const text = item.str;
      const y = Array.isArray(item.transform) ? Number(item.transform[5]) : null;
      const yChanged =
        lastY !== null && y !== null && Math.abs(y - lastY) > 3.5;

      if (yChanged && currentLineTokens.length > 0) {
        const built = currentLineTokens.join(' ').replace(/[ \t]+/g, ' ').trim();
        if (built) lines.push(built);
        currentLineTokens = [];
      }

      if (text.trim()) {
        currentLineTokens.push(text.trim());
      }

      if ('hasEOL' in item && item.hasEOL && currentLineTokens.length > 0) {
        const built = currentLineTokens.join(' ').replace(/[ \t]+/g, ' ').trim();
        if (built) lines.push(built);
        currentLineTokens = [];
        lastY = null;
      } else if (y !== null) {
        lastY = y;
      }
    }

    if (currentLineTokens.length > 0) {
      const built = currentLineTokens.join(' ').replace(/[ \t]+/g, ' ').trim();
      if (built) lines.push(built);
    }

    const pageText = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (pageText) {
      charCount += pageText.length;
    }
    extractedPages.push({ pageNum, pageText });

    onProgress?.({
      currentPage: pageNum,
      totalPages,
      charCount,
    });
  }

  // Detect image-only / scanned PDFs with practically no selectable text
  const avgCharsPerPage = totalPages > 0 ? charCount / totalPages : 0;
  const isLikelyScanned = totalPages > 0 && (charCount < 35 || avgCharsPerPage < 15);

  const pageTexts = extractedPages
    .filter((p) => (!isLikelyScanned ? true : Boolean(p.pageText)))
    .map(
      (p) =>
        `--- [صفحة ${p.pageNum}] ---\n${
          p.pageText || '[صفحة مصوّرة أو تحتوي على رسومات وأشكال توضيحية]'
        }`
    );

  const fullText = pageTexts.join('\n\n').trim();

  return {
    text: fullText,
    pageCount: totalPages,
    charCount,
    isLikelyScanned,
  };
}

/**
 * Renders a range of PDF pages into compressed JPEG base64 images for multimodal AI OCR.
 */
export async function renderPdfPageRangeToImages(
  file: File,
  options: {
    startPage: number;
    endPage: number;
    scale?: number;
    onRendered?: (pageNumber: number) => void;
  }
): Promise<OcrImagePayload[]> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const start = Math.max(1, options.startPage);
  const end = Math.min(pdf.numPages, Math.max(start, options.endPage));
  const scale = options.scale ?? 1.6;

  const results: OcrImagePayload[] = [];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة Canvas لقراءة صفحات الـ PDF.');
  }

  for (let pageNum = start; pageNum <= end; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale });

    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);

    // Fill white background before rendering PDF page
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    }).promise;

    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const base64Data = dataUrl.split(',')[1] || '';
    results.push({
      label: `صفحة ${pageNum}`,
      mimeType: 'image/jpeg',
      base64Data,
    });
    options.onRendered?.(pageNum);
  }

  canvas.width = 0;
  canvas.height = 0;
  return results;
}

/**
 * Converts an uploaded image file (.png/.jpg/.jpeg/.webp) into a resized JPEG base64 payload for OCR.
 */
export async function fileToOcrImage(file: File): Promise<OcrImagePayload> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(`تعذر تحميل الصورة: ${file.name}`));
      image.src = objectUrl;
    });

    const maxDim = 2000;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width > maxDim || height > maxDim) {
      const ratio = Math.min(maxDim / width, maxDim / height);
      width = Math.round(width * ratio);
      height = Math.round(height * ratio);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('تعذر معالجة الصورة في المتصفح.');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    const base64Data = dataUrl.split(',')[1] || '';

    return {
      label: file.name,
      mimeType: 'image/jpeg',
      base64Data,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function parsePageNumberFromLabel(label: string): number | undefined {
  const match = (label || '').match(/(?:صفحة|page)\s*(\d+)/i);
  if (!match) return undefined;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Downscales an OCR image payload into a compact JPEG data URL for safe localStorage
 * persistence and fast multimodal OpenRouter/Gemini image grounding.
 */
export async function compressOcrImageForStorage(
  payload: OcrImagePayload,
  maxDim = 960,
  quality = 0.68
): Promise<string> {
  const rawDataUrl = `data:${payload.mimeType || 'image/jpeg'};base64,${payload.base64Data}`;
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return rawDataUrl;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Image load failed'));
      image.src = rawDataUrl;
    });

    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (!width || !height) return rawDataUrl;

    if (width > maxDim || height > maxDim) {
      const ratio = Math.min(maxDim / width, maxDim / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const compact = canvas.toDataURL('image/jpeg', quality);
    canvas.width = 0;
    canvas.height = 0;
    return compact;
  } catch {
    return rawDataUrl;
  }
}

const PDF_IDB_NAME = 'meridian_curriculum_pdfs_v1';
const PDF_IDB_VERSION = 1;
const PDF_IDB_STORE = 'pdf_blobs';

const renderedPageCache = new Map<string, string>();
const inflightPageRenders = new Map<string, Promise<string>>();

function openPdfBlobDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('المتصفح لا يدعم تخزين ملفات PDF محلياً (IndexedDB).'));
      return;
    }
    const request = indexedDB.open(PDF_IDB_NAME, PDF_IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PDF_IDB_STORE)) {
        db.createObjectStore(PDF_IDB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error('تعذر فتح قاعدة بيانات ملفات الـ PDF المحلية.'));
  });
}

async function normalizePdfPayloadToBlob(
  payload: Blob | ArrayBuffer
): Promise<Blob> {
  if (payload instanceof ArrayBuffer) {
    return new Blob([payload.slice(0)], { type: 'application/pdf' });
  }
  const buffer = await payload.slice().arrayBuffer();
  return new Blob([buffer], { type: 'application/pdf' });
}

export async function savePdfBlobForSource(
  sourceId: string,
  fileOrBlobOrBuffer: Blob | ArrayBuffer,
  sourceTitle?: string
): Promise<void> {
  const cleanId = (sourceId || '').trim();
  const titleKey = buildPdfTitleKey(sourceTitle || '');
  if ((!cleanId && !titleKey) || !fileOrBlobOrBuffer) return;

  const selfContainedBlob = await normalizePdfPayloadToBlob(fileOrBlobOrBuffer);
  const db = await openPdfBlobDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PDF_IDB_STORE, 'readwrite');
      const store = tx.objectStore(PDF_IDB_STORE);
      if (cleanId) {
        store.put(selfContainedBlob, cleanId);
      }
      if (titleKey) {
        store.put(selfContainedBlob, titleKey);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error || new Error('تعذر حفظ ملف الـ PDF في التخزين المحلي.'));
    });
  } finally {
    db.close();
  }
}

function coerceIdbPdfResultToBlob(result: unknown): Blob | null {
  if (result instanceof Blob) return result;
  if (result instanceof ArrayBuffer) {
    return new Blob([result], { type: 'application/pdf' });
  }
  if (ArrayBuffer.isView(result)) {
    const copy = new Uint8Array(result.byteLength);
    copy.set(new Uint8Array(result.buffer, result.byteOffset, result.byteLength));
    return new Blob([copy.buffer], { type: 'application/pdf' });
  }
  return null;
}

export async function getPdfBlobForSource(
  sourceId: string,
  sourceTitle?: string
): Promise<Blob | null> {
  const cleanId = (sourceId || '').trim();
  const titleKey = buildPdfTitleKey(sourceTitle || '');
  if ((!cleanId && !titleKey) || typeof indexedDB === 'undefined') return null;

  const db = await openPdfBlobDb();
  try {
    const readByKey = (key: string) =>
      new Promise<Blob | null>((resolve, reject) => {
        const tx = db.transaction(PDF_IDB_STORE, 'readonly');
        const store = tx.objectStore(PDF_IDB_STORE);
        const req = store.get(key);
        req.onsuccess = () => resolve(coerceIdbPdfResultToBlob(req.result));
        req.onerror = () =>
          reject(req.error || new Error('تعذر قراءة ملف الـ PDF من التخزين المحلي.'));
      });

    if (cleanId) {
      const byId = await readByKey(cleanId);
      if (byId) return byId;
    }
    if (titleKey) {
      const byTitle = await readByKey(titleKey);
      if (byTitle) return byTitle;
    }
    return null;
  } finally {
    db.close();
  }
}

export async function deletePdfBlobForSource(
  sourceId: string,
  sourceTitle?: string
): Promise<void> {
  const cleanId = (sourceId || '').trim();
  const titleKey = buildPdfTitleKey(sourceTitle || '');
  if (!cleanId && !titleKey) return;
  for (const key of renderedPageCache.keys()) {
    if (
      (cleanId && key.startsWith(`${cleanId}::`)) ||
      (titleKey && key.includes(`::${titleKey}::`))
    ) {
      renderedPageCache.delete(key);
    }
  }
  if (typeof indexedDB === 'undefined') return;
  const db = await openPdfBlobDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PDF_IDB_STORE, 'readwrite');
      const store = tx.objectStore(PDF_IDB_STORE);
      if (cleanId) store.delete(cleanId);
      if (titleKey) store.delete(titleKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('تعذر حذف ملف الـ PDF.'));
    });
  } finally {
    db.close();
  }
}

export async function clearAllPdfBlobs(): Promise<void> {
  renderedPageCache.clear();
  if (typeof indexedDB === 'undefined') return;
  const db = await openPdfBlobDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PDF_IDB_STORE, 'readwrite');
      tx.objectStore(PDF_IDB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('تعذر مسح ملفات الـ PDF.'));
    });
  } finally {
    db.close();
  }
}

/**
 * Loads the stored PDF blob from IndexedDB for `sourceId` (or `sourceTitle` fallback)
 * and renders the exact `pageNumber` on an offscreen HTML5 <canvas> as PNG.
 */
export async function renderPdfPageAsImage(
  sourceId: string,
  pageNumber: number,
  options?: { scale?: number; sourceTitle?: string }
): Promise<string> {
  const cleanId = (sourceId || '').trim();
  const titleKey = buildPdfTitleKey(options?.sourceTitle || '');
  const safePage = Math.floor(Number(pageNumber));
  if ((!cleanId && !titleKey) || !Number.isFinite(safePage) || safePage < 1) {
    throw new Error('معرّف المصدر أو رقم الصفحة غير صالح.');
  }
  if (typeof document === 'undefined') {
    throw new Error('عرض صفحات PDF غير متاح خارج المتصفح.');
  }

  const requestedScale = Math.min(3, Math.max(1, options?.scale ?? 2.0));
  const cacheKey = `${cleanId}::${titleKey}::${safePage}::${requestedScale}`;

  const cached = renderedPageCache.get(cacheKey);
  if (cached) return cached;

  const existingPromise = inflightPageRenders.get(cacheKey);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    const blob = await getPdfBlobForSource(cleanId, options?.sourceTitle);
    if (!blob) {
      throw new Error('ملف الـ PDF غير محفوظ في المتصفح لهذا المصدر.');
    }

    const arrayBuffer = await blob.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    const pdf = await loadingTask.promise;

    const canvas = document.createElement('canvas');
    try {
      if (safePage > pdf.numPages) {
        throw new Error(
          `الصفحة ${safePage} غير موجودة في هذا الملف (إجمالي الصفحات ${pdf.numPages}).`
        );
      }

      const page = await pdf.getPage(safePage);
      const baseViewport = page.getViewport({ scale: 1 });
      const maxEdge = Math.max(baseViewport.width, baseViewport.height) || 1;
      const clampedScale = Math.min(requestedScale, 2600 / maxEdge);
      const viewport = page.getViewport({ scale: Math.max(1, clampedScale) });

      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('تعذر تهيئة Canvas لعرض صفحة الـ PDF.');
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvasContext: ctx,
        viewport,
        canvas,
      }).promise;

      const pngDataUrl = canvas.toDataURL('image/png');
      renderedPageCache.set(cacheKey, pngDataUrl);
      return pngDataUrl;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
      await pdf.cleanup?.();
      await loadingTask.destroy().catch(() => undefined);
    }
  })();

  inflightPageRenders.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inflightPageRenders.delete(cacheKey);
  }
}


