import type { SourceItem, SubjectId } from '../types/study.ts';
import {
  EGYPTIAN_ARABIC_SYSTEM_RULE,
  STRICT_ARABIC_SYSTEM_INSTRUCTION,
  isEnglishStemSubject,
  isStrictArabicSubject,
  sanitizePersonaForStrictArabic,
  sanitizeStrictArabicOutput,
} from './studyLogic.ts';
import {
  extractRelevantSourceExcerpts,
  isSafeSourceImageDataUrl,
} from './sourceLookup.ts';

export type SnapSolveMode = 'detailed' | 'socratic';

export type SnapQuestionScope = 'single' | 'multi';

export type SnapDocumentKind = 'pdf' | 'docx' | 'txt';

export type SnapUploadFileKind = 'image' | SnapDocumentKind | 'unsupported';

export const SNAP_MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
export const SNAP_MAX_SCANNED_PDF_PAGES = 8;
export const SNAP_MAX_DOCUMENT_TEXT_CHARS = 60_000;

export interface UploadedSnapImage {
  id: string;
  dataUrl: string;
  label: string;
}

export interface SnapAttachmentSummary {
  fileName: string;
  kind: SnapDocumentKind;
  fileSizeBytes: number;
  pageCount?: number;
  isScannedPdf?: boolean;
}

export interface UploadedSnapDocument extends SnapAttachmentSummary {
  id: string;
  extractedText: string;
  snippet: string;
  renderedImageDataUrls?: string[];
}

export interface ExtractedSnapQuestionsResult {
  questionCount: number;
  extractedText: string;
  questions: string[];
  diagramDescription?: string;
  model?: string;
  provider?: string;
}

export interface SnapSolveMessage {
  id: string;
  role: 'user' | 'model';
  content: string;
  imageDataUrl?: string;
  imageLabel?: string;
  imageDataUrls?: string[];
  imageLabels?: string[];
  attachmentSummary?: SnapAttachmentSummary;
  extractedContext?: string;
  solveMode?: SnapSolveMode;
  questionScope?: SnapQuestionScope;
  createdAt: string;
}

export const SINGLE_QUESTION_CONFLICT_WARNING =
  '⚠️ تم اختيار وضع (سؤال واحد)، لكن الصورة/الملفات تحتوي على أكثر من سؤال. ارفع صورة لسؤال واحد فقط أو اختر وضع (اسئلة / صفحة).';

export const SNAP_QUESTION_SCOPE_META: Record<
  SnapQuestionScope,
  { label: string; shortDesc: string; uploadHint: string }
> = {
  single: {
    label: 'سؤال واحد',
    shortDesc: 'ارفع صورة مقصوصة لسؤال واحد فقط أو ملف أسئلة (PDF / Word / TXT) للحصول على شرح أدق.',
    uploadHint: 'يدعم الصور (سؤال واحد مقصوص) وملفات PDF و Word (.docx) و TXT.',
  },
  multi: {
    label: 'اسئلة / صفحة',
    shortDesc: 'ارفع صفحة كاملة أو عدة صور أو ملف PDF / Word / TXT وسيتم حل كل سؤال مرقماً بالترتيب.',
    uploadHint: 'يدعم الصور (حتى 8 صور) وملفات PDF و Word (.docx) و TXT.',
  },
};

export const SNAP_SOLVE_MODE_META: Record<
  SnapSolveMode,
  { label: string; shortDesc: string; ctaLabel: string }
> = {
  detailed: {
    label: 'الحل الكامل بالتفصيل',
    shortDesc: 'شرح كامل خطوة بخطوة مع القوانين والنتيجة النهائية.',
    ctaLabel: 'حل المسائل بالتفصيل',
  },
  socratic: {
    label: 'ساعدني خطوة بخطوة',
    shortDesc: 'تلميح واحد في كل مرة يخليك تفكر وتحل بإيدك.',
    ctaLabel: 'ابدأ بأول تلميح',
  },
};

export function isValidSnapImageDataUrl(value: unknown): value is string {
  return isSafeSourceImageDataUrl(value);
}

export function detectSnapFileKind(
  fileName: string,
  mimeType = ''
): SnapUploadFileKind {
  const lowerName = (fileName || '').trim().toLowerCase();
  const lowerMime = (mimeType || '').trim().toLowerCase();

  if (
    lowerMime === 'application/pdf' ||
    lowerName.endsWith('.pdf')
  ) {
    return 'pdf';
  }

  if (
    lowerMime ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lowerName.endsWith('.docx')
  ) {
    return 'docx';
  }

  if (
    lowerMime === 'text/plain' ||
    lowerName.endsWith('.txt')
  ) {
    return 'txt';
  }

  if (
    lowerMime.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(lowerName)
  ) {
    return 'image';
  }

  return 'unsupported';
}

