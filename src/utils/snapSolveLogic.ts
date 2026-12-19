import type { SourceItem, SubjectId } from '../types/study.ts';
import {
  EGYPTIAN_ARABIC_SYSTEM_RULE,
  STRICT_ARABIC_SYSTEM_INSTRUCTION,
  isEnglishStemSubject,
  isStrictArabicSubject,
  sanitizePersonaForStrictArabic,
  sanitizeStrictArabicOutput,
} from './studyLogic.ts';
import { buildStudentNamePersonalizationRule } from './authLogic.ts';
import {
  extractRelevantSourceExcerpts,
  extractSearchKeywords,
  isBareUrlOnlySourceContent,
  isSafeSourceImageDataUrl,
  normalizeSearchText,
  sanitizeWebSourceContent,
  splitSourceIntoBookPages,
} from './sourceLookup.ts';

export type SnapSolveMode = 'steps' | 'fast' | 'model_answer';

export const SNAP_SOLVE_MODE_ORDER: readonly SnapSolveMode[] = [
  'steps',
  'fast',
  'model_answer',
] as const;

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
  visualCues?: string;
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
  isIncomplete?: boolean;
  missingQuestionNumbers?: number[];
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
  {
    label: string;
    shortDesc: string;
    ctaLabel: string;
    badgeLabel: string;
    maxTokens: number;
  }
> = {
  steps: {
    label: 'حل بالخطوات',
    shortDesc: 'شرح واضح ومرتب خطوة بخطوة لكل مسألة حتى الوصول للنتيجة النهائية.',
    ctaLabel: 'حل بالخطوات',
    badgeLabel: 'حل بالخطوات',
    maxTokens: 4096,
  },
  fast: {
    label: 'حل بسرعه',
    shortDesc: 'الإجابة النهائية المختصرة مباشرة في سطور قليلة بدون خطوات مطولة.',
    ctaLabel: 'حل بسرعه',
    badgeLabel: 'حل سريع ومختصر',
    maxTokens: 1200,
  },
  model_answer: {
    label: 'حل نموذجي',
    shortDesc:
      'أفضل وأشمل إجابة نموذجية متكاملة بجميع القوانين والتفاصيل مهما كان السؤال طويلاً أو معقداً.',
    ctaLabel: 'حل نموذجي',
    badgeLabel: 'إجابة نموذجية كاملة',
    maxTokens: 8192,
  },
};

export const SNAP_CURRICULUM_EXCERPTS_MAX_CHARS = 6000;

export const SNAP_MINISTRY_CURRICULUM_RULE =
  'الالتزام التام بمنهج وزارة التربية والتعليم المصرية والمصادر المرفوعة للمادة — لا تعتمد على التخمين العام إذا تعارض مع نص كتاب الوزارة.';

export const SNAP_QUESTION_WORDING_VERIFICATION_RULE =
  'انتبه بدقة للألفاظ المفتاحية في السؤال (مثل: لأول مرة، أول ظهور، أول معركة، أقدم، ترتب على، دلل، أوجه الشبه) وقارن كل اختيار من الاختيارات الأربعة قبل اختيار الإجابة الصحيحة.';

export const SNAP_FIRST_APPEARANCE_VS_PEAK_RULE =
  'قاعدة التمييز الدقيق بين «أول ظهور / بداية» وبين «أول معركة / ذروة»: في منهج التاريخ المصري (أولى ثانوي)، يجب التفريق بدقة بين أول ظهور للأسطول البحري في مصر الفرعونية (عصر الدولة القديمة / بناة الأهرام في عهد الملك سنفرو الذي أرسل أسطولاً من 40 سفينة لجلب خشب الأرز من فينيقيا) وبين أول معركة بحرية (عصر الدولة الحديثة / المجد الحربي في عهد رمسيس الثالث ضد شعوب البحر)، وكذلك التفريق الدقيق بين البداية والذروة في باقي موضوعات التاريخ والفلسفة واللغة العربية والعلوم.';

export const SNAP_CHRONOLOGICAL_COMPARISON_RULE =
  'قاعدة المقارنة الزمنية والمنهجية الصامتة للاختيارات: قبل كتابة الإجابة (حتى في وضع «حل بسرعه»)، راجع ذهنياً وبصمت جميع الاختيارات الأربعة ورتّبها زمنياً وفق كتاب وزارة التربية والتعليم المصرية، وتحقق من أقدم حدث أو أدق نص منهجي يطابق صيغة السؤال، ولا تفترض أن أي اختيار مظلّل أو محاط بدائرة في ورقة الطالب صحيح قبل التحقق المنهجي، ثم اكتب الإجابة النهائية والتعليل بدقة.';

export function getSnapSolveMaxTokens(solveMode: SnapSolveMode): number {
  return SNAP_SOLVE_MODE_META[solveMode]?.maxTokens ?? 4096;
}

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

