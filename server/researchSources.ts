import { GoogleGenAI } from '@google/genai';

export const RESEARCH_SOURCES_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
export const RESEARCH_SOURCES_FALLBACK_MODEL = 'gemini-3-flash';
export const RESEARCH_SOURCES_MAX_INPUT_CHARS = 125_000;
export const RESEARCH_SOURCES_MAX_QUERY_CHARS = 20_000;
export const RESEARCH_SOURCES_TIMEOUT_MS = 38_000;

export interface ResearchSourcesInput {
  subject?: unknown;
  branchTitle?: unknown;
  lessonTitle?: unknown;
  specificPart?: unknown;
  queryOrExtractedQuestions?: unknown;
  sourcesText?: unknown;
  mode?: unknown;
}

export interface SourceLessonVerifyCandidate {
  id?: unknown;
  title?: unknown;
  type?: unknown;
  content?: unknown;
  pageImages?: unknown;
}

export interface VerifySourcesForLessonInput {
  subject?: unknown;
  branchTitle?: unknown;
  lessonTitle?: unknown;
  specificPart?: unknown;
  siblingLessons?: unknown;
  sources?: unknown;
}

export interface VerifiedSourceLessonEntry {
  sourceId: string;
  containsLesson: boolean;
  confidence: number;
  matchedPages: number[];
  relevantExcerpt: string;
  reason: string;
  rejectedPages?: number[];
}

export interface VerifySourcesForLessonResult {
  ok: true;
  results: VerifiedSourceLessonEntry[];
  fallbackUsed: boolean;
  model?: string;
  provider?: string;
  reason?: string;
}

export interface ResearchSourcesResult {
  ok: true;
  researchBrief: string;
  outlineSections: string[];
  fallbackUsed: boolean;
  model?: string;
  provider?: string;
  reason?: string;
}

export type ResearchGeminiGenerateFn = (params: {
  model: string;
  systemInstruction: string;
  userPrompt: string;
  temperature: number;
  maxOutputTokens: number;
}) => Promise<string>;

const STRICT_ARABIC_SUBJECT_REGEX =
  /اللغة العربية|العربية|الفلسفة|المنطق|التاريخ|التربية الدينية|الدين|arabic|history|philosophy|religion/i;

export function isStrictArabicResearchSubject(subject: string): boolean {
  return STRICT_ARABIC_SUBJECT_REGEX.test((subject || '').trim());
}

function stripSourceWrapperTags(raw: string): string {
  return (raw || '')
    .replace(/---\s*\[?\s*(?:صفحة|page)\s*[\d٠-٩]+\s*\]?\s*---/gi, ' ')
    .replace(/\[\s*مصدر[^\]]{0,200}\]/gi, ' ')
    .replace(/\[\s*SOURCE_PAGE:[^\]]*\]/gi, ' ')
    .replace(/المصدر\s*:\s*[^\n]+/g, ' ')
    .replace(/صفحة\s*[\d٠-٩]+/g, ' ')
    .trim();
}

export function shouldResearchInEnglish(_params: {
  subject: string;
  lessonTitle?: string;
  specificPart?: string;
  queryOrExtractedQuestions?: string;
  sourcesText?: string;
}): boolean {
  // Policy: Stage 1 research briefs stay in clear Arabic (strict zero-Latin for humanities)
  // while non-humanities subjects preserve core English technical terms inside Arabic prose.
  return false;
}

/**
 * Parses the sequential numbered Table of Contents / major section outline produced by
 * Stage 1 Gemini research so Stage 2 can verify 100% end-to-end coverage and automatically
 * trigger Part 2 continuation when >= 4 major sections or uncovered later sections exist.
 */
export function extractOutlineSectionsFromBrief(researchBrief: string): string[] {
  const clean = (researchBrief || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  const seen = new Set<string>();
  const sections: string[] = [];

  const pushUnique = (rawTitle: string) => {
    const title = rawTitle
      .replace(/^[-*•]+\s*/, '')
      .replace(/^\d+[.)\-:]\s*/, '')
      .replace(/^\*\*(.+?)\*\*$/, '$1')
      .replace(/^__(.+?)__$/, '$1')
      .replace(/`+/g, '')
      .replace(/\s*\(صفح(?:ة|ات)[^)]*\)\s*$/i, '')
      .replace(/\s*\(p{1,2}\.?\s*[\d,\s–-]+\)\s*$/i, '')
      .trim();
    if (!title || title.length < 3 || title.length > 180) return;
    // Skip meta section headings of the research brief itself
    if (
      /^(?:فهرس\s+المحاور|ملخص\s+الحقائق|الحقائق\s+المنهجية|شروحات\s+وتريكات|التحقق\s+الدقيق|lesson\s+outline|verified\s+curriculum\s+facts|exam\s+tips|multiple-choice\s+verification)/i.test(
        title
      )
    ) {
      return;
    }
    const key = title.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) return;
    seen.add(key);
    sections.push(title);
  };

  // Primary: extract numbered items under `## فهرس المحاور والأقسام الرئيسية للدرس` (or English equivalent)
  const tocHeaderMatch = clean.match(
    /(?:^|\n)#{1,3}\s*[^\n]*(?:فهرس\s+المحاور|الأقسام\s+الرئيسية|Table\s+of\s+Contents|Lesson\s+Outline)[^\n]*\n([\s\S]*?)(?=\n#{1,2}\s|$)/i
  );
  if (tocHeaderMatch?.[1]) {
    const tocLines = tocHeaderMatch[1].split('\n');
    for (const line of tocLines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const itemMatch = trimmed.match(/^(?:(?:\d+|[٠-٩]+)[.)\-:]|[-*•])\s+(.+)$/);
      if (itemMatch?.[1]) {
        // Take the heading part before any verbose colon explanation if long
        const raw = itemMatch[1].trim();
        const colonIdx = raw.indexOf(':');
        const candidate =
          colonIdx > 3 && colonIdx < 90 && raw.length > 100
            ? raw.slice(0, colonIdx).trim()
            : raw;
        pushUnique(candidate);
      }
    }
  }

  // Fallback: extract ### subheadings from the Verified Fact Outline body if no explicit TOC block
  if (sections.length === 0) {
    const subHeadingRegex = /^###\s+(.+)$/gm;
    let m: RegExpExecArray | null;
    while ((m = subHeadingRegex.exec(clean)) !== null) {
      pushUnique(m[1]);
    }
  }

  return sections.slice(0, 24);
}

function normalizeStringField(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\r\n/g, '\n').trim().slice(0, maxLen);
}

