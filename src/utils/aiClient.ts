import type {
  AppSettings,
  QuizQuestion,
  ScheduleDay,
  SourceAnalysisReport,
  SourceItem,
  StudyModeId,
  SubjectId,
} from '../types/study';
import type { OcrImagePayload } from './pdfExtractor';
import {
  EGYPTIAN_ARABIC_SYSTEM_RULE,
  ENGLISH_LESSON_MODE_MARKER,
  HUMANITIES_TERM_ACCURACY_RULE,
  OFFICIAL_SUBJECTS,
  OPENROUTER_BACKEND_MODELS,
  STORAGE_KEY,
  STRICT_ARABIC_ONLY_SUBJECTS,
  STRICT_ARABIC_SYSTEM_INSTRUCTION,
  STUDY_MODES,
  buildLessonVerificationSystemPrompt,
  buildPart2ContinuationPrompt,
  buildQuestionBankBatchPrompts,
  detectUncoveredOutlineSections,
  isEnglishStemSubject,
  isStrictArabicSubject,
  isVisualExplanationMode,
  normalizeArabicCurriculumTypos,
  normalizeTeacherChatTurns,
  sanitizeForeignTokenizerGlitches,
  sanitizeSpokenScript,
  sanitizeStrictArabicOutput,
} from './studyLogic';
export { STRICT_ARABIC_ONLY_SUBJECTS };
import {
  CURRICULUM_EXTRACTION_CHUNK_MAX_CHARS,
  CURRICULUM_EXTRACTION_MAX_CHUNKS_PER_SOURCE,
  CURRICULUM_EXTRACTION_OVERLAP_CHARS,
  buildCompactCurriculumSourceDigest,
  buildDeepCurriculumPrompt,
  extractTableOfContentsSnippet,
  mergeBranchExtractions,
  safeParseAiJson,
  splitSourceIntoChunks,
  type ExtractedBranch,
} from './sourceAnalysis';
import {
  DEFAULT_STUDY_SOURCE_MAX_CHARS,
  RESEARCH_SOURCES_MAX_CHARS,
  collectFormattedActiveSourcesForResearch,
  extractRelevantSourceExcerpts,
  isSafeSourceImageDataUrl,
  type MatchedSourceImage,
} from './sourceLookup';
import {
  cleanLeakedInlineSourceTags,
  deduplicatePageImageTags,
  extractPdfPageNumbersFromContent,
  isWebImageForbiddenSubject,
  normalizeMixedArabicEnglishSpacing,
  preserveArabicExampleSpacing,
  sanitizeHallucinatedPageCaption,
  sanitizeLatexEquations,
  stripWebImageDirectives,
} from './visualMarkers';
export { isWebImageForbiddenSubject, stripWebImageDirectives };
import {
  USER_EVENTS_PROMPT_HEADER,
  formatUserEventsForPrompt,
} from './eventTracker';
import {
  dedupeWebsiteCommands,
  describeWebsiteCommandEgyptian,
  describeWebsiteCommandStrictEgyptian,
  extractWebsiteCommandsFromText,
  parseRawToolCallsArray,
  type WebsiteControlCommand,
} from './websiteControl';
import {
  DEFAULT_GEMINI_MODEL,
  buildGeminiGenerateUrl,
  callGeminiWithFallback,
  normalizeGeminiModelId,
  parseSafeJsonResponse,
  parseUpstreamAiError,
  withRetryBackoff,
} from './aiResilience';
import {
  buildSnapSolveSystemPrompt,
  getSnapSolveMaxTokens,
  inferExpectedQuestionCount,
  isValidSnapImageDataUrl,
  verifySnapSolveCompleteness,
  type ExtractedSnapQuestionsResult,
  type SnapQuestionScope,
  type SnapSolveMessage,
  type SnapSolveMode,
} from './snapSolveLogic';
import {
  FLASHCARDS_MAX_SOURCE_CHARS,
  buildFlashcardsGenerationPrompt,
  extractFlashcardsFromResponse,
  type FlashcardCountOption,
  type FlashcardItem,
} from './flashcardsLogic';
import { assertStudyAllowedDuringPomodoro } from './pomodoroLock';

export {
  extractWebsiteCommandsFromText,
  parseRawToolCallsArray,
  type WebsiteControlCommand,
};

type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

interface GeminiRestResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
        thought?: boolean;
      }>;
    };
  }>;
  [key: string]: unknown;
}

const VERIFIED_FREE_MODEL_IDS = new Set<string>(
  OPENROUTER_BACKEND_MODELS.map((m) => m.id)
);

function normalizeOpenRouterFreeSelection(rawModel?: string): string {
  const clean = (rawModel || '').trim();
  if (!clean) return '';
  if (VERIFIED_FREE_MODEL_IDS.has(clean)) return clean;
  const lower = clean.toLowerCase();
  if (VERIFIED_FREE_MODEL_IDS.has(lower)) return lower;
  const aliasMap: Record<string, string> = {
    'google/gemma-3-27b-it': 'google/gemma-3-27b-it:free',
    'meta-llama/llama-3.3-70b-instruct': 'meta-llama/llama-3.3-70b-instruct:free',
    'mistralai/mistral-small-2603': 'mistralai/mistral-small-3.1-24b-instruct:free',
    'mistralai/mistral-small-3.1-24b-instruct': 'mistralai/mistral-small-3.1-24b-instruct:free',
    'qwen/qwen-2.5-72b-instruct': 'qwen/qwen3-235b-a22b:free',
  };
  return aliasMap[lower] || '';
}

export function resolveEffectiveModel(settings: AppSettings): string {
  const rawModel = settings.customModelId.trim() || settings.modelId;
  if (settings.provider === 'gemini') {
    return normalizeGeminiModelId(rawModel);
  }
  if (settings.provider === 'openrouter_backend') {
    return normalizeOpenRouterFreeSelection(rawModel) || 'openrouter/free';
  }
  return rawModel || 'gpt-4o-mini';
}

function readSavedMistralApiKeyFromStorage(): string | undefined {
  if (typeof window === 'undefined' || !window.localStorage) return undefined;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { settings?: { customMistralApiKey?: unknown } };
    const key = parsed?.settings?.customMistralApiKey;
    return typeof key === 'string' && key.trim() ? key.trim() : undefined;
  } catch {
    return undefined;
  }
}

function shouldUseBackendOpenRouter(settings: AppSettings): boolean {
  if (settings.provider === 'openrouter_backend') {
    return true;
  }
  return settings.provider === 'gemini' && !(settings.customGeminiApiKey || '').trim();
}

function resolveBackendModel(settings: AppSettings): string | undefined {
  const customFree = normalizeOpenRouterFreeSelection(settings.customModelId);
  if (customFree) {
    return customFree;
  }
  if (settings.provider === 'openrouter_backend') {
    return normalizeOpenRouterFreeSelection(settings.modelId) || 'openrouter/free';
  }
  return undefined;
}

export const DEFAULT_CHAT_TEMPERATURE = 0.3;
export const DEFAULT_CHAT_TOP_P = 0.85;

export function isStrictArabicPrompt(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return (
    text.includes(STRICT_ARABIC_SYSTEM_INSTRUCTION) ||
    text.includes('ممنوع تماماً استخدام اللغة العربية الفصحى') ||
    text.includes('ممنوع منعاً باتاً ونهائياً استخدام أي كلمات إنجليزية') ||
    text.includes('يُمنع منعاً باتاً ونهائياً استخدام أي كلمات إنجليزية') ||
    text.includes('يُمنع منعاً باتاً استخدام أي كلمات') ||
    text.includes('بدون أي كلمات إنجليزية') ||
    text.includes('اللغة العربية الفصحى الخالصة') ||
    text.includes('الفصحى الواضحة فقط')
  );
}

export function appendUserEventsToSystemPrompt(
  systemInstruction: string,
  arabicOnly = false
): string {
  const clean = (systemInstruction || '').trim();
  if (
    clean.includes('محرك OCR') ||
    clean.includes('محرك القراءة الضوئية الأكاديمي') ||
    clean.includes(USER_EVENTS_PROMPT_HEADER)
  ) {
    return clean;
  }
  const eventsBlock = formatUserEventsForPrompt(undefined, undefined, arabicOnly);
  if (!eventsBlock) {
    return clean;
  }
  return clean ? `${clean}\n\n${eventsBlock}` : eventsBlock;
}

const WEBSITE_CONTROL_SYSTEM_RULE =
  'لديك أداة تحكم بالمنصة اسمها "control_website" بمعاملات {"action": "navigate" | "open_tool" | "create_task" | "start_pomodoro" | "pause_pomodoro" | "reset_pomodoro" | "switch_pomodoro_mode", "target": string, "value"?: string} وأداة "scrape_webpage" لقراءة أي رابط موقع تعليمي خارجي. استدعِ "control_website" فوراً لو الطالب طلب الانتقال لصفحة (dashboard, study-room, teacher-chat, snap-solve, flashcards, calculator, sources, scheduler, notes, themes, export-backup, settings) أو فتح أداة أو إضافة مهمة مذاكرة أو التحكم بمؤقت البومودورو (تشغيل، إيقاف مؤقت، إعادة ضبط، أو التبديل بين focus و break)، واشرحله بالعامية المصرية اللي نفذته.';

const WEBSITE_CONTROL_STRICT_ARABIC_RULE =
  'ملاحظة للنظام: لو الطالب طلب يفتح قسم جوا المنصة أو أداة مذاكرة أو يضيف مهمة مذاكرة، نفّذ الطلب وأكّدله ده بالعامية المصرية البسيطة فقط (ممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف لاتينية).';

export function isEnglishLessonPrompt(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return text.includes(ENGLISH_LESSON_MODE_MARKER);
}

function enforceEgyptianDialectSystemPrompt(
  systemInstruction: string,
  includeWebsiteControlGuide = false
): string {
  let clean = (systemInstruction || '').trim();
  const strictArabic = isStrictArabicPrompt(clean);
  const englishLesson = !strictArabic && isEnglishLessonPrompt(clean);
  const isJsonFlashcards = clean.includes('أنت مولد بطاقات تعليمية');

  if (englishLesson) {
    // Strip any Egyptian Arabic override or Arabic framing before calling OpenRouter/Gemini
    clean = clean.split(EGYPTIAN_ARABIC_SYSTEM_RULE).join('').replace(/\n{3,}/g, '\n\n').trim();
    return clean;
  }

  if (isJsonFlashcards) {
    if (strictArabic) {
      clean = clean.split(EGYPTIAN_ARABIC_SYSTEM_RULE).join('').replace(/\n{3,}/g, '\n\n').trim();
      if (!clean.includes(STRICT_ARABIC_SYSTEM_INSTRUCTION)) {
        clean = `${clean}\n\n${STRICT_ARABIC_SYSTEM_INSTRUCTION}`;
      }
    }
    return clean;
  }

  if (strictArabic) {
    clean = clean.split(EGYPTIAN_ARABIC_SYSTEM_RULE).join('').replace(/\n{3,}/g, '\n\n').trim();
    if (!clean.includes(STRICT_ARABIC_SYSTEM_INSTRUCTION)) {
      clean = `${STRICT_ARABIC_SYSTEM_INSTRUCTION}\n\n${clean}`;
    }
    if (
      includeWebsiteControlGuide &&
      !clean.includes(WEBSITE_CONTROL_STRICT_ARABIC_RULE) &&
      !clean.includes('محرك OCR') &&
      !clean.includes('محرك القراءة الضوئية الأكاديمي')
    ) {
      clean = `${clean}\n\n${WEBSITE_CONTROL_STRICT_ARABIC_RULE}`;
    }
    return appendUserEventsToSystemPrompt(clean, true);
  }

  if (!clean) {
    clean = EGYPTIAN_ARABIC_SYSTEM_RULE;
  } else if (
    !clean.includes(EGYPTIAN_ARABIC_SYSTEM_RULE) &&
    !clean.includes('محرك OCR')
  ) {
    clean = `${clean}\n\n${EGYPTIAN_ARABIC_SYSTEM_RULE}`;
  }

  if (
    includeWebsiteControlGuide &&
    !clean.includes('control_website') &&
    !clean.includes('محرك OCR')
  ) {
    clean = `${clean}\n\n${WEBSITE_CONTROL_SYSTEM_RULE}`;
  }

  return appendUserEventsToSystemPrompt(clean, false);
}

export const ARABIC_GRAMMAR_ACCURACY_RULE = [
  '### قواعد الدقة الصارمة في اللغة العربية والنحو والالتزام بمصادر الطالب:',
  '- استند في جميع التعريفات النحوية، وشروط الإعمال، والأمثلة، والإعراب حصرياً على مصادر الطالب المرفوعة والنشطة متى توفرت، وممنوع تماماً اختراع أمثلة ركيكة أو غير صحيحة نحوياً.',
  '- راجع الصيغ الصرفية للمشتقات والوظيفة الإعرابية للمعمول مرتين قبل الكتابة:',
  '  * **اسم الفاعل**: يُشتق من الفعل المبني للمعلوم (ثلاثي على وزن «فاعل» أو غير ثلاثي بميم مضمومة وكسر ما قبل الآخر) ويرفع **فاعلاً** (وقد ينصب مفعولاً به إذا كان فعله متعدياً).',
  '  * **اسم المفعول**: يُشتق من الفعل **المبني للمجهول** (ثلاثي على وزن «مفعول» أو غير ثلاثي بميم مضمومة وفتح ما قبل الآخر) ويرفع **نائب فاعل مرفوع** دائماً (ولا يرفع فاعلاً!).',
  '  * تحقق بدقة من **شروط الإعمال** (المقترن بـ «ال» يعمل مطلقاً بلا شروط، والمجرد من «ال» يعمل بشرطين: أن يدل على الحال أو الاستقبال، وأن يعتمد على نفي أو استفهام أو مبتدأ أو موصوف أو نداء).',
  '- **سلامة المسافات في الأمثلة العربية (خاصةً مع التشكيل):** اكتب كل جملة مثال عربية داخل علامات التنصيص أو الأقواس بمسافة طبيعية واضحة واحدة بين كل كلمة والتي تليها وعلامات ترقيم سليمة (مثال صحيح: «الممنوح الطالبُ جائزةً» و«أمميّز الكتابُ محتواه» — ممنوع تماماً إلصاق الكلمات ببعضها مثل «الممنوحالطالبُجائزةً»، وممنوع إحاطة الجمل العربية بعلامات المعادلات أو الدولار لأن ذلك يلغي المسافات بين الكلمات).',
  '- **مطابقة كل سؤال لمثاله المرفق حرفياً:** قبل كتابة أي سؤال في قسم «أسئلة التطبيق والتعليل وماذا يحدث إذا؟» أو أي سؤال «علل / ماذا يحدث إذا» (مثل السؤال عن سبب كون كلمة معينة مرفوعة أو منصوبة)، تأكد حرفياً أن الكلمة المستهدفة نفسها موجودة فعلياً بنصّها داخل جملة المثال المرفقة بها — ممنوع تماماً السؤال عن كلمة مفقودة غير موجودة في المثال (مثل السؤال عن كلمة «أثره» إذا لم ترد في جملة المثال!).',
].join('\n');

export function isArabicSubjectContext(
  subjectNameAr?: string,
  subjectId?: SubjectId | 'general',
  ...hints: Array<string | undefined>
): boolean {
  if (subjectId === 'arabic') return true;
  if (subjectId && subjectId !== 'general') return false;
  const joined = [subjectNameAr || '', ...hints].join(' ');
  return /اللغة العربية|لغة عربية|النحو|البلاغة|الأدب|النصوص|اسم الفاعل|اسم المفعول|صيغ المبالغة|المجاز المرسل/i.test(
    joined
  );
}

export const STRICT_SOURCE_PAGE_SUMMARY_PROMPT =
  "Summarize ONLY the actual text/image content provided for this specific page in 1 concise Egyptian-Arabic sentence. Do NOT guess, infer, or hallucinate topics from the PDF filename. Always leave spaces around English technical terms (e.g., 'قسم Algorithm و Python Functions') so Arabic letters like 'و' never merge into English words.";