const SNAP_QUERY_BOILERPLATE_WORDS = new Set([
  'السوال',
  'السؤال',
  'سوال',
  'سؤال',
  'الاسئله',
  'اسئله',
  'اختر',
  'الاجابه',
  'اجابه',
  'الصحيحه',
  'صحيحه',
  'مما',
  'ياتي',
  'يلي',
  'بين',
  'القوسين',
  'الاختيارات',
  'التالي',
  'التاليه',
  'الصوره',
  'الصور',
  'الملف',
  'المرفق',
  'بالتفصيل',
  'خطوه',
  'بخطوه',
  'حل',
  'اشرح',
  'وضح',
  'اكتب',
  'اعطني',
  'النص',
  'المستخرج',
  'المساله',
  'المسائل',
]);

function trimCleanLines(text: string, maxChars: number): string {
  const clean = (text || '').trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const lastNewline = slice.lastIndexOf('\n');
  if (lastNewline > maxChars * 0.55) {
    return slice.slice(0, lastNewline).trim();
  }
  const lastSpace = slice.lastIndexOf(' ');
  if (lastSpace > maxChars * 0.7) {
    return slice.slice(0, lastSpace).trim();
  }
  return slice.trim();
}

const SNAP_CURRICULUM_SYNONYM_GROUPS: ReadonlyArray<{
  triggers: readonly string[];
  expansions: readonly string[];
}> = [
  // Egyptian History: Naval fleets & eras (1st Secondary Ministry of Education curriculum)
  {
    triggers: ['اساطيل', 'اسطول', 'بحريه', 'بحري', 'سفينه', 'سفن'],
    expansions: [
      'سنفرو',
      'فينيقيا',
      'الارز',
      'سفينه',
      'اسطول',
      'بناه الاهرام',
      'الدوله القديمه',
      'شعوب البحر',
      'رمسيس الثالث',
      'معركه بحريه',
    ],
  },
  {
    triggers: ['بناه الاهرام', 'الاهرام', 'الدوله القديمه', 'سنفرو'],
    expansions: ['الدوله القديمه', 'بناه الاهرام', 'سنفرو', 'الاسره الرابعه', 'فينيقيا', 'سفينه', 'الارز'],
  },
  {
    triggers: ['المجد الحربي', 'الدوله الحديثه', 'رمسيس', 'تحتمس', 'احمس'],
    expansions: ['الدوله الحديثه', 'المجد الحربي', 'رمسيس الثالث', 'شعوب البحر', 'تحتمس', 'مجدو', 'احمس', 'الهكسوس'],
  },
  {
    triggers: ['الرخاء الاقتصادي', 'الدوله الوسطي', 'سنوسرت', 'امنمحات'],
    expansions: ['الدوله الوسطي', 'الرخاء الاقتصادي', 'سيزوستريس', 'اللاهون', 'سنوسرت', 'امنمحات'],
  },
  {
    triggers: ['الوحده التاريخيه', 'العتيق', 'مينا', 'نعرمر'],
    expansions: ['العصر العتيق', 'الوحده التاريخيه', 'مينا', 'نعرمر', 'منف', 'الاسره الاولي'],
  },
  // Philosophy & Logic
  {
    triggers: ['فلسفي', 'الفلسفي', 'الموقف الفلسفي'],
    expansions: ['الدهشه', 'التساؤل', 'التامل', 'الاستقلال', 'الدقه المنطقيه', 'التبصر', 'البصيره'],
  },
  {
    triggers: ['علمي', 'العلمي', 'الاسلوب العلمي'],
    expansions: ['الملاحظه', 'التجربه', 'القوانين العلميه', 'العلل القريبه', 'الاستقراء'],
  },
  {
    triggers: ['خرافي', 'الخرافي'],
    expansions: ['اسباب غير صحيحه', 'الغيبيات', 'السحر', 'الاسلوب الخرافي'],
  },
  {
    triggers: ['ابداعي', 'الابداعي'],
    expansions: ['الجده', 'الاصاله', 'المرونه', 'الطلاقه', 'الابداع'],
  },
  // Arabic Grammar & Rhetoric
  {
    triggers: ['اسم الفاعل', 'الفاعل'],
    expansions: ['المبني للمعلوم', 'اعمال اسم الفاعل', 'فاعل', 'مفعول به'],
  },
  {
    triggers: ['اسم المفعول', 'المفعول'],
    expansions: ['المبني للمجهول', 'نائب فاعل', 'اعمال اسم المفعول'],
  },
  {
    triggers: ['المجاز المرسل', 'المجاز'],
    expansions: ['الجزئيه', 'الكليه', 'السببيه', 'المسببيه', 'المحليه', 'الحاليه', 'الاعتبار'],
  },
];

function stripArabicDefinitePrefix(token: string): string {
  if (token.length >= 5 && token.startsWith('ال')) {
    return token.slice(2);
  }
  if (token.length >= 6 && (token.startsWith('وال') || token.startsWith('بال') || token.startsWith('كال') || token.startsWith('فال'))) {
    return token.slice(3);
  }
  if (token.length >= 5 && token.startsWith('لل')) {
    return token.slice(2);
  }
  return token;
}