function getHttpStatusFromError(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const candidate = err as { status?: unknown; code?: unknown; message?: unknown };
  if (typeof candidate.status === 'number') return candidate.status;
  if (typeof candidate.code === 'number') return candidate.code;
  if (typeof candidate.message === 'string') {
    const match = candidate.message.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
    if (match) return Number(match[1]);
  }
  return undefined;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Gemini source research timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export function buildCurriculumResearchPrompts(params: {
  subject: string;
  branchTitle?: string;
  lessonTitle: string;
  specificPart?: string;
  queryOrExtractedQuestions: string;
  sourcesText: string;
  mode: string;
}): {
  systemInstruction: string;
  userPrompt: string;
  strictArabic: boolean;
} {
  const {
    subject,
    branchTitle = '',
    lessonTitle,
    specificPart = '',
    queryOrExtractedQuestions,
    sourcesText,
    mode,
  } = params;
  const strictArabic = isStrictArabicResearchSubject(subject);
  const englishMode =
    !strictArabic &&
    shouldResearchInEnglish({
      subject,
      lessonTitle,
      specificPart,
      queryOrExtractedQuestions,
      sourcesText,
    });

  if (englishMode) {
    const englishSystemInstruction = [
      'You are an expert curriculum fact-finder and verifier.',
      'Your job is to examine ALL attached lesson pages and transcripts from start to finish and produce a complete, accurate **sequential Table of Contents + Verified Curriculum Fact Brief** in **clear, natural English**.',
      'Language Rule (Strict): Write EVERYTHING in clear, natural English using standard English subject terminology (e.g., angle bisector, side, vertex, segment, ratio, triangle). Do NOT translate headings or terms into Arabic or mix Arabic filler phrases.',
      'Equation & Hygiene Rules:',
      '1) Check every source page and transcript in ascending order from first page to last page without skipping late sections.',
      '2) Start immediately with **`## Lesson Outline`** listing every main section in exact order (`1.`, `2.`, `3.`, ...) with clean page references (e.g., `(p. 12)`).',
      '3) Follow with **`## 1. Verified Curriculum Facts`** covering definitions, theorems, formulas, worked examples, edge cases, and exam traps using accurate LaTeX (`$...$` with correct `=` signs, never `-` for `=`).',
      '4) Follow with **`## 2. Exam Tips & Tricks`** extracting key notes and traps from videos/summaries using clean readable citations (e.g., `Video - 02:15`). Never copy raw internal OCR tags, video IDs, or URLs.',
      lessonTitle
        ? `5) **Strict Lesson Scope:** Extract ONLY content directly belonging to "${lessonTitle}"${branchTitle ? ` under "${branchTitle}"` : ''}${specificPart ? ` focusing on "${specificPart}"` : ''}. Exclude unrelated chapters or lessons even if present in broad review files.`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const englishUserParts = [
      `Subject: ${subject || 'General'}`,
      branchTitle ? `Unit / Branch: ${branchTitle}` : '',
      lessonTitle ? `Target Lesson (Strict): ${lessonTitle}` : '',
      specificPart ? `Specific Sub-part: ${specificPart}` : '',
      mode ? `Study Mode: ${mode}` : '',
      queryOrExtractedQuestions
        ? `Target Request / Question:\n"""\n${queryOrExtractedQuestions}\n"""`
        : '',
      `Verified Active Source Content:\n"""\n${sourcesText}\n"""`,
      lessonTitle
        ? `Produce **\`## Lesson Outline\`** followed by **\`## 1. Verified Curriculum Facts\`** strictly for "${lessonTitle}" in pure, natural English.`
        : 'Produce **`## Lesson Outline`** followed by **`## 1. Verified Curriculum Facts`** covering 100% of the lesson in pure, natural English.',
    ].filter(Boolean);

    return {
      systemInstruction: englishSystemInstruction,
      userPrompt: englishUserParts.join('\n\n'),
      strictArabic: false,
    };
  }

  const languageDirective = strictArabic
    ? 'قاعدة اللغة الصارمة: اكتب الملخص الموثّق بالكامل بالعامية المصرية اليومية البسيطة (مثل: «تقل»، «تفرش»، «تكش» بدل الكلمات الرسمية الثقيلة زي «تنخفض» أو «تمدد») بدون أي كلمات إنجليزية أو حروف لاتينية (ممنوع منعاً باتاً الحروف الأجنبية)، مع الحفاظ على أرقام الصفحات وعناوين الكتب والفيديوهات والتوقيتات الزمنية بصيغة عربية مقروءة (مثل: المعاصر - ص 283، فيديو الشرح - دقيقة 02:15).'
    : 'قاعدة اللغة والمعادلات للمواد العلمية والرياضيات والبرمجة والبيانات واللغات: اكتب الشرح المنهجي والعناوين بأسلوب عربي مصري يومي شعبي وبسيط (مثل: «تقل»، «تفرش»، «تكش» بدلاً من الكلمات الرسمية الثقيلة زي «تنخفض» أو «تمدد») **مع كتابة جميع المصطلحات العلمية والتقنية والرياضية بالإنجليزية مباشرة دون ترجمة أو تعريب حرفي** (مثل: `troposphere`, `mesosphere`, `carbon dioxide`, `data analysis`, `exterior angle bisector`, `angle bisector`, `side`, `opposite side`, `adjacent sides`, `base`, `segment`, `vertex`, `ratio`, `Atmospheric Pressure`, `for loop`) بدلاً من بدائل عربية زي «الضلع المقابل»، «الضلعين المجاورين»، «امتداد»، أو «بره» عند الإشارة لتلك المفاهيم، وممنوع إلصاق «الـ» مباشرةً بالكلمة الإنجليزية (اكتب `الـ troposphere` أو `الـ exterior angle bisector` أو `مفهوم data analysis`) أو تحويل الملخص كله للإنجليزية، وتحقق من كل معادلة رياضية أو فيزيائية أو كيميائية واكتبها بصيغة LaTeX سليمة بعلامة التساوي (=) الصحيحة مثل $V = f \\cdot \\lambda$ و $t_F = (1.8 \\times t_C) + 32$ و $T_K = t_C + 273$ — انتبه جيداً لأن القراءة الضوئية (OCR) تحوّل أحياناً علامة (=) إلى (-) أو (—)، فصحح دائماً كل علامة تساوي (=) وجميع العمليات (+, -, \\times, \\div, \\rightarrow) ولا تكتب (-) أبداً مكان (=).';

  const strictLessonScopeLine = lessonTitle
    ? `7) **نطاق الدرس الصارم (منع خلط الدروس):** استخرج فقط المحتوى التابع مباشرة للدرس المحدد «${lessonTitle}»${branchTitle ? ` ضمن الوحدة/الفرع «${branchTitle}»` : ''}${specificPart ? ` والجزء المحدد «${specificPart}»` : ''}. تجاهل واحذف تماماً أي فصول أو دروس أخرى غير مرتبطة حتى لو ظهرت في نفس ملف المراجعة (مثلاً إذا كان الدرس عن «منصف الزاوية» فلا تدرج أبداً أي معلومات عن الأعداد المركبة أو المعادلات التربيعية أو حساب المثلثات أو أي درس مختلف).`
    : '';

  const systemInstruction = [
    'أنت «محقق وباحث منهجي خبير» (Curriculum Fact-Finder & Verifier) لنظام البكالوريا المصرية والصف الأول الثانوي وفق منهج وزارة التربية والتعليم المصرية.',
    'مهمتك الوحيدة هي فحص **جميع صفحات الدرس وتفريغات الفيديوهات المرفقة بالكامل من أول صفحة حتى آخر صفحة** دون تخطي أي فقرة أو قسم متأخر، وإنتاج «فهرس محاور متسلسل كامل + ملخص الحقائق المنهجية الموثقة» بدقة 100% قبل بدء مرحلة الشرح.',
    languageDirective,
    'قواعد الاستخراج والتغطية الشاملة الإلزامية:',
    '1) افحص وطابق **كلاً من** الكتب المصورة المرفقة (`[مصدر كتاب مصور OCR: ...]`) من **أول صفحة حتى آخر صفحة** بالترتيب التصاعدي **و** تفريغات فيديوهات اليوتيوب (`[مصدر فيديو يوتيوب: ...]`) والملفات/الملخصات (`[مصدر ملف/ملخص: ...]`) معاً بدون إهمال أي صفحة متأخرة أو مصدر.',
    '2) ابدأ دائماً بقسم إلزامي بعنوان **`## فهرس المحاور والأقسام الرئيسية للدرس`** يحتوي على قائمة مرقمة متسلسلة (`1.`، `2.`، `3.`، `4.` ...) تسرد **جميع المحاور والأقسام الرئيسية والفرعية الموجودة في الدرس من أول صفحة حتى آخر صفحة** بالترتيب الدقيق مع أرقام الصفحات المقابلة لكل محور.',
    '3) بعد الفهرس، استخرج في قسم **`## 1. الحقائق المنهجية الموثقة من الكتب المصورة`** تفاصيل **كل محور من محاور الفهرس بالترتيب** (استخدم عنوان `###` لكل محور): كل تعريف، قانون/قاعدة، حدث زمني وتمييز تاريخي/منهجي حاسم (مثل الفرق بين «أول ظهور / بداية» وبين «أول معركة / ذروة» مثل أسطول الملك سنفرو من 40 سفينة في عصر بناة الأهرام مقابل أول معركة بحرية لرمسيس الثالث في المجد الحربي)، وكل آلية فيزيائية/علمية، وكل العوامل والعلاقات الطردية والعكسية، وكل مثال محلول، وكل معادلة رياضية أو كيميائية أو فيزيائية بصيغة LaTeX سليمة بعلامة تساوي `=` صحيحة (مثل `$V = f \\cdot \\lambda$` و `$t_F = (1.8 \\times t_C) + 32$` — ممنوع تماماً استبدال `=` بعلامة `-`)، والاستثناءات، مع الإشارة للمصدر بصيغة مقروءة نظيفة فقط (مثل: `المعاصر - ص 283`).',
    '4) استخرج في قسم **`## 2. شروحات وتريكات الامتحان من فيديوهات اليوتيوب والمصادر المساعدة`**: كل شرح أو ملاحظة مهمة ذكرها المعلم، وكل تريكة امتحان أو فخ شائع (`تريكات الامتحان`)، وكل مثال محلول ورد في تفريغات فيديوهات اليوتيوب، مع ذكر اسم الفيديو المقروء والتوقيت الزمني النظيف (مثل: `فيديو الشرح - دقيقة 02:15` أو `[04:15]`) بدون نسخ أي معرفات يوتيوب عشوائية مثل `zaqwp-8MPk` أو روابط خام أو وسوم `[مصدر كتاب مصور OCR: ...]`.',
    '5) إذا تضمن الطلب سؤالاً أو أسئلة اختيار من متعدد، أضف قسماً إلزامياً بعنوان **`## 3. التحقق الدقيق من الاختيارات وكشف فخاخ الامتحان`** يقارن **كل اختيار من الاختيارات** صراحةً مع نصوص الكتب المصورة وتفريغات اليوتيوب، ويحدد الترتيب الزمني أو العلمي الأدق والاختيار الصحيح الموثق مع سبب استبعاد باقي الاختيارات.',
    '6) التزم بأعلى درجات الدقة والشمول والنظافة النصية: لا تتوقف في منتصف الدرس أبداً، ولا تنسخ وسوم التصنيف الداخلية الخام (`[مصدر كتاب مصور OCR: ...]` أو `[مصدر فيديو يوتيوب: ...]`) أو معرفات الفيديوهات الخام في الملخص، وتأكد أن **آخر صفحة في الدرس** مغطاة بنفس عمق أول صفحة.',
    strictLessonScopeLine,
  ]
    .filter(Boolean)
    .join('\n');

  const userParts = [
    `المادة: ${subject || 'عام'}`,
    branchTitle ? `الوحدة / الفرع المستهدف: ${branchTitle}` : '',
    lessonTitle ? `الدرس المستهدف حصرياً: ${lessonTitle}` : '',
    specificPart ? `الجزء المحدد من الدرس: ${specificPart}` : '',
    mode ? `وضع المذاكرة / الحل المطلوب: ${mode}` : '',
    queryOrExtractedQuestions
      ? `السؤال / الأسئلة أو الطلب المستهدف:\n"""\n${queryOrExtractedQuestions}\n"""`
      : '',
    `المصادر المنهجية النشطة المرفقة (تشمل كامل صفحات الدرس بالترتيب التصاعدي وتفريغات فيديوهات اليوتيوب والملخصات):\n"""\n${sourcesText}\n"""`,
    lessonTitle
      ? `أخرج الآن **\`## فهرس المحاور والأقسام الرئيسية للدرس\`** ثم **\`## ملخص الحقائق المنهجية الموثقة\`** خاصاً حصرياً بدرس «${lessonTitle}» مغطياً 100% منه من أول صفحة حتى آخر صفحة مع تجاهل أي دروس أخرى غير مرتبطة.`
      : 'أخرج الآن **`## فهرس المحاور والأقسام الرئيسية للدرس`** ثم **`## ملخص الحقائق المنهجية الموثقة`** مغطياً 100% من الدرس من أول صفحة حتى آخر صفحة بدقة متناهية.',
  ].filter(Boolean);

  return {
    systemInstruction,
    userPrompt: userParts.join('\n\n'),
    strictArabic,
  };
}

export async function researchSourcesWithGemini(params: {
  geminiApiKey: string | undefined;
  input: ResearchSourcesInput;
  timeoutMs?: number;
  generateFn?: ResearchGeminiGenerateFn;
}): Promise<ResearchSourcesResult> {
  const subject = normalizeStringField(params.input?.subject, 200);
  const branchTitle = normalizeStringField(params.input?.branchTitle, 250);
  const lessonTitle = normalizeStringField(params.input?.lessonTitle, 300);
  const specificPart = normalizeStringField(params.input?.specificPart, 300);
  const queryOrExtractedQuestions = normalizeStringField(
    params.input?.queryOrExtractedQuestions,
    RESEARCH_SOURCES_MAX_QUERY_CHARS
  );
  const sourcesText = normalizeStringField(
    params.input?.sourcesText,
    RESEARCH_SOURCES_MAX_INPUT_CHARS
  );
  const mode = normalizeStringField(params.input?.mode, 80);

  if (!sourcesText) {
    return {
      ok: true,
      researchBrief: '',
      outlineSections: [],
      fallbackUsed: true,
      reason: 'no_sources',
    };
  }

  const apiKey = (params.geminiApiKey || '').trim();
  if (!apiKey && !params.generateFn) {
    return {
      ok: true,
      researchBrief: '',
      outlineSections: [],
      fallbackUsed: true,
      reason: 'missing_api_key',
    };
  }

  const { systemInstruction, userPrompt } = buildCurriculumResearchPrompts({
    subject,
    branchTitle,
    lessonTitle,
    specificPart,
    queryOrExtractedQuestions,
    sourcesText,
    mode,
  });

  const timeoutMs =
    typeof params.timeoutMs === 'number' && params.timeoutMs > 0
      ? params.timeoutMs
      : RESEARCH_SOURCES_TIMEOUT_MS;

  const runWithSdk: ResearchGeminiGenerateFn = async ({
    model,
    systemInstruction: sys,
    userPrompt: promptText,
    temperature,
    maxOutputTokens,
  }) => {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model,
      contents: promptText,
      config: {
        systemInstruction: sys,
        temperature,
        maxOutputTokens,
      },
    });

    return (response.text || '').trim();
  };

  const executeGenerate = params.generateFn || runWithSdk;
  const candidateModels = [
    RESEARCH_SOURCES_PRIMARY_MODEL,
    RESEARCH_SOURCES_FALLBACK_MODEL,
  ];

  for (let i = 0; i < candidateModels.length; i += 1) {
    const activeModel = candidateModels[i];
    try {
      const brief = await withTimeout(
        executeGenerate({
          model: activeModel,
          systemInstruction,
          userPrompt,
          temperature: 0.1,
          maxOutputTokens: 8192,
        }),
        timeoutMs
      );
      const cleanBrief = (brief || '').trim();
      if (cleanBrief) {
        return {
          ok: true,
          researchBrief: cleanBrief,
          outlineSections: extractOutlineSectionsFromBrief(cleanBrief),
          fallbackUsed: false,
          model: activeModel,
          provider: 'Google Gemini (Direct)',
        };
      }
    } catch (err) {
      const status = getHttpStatusFromError(err);
      if (status === 404 && i < candidateModels.length - 1) {
        continue;
      }
      return {
        ok: true,
        researchBrief: '',
        outlineSections: [],
        fallbackUsed: true,
        reason: 'upstream_error',
      };
    }
  }

  return {
    ok: true,
    researchBrief: '',
    outlineSections: [],
    fallbackUsed: true,
    reason: 'empty_response',
  };
}