export function buildVisualAndCitationInstructions(params: {
  activeSources?: SourceItem[];
  strictArabic: boolean;
  subjectId?: SubjectId;
  subjectNameAr?: string;
  includeDiagrams?: boolean;
  includeWebImages?: boolean;
  isTeacherChat?: boolean;
  allowAsciiOrMermaid?: boolean;
  englishMode?: boolean;
}): string {
  const {
    activeSources = [],
    strictArabic,
    subjectId,
    subjectNameAr = '',
    includeDiagrams = true,
    includeWebImages = true,
    isTeacherChat = false,
    allowAsciiOrMermaid = false,
    englishMode = false,
  } = params;
  const sections: string[] = [];
  const webImageForbidden = isWebImageForbiddenSubject(subjectNameAr, subjectId);
  const allowWebImages = includeWebImages && !webImageForbidden;

  if (englishMode && !strictArabic) {
    const englishPdfCatalog = activeSources
      .filter((src) => src && src.active !== false)
      .map((src) => {
        const detectedPages = extractPdfPageNumbersFromContent(src.content, src.images);
        const hasPages =
          Boolean(src.hasPdfBlob) ||
          (typeof src.pageCount === 'number' && src.pageCount > 0) ||
          detectedPages.length > 0;
        if (!hasPages) return null;
        const pageSummary =
          detectedPages.length > 0
            ? detectedPages.slice(0, 18).join(', ') + (detectedPages.length > 18 ? '...' : '')
            : src.pageCount
              ? `1 to ${src.pageCount}`
              : 'available';
        return `- sourceId: "${src.id}" | Title: "${src.title}" | Pages: ${pageSummary}`;
      })
      .filter((item): item is string => Boolean(item));

    if (englishPdfCatalog.length > 0) {
      sections.push(
        [
          '### Citation & Source Page Cards (English):',
          'Available indexed source pages:',
          ...englishPdfCatalog,
          'Whenever you directly rely on a provided page, you may emit `[[SOURCE_PAGE: sourceId | pageNumber | Short English description]]` ONCE per page (never duplicate a page number).',
        ].join('\n')
      );
    }

    if (includeDiagrams) {
      sections.push(
        [
          '### Visual Figures & Smart Diagram Cards (English Only — High Contrast):',
          '- **Geometry, spatial math, or physics examples** (triangles, angle bisectors, parallel lines, circles, vectors): emit a high-contrast ```svg figure on `#0b1528` background with bright strokes (`#38bdf8`, `#34d399`, `#fbbf24`, `#a78bfa`) and crisp white labels (`#f8fafc`) using the exact vertex labels and values from the example. Do NOT emit dark stacked flowchart boxes for geometric figures.',
          '- **Concept hierarchies or comparisons:** emit 1–2 ```diagram JSON blocks with **English text only** and double-escaped LaTeX backslashes (`\\\\frac`, `\\\\sqrt`, `\\\\times`, `\\\\theta`):',
          '```diagram',
          '{',
          '  "title": "Core Concept Overview",',
          '  "type": "hierarchy",',
          '  "nodes": [',
          '    { "id": "1", "parentId": null, "title": "Main Rule", "subtitle": "Formula: $\\\\frac{AB}{AC} = \\\\frac{BD}{DC}$" },',
          '    { "id": "2", "parentId": "1", "title": "Key Ratio", "subtitle": "Match adjacent sides to opposite segments", "badge": "Rule" },',
          '    { "id": "3", "parentId": "1", "title": "Exam Check", "subtitle": "Verify lengths are positive and vertices match", "badge": "Tip" }',
          '  ]',
          '}',
          '```',
        ].join('\n')
      );
    }

    sections.push(
      '### Citation & Equation Hygiene:\n- Write EVERY heading, explanation, diagram label, and Secret Keyword in clear, natural English with zero Egyptian Arabic mixing.\n- Place clean readable citations only at section ends or under `## Sources Used`.\n- Keep accurate LaTeX formulas (`$...$` / `$$...$$`, double-escaped inside ```diagram JSON).'
    );

    return sections.join('\n\n');
  }

  const pdfSourcesCatalog = activeSources
    .filter((src) => src && src.active !== false)
    .map((src) => {
      const detectedPages = extractPdfPageNumbersFromContent(src.content, src.images);
      const hasPages =
        Boolean(src.hasPdfBlob) ||
        (typeof src.pageCount === 'number' && src.pageCount > 0) ||
        detectedPages.length > 0;
      if (!hasPages) return null;

      const totalPages =
        src.pageCount ||
        (detectedPages.length > 0 ? detectedPages[detectedPages.length - 1] : undefined);
      const pageSummary =
        detectedPages.length > 0
          ? detectedPages.slice(0, 18).join('، ') + (detectedPages.length > 18 ? '...' : '')
          : totalPages
            ? `1 إلى ${totalPages}`
            : 'متاحة';
      const safeTitle = strictArabic
        ? sanitizeStrictArabicOutput(src.title) || 'مصدر الكتاب'
        : src.title;
      return `- معرّف المصدر: "${src.id}" | العنوان: "${safeTitle}" | الصفحات المتاحة: ${pageSummary}`;
    })
    .filter((item): item is string => Boolean(item));

  if (pdfSourcesCatalog.length > 0) {
    sections.push(
      [
        '### تعليمات عرض صفحات الكتب والـ PDF التفاعلية (مهم جداً):',
        'الطالب لديه صفحات مرفوعة ومفهرسة بالعلامة `--- [صفحة X] ---` من المصادر التالية (الأسماء التالية لتحديد `sourceId` فقط وممنوع تماماً استنتاج أو تخمين محتوى أي صفحة من اسم ملف الـ PDF):',
        ...pdfSourcesCatalog,
        'كلما اعتمدت على صفحة من أي مصدر أعلاه ظهر نصها الفعلي (`--- [صفحة X] ---`) أو صورتها المرفقة داخل المقتطفات، يمكنك كتابة سطر مستقل بالصيغة الحرفية التالية **مرة واحدة فقط لكل صفحة (ممنوع تكرار نفس رقم الصفحة أبداً)** ليظهر للطالب صورة الصفحة الأصلية داخل الشرح:',
        '`[[SOURCE_PAGE: sourceId | pageNumber | وصف الصفحة]]`',
        STRICT_SOURCE_PAGE_SUMMARY_PROMPT,
        strictArabic
          ? 'مثال توضيحي: `[[SOURCE_PAGE: src_123 | 14 | جدول مقارنة مراحل التفكير الفلسفي]]` — التزم بنسخ معرّف المصدر ورقم الصفحة بدقة بدون تكرار نفس الصفحة، وصف فقط المحتوى الفعلي الموجود في هذه الصفحة بالعامية المصرية الواضحة فقط بدون أي كلمات إنجليزية.'
          : 'مثال: `[[SOURCE_PAGE: src_123 | 14 | صفحة 14 بتشرح قسم Algorithm و Python Functions بالتفصيل]]` — التزم بنسخ `sourceId` ورقم الصفحة الصحيح بدون تكرار نفس رقم الصفحة أبداً، ولخّص فقط النص أو الصورة الفعلية للصفحة بدون تخمين من اسم الملف، واترك دائماً مسافة قبل وبعد أي مصطلح إنجليزي حتى لا يلتصق حرف «و» بالكلمات الإنجليزية.',
      ].join('\n')
    );
  }

  if (includeDiagrams) {
    const isHistorySubject =
      subjectId === 'history' || /تاريخ|history/i.test(subjectNameAr);

    const minimumVisualsHeader = isTeacherChat
      ? '### قاعدة موحدة وإلزامية للوسائل البصرية أثناء الشرح في المحادثة (1–2 مخطط بصري بصيغة ```diagram):'
      : '### قاعدة موحدة وإلزامية للوسائل البصرية في شرح جميع المواد (1–2 مخطط بصري بصيغة ```diagram):';

    const minimumVisualsRules = allowWebImages
      ? [
          minimumVisualsHeader,
          isTeacherChat
            ? 'عند شرح أي درس أو مفهوم تعليمي جوهري للطالب في المحادثة عبر أي مادة (التاريخ، العلوم المتكاملة، الرياضيات، البرمجة، اللغات، الفلسفة والمنطق، اللغة العربية، التربية الدينية)، يجب أن يتضمن ردك **1–2 مخطط تفصيلي على الأقل بصيغة ```diagram** (تُستثنى من ذلك الرسائل القصيرة جداً التي هي مجرد سؤال متابعة سريع أو تصحيح إجابة من سطر واحد):'
            : 'في كل شرح درس أو مراجعة عبر **جميع المواد الدراسية دون استثناء**، يجب أن يتضمن ردك **1–2 مخطط تفصيلي على الأقل بصيغة ```diagram** لتبسيط الخطوط الزمنية والأسباب والنتائج والمقارنات والقواعد في بطاقات عربية منظمة (تُستثنى من ذلك أوضاع الامتحانات والاختبارات وبنك الأسئلة وأسئلة وأجوبة والاسكريبت):',
          '- **1–2 مخطط تفصيلي بصيغة ```diagram** (كائن JSON صالح يضم `"title"` و`"type": "hierarchy" | "comparison"` و`"nodes"` لتفكيك الخط الزمني، الأسباب والنتائج، المقارنات، أو القواعد إلى بطاقات عربية واضحة).',
          '- في **التاريخ** و**العلوم المتكاملة** و**الجغرافيا**، أضف صوراً حقيقية موثقة من ويكيبيديا عبر `[[WEB_IMAGE: English Wikipedia Entity | وصف بالعربية]]` للشخصيات التاريخية والمعالم والآثار والمعارك والمعاهدات والخرائط والقطع الأثرية والكائنات والأجهزة العلمية الملموسة (مثل `[[WEB_IMAGE: Muhammad Ali of Egypt | محمد علي باشا]]` و`[[WEB_IMAGE: Battle of Ain Jalut | معركة عين جالوت]]` و`[[WEB_IMAGE: Rosetta Stone | حجر رشيد]]` و`[[WEB_IMAGE: Suez Canal | قناة السويس]]`).',
        ]
      : [
          minimumVisualsHeader,
          isTeacherChat
            ? 'عند شرح أي درس أو مفهوم تعليمي جوهري للطالب في المحادثة في مواد (اللغة العربية، الفلسفة والمنطق، التربية الدينية)، يجب أن يتضمن ردك **1–2 مخطط تفصيلي على الأقل بصيغة ```diagram** (تُستثنى من ذلك الرسائل القصيرة جداً التي هي مجرد تصحيح سريع):'
            : 'في كل شرح درس لمواد اللغة العربية والفلسفة والمنطق والتربية الدينية، يجب أن يتضمن ردك **1–2 مخطط تفصيلي على الأقل بصيغة ```diagram** حصرياً لتنظيم العلاقات والمقارنات والقواعد في بطاقات عربية واضحة (وتُستثنى أوضاع الامتحانات والاختبارات وبنك الأسئلة وأسئلة وأجوبة والاسكريبت):',
          '- المخطط الأول: مخطط هرمي تفصيلي لأنواع أو علاقات أو مراحل الدرس (مثل: «علاقات المجاز المرسل وأمثلتها» أو «مراحل تطور الموقف الفلسفي»).',
          '- المخطط الثاني: مخطط مقارنة أو تفريق واضح (مثل: «الفرق بين المجاز المرسل والاستعارة» أو «الفرق بين الفلسفة والعلم»).',
          '- **حظر تام على `[[WEB_IMAGE: ...]]`:** يُمنع منعاً باتاً ونهائياً استخدام `[[WEB_IMAGE: ...]]` أو أي صور ويكيبيديا في اللغة العربية (النحو، البلاغة، الأدب، النصوص) والفلسفة والمنطق والتربية الدينية فقط حتى لو وردت ألفاظ حسية أو مجازية مثل «العين» في المجاز المرسل.',
        ];

    const diagramJsonExample = webImageForbidden
      ? [
          '```diagram',
          '{',
          '  "title": "علاقات المجاز المرسل وأمثلتها",',
          '  "type": "hierarchy",',
          '  "nodes": [',
          '    { "id": "1", "parentId": null, "title": "المجاز المرسل", "subtitle": "استعمال اللفظ في غير معناه الأصلي لعلاقة غير المشابهة مع قرينة مانعة" },',
          '    { "id": "2", "parentId": "1", "title": "العلاقة الجزئية", "subtitle": "أرسل القائد عينه (ذكر الجزء وأراد الكل وهو الجاسوس)", "badge": "علاقة جزئية" },',
          '    { "id": "3", "parentId": "1", "title": "الفرق بين المجاز المرسل والاستعارة", "subtitle": "المجاز علاقته غير المشابهة أما الاستعارة فعلاقتها المشابهة", "badge": "مقارنة" }',
          '  ]',
          '}',
          '```',
        ]
      : isHistorySubject
        ? [
            '```diagram',
            '{',
            '  "title": "بناء الدولة الحديثة في عهد محمد علي",',
            '  "type": "hierarchy",',
            '  "nodes": [',
            '    { "id": "1", "parentId": null, "title": "الدولة الحديثة في مصر", "subtitle": "الخط الزمني والأسباب والنتائج لإصلاحات محمد علي باشا" },',
            '    { "id": "2", "parentId": "1", "title": "النهضة الاقتصادية والعسكرية", "subtitle": "تطبيق نظام الاحتكار وتأسيس الجيش والأسطول الحديث", "badge": "أسباب ونتائج" },',
            '    { "id": "3", "parentId": "1", "title": "معاهدة لندن سنة ١٨٤٠", "subtitle": "تحديد حدود مصر وحصر الحكم في أسرة محمد علي", "badge": "خط زمني" }',
            '  ]',
            '}',
            '```',
          ]
        : [
            '```diagram',
            '{',
            '  "title": "عنوان المخطط",',
            '  "type": "hierarchy",',
            '  "nodes": [',
            '    { "id": "1", "parentId": null, "title": "الفكرة الرئيسية", "subtitle": "شرح مختصر للقاعدة أو المفهوم" },',
            '    { "id": "2", "parentId": "1", "title": "الفرع الأول", "subtitle": "السبب أو القاعدة والمثال", "badge": "أساسي" },',
            '    { "id": "3", "parentId": "1", "title": "الفرع الثاني", "subtitle": "النتيجة أو المقارنة والتطبيق", "badge": "تطبيق" }',
            '  ]',
            '}',
            '```',
          ];

    const diagramRules = [
      '### تعليمات المخططات الغنية والتفصيلية (كود ```diagram بصيغة JSON الصالحة):',
      '- استخدم كتلة ```diagram تحتوي على كائن JSON صالح يضم `"title"` و`"nodes"` (ويمكن تحديد `"type": "hierarchy"` أو `"type": "comparison"` وإضافة `"badge"` مختصرة لكل فرع لتقسيم الخط الزمني والأسباب والنتائج والمقارنات والقواعد إلى بطاقات منظمة).',
      allowAsciiOrMermaid && !strictArabic
        ? '- في المواد العلمية والرياضية والتقنية واللغات: (أ) عند شرح **شكل هندسي أو فيزيائي أو رياضي** (مثل المثلث، منصف الزاوية الداخلي/الخارجي، التوازي، فيثاغورس، الدائرة، الرسوم البيانية) ارسمه بدقة عالية وتباين واضح بصيغة ```svg (خلفية `#0b1528` وخطوط مشرقة `#38bdf8`, `#34d399`, `#fbbf24`, `#a78bfa` ونصوص `#f8fafc` مع مطابقة تامة لأسماء الرؤوس والأطوال والأرقام من المثال المشروح — ممنوع استخدام مخطط انسيابي رأسي `flowchart TD` لتمثيل الأشكال الهندسية!). (ب) للعمليات المتسلسلة فقط، يُسمح أيضاً بإضافة رسم توضيحي ASCII أو ```mermaid منظم يوضح العلاقة بين عناصر الدرس، بشرط كتابة **جميع العناوين بالإنجليزية أو اللاتينية فقط محاطة بعلامات تنصيص مزدوجة وبعقدتين متصلتين على الأقل** مثل: `flowchart TD` ثم `NodeA["Concept A"] --> NodeB["Concept B"]` (ممنوع تماماً وضع حروف عربية داخل كتلة `mermaid` أو إنشاء صندوق وحيد منفرد).'
        : '- **يُمنع تماماً** استخدام صيغة `mermaid` أو `flowchart` أو `mindmap` أو كتابة كود `<svg>` خام يدوياً.',
      '- التزم بهذا البناء الحرفي في كل مخطط ```diagram بحيث تحتوي عقدة الجذر على `"parentId": null` وتتفرع منها العقد الأبناء عبر `"parentId": "1"`، مع كتابة القاعدة والمثال واضحين داخل `"title"` و`"subtitle"`:',
      ...diagramJsonExample,
      strictArabic
        ? '- قاعدة صارمة لمواد (اللغة العربية، الفلسفة والمنطق، التاريخ، التربية الدينية): جميع القيم النصية الظاهرة داخل `"title"` و`"subtitle"` و`"badge"` يجب أن تكون بالعربية الواضحة فقط مع صفر كلمات إنجليزية أو حروف أجنبية ظاهرة للطالب (وتبقى أسماء مفاتيح JSON كما هي).'
        : '- قاعدة المصطلحات داخل بطاقات ```diagram للمواد العلمية والرياضية والبرمجية واللغات: اقرن دائماً الشرح المصري الواضح بالمصطلح الإنجليزي/الألماني الأصلي أو المعادلة أو الكود داخل حقول `"title"` و`"subtitle"` و`"badge"` (مثل: `الضغط الجوي (Atmospheric Pressure)` أو `الإشعاع الشمسي (Solar Radiation)` أو `المشتقة الأولى (First Derivative)` أو `for loop` / `Array` / `API` / `async/await` أو أمثلة اللغة الإنجليزية والألمانية الأصلية) دون تعريب المصطلحات العلمية أو الأكواد.',
    ];

    sections.push([...minimumVisualsRules, '', ...diagramRules].join('\n'));
  }

  if (allowWebImages) {
    const webImageLines = [
      '### تعليمات الصور التوضيحية الموثقة من ويكيبيديا (مفعّلة للتاريخ والعلوم المتكاملة والجغرافيا):',
      '- تُستخدم `[[WEB_IMAGE: English Wikipedia Entity | وصف بالعربية]]` **للكيانات الواقعية والملموسة** في:',
      '  1) **التاريخ**: الشخصيات التاريخية، الآثار والمعالم، المعارك، المعاهدات، الخرائط التاريخية، والقطع الأثرية.',
      '  2) **العلوم المتكاملة**: الكائنات الحية، الأجهزة العلمية، التراكيب البيولوجية، والظواهر الطبيعية الملموسة.',
      '  3) **الجغرافيا**: المعالم الجغرافية والتضاريس والممرات المائية.',
      '- **حظر تام في ثلاث مواد فقط:** يُمنع منعاً باتاً استخدام `[[WEB_IMAGE: ...]]` في **اللغة العربية** (النحو، البلاغة، الأدب، النصوص) و**الفلسفة والمنطق** و**التربية الدينية** فقط (واستبدلها بمخططات ```diagram)، كما يُمنع استخدامها للمفاهيم المجردة أو المجموعات العامة (مثل `"people thinking"` أو `"philosophy"` أو `"logic"`).',
      'أمثلة صحيحة موصى بها في التاريخ والعلوم والجغرافيا:',
      '- `[[WEB_IMAGE: Muhammad Ali of Egypt | محمد علي باشا]]`',
      '- `[[WEB_IMAGE: Battle of Ain Jalut | معركة عين جالوت]]`',
      '- `[[WEB_IMAGE: Rosetta Stone | حجر رشيد]]`',
      '- `[[WEB_IMAGE: Suez Canal | قناة السويس]]`',
      '- `[[WEB_IMAGE: Caridea | الجمبري]]`',
      'ملاحظة: اسم المقال الإنجليزي في الجزء الأول يظل مخفياً للبحث التلقائي في ويكيبيديا فقط ولا يظهر للطالب، بينما يُعرض الجزء الثاني فقط («وصف بالعربية») للطالب، لذلك اجعل الوصف العربي واضحاً وبالعامية المصرية بدون أي كلمات إنجليزية ظاهرة.',
    ];
    sections.push(webImageLines.join('\n'));
  } else if (webImageForbidden) {
    sections.push(
      [
        '### حظر تام على الصور الخارجية `[[WEB_IMAGE: ...]]` في هذه المادة:',
        '- هذه المادة من المواد الثلاث التي يُمنع فيها استخدام `[[WEB_IMAGE: ...]]` منعاً باتاً (اللغة العربية: نحو/بلاغة/أدب/نصوص، الفلسفة والمنطق، والتربية الدينية) لتجنب ظهور صور غير ملائمة للمجازات والألفاظ اللغوية مثل «العين» في المجاز المرسل.',
        '- اعتمد حصرياً على **1–2 مخطط تفصيلي بصيغة ```diagram** (JSON منظّم) في كل شرح (مثل: «علاقات المجاز المرسل وأمثلتها» و«الفرق بين المجاز المرسل والاستعارة»).',
      ].join('\n')
    );
  }

  return sections.join('\n\n');
}

export const STAGE2_FREQUENCY_PENALTY = 0.45;
export const STAGE2_PRESENCE_PENALTY = 0.25;

export interface CurriculumResearchClientResult {
  researchBrief: string;
  outlineSections: string[];
  fallbackUsed: boolean;
  includedSourcesCount: number;
  model?: string;
}

/**
 * Stage 1 of the two-stage pipeline: collects ALL active source formats (YouTube transcripts,
 * OCRed book pages, PDFs, DOCX, TXT, summaries, web articles, and notes — scoped strictly to
 * the exact selected unit + lesson when lessonTitle is provided, with zero arbitrary page cap)
 * and sends them to POST /api/ai/research-sources (Gemini 3.5 Flash-Lite at temperature 0.1).
 * Gracefully falls back to `{ researchBrief: '', outlineSections: [], fallbackUsed: true }` on
 * empty sources, missing key, network error, or timeout so the student's study flow is NEVER blocked.
 */
