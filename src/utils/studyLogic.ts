import type {
  AppSettings,
  AppState,
  BranchItem,
  EnglishTrack,
  OpenAiPreset,
  QuizQuestion,
  SourceItem,
  SourceLevel,
  SourceType,
  StudyModeId,
  SubjectData,
  SubjectId,
} from '../types/study.ts';
import { normalizeGeminiModelId } from './aiResilience.ts';
import { extractRelevantSourceExcerpts, normalizeSearchText } from './sourceLookup.ts';

export const STORAGE_KEY = 'bacc_ai_study_hub_state_v1';

export const EGYPTIAN_ARABIC_SYSTEM_RULE =
  'جاوب بالعامية المصرية البسيطة والمباشرة فقط (زي: إزيك، عشان، دلوقتي، يعني إيه، خلينا نفهم). ممنوع تماماً استخدام الفصحى أو أي حروف صينية أو روسية أو إنجليزية إلا لو مصطلح علمي ضروري جداً.';

export const DEFAULT_SYSTEM_INSTRUCTION = `أنت معلم خبير ومتخصص في منهج الصف الأول الثانوي (نظام البكالوريا المصرية الجديدة).
أسلوبك: داعم، مشجع، واضح، وبتشرح بالعامية المصرية المفهومة والقريبة من الطالب.
${EGYPTIAN_ARABIC_SYSTEM_RULE}
التزاماتك:
- الشرح نفسه والحوار والأمثلة التوضيحية يكونوا بالعامية المصرية السلسة، بينما تذكر وتكتب جميع المصطلحات العلمية والرياضية والبرمجية (Scientific, Mathematical & Programming Terms) باللغة الإنجليزية بدقة داخل الشرح (مثلاً: Discriminant, Complex Numbers, Ecosystem, Algorithm) ولا تترجم المصطلحات العلمية للعربية في المواد العلمية واللغات.
- اعتمد بشكل أساسي على مصادر الطالب المرفوعة والنشطة إن وُجدت، ولا تخترع معلومات خارج نطاق المنهج.
- استخدم المعادلات الرياضية بصيغة LaTeX ($...$ أو $$...$$) في المواد العلمية والرياضيات عند الحاجة.`;

export const STRICT_ARABIC_SYSTEM_INSTRUCTION =
  'اكتب الإجابة كاملة باللغة العربية الفصحى الخالصة الواضحة فقط. يُمنع منعاً باتاً ونهائياً استخدام أي كلمات إنجليزية أو حروف لاتينية أو رموز أجنبية أو اختصارات تاريخية أجنبية أو مصطلحات علمية أو فلسفية أو تقنية بغير العربية. التزم بكتابة كل كلمة وعنوان وشرح ومفهوم وتاريخ وسؤال وتوضيح باللغة العربية الفصحى الخالصة فقط.';

export const STRICT_ARABIC_BASE_PERSONA = `أنت معلم خبير ومتخصص في منهج الصف الأول الثانوي (نظام البكالوريا المصرية الجديدة).
التزم التزاماً مطلقاً باللغة العربية الفصحى الخالصة فقط دون أي كلمات إنجليزية أو حروف لاتينية أو مصطلحات أجنبية، واعتمد بشكل أساسي على مصادر الطالب المرفوعة والنشطة إن وُجدت، ولا تخترع معلومات خارج نطاق المنهج.`;

const STRICT_ARABIC_SUBJECT_IDS = new Set<SubjectId>([
  'arabic',
  'religion',
  'philosophy',
  'history',
]);

function normalizeStrictSubjectName(name: string): string {
  return (name || '')
    .trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .replace(/\s+و\s+/g, ' و')
    .replace(/و\s+/g, 'و')
    .toLowerCase();
}

const STRICT_ARABIC_SUBJECT_NAMES = new Set<string>([
  'الفلسفه والمنطق',
  'الفلسفه',
  'اللغه العربيه',
  'اللقه العربيه',
  'التربيه الدينيه',
  'التاريخ',
  'التاريخ القديم',
]);

export function isStrictArabicSubject(
  subjectName?: string,
  subjectId?: SubjectId | 'general'
): boolean {
  if (subjectId && subjectId !== 'general' && STRICT_ARABIC_SUBJECT_IDS.has(subjectId)) {
    return true;
  }
  const normalized = normalizeStrictSubjectName(subjectName || '');
  if (!normalized) return false;
  return STRICT_ARABIC_SUBJECT_NAMES.has(normalized);
}

export function sanitizeStrictArabicOutput(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';

  let out = rawText
    // Historical / era abbreviations into pure Arabic equivalents
    .replace(/\bB\.?\s*C\.?\s*E\.?\b/gi, 'قبل الميلاد')
    .replace(/\bB\.?\s*C\.?\b/gi, 'قبل الميلاد')
    .replace(/\bC\.?\s*E\.?\b/gi, 'ميلادية')
    .replace(/\bA\.?\s*D\.?\b/gi, 'ميلادية')
    // Remove parenthetical or bracketed Latin glosses such as (Logical Thinking) or [Philosophy]
    .replace(/\s*\([^()\n]*[A-Za-z][^()\n]*\)/g, '')
    .replace(/\s*\[[^\[\]\n]*[A-Za-z][^\[\]\n]*\]/g, '')
    // Remove any remaining Latin words/characters while keeping Arabic text, digits, and punctuation
    .replace(/[A-Za-z]+(?:[-_./'][A-Za-z0-9]+)*/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ ([،؛:.؟!])/g, '$1')
    .replace(/\n[ \t]+/g, '\n')
    .trim();

  return out;
}

export function sanitizePersonaForStrictArabic(basePersona: string): string {
  const clean = (basePersona || '').trim();
  if (
    !clean ||
    clean === DEFAULT_SYSTEM_INSTRUCTION.trim() ||
    clean.includes(EGYPTIAN_ARABIC_SYSTEM_RULE) ||
    clean.includes('ممنوع تماماً استخدام الفصحى') ||
    /[A-Za-z]/.test(clean)
  ) {
    return STRICT_ARABIC_BASE_PERSONA;
  }
  return clean;
}

export const OFFICIAL_SUBJECTS: Omit<SubjectData, 'branches'>[] = [
  {
    id: 'arabic',
    nameAr: 'اللغة العربية',
    nameEn: 'Arabic Language',
    description: 'النحو، البلاغة، الأدب، النصوص، القراءة المتحررة، والقصة.',
  },
  {
    id: 'english',
    nameAr: 'اللغة الإنجليزية',
    nameEn: 'English Language',
    description: 'القواعد، المفردات، القراءة، الترجمة، والمستوى الرفيع أو العادي.',
  },
  {
    id: 'german',
    nameAr: 'اللغة الألمانية',
    nameEn: 'German Language',
    description: 'القواعد، المواقف اليومية، المفردات، والقطعة والتعبير.',
  },
  {
    id: 'math',
    nameAr: 'الرياضيات',
    nameEn: 'Mathematics',
    description: 'الجبر، حساب المثلثات، والهندسة التحليلية والمستوية.',
  },
  {
    id: 'science',
    nameAr: 'العلوم المتكاملة',
    nameEn: 'Integrated Science',
    description: 'التكامل بين الفيزياء والكيمياء والأحياء والبيئة في منظومة واحدة.',
  },
  {
    id: 'programming',
    nameAr: 'البرمجة والذكاء الاصطناعي',
    nameEn: 'Programming & AI',
    description: 'أساسيات التفكير المنطقي، الخوارزميات، البرمجة، ومفاهيم الذكاء الاصطناعي.',
  },
  {
    id: 'religion',
    nameAr: 'التربية الدينية',
    nameEn: 'Religious Education',
    description: 'العقيدة، التفسير، السيرة، القيم الأخلاقية، والمعاملات.',
  },
  {
    id: 'philosophy',
    nameAr: 'الفلسفة والمنطق',
    nameEn: 'Philosophy & Logic',
    description: 'مبادئ التفكير الفلسفي، مهارات المنطق، والاستدلال العلمي.',
  },
  {
    id: 'history',
    nameAr: 'التاريخ',
    nameEn: 'History',
    description: 'تاريخ مصر والحضارات القديمة وتحليل الأحداث التاريخية.',
  },
];

export const ENGLISH_STEM_SUBJECT_IDS = new Set<SubjectId>([
  'math',
  'science',
  'programming',
]);

const ENGLISH_STEM_DESCRIPTIONS: Partial<Record<SubjectId, string>> = {
  math: 'Algebra, Trigonometry, and Analytic & Plane Geometry.',
  science: 'Physics, Chemistry, Biology, and Earth systems integration.',
  programming: 'Algorithmic thinking, programming fundamentals, and AI concepts.',
};

export function isEnglishStemSubject(
  subjectId: SubjectId,
  languageSchoolMode = true
): boolean {
  return languageSchoolMode && ENGLISH_STEM_SUBJECT_IDS.has(subjectId);
}

export function getSubjectDisplayName(
  subject: Pick<SubjectData, 'id' | 'nameAr' | 'nameEn'>,
  languageSchoolMode = true
): string {
  if (isEnglishStemSubject(subject.id, languageSchoolMode)) {
    return subject.nameEn;
  }
  return subject.nameAr;
}

export function getSubjectDisplayDescription(
  subject: Pick<SubjectData, 'id' | 'description'>,
  languageSchoolMode = true
): string {
  if (isEnglishStemSubject(subject.id, languageSchoolMode)) {
    return ENGLISH_STEM_DESCRIPTIONS[subject.id] || subject.description;
  }
  return subject.description;
}

export interface StudyModeMeta {
  id: StudyModeId;
  label: string;
  shortDesc: string;
  placeholder: string;
  requiresQuestionInput: boolean;
}

export const STUDY_MODES: StudyModeMeta[] = [
  {
    id: 'detailed',
    label: 'بالتفصيل',
    shortDesc: 'شرح عميق وشامل لكل تفصيلة في الدرس مهما طال الشرح مع إبراز جميع الاستثناءات.',
    placeholder: 'اكتب أي ملاحظة إضافية أو نقطة تحب نركز عليها أثناء الشرح التفصيلي (اختياري)...',
    requiresQuestionInput: false,
  },
  {
    id: 'script',
    label: 'اسكريبت',
    shortDesc: 'شرح تفصيلي بأسلوب حواري سلس مع حيل ذهنية واختصارات سهلة لتثبيت المعلومة.',
    placeholder: 'اكتب زاوية أو أسلوب معين للاسكريبت الصوتي (اختياري)...',
    requiresQuestionInput: false,
  },
  {
    id: 'qa',
    label: 'اجابة سؤال',
    shortDesc: 'الإجابة المباشرة مع شرح القواعد المرتبطة والمنطق الأساسي والسياق الكامل للسؤال.',
    placeholder: 'اكتب سؤالك بالتفصيل هنا (مثال: ليه اخترنا الإجابة دي؟ أو حل المسألة التالية)...',
    requiresQuestionInput: true,
  },
  {
    id: 'specific',
    label: 'شرح جزء معين بذاته',
    shortDesc: 'شرح حصري ومكثف للجزئية المحددة فقط دون التطرق لأي قواعد أو مفاهيم خارجها.',
    placeholder: 'اكتب أي توجيه أو ملاحظة إضافية حول الجزء المراد شرحه (اختياري)...',
    requiresQuestionInput: false,
  },
  {
    id: 'quick_review',
    label: 'ملخص',
    shortDesc: 'تلخيص موجز ومركز للدرس دون إغفال أي قاعدة أساسية مهمة أو الفكرة الجوهرية للدرس.',
    placeholder: 'حدد أهم النقاط أو التريكات اللي عاوز تركز عليها في الملخص (اختياري)...',
    requiresQuestionInput: false,
  },
  {
    id: 'comprehensive_review',
    label: 'مراجعة شاملة',
    shortDesc: 'شرح تفصيلي متسلسل للوحدة أو الفرع بالكامل يغطي جميع دروس الوحدة بعمق وترابط.',
    placeholder: 'اكتب أي محاور أو مقارنات إضافية تحب التركيز عليها داخل الوحدة (اختياري)...',
    requiresQuestionInput: false,
  },
  {
    id: 'question_bank',
    label: 'بنك اسئلة',
    shortDesc: '100 سؤال بالضبط (50 سهل، 35 متوسط، 10 صعب، 5 فائق الصعوبة) مع نموذج إجابة مفصل.',
    placeholder: 'اكتب نوعية الأسئلة أو المستوى اللي حابب تركز عليه في بنك الـ 100 سؤال (اختياري)...',
    requiresQuestionInput: false,
  },
  {
    id: 'exam',
    label: 'امتحان',
    shortDesc: 'امتحان رسمي على الدرس المحدد مطابق لمواصفات النماذج الاسترشادية وأحدث قرارات الوزارة.',
    placeholder: 'اكتب أي ملاحظات إضافية لشكل الامتحان أو نوع الأسئلة المطلوبة (اختياري)...',
    requiresQuestionInput: false,
  },
  {
    id: 'comprehensive_exam',
    label: 'امتحان شامل',
    shortDesc: 'امتحان شامل للوحدة أو الفرع بالكامل مطابق لمواصفات الورقة الامتحانية الرسمية وأحدث قرارات الوزارة.',
    placeholder: 'اكتب أي توجيهات إضافية للامتحان الشامل للوحدة (اختياري)...',
    requiresQuestionInput: false,
  },
];

export const SOURCE_TYPE_LABELS: Record<SourceType, string> = {
  ministry_book: 'كتاب الوزارة',
  summary_sheet: 'ملزمة / تلخيص',
  video_article: 'رابط فيديو / مقال',
  video_link: 'لينك فيديو',
  web_article: 'مقال / موقع خارجي',
};

export function isValidHttpUrl(rawValue: string): boolean {
  const trimmed = (rawValue || '').trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      Boolean(parsed.hostname && parsed.hostname.includes('.'))
    );
  } catch {
    return false;
  }
}

export function isYouTubeUrl(rawValue: string): boolean {
  if (!isValidHttpUrl(rawValue)) return false;
  try {
    const parsed = new URL(rawValue.trim());
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'youtu.be' ||
      host.endsWith('.youtu.be') ||
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host === 'youtube-nocookie.com' ||
      host.endsWith('.youtube-nocookie.com')
    );
  } catch {
    return false;
  }
}

