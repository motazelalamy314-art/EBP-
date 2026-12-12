import {
  SNAP_MAX_DOCUMENT_BYTES,
  SNAP_MAX_DOCUMENT_TEXT_CHARS,
  SNAP_MAX_SCANNED_PDF_PAGES,
  buildSnapDocumentSnippet,
  detectSnapFileKind,
  isValidSnapImageDataUrl,
  type UploadedSnapDocument,
} from './snapSolveLogic';
import {
  extractTextFromPdfFile,
  renderPdfPageRangeToImages,
} from './pdfExtractor';

async function readFileAsUtf8Text(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () =>
      reject(new Error('تعذر قراءة محتوى الملف النصي.'));
    reader.readAsText(file, 'utf-8');
  });
}

function normalizeExtractedDocumentText(rawText: string): string {
  const cleaned = (rawText || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (cleaned.length <= SNAP_MAX_DOCUMENT_TEXT_CHARS) {
    return cleaned;
  }
  return `${cleaned.slice(0, SNAP_MAX_DOCUMENT_TEXT_CHARS).trim()}\n\n[تم اقتصاص باقي النص لطول الملف]`;
}

/**
 * Extracts readable text (or rendered page images for scanned PDFs) from an uploaded
 * `.pdf`, `.docx`, or `.txt` file for the SnapSolve AI pipeline.
 */
export async function extractSnapDocumentFile(
  file: File,
  onProgress?: (statusLabel: string) => void
): Promise<UploadedSnapDocument> {
  if (!file) {
    throw new Error('لم يتم اختيار أي ملف.');
  }

  const kind = detectSnapFileKind(file.name, file.type);
  if (kind === 'unsupported' || kind === 'image') {
    const lowerName = (file.name || '').toLowerCase();
    if (lowerName.endsWith('.doc')) {
      throw new Error(
        'صيغة Word القديمة (.doc) غير مدعومة مباشرة. يرجى حفظ الملف بصيغة (.docx) أو PDF ثم إعادة رفعه.'
      );
    }
    throw new Error(
      'صيغة الملف غير مدعومة. الصيغ المدعومة هي الصور وملفات PDF و Word (.docx) و TXT.'
    );
  }

  if (file.size === 0) {
    throw new Error('الملف المختار فارغ ولا يحتوي على أي محتوى.');
  }

  if (file.size > SNAP_MAX_DOCUMENT_BYTES) {
    throw new Error('حجم الملف كبير جداً (الحد الأقصى 25 ميجابايت).');
  }

  const id = `snap_doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  if (kind === 'txt') {
    onProgress?.('جاري قراءة الملف النصي...');
    let rawText = '';
    try {
      rawText = await readFileAsUtf8Text(file);
    } catch {
      throw new Error('تعذر قراءة الملف النصي (.txt). تأكد أنه ملف نصي سليم بترميز UTF-8.');
    }

    const extractedText = normalizeExtractedDocumentText(rawText);
    if (!extractedText) {
      throw new Error('الملف النصي (.txt) فارغ ولا يحتوي على أي أسئلة.');
    }

    return {
      id,
      fileName: file.name || 'ملف نصي.txt',
      kind: 'txt',
      fileSizeBytes: file.size,
      extractedText,
      snippet: buildSnapDocumentSnippet(extractedText),
    };
  }

  if (kind === 'docx') {
    onProgress?.('جاري استخراج النص من ملف Word...');
    let rawText = '';
    try {
      const arrayBuffer = await file.arrayBuffer();
      const mammothModule = await import('mammoth');
      const mammothApi =
        (mammothModule as unknown as { default?: typeof mammothModule }).default ||
        mammothModule;
      const result = await mammothApi.extractRawText({ arrayBuffer });
      rawText = result?.value || '';
    } catch {
      throw new Error(
        'تعذر قراءة ملف Word (.docx). تأكد أن الملف سليم وغير تالف وغير محمي بكلمة مرور.'
      );
    }

    const extractedText = normalizeExtractedDocumentText(rawText);
    if (!extractedText) {
      throw new Error(
        'لم يتم العثور على نص قابل للقراءة داخل ملف Word (.docx). إذا كان يحتوي على صور فقط، يُرجى رفعها كصور أو PDF.'
      );
    }

    return {
      id,
      fileName: file.name || 'مستند.docx',
      kind: 'docx',
      fileSizeBytes: file.size,
      extractedText,
      snippet: buildSnapDocumentSnippet(extractedText),
    };
  }

  // kind === 'pdf'
  onProgress?.('جاري قراءة صفحات ملف PDF...');
  let pdfResult;
  try {
    pdfResult = await extractTextFromPdfFile(file, (progress) => {
      onProgress?.(
        `جاري قراءة ملف PDF (صفحة ${progress.currentPage} من ${progress.totalPages})...`
      );
    });
  } catch {
    throw new Error(
      'تعذر فتح ملف PDF. تأكد أن الملف سليم وغير تالف وغير محمي بكلمة مرور.'
    );
  }

  if (!pdfResult.pageCount || pdfResult.pageCount <= 0) {
    throw new Error('ملف الـ PDF فارغ ولا يحتوي على أي صفحات.');
  }

  if (!pdfResult.isLikelyScanned && pdfResult.text.trim().length > 0) {
    const extractedText = normalizeExtractedDocumentText(pdfResult.text);
    return {
      id,
      fileName: file.name || 'ملف.pdf',
      kind: 'pdf',
      fileSizeBytes: file.size,
      pageCount: pdfResult.pageCount,
      isScannedPdf: false,
      extractedText,
      snippet: buildSnapDocumentSnippet(extractedText),
    };
  }

  // Scanned / image-only PDF fallback: render pages to canvas images for the existing image-solving pipeline
  if (pdfResult.pageCount > SNAP_MAX_SCANNED_PDF_PAGES) {
    throw new Error(
      `ملف الـ PDF مصوّر (بدون نص قابل للنسخ) ويحتوي على ${pdfResult.pageCount} صفحة، والحد الأقصى لمعالجة الصفحات المصوّرة دفعة واحدة هو ${SNAP_MAX_SCANNED_PDF_PAGES} صفحات. يُرجى رفع ملف يحتوي على ${SNAP_MAX_SCANNED_PDF_PAGES} صفحات كحد أقصى أو تصوير الصفحات المطلوبة.`
    );
  }

  onProgress?.(
    `الملف مصوّر — جاري تحويل ${pdfResult.pageCount} صفحة إلى صور للتحليل...`
  );
  let renderedPayloads;
  try {
    renderedPayloads = await renderPdfPageRangeToImages(file, {
      startPage: 1,
      endPage: pdfResult.pageCount,
      scale: 1.5,
      onRendered: (pageNum) => {
        onProgress?.(
          `جاري تحويل الصفحة المصوّرة ${pageNum} من ${pdfResult.pageCount}...`
        );
      },
    });
  } catch {
    throw new Error(
      'تعذر تحويل صفحات ملف الـ PDF المصوّر إلى صور. جرّب رفع لقطات شاشة للصفحات بدلاً منه.'
    );
  }

  const renderedImageDataUrls = renderedPayloads
    .map((p) => `data:${p.mimeType || 'image/jpeg'};base64,${p.base64Data}`)
    .filter((url) => isValidSnapImageDataUrl(url));

  if (renderedImageDataUrls.length === 0) {
    throw new Error('تعذر استخراج أي صور صالحة من صفحات ملف الـ PDF.');
  }

  return {
    id,
    fileName: file.name || 'ملف مصور.pdf',
    kind: 'pdf',
    fileSizeBytes: file.size,
    pageCount: pdfResult.pageCount,
    isScannedPdf: true,
    extractedText: '',
    snippet: '',
    renderedImageDataUrls,
  };
}