export async function researchCurriculumSourcesWithGemini(params: {
  subject: string;
  lessonTitle?: string;
  branchTitle?: string;
  specificPart?: string;
  queryOrExtractedQuestions?: string;
  activeSources: SourceItem[];
  mode?: string;
  exactLessonScoped?: boolean;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<CurriculumResearchClientResult> {
  const collected = collectFormattedActiveSourcesForResearch({
    activeSources: params.activeSources || [],
    lessonTitle: params.lessonTitle,
    branchTitle: params.branchTitle,
    queryText: params.queryOrExtractedQuestions,
    maxTotalChars: RESEARCH_SOURCES_MAX_CHARS,
    exactLessonScoped: params.exactLessonScoped,
  });

  if (!collected.sourcesText) {
    return {
      researchBrief: '',
      outlineSections: [],
      fallbackUsed: true,
      includedSourcesCount: 0,
    };
  }

  const fetchImpl = params.fetchFn || fetch;
  const timeoutMs =
    typeof params.timeoutMs === 'number' && params.timeoutMs > 0
      ? params.timeoutMs
      : 40_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetchImpl('/api/ai/research-sources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: params.subject,
        branchTitle: params.branchTitle || '',
        lessonTitle: params.lessonTitle || '',
        specificPart: params.specificPart || '',
        queryOrExtractedQuestions: params.queryOrExtractedQuestions || '',
        sourcesText: collected.sourcesText,
        mode: params.mode || '',
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      return {
        researchBrief: '',
        outlineSections: [],
        fallbackUsed: true,
        includedSourcesCount: collected.includedSourcesCount,
      };
    }

    const data = (await resp.json().catch(() => null)) as {
      researchBrief?: unknown;
      outlineSections?: unknown;
      fallbackUsed?: unknown;
      model?: unknown;
    } | null;

    const brief =
      typeof data?.researchBrief === 'string' ? data.researchBrief.trim() : '';
    const outlineSections = Array.isArray(data?.outlineSections)
      ? data.outlineSections
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim())
      : [];

    return {
      researchBrief: brief,
      outlineSections,
      fallbackUsed: !brief || data?.fallbackUsed === true,
      includedSourcesCount: collected.includedSourcesCount,
      model: typeof data?.model === 'string' ? data.model : undefined,
    };
  } catch {
    return {
      researchBrief: '',
      outlineSections: [],
      fallbackUsed: true,
      includedSourcesCount: collected.includedSourcesCount,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callBackendOpenRouterWithTools(params: {
  messages: Array<{
    role: 'system' | 'user' | 'assistant';
    content: string | Array<Record<string, unknown>>;
  }>;
  model?: string;
  temperature?: number;
  top_p?: number;
  frequency_penalty?: number;
  presence_penalty?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  response_format?: { type: 'json_object' };
  enableWebsiteControl?: boolean;
  preferHighReasoning?: boolean;
  preferOpenRouterFirst?: boolean;
  expectedQuestionCount?: number;
  timeoutMs?: number;
}): Promise<{
  text: string;
  model?: string;
  provider?: string;
  finishReason?: string;
  truncated?: boolean;
  toolCalls: WebsiteControlCommand[];
  tool_calls: unknown[];
}> {
  const includeWebsiteControl = params.enableWebsiteControl ?? !params.jsonMode;
  const isStrictArabicRequest = params.messages.some(
    (msg) =>
      msg.role === 'system' &&
      typeof msg.content === 'string' &&
      isStrictArabicPrompt(msg.content)
  );

  const normalizedMessages = params.messages.map((msg) =>
    msg.role === 'system' && typeof msg.content === 'string'
      ? {
          ...msg,
          content: enforceEgyptianDialectSystemPrompt(
            msg.content,
            includeWebsiteControl
          ),
        }
      : msg
  );

  const mistralApiKey = readSavedMistralApiKeyFromStorage();
  const hasExplicitTimeout =
    typeof params.timeoutMs === 'number' &&
    Number.isFinite(params.timeoutMs) &&
    params.timeoutMs > 0;
  const controller = hasExplicitTimeout ? new AbortController() : null;
  const timeoutTimer =
    controller && hasExplicitTimeout
      ? setTimeout(() => controller.abort(), params.timeoutMs!)
      : null;

  let resp: Response;
  try {
    const { timeoutMs: _clientTimeoutMs, ...requestParams } = params;
    const serverTimeoutMs = hasExplicitTimeout
      ? Math.min(48_000, Math.max(5_000, Math.floor(params.timeoutMs! - 2_000)))
      : undefined;

    resp = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...requestParams,
        ...(serverTimeoutMs ? { requestTimeoutMs: serverTimeoutMs } : {}),
        enableWebsiteControl: includeWebsiteControl,
        messages: normalizedMessages,
        temperature: params.temperature ?? DEFAULT_CHAT_TEMPERATURE,
        top_p: params.top_p ?? DEFAULT_CHAT_TOP_P,
        ...(mistralApiKey ? { mistralApiKey } : {}),
      }),
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (err) {
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') ||
      Boolean(controller?.signal.aborted);
    if (isAbort) {
      throw new Error(
        'انتهت مهلة استجابة الخادم أثناء المعالجة (504). جرّب المحاولة مرة أخرى؛ وإذا كان المصدر كبيراً سيُختصر تلقائياً إلى الفهرس والعناوين الأساسية.'
      );
    }
    throw err;
  } finally {
    if (timeoutTimer !== null) {
      clearTimeout(timeoutTimer);
    }
  }

  const data = await parseSafeJsonResponse<{
    text?: string;
    model?: string;
    provider?: string;
    finishReason?: string;
    truncated?: boolean;
    toolCalls?: WebsiteControlCommand[];
    tool_calls?: unknown[];
    error?: string;
  }>(resp, 'تعذر الاتصال بخادم OpenRouter');

  const rawToolCalls = Array.isArray(data?.tool_calls) ? data.tool_calls : [];
  const structuredToolCalls = dedupeWebsiteCommands([
    ...parseRawToolCallsArray(data?.toolCalls),
    ...parseRawToolCallsArray(rawToolCalls),
  ]);

  const describeFallbackTool = (cmd: WebsiteControlCommand) =>
    isStrictArabicRequest
      ? describeWebsiteCommandStrictEgyptian(cmd)
      : describeWebsiteCommandEgyptian(cmd);

  const rawText = (data?.text || '').trim();
  if (!params.jsonMode && rawText) {
    const fallbackParsed = extractWebsiteCommandsFromText(rawText);
    const mergedCommands = dedupeWebsiteCommands([
      ...structuredToolCalls,
      ...fallbackParsed.commands,
    ]);
    const cleanText =
      fallbackParsed.cleanText ||
      (mergedCommands.length > 0 ? describeFallbackTool(mergedCommands[0]) : '');

    if (!cleanText && mergedCommands.length === 0) {
      throw new Error('لم يُرجع خادم OpenRouter أي محتوى.');
    }
    return {
      text: cleanText,
      model: data?.model,
      provider: data?.provider,
      finishReason: data?.finishReason,
      truncated: data?.truncated === true,
      toolCalls: mergedCommands,
      tool_calls: rawToolCalls,
    };
  }

  if (!rawText && structuredToolCalls.length === 0) {
    throw new Error('لم يُرجع خادم OpenRouter أي محتوى.');
  }
  return {
    text: rawText || describeFallbackTool(structuredToolCalls[0]),
    model: data?.model,
    provider: data?.provider,
    finishReason: data?.finishReason,
    truncated: data?.truncated === true,
    toolCalls: structuredToolCalls,
    tool_calls: rawToolCalls,
  };
}

async function callBackendOpenRouter(params: {
  messages: Array<{
    role: 'system' | 'user' | 'assistant';
    content: string | Array<Record<string, unknown>>;
  }>;
  model?: string;
  temperature?: number;
  top_p?: number;
  frequency_penalty?: number;
  presence_penalty?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  response_format?: { type: 'json_object' };
  preferHighReasoning?: boolean;
  preferOpenRouterFirst?: boolean;
  timeoutMs?: number;
}): Promise<string> {
  const res = await callBackendOpenRouterWithTools({
    ...params,
    enableWebsiteControl: false,
  });
  return res.text;
}

function getRequiredGeminiKey(settings: AppSettings): string {
  const key = (settings.customGeminiApiKey || '').trim();
  if (!key) {
    throw new Error('يرجى إدخال مفتاح Gemini API في صفحة الإعدادات أولاً.');
  }
  return key;
}

async function callGeminiDirect(params: {
  apiKey: string;
  model: string;
  parts?: GeminiPart[];
  contents?: Array<{ role: 'user' | 'model'; parts: GeminiPart[] }>;
  systemInstruction?: string;
  responseMimeType?: string;
  responseSchema?: Record<string, unknown>;
  thinkingLevel?: 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
  temperature?: number;
  topP?: number;
  maxOutputTokens?: number;
}): Promise<string> {
  const {
    apiKey,
    model,
    parts,
    contents,
    systemInstruction,
    responseMimeType,
    responseSchema,
    thinkingLevel,
    temperature = DEFAULT_CHAT_TEMPERATURE,
    topP = DEFAULT_CHAT_TOP_P,
    maxOutputTokens,
  } = params;

  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('يرجى إدخال مفتاح Gemini API في صفحة الإعدادات أولاً.');
  }

  const url = buildGeminiGenerateUrl(model, cleanKey);
  const body: Record<string, unknown> = {
    contents:
      contents && contents.length > 0
        ? contents
        : [
            {
              role: 'user',
              parts: parts || [],
            },
          ],
  };

  if (systemInstruction && systemInstruction.trim()) {
    body.systemInstruction = {
      parts: [{ text: enforceEgyptianDialectSystemPrompt(systemInstruction) }],
    };
  }

  const generationConfig: Record<string, unknown> = {
    temperature,
    topP,
  };
  if (typeof maxOutputTokens === 'number' && maxOutputTokens > 0) {
    generationConfig.maxOutputTokens = Math.floor(maxOutputTokens);
  }
  if (responseMimeType) {
    generationConfig.responseMimeType = responseMimeType;
  }
  if (responseSchema) {
    generationConfig.responseSchema = responseSchema;
  }
  if (
    thinkingLevel &&
    (model.startsWith('gemini-4') || model.startsWith('gemini-3'))
  ) {
    generationConfig.thinkingConfig = { thinkingLevel };
  }
  body.generationConfig = generationConfig;

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const rawText = await resp.text();
  if (!resp.ok) {
    const upstreamErr = new Error(rawText || resp.statusText);
    (upstreamErr as { status?: number }).status = resp.status;
    throw upstreamErr;
  }

  const data = await parseSafeJsonResponse<GeminiRestResponse>(
    {
      ok: true,
      status: resp.status,
      statusText: resp.statusText,
      text: async () => rawText,
    },
    'تعذر قراءة استجابة Gemini API'
  );

  const candidateParts = data?.candidates?.[0]?.content?.parts || [];
  const text = candidateParts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text || '')
    .join('')
    .trim();

  return text;
}

async function callGeminiWithDirectFallback(params: {
  primaryModel: string;
  fallbackModel?: string;
  operation: (model: string) => Promise<string>;
  maxAttempts?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
}): Promise<{ result: string; usedModel: string; fallbackUsed: boolean }> {
  try {
    return await callGeminiWithFallback({
      primaryModel: params.primaryModel,
      fallbackModel: params.fallbackModel ?? DEFAULT_GEMINI_MODEL,
      maxAttempts: params.maxAttempts ?? 2,
      baseDelayMs: params.baseDelayMs ?? 600,
      timeoutMs: params.timeoutMs ?? 22000,
      operation: params.operation,
    });
  } catch (err) {
    const parsed = parseUpstreamAiError(err);
    throw new Error(parsed.message);
  }
}

function validateExternalOpenAiUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('رابط الـ API غير صالح.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('يجب أن يبدأ رابط مزود OpenAI-Compatible بـ https:// أو http://.');
  }

  return parsed.toString().replace(/\/+$/, '');
}