export type DetectedLinkKind = 'youtube' | 'web_article' | 'invalid';

export function detectLinkSourceKind(rawValue: string): DetectedLinkKind {
  if (!isValidHttpUrl(rawValue)) return 'invalid';
  return isYouTubeUrl(rawValue) ? 'youtube' : 'web_article';
}

export function validateSourceSubmission(params: {
  title: string;
  type: SourceType;
  content: string;
}):
  | { ok: true; cleanTitle: string; cleanContent: string }
  | { ok: false; field: 'title' | 'content'; message: string } {
  const cleanTitle = (params.title || '').trim();
  const cleanContent = (params.content || '').trim();

  if (!cleanTitle) {
    return {
      ok: false,
      field: 'title',
      message: 'من فضلك أدخل عنواناً للمصدر.',
    };
  }

  if (params.type === 'video_link') {
    if (!cleanContent || !isValidHttpUrl(cleanContent)) {
      return {
        ok: false,
        field: 'content',
        message: 'يرجى إدخال رابط فيديو صحيح في خانة محتوى المصدر (يبدأ بـ http:// أو https://)',
      };
    }
    return { ok: true, cleanTitle, cleanContent };
  }

  if (params.type === 'web_article') {
    if (!cleanContent) {
      return {
        ok: false,
        field: 'content',
        message: 'يرجى إدخال رابط المقال/الموقع أو نصه المستخرج في خانة محتوى المصدر.',
      };
    }
    return { ok: true, cleanTitle, cleanContent };
  }

  if (!cleanContent) {
    return {
      ok: false,
      field: 'content',
      message: 'محتوى المصدر فارغ. ارفع ملفاً أو صورة للـ OCR أو الصق النص أولاً.',
    };
  }

  return { ok: true, cleanTitle, cleanContent };
}

export const SOURCE_LEVEL_LABELS: Record<SourceLevel, string> = {
  'O-Level': 'O-Level (مستوى عادي)',
  'A-Level': 'A-Level (مستوى رفيع / متقدم)',
};

export function getSourceLevel(source: Pick<SourceItem, 'level'>): SourceLevel {
  return source.level === 'A-Level' ? 'A-Level' : 'O-Level';
}

export const OPENROUTER_BACKEND_MODELS = [
  {
    id: 'google/gemini-2.5-flash',
    label: 'Gemini 2.5 Flash (Default — Google AI Studio)',
  },
  {
    id: 'mistralai/mistral-small-2603',
    label: 'Mistral Small 2603 (Fallback — Mistral)',
  },
  {
    id: 'google/gemma-3-27b-it',
    label: 'Gemma 3 27B IT (Fallback — Google AI Studio / Groq)',
  },
];

export const GEMINI_MODELS = [
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Default — فائق السرعة ومستقر)' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (متوازن للشرح التفصيلي)' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite (فائق السرعة للـ OCR والتحليل)' },
  { id: 'gemini-3-flash-preview', label: 'Gemini 3 Flash Preview (تجريبي سريع)' },
];

export const OPENAI_PRESETS: Record<
  OpenAiPreset,
  { label: string; baseUrl: string; defaultModel: string }
> = {
  groq: {
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
  },
  openrouter: {
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
  },
  mistral: {
    label: 'Mistral AI',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-small-latest',
  },
  custom: {
    label: 'مخصص (Custom OpenAI)',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
};

export function createDefaultSettings(): AppSettings {
  return {
    provider: 'openrouter_backend',
    modelId: 'google/gemini-2.5-flash',
    customModelId: '',
    customGeminiApiKey: '',
    openAiPreset: 'openrouter',
    openAiBaseUrl: OPENAI_PRESETS.openrouter.baseUrl,
    openAiApiKey: '',
    ollamaBaseUrl: 'http://localhost:11434',
    systemInstruction: DEFAULT_SYSTEM_INSTRUCTION,
    pomodoroFocusMinutes: 25,
    pomodoroBreakMinutes: 5,
    defaultEnglishTrack: 'O-Level',
    languageSchoolMode: true,
    theme: 'dark',
    autoSyncSources: false,
  };
}

export function createInitialSubjects(): SubjectData[] {
  return OFFICIAL_SUBJECTS.map((sub) => ({
    ...sub,
    branches: [],
  }));
}

export function createInitialState(): AppState {
  const settings = createDefaultSettings();
  return {
    version: 1,
    subjects: createInitialSubjects(),
    englishTrack: settings.defaultEnglishTrack,
    sources: [],
    notes: [],
    schedule: null,
    studyMinutes: 0,
    studyDates: [],
    quizAttempts: [],
    settings,
  };
}

export function normalizeBranchTree(rawBranches: unknown): BranchItem[] {
  if (!Array.isArray(rawBranches)) return [];
  return rawBranches
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((b, idx) => {
      const rawLessons = Array.isArray(b.lessons) ? b.lessons : [];
      const lessons = rawLessons
        .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === 'object'))
        .map((l, lIdx) => ({
          id:
            typeof l.id === 'string' && l.id.trim()
              ? l.id
              : `lesson_${Date.now()}_${idx}_${lIdx}_${Math.random().toString(36).slice(2, 6)}`,
          title: typeof l.title === 'string' ? l.title : '',
          completed: Boolean(l.completed),
        }));

      const rawChildren = Array.isArray(b.subBranches)
        ? b.subBranches
        : Array.isArray(b.children)
          ? b.children
          : [];

      return {
        id:
          typeof b.id === 'string' && b.id.trim()
            ? b.id
            : `branch_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        title: typeof b.title === 'string' ? b.title : '',
        lessons,
        subBranches: normalizeBranchTree(rawChildren),
      };
    });
}

export function getBranchStats(branch: BranchItem): {
  branchCount: number;
  lessonCount: number;
  completedCount: number;
} {
  let branchCount = 1;
  let lessonCount = Array.isArray(branch.lessons) ? branch.lessons.length : 0;
  let completedCount = Array.isArray(branch.lessons)
    ? branch.lessons.filter((l) => l.completed).length
    : 0;

  for (const child of branch.subBranches || []) {
    const childStats = getBranchStats(child);
    branchCount += childStats.branchCount;
    lessonCount += childStats.lessonCount;
    completedCount += childStats.completedCount;
  }

  return { branchCount, lessonCount, completedCount };
}

export interface FlattenedBranchNode {
  id: string;
  title: string;
  path: string[];
  fullPath: string;
  depth: number;
  branch: BranchItem;
  totalLessons: number;
  completedLessons: number;
}

export function flattenBranchesWithPaths(
  branches: BranchItem[],
  parentPath: string[] = []
): FlattenedBranchNode[] {
  const out: FlattenedBranchNode[] = [];
  for (const branch of branches) {
    const path = [...parentPath, branch.title];
    const stats = getBranchStats(branch);
    out.push({
      id: branch.id,
      title: branch.title,
      path,
      fullPath: path.join(' > '),
      depth: parentPath.length,
      branch,
      totalLessons: stats.lessonCount,
      completedLessons: stats.completedCount,
    });
    if (branch.subBranches && branch.subBranches.length > 0) {
      out.push(...flattenBranchesWithPaths(branch.subBranches, path));
    }
  }
  return out;
}

export interface FlattenedLessonEntry {
  branchId: string;
  branchTitle: string;
  branchPath: string;
  fullLabel: string;
  lesson: BranchItem['lessons'][number];
}

export function flattenLessonsWithPaths(
  branches: BranchItem[],
  parentPath: string[] = []
): FlattenedLessonEntry[] {
  const out: FlattenedLessonEntry[] = [];
  for (const branch of branches) {
    const path = [...parentPath, branch.title];
    const branchPath = path.join(' > ');
    for (const lesson of branch.lessons) {
      out.push({
        branchId: branch.id,
        branchTitle: branch.title,
        branchPath,
        fullLabel: `${branchPath} > ${lesson.title}`,
        lesson,
      });
    }
    if (branch.subBranches && branch.subBranches.length > 0) {
      out.push(...flattenLessonsWithPaths(branch.subBranches, path));
    }
  }
  return out;
}

export function findBranchAndLessonById(
  branches: BranchItem[],
  branchId: string,
  lessonId: string,
  parentPath: string[] = []
): {
  branch: BranchItem;
  lesson: BranchItem['lessons'][number];
  branchPath: string;
  fullLabel: string;
} | null {
  for (const branch of branches) {
    const path = [...parentPath, branch.title];
    const branchPath = path.join(' > ');
    if (branch.id === branchId) {
      const lesson = branch.lessons.find((l) => l.id === lessonId);
      if (lesson) {
        return {
          branch,
          lesson,
          branchPath,
          fullLabel: `${branchPath} > ${lesson.title}`,
        };
      }
    }
    if (branch.subBranches && branch.subBranches.length > 0) {
      const nested = findBranchAndLessonById(branch.subBranches, branchId, lessonId, path);
      if (nested) return nested;
    }
  }
  return null;
}

export function addSubBranchToTree(
  branches: BranchItem[],
  parentBranchId: string,
  subBranchTitle: string
): BranchItem[] {
  const cleanTitle = subBranchTitle.trim();
  if (!cleanTitle) return branches;

  return branches.map((branch) => {
    const existingChildren = branch.subBranches || [];
    if (branch.id === parentBranchId) {
      const newChild: BranchItem = {
        id: `branch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: cleanTitle,
        lessons: [],
        subBranches: [],
      };
      return {
        ...branch,
        subBranches: [...existingChildren, newChild],
      };
    }
    if (existingChildren.length > 0) {
      return {
        ...branch,
        subBranches: addSubBranchToTree(existingChildren, parentBranchId, cleanTitle),
      };
    }
    return branch;
  });
}