function tokenizeSnapQueryText(text: string): string[] {
  const base = extractSearchKeywords(text || '').filter(
    (kw) => kw.length >= 2 && !SNAP_QUERY_BOILERPLATE_WORDS.has(kw)
  );
  const out = new Set<string>();
  for (const kw of base) {
    if (kw.length >= 3) {
      out.add(kw);
    }
    const stripped = stripArabicDefinitePrefix(kw);
    if (stripped.length >= 3 && !SNAP_QUERY_BOILERPLATE_WORDS.has(stripped)) {
      out.add(stripped);
    }
  }
  return Array.from(out);
}

function expandCurriculumSynonyms(normalizedText: string, tokens: string[]): string[] {
  const expanded = new Set<string>();
  const tokenSet = new Set(tokens);
  for (const group of SNAP_CURRICULUM_SYNONYM_GROUPS) {
    const matched = group.triggers.some((trigger) => {
      const normTrigger = normalizeSearchText(trigger);
      return (
        (normTrigger && normalizedText.includes(normTrigger)) ||
        tokenSet.has(normTrigger)
      );
    });
    if (matched) {
      for (const term of group.expansions) {
        const normExp = normalizeSearchText(term);
        if (normExp && normExp.length >= 3) {
          expanded.add(normExp);
          const stripped = stripArabicDefinitePrefix(normExp);
          if (stripped.length >= 3) {
            expanded.add(stripped);
          }
        }
      }
    }
  }
  return Array.from(expanded);
}

export interface SnapQuestionSegments {
  stem: string;
  options: string[];
}

/**
 * Splits a question prompt into its stem and all multiple-choice options
 * (supporting Arabic أ/ب/ج/د, English A/B/C/D, and inline/multi-line layouts).
 */
export function extractSnapQuestionSegments(queryText: string): SnapQuestionSegments {
  const raw = (queryText || '').replace(/\r\n/g, '\n').trim();
  if (!raw) {
    return { stem: '', options: [] };
  }

  // Match option markers like: (أ), أ), أ-, أ., (ب), ب), (A), A), A., etc.
  const markerRegex =
    /(?:^|[\n\s،؛|])(?:\(\s*([أاآبجدهـABCD])\s*\)|([أآبجدهـABCD])\s*[)\-–—.:])(?=\s*\S)/gm;

  const matches: Array<{ index: number; endIndex: number; label: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = markerRegex.exec(raw)) !== null) {
    const label = (m[1] || m[2] || '').trim();
    if (!label) continue;
    matches.push({
      index: m.index,
      endIndex: m.index + m[0].length,
      label,
    });
  }

  if (matches.length < 2) {
    return { stem: raw, options: [] };
  }

  const stem = raw.slice(0, matches[0].index).trim();
  const options: string[] = [];

  for (let i = 0; i < matches.length; i += 1) {
    const start = matches[i].endIndex;
    const end = i + 1 < matches.length ? matches[i + 1].index : raw.length;
    const optionBody = raw
      .slice(start, end)
      .split(/\n{2,}|---\s*السؤال|\n\s*(?:السؤال|سؤال|وصف الرسم|ملاحظات بصرية)/)[0]
      .replace(/^[\s\-–—:.)]+|[\s،؛.]+$/g, '')
      .trim();
    if (optionBody.length >= 2) {
      options.push(optionBody.slice(0, 220));
    }
  }

  return {
    stem: stem || raw,
    options: options.slice(0, 16),
  };
}