export const VERIFY_SOURCE_MAX_CHARS = 48_000;
export const VERIFY_SOURCE_TIMEOUT_MS = 22_000;
const VERIFY_MAX_CONCURRENCY = 4;

const SERVER_COVER_TOC_RE =
  /(?:^|\s)(?:الفهرس|فهرس\s+الكتاب|قائمة\s+المحتويات|المحتويات|table\s+of\s+contents|contents|index|كتاب\s+الطالب|كتاب\s+الوزارة|دليل\s+المعلم|الطبعة|جميع\s+الحقوق\s+محفوظة|وزارة\s+التربية\s+والتعليم|قطاع\s+الكتب|الغلاف)(?:\s|$)/i;

const SERVER_UNIT_DIVIDER_RE =
  /^(?:الوحدة|الفصل|الباب|الجزء|القسم|unit|chapter|module|part)\s*(?:الأولى|الثانية|الثالثة|الرابعة|الخامسة|السادسة|الأول|الثاني|الثالث|الرابع|الخامس|السادس|\d+|[ivx]+)(?=\s|$|\||:|—|-|–|،|,|\.)/i;

const SERVER_AZHAR_ONLY_EXERCISE_RE =
  /(?:خاص(?:ة)?\s+بطلاب\s+الأزهر|أسئلة\s+خاصة\s+بالأزهر|خاص(?:ة)?\s+بالأزهر|تدريبات\s+الأزهر|اختبار\s+الأزهر|امتحان\s+الأزهر)/i;