async function callOpenAiCompatible(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemInstruction: string;
  userContent: string | Array<Record<string, unknown>>;
  jsonMode?: boolean;
  temperature?: number;
  top_p?: number;
  maxTokens?: number;
}): Promise<string> {
  const cleanUrl = validateExternalOpenAiUrl(params.baseUrl);
  const key = params.apiKey.trim();
  if (!key) {
    throw new Error('يرجى إدخال مفتاح الـ API الخاص بالمزود في صفحة الإعدادات.');
  }

  const body: Record<string, unknown> = {
    model: params.model,
    temperature: params.temperature ?? DEFAULT_CHAT_TEMPERATURE,
    top_p: params.top_p ?? DEFAULT_CHAT_TOP_P,
    messages: [
      { role: 'system', content: enforceEgyptianDialectSystemPrompt(params.systemInstruction) },
      { role: 'user', content: params.userContent },
    ],
  };
  if (typeof params.maxTokens === 'number' && params.maxTokens > 0) {
    body.max_tokens = Math.floor(params.maxTokens);
  }
  if (params.jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const resp = await fetch(`${cleanUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(body),
  });

  const data = await parseSafeJsonResponse<{
    choices?: Array<{ message?: { content?: string } }>;
  }>(resp, 'خطأ في قراءة استجابة المزود الخارجي');

  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('لم يُرجع المزود أي محتوى.');
  }
  return content.trim();
}

async function callOllamaChat(
  settings: AppSettings,
  systemInstruction: string,
  userPrompt: string,
  jsonMode = false,
  imagesBase64?: string[],
  temperature?: number
): Promise<string> {
  const base = (settings.ollamaBaseUrl || 'http://localhost:11434').replace(/\/+$/, '');
  const model = settings.customModelId.trim() || settings.modelId || 'llama3.2';

  const userMsg: Record<string, unknown> = {
    role: 'user',
    content: userPrompt,
  };
  if (imagesBase64 && imagesBase64.length > 0) {
    userMsg.images = imagesBase64;
  }

  const resp = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      format: jsonMode ? 'json' : undefined,
      options: {
        temperature: temperature ?? DEFAULT_CHAT_TEMPERATURE,
        top_p: DEFAULT_CHAT_TOP_P,
      },
      messages: [
        { role: 'system', content: enforceEgyptianDialectSystemPrompt(systemInstruction) },
        userMsg,
      ],
    }),
  });

  const data = await parseSafeJsonResponse<{ message?: { content?: string }; error?: string }>(
    resp,
    'تعذر الاتصال بـ Ollama. تأكد من تشغيل Ollama محلياً وتفعيل CORS'
  );
  return (data?.message?.content || '').trim();
}

export async function testAiConnection(
  settings: AppSettings
): Promise<{ ok: boolean; message: string }> {
  const started = Date.now();

  if (settings.provider === 'ollama') {
    const base = (settings.ollamaBaseUrl || 'http://localhost:11434').replace(/\/+$/, '');
    try {
      const resp = await fetch(`${base}/api/tags`);
      const data = await parseSafeJsonResponse<{ models?: Array<{ name: string }> }>(
        resp,
        'تعذر قراءة قائمة النماذج من خادم Ollama'
      );
      const names = (data.models || []).map((m) => m.name).slice(0, 4).join('، ');
      return {
        ok: true,
        message: names
          ? `تم الاتصال بخادم Ollama المحلي بنجاح. النماذج المتاحة: ${names}`
          : 'تم الاتصال بخادم Ollama المحلي بنجاح.',
      };
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'تعذر الوصول إلى Ollama على http://localhost:11434. تأكد من تشغيله محلياً.',
      };
    }
  }

  const model = resolveEffectiveModel(settings);

  if (settings.provider === 'openai_compatible') {
    try {
      const text = await callOpenAiCompatible({
        baseUrl: settings.openAiBaseUrl || '',
        apiKey: settings.openAiApiKey || '',
        model,
        systemInstruction: 'أجب بكلمة واحدة: جاهز',
        userContent: 'اختبار اتصال',
      });
      return {
        ok: true,
        message: `تم الاتصال بنجاح (${model}): ${text.slice(0, 60)}`,
      };
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof Error ? err.message : 'فشل اختبار الاتصال بالمزود الخارجي.',
      };
    }
  }

  if (shouldUseBackendOpenRouter(settings)) {
    try {
      const backendModel = resolveBackendModel(settings);
      const mistralApiKey =
        (settings.customMistralApiKey || '').trim() || readSavedMistralApiKeyFromStorage();
      let resp = await fetch('/api/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: backendModel,
          ...(mistralApiKey ? { mistralApiKey } : {}),
        }),
      });

      if (resp.status === 405) {
        const query = backendModel ? `?model=${encodeURIComponent(backendModel)}` : '';
        resp = await fetch(`/api/ai/test${query}`, { method: 'GET' });
      }

      const data = await parseSafeJsonResponse<{
        ok?: boolean;
        message?: string;
        error?: string;
      }>(resp, 'تعذر اختبار اتصال خادم OpenRouter');
      return {
        ok: data.ok !== false,
        message:
          data.message || 'تم الاتصال بنجاح عبر خادم OpenRouter.',
      };
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'فشل اختبار الاتصال بخادم OpenRouter.',
      };
    }
  }

  // Gemini direct browser fetch (custom user key)
  const apiKey = (settings.customGeminiApiKey || '').trim();
  if (!apiKey) {
    return {
      ok: false,
      message: 'يرجى إدخال مفتاح Gemini API في الحقل المخصص أولاً ثم الضغط على اختبار الاتصال.',
    };
  }

  try {
    const text = await withRetryBackoff(
      () =>
        callGeminiDirect({
          apiKey,
          model,
          parts: [{ text: 'قل "تم الاتصال بنجاح" باللغة العربية فقط.' }],
          thinkingLevel:
            model.startsWith('gemini-4') || model.startsWith('gemini-3') ? 'LOW' : undefined,
        }),
      { maxAttempts: 2, baseDelayMs: 600, timeoutMs: 12000 }
    );

    return {
      ok: true,
      message: `تم الاتصال بنجاح بالنموذج ${model} (${Date.now() - started}ms): ${text.slice(0, 80)}`,
    };
  } catch (err) {
    const parsed = parseUpstreamAiError(err);
    return {
      ok: false,
      message: parsed.message,
    };
  }
}

export async function performOcrOnImages(params: {
  settings: AppSettings;
  subjectId?: SubjectId;
  subjectNameAr: string;
  images: OcrImagePayload[];
}): Promise<string> {
  const { settings, subjectId, subjectNameAr, images } = params;
  if (images.length === 0) return '';

  const strictArabic = isStrictArabicSubject(subjectNameAr, subjectId);

  const ocrSystemPrompt = strictArabic
    ? `${STRICT_ARABIC_SYSTEM_INSTRUCTION}

أنت محرك القراءة الضوئية الأكاديمي فائق الدقة متخصص في مناهج الصف الأول الثانوي (البكالوريا المصرية - مادة ${subjectNameAr}).
قواعد الاستخراج:
1. استخرج كل النصوص العربية المكتوبة في الصور بدقة كاملة كما تظهر في الصفحة دون تلخيص أو حذف أو اختصار، ولا تضف أي كلمات أجنبية أو حروف لاتينية.
2. حافظ على العناوين الرئيسية والفرعية وعناوين الوحدات والدروس برموز التنسيق الواضحة (# و ##) لتسهيل تحليل المنهج لاحقاً.
3. انقل الجداول بتنسيق الجداول المنظمة، وافصل بين كل صفحة أو صورة بعنوان واضح مثل: --- [اسم الصفحة أو الصورة] ---.`
    : `أنت محرك OCR أكاديمي فائق الدقة متخصص في مناهج الصف الأول الثانوي (البكالوريا المصرية - مادة ${subjectNameAr}).
قواعد الاستخراج:
1. استخرج كل النصوص المكتوبة في الصور بدقة كاملة باللغة العربية والإنجليزية والألمانية كما تظهر في الصفحة دون تلخيص أو حذف أو اختصار.
2. حافظ على العناوين الرئيسية والفرعية وعناوين الوحدات والدروس بعلامات Markdown (# و ##) لتسهيل تحليل المنهج لاحقاً.
3. انقل الجداول بتنسيق Markdown المنظم، وحوّل المعادلات الرياضية والعلمية والرموز الكيميائية إلى صيغة LaTeX دقيقة ($...$ أو $$...$$).
4. افصل بين كل صفحة أو صورة بعنوان واضح مثل: --- [اسم الصفحة/الصورة] ---.`;

  const labelsList = images.map((i) => i.label).join('، ');
  let extracted = '';

  if (settings.provider === 'ollama') {
    extracted = await callOllamaChat(
      settings,
      ocrSystemPrompt,
      `استخرج النص الكامل من الصور المرفقة (${labelsList}).`,
      false,
      images.map((i) => i.base64Data)
    );
    return strictArabic
      ? sanitizeStrictArabicOutput(extracted)
      : sanitizeForeignTokenizerGlitches(extracted);
  }

  const model = resolveEffectiveModel(settings);

  if (settings.provider === 'openai_compatible') {
    const contentParts: Array<Record<string, unknown>> = [
      {
        type: 'text',
        text: `استخرج النص الكامل بدقة من الصور التالية (${labelsList}):`,
      },
      ...images.map((img) => ({
        type: 'image_url',
        image_url: {
          url: `data:${img.mimeType || 'image/jpeg'};base64,${img.base64Data}`,
        },
      })),
    ];

    extracted = await callOpenAiCompatible({
      baseUrl: settings.openAiBaseUrl || '',
      apiKey: settings.openAiApiKey || '',
      model,
      systemInstruction: ocrSystemPrompt,
      userContent: contentParts,
    });
    return strictArabic
      ? sanitizeStrictArabicOutput(extracted)
      : sanitizeForeignTokenizerGlitches(extracted);
  }

  if (shouldUseBackendOpenRouter(settings)) {
    const contentParts: Array<Record<string, unknown>> = [
      {
        type: 'text',
        text: `استخرج النص الكامل بدقة من الصور التالية (${labelsList}):`,
      },
      ...images.map((img) => ({
        type: 'image_url',
        image_url: {
          url: `data:${img.mimeType || 'image/jpeg'};base64,${img.base64Data}`,
        },
      })),
    ];

    extracted = await callBackendOpenRouter({
      model: resolveBackendModel(settings),
      messages: [
        { role: 'system', content: ocrSystemPrompt },
        { role: 'user', content: contentParts },
      ],
    });
    return strictArabic
      ? sanitizeStrictArabicOutput(extracted)
      : sanitizeForeignTokenizerGlitches(extracted);
  }

  const apiKey = getRequiredGeminiKey(settings);
  const imageParts: GeminiPart[] = images.map((img) => ({
    inlineData: {
      mimeType: img.mimeType || 'image/jpeg',
      data: img.base64Data,
    },
  }));

  const { result } = await callGeminiWithDirectFallback({
    primaryModel: model,
    fallbackModel: DEFAULT_GEMINI_MODEL,
    maxAttempts: 2,
    timeoutMs: 18000,
    operation: (activeModel) =>
      callGeminiDirect({
        apiKey,
        model: activeModel,
        systemInstruction: ocrSystemPrompt,
        parts: [
          ...imageParts,
          {
            text: `استخرج النص الكامل من هذه الصور بالترتيب (${labelsList}) بدقة تامة دون حذف أي فقرة أو درس أو مسألة.`,
          },
        ],
        thinkingLevel:
          activeModel.startsWith('gemini-4') || activeModel.startsWith('gemini-3')
            ? 'LOW'
            : undefined,
      }),
  });

  return strictArabic
    ? sanitizeStrictArabicOutput(result)
    : sanitizeForeignTokenizerGlitches(result);
}

function parseDataUrlBase64(dataUrl: string): { mimeType: string; data: string } | null {
  const match = (dataUrl || '')
    .trim()
    .match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  return {
    mimeType: rawMime === 'image/jpg' ? 'image/jpeg' : rawMime,
    data: match[2],
  };
}

function resolveAttachedImages(params: {
  attachedImages?: MatchedSourceImage[];
  activeSources?: SourceItem[];
  lessonTitle?: string;
  branchTitle?: string;
  userQuery?: string;
  strictArabic?: boolean;
  maxImages?: number;
}): MatchedSourceImage[] {
  const maxImages = params.maxImages ?? 4;
  const direct = Array.isArray(params.attachedImages) ? params.attachedImages : [];
  let candidates = direct;

  if (candidates.length === 0 && Array.isArray(params.activeSources) && params.activeSources.length > 0) {
    candidates = extractRelevantSourceExcerpts({
      activeSources: params.activeSources,
      lessonTitle: params.lessonTitle,
      branchTitle: params.branchTitle,
      userQuery: params.userQuery,
      maxTotalChars: DEFAULT_STUDY_SOURCE_MAX_CHARS,
      maxImages,
      arabicOnlyLabels: Boolean(params.strictArabic),
    }).matchedImages;
  }

  const seen = new Set<string>();
  const out: MatchedSourceImage[] = [];
  for (const img of candidates) {
    if (!img || !isSafeSourceImageDataUrl(img.dataUrl)) continue;
    const cleanUrl = img.dataUrl.trim();
    if (seen.has(cleanUrl)) continue;
    seen.add(cleanUrl);
    out.push({ ...img, dataUrl: cleanUrl });
    if (out.length >= maxImages) break;
  }
  return out;
}

function buildOpenAiMultimodalContent(
  text: string,
  images: MatchedSourceImage[],
  strictArabic: boolean
): string | Array<Record<string, unknown>> {
  if (!images || images.length === 0) return text;
  const imageListSummary = images
    .map((img, i) => {
      const rawLabel = `${img.sourceTitle} - ${img.label}`.trim();
      const safeLabel = strictArabic
        ? sanitizeStrictArabicOutput(rawLabel) || `صورة ${i + 1}`
        : rawLabel;
      return `(${i + 1}) ${safeLabel}`;
    })
    .join(' | ');
  const enrichedText = strictArabic
    ? `${text}\n\nالصور المرفقة من المصادر (${imageListSummary}): استشهد بمحتواها بالعامية المصرية فقط.`
    : `${text}\n\nالصور المرفقة من المصادر (${imageListSummary}): افحصها بدقة واستشهد بمحتواها في شرحك وإجاباتك.`;

  return [
    { type: 'text', text: enrichedText },
    ...images.map((img) => ({
      type: 'image_url',
      image_url: { url: img.dataUrl },
    })),
  ];
}

function buildGeminiPartsWithImages(
  text: string,
  images: MatchedSourceImage[],
  strictArabic: boolean
): GeminiPart[] {
  if (!images || images.length === 0) {
    return [{ text }];
  }
  const imageParts: GeminiPart[] = [];
  for (const img of images) {
    const parsed = parseDataUrlBase64(img.dataUrl);
    if (parsed) {
      imageParts.push({ inlineData: parsed });
    }
  }
  if (imageParts.length === 0) {
    return [{ text }];
  }
  const note = strictArabic
    ? `${text}\n\nاستشهد بمحتوى الصور المرفقة من المصادر بالعامية المصرية فقط.`
    : `${text}\n\nافحص الصور المرفقة من المصادر بدقة واستشهد بمحتواها في شرحك وإجاباتك.`;
  return [...imageParts, { text: note }];
}

function sanitizeQuestionsOutput(
  questions: QuizQuestion[],
  strictArabic: boolean
): QuizQuestion[] {
  return questions.map((q) => ({
    ...q,
    question: strictArabic
      ? sanitizeStrictArabicOutput(q.question)
      : sanitizeForeignTokenizerGlitches(q.question),
    options: q.options.map((opt) =>
      strictArabic
        ? sanitizeStrictArabicOutput(opt) || 'خيار'
        : sanitizeForeignTokenizerGlitches(opt) || 'خيار'
    ),
    explanation: strictArabic
      ? sanitizeStrictArabicOutput(q.explanation || '')
      : sanitizeForeignTokenizerGlitches(q.explanation || ''),
  }));
}

export async function generateStudyContent(params: {
  settings: AppSettings;
  modeId: StudyModeId;
  systemInstruction: string;
  userPrompt: string;
  subjectId?: SubjectId;
  subjectNameAr?: string;
  activeSources?: SourceItem[];
  branchTitle?: string;
  lessonTitle?: string;
  userQuery?: string;
  attachedImages?: MatchedSourceImage[];
  researchBrief?: string;
  outlineSections?: string[];
  onProgressStage?: (stage: 'part1' | 'part2') => void;
}): Promise<{ text: string; questions?: QuizQuestion[] }> {
  assertStudyAllowedDuringPomodoro();
  const {
    settings,
    modeId,
    systemInstruction,
    userPrompt,
    subjectId,
    subjectNameAr,
    activeSources,
    branchTitle,
    lessonTitle,
    userQuery,
    attachedImages,
    researchBrief,
    outlineSections = [],
    onProgressStage,
  } = params;
  const strictArabic =
    isStrictArabicSubject(subjectNameAr, subjectId) ||
    isStrictArabicPrompt(systemInstruction);
  const englishLesson = !strictArabic && isEnglishLessonPrompt(systemInstruction);

  const matchedImages =
    modeId === 'question_bank'
      ? []
      : resolveAttachedImages({
          attachedImages,
          activeSources,
          lessonTitle,
          branchTitle,
          userQuery,
          strictArabic,
          maxImages: 4,
        });
  const ollamaImages = matchedImages
    .map((img) => parseDataUrlBase64(img.dataUrl)?.data)
    .filter((d): d is string => Boolean(d));

  const webImageForbidden = isWebImageForbiddenSubject(subjectNameAr, subjectId);
  const arabicSubjectActive =
    !englishLesson &&
    isArabicSubjectContext(
      subjectNameAr,
      subjectId,
      branchTitle,
      lessonTitle,
      userQuery
    );
  const isDetailedMode = modeId === 'detailed';
  const isLongCoverageMode =
    isDetailedMode ||
    modeId === 'comprehensive_review' ||
    modeId === 'script' ||
    outlineSections.length >= 4;
  const stage2MaxTokens = isLongCoverageMode ? 8192 : undefined;
  const useVisualExplanationAids = isVisualExplanationMode(modeId);
  const visualCitationBlock = useVisualExplanationAids
    ? buildVisualAndCitationInstructions({
        activeSources,
        strictArabic,
        subjectId,
        subjectNameAr,
        includeDiagrams: true,
        includeWebImages: !webImageForbidden && !englishLesson,
        isTeacherChat: false,
        allowAsciiOrMermaid: !strictArabic,
        englishMode: englishLesson,
      })
    : modeId === 'qa'
      ? buildVisualAndCitationInstructions({
          activeSources,
          strictArabic,
          subjectId,
          subjectNameAr,
          includeDiagrams: false,
          includeWebImages: false,
          isTeacherChat: false,
          englishMode: englishLesson,
        })
      : '';
  const systemParts = [systemInstruction.trim()];
  if (
    arabicSubjectActive &&
    !systemInstruction.includes(ARABIC_GRAMMAR_ACCURACY_RULE)
  ) {
    systemParts.push(ARABIC_GRAMMAR_ACCURACY_RULE);
  }
  if (
    strictArabic &&
    !systemInstruction.includes(HUMANITIES_TERM_ACCURACY_RULE) &&
    (subjectId === 'philosophy' || /فلسف|منطق/i.test(subjectNameAr || '') || modeId === 'script')
  ) {
    systemParts.push(HUMANITIES_TERM_ACCURACY_RULE);
  }
  if (visualCitationBlock) {
    systemParts.push(visualCitationBlock);
  }
  const augmentedSystemInstruction = systemParts.filter(Boolean).join('\n\n');

  const finalizeStudyText = (raw: string): string => {
    const scripted =
      modeId === 'script'
        ? sanitizeSpokenScript(raw, { subjectId, subjectNameAr })
        : normalizeArabicCurriculumTypos(raw, { subjectId, subjectNameAr });
    const cleanedInlineTags = cleanLeakedInlineSourceTags(scripted);
    const spacedArabic = preserveArabicExampleSpacing(cleanedInlineTags);
    const dedupedPages = deduplicatePageImageTags(spacedArabic);
    const sanitizedMath = strictArabic
      ? dedupedPages
      : sanitizeLatexEquations(dedupedPages);
    const cleaned = strictArabic
      ? sanitizeStrictArabicOutput(sanitizedMath)
      : sanitizeForeignTokenizerGlitches(sanitizedMath);
    const dedupedAfterClean = deduplicatePageImageTags(
      preserveArabicExampleSpacing(cleanLeakedInlineSourceTags(cleaned))
    );
    const normalizedFinal = normalizeArabicCurriculumTypos(dedupedAfterClean, {
      subjectId,
      subjectNameAr,
    });
    return webImageForbidden
      ? stripWebImageDirectives(normalizedFinal)
      : normalizedFinal;
  };

  if (settings.provider === 'ollama') {
    if (modeId === 'question_bank') {
      const raw = await callOllamaChat(
        settings,
        systemInstruction,
        `${userPrompt}\n\nأعد JSON فقط على الشكل: {"questions":[{"question":"...","options":["...","...","...","..."],"correctIndex":0,"difficulty":"easy","explanation":"..."}]} يحتوي على 100 سؤال بالضبط (50 سهل، 35 متوسط، 10 صعب، 5 فائق الصعوبة).${strictArabic ? ` ${STRICT_ARABIC_SYSTEM_INSTRUCTION}` : ''}`,
        true
      );
      const parsed = safeParseAiJson<{ questions?: Omit<QuizQuestion, 'id'>[] }>(raw, {
        questions: [],
      });
      if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
        throw new Error('لم يتمكن النموذج من إرجاع بنك أسئلة صالح بصيغة JSON.');
      }
      const rawMapped: QuizQuestion[] = parsed.questions.map((q, idx) => {
        const diff = String(q.difficulty || '').toLowerCase();
        return {
          id: idx + 1,
          question: q.question,
          options: Array.isArray(q.options) ? q.options.slice(0, 4) : [],
          correctIndex: typeof q.correctIndex === 'number' ? q.correctIndex : 0,
          difficulty:
            diff === 'hard' || diff === 'absolute_hard' || diff === 'very_hard'
              ? 'hard'
              : diff === 'medium'
                ? 'medium'
                : 'easy',
          explanation: q.explanation || '',
        };
      });
      return { text: '', questions: sanitizeQuestionsOutput(rawMapped, strictArabic) };
    }

    const text = await callOllamaChat(
      settings,
      augmentedSystemInstruction,
      userPrompt,
      false,
      ollamaImages.length > 0 ? ollamaImages : undefined
    );
    return { text: finalizeStudyText(text) };
  }

  const model = resolveEffectiveModel(settings);

  if (settings.provider === 'openai_compatible') {
    if (modeId === 'question_bank') {
      const jsonPrompt = `${userPrompt}\n\nأعد JSON فقط على الشكل التالي يحتوي على 100 سؤال بالضبط (50 سهل difficulty="easy"، 35 متوسط difficulty="medium"، 10 صعب difficulty="hard"، 5 فائق الصعوبة difficulty="hard" مع بدء التفسير بعبارة "[سؤال فائق الصعوبة]"):${strictArabic ? ` (${STRICT_ARABIC_SYSTEM_INSTRUCTION} في نص السؤال والاختيارات والتفسير)` : ''}
{"questions":[{"question":"نص السؤال","options":["أ","ب","ج","د"],"correctIndex":0,"difficulty":"easy","explanation":"تفسير قصير"}]}`;
      const raw = await callOpenAiCompatible({
        baseUrl: settings.openAiBaseUrl || '',
        apiKey: settings.openAiApiKey || '',
        model,
        systemInstruction,
        userContent: jsonPrompt,
        jsonMode: true,
      });
      const parsed = safeParseAiJson<{ questions?: Omit<QuizQuestion, 'id'>[] }>(raw, {
        questions: [],
      });
      const rawMapped: QuizQuestion[] = (parsed.questions || []).map((q, idx) => {
        const diff = String(q.difficulty || '').toLowerCase();
        return {
          id: idx + 1,
          question: q.question,
          options: Array.isArray(q.options) ? q.options.slice(0, 4) : [],
          correctIndex: typeof q.correctIndex === 'number' ? q.correctIndex : 0,
          difficulty:
            diff === 'hard' || diff === 'absolute_hard' || diff === 'very_hard'
              ? 'hard'
              : diff === 'medium'
                ? 'medium'
                : 'easy',
          explanation: q.explanation || '',
        };
      });
      return { text: '', questions: sanitizeQuestionsOutput(rawMapped, strictArabic) };
    }

    const text = await callOpenAiCompatible({
      baseUrl: settings.openAiBaseUrl || '',
      apiKey: settings.openAiApiKey || '',
      model,
      systemInstruction: augmentedSystemInstruction,
      userContent: buildOpenAiMultimodalContent(userPrompt, matchedImages, strictArabic),
      maxTokens: stage2MaxTokens,
    });
    return { text: finalizeStudyText(text) };
  }

  if (shouldUseBackendOpenRouter(settings)) {
    const backendModel = resolveBackendModel(settings);
    if (modeId === 'question_bank') {
      const batchPrompts = buildQuestionBankBatchPrompts(userPrompt, strictArabic);
      const batchResults = await Promise.all(
        batchPrompts.map(async (instruction) => {
          const raw = await callBackendOpenRouter({
            model: backendModel,
            jsonMode: true,
            messages: [
              { role: 'system', content: systemInstruction },
              {
                role: 'user',
                content: strictArabic
                  ? `${instruction}\n\nالتزم بإرجاع الأسئلة والاختيارات الأربعة والتفسيرات بالعامية المصرية الواضحة فقط (ممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف لاتينية)، في كائن JSON:\n{"questions":[{"question":"نص السؤال","options":["أ","ب","ج","د"],"correctIndex":0,"difficulty":"easy","explanation":"تفسير قصير"}]}`
                  : `${instruction}\n\nأعد JSON فقط على الشكل التالي:\n{"questions":[{"question":"نص السؤال","options":["أ","ب","ج","د"],"correctIndex":0,"difficulty":"easy","explanation":"تفسير قصير"}]}`,
              },
            ],
          });
          const parsed = safeParseAiJson<{
            questions?: Array<{
              question: string;
              options: string[];
              correctIndex: number;
              difficulty: string;
              explanation: string;
            }>;
          }>(raw || '{"questions":[]}', { questions: [] });
          return parsed.questions || [];
        })
      );

      const combined = [...batchResults[0], ...batchResults[1]].slice(0, 100);
      if (combined.length === 0) {
        throw new Error('لم يتمكن النموذج من إرجاع بنك أسئلة صالح بصيغة JSON.');
      }
      const rawMapped: QuizQuestion[] = combined.map((q, idx) => {
        const diff = String(q.difficulty || '').toLowerCase();
        return {
          id: idx + 1,
          question: q.question,
          options:
            Array.isArray(q.options) && q.options.length >= 2
              ? q.options.slice(0, 4)
              : ['أ', 'ب', 'ج', 'د'],
          correctIndex:
            typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex <= 3
              ? q.correctIndex
              : 0,
          difficulty:
            diff === 'hard' || diff === 'absolute_hard' || diff === 'very_hard'
              ? 'hard'
              : diff === 'medium'
                ? 'medium'
                : 'easy',
          explanation: q.explanation || '',
        };
      });
      return { text: '', questions: sanitizeQuestionsOutput(rawMapped, strictArabic) };
    }

    const hasVerifiedBrief = Boolean((researchBrief || '').trim());
    onProgressStage?.('part1');

    const userMultimodalContent = buildOpenAiMultimodalContent(
      userPrompt,
      matchedImages,
      strictArabic
    );

    const part1Res = await callBackendOpenRouterWithTools({
      model: backendModel,
      frequency_penalty: STAGE2_FREQUENCY_PENALTY,
      presence_penalty: STAGE2_PRESENCE_PENALTY,
      maxTokens: stage2MaxTokens,
      preferHighReasoning: isLongCoverageMode ? true : undefined,
      preferOpenRouterFirst: hasVerifiedBrief,
      enableWebsiteControl: false,
      messages: [
        { role: 'system', content: augmentedSystemInstruction },
        {
          role: 'user',
          content: userMultimodalContent,
        },
      ],
    });

    let combinedRaw = (part1Res.text || '').trim();

    // Automatic Stage 2 Part 2 continuation when a lesson has >= 4 major sections,
    // was truncated, or Part 1 finished before covering every section in Gemini's outline.
    const eligibleForAutoContinuation =
      modeId === 'detailed' ||
      modeId === 'comprehensive_review' ||
      modeId === 'script' ||
      modeId === 'exam' ||
      modeId === 'comprehensive_exam';

    if (eligibleForAutoContinuation && combinedRaw) {
      const coverage = detectUncoveredOutlineSections({
        generatedText: combinedRaw,
        outlineSections,
        finishReason: part1Res.finishReason,
        truncated: part1Res.truncated,
        requireExceptionsClosing:
          modeId === 'detailed' || modeId === 'comprehensive_review',
      });

      if (coverage.needsPart2) {
        onProgressStage?.('part2');
        try {
          const part2Prompt = buildPart2ContinuationPrompt({
            lessonTitle: lessonTitle || branchTitle,
            uncoveredSections: coverage.uncoveredSections,
            allOutlineSections: outlineSections,
            strictArabic,
            modeId,
            englishMode: englishLesson,
          });
          const part2Res = await callBackendOpenRouterWithTools({
            model: backendModel,
            frequency_penalty: STAGE2_FREQUENCY_PENALTY,
            presence_penalty: STAGE2_PRESENCE_PENALTY,
            maxTokens: 8192,
            preferHighReasoning: true,
            preferOpenRouterFirst: hasVerifiedBrief,
            enableWebsiteControl: false,
            messages: [
              { role: 'system', content: augmentedSystemInstruction },
              { role: 'user', content: userPrompt },
              { role: 'assistant', content: combinedRaw },
              { role: 'user', content: part2Prompt },
            ],
          });
          const part2Text = (part2Res.text || '').trim();
          if (part2Text) {
            combinedRaw = `${combinedRaw}\n\n${part2Text}`;
          }
        } catch {
          // Graceful fallback: keep Part 1 cleanly if continuation request fails
        }
      }
    }

    return { text: finalizeStudyText(combinedRaw) };
  }

  // Gemini direct browser fetch (custom user key)
  const apiKey = getRequiredGeminiKey(settings);

  if (modeId === 'question_bank') {
    const questionBankSchema = {
      type: 'OBJECT',
      properties: {
        questions: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              question: { type: 'STRING' },
              options: {
                type: 'ARRAY',
                items: { type: 'STRING' },
              },
              correctIndex: { type: 'INTEGER' },
              difficulty: { type: 'STRING' },
              explanation: { type: 'STRING' },
            },
            required: ['question', 'options', 'correctIndex', 'difficulty', 'explanation'],
          },
        },
      },
      required: ['questions'],
    };

    const batchPrompts = buildQuestionBankBatchPrompts(userPrompt, strictArabic);

    const batchResults = await Promise.all(
      batchPrompts.map(async (instruction) => {
        const { result: raw } = await callGeminiWithDirectFallback({
          primaryModel: model,
          fallbackModel: DEFAULT_GEMINI_MODEL,
          maxAttempts: 2,
          timeoutMs: 30000,
          operation: (activeModel) =>
            callGeminiDirect({
              apiKey,
              model: activeModel,
              systemInstruction,
              parts: [{ text: instruction }],
              responseMimeType: 'application/json',
              responseSchema: questionBankSchema,
              thinkingLevel:
                activeModel.startsWith('gemini-4') || activeModel.startsWith('gemini-3')
                  ? 'LOW'
                  : undefined,
            }),
        });

        const parsed = safeParseAiJson<{
          questions?: Array<{
            question: string;
            options: string[];
            correctIndex: number;
            difficulty: string;
            explanation: string;
          }>;
        }>(raw || '{"questions":[]}', { questions: [] });

        return parsed.questions || [];
      })
    );

    const combined = [...batchResults[0], ...batchResults[1]].slice(0, 100);
    const rawMapped: QuizQuestion[] = combined.map((q, idx) => {
      const diff = String(q.difficulty || '').toLowerCase();
      return {
        id: idx + 1,
        question: q.question,
        options:
          Array.isArray(q.options) && q.options.length >= 2
            ? q.options.slice(0, 4)
            : ['أ', 'ب', 'ج', 'د'],
        correctIndex:
          typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex <= 3
            ? q.correctIndex
            : 0,
        difficulty:
          diff === 'hard' || diff === 'absolute_hard' || diff === 'very_hard'
            ? 'hard'
            : diff === 'medium'
              ? 'medium'
              : 'easy',
        explanation: q.explanation || '',
      };
    });

    return { text: '', questions: sanitizeQuestionsOutput(rawMapped, strictArabic) };
  }

  const { result: rawText } = await callGeminiWithDirectFallback({
    primaryModel: model,
    fallbackModel: DEFAULT_GEMINI_MODEL,
    maxAttempts: 2,
    timeoutMs: isDetailedMode ? 60000 : 30000,
    operation: (activeModel) =>
      callGeminiDirect({
        apiKey,
        model: activeModel,
        systemInstruction: augmentedSystemInstruction,
        parts: buildGeminiPartsWithImages(userPrompt, matchedImages, strictArabic),
        maxOutputTokens: stage2MaxTokens,
        thinkingLevel:
          activeModel.startsWith('gemini-4') || activeModel.startsWith('gemini-3')
            ? 'LOW'
            : undefined,
      }),
  });

  return { text: finalizeStudyText(rawText) };
}

export async function generateLessonVerificationQuiz(params: {
  settings: AppSettings;
  subjectId: SubjectId;
  subjectNameAr: string;
  branchTitle: string;
  lessonTitle: string;
  activeSources: SourceItem[];
  languageSchoolMode?: boolean;
}): Promise<{
  questions: QuizQuestion[];
  usedSourcesCount: number;
  matchedExcerptsCount: number;
}> {
  assertStudyAllowedDuringPomodoro();
  const {
    settings,
    subjectId,
    subjectNameAr,
    branchTitle,
    lessonTitle,
    activeSources,
    languageSchoolMode = true,
  } = params;

  const strictArabic = isStrictArabicSubject(subjectNameAr, subjectId);

  const lookup = extractRelevantSourceExcerpts({
    activeSources,
    lessonTitle,
    branchTitle,
    maxTotalChars: 20000,
    maxImages: 4,
    arabicOnlyLabels: strictArabic,
  });

  const systemInstruction = buildLessonVerificationSystemPrompt({
    subjectId,
    subjectNameAr,
    branchTitle,
    lessonTitle,
    activeSources,
    excerptsText: lookup.excerptsText,
    matchedImagesCount: lookup.matchedImages.length,
    languageSchoolMode,
  });

  const userPrompt = strictArabic
    ? `اعمل دلوقتي 20 سؤال اختيار من متعدد بالضبط (10 أسئلة سهلة للتذكر والفهم المباشر، 6 أسئلة متوسطة للتطبيق والتحليل، 4 أسئلة صعبة للتفكير النقدي والاستنتاج) لاجتياز درس "${lessonTitle}" (${branchTitle} - ${subjectNameAr}). أعد الإخراج في البنية المطلوبة فقط بالعامية المصرية البسيطة بدون فصحى وبدون أي كلمات إنجليزية أو حروف لاتينية.`
    : `أنشئ الآن 20 سؤال اختيار من متعدد بالضبط (10 سهل "easy"، 6 متوسط "medium"، 4 صعب "hard") لاجتياز درس "${lessonTitle}" (${branchTitle} - ${subjectNameAr}) بالاعتماد على المصادر والصور المرفقة. أعد JSON فقط بالشكل المطلوب.`;

  type RawQuizPayload = {
    questions?: Array<{
      question?: string;
      options?: string[];
      correctIndex?: number;
      difficulty?: string;
      explanation?: string;
    }>;
  };

  let rawQuestions: NonNullable<RawQuizPayload['questions']> = [];
  const ollamaQuizImages = lookup.matchedImages
    .map((img) => parseDataUrlBase64(img.dataUrl)?.data)
    .filter((d): d is string => Boolean(d));
  const quizTextWithSchema = `${userPrompt}\n{"questions":[{"question":"...","options":["...","...","...","..."],"correctIndex":0,"difficulty":"easy","explanation":"..."}]}`;

  if (settings.provider === 'ollama') {
    const raw = await callOllamaChat(
      settings,
      systemInstruction,
      quizTextWithSchema,
      true,
      ollamaQuizImages.length > 0 ? ollamaQuizImages : undefined
    );
    const parsed = safeParseAiJson<RawQuizPayload>(raw, { questions: [] });
    rawQuestions = parsed.questions || [];
  } else if (settings.provider === 'openai_compatible') {
    const model = resolveEffectiveModel(settings);
    const raw = await callOpenAiCompatible({
      baseUrl: settings.openAiBaseUrl || '',
      apiKey: settings.openAiApiKey || '',
      model,
      systemInstruction,
      userContent: buildOpenAiMultimodalContent(
        quizTextWithSchema,
        lookup.matchedImages,
        strictArabic
      ),
      jsonMode: true,
    });
    const parsed = safeParseAiJson<RawQuizPayload>(raw, { questions: [] });
    rawQuestions = parsed.questions || [];
  } else if (shouldUseBackendOpenRouter(settings)) {
    const raw = await callBackendOpenRouter({
      model: resolveBackendModel(settings),
      jsonMode: true,
      messages: [
        { role: 'system', content: systemInstruction },
        {
          role: 'user',
          content: buildOpenAiMultimodalContent(
            quizTextWithSchema,
            lookup.matchedImages,
            strictArabic
          ),
        },
      ],
    });
    const parsed = safeParseAiJson<RawQuizPayload>(raw, { questions: [] });
    rawQuestions = parsed.questions || [];
  } else {
    const model = resolveEffectiveModel(settings);
    const apiKey = getRequiredGeminiKey(settings);
    const quizSchema = {
      type: 'OBJECT',
      properties: {
        questions: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              question: { type: 'STRING' },
              options: {
                type: 'ARRAY',
                items: { type: 'STRING' },
              },
              correctIndex: { type: 'INTEGER' },
              difficulty: { type: 'STRING' },
              explanation: { type: 'STRING' },
            },
            required: ['question', 'options', 'correctIndex', 'difficulty', 'explanation'],
          },
        },
      },
      required: ['questions'],
    };

    const { result: raw } = await callGeminiWithDirectFallback({
      primaryModel: model,
      fallbackModel: DEFAULT_GEMINI_MODEL,
      maxAttempts: 2,
      timeoutMs: 45000,
      operation: (activeModel) =>
        callGeminiDirect({
          apiKey,
          model: activeModel,
          systemInstruction,
          parts: buildGeminiPartsWithImages(
            userPrompt,
            lookup.matchedImages,
            strictArabic
          ),
          responseMimeType: 'application/json',
          responseSchema: quizSchema,
          thinkingLevel:
            activeModel.startsWith('gemini-4') || activeModel.startsWith('gemini-3')
              ? 'LOW'
              : undefined,
        }),
    });

    const parsed = safeParseAiJson<RawQuizPayload>(raw || '{"questions":[]}', {
      questions: [],
    });
    rawQuestions = parsed.questions || [];
  }

  const rawQuestionsMapped: QuizQuestion[] = rawQuestions
    .filter((q) => q && typeof q.question === 'string' && q.question.trim().length > 0)
    .slice(0, 20)
    .map((q, idx) => {
      const rawDiff = String(q.difficulty || '').trim().toLowerCase();
      const difficulty: QuizQuestion['difficulty'] =
        rawDiff === 'hard' || rawDiff.includes('صعب') || rawDiff.includes('عليا')
          ? 'hard'
          : rawDiff === 'medium' || rawDiff.includes('متوسط')
            ? 'medium'
            : 'easy';

      return {
        id: idx + 1,
        question: (q.question || '').trim(),
        options:
          Array.isArray(q.options) && q.options.length >= 2
            ? q.options.slice(0, 4).map((o) => String(o).trim())
            : ['أ', 'ب', 'ج', 'د'],
        correctIndex:
          typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex <= 3
            ? q.correctIndex
            : 0,
        difficulty,
        explanation: (q.explanation || '').trim(),
      };
    });

  const questions = sanitizeQuestionsOutput(rawQuestionsMapped, strictArabic);

  if (questions.length === 0) {
    throw new Error('لم يتمكن الذكاء الاصطناعي من توليد أسئلة اختبار الإتمام. حاول مرة أخرى.');
  }

  return {
    questions,
    usedSourcesCount: activeSources.length,
    matchedExcerptsCount: lookup.matchedCount,
  };
}

export async function extractCurriculumFromSources(params: {
  settings: AppSettings;
  subjectId?: SubjectId;
  subjectNameAr: string;
  languageSchoolMode?: boolean;
  sourcesText: string;
  compactDigestMaxChars?: number;
  maxChunks?: number;
  onProgress?: (info: {
    currentChunk: number;
    totalChunks: number;
    label: string;
  }) => void;
}): Promise<{
  branches: Array<{ title: string; lessons: string[] }>;
  analysisSummary: string;
  analysisReport?: SourceAnalysisReport;
  partialWarning?: string;
}> {
  const {
    settings,
    subjectId,
    subjectNameAr,
    languageSchoolMode = true,
    sourcesText,
    compactDigestMaxChars = 16000,
    maxChunks = CURRICULUM_EXTRACTION_MAX_CHUNKS_PER_SOURCE,
    onProgress,
  } = params;

  if (!sourcesText || !sourcesText.trim()) {
    throw new Error('لا توجد نصوص مصادر نشطة لتحليلها.');
  }

  const strictArabic = isStrictArabicSubject(subjectNameAr, subjectId);
  const requireEnglishTitles =
    !strictArabic && Boolean(subjectId && isEnglishStemSubject(subjectId, languageSchoolMode));
  const tocOutline = extractTableOfContentsSnippet(sourcesText, 2400);
  const preparedText =
    sourcesText.length > compactDigestMaxChars
      ? buildCompactCurriculumSourceDigest(sourcesText, compactDigestMaxChars)
      : sourcesText.trim();

  const sanitizeCurriculumIfStrict = (report: {
    branches: Array<{ title: string; lessons: string[] }>;
    analysisSummary: string;
    analysisReport?: SourceAnalysisReport;
    partialWarning?: string;
  }) => {
    if (!strictArabic) return report;
    const cleanBranches = report.branches
      .map((b) => ({
        title: sanitizeStrictArabicOutput(b.title),
        lessons: b.lessons
          .map((l) => sanitizeStrictArabicOutput(l))
          .filter(Boolean),
      }))
      .filter((b) => b.title.length > 0);
    const cleanSummary = sanitizeStrictArabicOutput(report.analysisSummary);
    return {
      branches: cleanBranches,
      analysisSummary: cleanSummary,
      analysisReport: report.analysisReport
        ? {
            ...report.analysisReport,
            overview: cleanSummary,
            coverageAssessment: sanitizeStrictArabicOutput(
              report.analysisReport.coverageAssessment
            ),
            keyConcepts: report.analysisReport.keyConcepts
              .map((k) => sanitizeStrictArabicOutput(k))
              .filter(Boolean),
            studyRecommendations: report.analysisReport.studyRecommendations
              .map((r) => sanitizeStrictArabicOutput(r))
              .filter(Boolean),
            branchesCount: cleanBranches.length,
            lessonsCount: cleanBranches.reduce((sum, b) => sum + b.lessons.length, 0),
          }
        : undefined,
      partialWarning: report.partialWarning,
    };
  };

  if (settings.provider === 'ollama') {
    onProgress?.({ currentChunk: 1, totalChunks: 1, label: 'تحليل الفهرس عبر النموذج المحلي...' });
    const prompt = buildDeepCurriculumPrompt({
      subjectNameAr,
      subjectId,
      languageSchoolMode,
      chunkText: preparedText.slice(0, 12000),
      chunkIndex: 0,
      totalChunks: 1,
      tocOutline,
    });
    const ollamaSystem = strictArabic
      ? `${STRICT_ARABIC_SYSTEM_INSTRUCTION}

أنت محلل فهرس صارم. استخرج فقط الفروع والوحدات الرئيسية العليا كما وردت في فهرس المصدر دون تقسيم العناوين الفرعية أو التدريبات أو المراجعات إلى فروع مستقلة، وضع الدروس بدقة تحت فرعها الأب وبنفس الترتيب. اكتب كل العناوين والملخص والتوصيات والمفاهيم بالعامية المصرية الواضحة فقط (ممنوع الفصحى وممنوع أي كلمات أجنبية)، وأعد البنية المطلوبة: {"summary":"ملخص تحليلي موجز للمصدر","coverageAssessment":"تقييم التغطية","keyConcepts":["مفهوم 1"],"studyRecommendations":["توصية 1"],"branches":[{"title":"اسم الفرع","lessons":["درس 1","درس 2"]}]}.`
      : `أنت محلل فهرس صارم (Strict TOC Parser). استخرج فقط الفروع/الوحدات الرئيسية العليا كما وردت في فهرس المصدر دون تقسيم العناوين الفرعية أو التدريبات أو المراجعات إلى فروع مستقلة، وضع الدروس بدقة تحت فرعها الأب وبنفس الترتيب. أعد JSON فقط بهذا الشكل: {"summary":"ملخص تحليلي موجز للمصدر","coverageAssessment":"تقييم التغطية","keyConcepts":["مفهوم 1"],"studyRecommendations":["توصية 1"],"branches":[{"title":"اسم الفرع","lessons":["درس 1","درس 2"]}]}. ${requireEnglishTitles ? 'All branch titles and lesson names MUST be in academic English only.' : ''}`;

    const raw = await callOllamaChat(
      settings,
      ollamaSystem,
      prompt,
      true,
      undefined,
      0.1
    );
    const parsed = safeParseAiJson<{
      summary?: string;
      coverageAssessment?: string;
      keyConcepts?: string[];
      studyRecommendations?: string[];
      branches?: Array<{ title: string; lessons: string[] }>;
    }>(raw, { branches: [] });
    const cleanedBranches = mergeBranchExtractions([parsed.branches || []]);
    const totalLessons = cleanedBranches.reduce((sum, b) => sum + b.lessons.length, 0);
    return sanitizeCurriculumIfStrict({
      branches: cleanedBranches,
      analysisSummary: parsed.summary || '',
      analysisReport: {
        overview: parsed.summary || '',
        coverageAssessment: parsed.coverageAssessment || '',
        keyConcepts: parsed.keyConcepts || [],
        studyRecommendations: parsed.studyRecommendations || [],
        branchesCount: cleanedBranches.length,
        lessonsCount: totalLessons,
        chunksAnalyzed: 1,
      },
    });
  }

  const model = resolveEffectiveModel(settings);
  const rawChunks = splitSourceIntoChunks(
    preparedText,
    CURRICULUM_EXTRACTION_CHUNK_MAX_CHARS,
    CURRICULUM_EXTRACTION_OVERLAP_CHARS
  );
  const safeMaxChunks = Math.max(1, Math.min(4, Math.floor(maxChunks)));
  const chunks =
    rawChunks.length <= safeMaxChunks
      ? rawChunks
      : rawChunks.slice(0, safeMaxChunks);

  interface RawChunkAnalysis {
    summary?: string;
    coverageAssessment?: string;
    keyConcepts?: string[];
    studyRecommendations?: string[];
    branches?: ExtractedBranch[];
  }

  const chunkOutputs: RawChunkAnalysis[] = [];

  const nonGeminiParserSystem = strictArabic
    ? `${STRICT_ARABIC_SYSTEM_INSTRUCTION}

أنت محلل فهرس صارم لمناهج البكالوريا المصرية. التزم حصرياً بالفروع أو الوحدات الرئيسية العليا الواردة في فهرس المصدر فقط، ولا تقسم الموضوعات الفرعية أو التدريبات أو المراجعات إلى فروع جديدة. ضع كل درس تحت فرعه الأب الدقيق بنفس العنوان والترتيب الأصلي. التزم التزاماً مطلقاً بأن تكون كل القيم النصية للملخص والمفاهيم والتوصيات وعناوين الفروع والدروس بالعامية المصرية الواضحة فقط (ممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف لاتينية)، وأعد البنية التالية: {"summary":"ملخص تحليلي دقيق","coverageAssessment":"تقييم تغطية المصدر","keyConcepts":["مفهوم 1"],"studyRecommendations":["توصية 1"],"branches":[{"title":"اسم الفرع","lessons":["اسم الدرس 1","اسم الدرس 2"]}]}`
    : (() => {
        const englishRule = requireEnglishTitles
          ? 'CRITICAL: All branches[].title and branches[].lessons[] MUST be strictly in English (academic Language Schools terminology, never Arabic).'
          : '';
        return `أنت محلل فهرس صارم (Strict Table-of-Contents Parser) لمناهج البكالوريا المصرية. التزم حصرياً بالفروع أو الوحدات الرئيسية العليا الواردة في فهرس المصدر فقط، ولا تقسم الموضوعات الفرعية أو التدريبات أو المراجعات إلى فروع جديدة. ضع كل درس تحت فرعه الأب الدقيق بنفس العنوان والترتيب الأصلي. ${englishRule} أعد JSON فقط بهذا الشكل: {"summary":"ملخص تحليلي دقيق","coverageAssessment":"تقييم تغطية المصدر","keyConcepts":["مفهوم 1"],"studyRecommendations":["توصية 1"],"branches":[{"title":"اسم الفرع","lessons":["اسم الدرس 1","اسم الدرس 2"]}]}`;
      })();

  if (settings.provider === 'openai_compatible') {
    for (let i = 0; i < chunks.length; i += 1) {
      const prompt = buildDeepCurriculumPrompt({
        subjectNameAr,
        subjectId,
        languageSchoolMode,
        chunkText: chunks[i],
        chunkIndex: i,
        totalChunks: chunks.length,
        tocOutline,
      });
      const raw = await callOpenAiCompatible({
        baseUrl: settings.openAiBaseUrl || '',
        apiKey: settings.openAiApiKey || '',
        model,
        systemInstruction: nonGeminiParserSystem,
        userContent: prompt,
        jsonMode: true,
        temperature: DEFAULT_CHAT_TEMPERATURE,
        top_p: DEFAULT_CHAT_TOP_P,
      });
      chunkOutputs.push(
        safeParseAiJson<RawChunkAnalysis>(raw, {
          summary: '',
          coverageAssessment: '',
          keyConcepts: [],
          studyRecommendations: [],
          branches: [],
        })
      );
    }
  } else if (shouldUseBackendOpenRouter(settings)) {
    const resolvedModel = resolveBackendModel(settings);
    const backendModel =
      !strictArabic && resolvedModel !== 'meta-llama/llama-3.3-70b-instruct:free'
        ? 'google/gemma-3-27b-it:free'
        : resolvedModel;

    const failedChunkErrors: string[] = [];

    for (let currentIdx = 0; currentIdx < chunks.length; currentIdx += 1) {
      onProgress?.({
        currentChunk: currentIdx + 1,
        totalChunks: chunks.length,
        label:
          chunks.length > 1
            ? `استخراج الفروع والدروس (${currentIdx + 1} من ${chunks.length})...`
            : 'استخراج الفروع والدروس من الفهرس...',
      });

      const prompt = buildDeepCurriculumPrompt({
        subjectNameAr,
        subjectId,
        languageSchoolMode,
        chunkText: chunks[currentIdx],
        chunkIndex: currentIdx,
        totalChunks: chunks.length,
        tocOutline,
      });

      try {
        const raw = await callBackendOpenRouter({
          model: backendModel,
          jsonMode: true,
          maxTokens: 1800,
          timeoutMs: 28000,
          temperature: 0.1,
          top_p: DEFAULT_CHAT_TOP_P,
          messages: [
            { role: 'system', content: nonGeminiParserSystem },
            { role: 'user', content: prompt },
          ],
        });

        chunkOutputs.push(
          safeParseAiJson<RawChunkAnalysis>(raw || '', {
            summary: '',
            coverageAssessment: '',
            keyConcepts: [],
            studyRecommendations: [],
            branches: [],
          })
        );
      } catch (chunkErr) {
        const msg =
          chunkErr instanceof Error
            ? chunkErr.message
            : 'انتهت مهلة تحليل أحد أجزاء المصدر.';
        failedChunkErrors.push(msg);
      }
    }

    if (chunkOutputs.length === 0) {
      throw new Error(
        failedChunkErrors[0] ||
          'انتهت مهلة الخادم أثناء استخراج الفروع والدروس. يرجى المحاولة مرة أخرى.'
      );
    }
    if (failedChunkErrors.length > 0) {
      const mergedPartial = mergeBranchExtractions(chunkOutputs.map((r) => r.branches || []));
      const totalPartialLessons = mergedPartial.reduce((sum, b) => sum + b.lessons.length, 0);
      const partialSummary = chunkOutputs
        .map((r) => (r.summary || '').trim())
        .filter(Boolean)
        .slice(0, 3)
        .join(' ');
      return sanitizeCurriculumIfStrict({
        branches: mergedPartial,
        analysisSummary: partialSummary,
        analysisReport: {
          overview: partialSummary,
          coverageAssessment: `تم تحليل ${chunkOutputs.length} من ${chunks.length} أجزاء واستخراج ${mergedPartial.length} فروع و ${totalPartialLessons} درس.`,
          keyConcepts: Array.from(new Set(chunkOutputs.flatMap((r) => r.keyConcepts || []))).slice(0, 10),
          studyRecommendations: Array.from(
            new Set(chunkOutputs.flatMap((r) => r.studyRecommendations || []))
          ).slice(0, 4),
          branchesCount: mergedPartial.length,
          lessonsCount: totalPartialLessons,
          chunksAnalyzed: chunkOutputs.length,
        },
        partialWarning: `تم استكمال ${chunkOutputs.length} من ${chunks.length} أجزاء وتجاوز جزء بطيء لتفادي انقطاع الاتصال.`,
      });
    }
  } else {
    const apiKey = getRequiredGeminiKey(settings);
    const branchTitleDesc = requireEnglishTitles
      ? 'Exact top-level Branch or Unit title from the source Table of Contents strictly in English (e.g., "Unit 1: Algebra & Equations", "Trigonometry", "Aquatic Ecosystem", "Python Fundamentals"). Never create top-level branches from sub-topics, exercises, or revisions.'
      : 'عنوان الفرع أو الوحدة الرئيسية العليا فقط كما وردت في فهرس المصدر بدون أرقام صفحات، ودون تحويل العناوين الفرعية أو التمارين أو المراجعات إلى فروع مستقلة بالعربية';
    const lessonDesc = requireEnglishTitles
      ? 'Exact ordered list of individual lessons/topics belonging strictly under this parent branch in English (preserving original order, without page numbers).'
      : 'قائمة الدروس أو الموضوعات الفردية التابعة بدقة لهذا الفرع الأب كما وردت في المصدر وبنفس ترتيبها وعناوينها الدقيقة بدون أرقام صفحات';

    const schema = {
      type: 'OBJECT',
      properties: {
        summary: {
          type: 'STRING',
          description: 'ملخص تحليلي دقيق وموجز يوضح الفروع والمحاور الأساسية التي غطاها هذا الجزء',
        },
        coverageAssessment: {
          type: 'STRING',
          description: 'تقييم تغطية المصدر (مثلاً: كتاب منهج شامل أو ملزمة وحدة أو فهرس موضوعات)',
        },
        keyConcepts: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'أهم المفاهيم والقواعد والمهارات المحورية المستخرجة من هذا الجزء',
        },
        studyRecommendations: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'توصيات عملية للطالب حول كيفية مذاكرة وفهم موضوعات هذا الجزء بكفاءة',
        },
        branches: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              title: {
                type: 'STRING',
                description: branchTitleDesc,
              },
              lessons: {
                type: 'ARRAY',
                items: { type: 'STRING' },
                description: lessonDesc,
              },
            },
            required: ['title', 'lessons'],
          },
        },
      },
      required: ['summary', 'coverageAssessment', 'keyConcepts', 'studyRecommendations', 'branches'],
    };

    const systemInstruction = strictArabic
      ? `${STRICT_ARABIC_SYSTEM_INSTRUCTION}

أنت محلل فهرس صارم لمناهج البكالوريا المصرية ولست مبدعاً لتقسيمات جديدة.
التزم حرفياً بالتالي:
1. استخرج فقط الفروع أو الوحدات الرئيسية العليا المذكورة صراحةً في فهرس المصدر أو عناوين الوحدات الكبرى. إذا احتوى المصدر على أربع وحدات مثلاً، فأرجع تلك الفروع الأربع فقط دون زيادة.
2. يُمنع منعاً باتاً تقسيم الموضوعات الفرعية أو التدريبات أو المراجعات أو العناوين الثانوية إلى فروع رئيسية جديدة.
3. ضع جميع الدروس بدقة تحت فرعها الأب الصحيح مع الحفاظ على عناوينها بالعامية المصرية وبنفس ترتيبها الأصلي في المصدر دون اختراع أو حذف.
4. يُمنع منعاً باتاً كتابة أي كلمة إنجليزية أو حرف لاتيني في الملخص أو المفاهيم أو التوصيات أو الفروع أو الدروس، واكتبها بالعامية المصرية الواضحة بدون فصحى.`
      : requireEnglishTitles
        ? `أنت محلل فهرس صارم (Strict Table-of-Contents Parser) لمناهج البكالوريا المصرية (مدارس اللغات - Language Schools) ولست مبدعاً لتقسيمات جديدة.
التزم حرفياً بالتالي:
1. استخرج فقط الفروع أو الوحدات الرئيسية العليا (Top-level Branches/Units) المذكورة صراحةً في فهرس المصدر أو عناوين الوحدات الكبرى. إذا كان الفهرس يضم 4 وحدات/فروع مثلاً، فأرجع تلك الوحدات الـ 4 فقط.
2. ممنوع تقسيم الموضوعات الفرعية أو التدريبات أو المراجعات أو العناوين الثانوية إلى فروع رئيسية مستقلة.
3. ضع جميع الدروس بدقة تحت فرعها الأب الصحيح بنفس ترتيبها الأصلي في المصدر.
4. قاعدة لغة صارمة: يجب كتابة جميع قيم branches[].title و branches[].lessons[] باللغة الإنجليزية الأكاديمية فقط (مع الحفاظ على العناوين الإنجليزية الدقيقة أو ترجمة العناوين العربية إلى مصطلحها الإنجليزي العلمي المعتمد في مدارس اللغات المصرية).`
        : `أنت محلل فهرس صارم (Strict Table-of-Contents Parser) لمناهج البكالوريا المصرية ولست مبدعاً لتقسيمات جديدة.
التزم حرفياً بالتالي:
1. استخرج فقط الفروع أو الوحدات الرئيسية العليا (Top-level Branches/Units) المذكورة صراحةً في فهرس المصدر أو عناوين الوحدات الكبرى. إذا احتوى المصدر على 4 وحدات/فروع مثلاً، فأرجع تلك الفروع الـ 4 فقط دون زيادة.
2. ممنوع منعاً باتاً تقسيم الموضوعات الفرعية أو التدريبات أو المراجعات أو العناوين الثانوية إلى فروع رئيسية جديدة.
3. ضع جميع الدروس بدقة تحت فرعها الأب الصحيح مع الحفاظ على عناوينها الدقيقة (عربي أو إنجليزي) وبنفس ترتيبها الأصلي في المصدر دون اختراع أو حذف.`;

    const concurrency = 3;
    const resultsArray: RawChunkAnalysis[] = new Array(chunks.length);
    let nextIndex = 0;

    const worker = async () => {
      while (nextIndex < chunks.length) {
        const currentIdx = nextIndex;
        nextIndex += 1;

        const prompt = buildDeepCurriculumPrompt({
          subjectNameAr,
          subjectId,
          languageSchoolMode,
          chunkText: chunks[currentIdx],
          chunkIndex: currentIdx,
          totalChunks: chunks.length,
          tocOutline,
        });

        const { result: raw } = await callGeminiWithDirectFallback({
          primaryModel: model,
          fallbackModel: DEFAULT_GEMINI_MODEL,
          maxAttempts: 2,
          timeoutMs: 30000,
          operation: (activeModel) =>
            callGeminiDirect({
              apiKey,
              model: activeModel,
              systemInstruction,
              parts: [{ text: prompt }],
              responseMimeType: 'application/json',
              responseSchema: schema,
              temperature: DEFAULT_CHAT_TEMPERATURE,
              topP: DEFAULT_CHAT_TOP_P,
              thinkingLevel:
                activeModel.startsWith('gemini-4')
                  ? 'MEDIUM'
                  : activeModel.startsWith('gemini-3')
                    ? 'LOW'
                    : undefined,
            }),
        });

        resultsArray[currentIdx] = safeParseAiJson<RawChunkAnalysis>(raw || '', {
          summary: '',
          coverageAssessment: '',
          keyConcepts: [],
          studyRecommendations: [],
          branches: [],
        });
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, chunks.length) }, () => worker())
    );
    chunkOutputs.push(...resultsArray);
  }

  const mergedBranches = mergeBranchExtractions(
    chunkOutputs.map((r) => r.branches || [])
  );
  const totalLessons = mergedBranches.reduce((sum, b) => sum + b.lessons.length, 0);

  const dedupeList = (items: string[], maxCount: number): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of items) {
      const clean = (raw || '').trim();
      const key = clean.toLowerCase();
      if (clean && !seen.has(key)) {
        seen.add(key);
        out.push(clean);
        if (out.length >= maxCount) break;
      }
    }
    return out;
  };

  const uniqueSummaries = dedupeList(
    chunkOutputs.map((r) => r.summary || ''),
    4
  );
  const overview = uniqueSummaries.join(' ').trim();
  const coverageAssessment =
    chunkOutputs.find((r) => (r.coverageAssessment || '').trim())?.coverageAssessment?.trim() ||
    `تم فحص ${chunks.length} ${chunks.length === 1 ? 'جزء' : 'أجزاء'} واستخراج ${mergedBranches.length} فروع و ${totalLessons} درس.`;

  const keyConcepts = dedupeList(
    chunkOutputs.flatMap((r) => r.keyConcepts || []),
    10
  );
  const studyRecommendations = dedupeList(
    chunkOutputs.flatMap((r) => r.studyRecommendations || []),
    4
  );

  const analysisReport: SourceAnalysisReport = {
    overview,
    coverageAssessment,
    keyConcepts,
    studyRecommendations,
    branchesCount: mergedBranches.length,
    lessonsCount: totalLessons,
    chunksAnalyzed: chunks.length,
  };

  return sanitizeCurriculumIfStrict({
    branches: mergedBranches,
    analysisSummary: overview,
    analysisReport,
  });
}

export async function generateSmartSchedule(params: {
  settings: AppSettings;
  examDate: string;
  dailyHours: number;
  languageSchoolMode?: boolean;
  subjectsSummary: Array<{
    id: SubjectId;
    nameAr: string;
    branches: Array<{ title: string; lessons: string[] }>;
  }>;
}): Promise<ScheduleDay[]> {
  const {
    settings,
    examDate,
    dailyHours,
    languageSchoolMode = true,
    subjectsSummary,
  } = params;

  let rawDays: Array<{
    dayIndex?: number;
    dateLabel?: string;
    focusTheme?: string;
    tasks?: Array<{
      subjectId?: string;
      branchTitle?: string;
      lessonTitle?: string;
      modeId?: string;
      durationMinutes?: number;
      notes?: string;
    }>;
  }> = [];

  const validSubs = OFFICIAL_SUBJECTS.map((s) => s.id).join(', ');
  const validModesList = STUDY_MODES.map((m) => m.id).join(', ');
  const hasAnyStrictArabic = subjectsSummary.some((s) =>
    isStrictArabicSubject(s.nameAr, s.id)
  );
  const allStrictArabic =
    subjectsSummary.length > 0 &&
    subjectsSummary.every((s) => isStrictArabicSubject(s.nameAr, s.id));
  const strictArabicScheduleRule = hasAnyStrictArabic
    ? '\n- لمواد (الفلسفة والمنطق، اللغة العربية، التاريخ، التربية الدينية): يُمنع منعاً باتاً كتابة أي كلمات إنجليزية أو حروف لاتينية داخل أسماء الفروع أو الدروس أو الملاحظات أو عناوين الأيام الخاصة بها؛ اكتبها بالعامية المصرية البسيطة الخالصة فقط بدون فصحى.'
    : '';

  if (settings.provider === 'ollama') {
    const stemNote =
      !allStrictArabic && languageSchoolMode
        ? 'For math, science, and programming subjects, write branchTitle and lessonTitle strictly in English.'
        : '';
    const ollamaSys = allStrictArabic
      ? `${STRICT_ARABIC_SYSTEM_INSTRUCTION}\nأعد البنية المطلوبة لليوم والمهام بالعامية المصرية البسيطة الخالصة في النصوص الظاهرة: {"days":[{"dayIndex":1,"dateLabel":"اليوم 1","focusTheme":"...","tasks":[{"subjectId":"arabic","branchTitle":"...","lessonTitle":"...","modeId":"detailed","durationMinutes":45,"notes":"..."}]}]}.`
      : `أعد JSON فقط: {"days":[{"dayIndex":1,"dateLabel":"اليوم 1","focusTheme":"...","tasks":[{"subjectId":"...","branchTitle":"...","lessonTitle":"...","modeId":"...","durationMinutes":45,"notes":"..."}]}]}. subjectId من: ${validSubs}. modeId من: ${validModesList}. ${stemNote}`;
    const raw = await callOllamaChat(
      settings,
      ollamaSys,
      `تاريخ الامتحان: ${examDate} | الساعات اليومية: ${dailyHours}\nالمواد: ${JSON.stringify(subjectsSummary)}${strictArabicScheduleRule}`,
      true
    );
    const parsed = safeParseAiJson<{ days?: typeof rawDays }>(raw, { days: [] });
    rawDays = parsed.days || [];
  } else {
    const model = resolveEffectiveModel(settings);
    const validModeLabels = STUDY_MODES.map((m) => `${m.id} (${m.label})`).join('، ');
    const englishStemNote =
      !allStrictArabic && languageSchoolMode
        ? '- لمواد (math, science, programming): اكتب branchTitle و lessonTitle باللغة الإنجليزية الأكاديمية فقط (نظام مدارس اللغات).'
        : '';

    const prompt = `أنشئ جدول مذاكرة يومي ذكي وواقعي لنظام البكالوريا المصرية (أولى ثانوي).
تاريخ الامتحان المستهدف: ${examDate}
ساعات المذاكرة المتاحة يومياً: ${dailyHours} ساعات (${dailyHours * 60} دقيقة يومياً).
أنشئ خطة من 7 أيام (أو حسب القرب من الامتحان، بحد أقصى 10 أيام متوازنة) تغطي المواد المختارة ودروسها المستخرجة.
المواد المختارة ودروسها:
${JSON.stringify(subjectsSummary, null, 2)}

القواعد:
- استخدم معرفات المواد التالية فقط في subjectId: ${validSubs}
- استخدم معرفات الأوضاع التالية فقط في modeId: ${validModeLabels}
${englishStemNote}${strictArabicScheduleRule}
- وزع المهام بين أوضاع الشرح ("detailed")، الملخص ("quick_review")، المراجعة الشاملة ("comprehensive_review")، بنك الأسئلة ("question_bank")، الاسكريبت ("script")، الامتحان ("exam")، أو الامتحان الشامل ("comprehensive_exam").
- لا تتجاوز مدة المهام اليومية الإجمالية (${dailyHours * 60} دقيقة) في اليوم الواحد.`;

    const jsonScheduleSystem = allStrictArabic
      ? `${STRICT_ARABIC_SYSTEM_INSTRUCTION}\nأعد كائن JSON منظم بالعامية المصرية البسيطة الخالصة لكل النصوص الظاهرة (عناوين الأيام، الفروع، الدروس، والملاحظات) بدون فصحى بهذا الشكل: {"days":[{"dayIndex":1,"dateLabel":"اليوم 1","focusTheme":"عنوان اليوم","tasks":[{"subjectId":"arabic","branchTitle":"النحو","lessonTitle":"الدرس","modeId":"detailed","durationMinutes":45,"notes":"ملاحظة"}]}]}`
      : 'أعد JSON فقط بهذا الشكل: {"days":[{"dayIndex":1,"dateLabel":"اليوم 1","focusTheme":"عنوان اليوم","tasks":[{"subjectId":"arabic","branchTitle":"النحو","lessonTitle":"الدرس","modeId":"detailed","durationMinutes":45,"notes":"ملاحظة"}]}]}';

    if (settings.provider === 'openai_compatible') {
      const raw = await callOpenAiCompatible({
        baseUrl: settings.openAiBaseUrl || '',
        apiKey: settings.openAiApiKey || '',
        model,
        systemInstruction: jsonScheduleSystem,
        userContent: prompt,
        jsonMode: true,
      });
      const parsed = safeParseAiJson<{ days?: typeof rawDays }>(raw, { days: [] });
      rawDays = parsed.days || [];
    } else if (shouldUseBackendOpenRouter(settings)) {
      const raw = await callBackendOpenRouter({
        model: resolveBackendModel(settings),
        jsonMode: true,
        messages: [
          {
            role: 'system',
            content: jsonScheduleSystem,
          },
          { role: 'user', content: prompt },
        ],
      });
      const parsed = safeParseAiJson<{ days?: typeof rawDays }>(raw, { days: [] });
      rawDays = parsed.days || [];
    } else {
      const apiKey = getRequiredGeminiKey(settings);
      const scheduleSchema = {
        type: 'OBJECT',
        properties: {
          days: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                dayIndex: { type: 'INTEGER' },
                dateLabel: { type: 'STRING' },
                focusTheme: { type: 'STRING' },
                tasks: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      subjectId: { type: 'STRING' },
                      branchTitle: { type: 'STRING' },
                      lessonTitle: { type: 'STRING' },
                      modeId: { type: 'STRING' },
                      durationMinutes: { type: 'INTEGER' },
                      notes: { type: 'STRING' },
                    },
                    required: [
                      'subjectId',
                      'branchTitle',
                      'lessonTitle',
                      'modeId',
                      'durationMinutes',
                    ],
                  },
                },
              },
              required: ['dayIndex', 'dateLabel', 'focusTheme', 'tasks'],
            },
          },
        },
        required: ['days'],
      };

      const { result: raw } = await callGeminiWithDirectFallback({
        primaryModel: model,
        fallbackModel: DEFAULT_GEMINI_MODEL,
        maxAttempts: 2,
        timeoutMs: 25000,
        operation: (activeModel) =>
          callGeminiDirect({
            apiKey,
            model: activeModel,
            systemInstruction: allStrictArabic
              ? `${STRICT_ARABIC_SYSTEM_INSTRUCTION}\nأنت مخطط دراسي خبير لطلاب البكالوريا المصرية. أنشئ جدولاً عملياً منظماً وموزوناً بالأوقات والأوضاع التسعة بالعامية المصرية البسيطة الخالصة فقط بدون فصحى وبدون أي كلمات إنجليزية.`
              : 'أنت مخطط دراسي خبير لطلاب البكالوريا المصرية. أنشئ جدولاً عملياً منظماً وموزوناً بالأوقات والأوضاع التسعة.',
            parts: [{ text: prompt }],
            responseMimeType: 'application/json',
            responseSchema: scheduleSchema,
            thinkingLevel:
              activeModel.startsWith('gemini-4') || activeModel.startsWith('gemini-3')
                ? 'LOW'
                : undefined,
          }),
      });

      const parsed = safeParseAiJson<{ days?: typeof rawDays }>(raw || '', { days: [] });
      rawDays = parsed.days || [];
    }
  }

  const validSubjectIds = new Set<string>(OFFICIAL_SUBJECTS.map((s) => s.id));
  const validModeIds = new Set<string>(STUDY_MODES.map((m) => m.id));

  return rawDays.map((day, dIdx) => ({
    dayIndex: day.dayIndex || dIdx + 1,
    dateLabel: allStrictArabic
      ? sanitizeStrictArabicOutput(day.dateLabel || '') || `اليوم ${dIdx + 1}`
      : day.dateLabel || `اليوم ${dIdx + 1}`,
    focusTheme: allStrictArabic
      ? sanitizeStrictArabicOutput(day.focusTheme || '') || 'مذاكرة وتطبيق'
      : day.focusTheme || 'مذاكرة وتطبيق',
    tasks: (day.tasks || []).map((task, tIdx) => {
      const resolvedSubjectId = (validSubjectIds.has(task.subjectId || '')
        ? task.subjectId
        : subjectsSummary[0]?.id || 'arabic') as SubjectId;
      const taskStrictArabic = isStrictArabicSubject(undefined, resolvedSubjectId);
      const branchRaw = task.branchTitle || 'عام';
      const lessonRaw = task.lessonTitle || 'مراجعة عامة';
      const notesRaw = task.notes || '';

      return {
        id: `task_${Date.now()}_${dIdx}_${tIdx}`,
        subjectId: resolvedSubjectId,
        branchTitle: taskStrictArabic
          ? sanitizeStrictArabicOutput(branchRaw) || 'عام'
          : branchRaw,
        lessonTitle: taskStrictArabic
          ? sanitizeStrictArabicOutput(lessonRaw) || 'مراجعة عامة'
          : lessonRaw,
        modeId: (validModeIds.has(task.modeId || '') ? task.modeId : 'detailed') as StudyModeId,
        durationMinutes: typeof task.durationMinutes === 'number' ? task.durationMinutes : 45,
        completed: false,
        notes: taskStrictArabic ? sanitizeStrictArabicOutput(notesRaw) : notesRaw,
      };
    }),
  }));
}

export interface TeacherChatTurnResult {
  text: string;
  toolCalls: WebsiteControlCommand[];
  tool_calls?: unknown[];
}

export async function sendTeacherChatTurn(params: {
  settings: AppSettings;
  systemInstruction: string;
  messages: Array<{ role: 'user' | 'model'; content: string }>;
  activeSources?: SourceItem[];
  subjectId?: SubjectId;
  subjectNameAr?: string;
  branchTitle?: string;
  lessonTitle?: string;
  researchBrief?: string;
}): Promise<TeacherChatTurnResult> {
  assertStudyAllowedDuringPomodoro();
  const {
    settings,
    systemInstruction,
    messages,
    activeSources,
    subjectId,
    subjectNameAr,
    branchTitle,
    lessonTitle,
    researchBrief,
  } = params;
  const turns = normalizeTeacherChatTurns(messages);
  if (turns.length === 0) {
    throw new Error('يرجى كتابة سؤالك أو رسالتك أولاً.');
  }

  const lastUserIdx = turns.reduce(
    (acc, t, idx) => (t.role === 'user' ? idx : acc),
    -1
  );
  const latestUserQuery = lastUserIdx >= 0 ? turns[lastUserIdx].content : '';

  const baseSystemInstruction = enforceEgyptianDialectSystemPrompt(
    systemInstruction,
    true
  );
  const strictArabic =
    isStrictArabicSubject(subjectNameAr, subjectId) ||
    isStrictArabicPrompt(baseSystemInstruction);
  const webImageForbidden = isWebImageForbiddenSubject(subjectNameAr, subjectId);
  const arabicSubjectActive = isArabicSubjectContext(
    subjectNameAr,
    subjectId,
    branchTitle,
    lessonTitle,
    latestUserQuery
  );
  const visualCitationBlock = buildVisualAndCitationInstructions({
    activeSources,
    strictArabic,
    subjectId,
    subjectNameAr,
    includeDiagrams: true,
    includeWebImages: !webImageForbidden,
    isTeacherChat: true,
  });
  const teacherSysParts = [baseSystemInstruction];
  if (
    arabicSubjectActive &&
    !baseSystemInstruction.includes(ARABIC_GRAMMAR_ACCURACY_RULE)
  ) {
    teacherSysParts.push(ARABIC_GRAMMAR_ACCURACY_RULE);
  }
  if (visualCitationBlock) {
    teacherSysParts.push(visualCitationBlock);
  }
  const effectiveSystemInstruction = teacherSysParts.filter(Boolean).join('\n\n');

  const matchedImages = resolveAttachedImages({
    activeSources,
    lessonTitle,
    branchTitle,
    userQuery: latestUserQuery,
    strictArabic,
    maxImages: 4,
  });
  const ollamaLastUserImages = matchedImages
    .map((img) => parseDataUrlBase64(img.dataUrl)?.data)
    .filter((d): d is string => Boolean(d));

  const finalizeTeacherText = (
    rawClean: string,
    commands: WebsiteControlCommand[],
    rawOriginal: string
  ): string => {
    const candidate =
      rawClean ||
      (commands.length > 0
        ? strictArabic
          ? describeWebsiteCommandStrictEgyptian(commands[0])
          : describeWebsiteCommandEgyptian(commands[0])
        : rawOriginal);
    const cleaned = strictArabic
      ? sanitizeStrictArabicOutput(candidate)
      : sanitizeForeignTokenizerGlitches(candidate);
    const finalOutput = webImageForbidden ? stripWebImageDirectives(cleaned) : cleaned;
    if (finalOutput) return finalOutput;
    return commands.length > 0
      ? strictArabic
        ? describeWebsiteCommandStrictEgyptian(commands[0])
        : describeWebsiteCommandEgyptian(commands[0])
      : candidate;
  };

  if (settings.provider === 'ollama') {
    const base = (settings.ollamaBaseUrl || 'http://localhost:11434').replace(/\/+$/, '');
    const model = settings.customModelId.trim() || settings.modelId || 'llama3.2';
    const resp = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        options: {
          temperature: DEFAULT_CHAT_TEMPERATURE,
          top_p: DEFAULT_CHAT_TOP_P,
        },
        messages: [
          { role: 'system', content: effectiveSystemInstruction },
          ...turns.map((t, idx) => ({
            role: t.role === 'model' ? 'assistant' : 'user',
            content: t.content,
            ...(idx === lastUserIdx && ollamaLastUserImages.length > 0
              ? { images: ollamaLastUserImages }
              : {}),
          })),
        ],
      }),
    });
    const data = await parseSafeJsonResponse<{ message?: { content?: string } }>(
      resp,
      'تعذر الاتصال بـ Ollama. تأكد من تشغيل Ollama محلياً وتفعيل CORS'
    );
    const reply = (data?.message?.content || '').trim();
    if (!reply) throw new Error('لم يُرجع المعلم أي رد.');
    const extracted = extractWebsiteCommandsFromText(reply);
    return {
      text: finalizeTeacherText(extracted.cleanText, extracted.commands, reply),
      toolCalls: extracted.commands,
    };
  }

  const model = resolveEffectiveModel(settings);

  if (settings.provider === 'openai_compatible') {
    const cleanUrl = validateExternalOpenAiUrl(settings.openAiBaseUrl || '');
    const key = (settings.openAiApiKey || '').trim();
    if (!key) {
      throw new Error('يرجى إدخال مفتاح الـ API الخاص بالمزود في صفحة الإعدادات.');
    }
    const resp = await fetch(`${cleanUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        temperature: DEFAULT_CHAT_TEMPERATURE,
        top_p: DEFAULT_CHAT_TOP_P,
        messages: [
          { role: 'system', content: effectiveSystemInstruction },
          ...turns.map((t, idx) => ({
            role: t.role === 'model' ? 'assistant' : 'user',
            content:
              idx === lastUserIdx && matchedImages.length > 0
                ? buildOpenAiMultimodalContent(t.content, matchedImages, strictArabic)
                : t.content,
          })),
        ],
      }),
    });
    const data = await parseSafeJsonResponse<{
      choices?: Array<{ message?: { content?: string; tool_calls?: unknown[] } }>;
    }>(resp, 'خطأ في قراءة استجابة المزود الخارجي');
    const rawToolCalls = data?.choices?.[0]?.message?.tool_calls;
    const reply = (data?.choices?.[0]?.message?.content || '').trim();
    const extracted = extractWebsiteCommandsFromText(reply);
    const merged = dedupeWebsiteCommands([
      ...parseRawToolCallsArray(rawToolCalls),
      ...extracted.commands,
    ]);
    if (!reply && merged.length === 0) throw new Error('لم يُرجع المزود أي رد.');
    return {
      text: finalizeTeacherText(extracted.cleanText, merged, reply),
      toolCalls: merged,
      tool_calls: Array.isArray(rawToolCalls) ? rawToolCalls : undefined,
    };
  }

  if (shouldUseBackendOpenRouter(settings)) {
    const hasVerifiedBrief = Boolean((researchBrief || '').trim());
    const backendResult = await callBackendOpenRouterWithTools({
      model: resolveBackendModel(settings),
      temperature: DEFAULT_CHAT_TEMPERATURE,
      top_p: DEFAULT_CHAT_TOP_P,
      frequency_penalty: STAGE2_FREQUENCY_PENALTY,
      presence_penalty: STAGE2_PRESENCE_PENALTY,
      enableWebsiteControl: true,
      preferOpenRouterFirst: hasVerifiedBrief,
      messages: [
        { role: 'system', content: effectiveSystemInstruction },
        ...turns.map((t, idx) => ({
          role: (t.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user',
          content:
            idx === lastUserIdx && matchedImages.length > 0
              ? buildOpenAiMultimodalContent(t.content, matchedImages, strictArabic)
              : t.content,
        })),
      ],
    });
    return {
      ...backendResult,
      text: finalizeTeacherText(
        backendResult.text,
        backendResult.toolCalls,
        backendResult.text
      ),
    };
  }

  const apiKey = getRequiredGeminiKey(settings);
  const contents = turns.map((t, idx) => ({
    role: t.role,
    parts:
      idx === lastUserIdx && matchedImages.length > 0
        ? buildGeminiPartsWithImages(t.content, matchedImages, strictArabic)
        : [{ text: t.content }],
  }));

  const { result } = await callGeminiWithDirectFallback({
    primaryModel: model,
    fallbackModel: DEFAULT_GEMINI_MODEL,
    maxAttempts: 2,
    timeoutMs: 30000,
    operation: (activeModel) =>
      callGeminiDirect({
        apiKey,
        model: activeModel,
        systemInstruction: effectiveSystemInstruction,
        contents,
        thinkingLevel:
          activeModel.startsWith('gemini-4') || activeModel.startsWith('gemini-3')
            ? 'LOW'
            : undefined,
      }),
  });

  if (!result) {
    throw new Error('لم يتمكن المعلم من توليد رد. حاول مرة أخرى.');
  }
  const extracted = extractWebsiteCommandsFromText(result);
  return {
    text: finalizeTeacherText(extracted.cleanText, extracted.commands, result),
    toolCalls: extracted.commands,
  };
}

export interface ScrapedExternalSource {
  title: string;
  content: string;
  url: string;
  sourceType: 'web_article';
}

export async function scrapeExternalSourceUrl(
  url: string
): Promise<ScrapedExternalSource> {
  const resp = await fetch('/api/scrape-source', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: url.trim() }),
  });

  const data = await parseSafeJsonResponse<Partial<ScrapedExternalSource> & { error?: string }>(
    resp,
    'تعذر جلب محتوى المقال أو الموقع الخارجي'
  );

  const content = (data?.content || '').trim();
  if (!content) {
    throw new Error(data?.error || 'لم يتم استخراج أي نص مقروء من هذا الرابط.');
  }

  return {
    title: (data?.title || '').trim() || url.trim(),
    content,
    url: (data?.url || url).trim(),
    sourceType: 'web_article',
  };
}