export function extractSnapSolveCurriculumChunks(params: {
  activeSources: SourceItem[];
  queryText: string;
  maxTotalChars?: number;
  arabicOnlyLabels?: boolean;
}): {
  excerptsText: string;
  matchedCount: number;
} {
  const {
    activeSources,
    queryText,
    maxTotalChars = SNAP_CURRICULUM_EXCERPTS_MAX_CHARS,
    arabicOnlyLabels = false,
  } = params;

  if (!Array.isArray(activeSources) || activeSources.length === 0) {
    return { excerptsText: '', matchedCount: 0 };
  }

  const usableSources = activeSources.filter((src) => {
    const raw = (src.content || '').trim();
    if (!raw) return false;
    if (src.type === 'video_link' && isBareUrlOnlySourceContent(raw)) return false;
    return true;
  });

  if (usableSources.length === 0) {
    return { excerptsText: '', matchedCount: 0 };
  }

  const segments = extractSnapQuestionSegments(queryText || '');
  const normStem = normalizeSearchText(segments.stem);
  const stemTokens = tokenizeSnapQueryText(segments.stem).slice(0, 40);
  const stemSynonyms = expandCurriculumSynonyms(normStem, stemTokens);

  const optionProfiles = segments.options.map((optText) => {
    const normOpt = normalizeSearchText(optText);
    const tokens = tokenizeSnapQueryText(optText).slice(0, 18);
    const synonyms = expandCurriculumSynonyms(normOpt, tokens);
    return {
      raw: optText,
      phrase: normOpt.length >= 4 ? normOpt : '',
      tokens,
      synonyms,
    };
  });

  const allCombinedTokens = Array.from(
    new Set<string>([
      ...stemTokens,
      ...stemSynonyms,
      ...optionProfiles.flatMap((o) => [...o.tokens, ...o.synonyms]),
    ])
  ).slice(0, 120);

  if (allCombinedTokens.length === 0) {
    const fallback = extractRelevantSourceExcerpts({
      activeSources: usableSources,
      userQuery: queryText,
      maxTotalChars,
      maxImages: 0,
      arabicOnlyLabels,
    });
    const capped = trimCleanLines(fallback.excerptsText, maxTotalChars);
    return {
      excerptsText: capped,
      matchedCount: capped ? Math.max(1, fallback.matchedCount) : 0,
    };
  }

  interface ScoredChunk {
    sourceTitle: string;
    sourceType: SourceItem['type'];
    pageLabel: string;
    text: string;
    score: number;
    stemScore: number;
    optionScores: number[];
    distinctHits: number;
    sourceIdx: number;
    orderKey: number;
  }

  const allCandidates: ScoredChunk[] = [];
  const CHUNK_SIZE = 760;
  const CHUNK_STEP = 560;

  for (let sIdx = 0; sIdx < usableSources.length; sIdx += 1) {
    const src = usableSources[sIdx];
    const cleanBody =
      src.type === 'web_article'
        ? sanitizeWebSourceContent(src.content || '')
        : (src.content || '').trim();
    if (!cleanBody) continue;

    const ministryBonus = src.type === 'ministry_book' ? 1.25 : 1;
    const pages = splitSourceIntoBookPages(cleanBody);
    const hasExplicitPages = pages.filter((p) => p.pageNumber !== null).length >= 2;

    const rawSegments: Array<{ text: string; pageLabel: string; orderKey: number }> = [];
    if (hasExplicitPages) {
      for (const page of pages) {
        const body = page.bodyText.trim();
        if (!body) continue;
        if (body.length <= CHUNK_SIZE + 260) {
          rawSegments.push({
            text: body,
            pageLabel: page.pageLabel,
            orderKey: page.index * 100,
          });
        } else {
          let partIdx = 0;
          for (let pos = 0; pos < body.length; pos += CHUNK_STEP) {
            const slice = body.slice(pos, Math.min(body.length, pos + CHUNK_SIZE)).trim();
            if (slice.length >= 40) {
              rawSegments.push({
                text: slice,
                pageLabel: page.pageLabel,
                orderKey: page.index * 100 + partIdx,
              });
              partIdx += 1;
            }
            if (pos + CHUNK_SIZE >= body.length) break;
          }
        }
      }
    } else if (cleanBody.length <= CHUNK_SIZE + 300) {
      rawSegments.push({ text: cleanBody, pageLabel: '', orderKey: 0 });
    } else {
      let partIdx = 0;
      for (let pos = 0; pos < cleanBody.length; pos += CHUNK_STEP) {
        const slice = cleanBody
          .slice(pos, Math.min(cleanBody.length, pos + CHUNK_SIZE))
          .trim();
        if (slice.length >= 40) {
          rawSegments.push({ text: slice, pageLabel: '', orderKey: partIdx });
          partIdx += 1;
        }
        if (pos + CHUNK_SIZE >= cleanBody.length) break;
      }
    }

    for (const seg of rawSegments) {
      const normSeg = normalizeSearchText(seg.text);
      if (!normSeg) continue;

      const isToc = /\.{3,}\s*\d+/.test(seg.text);
      const multiplier = ministryBonus * (isToc ? 0.35 : 1);

      let stemScore = 0;
      let distinctHits = 0;

      for (const kw of stemTokens) {
        if (normSeg.includes(kw)) {
          distinctHits += 1;
          stemScore += kw.length >= 6 ? 7 : 5;
        }
      }
      for (const syn of stemSynonyms) {
        if (normSeg.includes(syn)) {
          distinctHits += 1;
          stemScore += syn.includes(' ') ? 8 : 5;
        }
      }

      const optionScores: number[] = optionProfiles.map((opt) => {
        let optScore = 0;
        if (opt.phrase && normSeg.includes(opt.phrase)) {
          optScore += 18;
          distinctHits += 2;
        }
        for (const kw of opt.tokens) {
          if (normSeg.includes(kw)) {
            optScore += kw.length >= 6 ? 7 : 5;
            distinctHits += 1;
          }
        }
        for (const syn of opt.synonyms) {
          if (normSeg.includes(syn)) {
            optScore += syn.includes(' ') ? 8 : 4;
            distinctHits += 1;
          }
        }
        return optScore * multiplier;
      });

      const scaledStemScore = stemScore * multiplier;
      const bestOptionScore = optionScores.length > 0 ? Math.max(...optionScores) : 0;
      const sumOptionScore = optionScores.reduce((acc, v) => acc + v, 0);

      if (distinctHits > 0) {
        const finalScore =
          scaledStemScore +
          bestOptionScore +
          sumOptionScore * 0.35 +
          distinctHits * 2 * multiplier;
        allCandidates.push({
          sourceTitle: src.title,
          sourceType: src.type,
          pageLabel: seg.pageLabel,
          text: seg.text,
          score: finalScore,
          stemScore: scaledStemScore,
          optionScores,
          distinctHits,
          sourceIdx: sIdx,
          orderKey: seg.orderKey,
        });
      }
    }
  }

  if (allCandidates.length === 0) {
    const fallback = extractRelevantSourceExcerpts({
      activeSources: usableSources,
      userQuery: queryText,
      maxTotalChars,
      maxImages: 0,
      arabicOnlyLabels,
    });
    const capped = trimCleanLines(fallback.excerptsText, maxTotalChars);
    return {
      excerptsText: capped,
      matchedCount: capped ? Math.max(1, fallback.matchedCount) : 0,
    };
  }

  const selected: ScoredChunk[] = [];
  let usedChars = 0;
  const maxChunks = 10;

  const isNearDuplicateOfSelected = (cand: ScoredChunk): boolean =>
    selected.some(
      (s) =>
        s.sourceIdx === cand.sourceIdx &&
        Math.abs(s.orderKey - cand.orderKey) <= 1 &&
        s.pageLabel === cand.pageLabel
    );

  const tryAddCandidate = (cand: ScoredChunk, perChunkCap = 900): boolean => {
    if (selected.length >= maxChunks) return false;
    if (isNearDuplicateOfSelected(cand)) return false;

    const sourceKindLabel =
      cand.sourceType === 'ministry_book'
        ? 'كتاب الوزارة'
        : cand.sourceType === 'summary_sheet'
          ? 'ملزمة'
          : 'مصدر منهج';
    const header = cand.pageLabel
      ? `[${cand.sourceTitle} (${sourceKindLabel}) · ${cand.pageLabel}]`
      : `[${cand.sourceTitle} (${sourceKindLabel})]`;
    const remaining = maxTotalChars - usedChars - header.length - 6;
    if (remaining < 160) return false;

    const body = trimCleanLines(cand.text, Math.min(perChunkCap, remaining));
    if (!body) return false;

    selected.push({ ...cand, text: `${header}\n${body}` });
    usedChars += header.length + body.length + 4;
    return true;
  };

  // Phase A: Guarantee coverage for EVERY multiple-choice option across all active sources
  if (optionProfiles.length > 0) {
    const perOptionCap = Math.max(
      480,
      Math.min(900, Math.floor((maxTotalChars * 0.78) / Math.max(1, optionProfiles.length)))
    );
    for (let optIdx = 0; optIdx < optionProfiles.length; optIdx += 1) {
      const rankedForOption = allCandidates
        .filter((cand) => (cand.optionScores[optIdx] || 0) > 0)
        .sort(
          (a, b) =>
            b.optionScores[optIdx] +
              b.stemScore * 0.65 -
              (a.optionScores[optIdx] + a.stemScore * 0.65) ||
            b.score - a.score
        );
      for (const cand of rankedForOption) {
        if (tryAddCandidate(cand, perOptionCap)) {
          break;
        }
      }
    }
  }

  // Phase B: Fill remaining budget up to 6,000 chars with highest-scoring stem & cross-option chunks
  const overallRanked = [...allCandidates].sort(
    (a, b) => b.score - a.score || b.distinctHits - a.distinctHits
  );
  for (const cand of overallRanked) {
    if (selected.length >= maxChunks) break;
    if (maxTotalChars - usedChars < 200) break;
    tryAddCandidate(cand, 900);
  }

  // Restore natural reading order per source
  selected.sort((a, b) => a.sourceIdx - b.sourceIdx || a.orderKey - b.orderKey);

  const combined = trimCleanLines(
    selected.map((s) => s.text).join('\n\n'),
    maxTotalChars
  );

  return {
    excerptsText: combined,
    matchedCount: selected.length,
  };
}