const SERVER_EXERCISE_MARKER_RE =
  /(?:اختر|علل|س\s*\d+|السؤال|أجب|تدريبات|أسئلة|بم\s+تفسر|ماذا\s+يحدث|دلل|صح\s+أم\s+خطأ)/i;

export function isNonSubstantiveBookPage(rawBody: string): boolean {
  const cleaned = (rawBody || '')
    .replace(/---+\s*\[?صفحة\s*\d+\]?\s*---+/g, ' ')
    .replace(/\[مصدر\s+[^\]]*\]/g, ' ')
    .replace(/\[صفحة\s+مصوّرة\s+أو\s+تحتوي\s+على\s+رسومات\s+وأشكال\s+توضيحية\]/g, ' ')
    .trim();

  if (!cleaned) return true;
  if ((cleaned.match(/\uFFFD/g) || []).length >= 2) return true;
  if (
    SERVER_AZHAR_ONLY_EXERCISE_RE.test(cleaned) &&
    SERVER_EXERCISE_MARKER_RE.test(cleaned)
  ) {
    return true;
  }
  const letters = (cleaned.match(/[\u0600-\u06FFa-zA-Z]/g) || []).length;
  const wordCount = (cleaned.match(/[\u0600-\u06FFa-zA-Z]{2,}/g) || []).length;
  if (letters < 45) {
    const firstLines = cleaned
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (
      firstLines.some(
        (l) => SERVER_COVER_TOC_RE.test(l) || SERVER_UNIT_DIVIDER_RE.test(l)
      )
    ) {
      return true;
    }
    if (letters < 20 || wordCount < 4) {
      return true;
    }
  }

  const nonSpaceChars = cleaned.replace(/\s+/g, '').length;
  const meaningfulChars = (cleaned.match(/[\u0600-\u06FFa-zA-Z0-9]/g) || []).length;
  if (nonSpaceChars > 0 && meaningfulChars / nonSpaceChars < 0.48) return true;

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const dotLeaderLines = lines.filter((l) => /\.{3,}\s*\d+/.test(l)).length;
  const trailingPageNumLines = lines.filter((l) => /\s\d{1,3}\s*$/.test(l)).length;
  const hasTocKeyword = lines.some((l) => SERVER_COVER_TOC_RE.test(l));

  if (dotLeaderLines >= 2) return true;
  if (
    hasTocKeyword &&
    lines.length >= 2 &&
    (dotLeaderLines >= 1 || trailingPageNumLines >= 3 || letters < 350)
  ) {
    return true;
  }

  if (letters < 170) {
    const firstMeaningful = lines.slice(0, 4).join(' ');
    if (
      SERVER_UNIT_DIVIDER_RE.test(lines[0] || '') ||
      (SERVER_COVER_TOC_RE.test(firstMeaningful) && lines.length <= 8) ||
      lines.some((l) => SERVER_UNIT_DIVIDER_RE.test(l) && l.includes('|'))
    ) {
      return true;
    }
  }

  return false;
}

