import { GoogleGenAI } from '@google/genai';

export const RESEARCH_SOURCES_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
export const RESEARCH_SOURCES_FALLBACK_MODEL = 'gemini-3-flash';
export const RESEARCH_SOURCES_MAX_INPUT_CHARS = 125_000;
export const RESEARCH_SOURCES_MAX_QUERY_CHARS = 20_000;
export const RESEARCH_SOURCES_TIMEOUT_MS = 38_000;

export interface ResearchSourcesInput {
  subject?: unknown;
  lessonTitle?: unknown;
  queryOrExtractedQuestions?: unknown;
  sourcesText?: unknown;
  mode?: unknown;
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
      .trim();
    if (!title || title.length < 3 || title.length > 180) return;
    // Skip meta section headings of the research brief itself
    if (
      /^(?:فهرس\s+المحاور|ملخص\s+الحقائق|الحقائق\s+المنهجية|شروحات\s+وتريكات|التحقق\s+الدقيق)/i.test(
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

  // Primary: extract numbered items under `## فهرس المحاور والأقسام الرئيسية للدرس` (or similar TOC header)
  const tocHeaderMatch = clean.match(
    /(?:^|\n)#{1,3}\s*[^\n]*(?:فهرس\s+المحاور|الأقسام\s+الرئيسية|Table\s+of\s+Contents)[^\n]*\n([\s\S]*?)(?=\n#{1,2}\s|$)/i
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
  lessonTitle: string;
  queryOrExtractedQuestions: string;
  sourcesText: string;
  mode: string;
}): {
  systemInstruction: string;
  userPrompt: string;
  strictArabic: boolean;
} {
  const { subject, lessonTitle, queryOrExtractedQuestions, sourcesText, mode } = params;
  const strictArabic = isStrictArabicResearchSubject(subject);

  const languageDirective = strictArabic
    ? 'قاعدة اللغة الصارمة: اكتب الملخص الموثّق بالكامل باللغة العربية الواضحة بدون أي كلمات إنجليزية أو حروف لاتينية (ممنوع منعاً باتاً الحروف الأجنبية)، مع الحفاظ على أرقام الصفحات وعناوين الكتب والفيديوهات والتوقيتات الزمنية بصيغة عربية مقروءة (مثل: المعاصر - ص 283، فيديو الشرح - دقيقة 02:15).'
    : 'قاعدة اللغة والمعادلات للمواد العلمية واللغات: اكتب الشرح المنهجي بالعربية الواضحة مع الحفاظ بدقة تامة على المصطلحات العلمية والرياضية والبرمجية بالإنجليزية/اللاتينية، وتحقق من كل معادلة رياضية أو فيزيائية أو كيميائية واكتبها بصيغة LaTeX سليمة بعلامة التساوي (=) الصحيحة مثل $V = f \\cdot \\lambda$ و $t_F = (1.8 \\times t_C) + 32$ و $T_K = t_C + 273$ — انتبه جيداً لأن القراءة الضوئية (OCR) تحوّل أحياناً علامة (=) إلى (-) أو (—)، فصحح دائماً كل علامة تساوي (=) وجميع العمليات (+, -, \\times, \\div, \\rightarrow) ولا تكتب (-) أبداً مكان (=).';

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
  ].join('\n');

  const userParts = [
    `المادة: ${subject || 'عام'}`,
    lessonTitle ? `الدرس / الوحدة المستهدفة: ${lessonTitle}` : '',
    mode ? `وضع المذاكرة / الحل المطلوب: ${mode}` : '',
    queryOrExtractedQuestions
      ? `السؤال / الأسئلة أو الطلب المستهدف:\n"""\n${queryOrExtractedQuestions}\n"""`
      : '',
    `المصادر المنهجية النشطة المرفقة (تشمل كامل صفحات الدرس بالترتيب التصاعدي وتفريغات فيديوهات اليوتيوب والملخصات):\n"""\n${sourcesText}\n"""`,
    'أخرج الآن **`## فهرس المحاور والأقسام الرئيسية للدرس`** ثم **`## ملخص الحقائق المنهجية الموثقة`** مغطياً 100% من الدرس من أول صفحة حتى آخر صفحة بدقة متناهية.',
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
  const lessonTitle = normalizeStringField(params.input?.lessonTitle, 300);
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
    lessonTitle,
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