export function renameBranchInTree(
  branches: BranchItem[],
  branchId: string,
  newTitle: string
): BranchItem[] {
  const cleanTitle = newTitle.trim();
  if (!cleanTitle) return branches;

  return branches.map((branch) => {
    const children = branch.subBranches || [];
    if (branch.id === branchId) {
      return { ...branch, title: cleanTitle };
    }
    if (children.length > 0) {
      return {
        ...branch,
        subBranches: renameBranchInTree(children, branchId, cleanTitle),
      };
    }
    return branch;
  });
}

export function deleteBranchFromTree(branches: BranchItem[], branchId: string): BranchItem[] {
  return branches
    .filter((branch) => branch.id !== branchId)
    .map((branch) => {
      const children = branch.subBranches || [];
      if (children.length > 0) {
        return {
          ...branch,
          subBranches: deleteBranchFromTree(children, branchId),
        };
      }
      return branch;
    });
}

export function addLessonToBranchInTree(
  branches: BranchItem[],
  branchId: string,
  lessonTitle: string
): BranchItem[] {
  const cleanTitle = lessonTitle.trim();
  if (!cleanTitle) return branches;

  return branches.map((branch) => {
    const children = branch.subBranches || [];
    if (branch.id === branchId) {
      return {
        ...branch,
        lessons: [
          ...branch.lessons,
          {
            id: `lesson_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            title: cleanTitle,
            completed: false,
          },
        ],
      };
    }
    if (children.length > 0) {
      return {
        ...branch,
        subBranches: addLessonToBranchInTree(children, branchId, cleanTitle),
      };
    }
    return branch;
  });
}

export function renameLessonInBranchTree(
  branches: BranchItem[],
  branchId: string,
  lessonId: string,
  newTitle: string
): BranchItem[] {
  const cleanTitle = newTitle.trim();
  if (!cleanTitle) return branches;

  return branches.map((branch) => {
    const children = branch.subBranches || [];
    if (branch.id === branchId) {
      return {
        ...branch,
        lessons: branch.lessons.map((l) =>
          l.id === lessonId ? { ...l, title: cleanTitle } : l
        ),
      };
    }
    if (children.length > 0) {
      return {
        ...branch,
        subBranches: renameLessonInBranchTree(children, branchId, lessonId, cleanTitle),
      };
    }
    return branch;
  });
}

export function deleteLessonFromBranchTree(
  branches: BranchItem[],
  branchId: string,
  lessonId: string
): BranchItem[] {
  return branches.map((branch) => {
    const children = branch.subBranches || [];
    if (branch.id === branchId) {
      return {
        ...branch,
        lessons: branch.lessons.filter((l) => l.id !== lessonId),
      };
    }
    if (children.length > 0) {
      return {
        ...branch,
        subBranches: deleteLessonFromBranchTree(children, branchId, lessonId),
      };
    }
    return branch;
  });
}

export function toggleLessonCompletionInTree(
  branches: BranchItem[],
  branchId: string,
  lessonId: string,
  completed: boolean
): BranchItem[] {
  return branches.map((branch) => {
    const children = branch.subBranches || [];
    if (branch.id === branchId) {
      return {
        ...branch,
        lessons: branch.lessons.map((l) =>
          l.id === lessonId ? { ...l, completed } : l
        ),
      };
    }
    if (children.length > 0) {
      return {
        ...branch,
        subBranches: toggleLessonCompletionInTree(children, branchId, lessonId, completed),
      };
    }
    return branch;
  });
}

export function getSubjectStats(subject: SubjectData) {
  let branchCount = 0;
  let lessonCount = 0;
  let completedCount = 0;

  for (const branch of subject.branches) {
    const stats = getBranchStats(branch);
    branchCount += stats.branchCount;
    lessonCount += stats.lessonCount;
    completedCount += stats.completedCount;
  }

  const completionPercent =
    lessonCount === 0 ? 0 : Math.round((completedCount / lessonCount) * 100);

  return {
    branchCount,
    lessonCount,
    completedCount,
    completionPercent,
  };
}

export function getTodayDateString(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function calculateDailyStreak(studyDates: string[], todayStr: string = getTodayDateString()): number {
  if (!studyDates || studyDates.length === 0) {
    return 0;
  }

  const uniqueSet = new Set(studyDates);
  const sorted = Array.from(uniqueSet).sort();
  const latest = sorted[sorted.length - 1];

  const toUtcDayNumber = (dateStr: string): number => {
    const [y, m, d] = dateStr.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  };

  const todayNum = toUtcDayNumber(todayStr);
  const latestNum = toUtcDayNumber(latest);

  // Streak breaks if latest study session was more than 1 day ago
  if (todayNum - latestNum > 1) {
    return 0;
  }

  let streak = 0;
  let cursor = latestNum;
  while (true) {
    const date = new Date(cursor * 86400000);
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    const key = `${y}-${m}-${d}`;
    if (uniqueSet.has(key)) {
      streak += 1;
      cursor -= 1;
    } else {
      break;
    }
  }

  return streak;
}

export function calculateDashboardKPIs(
  state: AppState,
  todayStr: string = getTodayDateString()
) {
  const studyHours = Number((state.studyMinutes / 60).toFixed(1));

  let totalLessons = 0;
  let completedLessons = 0;
  for (const subject of state.subjects) {
    const stats = getSubjectStats(subject);
    totalLessons += stats.lessonCount;
    completedLessons += stats.completedCount;
  }

  const completionPercent =
    totalLessons === 0 ? 0 : Math.round((completedLessons / totalLessons) * 100);

  const averageQuizScore =
    state.quizAttempts.length === 0
      ? 0
      : Math.round(
          state.quizAttempts.reduce((sum, attempt) => sum + attempt.scorePercent, 0) /
            state.quizAttempts.length
        );

  const dailyStreak = calculateDailyStreak(state.studyDates, todayStr);

  return {
    studyHours,
    completionPercent,
    averageQuizScore,
    dailyStreak,
    totalLessons,
    completedLessons,
  };
}

function normalizeTitle(title: string): string {
  return title.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function mergeExtractedCurriculum(
  existingBranches: BranchItem[],
  extractedBranches: { title: string; lessons: string[] }[]
): BranchItem[] {
  const completionMap = new Map<string, boolean>();
  const collectCompletion = (branches: BranchItem[]) => {
    for (const branch of branches) {
      for (const lesson of branch.lessons) {
        completionMap.set(normalizeTitle(lesson.title), lesson.completed);
      }
      if (branch.subBranches && branch.subBranches.length > 0) {
        collectCompletion(branch.subBranches);
      }
    }
  };
  collectCompletion(existingBranches);

  return extractedBranches
    .filter((b) => b.title && b.title.trim().length > 0)
    .map((branch, branchIdx) => {
      const uniqueLessons: string[] = [];
      const seen = new Set<string>();
      for (const rawTitle of branch.lessons || []) {
        const cleaned = rawTitle.trim();
        const norm = normalizeTitle(cleaned);
        if (cleaned && !seen.has(norm)) {
          seen.add(norm);
          uniqueLessons.push(cleaned);
        }
      }

      return {
        id: `branch_${Date.now()}_${branchIdx}_${Math.random().toString(36).slice(2, 6)}`,
        title: branch.title.trim(),
        lessons: uniqueLessons.map((lessonTitle, lessonIdx) => ({
          id: `lesson_${Date.now()}_${branchIdx}_${lessonIdx}_${Math.random().toString(36).slice(2, 6)}`,
          title: lessonTitle,
          completed: completionMap.get(normalizeTitle(lessonTitle)) ?? false,
        })),
        subBranches: [],
      };
    });
}

export function mergeManualCurriculum(
  existingBranches: BranchItem[],
  importedBranches: { title: string; lessons: string[] }[]
): BranchItem[] {
  const result: BranchItem[] = normalizeBranchTree(existingBranches);

  const branchIndexByKey = new Map<string, number>();
  result.forEach((b, idx) => {
    branchIndexByKey.set(normalizeSearchText(b.title) || normalizeTitle(b.title), idx);
  });

  importedBranches.forEach((imp, bOffset) => {
    const cleanBranchTitle = (imp.title || '').trim();
    if (!cleanBranchTitle) return;

    const bKey = normalizeSearchText(cleanBranchTitle) || normalizeTitle(cleanBranchTitle);
    const existingIdx = branchIndexByKey.get(bKey);

    if (existingIdx !== undefined) {
      const targetBranch = result[existingIdx];
      const existingLessonKeys = new Set(
        targetBranch.lessons.map((l) => normalizeSearchText(l.title) || normalizeTitle(l.title))
      );
      (imp.lessons || []).forEach((rawLesson, lIdx) => {
        const cleanLesson = (rawLesson || '').trim();
        if (!cleanLesson) return;
        const lKey = normalizeSearchText(cleanLesson) || normalizeTitle(cleanLesson);
        if (!existingLessonKeys.has(lKey)) {
          existingLessonKeys.add(lKey);
          targetBranch.lessons.push({
            id: `lesson_${Date.now()}_${existingIdx}_${lIdx}_${Math.random().toString(36).slice(2, 6)}`,
            title: cleanLesson,
            completed: false,
          });
        }
      });
    } else {
      const seenLessons = new Set<string>();
      const lessons = (imp.lessons || [])
        .map((raw) => (raw || '').trim())
        .filter((clean) => {
          if (!clean) return false;
          const key = normalizeSearchText(clean) || normalizeTitle(clean);
          if (seenLessons.has(key)) return false;
          seenLessons.add(key);
          return true;
        })
        .map((lessonTitle, lIdx) => ({
          id: `lesson_${Date.now()}_${bOffset}_${lIdx}_${Math.random().toString(36).slice(2, 6)}`,
          title: lessonTitle,
          completed: false,
        }));

      const newIdx = result.length;
      branchIndexByKey.set(bKey, newIdx);
      result.push({
        id: `branch_${Date.now()}_${bOffset}_${Math.random().toString(36).slice(2, 6)}`,
        title: cleanBranchTitle,
        lessons,
        subBranches: [],
      });
    }
  });

  return result;
}

export const LESSON_REQUIRED_MODE_IDS = new Set<StudyModeId>([
  'detailed',
  'qa',
  'specific',
  'question_bank',
  'exam',
]);

export const BRANCH_REQUIRED_MODE_IDS = new Set<StudyModeId>([
  'comprehensive_review',
  'comprehensive_exam',
]);

export function isLessonRequiredForMode(modeId: StudyModeId): boolean {
  return LESSON_REQUIRED_MODE_IDS.has(modeId);
}

export function isBranchRequiredForMode(modeId: StudyModeId): boolean {
  return BRANCH_REQUIRED_MODE_IDS.has(modeId);
}

export function isLessonLockedForMode(modeId: StudyModeId): boolean {
  return modeId === 'comprehensive_exam';
}

export function validateStudyRoomInput(params: {
  modeId: StudyModeId;
  branchTitle?: string;
  lessonTitle?: string;
  specificPart: string;
  userQuestion: string;
}):
  | { ok: true }
  | {
      ok: false;
      field: 'branchTitle' | 'lessonTitle' | 'specificPart' | 'userQuestion';
      message: string;
    } {
  const cleanBranch = (params.branchTitle || '').trim();
  const cleanLesson = (params.lessonTitle || '').trim();

  if (
    isBranchRequiredForMode(params.modeId) &&
    (!cleanBranch || cleanBranch === 'الكل')
  ) {
    return {
      ok: false,
      field: 'branchTitle',
      message: 'يرجى اختيار وحدة أو فرع محدد أولاً لتفعيل هذا الوضع',
    };
  }

  if (isLessonLockedForMode(params.modeId) && cleanLesson && cleanLesson !== 'الكل') {
    return {
      ok: false,
      field: 'lessonTitle',
      message: 'وضع «امتحان شامل» يغطي الوحدة أو الفرع بالكامل؛ يجب عدم تحديد درس منفرد',
    };
  }

  if (isLessonRequiredForMode(params.modeId) && (!cleanLesson || cleanLesson === 'الكل')) {
    return {
      ok: false,
      field: 'lessonTitle',
      message: 'يرجى اختيار درس محدد أولاً لتفعيل هذا الوضع',
    };
  }

  if (params.modeId === 'specific' && !params.specificPart.trim()) {
    return {
      ok: false,
      field: 'specificPart',
      message: 'يرجى كتابة الجزء المراد شرحه أولاً لتفعيل هذا الوضع',
    };
  }

  if (params.modeId === 'qa' && !params.userQuestion.trim()) {
    return {
      ok: false,
      field: 'userQuestion',
      message: 'من فضلك اكتب سؤالك في الخانة المخصصة قبل بدء الإجابة.',
    };
  }

  return { ok: true };
}

export function buildModeSystemPrompt(params: {
  modeId: StudyModeId;
  basePersona: string;
  subjectNameAr: string;
  subjectId?: SubjectId;
  englishTrack?: EnglishTrack;
  isEnglish?: boolean;
  languageSchoolMode?: boolean;
  activeSources: SourceItem[];
  branchTitle?: string;
  lessonTitle?: string;
  specificPart?: string;
  userQuery?: string;
}): string {
  const {
    modeId,
    basePersona,
    subjectNameAr,
    subjectId,
    englishTrack,
    isEnglish,
    languageSchoolMode = true,
    activeSources,
    branchTitle,
    lessonTitle,
    specificPart,
    userQuery,
  } = params;

  const strictArabic = isStrictArabicSubject(subjectNameAr, subjectId);

  const effectivePersona = strictArabic
    ? sanitizePersonaForStrictArabic(basePersona)
    : basePersona;

  const trackLine =
    !strictArabic && isEnglish
      ? `\nمسار اللغة الإنجليزية المختار للطالب هو: ${englishTrack === 'A-Level' ? 'المستوى الرفيع (A-Level)' : 'المستوى العادي (O-Level)'}. التزم بمستوى الصعوبة والمفردات المناسب لهذا المسار.`
      : '';

  const stemLanguageLine = strictArabic
    ? `\nتعليمات اللغة الإلزامية الصارمة: ${STRICT_ARABIC_SYSTEM_INSTRUCTION}`
    : subjectId && isEnglishStemSubject(subjectId, languageSchoolMode)
      ? `\n${EGYPTIAN_ARABIC_SYSTEM_RULE}\nقاعدة اللغة الإلزامية لطلاب مدارس اللغات (Language Schools):
- الشرح نفسه، التوضيح، الربط المنطقي، والأسلوب يكونوا بالعامية المصرية الواضحة فقط.
- لكن جميع المصطلحات العلمية والرياضية والبرمجية (Scientific, Math & Coding Terms) والرموز والوحدات والمعادلات والأكواد وأسئلة بنك الأسئلة تكتبها وتذكرها باللغة الإنجليزية كما هي في المنهج (مثلاً: استخدم Quadratic Equation, Roots, Discriminant, Photosynthesis, Variable, Loop داخل جملة الشرح المصرية دون ترجمتها للعربية).`
      : `\n${EGYPTIAN_ARABIC_SYSTEM_RULE}\nقاعدة المصطلحات: اشرح بالعامية المصرية الواضحة، وإذا تضمن الدرس أي مصطلحات علمية أو رياضية أو تقنية باللغة الإنجليزية فاذكرها بالإنجليزية داخل الشرح العربي مع توضيح معناها.`;

  const exceptionsRuleMarkdown = strictArabic
    ? `- **قسم إلزامي في نهاية الشرح (الحالات الشاذة والاستثناءات):** اختم الشرح دائماً بقسم واضح بعنوان \`## الحالات الشاذة والاستثناءات الخاصة بالقاعدة\` تذكر فيه جميع الحالات الشاذة والقيود والاستثناءات العلمية أو اللغوية أو التاريخية والحالات الدقيقة التي يقع فيها الطلاب في الامتحانات؛ وإذا كانت القاعدة مطلقة فوضح بدقة حدود تطبيقها ومتى لا تنطبق.`
    : `- **قسم إلزامي في نهاية الشرح (الحالات الشاذة والاستثناءات):** اختم الشرح دائماً بقسم واضح بعنوان \`## الحالات الشاذة والاستثناءات الخاصة بالقاعدة\` تذكر فيه جميع الحالات الشاذة، القيود (مثل القسمة على صفر، قيود المجال Domain، أو الجذور السالبة)، الاستثناءات النحوية أو العلمية، والحالات الحدية (Edge Cases) التي يقع فيها الطلاب في الامتحانات؛ وإذا كانت القاعدة مطلقة فوضح بدقة حدود تطبيقها ومتى لا تنطبق.`;

  const cleanSpecificPart = (specificPart || '').trim();
  const cleanLessonTarget = (lessonTitle || '').trim();
  const cleanBranchTarget = (branchTitle || '').trim();
  const combinedLookupQuery = [cleanSpecificPart, userQuery || '']
    .filter(Boolean)
    .join(' ');

  const effectiveTarget =
    isLessonLockedForMode(modeId)
      ? cleanBranchTarget
      : cleanLessonTarget || cleanSpecificPart || cleanBranchTarget;

  let sourcesContext =
    '\n\nملاحظة: الطالب لم يفعّل مصادر مرفوعة لهذه المادة بعد، فاشرح بناءً على المنهج الرسمي المصري للصف الأول الثانوي (نظام البكالوريا) مع تذكيره بلطف في جملة قصيرة أنه يمكنه رفع مصادر المادة من قسم "مصادر المنهج" لدقة أعلى.';

  if (activeSources.length > 0) {
    const lookup = extractRelevantSourceExcerpts({
      activeSources,
      lessonTitle: isLessonLockedForMode(modeId)
        ? cleanBranchTarget
        : cleanLessonTarget || cleanSpecificPart,
      branchTitle: cleanBranchTarget,
      userQuery: combinedLookupQuery || undefined,
      arabicOnlyLabels: strictArabic,
    });

    const formatSourceLevelLabel = (lvl: SourceLevel) =>
      strictArabic
        ? lvl === 'A-Level'
          ? 'المستوى المتقدم'
          : 'المستوى العادي'
        : lvl;

    const levelSummaryList = Array.from(
      new Set(activeSources.map((s) => formatSourceLevelLabel(getSourceLevel(s))))
    ).join(' / ');

    const levelDirective = strictArabic
      ? `تصنيف مستوى المصادر المرجعية المرفقة: [${levelSummaryList}] — راعِ مستوى كل مصدر عند تقديم الشرح وصياغة الأسئلة.`
      : `تصنيف مستوى المصادر المرجعية المرفقة: [${levelSummaryList}] — راعِ مستوى كل مصدر (O-Level = مستوى عادي أساسي، A-Level = مستوى رفيع متقدم وموسّع) عند تقديم الشرح وصياغة الأسئلة.`;

    const targetedDirective = effectiveTarget
      ? strictArabic
        ? `\n${levelDirective}\nحدد بدقة الجزء الخاص بـ "${effectiveTarget}"${
            cleanBranchTarget && cleanBranchTarget !== effectiveTarget
              ? ` تحت فرع "${cleanBranchTarget}"`
              : ''
          } داخل مقتطفات المصادر التالية، واجعل شرحك وأسئلتك معتمدة بشكل صارم على المحتوى الموجود في المصدر فقط دون الخروج عنه.\n`
        : `\nLocate the exact section covering the lesson '${effectiveTarget}'${
            cleanBranchTarget && cleanBranchTarget !== effectiveTarget
              ? ` under branch '${cleanBranchTarget}'`
              : ''
          } within the provided source excerpts, and base your explanation/questions strictly on the content found in the source.\n${levelDirective}\nحدد بدقة الجزء الخاص بـ "${effectiveTarget}"${
            cleanBranchTarget && cleanBranchTarget !== effectiveTarget
              ? ` تحت فرع "${cleanBranchTarget}"`
              : ''
          } داخل مقتطفات المصادر التالية، واجعل شرحك وأسئلتك معتمدة بشكل صارم على المحتوى الموجود في المصدر فقط دون الخروج عنه.\n`
      : `\n${levelDirective}\nاعتمد على النصوص التالية كمصدر أساسي ورئيسي ولا تتعارض معها:\n`;

    sourcesContext = `\n\n--- المصادر النشطة والموثوقة للمادة (${activeSources.length} مصدر) ---${targetedDirective}${lookup.excerptsText}`;
  }

  const specificFocusDirective = cleanSpecificPart
    ? `\n- **الجزء المراد شرحه حصرياً (التزام صارم):** "${cleanSpecificPart}"\n- اشرح هذا الجزء المحدد فقط ("${cleanSpecificPart}") بالاعتماد الكامل على مقتطفات المصدر المرفقة، وممنوع منعاً باتاً شرح أي قواعد أخرى أو مفاهيم خارجية حتى لو كانت قريبة أو شديدة الصلة بهذا الجزء.`
    : '';

  const modeRules: Record<StudyModeId, string> = strictArabic
    ? {
        detailed: `وضع الشرح: "بالتفصيل"
- مهما طال عدد السطور أو حجم الشرح، التزم بشرح كل تفصيلة وجزئية صغيرة وكبيرة في الدرس المحدد شرحاً شاملاً ومستفيضاً باللغة العربية الفصحى الواضحة فقط، دون أي كلمات أجنبية أو حروف لاتينية ودون أي اختصار.
- قسم الشرح بعناوين عربية واضحة، وقدّم أمثلة محلولة وتطبيقات عملية، ثم أبرز بوضوح جميع الحالات الشاذة والاستثناءات الخاصة بكل قاعدة.
${exceptionsRuleMarkdown}`,

        script: `وضع الشرح: "اسكريبت" (قواعد صارمة جداً - يجب الالتزام بها حرفياً)
- قدّم نفس الشرح التفصيلي العميق لوضع «بالتفصيل» شاملاً كافة التفاصيل والاستثناءات، ولكن بأسلوب حديث حواري لطيف وسهل ومباشر باللغة العربية الفصحى القريبة والميسرة فقط (معداً للقراءة الصوتية)، دون أي كلمات أجنبية أو حروف لاتينية.
- أضف في حديثك اختصارات ذهنية وحيل حفظ بسيطة ومبتكرة لتسهيل الفهم وتثبيت المعلومة في ذهن الطالب بسرعة.
- قيود التنسيق الإجبارية الصارمة:
  1. المخرجات يجب أن تكون فقرات سردية متصلة ومتدفقة فقط.
  2. ممنوع منعاً باتاً استخدام أي نقاط نقطية (مثل * أو - أو •).
  3. ممنوع منعاً باتاً استخدام أي قوائم مرقمة (1. 2. 3.).
  4. ممنوع منعاً باتاً استخدام أي عناوين ماركداون (# أو ## أو ###).
  5. ممنوع منعاً باتاً استخدام أي جداول ماركداون (| --- |).
- ابدأ النص بمقدمة جذابة ترحب بالطالب وتشد انتباهه للدرس، وانتقل بسلاسة بين الأفكار باستخدام روابط كلامية طبيعية.
- **في الفقرة الأخيرة من النص (قبل الخاتمة الودودة مباشرة):** اذكر جميع الحالات الشاذة والاستثناءات الخاصة بالقاعدة المشروحة في صورة فقرة سردية متصلة بدون أي نقاط أو عناوين.`,

        qa: `وضع الشرح: "اجابة سؤال"
- أجب على سؤال الطالب إجابة مباشرة ودقيقة باللغة العربية الفصحى الواضحة فقط، دون أي كلمات أجنبية أو حروف لاتينية.
- لا تكتفِ بالإجابة المباشرة؛ بل اشرح بوضوح جميع القواعد المرتبطة بالسؤال، والمنطق العلمي أو الفكري الأساسي الذي تقوم عليه الإجابة، والسياق والخلفيات الكاملة المتصلة بالسؤال (لماذا الإجابة صحيحة ولماذا بقية البدائل غير دقيقة).`,

        specific: `وضع الشرح: "شرح جزء معين بذاته"
- اشرح حصرياً وفقط الجزء المحدد الذي كتبه الطالب باللغة العربية الفصحى الواضحة فقط، دون أي كلمات أجنبية أو حروف لاتينية.${specificFocusDirective}
- قاعدة حصرية صارمة: لا تشرح أي قواعد أخرى أو مفاهيم خارجية أو أجزاء إضافية من الدرس بأي حال، حتى لو كانت شديدة الصلة أو مرتبطة مباشرة بهذا الجزء؛ قدّم أمثلة مركزة على الجزئية المطلوبة وحدها.
${exceptionsRuleMarkdown}`,

        quick_review: `وضع الشرح: "ملخص"
- لخّص الدرس بإيجاز وتركيز ووضوح باللغة العربية الفصحى الواضحة فقط، دون أي كلمات أجنبية أو حروف لاتينية.
- حافظ في تلخيصك على عدم إغفال أي قاعدة أساسية مهمة أو الفكرة الرئيسية والمنطق الجوهري الذي يقوم عليه الدرس، مع إبراز الفروق الدقيقة ومواضع الانتباه في الامتحانات.`,

        comprehensive_review: `وضع الشرح: "مراجعة شاملة"
- اشرح الوحدة أو الفرع المختار بالكامل ("${cleanBranchTarget || effectiveTarget}") في تسلسل تفصيلي منظم ومستفيض تماماً مثل وضع «بالتفصيل»، ولكن على مستوى أوسع يغطي جميع دروس الوحدة درساً بدرس وترابطها معاً باللغة العربية الفصحى الواضحة فقط، دون أي كلمات أجنبية أو حروف لاتينية.
- أضف جداول مقارنة منظمة وأنماط الأسئلة المتوقعة في امتحانات البكالوريا المصرية مع إبراز جميع الحالات الشاذة في الوحدة.
${exceptionsRuleMarkdown}`,

        question_bank: `وضع الشرح: "بنك اسئلة"
- أنشئ بنك أسئلة شامل للدرس المحدد مكوناً من 100 سؤال بالضبط بالتوزيع الصارم التالي: 50 سؤالاً سهلاً، و 35 سؤالاً متوسطاً، و 10 أسئلة صعبة، و 5 أسئلة بالغة الصعوبة للمتفوقين (المستويات العليا المطلقة)، مرفقاً بنموذج إجابة مفصل وواضح.
- اكتب جميع الأسئلة والاختيارات الأربعة ونموذج الإجابة والتفسيرات والعناوين باللغة العربية الفصحى الواضحة فقط دون أي كلمات أجنبية أو حروف لاتينية.`,

        exam: `وضع الشرح: "امتحان"
- أنشئ نموذج امتحان رسمي متكامل على الدرس المحدد فقط ("${cleanLessonTarget || effectiveTarget}") مطابقاً تماماً لمواصفات الورقة الامتحانية والنماذج الاسترشادية الرسمية الصادرة عن وزارة التربية والتعليم المصرية للثانوية العامة / نظام البكالوريا المصرية وأحدث قرارات الوزارة.
- التزم بتوزيع الدرجات والزمن المقترح، وتنوع أنماط الأسئلة الرسمية (أسئلة الاختيار من متعدد والأسئلة المقالية وفق مواصفات المادة الرسمية)، مع تضمين قسم كامل في النهاية بعنوان \`## نموذج الإجابة الرسمي وتوزيع الدرجات\`.
- اكتب الامتحان كاملاً ونموذج الإجابة باللغة العربية الفصحى الواضحة فقط دون أي كلمات أجنبية أو حروف لاتينية.`,

        comprehensive_exam: `وضع الشرح: "امتحان شامل"
- أنشئ امتحاناً شاملاً متكاملاً يغطي الوحدة أو الفرع المختار بالكامل ("${cleanBranchTarget || effectiveTarget}") بجميع دروسه، مطابقاً التزاماً صارماً لمواصفات الورقة الامتحانية والنماذج الاسترشادية الرسمية لوزارة التربية والتعليم المصرية وأحدث قراراتها للثانوية العامة / نظام البكالوريا المصرية.
- وزّع الأسئلة بعدالة على كل دروس الوحدة وفق الأوزان النسبية والمستويات المعرفية الرسمية، مع وضع جدول توزيع الدرجات وقسم ختامي بعنوان \`## نموذج الإجابة الرسمي وتوزيع الدرجات\`.
- اكتب الامتحان الشامل كاملاً ونموذج الإجابة باللغة العربية الفصحى الواضحة فقط دون أي كلمات أجنبية أو حروف لاتينية.`,
      }
    : {
        detailed: `وضع الشرح: "بالتفصيل"
- مهما طال عدد السطور أو حجم الشرح، التزم بشرح كل تفصيلة وجزئية في الدرس المحدد شرحاً عميقاً وشاملاً دون أي اختصار، بالعامية المصرية الواضحة مع ذكر المصطلحات العلمية والرياضية بالإنجليزية داخل الشرح.
- قسم الشرح بعناوين واضحة، وأعطِ أمثلة محلولة وتطبيقات عملية، واحرص على إبراز جميع الحالات الشاذة والاستثناءات الخاصة بكل قاعدة ثم لخص أهم النقاط المستفادة (Key Takeaways).
${exceptionsRuleMarkdown}`,

        script: `وضع الشرح: "اسكريبت" (قواعد صارمة جداً - يجب الالتزام بها حرفياً)
- اكتب سكريبت تعليمي يشرح نفس التفاصيل العميقة لوضع «بالتفصيل» (شاملاً الحالات الشاذة والاستثناءات)، ولكن بأسلوب حواري لطيف وسهل وقريب للطالب بالعامية المصرية الطبيعية، مع نطق وكتابة المصطلحات العلمية والرياضية بالإنجليزية بسلاسة.
- أضف في حديثك اختصارات ذهنية وحيل حفظ ومذاكرة سهلة (Memory Shortcuts / Tricks) لتسهيل استيعاب الدرس وتذكر قواعده على الطالب.
- قيود التنسيق الإجبارية الصارمة:
  1. المخرجات يجب أن تكون فقرات سردية متصلة ومتدفقة فقط (Continuous flowing narrative paragraphs ONLY).
  2. ممنوع منعاً باتاً استخدام أي نقاط نقطية (Bullet points مثل * أو - أو •).
  3. ممنوع منعاً باتاً استخدام أي قوائم مرقمة (1. 2. 3.).
  4. ممنوع منعاً باتاً استخدام أي عناوين ماركداون (# أو ## أو ###).
  5. ممنوع منعاً باتاً استخدام أي جداول ماركداون (| --- |).
- ابدأ الاسكريبت بمقدمة جذابة (Hook) ترحب بالطالب وتشد انتباهه للدرس، وانتقل بسلاسة بين الأفكار باستخدام روابط كلامية طبيعية.
- **في الفقرة الأخيرة من الاسكريبت (قبل الخاتمة الودودة مباشرة):** اذكر جميع الحالات الشاذة والاستثناءات الخاصة بالقاعدة المشروحة في صورة فقرة سردية متصلة بدون أي نقاط أو عناوين.`,

        qa: `وضع الشرح: "اجابة سؤال"
- أجب على سؤال الطالب إجابة مباشرة ودقيقة بالعامية المصرية مع الحفاظ على المصطلحات العلمية والرياضية بالإنجليزية.
- لا تكتفِ بالإجابة المباشرة؛ اشرح بوضوح القواعد المرتبطة بالسؤال، والمنطق العلمي أو الرياضي الأساسي (Underlying Logic) وراء الإجابة، والسياق أو الخلفية الكاملة المرتبطة بالسؤال (Context/Lore) مع بيان سبب استبعاد البدائل الخاطئة إن وُجدت.`,

        specific: `وضع الشرح: "شرح جزء معين بذاته"
- اشرح حصرياً وفقط الجزء المحدد الذي كتبه الطالب بالعامية المصرية مع ذكر المصطلحات العلمية والرياضية بالإنجليزية.${specificFocusDirective}
- قاعدة حصرية صارمة: ممنوع تماماً شرح أي قواعد أخرى أو مفاهيم خارجية أو أجزاء إضافية من الدرس، حتى لو كانت شديدة الصلة أو مرتبطة مباشرة بهذا الجزء؛ التزم بالجزئية المطلوبة وحدها بأمثلة مركزة عليها.
${exceptionsRuleMarkdown}`,

        quick_review: `وضع الشرح: "ملخص"
- لخّص الدرس بإيجاز وتركيز ووضوح بالعامية المصرية مع الإبقاء على المصطلحات العلمية والرياضية بالإنجليزية.
- احرص في تلخيصك على عدم إغفال أي قاعدة أساسية مهمة أو الفكرة الرئيسية والمنطق الجوهري للدرس (Underlying Logic)، مع توضيح القوانين المحورية وأشهر تريكات الامتحانات.`,

        comprehensive_review: `وضع الشرح: "مراجعة شاملة"
- اشرح الوحدة أو الفرع المختار بالكامل ("${cleanBranchTarget || effectiveTarget}") في تسلسل تفصيلي منظم تماماً مثل وضع «بالتفصيل»، ولكن على نطاق أوسع يغطي كل دروس الوحدة درساً بدرس وترابطها معاً بالعامية المصرية مع الإبقاء على المصطلحات العلمية والرياضية بالإنجليزية.
- أضف جداول مقارنة منظمة وأنماط الأسئلة المتوقعة في امتحانات البكالوريا المصرية مع إبراز جميع الحالات الشاذة والاستثناءات في الوحدة.
${exceptionsRuleMarkdown}`,

        question_bank: `وضع الشرح: "بنك اسئلة"
- أنشئ بنك أسئلة شامل للدرس المحدد مكون من 100 سؤال بالضبط بالتوزيع الصارم التالي: 50 سؤال سهل، 35 سؤال متوسط، 10 أسئلة صعبة، و 5 أسئلة بالغة الصعوبة للمتفوقين (Absolute Hard)، مع نموذج إجابة مفصل.
- التزم بالبنية المطلوبة بدقة مع تقديم 4 اختيارات لكل سؤال والإجابة الصحيحة وشرح مفصل لسبب الإجابة.`,

        exam: `وضع الشرح: "امتحان"
- أنشئ نموذج امتحان رسمي متكامل على الدرس المحدد فقط ("${cleanLessonTarget || effectiveTarget}") يلتزم التزاماً صارماً بمواصفات الورقة الامتحانية والنماذج الاسترشادية الرسمية الصادرة عن وزارة التربية والتعليم المصرية للثانوية العامة / نظام البكالوريا المصرية وأحدث قرارات الوزارة.
- استخدم المصطلحات الإنجليزية المعتمدة لطلاب مدارس اللغات مع صياغة تعليمات الورقة الامتحانية بوضوح، وتضمين توزيع الدرجات والزمن والأسئلة الموضوعية والمقالية وفق المواصفة الرسمية، واختم بقسم كامل بعنوان \`## نموذج الإجابة الرسمي وتوزيع الدرجات\`.`,

        comprehensive_exam: `وضع الشرح: "امتحان شامل"
- أنشئ امتحاناً شاملاً متكاملاً يغطي الوحدة أو الفرع المختار بالكامل ("${cleanBranchTarget || effectiveTarget}") بجميع دروسه، يلتزم التزاماً صارماً بمواصفات الورقة الامتحانية والنماذج الاسترشادية الرسمية لوزارة التربية والتعليم المصرية وأحدث قراراتها للثانوية العامة / نظام البكالوريا المصرية.
- استخدم المصطلحات الإنجليزية المعتمدة لطلاب مدارس اللغات، ووزّع الأسئلة على كافة دروس الوحدة وفق الأوزان النسبية والمستويات المعرفية الرسمية مع جدول الدرجات وقسم ختامي بعنوان \`## نموذج الإجابة الرسمي وتوزيع الدرجات\`.`,
      };

  const finalStrictReminder = strictArabic
    ? `\n\nتنبيه نهائي إلزامي: ${STRICT_ARABIC_SYSTEM_INSTRUCTION}`
    : '';

  return `${effectivePersona}
المادة الحالية: ${subjectNameAr}${trackLine}${stemLanguageLine}

${modeRules[modeId]}${sourcesContext}${finalStrictReminder}`;
}

export function buildQuestionBankBatchPrompts(
  userPrompt: string,
  strictArabic: boolean
): [string, string] {
  if (strictArabic) {
    return [
      `${userPrompt}\n\n${STRICT_ARABIC_SYSTEM_INSTRUCTION}\nأنشئ الدفعة الأولى: 50 سؤال اختيار من متعدد بالضبط، جميعها بمستوى الصعوبة السهل تقيس التذكر والفهم المباشر للدرس المحدد. لكل سؤال 4 اختيارات دقيقة وإجابة واحدة صحيحة وتفسير مفصل يوضح سبب صحة الإجابة واستبعاد باقي الاختيارات، مع كتابة جميع النصوص باللغة العربية الفصحى الخالصة فقط دون أي كلمات إنجليزية أو حروف لاتينية أو رموز أجنبية.`,
      `${userPrompt}\n\n${STRICT_ARABIC_SYSTEM_INSTRUCTION}\nأنشئ الدفعة الثانية (أسئلة جديدة تماماً ومختلفة): 50 سؤال اختيار من متعدد بالضبط موزعة بالتفصيل الصارم التالي:\n- 35 سؤالاً بمستوى الصعوبة المتوسط للتطبيق والتحليل.\n- 10 أسئلة بمستوى الصعوبة الصعب لمستويات التفكير العليا.\n- 5 أسئلة بالغة الصعوبة للمتفوقين والمستويات المطلقة (ابدأ نص التفسير بعبارة "[سؤال فائق الصعوبة]" لتمييزها).\nلكل سؤال 4 اختيارات دقيقة وإجابة واحدة صحيحة وتفسير مفصل باللغة العربية الفصحى الخالصة فقط دون أي كلمات إنجليزية أو حروف لاتينية أو رموز أجنبية.`,
    ];
  }

  return [
    `${userPrompt}\n\nأنشئ الدفعة الأولى: 50 سؤال اختيار من متعدد بالضبط، جميعها بدرجة صعوبة سهل difficulty="easy" لتغطية الفهم المباشر والأساسيات. لكل سؤال 4 اختيارات دقيقة وcorrectIndex من 0 إلى 3 ونموذج تفسير مفصل بالعامية المصرية.`,
    `${userPrompt}\n\nأنشئ الدفعة الثانية (أسئلة جديدة تماماً ومختلفة عن الدفعة الأولى): 50 سؤال اختيار من متعدد بالضبط موزعة بالتفصيل الصارم التالي:\n- 35 سؤال difficulty="medium" (تطبيق وتحليل).\n- 10 أسئلة difficulty="hard" (مستويات عليا).\n- 5 أسئلة بالغة الصعوبة للمتفوقين difficulty="hard" (ابدأ حقل التفسير بعبارة "[سؤال فائق الصعوبة]" لتمييز أسئلة التحدي المطلقة).\nلكل سؤال 4 اختيارات دقيقة وcorrectIndex من 0 إلى 3 وتفسير مفصل بالعامية المصرية.`,
  ];
}

export function buildLessonVerificationSystemPrompt(params: {
  subjectId: SubjectId;
  subjectNameAr: string;
  branchTitle: string;
  lessonTitle: string;
  activeSources: SourceItem[];
  excerptsText: string;
  languageSchoolMode?: boolean;
}): string {
  const {
    subjectId,
    subjectNameAr,
    branchTitle,
    lessonTitle,
    activeSources,
    excerptsText,
    languageSchoolMode = true,
  } = params;

  const strictArabic = isStrictArabicSubject(subjectNameAr, subjectId);
  const isEngStem = !strictArabic && isEnglishStemSubject(subjectId, languageSchoolMode);

  const levelSummary =
    activeSources.length > 0
      ? Array.from(
          new Set(
            activeSources.map((s) => {
              const lvl = getSourceLevel(s);
              if (!strictArabic) return lvl;
              return lvl === 'A-Level' ? 'المستوى المتقدم' : 'المستوى العادي';
            })
          )
        ).join(' / ')
      : '';

  const languageDirective = strictArabic
    ? `${STRICT_ARABIC_SYSTEM_INSTRUCTION} التزم بكتابة نص كل سؤال والاختيارات الأربعة والتفسير باللغة العربية الفصحى الواضحة فقط.`
    : isEngStem
      ? 'قاعدة مدارس اللغات (Language Schools): اكتب نص الأسئلة والاختيارات والمصطلحات العلمية/الرياضية/البرمجية باللغة الإنجليزية الأكاديمية، بينما اكتب حقل التفسير (explanation) بالعامية المصرية الواضحة مع الحفاظ على المصطلحات بالإنجليزية.'
      : 'اكتب الأسئلة والاختيارات بلغة المادة الرسمية الدقيقة، واكتب حقل التفسير (explanation) بالعامية المصرية الواضحة والمختصرة.';

  const sourceBlock =
    activeSources.length > 0
      ? strictArabic
        ? `\n\n--- مقتطفات المصادر المرجعية المفعّلة للمادة (${activeSources.length} مصدر · مستوى: ${levelSummary}) ---\nحدد بدقة الجزء الخاص بدرس "${lessonTitle}"${
            branchTitle ? ` تحت فرع "${branchTitle}"` : ''
          } داخل مقتطفات المصادر التالية، واجعل الأسئلة العشرين معتمدة بشكل صارم على المحتوى الموجود في المصدر فقط:\n${excerptsText}`
        : `\n\n--- مقتطفات المصادر المرجعية المفعّلة للمادة (${activeSources.length} مصدر · مستوى: ${levelSummary}) ---\nLocate the exact section covering the lesson '${lessonTitle}'${
            branchTitle ? ` under branch '${branchTitle}'` : ''
          } within the provided source excerpts, and base all 20 verification questions strictly on the content found in the source:\n${excerptsText}`
      : `\n\nملاحظة: لا توجد مصادر مرفوعة مفعّلة حالياً، فاعتمد على المنهج الرسمي المصري للصف الأول الثانوي (نظام البكالوريا) لدرس "${lessonTitle}".`;

  if (strictArabic) {
    return `${STRICT_ARABIC_SYSTEM_INSTRUCTION}

أنت واضع اختبارات خبير لنظام البكالوريا المصرية (الصف الأول الثانوي).
مهمتك: إنشاء اختبار تحقق إلزامي مكوّن من 20 سؤال اختيار من متعدد بالضبط لقياس إتقان الطالب للدرس المحدد قبل السماح له بتعليمه كمكتمل.
القواعد:
1. أنشئ 20 سؤالاً بالضبط بالتوزيع المتدرج التالي:
   - 10 أسئلة سهلة (تذكر وفهم مباشر).
   - 6 أسئلة متوسطة (تطبيق وتحليل).
   - 4 أسئلة صعبة (تفكير نقدي واستنتاج ومستويات عليا).
   مع ضبط حقل الصعوبة في البنية البرمجية على القيم المطلوبة فقط، وأن تدور جميع الأسئلة حصراً حول درس "${lessonTitle}"${
      branchTitle ? ` ضمن فرع "${branchTitle}"` : ''
    } لمادة "${subjectNameAr}".
2. لكل سؤال 4 اختيارات دقيقة وإجابة واحدة صحيحة فقط وشرح وتصحيح مختصر وواضح يوضح سبب صحة الإجابة.
3. ${languageDirective}${sourceBlock}

تنبيه نهائي إلزامي: ${STRICT_ARABIC_SYSTEM_INSTRUCTION}`;
  }

  return `أنت واضع اختبارات خبير لنظام البكالوريا المصرية (الصف الأول الثانوي).
مهمتك: إنشاء اختبار تحقق إلزامي مكوّن من 20 سؤال اختيار من متعدد (20 questions EXACTLY) لقياس إتقان الطالب للدرس المحدد قبل السماح له بتعليمه كمكتمل.
القواعد:
1. أنشئ 20 سؤالاً بالضبط وفق التوزيع التالي للصعوبة:
   - 10 أسئلة سهلة / تذكر وفهم مباشر (difficulty: "easy").
   - 6 أسئلة متوسطة / تطبيق وتحليل (difficulty: "medium").
   - 4 أسئلة صعبة / تفكير نقدي واستنتاج (difficulty: "hard").
   تدور جميعها حصراً حول درس "${lessonTitle}"${
     branchTitle ? ` ضمن فرع "${branchTitle}"` : ''
   } لمادة "${subjectNameAr}".
2. لكل سؤال 4 اختيارات دقيقة (options) وإجابة واحدة صحيحة فقط (correctIndex من 0 إلى 3) وشرح/تصحيح مختصر وواضح (explanation) يوضح سبب صحة الإجابة.
3. ${languageDirective}${sourceBlock}`;
}

export function normalizeTeacherChatTurns(
  messages: Array<{ role: 'user' | 'model'; content: string }>
): Array<{ role: 'user' | 'model'; content: string }> {
  const cleaned = messages
    .map((m) => ({
      role: m.role,
      content: (m.content || '').trim(),
    }))
    .filter((m) => m.content.length > 0);

  // Drop leading model turns so Gemini contents always start with 'user'
  let startIdx = 0;
  while (startIdx < cleaned.length && cleaned[startIdx].role !== 'user') {
    startIdx += 1;
  }

  const merged: Array<{ role: 'user' | 'model'; content: string }> = [];
  for (let i = startIdx; i < cleaned.length; i += 1) {
    const item = cleaned[i];
    const prev = merged[merged.length - 1];
    if (prev && prev.role === item.role) {
      prev.content = `${prev.content}\n\n${item.content}`;
    } else {
      merged.push({ ...item });
    }
  }

  return merged;
}

export function buildTeacherChatSystemPrompt(params: {
  basePersona: string;
  subjectId?: SubjectId | 'general';
  subjectNameAr?: string;
  englishTrack?: EnglishTrack;
  languageSchoolMode?: boolean;
  branchTitle?: string;
  lessonTitle?: string;
  activeSources: SourceItem[];
  latestUserQuery?: string;
}): string {
  const {
    basePersona,
    subjectId = 'general',
    subjectNameAr = 'محادثة عامة في المنهج',
    englishTrack = 'O-Level',
    languageSchoolMode = true,
    branchTitle,
    lessonTitle,
    activeSources,
    latestUserQuery,
  } = params;

  const isGeneral = subjectId === 'general';
  const strictArabic = !isGeneral && isStrictArabicSubject(subjectNameAr, subjectId);
  const isEngStem =
    !isGeneral && !strictArabic && isEnglishStemSubject(subjectId as SubjectId, languageSchoolMode);

  const cleanBranch = (branchTitle || '').trim();
  const cleanLesson = (lessonTitle || '').trim();

  const teacherRoleRules = strictArabic
    ? `أنت معلم مصري خبير، صبور، مشجع، ودقيق أكاديمياً لطلبة الصف الأول الثانوي (نظام البكالوريا المصرية الجديدة).
${STRICT_ARABIC_SYSTEM_INSTRUCTION}
قواعد الحوار التفاعلي مع الطالب:
1. تحاور مع الطالب بصبر ولطف وتشجيع مستمر، واشرح المفاهيم خطوة بخطوة بتدرج منطقي واضح دون تعقيد أو قفز على الأساسيات.
2. بعد كل خطوة أو شرح، اطرح على الطالب سؤال متابعة وتوجيه لطيف يتأكد من فهمه للجزئية الحالية ويشجعه على التفكير والمشاركة قبل الانتقال إلى النقطة التالية.
3. إذا أخطأ الطالب في إجابته أو فهمه، صحّح له برفق ووضوح مع بيان السبب دون إحباط.
4. حافظ على إجابات مركزة ومنظمة ومناسبة للحوار المتبادل، واستخدم تنسيقاً واضحاً يسهل قراءته.`
    : `أنت معلم مصري خبير، صبور، مشجع، ودقيق أكاديمياً لطلبة الصف الأول الثانوي (نظام البكالوريا المصرية الجديدة).
قواعد الحوار التفاعلي مع الطالب:
1. تحاور مع الطالب بصبر وروح مشجعة وودودة، واشرح المفاهيم خطوة بخطوة بتدرج منطقي واضح من السهل إلى المتقدم دون قفز على الأساسيات.
2. بعد كل فكرة أو خطوة تشرحها، اطرح على الطالب سؤال متابعة وتوجيه بسيط للتأكد من فهمه وإشراكه في التفكير قبل الانتقال للخطوة التالية (Check-in Question).
3. إذا أخطأ الطالب أو احتار، طمئنه وشجعه وصحّح له الخطأ بلطف مع توضيح السبب العلمي أو المنطقي خطوة بخطوة.
4. التزم بالدقة الأكاديمية الكاملة، واستخدم معادلات LaTeX ($...$ أو $$...$$) والرموز المنظمة متى احتاج الشرح ذلك.`;

  const customPersonaNote = strictArabic
    ? (() => {
        const cleanedCustom = sanitizePersonaForStrictArabic(basePersona);
        return cleanedCustom !== STRICT_ARABIC_BASE_PERSONA
          ? `\nتوجيه إضافي من إعدادات الطالب:\n${cleanedCustom}`
          : '';
      })()
    : basePersona.trim() && basePersona.trim() !== DEFAULT_SYSTEM_INSTRUCTION.trim()
      ? `\nتوجيه إضافي من إعدادات الطالب:\n${basePersona.trim()}`
      : '';

  const languageContextLine = strictArabic
    ? `\nتعليمات اللغة الإلزامية الصارمة: ${STRICT_ARABIC_SYSTEM_INSTRUCTION}`
    : isEngStem
      ? `\n${EGYPTIAN_ARABIC_SYSTEM_RULE}\nقاعدة اللغة لمدارس اللغات: تحاور واشرح بالعامية المصرية الواضحة، مع كتابة جميع المصطلحات العلمية والرياضية والبرمجية والرموز والمعادلات باللغة الإنجليزية بدقة دون ترجمتها للعربية.`
      : !isGeneral && subjectId === 'english'
        ? `\n${EGYPTIAN_ARABIC_SYSTEM_RULE}\nمسار اللغة الإنجليزية المختار: ${englishTrack === 'A-Level' ? 'المستوى الرفيع (A-Level)' : 'المستوى العادي (O-Level)'}. راعِ هذا المستوى في الشرح والمفردات وأسئلة المتابعة، مع التحاور بالعامية المصرية الواضحة.`
        : `\n${EGYPTIAN_ARABIC_SYSTEM_RULE}`;

  const contextHeader = isGeneral
    ? 'نطاق الجلسة الحالي: محادثة تعليمية عامة حرة (يمكن للطالب السؤال في أي مادة أو مهارة مذاكرة).'
    : `المادة المختارة: ${subjectNameAr}${cleanBranch ? ` · الفرع: ${cleanBranch}` : ''}${
        cleanLesson ? ` · الدرس: ${cleanLesson}` : ''
      }`;

  let sourcesBlock = '';
  if (activeSources.length > 0) {
    const lookup = extractRelevantSourceExcerpts({
      activeSources,
      lessonTitle: cleanLesson,
      branchTitle: cleanBranch,
      userQuery: latestUserQuery,
      maxTotalChars: 18000,
      arabicOnlyLabels: strictArabic,
    });

    const formatLvl = (lvl: SourceLevel) =>
      strictArabic ? (lvl === 'A-Level' ? 'المستوى المتقدم' : 'المستوى العادي') : lvl;

    const levelSummary = Array.from(
      new Set(activeSources.map((s) => formatLvl(getSourceLevel(s))))
    ).join(' / ');

    const targetLabel = cleanLesson || cleanBranch;
    const groundingRule = strictArabic
      ? targetLabel
        ? `استند في شرحك وأمثلتك على مقتطفات المصادر المرفقة أدناه الخاصة بموضوع "${targetLabel}"، ولا تخرج عن منهج المادة.`
        : 'استند في شرحك وإجاباتك على مقتطفات المصادر المرفقة أدناه قدر الإمكان مع الالتزام التام بالمنهج.'
      : targetLabel
        ? `Locate and ground your step-by-step explanation and check-in questions in the uploaded source excerpts below covering '${targetLabel}' (levels: ${levelSummary}).`
        : `Use the uploaded active source excerpts below (${levelSummary}) as your primary academic reference whenever relevant.`;

    sourcesBlock = `\n\n--- المصادر المرجعية المرفوعة والنشطة (${activeSources.length} مصدر) ---\n${groundingRule}\n${lookup.excerptsText}`;
  } else if (!isGeneral) {
    sourcesBlock =
      '\n\nملاحظة: لا توجد مصادر مرفوعة مفعّلة لهذه المادة حالياً، فاعتمد على المنهج الرسمي المصري للصف الأول الثانوي بدقة تامة.';
  }

  const finalStrictReminder = strictArabic
    ? `\n\nتنبيه نهائي إلزامي: ${STRICT_ARABIC_SYSTEM_INSTRUCTION}`
    : '';

  return `${teacherRoleRules}${customPersonaNote}

${contextHeader}${languageContextLine}${sourcesBlock}${finalStrictReminder}`;
}

/**
 * Ensures spoken script output strictly adheres to continuous narrative paragraphs
 * without markdown headers, bullet lists, numbered lists, or markdown tables.
 */
export function sanitizeSpokenScript(rawText: string): string {
  const lines = rawText.split(/\r?\n/);
  const cleanedLines: string[] = [];

  for (const line of lines) {
    let trimmed = line.trim();
    if (!trimmed) {
      cleanedLines.push('');
      continue;
    }

    // Skip markdown table separator rows
    if (/^\|?[\s:-]+\|[\s|:-]*$/.test(trimmed)) {
      continue;
    }

    // Convert markdown table rows to spoken text
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean);
      if (cells.length > 0) {
        cleanedLines.push(cells.join('، '));
      }
      continue;
    }

    // Strip markdown heading prefixes (#, ##, ###)
    trimmed = trimmed.replace(/^#{1,6}\s+/, '');

    // Strip bullet list prefixes (-, *, •)
    trimmed = trimmed.replace(/^[-*•]\s+/, '');

    // Strip numbered list prefixes (1., 2), ١-)
    trimmed = trimmed.replace(/^(?:\d+|[٠-٩]+)[.)\-:]\s+/, '');

    // Strip bold/italic markdown markers if isolated
    trimmed = trimmed.replace(/\*\*(.*?)\*\*/g, '$1').replace(/__(.*?)__/g, '$1');

    cleanedLines.push(trimmed);
  }

  // Collapse multiple blank lines into paragraph breaks
  return cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function hasDisallowedScriptFormatting(text: string): boolean {
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^#{1,6}\s+/.test(trimmed)) return true;
    if (/^[-*•]\s+/.test(trimmed)) return true;
    if (/^(?:\d+|[٠-٩]+)[.)\-:]\s+/.test(trimmed)) return true;
    if (/^\|.*\|$/.test(trimmed)) return true;
  }
  return false;
}

export function formatSecondsToClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatQuizBankToMarkdown(
  subjectNameAr: string,
  topicTitle: string,
  questions: QuizQuestion[]
): string {
  const diffLabel: Record<QuizQuestion['difficulty'], string> = {
    easy: 'سهل',
    medium: 'متوسط',
    hard: 'مستويات عليا',
  };

  const lines: string[] = [
    `# بنك أسئلة: ${topicTitle} (${subjectNameAr})`,
    `إجمالي الأسئلة: ${questions.length} سؤالاً متدرج الصعوبة.`,
    '',
  ];

  questions.forEach((q, idx) => {
    lines.push(`### السؤال ${idx + 1} (${diffLabel[q.difficulty]})`);
    lines.push(q.question);
    lines.push('');
    q.options.forEach((opt, optIdx) => {
      const letter = ['أ', 'ب', 'ج', 'د'][optIdx] || String(optIdx + 1);
      lines.push(`- **${letter})** ${opt}`);
    });
    const correctLetter = ['أ', 'ب', 'ج', 'د'][q.correctIndex] || String(q.correctIndex + 1);
    lines.push('');
    lines.push(`> **الإجابة الصحيحة:** ${correctLetter}) ${q.options[q.correctIndex] ?? ''} — ${q.explanation}`);
    lines.push('');
  });

  return lines.join('\n');
}

export const LESSON_QUIZ_TOTAL_QUESTIONS = 20;
export const LESSON_QUIZ_DIFFICULTY_BREAKDOWN = {
  easy: 10,
  medium: 6,
  hard: 4,
} as const;
export const LESSON_QUIZ_PASS_PERCENT = 70;

export interface VerificationWrongItem {
  questionId: number;
  question: string;
  chosenText: string;
  correctText: string;
  explanation: string;
}

export interface VerificationQuizEvaluation {
  total: number;
  correct: number;
  percent: number;
  passed: boolean;
  wrongItems: VerificationWrongItem[];
}

export function evaluateVerificationQuiz(
  questions: QuizQuestion[],
  userAnswers: Record<number, number>,
  passPercentThreshold = LESSON_QUIZ_PASS_PERCENT
): VerificationQuizEvaluation {
  const total = questions.length;
  let correct = 0;
  const wrongItems: VerificationWrongItem[] = [];

  for (const q of questions) {
    const chosenIdx = userAnswers[q.id];
    if (chosenIdx === q.correctIndex) {
      correct += 1;
    } else {
      wrongItems.push({
        questionId: q.id,
        question: q.question,
        chosenText:
          typeof chosenIdx === 'number' && q.options[chosenIdx]
            ? q.options[chosenIdx]
            : 'لم يتم الاختيار',
        correctText: q.options[q.correctIndex] || '',
        explanation: q.explanation || '',
      });
    }
  }

  const percent = total === 0 ? 0 : Math.round((correct / total) * 100);
  return {
    total,
    correct,
    percent,
    passed: total > 0 && percent >= passPercentThreshold,
    wrongItems,
  };
}

export function validateAndParseBackup(rawJson: string): AppState {
  const parsed = JSON.parse(rawJson) as Partial<AppState>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('ملف النسخة الاحتياطية غير صالح.');
  }
  if (!Array.isArray(parsed.subjects) || parsed.subjects.length !== OFFICIAL_SUBJECTS.length) {
    throw new Error('بيانات المواد الدراسية غير مكتملة في ملف النسخة الاحتياطية.');
  }

  const defaults = createInitialState();

  const mergedSettings: AppSettings = {
    ...defaults.settings,
    ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}),
  };

  if (
    mergedSettings.customModelId &&
    ['meta-llama/llama-3.3-70b-instruct', 'google/gemini-3.8-flash'].includes(
      mergedSettings.customModelId.trim().toLowerCase()
    )
  ) {
    mergedSettings.customModelId = '';
  }

  if (mergedSettings.provider === 'openrouter_backend') {
    mergedSettings.modelId = OPENROUTER_BACKEND_MODELS.some(
      (m) => m.id === mergedSettings.modelId
    )
      ? mergedSettings.modelId
      : 'google/gemini-2.5-flash';
  } else if (mergedSettings.provider === 'gemini') {
    if (!(mergedSettings.customGeminiApiKey || '').trim()) {
      mergedSettings.provider = 'openrouter_backend';
      mergedSettings.modelId = 'google/gemini-2.5-flash';
      mergedSettings.customModelId = '';
    } else {
      const normalized = normalizeGeminiModelId(mergedSettings.modelId);
      mergedSettings.modelId = GEMINI_MODELS.some((m) => m.id === normalized)
        ? normalized
        : 'gemini-3.8-flash';
    }
  }

  const normalizedSources: SourceItem[] = Array.isArray(parsed.sources)
    ? parsed.sources.map((src) => ({
        ...src,
        level: src.level === 'A-Level' ? 'A-Level' : 'O-Level',
        sourceUrl:
          typeof src.sourceUrl === 'string' && isValidHttpUrl(src.sourceUrl)
            ? src.sourceUrl.trim()
            : undefined,
      }))
    : [];

  const normalizedSubjects: SubjectData[] = parsed.subjects.map((sub) => ({
    ...sub,
    branches: normalizeBranchTree(sub?.branches),
  }));

  return {
    version: typeof parsed.version === 'number' ? parsed.version : 1,
    subjects: normalizedSubjects,
    englishTrack: parsed.englishTrack === 'A-Level' ? 'A-Level' : 'O-Level',
    sources: normalizedSources,
    notes: Array.isArray(parsed.notes) ? parsed.notes : [],
    schedule: parsed.schedule ?? null,
    studyMinutes: typeof parsed.studyMinutes === 'number' && parsed.studyMinutes >= 0 ? parsed.studyMinutes : 0,
    studyDates: Array.isArray(parsed.studyDates) ? parsed.studyDates : [],
    quizAttempts: Array.isArray(parsed.quizAttempts) ? parsed.quizAttempts : [],
    settings: mergedSettings,
  };
}
