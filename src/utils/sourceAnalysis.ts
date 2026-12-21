import type { SubjectId } from '../types/study.ts';
import {
  STRICT_ARABIC_SYSTEM_INSTRUCTION,
  isEnglishStemSubject,
  isStrictArabicSubject,
} from './studyLogic.ts';

export interface ExtractedBranch {
  title: string;
  lessons: string[];
}

const NOISE_TITLES = new Set([
  'table of contents',
  'contents',
  'index',
  'preface',
  'cover',
  'introduction to book',
  'skip to content',
  'privacy policy',
  'terms of use',
  'cookie policy',
  'home',
  'contact us',
  'login',
  'sign up',
  'الفهرس',
  'فهرس الكتاب',
  'المحتويات',
  'قائمه المحتويات',
  'الغلاف',
  'المقدمه',
  'الرئيسيه',
  'اتصل بنا',
  'سياسه الخصوصيه',
  'الشروط والاحكام',
  'تسجيل الدخول',
]);

/**
 * Normalizes Arabic and Latin text for smart branch/lesson deduplication across chunks.
 */
export function normalizeArabicKey(input: string): string {
  return input
    .trim()
    .replace(/[\u064B-\u065F\u0670]/g, '') // Strip Arabic tashkeel diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Strips TOC dot leaders, trailing page numbers, and stray bullet prefixes from extracted branch/lesson titles.
 */
export function cleanCurriculumTitle(rawTitle: string): string {
  return rawTitle
    .trim()
    .replace(/^#{1,6}\s+/, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]+\)/g, '$1')
    .replace(/^[\u2022\-*•]+\s*/, '')
    .replace(/\.{2,}\s*\d*\s*$/g, '')
    .replace(/[\s\-–—|]*(?:ص|صفحة|p\.?|page)\s*\d+\s*$/i, '')
    .replace(/\s+\(\s*\d+\s*\)\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function isNonCurriculumNoise(title: string): boolean {
  const key = normalizeArabicKey(cleanCurriculumTitle(title));
  if (!key || key.length < 2) return true;
  if (/^\d+$/.test(key)) return true;
  return NOISE_TITLES.has(key);
}

/**
 * Splits long source text into chunks with smart boundary selection and small overlap
 * so unit headers near chunk borders remain linked to their lessons.
 */
export function splitSourceIntoChunks(
  text: string,
  maxChunkChars = 26000,
  overlapChars = 1200
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= maxChunkChars) return [clean];

  const safeOverlap = Math.max(0, Math.min(overlapChars, Math.floor(maxChunkChars * 0.2)));
  const chunks: string[] = [];
  let cursor = 0;

  while (cursor < clean.length) {
    let end = Math.min(cursor + maxChunkChars, clean.length);
    if (end < clean.length) {
      const doubleNewline = clean.lastIndexOf('\n\n', end);
      if (doubleNewline > cursor + maxChunkChars * 0.5) {
        end = doubleNewline;
      } else {
        const singleNewline = clean.lastIndexOf('\n', end);
        if (singleNewline > cursor + maxChunkChars * 0.5) {
          end = singleNewline;
        } else {
          const spaceIdx = clean.lastIndexOf(' ', end);
          if (spaceIdx > cursor + maxChunkChars * 0.5) {
            end = spaceIdx;
          }
        }
      }
    }

    const slice = clean.slice(cursor, end).trim();
    if (slice) {
      chunks.push(slice);
    }

    if (end >= clean.length) break;

    const nextStart = Math.max(cursor + 1, end - safeOverlap);
    // Align overlap start cleanly to a newline or space if nearby
    const nextNewline = clean.indexOf('\n', nextStart);
    cursor =
      nextNewline !== -1 && nextNewline < end - 50
        ? nextNewline + 1
        : nextStart;
  }

  return chunks;
}

/**
 * Extracts Table of Contents / structural heading lines from the source text so every
 * chunk knows the overall curriculum skeleton while analyzing detailed pages.
 */
export function extractTableOfContentsSnippet(text: string, maxChars = 3500): string {
  const lines = text.split(/\r?\n/);
  const headingPattern =
    /^(?:#{1,4}\s+|unit\s+\d+|chapter\s+\d+|module\s+\d+|lesson\s+\d+|topic\s+\d+|section\s+\d+|الوحدة|الفصل|الباب|الدرس|الموضوع|المحور|contents|table of contents|فهرس|المحتويات)/i;
  const jinaMetaPattern = /^(?:Title|URL Source|Published Time|Markdown Content):/i;

  const picked: string[] = [];
  let total = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const rawTrimmed = lines[i].trim();
    if (!rawTrimmed || jinaMetaPattern.test(rawTrimmed)) continue;

    const cleanedLine = rawTrimmed
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]+\)/g, '$1')
      .trim();
    if (!cleanedLine) continue;

    const isEarlyToc =
      i < 160 && (headingPattern.test(cleanedLine) || /\.{3,}\s*\d+/.test(cleanedLine));
    const isClearHeading = headingPattern.test(cleanedLine) && cleanedLine.length <= 140;

    if (isEarlyToc || isClearHeading) {
      if (total + cleanedLine.length + 1 > maxChars) break;
      picked.push(cleanedLine);
      total += cleanedLine.length + 1;
    }
  }

  return picked.join('\n').trim();
}