function toAsciiDigitsLocal(input: string): string {
  return (input || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function inferExpectedQuestionCount(
  extractedText: string,
  explicitCount?: number
): number | undefined {
  if (typeof explicitCount === 'number' && Number.isFinite(explicitCount) && explicitCount > 0) {
    return Math.floor(explicitCount);
  }
  const clean = toAsciiDigitsLocal(extractedText || '');
  if (!clean.trim()) return undefined;

  const foundNumbers = new Set<number>();
  const patterns = [
    /(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*\*)?\s*(?:السؤال|سؤال|س)\s*[:#-]?\s*(\d{1,2})\b/gm,
    /(?:^|\n)\s*(?:\*\*)?\s*(\d{1,2})\s*[.)\-–—]\s+\S/gm,
  ];
  for (const regex of patterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(clean)) !== null) {
      const n = Number.parseInt(match[1], 10);
      if (Number.isFinite(n) && n >= 1 && n <= 40) {
        foundNumbers.add(n);
      }
    }
  }
  return foundNumbers.size > 1 ? foundNumbers.size : undefined;
}

export interface SnapSolveCompletenessCheck {
  isComplete: boolean;
  reasons: string[];
  coveredQuestionCount: number;
  expectedQuestionCount: number;
  missingQuestionNumbers: number[];
}