function extractPaginatedBodiesForVerify(content: string): Map<number, string> {
  const map = new Map<number, string>();
  const markerRe = /---+\s*\[?صفحة\s*(\d+)\]?\s*---+/g;
  const matches = Array.from(content.matchAll(markerRe));
  if (matches.length === 0) return map;

  for (let i = 0; i < matches.length; i += 1) {
    const pageNum = Number(matches[i][1]);
    if (!Number.isInteger(pageNum) || pageNum <= 0) continue;
    const start = (matches[i].index ?? 0) + matches[i][0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? content.length) : content.length;
    const body = content.slice(start, end).trim();
    map.set(pageNum, body);
  }
  return map;
}

export function buildSourceLessonVerificationPrompt(params: {
  subject: string;
  branchTitle: string;
  lessonTitle: string;
  specificPart: string;
  sourceTitle: string;
  sourceType: string;
  sourceContent: string;
  attachedImagePages?: number[];
  siblingLessons?: string[];
}): { systemInstruction: string; userPrompt: string } {
  const {
    subject,
    branchTitle,
    lessonTitle,
    specificPart,
    sourceTitle,
    sourceType,
    sourceContent,
    attachedImagePages = [],
    siblingLessons = [],
  } = params;

  const cleanSiblings = siblingLessons
    .map((s) => (s || '').trim())
    .filter((s) => s && s !== lessonTitle.trim())
    .slice(0, 15);

  const systemInstruction = [
    'You are a strict page-level curriculum source verifier.',
    'Your ONLY job is to inspect the provided source text (and any attached page images) and decide whether it contains SUBSTANTIVE instructional content that genuinely teaches the EXACT requested Subject + Unit/Branch + Lesson.',
    'STRICT RULES:',
    '1) Never match based on generic words like "math", "logic", "philosophy", "thinking", "review", "unit", "lesson", "التفكير", "مراجعة", "رياضيات", "هندسة", "فلسفة", or "منطق".',
    '2) ALWAYS REJECT book covers, title pages, unit dividers (for example a page that only says "الوحدة الأولى | الفلسفة" when the target lesson is "القياس"), tables of contents, indexes, copyright pages, blank pages, Azhar-only exercise pages (e.g., "أسئلة خاصة بطلاب الأزهر" / "خاص بالأزهر"), and pages with mostly illegible/garbled/corrupted OCR text.',
    '3) ALWAYS REJECT pages belonging to a DIFFERENT or sibling lesson — for example: when target is "مهارات التفكير الفلسفي", reject pages about "تعريف التفكير وأهميته" or "أساليب التفكير"; when target is Angle Bisectors, reject Complex Numbers, Quadratic Equations, or Trigonometry; when target is "القياس", reject general Philosophy pages. Return "containsLesson": false, "matchedPages": [], and "relevantExcerpt": "" if no page teaches the exact target lesson.',
    '4) If the source contains multiple pages and SOME pages genuinely teach the target lesson with real explanations, definitions, rules, examples, or exercises, return "containsLesson": true and list ONLY those exact numeric page numbers from markers like "--- [صفحة X] ---" in "matchedPages" (NEVER include cover/TOC/unit-divider/Azhar-only/sibling-lesson/illegible pages), plus a concise excerpt from ONLY that target lesson in "relevantExcerpt".',
    '5) If page images are attached, inspect each image directly: reject any image that looks like a cover, unit title banner, table of contents, unreadable blur, Azhar-only exercise sheet, or different lesson.',
    '6) If the source is a single note/transcript without page markers and genuinely covers the target lesson with substantive content, return "containsLesson": true, "matchedPages": [], and a concise excerpt of the target lesson.',
    '7) Respond with STRICT valid JSON ONLY (no markdown fences, no commentary) matching this exact shape:',
    '{"containsLesson": boolean, "confidence": number, "matchedPages": number[], "relevantExcerpt": string, "reason": string}',
    'Write "reason" briefly in clear Egyptian Arabic describing ONLY what is actually on the matched/rejected pages (never invent math equations or probability topics on humanities/philosophy pages).',
  ].join('\n');

  const imageNote =
    attachedImagePages.length > 0
      ? `Attached Page Images for visual inspection: pages ${attachedImagePages.join(', ')}`
      : '';

  const siblingsNote =
    cleanSiblings.length > 0
      ? `Other Sibling Lessons to EXCLUDE (reject pages belonging mainly to these): ${cleanSiblings.join(' | ')}`
      : '';

  const userPrompt = [
    `Target Subject: ${subject || 'General'}`,
    branchTitle ? `Target Unit / Branch: ${branchTitle}` : '',
    `Target Lesson (STRICT): ${lessonTitle}`,
    specificPart ? `Specific Sub-part: ${specificPart}` : '',
    siblingsNote,
    `Source Title: ${sourceTitle}`,
    `Source Type: ${sourceType || 'document'}`,
    imageNote,
    `Source Content:\n"""\n${sourceContent}\n"""`,
    'Does this source contain substantive teaching pages for the exact Target Lesson (excluding covers, unit dividers, TOCs, Azhar-only exercises, sibling lessons, and illegible pages)? Return strict JSON only.',
  ]
    .filter(Boolean)
    .join('\n\n');

  return { systemInstruction, userPrompt };
}