export interface SnapSolveTurnResult {
  text: string;
  usedSourcesCount: number;
  matchedExcerptsCount: number;
  isIncomplete?: boolean;
  missingQuestionNumbers?: number[];
  model?: string;
  provider?: string;
}

export function formatExtractedQuestionsForOpenRouter(
  extraction: ExtractedSnapQuestionsResult
): string {
  const blocks: string[] = [];

  if (extraction.questions.length > 1) {
    blocks.push(
      `عدد الأسئلة المستخرجة من الصور: ${extraction.questionCount}`,
      extraction.questions
        .map((q, idx) => `--- السؤال ${idx + 1} ---\n${q.trim()}`)
        .join('\n\n')
    );
  } else {
    blocks.push(extraction.extractedText.trim());
  }

  if (extraction.diagramDescription && extraction.diagramDescription.trim()) {
    blocks.push(`وصف الرسم/المعطيات البصرية:\n${extraction.diagramDescription.trim()}`);
  }

  if (extraction.visualCues && extraction.visualCues.trim()) {
    blocks.push(
      `ملاحظات بصرية في ورقة الأسئلة (تظليل/تسطير/دوائر — للعلم فقط مع ضرورة التحقق المنهجي المستقل):\n${extraction.visualCues.trim()}`
    );
  }

  return blocks.filter(Boolean).join('\n\n');
}