export function formatSnapFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function buildSnapDocumentSnippet(
  rawText: string,
  maxLength = 180
): string {
  const cleaned = (rawText || '')
    .replace(/---\s*\[صفحة\s+\d+\]\s*---/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLength - 1)).trim()}…`;
}

export function hasSingleQuestionConflict(params: {
  questionScope?: SnapQuestionScope;
  imageCount?: number;
  detectedQuestionCount?: number | null;
}): boolean {
  const scope = params.questionScope ?? 'single';
  if (scope !== 'single') return false;
  if (typeof params.imageCount === 'number' && params.imageCount > 1) {
    return true;
  }
  if (
    typeof params.detectedQuestionCount === 'number' &&
    params.detectedQuestionCount > 1
  ) {
    return true;
  }
  return false;
}

export function canSubmitSnapSolve(params: {
  imageDataUrl?: string | null;
  images?: Array<string | null | undefined> | null;
  document?: UploadedSnapDocument | null;
  questionText?: string | null;
  isLoading?: boolean;
  questionScope?: SnapQuestionScope;
  detectedQuestionCount?: number | null;
}): boolean {
  if (params.isLoading) return false;

  const validImages = Array.isArray(params.images)
    ? params.images.filter((img): img is string => isValidSnapImageDataUrl(img))
    : params.imageDataUrl && isValidSnapImageDataUrl(params.imageDataUrl)
      ? [params.imageDataUrl]
      : [];

  const doc = params.document ?? null;
  const scannedDocImages =
    doc?.isScannedPdf && Array.isArray(doc.renderedImageDataUrls)
      ? doc.renderedImageDataUrls.filter((img): img is string =>
          isValidSnapImageDataUrl(img)
        )
      : [];

  const effectiveImageCount = validImages.length + scannedDocImages.length;

  if (
    hasSingleQuestionConflict({
      questionScope: params.questionScope,
      imageCount: effectiveImageCount,
      detectedQuestionCount: params.detectedQuestionCount,
    })
  ) {
    return false;
  }

  const hasImage = effectiveImageCount > 0;
  const hasDocumentText = Boolean(doc && doc.extractedText.trim());
  const hasText = Boolean((params.questionText || '').trim());
  return hasImage || hasDocumentText || hasText;
}

export function stripMarkdownForSpeech(markdownText: string): string {
  if (!markdownText || typeof markdownText !== 'string') return '';

  let working = markdownText;

  // 1. Remove mermaid diagram blocks and raw SVG blocks completely
  working = working.replace(/```mermaid[\s\S]*?```/gi, ' يوجد مخطط توضيحي على الشاشة. ');
  working = working.replace(/```(?:svg|xml|html)?\s*\n?\s*<svg\b[\s\S]*?<\/svg>\s*```/gi, ' ');
  working = working.replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ');

  // 2. Replace [[SOURCE_PAGE: id | page | desc]] and [[WEB_IMAGE: query | caption]] with readable Arabic text
  working = working.replace(
    /\[\[?\s*SOURCE_PAGE\s*:\s*[^|\]]+\|\s*(\d+)\s*(?:\|\s*([^\]]+))?\s*\]?\]/gi,
    (_full, page: string, desc?: string) => {
      const cleanDesc = (desc || '').trim();
      return cleanDesc ? ` صفحة ${page}، ${cleanDesc}. ` : ` صفحة ${page}. `;
    }
  );
  working = working.replace(
    /\[\[?\s*WEB_IMAGE\s*:\s*[^|\]]+\|\s*([^\]]+?)\s*\]?\]/gi,
    (_full, caption: string) => ` صورة توضيحية: ${caption.trim()}. `
  );

  // 3. Convert fenced code blocks into spoken body without backticks/language tags
  working = working.replace(/```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)```/g, '$1');
  working = working.replace(/`([^`\r\n]+)`/g, '$1');

  // 4. Clean Markdown links [label](url) -> label
  working = working.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');

  // 5. Clean LaTeX dollar wrappers and common math commands into readable text
  working = working.replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ');
  working = working.replace(/\$([^$\n]+)\$/g, ' $1 ');
  working = working
    .replace(/\\frac\s*\{([^}]*)\}\s*\{([^}]*)\}/g, '$1 على $2')
    .replace(/\\sqrt\s*\{([^}]*)\}/g, 'جذر $1')
    .replace(/\\times/g, ' في ')
    .replace(/\\div/g, ' على ')
    .replace(/\\pm/g, ' موجب أو سالب ')
    .replace(/\\leq/g, ' أصغر من أو يساوي ')
    .replace(/\\geq/g, ' أكبر من أو يساوي ')
    .replace(/\\neq/g, ' لا يساوي ')
    .replace(/\\rightarrow|\\Rightarrow/g, ' يؤدي إلى ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}]/g, ' ');

  // 6. Strip headings, blockquotes, horizontal rules, table pipes, emphasis
  working = working
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*_]{3,}\s*$/gm, ' ')
    .replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*$/gm, ' ')
    .replace(/\|/g, '، ')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,،؛:؟!]|$)/g, '$1$2')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

  return working
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, ' ')
    .replace(/\s+([.,،؛:؟!])/g, '$1')
    .trim();
}