function parseSourceVerificationJson(
  rawText: string,
  sourceId: string
): VerifiedSourceLessonEntry | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return null;

  const unwrapped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const firstBrace = unwrapped.indexOf('{');
  const lastBrace = unwrapped.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  try {
    const parsed = JSON.parse(unwrapped.slice(firstBrace, lastBrace + 1)) as {
      containsLesson?: unknown;
      confidence?: unknown;
      matchedPages?: unknown;
      relevantExcerpt?: unknown;
      reason?: unknown;
    };
    if (typeof parsed.containsLesson !== 'boolean') {
      return null;
    }

    const rawConfidence =
      typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
        ? Math.max(0, Math.min(1, parsed.confidence))
        : parsed.containsLesson
          ? 0.85
          : 0.9;

    const matchedPages = Array.isArray(parsed.matchedPages)
      ? Array.from(
          new Set(
            parsed.matchedPages
              .map((p) => Number(p))
              .filter((p) => Number.isInteger(p) && p > 0 && p < 10_000)
          )
        ).sort((a, b) => a - b)
      : [];

    return {
      sourceId,
      containsLesson: parsed.containsLesson,
      confidence: rawConfidence,
      matchedPages: parsed.containsLesson ? matchedPages : [],
      relevantExcerpt:
        parsed.containsLesson && typeof parsed.relevantExcerpt === 'string'
          ? parsed.relevantExcerpt.trim().slice(0, 2000)
          : '',
      reason:
        typeof parsed.reason === 'string' && parsed.reason.trim()
          ? parsed.reason.trim().slice(0, 260)
          : parsed.containsLesson
            ? 'المصدر يحتوي على شرح مرتبط مباشرة بالدرس المحدد.'
            : 'المصدر يغطي دروساً أخرى غير الدرس المحدد.',
    };
  } catch {
    return null;
  }
}