export async function extractSnapSolveImagesWithGemini(params: {
  images: string[];
  subjectNameAr?: string;
  strictArabic?: boolean;
}): Promise<ExtractedSnapQuestionsResult> {
  assertStudyAllowedDuringPomodoro();
  const validImages = (params.images || []).filter((img) => isValidSnapImageDataUrl(img));
  if (validImages.length === 0) {
    throw new Error('يرجى رفع صورة صالحة واحدة على الأقل.');
  }

  const resp = await fetch('/api/snap-solve/extract', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      images: validImages,
      subjectNameAr: params.subjectNameAr,
      strictArabic: params.strictArabic === true,
    }),
  });

  const data = await parseSafeJsonResponse<{
    ok?: boolean;
    questionCount?: number;
    extractedText?: string;
    questions?: string[];
    diagramDescription?: string;
    visualCues?: string;
    model?: string;
    provider?: string;
    error?: string;
  }>(resp, 'تعذر استخراج نص الأسئلة من الصورة عبر Gemini');

  const extractedText = (data?.extractedText || '').trim();
  const questions = Array.isArray(data?.questions)
    ? data.questions.map((q) => (typeof q === 'string' ? q.trim() : '')).filter(Boolean)
    : extractedText
      ? [extractedText]
      : [];

  if (!extractedText && questions.length === 0) {
    throw new Error('لم يتمكن Gemini من استخراج نص واضح من الصورة. جرّب صورة أوضح.');
  }

  const rawCount =
    typeof data?.questionCount === 'number' && Number.isFinite(data.questionCount)
      ? Math.round(data.questionCount)
      : questions.length;
  const questionCount = Math.max(1, rawCount, questions.length);

  return {
    questionCount,
    extractedText: extractedText || questions.join('\n\n'),
    questions: questions.length > 0 ? questions : [extractedText],
    diagramDescription:
      typeof data?.diagramDescription === 'string' ? data.diagramDescription.trim() : '',
    visualCues:
      typeof data?.visualCues === 'string' ? data.visualCues.trim() : '',
    model: data?.model,
    provider: data?.provider,
  };
}