export function verifySnapSolveCompleteness(params: {
  text: string;
  expectedQuestionCount?: number;
  finishReason?: string;
}): SnapSolveCompletenessCheck {
  const raw = (params.text || '').trim();
  const expected =
    typeof params.expectedQuestionCount === 'number' &&
    Number.isFinite(params.expectedQuestionCount) &&
    params.expectedQuestionCount > 0
      ? Math.floor(params.expectedQuestionCount)
      : 1;
  const reasons: string[] = [];

  if (!raw) {
    return {
      isComplete: false,
      reasons: ['empty_response'],
      coveredQuestionCount: 0,
      expectedQuestionCount: expected,
      missingQuestionNumbers:
        expected > 1 ? Array.from({ length: expected }, (_, i) => i + 1) : [],
    };
  }

  const normalizedReason = (params.finishReason || '').trim().toLowerCase();
  if (normalizedReason === 'length' || normalizedReason === 'max_tokens') {
    reasons.push('max_tokens');
  }

  // Check unclosed markdown code fence or unclosed display LaTeX block
  const fenceMatches = raw.match(/```/g);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    reasons.push('unclosed_code_fence');
  }
  const displayMathMatches = raw.match(/\$\$/g);
  if (displayMathMatches && displayMathMatches.length % 2 === 1) {
    reasons.push('unclosed_math_block');
  }

  // Check abrupt mid-sentence cutoff (ending on dangling colon, comma, open paren, math op, or Arabic connector)
  if (raw.length >= 60) {
    const tail = raw.slice(-40).trim();
    const endsWithDanglingPunctuation = /[:،,(\[«=+\-×÷/\\]$/.test(tail);
    const endsWithDanglingWord =
      /(?:^|\s)(?:و|أو|او|في|من|إلى|الى|على|علي|عن|أن|ان|لأن|لان|حيث|مثل|بسبب|نتيجة|وهو|وهي|التي|الذي|بين|عند|فإن|فان|إذن|اذن|وبالتالي|لذلك|كما|ثم|بعد|قبل)$/u.test(
        tail
      );
    if (endsWithDanglingPunctuation || endsWithDanglingWord) {
      reasons.push('mid_sentence_cutoff');
    }
  }

  // Verify coverage of ALL extracted questions when expected > 1
  let coveredQuestionCount = 1;
  const missingQuestionNumbers: number[] = [];

  if (expected > 1) {
    const asciiText = toAsciiDigitsLocal(raw);
    const answeredNumbers = new Set<number>();

    const headingRegex =
      /(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?\s*(?:السؤال|سؤال|المسألة|مسألة|س)\s*(?:رقم\s*)?[:#-]?\s*(\d{1,2})\b/gm;
    let m: RegExpExecArray | null;
    while ((m = headingRegex.exec(asciiText)) !== null) {
      const n = Number.parseInt(m[1], 10);
      if (n >= 1 && n <= expected) answeredNumbers.add(n);
    }

    if (answeredNumbers.size < expected) {
      const numberedItemRegex = /(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?\s*(\d{1,2})\s*[.)\-–—:]\s+\S/gm;
      while ((m = numberedItemRegex.exec(asciiText)) !== null) {
        const n = Number.parseInt(m[1], 10);
        if (n >= 1 && n <= expected) answeredNumbers.add(n);
      }
    }

    const arabicOrdinals: Array<[RegExp, number]> = [
      [/السؤال\s+(?:الأول|الاول)/, 1],
      [/السؤال\s+الثاني/, 2],
      [/السؤال\s+الثالث/, 3],
      [/السؤال\s+الرابع/, 4],
      [/السؤال\s+الخامس/, 5],
      [/السؤال\s+السادس/, 6],
      [/السؤال\s+السابع/, 7],
      [/السؤال\s+الثامن/, 8],
    ];
    for (const [re, idx] of arabicOrdinals) {
      if (idx <= expected && re.test(raw)) {
        answeredNumbers.add(idx);
      }
    }

    coveredQuestionCount = answeredNumbers.size;
    for (let q = 1; q <= expected; q += 1) {
      if (!answeredNumbers.has(q)) {
        missingQuestionNumbers.push(q);
      }
    }

    if (missingQuestionNumbers.length > 0) {
      reasons.push('missing_questions');
    }
  }

  return {
    isComplete: reasons.length === 0,
    reasons,
    coveredQuestionCount,
    expectedQuestionCount: expected,
    missingQuestionNumbers,
  };
}

export function buildSnapSolveSystemPrompt(params: {
  basePersona: string;
  subjectId: SubjectId;
  subjectNameAr: string;
  isStrictArabicFlag?: boolean;
  languageSchoolMode: boolean;
  solveMode: SnapSolveMode;
  questionScope?: SnapQuestionScope;
  detectedQuestionCount?: number;
  activeSources: SourceItem[];
  userQuestion: string;
  researchBrief?: string;
  studentName?: string;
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
    isStrictArabicFlag,
    languageSchoolMode,
    solveMode,
    questionScope = 'single',
    detectedQuestionCount,
    activeSources,
    userQuestion,
    researchBrief,
    studentName,
  } = params;

  const strictArabic = isStrictArabicSubject(subjectNameAr, subjectId, isStrictArabicFlag);
  const englishStem = !strictArabic && isEnglishStemSubject(subjectId, languageSchoolMode);

  const safePersona = strictArabic
    ? sanitizePersonaForStrictArabic(basePersona)
    : (basePersona || '').trim();

  const trimmedResearchBrief = (researchBrief || '').trim();
  const lookup = trimmedResearchBrief
    ? { excerptsText: '', matchedCount: activeSources.length > 0 ? activeSources.length : 1 }
    : extractSnapSolveCurriculumChunks({
        activeSources,
        queryText: userQuestion,
        maxTotalChars: SNAP_CURRICULUM_EXCERPTS_MAX_CHARS,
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

  const studentNameNote = buildStudentNamePersonalizationRule(studentName, strictArabic);
  if (studentNameNote) {
    sections.push(studentNameNote);
  }

  sections.push(
    `أنت معلم مصري خبير في حل مسائل وأسئلة مادة (${subjectNameAr}) للصف الأول الثانوي (نظام البكالوريا المصرية) انطلاقاً من الصور أو النص أو الصوت المرسل من الطالب.`
  );

  // Mandatory Egyptian Ministry of Education curriculum accuracy & silent chronological verification
  sections.push(
    [
      '### قواعد الدقة المنهجية والمقارنة الزمنية الصامتة (إلزامي في كل الأوضاع):',
      `- ${SNAP_MINISTRY_CURRICULUM_RULE}`,
      `- ${SNAP_QUESTION_WORDING_VERIFICATION_RULE}`,
      `- ${SNAP_FIRST_APPEARANCE_VS_PEAK_RULE}`,
      `- ${SNAP_CHRONOLOGICAL_COMPARISON_RULE}`,
      '- تأكد من استكمال الإجابة حتى نهايتها بالكامل دون بتر أي جملة أو خطوة أو سؤال.',
    ].join('\n')
  );

  if (englishStem) {
    sections.push(
      'تنبيه مدارس اللغات: الشرح والحوار والخطوات تكون بالعامية المصرية البسيطة، مع كتابة المصطلحات العلمية والرياضية والبرمجية والمعادلات بدقة باللغة الإنجليزية وصيغة LaTeX ($...$ أو $$...$$) كما تظهر في الصورة أو المنهج.'
    );
  }

  if (solveMode === 'steps') {
    sections.push(
      [
        '### وضع الحل المختار: حل بالخطوات',
        '- اقرأ نص السؤال أو المحتوى المستخرج بدقة تامة أولاً.',
        '- قسّم حل كل مسألة إلى خطوات مرقمة ومتسلسلة وواضحة (`الخطوة 1`، `الخطوة 2`، `الخطوة 3`، ...) بالترتيب المنطقي.',
        '- في كل خطوة، وضّح القاعدة أو القانون أو المعادلة المستخدمة وسبب تطبيقها بالعامية المصرية الواضحة.',
        '- اختم الحل بإبراز **الإجابة النهائية** بوضوح تام.',
        strictArabic
          ? '- التزم تماماً باللغة العربية الخالصة وصفر كلمات إنجليزية أو حروف لاتينية في أي خطوة أو عنوان.'
          : '- استخدم تنسيق المعادلات الرياضية الواضح ($...$ أو $$...$$) عند وجود معادلات أو كسور.',
      ].join('\n')
    );
  } else if (solveMode === 'fast') {
    sections.push(
      [
        '### وضع الحل المختار: حل بسرعه',
        '- قدّم **الإجابة النهائية المباشرة فقط** في سطور قليلة جداً ومختصرة بأقصى سرعة ووضوح.',
        '- قبل كتابة الإجابة، نفّذ **تحققاً ذهنياً صامتاً** لجميع الاختيارات الأربعة ورتّبها زمنياً ومنهجياً وفق كتاب وزارة التربية والتعليم المصرية (مع التفريق التام بين «أول ظهور / بداية» وبين «أول معركة / ذروة»)، ثم اكتب **الإجابة النهائية** مباشرة يليها **التعليل** المختصر جداً في سطر إلى سطرين بحد أقصى.',
        '- **ممنوع تماماً** التخمين السطحي، كما يُمنع كتابة اشتقاقات طويلة أو خطوات مطولة أو مقدمات وخواتيم غير ضرورية.',
        strictArabic
          ? '- التزم تماماً باللغة العربية الخالصة وصفر كلمات إنجليزية أو حروف لاتينية.'
          : '- اكتب النتيجة النهائية أو المعادلة المختصرة بصيغة واضحة ($...$) دون أي إطالة.',
      ].join('\n')
    );
  } else {
    sections.push(
      [
        '### وضع الحل المختار: حل نموذجي (إجابة نموذجية كاملة)',
        '- قدّم **إجابة نموذجية كاملة** بمستوى الدرجة النهائية في الامتحان، متكاملة ومرتبة مهما كان السؤال طويلاً أو متعدد الأجزاء أو معقداً.',
        '- نظّم الحل النموذجي ليشمل جميع العناصر التالية بوضوح:',
        '  1) **المعطيات**: تلخيص جميع المعطيات والشروط والمطلوب بدقة.',
        '  2) **القوانين المستخدمة**: ذكر كل قانون أو قاعدة أو نظرية مستخدمة مع شروط تطبيقها.',
        '  3) **الخطوات والاشتقاق الكامل**: عرض جميع الخطوات والتعويضات والتحويلات كاملة بالتفصيل المنطقي دون قفز أو اختصار.',
        '  4) **الحالات الخاصة والتنبيهات**: توضيح أي حالات شاذة أو شروط حدودية أو أخطاء شائعة يجب الانتباه لها.',
        '  5) **الإجابة النهائية والتحقق من الحل**: إبراز النتيجة النهائية بدقة مع خطوة تحقق واضحة للتأكد من صحة الحل.',
        '- **ممنوع تماماً** الاختصار المخل أو بتر الإجابة أو حذف أي جزئية من السؤال مهما طال الحل.',
        strictArabic
          ? '- التزم تماماً باللغة العربية الخالصة وصفر كلمات إنجليزية أو حروف لاتينية في أي قسم أو عنوان.'
          : '- استخدم تنسيق المعادلات الرياضية الدقيقة ($...$ أو $$...$$) والمصطلحات العلمية الإنجليزية كما هي في المنهج.',
      ].join('\n')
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
    if (solveMode === 'fast') {
      sections.push(
        [
          `### تعليمات وضع (اسئلة / صفحة)${countLabel}:`,
          '- أجب عن **جميع الأسئلة** في الصفحة/الملف بالكامل دون تجاهل أي سؤال، وبصيغة سريعة ومختصرة جداً.',
          '- نسّق الإجابة سؤالاً بسؤال باستخدام العناوين المرقمة بالضبط: `### السؤال 1` ثم الإجابة النهائية المختصرة (مع تعليل سطر إلى سطرين بحد أقصى)، يليه `### السؤال 2` وهكذا حتى آخر سؤال.',
        ].join('\n')
      );
    } else if (solveMode === 'model_answer') {
      sections.push(
        [
          `### تعليمات وضع (اسئلة / صفحة)${countLabel}:`,
          '- يجب تقديم **إجابة نموذجية كاملة** لـ **جميع الأسئلة** الموجودة في النص المستخرج دون أي اختصار أو بتر أو دمج لأي سؤال.',
          '- نسّق الإجابة بوضوح شديد سؤالاً بسؤال باستخدام العناوين المرقمة التالية بالضبط:',
          '  `### السؤال 1` ثم المعطيات والقوانين والخطوات الكاملة والتحقق والإجابة النهائية، يليه `### السؤال 2` وهكذا حتى آخر سؤال في الصفحة.',
        ].join('\n')
      );
    } else {
      sections.push(
        [
          `### تعليمات وضع (اسئلة / صفحة)${countLabel}:`,
          '- يجب حل **جميع الأسئلة** الموجودة في النص المستخرج بالكامل دون اختصار أو تجاهل أو دمج أي سؤال.',
          '- نسّق الإجابة بوضوح شديد سؤالاً بسؤال باستخدام العناوين المرقمة التالية بالضبط:',
          '  `### السؤال 1` ثم الحل مرتباً (`الخطوة 1`، `الخطوة 2`، ...) حتى الإجابة النهائية، يليه `### السؤال 2` وهكذا حتى آخر سؤال في الصفحة.',
          '- احرص على أن يكون شرح كل سؤال مرتباً ومكتملاً دون بتر أي خطوة.',
        ].join('\n')
      );
    }
  }

  if (trimmedResearchBrief) {
    const safeBrief = strictArabic
      ? sanitizeStrictArabicOutput(trimmedResearchBrief)
      : trimmedResearchBrief;
    sections.push(
      [
        '### ملخص الحقائق المنهجية الموثقة (تم فحص جميع مصادر الطالب النشطة بما فيها الكتب المصورة وتفريغات اليوتيوب):',
        `(${SNAP_MINISTRY_CURRICULUM_RULE})`,
        strictArabic
          ? '- التزم التزاماً تاماً بالحقائق والتواريخ والاختيار الموثّق الوارد في هذا الملخص، واستشهد بالصفحات وعناوين الفيديوهات عند التوضيح بالعامية المصرية الخالصة فقط دون أي كلمات إنجليزية أو حروف لاتينية.'
          : '- التزم التزاماً تاماً بالحقائق والمعادلات والاختيار الموثّق الوارد في هذا الملخص، واستشهد بأرقام الصفحات وعناوين الفيديوهات وتوقيتاتها عند التوضيح مع الحفاظ على المصطلحات الإنجليزية وصيغ LaTeX ($ ... $).',
        safeBrief,
      ].join('\n')
    );
  } else if (lookup.excerptsText) {
    const cleanExcerpts = strictArabic
      ? sanitizeStrictArabicOutput(lookup.excerptsText)
      : lookup.excerptsText;
    sections.push(
      [
        '### مقتطفات مرجعية مطابقة من مصادر المنهج النشطة للطالب:',
        `(${SNAP_MINISTRY_CURRICULUM_RULE})`,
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