export async function verifySourcesForLessonWithGemini(params: {
  geminiApiKey: string | undefined;
  input: VerifySourcesForLessonInput;
  timeoutMs?: number;
  generateFn?: ResearchGeminiGenerateFn;
}): Promise<VerifySourcesForLessonResult> {
  const subject = normalizeStringField(params.input?.subject, 200);
  const branchTitle = normalizeStringField(params.input?.branchTitle, 250);
  const lessonTitle = normalizeStringField(params.input?.lessonTitle, 300);
  const specificPart = normalizeStringField(params.input?.specificPart, 300);
  const rawSources = Array.isArray(params.input?.sources)
    ? (params.input.sources as SourceLessonVerifyCandidate[])
    : [];

  if (!lessonTitle || rawSources.length === 0) {
    return {
      ok: true,
      results: [],
      fallbackUsed: true,
      reason: !lessonTitle ? 'missing_lesson' : 'no_sources',
    };
  }

  const apiKey = (params.geminiApiKey || '').trim();
  if (!apiKey && !params.generateFn) {
    return {
      ok: true,
      results: [],
      fallbackUsed: true,
      reason: 'missing_api_key',
    };
  }

  const timeoutMs =
    typeof params.timeoutMs === 'number' && params.timeoutMs > 0
      ? params.timeoutMs
      : VERIFY_SOURCE_TIMEOUT_MS;

  const runWithSdkMultimodal = async (args: {
    model: string;
    systemInstruction: string;
    userPrompt: string;
    temperature: number;
    maxOutputTokens: number;
    pageImages: Array<{ pageNumber: number; mimeType: string; base64: string }>;
  }): Promise<string> => {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [{ text: args.userPrompt }];
    for (const img of args.pageImages) {
      parts.push({ text: `[صورة الصفحة رقم ${img.pageNumber}]` });
      parts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: img.base64,
        },
      });
    }

    const response = await ai.models.generateContent({
      model: args.model,
      contents: parts.length === 1 ? args.userPrompt : [{ role: 'user', parts }],
      config: {
        systemInstruction: args.systemInstruction,
        temperature: args.temperature,
        maxOutputTokens: args.maxOutputTokens,
        responseMimeType: 'application/json',
      },
    });

    return (response.text || '').trim();
  };

  const runWithSdk: ResearchGeminiGenerateFn = async ({
    model,
    systemInstruction: sys,
    userPrompt: promptText,
    temperature,
    maxOutputTokens,
  }) =>
    runWithSdkMultimodal({
      model,
      systemInstruction: sys,
      userPrompt: promptText,
      temperature,
      maxOutputTokens,
      pageImages: [],
    });

  const executeGenerate = params.generateFn || runWithSdk;
  const candidateModels = [
    RESEARCH_SOURCES_PRIMARY_MODEL,
    RESEARCH_SOURCES_FALLBACK_MODEL,
  ];

  const parseCandidatePageImages = (
    raw: unknown
  ): Array<{ pageNumber: number; mimeType: string; base64: string }> => {
    if (!Array.isArray(raw)) return [];
    const out: Array<{ pageNumber: number; mimeType: string; base64: string }> = [];
    for (const item of raw.slice(0, 4)) {
      if (!item || typeof item !== 'object') continue;
      const pageNumber = Number((item as { pageNumber?: unknown }).pageNumber);
      const dataUrl =
        typeof (item as { dataUrl?: unknown }).dataUrl === 'string'
          ? (item as { dataUrl: string }).dataUrl.trim()
          : '';
      if (!Number.isInteger(pageNumber) || pageNumber <= 0 || !dataUrl) continue;
      const match = dataUrl.match(/^data:(image\/(?:png|jpe?g|webp));base64,([A-Za-z0-9+/=]+)$/i);
      if (!match) continue;
      if (match[2].length > 3_000_000) continue; // safety bound per image
      out.push({ pageNumber, mimeType: match[1].toLowerCase(), base64: match[2] });
    }
    return out;
  };

  const normalizedSources = rawSources
    .slice(0, 20)
    .map((s) => ({
      id: normalizeStringField(s?.id, 200),
      title: normalizeStringField(s?.title, 300) || 'مصدر دراسي',
      type: normalizeStringField(s?.type, 80) || 'document',
      content: normalizeStringField(s?.content, VERIFY_SOURCE_MAX_CHARS),
      pageImages: parseCandidatePageImages(s?.pageImages),
    }))
    .filter((s) => s.id && (s.content || s.pageImages.length > 0));

  if (normalizedSources.length === 0) {
    return {
      ok: true,
      results: [],
      fallbackUsed: true,
      reason: 'no_sources',
    };
  }

  const results: VerifiedSourceLessonEntry[] = [];
  let activeModelUsed: string | undefined;
  let hadUpstreamFailure = false;

  const siblingLessons = Array.isArray(params.input?.siblingLessons)
    ? params.input.siblingLessons
        .slice(0, 20)
        .map((s) => normalizeStringField(s, 200))
        .filter(Boolean)
    : [];

  const verifyOne = async (src: (typeof normalizedSources)[number]) => {
    const paginatedBodies = extractPaginatedBodiesForVerify(src.content);
    const { systemInstruction, userPrompt } = buildSourceLessonVerificationPrompt({
      subject,
      branchTitle,
      lessonTitle,
      specificPart,
      sourceTitle: src.title,
      sourceType: src.type,
      sourceContent: src.content,
      attachedImagePages: src.pageImages.map((img) => img.pageNumber),
      siblingLessons,
    });

    for (let i = 0; i < candidateModels.length; i += 1) {
      const activeModel = candidateModels[i];
      try {
        const rawReply = await withTimeout(
          !params.generateFn && src.pageImages.length > 0
            ? runWithSdkMultimodal({
                model: activeModel,
                systemInstruction,
                userPrompt,
                temperature: 0.0,
                maxOutputTokens: 1024,
                pageImages: src.pageImages,
              })
            : executeGenerate({
                model: activeModel,
                systemInstruction,
                userPrompt,
                temperature: 0.0,
                maxOutputTokens: 1024,
              }),
          timeoutMs
        );
        const parsed = parseSourceVerificationJson(rawReply, src.id);
        if (parsed) {
          activeModelUsed = activeModel;
          if (parsed.containsLesson && parsed.matchedPages.length > 0 && paginatedBodies.size > 0) {
            const keptPages: number[] = [];
            const rejectedPages: number[] = [];
            const imagePageSet = new Set(src.pageImages.map((img) => img.pageNumber));
            for (const pNum of parsed.matchedPages) {
              const body = paginatedBodies.get(pNum);
              if (typeof body !== 'string') {
                rejectedPages.push(pNum);
                continue;
              }
              if (isNonSubstantiveBookPage(body) && !imagePageSet.has(pNum)) {
                rejectedPages.push(pNum);
              } else {
                keptPages.push(pNum);
              }
            }
            if (keptPages.length === 0) {
              return {
                ...parsed,
                containsLesson: false,
                matchedPages: [],
                rejectedPages,
                relevantExcerpt: '',
                reason:
                  'الصفحات المطابقة كانت غلافاً أو فهرساً أو غير مقروءة ولا تحتوي على شرح فعلي للدرس.',
              };
            }
            return {
              ...parsed,
              matchedPages: keptPages,
              ...(rejectedPages.length > 0 ? { rejectedPages } : {}),
            };
          }
          return parsed;
        }
      } catch (err) {
        const status = getHttpStatusFromError(err);
        if (status === 404 && i < candidateModels.length - 1) {
          continue;
        }
        hadUpstreamFailure = true;
        return null;
      }
    }
    hadUpstreamFailure = true;
    return null;
  };

  for (let start = 0; start < normalizedSources.length; start += VERIFY_MAX_CONCURRENCY) {
    const batch = normalizedSources.slice(start, start + VERIFY_MAX_CONCURRENCY);
    const batchOut = await Promise.all(batch.map((src) => verifyOne(src)));
    for (const entry of batchOut) {
      if (entry) results.push(entry);
    }
  }

  return {
    ok: true,
    results,
    fallbackUsed: results.length === 0 && hadUpstreamFailure,
    model: activeModelUsed,
    provider: results.length > 0 ? 'Google Gemini (Direct)' : undefined,
    reason: results.length === 0 && hadUpstreamFailure ? 'upstream_error' : undefined,
  };
}