export const CURRICULUM_EXTRACTION_CHUNK_MAX_CHARS = 7500;
export const CURRICULUM_EXTRACTION_OVERLAP_CHARS = 400;
export const CURRICULUM_EXTRACTION_MAX_CHUNKS_PER_SOURCE = 3;

/**
 * Distills a large source (book, PDF, OCR dump, or transcript) into a high-signal compact
 * outline for fast structured branch/lesson extraction without blowing past serverless timeouts.
 * Keeps TOC lines, headings, unit/chapter/lesson markers, page anchors, and short title lines;
 * falls back to evenly sampled segments (start / middle / end) for prose-only transcripts.
 */
export function buildCompactCurriculumSourceDigest(
  rawText: string,
  maxChars = 7000
): string {
  const clean = (rawText || '').trim();
  if (!clean) return '';
  const safeMax = Math.max(800, Math.floor(maxChars));
  if (clean.length <= safeMax) return clean;

  const lines = clean.split(/\r?\n/);
  const headingOrTocPattern =
    /^(?:#{1,6}\s+|---+\s*\[?صفحة|unit\s*\d+|chapter\s*\d+|module\s*\d+|lesson\s*\d+|topic\s*\d+|section\s*\d+|part\s*\d+|week\s*\d+|الوحدة|الوحد[ةه]|الفصل|الباب|الدرس|الموضوع|المحور|الجزء|القسم|contents|table of contents|فهرس|المحتويات|\d{1,2}(?:\.\d{1,2})?\s*[-.):]\s+\S|\*\s*\S|•\s*\S)/i;
  const dotLeaderPattern = /\.{3,}\s*\d+/;
  const noiseMetaPattern = /^(?:Title|URL Source|Published Time|Markdown Content):/i;

  const selected: string[] = [];
  const seen = new Set<string>();
  let totalChars = 0;

  const tryPush = (line: string): boolean => {
    const trimmed = line.trim();
    if (!trimmed || noiseMetaPattern.test(trimmed)) return true;
    const clipped = trimmed.length > 180 ? `${trimmed.slice(0, 177)}...` : trimmed;
    const key = normalizeArabicKey(clipped);
    if (!key || seen.has(key)) return true;
    if (totalChars + clipped.length + 1 > safeMax) return false;
    seen.add(key);
    selected.push(clipped);
    totalChars += clipped.length + 1;
    return true;
  };

  // Pass 1: Keep early lines (where TOC/front-matter usually lives) + all clear heading/unit/lesson lines
  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;
    const cleanedLine = rawLine
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]+\)/g, '$1')
      .trim();
    if (!cleanedLine) continue;

    const isEarlyFrontMatter = i < 80 && cleanedLine.length <= 140;
    const isStructural =
      headingOrTocPattern.test(cleanedLine) ||
      dotLeaderPattern.test(cleanedLine) ||
      (cleanedLine.length >= 4 &&
        cleanedLine.length <= 75 &&
        /[:：]$/.test(cleanedLine));

    if (isEarlyFrontMatter || isStructural) {
      if (!tryPush(cleanedLine)) break;
    }
  }

  const structuredDigest = selected.join('\n').trim();

  // If headings/TOC already gave us a rich skeleton, return it directly
  if (structuredDigest.length >= Math.min(900, Math.floor(safeMax * 0.25)) && selected.length >= 10) {
    return structuredDigest;
  }

  // Pass 2 (fallback for prose-heavy or transcript-only sources): evenly sample start, middle & end
  const segmentCount = Math.min(5, Math.max(3, Math.ceil(safeMax / 1400)));
  const segmentLen = Math.floor((safeMax - segmentCount * 24) / segmentCount);
  const parts: string[] = [];
  if (structuredDigest) {
    parts.push(structuredDigest);
  }
  const remainingBudget = Math.max(600, safeMax - (structuredDigest ? structuredDigest.length + 20 : 0));
  const effectiveSegLen = Math.max(200, Math.floor(remainingBudget / segmentCount) - 18);

  for (let s = 0; s < segmentCount; s += 1) {
    const ratio = segmentCount === 1 ? 0 : s / (segmentCount - 1);
    const start = Math.floor(ratio * Math.max(0, clean.length - effectiveSegLen));
    const slice = clean.slice(start, start + Math.min(segmentLen, effectiveSegLen)).trim();
    if (slice) {
      parts.push(`[مقطع ${s + 1}/${segmentCount}]\n${slice}`);
    }
  }

  return parts.join('\n\n').slice(0, safeMax).trim();
}

