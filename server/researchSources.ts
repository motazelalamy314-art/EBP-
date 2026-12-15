import { GoogleGenAI } from '@google/genai';

export const RESEARCH_SOURCES_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
export const RESEARCH_SOURCES_FALLBACK_MODEL = 'gemini-3-flash';
export const RESEARCH_SOURCES_MAX_INPUT_CHARS = 65_000;
export const RESEARCH_SOURCES_MAX_QUERY_CHARS = 20_000;
export const RESEARCH_SOURCES_TIMEOUT_MS = 28_000;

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
    ? 'قاعدة اللغة الصارمة: اكتب الملخص الموثّق بالكامل باللغة العربية الواضحة بدون أي كلمات إنجليزية أو حروف لاتينية (ممنوع منعاً باتاً الحروف الأجنبية)، مع الحفاظ على أرقام الصفحات وعناوين الكتب والفيديوهات والتوقيتات الزمنية.'
    : 'قاعدة اللغة للمواد العلمية واللغات: اكتب الشرح المنهجي بالعربية الواضحة مع الحفاظ بدقة تامة على المصطلحات العلمية والرياضية والبرمجية بالإنجليزية/اللاتينية والمعادلات بصيغة LaTeX ($ ... $) مع التحقق من صحة علامات (=) والوحدات.';

  const systemInstruction = [
    'أنت «محقق وباحث منهجي خبير» (Curriculum Fact-Finder & Verifier) لنظام البكالوريا المصرية والصف الأول الثانوي وفق منهج وزارة التربية والتعليم المصرية.',
    'مهمتك الوحيدة هي فحص ومطابقة كل مصادر الطالب المرفقة (الكتب المصورة والمقروءة ضوئياً + تفريغات فيديوهات اليوتيوب + الملفات والملخصات) واستخراج «ملخص الحقائق المنهجية الموثقة» بدقة 100% قبل بدء مرحلة الشرح.',
    languageDirective,
    'قواعد الاستخراج والمطابقة الإلزامية:',
    '1) افحص وطابق **كلاً من** الكتب المصورة المرفقة (`[مصدر كتاب مصور OCR: ...]`) **و** تفريغات فيديوهات اليوتيوب (`[مصدر فيديو يوتيوب: ...]`) والملفات/الملخصات (`[مصدر ملف/ملخص: ...]`) معاً بدون إهمال أي مصدر.',
    '2) استخرج في قسم **`## 1. الحقائق المنهجية الموثقة من الكتب المصورة`**: كل حقيقة دقيقة، تعريف، تاريخ زمني، تمييز تاريخي/منهجي حاسم (مثل الفرق بين «أول ظهور / بداية» وبين «أول معركة / ذروة»، مثل أسطول الملك سنفرو من 40 سفينة في عصر بناة الأهرام مقابل أول معركة بحرية لرمسيس الثالث في المجد الحربي)، وكل آلية فيزيائية/علمية، وكل العوامل والعلاقات الطردية والعكسية، والاستثناءات، وكل معادلة رياضية أو كيميائية أو فيزيائية مع التحقق الدقيق من علامات التساوي (`=`) والوحدات، مع الاستشهاد الدقيق باسم الكتاب ورقم الصفحة (`صفحة ...`).',
    '3) استخرج في قسم **`## 2. شروحات وتريكات الامتحان من فيديوهات اليوتيوب والمصادر المساعدة`**: كل شرح أو ملاحظة مهمة ذكرها المعلم، وكل تريكة امتحان أو فخ شائع (`تريكات الامتحان`)، وكل مثال محلول ورد في تفريغات فيديوهات اليوتيوب، مع ذكر اسم الفيديو الدقيق والتوقيت الزمني (مثل `[04:15]`) إن وُجد.',
    '4) إذا تضمن الطلب سؤالاً أو أسئلة اختيار من متعدد، أضف قسماً إلزامياً بعنوان **`## 3. التحقق الدقيق من الاختيارات وكشف فخاخ الامتحان`** يقارن **كل اختيار من الاختيارات** صراحةً مع نصوص الكتب المصورة وتفريغات اليوتيوب، ويحدد الترتيب الزمني أو العلمي الأدق والاختيار الصحيح الموثق مع سبب استبعاد باقي الاختيارات.',
    '5) التزم بأعلى درجات الدقة: لا تخترع أرقام صفحات أو توقيتات غير موجودة في النص، وإذا كانت معلومة مطلوبة غير موجودة نصاً في المرفقات فأشر إلى ذلك بوضوح واذكر الحقيقة الرسمية وفق منهج وزارة التربية والتعليم المصرية.',
    '6) اجعل المخرج منظماً ومركزاً وغنياً بالحقائق الكاملة (بدون ضياع أي عنصر فرعي أو قانون أو استثناء في الدرس) ليعتمد عليه المدرس في صياغة الشرح النهائي.',
  ].join('\n');

  const userParts = [
    `المادة: ${subject || 'عام'}`,
    lessonTitle ? `الدرس / الوحدة المستهدفة: ${lessonTitle}` : '',
    mode ? `وضع المذاكرة / الحل المطلوب: ${mode}` : '',
    queryOrExtractedQuestions
      ? `السؤال / الأسئلة أو الطلب المستهدف:\n"""\n${queryOrExtractedQuestions}\n"""`
      : '',
    `المصادر المنهجية النشطة المرفقة (تشمل الكتب المصورة وتفريغات فيديوهات اليوتيوب والملخصات):\n"""\n${sourcesText}\n"""`,
    'أخرج الآن **`## ملخص الحقائق المنهجية الموثقة`** شاملاً كافة الحقائق والصفحات وتريكات الفيديوهات والتحقق من الاختيارات بدقة متناهية.',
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
      fallbackUsed: true,
      reason: 'no_sources',
    };
  }

  const apiKey = (params.geminiApiKey || '').trim();
  if (!apiKey && !params.generateFn) {
    return {
      ok: true,
      researchBrief: '',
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
          maxOutputTokens: 4096,
        }),
        timeoutMs
      );
      const cleanBrief = (brief || '').trim();
      if (cleanBrief) {
        return {
          ok: true,
          researchBrief: cleanBrief,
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
        fallbackUsed: true,
        reason: 'upstream_error',
      };
    }
  }

  return {
    ok: true,
    researchBrief: '',
    fallbackUsed: true,
    reason: 'empty_response',
  };
}