export async function solveHomeworkMultimodal(params: {
  settings: AppSettings;
  subjectId: SubjectId;
  subjectNameAr: string;
  languageSchoolMode?: boolean;
  solveMode: SnapSolveMode;
  questionScope?: SnapQuestionScope;
  detectedQuestionCount?: number;
  activeSources: SourceItem[];
  messages: SnapSolveMessage[];
  researchBrief?: string;
  studentName?: string;
  isStrictArabicFlag?: boolean;
}): Promise<SnapSolveTurnResult> {
  assertStudyAllowedDuringPomodoro();
  const {
    settings,
    subjectId,
    subjectNameAr,
    languageSchoolMode = true,
    solveMode,
    questionScope = 'single',
    detectedQuestionCount,
    activeSources,
    messages,
    researchBrief,
    studentName,
    isStrictArabicFlag,
  } = params;

  const validMessages = messages.filter(
    (m) =>
      m &&
      (m.role === 'user' || m.role === 'model') &&
      (m.content.trim() ||
        m.extractedContext?.trim() ||
        m.imageDataUrl ||
        (Array.isArray(m.imageDataUrls) && m.imageDataUrls.length > 0))
  );
  if (validMessages.length === 0) {
    throw new Error('من فضلك أرفق صورة المسألة أو اكتب سؤالك أولاً.');
  }

  const latestUserMsg = [...validMessages].reverse().find((m) => m.role === 'user');
  const extractedContextAcrossHistory = validMessages
    .filter((m) => m.role === 'user' && m.extractedContext?.trim())
    .map((m) => m.extractedContext!.trim())
    .join('\n');

  const latestUserQuestion = [
    latestUserMsg?.content?.trim() || '',
    extractedContextAcrossHistory,
  ]
    .filter(Boolean)
    .join('\n');

  const isInitialOrExtractedTurn =
    validMessages.length === 1 || Boolean(latestUserMsg?.extractedContext?.trim());
  const effectiveExpectedQuestionCount = isInitialOrExtractedTurn
    ? inferExpectedQuestionCount(latestUserQuestion, detectedQuestionCount)
    : undefined;

  const promptPlan = buildSnapSolveSystemPrompt({
    basePersona: settings.systemInstruction,
    subjectId,
    subjectNameAr,
    languageSchoolMode,
    solveMode,
    questionScope,
    detectedQuestionCount: effectiveExpectedQuestionCount ?? detectedQuestionCount,
    activeSources,
    userQuestion: latestUserQuestion,
    researchBrief,
    studentName,
    isStrictArabicFlag,
  });

  const citationBlock = buildVisualAndCitationInstructions({
    activeSources,
    strictArabic: promptPlan.strictArabic,
    subjectId,
    subjectNameAr,
    includeDiagrams: false,
    includeWebImages: false,
    isTeacherChat: false,
  });

  const snapWebImageForbidden = isWebImageForbiddenSubject(subjectNameAr, subjectId);
  const snapArabicActive = isArabicSubjectContext(
    subjectNameAr,
    subjectId,
    latestUserQuestion
  );

  const snapSysParts = [promptPlan.systemInstruction];
  if (
    snapArabicActive &&
    !promptPlan.systemInstruction.includes(ARABIC_GRAMMAR_ACCURACY_RULE)
  ) {
    snapSysParts.push(ARABIC_GRAMMAR_ACCURACY_RULE);
  }
  if (citationBlock) {
    snapSysParts.push(citationBlock);
  }
  const effectiveSystemInstruction = snapSysParts.filter(Boolean).join('\n\n');

  const finalizeSnapText = (raw: string): string => {
    const clean = (raw || '').trim();
    if (!clean) return '';
    const sanitized = promptPlan.strictArabic
      ? sanitizeStrictArabicOutput(clean)
      : sanitizeForeignTokenizerGlitches(clean);
    return snapWebImageForbidden ? stripWebImageDirectives(sanitized) : sanitized;
  };

  const buildTextBodyForMessage = (msg: SnapSolveMessage): string => {
    const userNote = msg.content.trim();
    const extracted = (msg.extractedContext || '').trim();
    if (msg.role === 'user' && extracted) {
      const header = msg.attachmentSummary
        ? promptPlan.strictArabic
          ? 'المحتوى المستخرج من الملف المرفق:'
          : `المحتوى المستخرج من الملف المرفق (${msg.attachmentSummary.fileName}):`
        : questionScope === 'multi'
          ? 'النص والمعادلات المستخرجة من صور الأسئلة/الصفحة:'
          : 'النص والمعادلات المستخرجة من صورة المسألة:';
      const defaultRequest =
        solveMode === 'fast'
          ? questionScope === 'multi'
            ? 'أجب عن جميع الأسئلة المستخرجة بسرعة بالإجابة النهائية المختصرة فقط سؤالاً بسؤال (### السؤال 1، ### السؤال 2، ...).'
            : 'أعطني الإجابة النهائية المختصرة مباشرة في سطور قليلة بدون خطوات مطولة.'
          : solveMode === 'model_answer'
            ? questionScope === 'multi'
              ? 'قدّم إجابة نموذجية كاملة وشاملة لجميع الأسئلة المستخرجة سؤالاً بسؤال (### السؤال 1، ### السؤال 2، ...) بكل القوانين والخطوات والتحقق بدون اختصار.'
              : 'قدّم أفضل وأشمل إجابة نموذجية كاملة للمسألة بكل المعطيات والقوانين والاشتقاقات والتحقق بدون اختصار.'
            : questionScope === 'multi'
              ? 'حل جميع الأسئلة المستخرجة خطوة بخطوة سؤالاً بسؤال (### السؤال 1، ### السؤال 2، ...).'
              : 'حل المسألة المستخرجة خطوة بخطوة بوضوح (الخطوة 1، الخطوة 2، ...) حتى الإجابة النهائية.';
      return `${userNote || defaultRequest}\n\n${header}\n${extracted}`;
    }

    return (
      userNote ||
      (msg.imageDataUrl || (msg.imageDataUrls && msg.imageDataUrls.length > 0)
        ? solveMode === 'fast'
          ? 'اقرأ المسألة اللي في الصورة دي وأعطني الإجابة النهائية المختصرة مباشرة في سطور قليلة.'
          : solveMode === 'model_answer'
            ? 'اقرأ المسألة اللي في الصورة دي وقدّم إجابة نموذجية كاملة وشاملة بكل المعطيات والقوانين والخطوات والتحقق بدون اختصار.'
            : 'اقرأ المسألة اللي في الصورة دي وحلها لي خطوة بخطوة بوضوح حتى الإجابة النهائية.'
        : '')
    );
  };

  const toOpenAiParts = (
    msg: SnapSolveMessage,
    preferTextOnlyFromExtraction = false
  ): string | Array<Record<string, unknown>> => {
    const textBody = buildTextBodyForMessage(msg);

    // Step B (OpenRouter): never re-send raw images once Gemini extracted the text/equations
    if (preferTextOnlyFromExtraction && msg.extractedContext?.trim()) {
      return textBody;
    }

    const msgImages =
      Array.isArray(msg.imageDataUrls) && msg.imageDataUrls.length > 0
        ? msg.imageDataUrls.filter((u) => isValidSnapImageDataUrl(u))
        : msg.imageDataUrl && isValidSnapImageDataUrl(msg.imageDataUrl)
          ? [msg.imageDataUrl]
          : [];

    if (msg.role === 'user' && msgImages.length > 0) {
      return [
        { type: 'text', text: textBody },
        ...msgImages.map((url) => ({
          type: 'image_url',
          image_url: { url: url.trim() },
        })),
      ];
    }
    return textBody;
  };

  if (settings.provider === 'ollama') {
    const base = (settings.ollamaBaseUrl || 'http://localhost:11434').replace(/\/+$/, '');
    const model = settings.customModelId.trim() || settings.modelId || 'llama3.2';
    const resp = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        options: {
          temperature: DEFAULT_CHAT_TEMPERATURE,
          top_p: DEFAULT_CHAT_TOP_P,
        },
        messages: [
          { role: 'system', content: effectiveSystemInstruction },
          ...validMessages.map((msg) => {
            const hasExtracted = Boolean(msg.extractedContext?.trim());
            const parsedImg =
              !hasExtracted && msg.role === 'user' && msg.imageDataUrl
                ? parseDataUrlBase64(msg.imageDataUrl)
                : null;
            return {
              role: msg.role === 'model' ? 'assistant' : 'user',
              content:
                buildTextBodyForMessage(msg) ||
                'اقرأ المسألة اللي في الصورة دي واشرحها حسب الوضع المختار.',
              ...(parsedImg ? { images: [parsedImg.data] } : {}),
            };
          }),
        ],
      }),
    });
    const data = await parseSafeJsonResponse<{ message?: { content?: string } }>(
      resp,
      'تعذر الاتصال بـ Ollama. تأكد من تشغيل Ollama محلياً وتفعيل CORS'
    );
    const reply = finalizeSnapText(data?.message?.content || '');
    if (!reply) throw new Error('لم يُرجع النموذج أي حل للمسألة.');
    return {
      text: reply,
      usedSourcesCount: promptPlan.usedSourcesCount,
      matchedExcerptsCount: promptPlan.matchedExcerptsCount,
    };
  }

  const model = resolveEffectiveModel(settings);
  const resolvedMaxTokens = getSnapSolveMaxTokens(solveMode);

  if (settings.provider === 'openai_compatible') {
    const cleanUrl = validateExternalOpenAiUrl(settings.openAiBaseUrl || '');
    const key = (settings.openAiApiKey || '').trim();
    if (!key) {
      throw new Error('يرجى إدخال مفتاح الـ API الخاص بالمزود في صفحة الإعدادات.');
    }
    const resp = await fetch(`${cleanUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        temperature: DEFAULT_CHAT_TEMPERATURE,
        top_p: DEFAULT_CHAT_TOP_P,
        max_tokens: resolvedMaxTokens,
        messages: [
          { role: 'system', content: effectiveSystemInstruction },
          ...validMessages.map((msg) => ({
            role: msg.role === 'model' ? 'assistant' : 'user',
            content: toOpenAiParts(msg, true),
          })),
        ],
      }),
    });
    const data = await parseSafeJsonResponse<{
      choices?: Array<{ message?: { content?: string } }>;
    }>(resp, 'خطأ في قراءة استجابة المزود الخارجي');
    const reply = finalizeSnapText(data?.choices?.[0]?.message?.content || '');
    if (!reply) throw new Error('لم يُرجع المزود أي حل للمسألة.');
    return {
      text: reply,
      usedSourcesCount: promptPlan.usedSourcesCount,
      matchedExcerptsCount: promptPlan.matchedExcerptsCount,
    };
  }

  if (shouldUseBackendOpenRouter(settings)) {
    const baseChatMessages: Array<{
      role: 'system' | 'user' | 'assistant';
      content: string | Array<Record<string, unknown>>;
    }> = [
      { role: 'system', content: effectiveSystemInstruction },
      ...validMessages.map((msg) => ({
        role: (msg.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user',
        content: toOpenAiParts(msg, true),
      })),
    ];

    const hasVerifiedBrief = Boolean((researchBrief || '').trim());
    const backendResult = await callBackendOpenRouterWithTools({
      model: resolveBackendModel(settings),
      temperature: DEFAULT_CHAT_TEMPERATURE,
      top_p: DEFAULT_CHAT_TOP_P,
      frequency_penalty: STAGE2_FREQUENCY_PENALTY,
      presence_penalty: STAGE2_PRESENCE_PENALTY,
      maxTokens: resolvedMaxTokens,
      enableWebsiteControl: false,
      preferHighReasoning: true,
      preferOpenRouterFirst: hasVerifiedBrief,
      expectedQuestionCount: effectiveExpectedQuestionCount,
      messages: baseChatMessages,
    });
    let reply = finalizeSnapText(backendResult.text);
    if (!reply) throw new Error('لم يُرجع الخادم أي حل للمسألة.');

    const initialCheck = verifySnapSolveCompleteness({
      text: reply,
      expectedQuestionCount: effectiveExpectedQuestionCount,
      finishReason: backendResult.truncated ? 'length' : backendResult.finishReason,
    });

    let finalCheck = initialCheck;
    if (!initialCheck.isComplete) {
      try {
        const continuationPrompt =
          initialCheck.missingQuestionNumbers.length > 0
            ? `الإجابة السابقة لم تكتمل أو توقفت قبل إنهاء جميع الأسئلة. أكمل الحل مباشرة بدون تكرار ما تمت الإجابة عنه بالفعل، وتأكد من حل الأسئلة المتبقية بالأرقام: (${initialCheck.missingQuestionNumbers.join('، ')}) حتى النهاية.`
            : 'الإجابة السابقة توقفت في منتصف الجملة قبل اكتمال الحل. أكمل مباشرة من حيث توقفت دون إعادة كتابة الأجزاء السابقة حتى تصل للإجابة النهائية الكاملة.';

        const contResult = await callBackendOpenRouterWithTools({
          model: resolveBackendModel(settings),
          temperature: DEFAULT_CHAT_TEMPERATURE,
          top_p: DEFAULT_CHAT_TOP_P,
          frequency_penalty: STAGE2_FREQUENCY_PENALTY,
          presence_penalty: STAGE2_PRESENCE_PENALTY,
          maxTokens: Math.max(2048, resolvedMaxTokens),
          enableWebsiteControl: false,
          preferHighReasoning: true,
          preferOpenRouterFirst: hasVerifiedBrief,
          messages: [
            ...baseChatMessages,
            { role: 'assistant', content: reply },
            { role: 'user', content: continuationPrompt },
          ],
        });
        const contText = finalizeSnapText(contResult.text);
        if (contText) {
          reply = `${reply}\n\n${contText}`;
          finalCheck = verifySnapSolveCompleteness({
            text: reply,
            expectedQuestionCount: effectiveExpectedQuestionCount,
            finishReason: contResult.truncated ? 'length' : contResult.finishReason,
          });
        }
      } catch {
        // Keep the initial response cleanly if continuation fails
      }
    }

    return {
      text: reply,
      usedSourcesCount: promptPlan.usedSourcesCount,
      matchedExcerptsCount: promptPlan.matchedExcerptsCount,
      isIncomplete: !finalCheck.isComplete,
      missingQuestionNumbers: finalCheck.missingQuestionNumbers,
      model: backendResult.model,
      provider: backendResult.provider,
    };
  }

  const apiKey = getRequiredGeminiKey(settings);
  const contents = validMessages.map((msg) => {
    const parts: GeminiPart[] = [];
    if (msg.role === 'user' && !msg.extractedContext?.trim()) {
      const msgImages =
        Array.isArray(msg.imageDataUrls) && msg.imageDataUrls.length > 0
          ? msg.imageDataUrls
          : msg.imageDataUrl
            ? [msg.imageDataUrl]
            : [];
      for (const imgUrl of msgImages) {
        const parsedImg = parseDataUrlBase64(imgUrl);
        if (parsedImg) {
          parts.push({ inlineData: parsedImg });
        }
      }
    }
    const textBody = buildTextBodyForMessage(msg);
    if (textBody) {
      parts.push({ text: textBody });
    }
    return {
      role: msg.role,
      parts,
    };
  });

  const { result } = await callGeminiWithDirectFallback({
    primaryModel: model,
    fallbackModel: DEFAULT_GEMINI_MODEL,
    maxAttempts: 2,
    timeoutMs: 35000,
    operation: (activeModel) =>
      callGeminiDirect({
        apiKey,
        model: activeModel,
        systemInstruction: effectiveSystemInstruction,
        contents,
        thinkingLevel:
          activeModel.startsWith('gemini-4') || activeModel.startsWith('gemini-3')
            ? 'LOW'
            : undefined,
      }),
  });

  const reply = finalizeSnapText(result);
  if (!reply) {
    throw new Error('لم يتمكن الذكاء الاصطناعي من حل المسألة. حاول مرة أخرى.');
  }

  return {
    text: reply,
    usedSourcesCount: promptPlan.usedSourcesCount,
    matchedExcerptsCount: promptPlan.matchedExcerptsCount,
  };
}

export async function generateFlashcardsDeck(params: {
  settings: AppSettings;
  subjectId: SubjectId;
  subjectNameAr: string;
  selectedSources: SourceItem[];
  topicName?: string;
  cardCount: FlashcardCountOption;
  systemPromptOverride?: string;
  sourceCharLimit?: number;
}): Promise<{
  cards: FlashcardItem[];
  usedSourcesCount: number;
  matchedExcerptsCount: number;
  strictArabic: boolean;
}> {
  assertStudyAllowedDuringPomodoro();
  const {
    settings,
    subjectId,
    subjectNameAr,
    selectedSources,
    topicName,
    cardCount,
    systemPromptOverride,
    sourceCharLimit = FLASHCARDS_MAX_SOURCE_CHARS,
  } = params;
  const languageSchoolMode = settings.languageSchoolMode ?? true;
  const plan = buildFlashcardsGenerationPrompt({
    subjectId,
    subjectNameAr,
    languageSchoolMode,
    selectedSources,
    topicName,
    cardCount,
    systemPromptOverride,
    sourceCharLimit,
  });

  const fallbackTag =
    (topicName || '').trim() ||
    selectedSources[0]?.title?.trim() ||
    subjectNameAr;

  let rawResponse = '';

  if (settings.provider === 'ollama') {
    rawResponse = await callOllamaChat(
      settings,
      plan.systemInstruction,
      plan.userPrompt,
      true,
      undefined,
      DEFAULT_CHAT_TEMPERATURE
    );
  } else if (settings.provider === 'openai_compatible') {
    rawResponse = await callOpenAiCompatible({
      baseUrl: settings.openAiBaseUrl || '',
      apiKey: settings.openAiApiKey || '',
      model: resolveEffectiveModel(settings),
      systemInstruction: plan.systemInstruction,
      userContent: plan.userPrompt,
      jsonMode: true,
      temperature: DEFAULT_CHAT_TEMPERATURE,
      top_p: DEFAULT_CHAT_TOP_P,
    });
  } else if (shouldUseBackendOpenRouter(settings)) {
    rawResponse = await callBackendOpenRouter({
      model: resolveBackendModel(settings),
      temperature: DEFAULT_CHAT_TEMPERATURE,
      top_p: DEFAULT_CHAT_TOP_P,
      maxTokens: 4096,
      jsonMode: true,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: plan.systemInstruction },
        { role: 'user', content: plan.userPrompt },
      ],
    });
  } else {
    const apiKey = getRequiredGeminiKey(settings);
    const { result } = await callGeminiWithDirectFallback({
      primaryModel: resolveEffectiveModel(settings),
      fallbackModel: DEFAULT_GEMINI_MODEL,
      maxAttempts: 2,
      timeoutMs: 30000,
      operation: (activeModel) =>
        callGeminiDirect({
          apiKey,
          model: activeModel,
          systemInstruction: plan.systemInstruction,
          parts: [{ text: plan.userPrompt }],
          responseMimeType: 'application/json',
          thinkingLevel:
            activeModel.startsWith('gemini-4') || activeModel.startsWith('gemini-3')
              ? 'LOW'
              : undefined,
        }),
    });
    rawResponse = result;
  }

  const cards = extractFlashcardsFromResponse(rawResponse, {
    strictArabic: plan.strictArabic,
    fallbackTag,
    maxCount: cardCount,
  });

  if (cards.length === 0) {
    console.error('[Flashcards] AI response could not be parsed into cards:', rawResponse);
    throw new Error('تعذر استخراج بطاقات صالحة من رد الذكاء الاصطناعي. حاول مرة أخرى أو حدد مصدراً آخر.');
  }

  return {
    cards,
    usedSourcesCount: plan.usedSourcesCount,
    matchedExcerptsCount: plan.matchedExcerptsCount,
    strictArabic: plan.strictArabic,
  };
}

const PAGE_IMAGE_PLACEHOLDER_RE = /\[صفحة مصوّرة أو تحتوي على رسومات وأشكال توضيحية\]/g;

function cleanExtractedPageTextForSummary(rawText?: string): string {
  return (rawText || '')
    .replace(PAGE_IMAGE_PLACEHOLDER_RE, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Builds strictly grounded system & user prompts for summarizing a single PDF/source page.
 * Intentionally accepts ONLY the actual extracted OCR/PDF text and/or rendered page image —
 * NEVER the PDF filename or book title — to prevent hallucinating topics from filenames.
 */
export function buildSourcePageSummaryPrompts(params: {
  pageNumber: number;
  pageText?: string;
  hasPageImage?: boolean;
  strictArabic?: boolean;
}): { systemInstruction: string; userPrompt: string } {
  const { pageNumber, hasPageImage = false, strictArabic = false } = params;
  const cleanText = cleanExtractedPageTextForSummary(params.pageText);
  const clippedText =
    cleanText.length > 5000 ? `${cleanText.slice(0, 5000).trim()}...` : cleanText;

  const systemParts = [
    STRICT_SOURCE_PAGE_SUMMARY_PROMPT,
    'ممنوع تماماً اختراع أو تخمين مواضيع غير موجودة فعلياً داخل هذه الصفحة: لا تقل أبداً إن صفحة فلسفة أو منطق أو علوم إنسانية تحتوي على «معادلات رياضية» أو «توزيع احتمالي» أو رموز رياضية إلا إذا كانت ظاهرة فعلياً في نص الصفحة أو صورتها.',
    strictArabic
      ? STRICT_ARABIC_SYSTEM_INSTRUCTION
      : 'اكتب جملة واحدة فقط بالعامية المصرية الواضحة والمختصرة بدون أي مقدمات أو نقاط أو علامات اقتباس، واترك مسافة واضحة حول كل كلمة إنجليزية (مثال: «قسم Algorithm و Python Functions»).',
  ];

  const userLines: string[] = [
    STRICT_SOURCE_PAGE_SUMMARY_PROMPT,
    `المطلوب: اكتب جملة واحدة مختصرة بالعامية المصرية توضّح محتوى صفحة ${pageNumber} الفعلي فقط.`,
  ];

  if (clippedText) {
    userLines.push(
      `النص الفعلي المستخرج من صفحة ${pageNumber}:\n"""\n${clippedText}\n"""`
    );
  }
  if (hasPageImage) {
    userLines.push(
      clippedText
        ? `مرفق أيضاً صورة صفحة ${pageNumber} الفعلية للتحقق من أي جداول أو رسومات أو عناوين داخل الصفحة.`
        : `مرفق صورة صفحة ${pageNumber} الفعلية. اقرأ محتواها المرئي بدقة ولخّصه في جملة واحدة مختصرة بالعامية المصرية.`
    );
  }
  userLines.push('أعد الجملة الواحدة مباشرة بدون مقدمات أو ترقيم أو أسطر إضافية.');

  return {
    systemInstruction: systemParts.join('\n\n'),
    userPrompt: userLines.join('\n\n'),
  };
}

function finalizeGroundedPageSummary(
  raw: string,
  strictArabic: boolean,
  options: {
    subjectId?: string;
    actualPageText?: string;
    pageNumber: number;
  }
): string {
  const singleLine = (raw || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/^[-*•#\d.\s]+/, '').trim())
    .filter(Boolean)[0] || '';
  const unquoted = singleLine
    .replace(/^[«"'"`]+|[»"'"`]+$/g, '')
    .trim();
  if (!unquoted) return '';
  const sanitized = strictArabic
    ? sanitizeStrictArabicOutput(unquoted)
    : sanitizeForeignTokenizerGlitches(unquoted);
  const spaced = normalizeMixedArabicEnglishSpacing(sanitized);
  return sanitizeHallucinatedPageCaption(spaced, {
    strictArabic,
    subjectId: options.subjectId,
    actualPageText: options.actualPageText,
    pageNumber: options.pageNumber,
  });
}

/**
 * Generates a strictly grounded 1-sentence Egyptian-Arabic summary for a single source page
 * using ONLY that page's actual extracted OCR/PDF text and/or rendered page image.
 * Never receives or relies on the PDF filename.
 */
export async function summarizeSourcePageContent(params: {
  settings: AppSettings;
  pageNumber: number;
  pageText?: string;
  pageImageDataUrl?: string | null;
  strictArabic?: boolean;
  subjectId?: string;
}): Promise<string> {
  const {
    settings,
    pageNumber,
    pageText,
    pageImageDataUrl,
    strictArabic = false,
    subjectId,
  } = params;

  const cleanText = cleanExtractedPageTextForSummary(pageText);
  const validImageUrl =
    pageImageDataUrl && isSafeSourceImageDataUrl(pageImageDataUrl)
      ? pageImageDataUrl.trim()
      : null;

  if (!cleanText && !validImageUrl) {
    return '';
  }

  const { systemInstruction, userPrompt } = buildSourcePageSummaryPrompts({
    pageNumber,
    pageText: cleanText,
    hasPageImage: Boolean(validImageUrl),
    strictArabic,
  });

  const openAiUserContent: string | Array<Record<string, unknown>> = validImageUrl
    ? [
        { type: 'text', text: userPrompt },
        { type: 'image_url', image_url: { url: validImageUrl } },
      ]
    : userPrompt;

  let rawResult = '';

  if (settings.provider === 'ollama') {
    const parsedImg = validImageUrl ? parseDataUrlBase64(validImageUrl) : null;
    rawResult = await callOllamaChat(
      settings,
      systemInstruction,
      userPrompt,
      false,
      parsedImg ? [parsedImg.data] : undefined,
      0.15
    );
  } else if (settings.provider === 'openai_compatible') {
    rawResult = await callOpenAiCompatible({
      baseUrl: settings.openAiBaseUrl || '',
      apiKey: settings.openAiApiKey || '',
      model: resolveEffectiveModel(settings),
      systemInstruction,
      userContent: openAiUserContent,
      temperature: 0.15,
    });
  } else if (shouldUseBackendOpenRouter(settings)) {
    rawResult = await callBackendOpenRouter({
      model: resolveBackendModel(settings),
      temperature: 0.15,
      maxTokens: 160,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: openAiUserContent },
      ],
    });
  } else {
    const apiKey = getRequiredGeminiKey(settings);
    const parts: GeminiPart[] = [{ text: userPrompt }];
    if (validImageUrl) {
      const parsedImg = parseDataUrlBase64(validImageUrl);
      if (parsedImg) {
        parts.push({
          inlineData: {
            mimeType: parsedImg.mimeType,
            data: parsedImg.data,
          },
        });
      }
    }
    const { result } = await callGeminiWithDirectFallback({
      primaryModel: resolveEffectiveModel(settings),
      fallbackModel: DEFAULT_GEMINI_MODEL,
      maxAttempts: 2,
      timeoutMs: 22000,
      operation: (activeModel) =>
        callGeminiDirect({
          apiKey,
          model: activeModel,
          systemInstruction,
          parts,
          temperature: 0.15,
          thinkingLevel:
            activeModel.startsWith('gemini-4') || activeModel.startsWith('gemini-3')
              ? 'MINIMAL'
              : undefined,
        }),
    });
    rawResult = result;
  }

  return finalizeGroundedPageSummary(rawResult, strictArabic, {
    subjectId,
    actualPageText: cleanText,
    pageNumber,
  });
}

export {
  fetchYouTubeTranscriptFromApi as fetchYouTubeTranscriptSource,
  type YouTubeTranscriptLookupResult as YouTubeTranscriptSource,
} from './sourceLookup';