/**
 * Merges extracted branches from multiple source chunks, cleaning titles and deduplicating
 * branches and lessons using Arabic- and Latin-aware normalization.
 */
export function mergeBranchExtractions(chunkResults: ExtractedBranch[][]): ExtractedBranch[] {
  const branchOrder: string[] = [];
  const branchMap = new Map<
    string,
    {
      title: string;
      lessonKeys: Set<string>;
      lessons: string[];
    }
  >();

  for (const chunkBranches of chunkResults) {
    for (const branch of chunkBranches) {
      const rawTitle = cleanCurriculumTitle(branch.title || '');
      if (!rawTitle || isNonCurriculumNoise(rawTitle)) continue;
      const bKey = normalizeArabicKey(rawTitle);

      let entry = branchMap.get(bKey);
      if (!entry) {
        entry = {
          title: rawTitle,
          lessonKeys: new Set<string>(),
          lessons: [],
        };
        branchMap.set(bKey, entry);
        branchOrder.push(bKey);
      }

      for (const rawLesson of branch.lessons || []) {
        const cleanLesson = cleanCurriculumTitle(rawLesson || '');
        if (!cleanLesson || isNonCurriculumNoise(cleanLesson)) continue;
        const lKey = normalizeArabicKey(cleanLesson);
        if (!entry.lessonKeys.has(lKey)) {
          entry.lessonKeys.add(lKey);
          entry.lessons.push(cleanLesson);
        }
      }
    }
  }

  return branchOrder
    .map((key) => {
      const entry = branchMap.get(key)!;
      return {
        title: entry.title,
        lessons: entry.lessons,
      };
    })
    .filter((b) => b.lessons.length > 0);
}

/**
 * Safely parses JSON returned from an LLM even if wrapped in markdown code fences.
 */