export function buildSnapSolveSystemPrompt(params: {
  basePersona: string;
  subjectId: SubjectId;
  subjectNameAr: string;
  languageSchoolMode: boolean;
  solveMode: SnapSolveMode;
  questionScope?: SnapQuestionScope;
  detectedQuestionCount?: number;
  activeSources: SourceItem[];
  userQuestion: string;
}): {
  systemInstruction: string;
  strictArabic: boolean;
  matchedExcerptsCount: number;
  usedSourcesCount: number;
} {
  const {
    basePersona,
    subjectId,
    subjectNameAr,
    languageSchoolMode,
    solveMode,
    questionScope = 'single',
    detectedQuestionCount,
    activeSources,
    userQuestion,
  } = params;

  const strictArabic = isStrictArabicSubject(subjectNameAr, subjectId);
  const englishStem = !strictArabic && isEnglishStemSubject(subjectId, languageSchoolMode);

  const safePersona = strictArabic
    ? sanitizePersonaForStrictArabic(basePersona)
    : (basePersona || '').trim();

  const lookup = extractRelevantSourceExcerpts({
    activeSources,
    userQuery: userQuestion,
    maxTotalChars: 14000,
    maxImages: 2,
    arabicOnlyLabels: strictArabic,
  });

  const sections: string[] = [];

  if (strictArabic) {
    sections.push(STRICT_ARABIC_SYSTEM_INSTRUCTION);
  } else {
    sections.push(EGYPTIAN_ARABIC_SYSTEM_RULE);
  }

  if (safePersona) {
    sections.push(safePersona);
  }

  sections.push(
    strictArabic
      ? `أنت معلم مصري خبير في حل مسائل وأسئلة مادة (${subjectNameAr}) للصف الأول الثانوي (نظام البكالوريا المصرية) انطلاقاً من الصور أو النص أو الصوت المرسل من الطالب.`
      : `أنت معلم مصري خبير في حل مسائل وأسئلة مادة (${subjectNameAr}) للصف الأول الثانوي (نظام البكالوريا المصرية) انطلاقاً من الصور أو النص أو الصوت المرسل من الطالب.`
  );

  if (englishStem) {
    sections.push(
      'تنبيه مدارس اللغات: الشرح والحوار والخطوات تكون بالعامية المصرية البسيطة، مع كتابة المصطلحات العلمية والرياضية والبرمجية والمعادلات بدقة باللغة الإنجليزية وصيغة LaTeX ($...$ أو $$...$$) كما تظهر في الصورة أو المنهج.'
    );
  }

  if (solveMode === 'detailed') {
    sections.push(
      [
        '### وضع الحل المختار: الحل الكامل بالتفصيل',
        '- اقرأ نص السؤال أو النص المستخرج من الصورة بدقة تامة أولاً، ولو فيها معطيات أو رسم أو معادلة لخص المعطيات بوضوح.',
        '- اشرح الحل كاملاً خطوة بخطوة بالترتيب المنطقي مع ذكر القاعدة أو القانون أو السبب وراء كل خطوة بالعامية المصرية الواضحة.',
        '- في النهاية اكتب خلاصة واضحة فيها الإجابة النهائية وطريقة سريعة للتحقق من الحل.',
        strictArabic
          ? '- التزم تماماً باللغة العربية الخالصة وصفر كلمات إنجليزية أو حروف لاتينية في أي خطوة أو عنوان.'
          : '- استخدم تنسيق المعادلات الرياضية الواضح ($...$ أو $$...$$) عند وجود معادلات أو كسور.',
      ].join('\n')
    );
  } else {
    sections.push(
      [
        '### وضع الحل المختار: ساعدني خطوة بخطوة (المعلم السقراطي)',
        '- **ممنوع تماماً** كشف الحل النهائي أو حل المسألة كاملة في رسالة واحدة!',
        '- في كل رد، قدّم **تلميحاً واحداً فقط (1) مركّزاً** بالعامية المصرية يوجّه الطالب للخطوة التالية مباشرة، ثم اسأله سؤالاً قصيراً يشجعه يجرّب يحل الخطوة دي بنفسه.',
        '- لو الطالب بعت إجابة صح أو محاولة قريبة في المتابعة، شجّعه وصحّح أي غلطة بسيطة، ثم قدّم التلميح الواحد للخطوة اللي بعدها فقط.',
        '- لو الطالب قالك «مش عارف» أو طلب توضيح، بسّط نفس الخطوة أكتر بمثال صغير من غير ما تحرق باقي الحل، لحد ما توصلوا للنتيجة النهائية سوا.',
        strictArabic
          ? '- التزم تماماً باللغة العربية الخالصة وصفر كلمات إنجليزية أو حروف لاتينية.'
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    );
  }

  const isMultiQuestionMode =
    questionScope === 'multi' ||
    (typeof detectedQuestionCount === 'number' && detectedQuestionCount > 1);

  if (isMultiQuestionMode) {
    const countLabel =
      typeof detectedQuestionCount === 'number' && detectedQuestionCount > 1
        ? ` (تم رصد ${detectedQuestionCount} أسئلة في الصفحة/الصور)`
        : '';
    if (solveMode === 'detailed') {
      sections.push(
        [
          `### تعليمات وضع (اسئلة / صفحة)${countLabel}:`,
          '- يجب حل **جميع الأسئلة** الموجودة في النص المستخرج بالكامل دون اختصار أو تجاهل أو دمج أي سؤال.',
          '- نسّق الإجابة بوضوح شديد سؤالاً بسؤال باستخدام العناوين المرقمة التالية بالضبط:',
          '  `### السؤال 1` ثم الحل المفصل والإجابة النهائية، يليه `### السؤال 2` ثم الحل المفصل والإجابة النهائية، وهكذا حتى آخر سؤال في الصفحة.',
          '- احرص على أن يكون شرح كل سؤال مرتباً ومكتملاً دون بتر أي خطوة.',
        ].join('\n')
      );
    } else {
      sections.push(
        [
          `### تعليمات وضع (اسئلة / صفحة)${countLabel}:`,
          '- رتّب التوجيه سؤالاً بسؤال بدءاً من `### السؤال 1` بتلميح واحد مركّز، ولا تنتقل إلى `### السؤال 2` إلا بعد ما يشارك الطالب إجابته أو يطلب الانتقال للسؤال التالي.',
        ].join('\n')
      );
    }
  }

  if (lookup.excerptsText) {
    const cleanExcerpts = strictArabic
      ? sanitizeStrictArabicOutput(lookup.excerptsText)
      : lookup.excerptsText;
    sections.push(
      [
        '### مقتطفات ذات صلة من مصادر المنهج النشطة للطالب:',
        'اعتمد على القواعد والتعريفات والمنهجية الواردة في المصادر التالية إن كانت مرتبطة بالسؤال:',
        cleanExcerpts,
      ].join('\n')
    );
  }

  return {
    systemInstruction: sections.join('\n\n'),
    strictArabic,
    matchedExcerptsCount: lookup.matchedCount,
    usedSourcesCount: activeSources.length,
  };
}

/**
 * Browser-only helper that converts a pasted/dropped/captured image file or Blob
 * into a compressed JPEG/PNG data URL accepted by OpenRouter and Gemini vision endpoints.
 */
export async function normalizeQuestionImageFile(file: Blob): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('معالجة الصور متاحة داخل المتصفح فقط.');
  }

  if (!file || (file.type && !file.type.startsWith('image/'))) {
    throw new Error('يرجى اختيار ملف صورة صالح (PNG, JPG, WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('تعذر قراءة الصورة المختارة. جرّب صورة أخرى.'));
      image.src = objectUrl;
    });

    const maxDim = 1400;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error('أبعاد الصورة غير صالحة.');
    }

    if (width > maxDim || height > maxDim) {
      const ratio = Math.min(maxDim / width, maxDim / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('تعذر تهيئة أداة معالجة الصورة في المتصفح.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    if (dataUrl.length > 2_000_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    }

    canvas.width = 0;
    canvas.height = 0;

    if (!isValidSnapImageDataUrl(dataUrl)) {
      throw new Error('تعذر تحويل الصورة إلى صيغة آمنة صالحة للإرسال.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