export function safeParseAiJson<T>(rawText: string, fallback: T): T {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return fallback;
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

export function buildDeepCurriculumPrompt(params: {
  subjectNameAr: string;
  subjectId?: SubjectId;
  languageSchoolMode?: boolean;
  chunkText: string;
  chunkIndex: number;
  totalChunks: number;
  tocOutline?: string;
  preserveOriginalLanguage?: boolean;
}): string {
  const {
    subjectNameAr,
    subjectId,
    languageSchoolMode = true,
    chunkText,
    chunkIndex,
    totalChunks,
    tocOutline,
    preserveOriginalLanguage = true,
  } = params;

  const strictArabic = isStrictArabicSubject(subjectNameAr, subjectId);
  const requireEnglishTitles = Boolean(
    !strictArabic && subjectId && isEnglishStemSubject(subjectId, languageSchoolMode)
  );

  const tocSection =
    tocOutline && totalChunks > 1
      ? `\nخريطة الفهرس والوحدات الرئيسية المستخلصة من كامل الملف (التزم بنفس الوحدات الرئيسية فقط ولا تنشئ فروعاً جديدة لعناوين فرعية داخلها — استخرج دروس كل وحدة من نص هذا الجزء):\n${tocOutline}\n`
      : '';

  if (strictArabic) {
    return `${STRICT_ARABIC_SYSTEM_INSTRUCTION}

قم بتحليل الجزء (${chunkIndex + 1} من ${totalChunks}) من نص المصدر التعليمي لمادة "${subjectNameAr}" بصفتك محلل فهرس صارم ومقيد التزاماً كاملاً ببنية الكتاب الأصلي.

القواعد الصارمة للاستخراج:
1. استخرج فقط الفروع أو الوحدات الرئيسية العليا المذكورة صراحةً في فهرس المصدر أو عناوين الأبواب والوحدات الكبرى.
2. يُمنع منعاً باتاً تحويل العناوين الفرعية أو التدريبات والتمارين أو المراجعات أو الأهداف أو العناوين الثانوية إلى فروع رئيسية جديدة مستقلة.
3. ضع جميع الدروس والموضوعات الفردية بدقة تامة تحت الفرع الرئيسي الأب الخاص بها كما هي مرتبة في المصدر، مع الحفاظ على عناوينها العربية الدقيقة وبنفس الترتيب الأصلي دون أرقام صفحات أو نقاط زائدة.
4. لا تدرج عناوين هيكلية عامة مثل «الفهرس» أو «الغلاف» أو «المحتويات» كفروع أو دروس.
5. قاعدة اللغة الصارمة: اكتب الملخص التحليلي، وتقييم التغطية، والمفاهيم المحورية، والتوصيات العملية بالعامية المصرية الواضحة فقط (ممنوع الفصحى)، والتزم التزاماً مطلقاً بكتابة جميع العناوين والحقول دون أي كلمات إنجليزية أو حروف لاتينية أو مصطلحات أجنبية مع الحفاظ على أسماء الفروع والدروس كما وردت في المصدر.
6. استخرج قائمة بأهم المفاهيم والأفكار المحورية (من 4 إلى 8 عناصر) وتوصيات عملية لمذاكرة هذا الجزء (من 2 إلى 4 توصيات).
${tocSection}
نص المصدر (الجزء ${chunkIndex + 1}/${totalChunks}):
${chunkText}

تنبيه نهائي إلزامي: ${STRICT_ARABIC_SYSTEM_INSTRUCTION}`;
  }

  const languageDirective = requireEnglishTitles
    ? `قاعدة اللغة الإلزامية (مدارس اللغات - Language Schools):
   - هذه المادة (${subjectNameAr}) يدرسها الطالب باللغة الإنجليزية.
   - يجب أن تكون **جميع أسماء الفروع/الوحدات (branches[].title) وجميع أسماء الدروس (branches[].lessons[]) باللغة الإنجليزية الأكاديمية فقط** بدون أي كلمات عربية (مثلاً: "Unit 1: Algebra & Equations", "Quadratic Equations", "Aquatic Ecosystem", "Python Variables & Data Types").
   - حافظ على الأسماء الإنجليزية الدقيقة كما وردت في الفهرس وبنفس الترتيب الأصلي، وإذا وردت عناوين عربية فترجمها بدقة إلى المصطلح العلمي الإنجليزي المعتمد في مدارس اللغات المصرية دون تغيير الترتيب أو تقسيم الفروع.
   - أما حقول "summary" و"coverageAssessment" و"studyRecommendations" فاكتبها بالعربية الواضحة مع ذكر أسماء الدروس والمفاهيم بالإنجليزية.`
    : preserveOriginalLanguage
      ? 'حافظ على العناوين الدقيقة للفروع والوحدات والدروس بلغتها الأصلية (عربي أو إنجليزي) كما وردت في الفهرس وبنفس الترتيب الأصلي تماماً دون تحريف أو اختصار أو اختراع أي فرع غير موجود.'
      : 'استخرج كل فرع رئيسي وكل درس موجود فعلياً في الفهرس وبنفس الترتيب الأصلي.';

  return `قم بتحليل الجزء (${chunkIndex + 1} من ${totalChunks}) من نص المصدر التعليمي لمادة "${subjectNameAr}" بصفتك **محلل فهرس صارم (Strict Table-of-Contents Parser)** وليس مبدعاً لتقسيمات جديدة.

القواعد الصارمة للاستخراج:
1. استخرج **فقط الفروع أو الوحدات الرئيسية العليا (Top-level Branches/Units)** المذكورة صراحةً في فهرس المصدر (Table of Contents) أو عناوين الأبواب/الوحدات الكبرى.
2. **ممنوع منعاً باتاً** تحويل العناوين الفرعية (Sub-topics)، أو التدريبات والتمارين (Exercises)، أو المراجعات (Revisions)، أو الأهداف، أو العناوين الثانوية إلى فروع رئيسية جديدة مستقلة. إذا احتوى المصدر على 4 وحدات/فروع رئيسية في الفهرس، يجب إرجاع تلك الوحدات الـ 4 فقط دون زيادة أو تفتيت.
3. ضع جميع الدروس والموضوعات الفردية (branches[].lessons) **بدقة تامة تحت الفرع الرئيسي الأب الخاص بها** كما هي مرتبة في المصدر، مع الحفاظ على عناوينها الدقيقة باللغة العربية أو الإنجليزية وبنفس الترتيب الأصلي (مع حذف أرقام الصفحات والنقاط الزائدة مثل .... 12 فقط).
4. لا تدرج عناوين هيكلية عامة مثل "الفهرس" أو "الغلاف" أو "المحتويات" كفروع أو دروس.
5. ${languageDirective}
6. استخرج قائمة بأهم المفاهيم والقوانين والأفكار المحورية (keyConcepts - من 4 إلى 8 عناصر) وتوصيات عملية لمذاكرة هذا الجزء (studyRecommendations - من 2 إلى 4 توصيات).
7. حدد تقييم التغطية (coverageAssessment) واكتب ملخصاً تحليلياً دقيقاً في حقل "summary".
${tocSection}
نص المصدر (الجزء ${chunkIndex + 1}/${totalChunks}):
${chunkText}`;
}
