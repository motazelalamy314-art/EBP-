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
  'اكتب الإجابة باللغة العربية الفصحى الواضحة فقط. يُمنع منعاً باتاً استخدام أي كلمات أو مصطلحات إنجليزية أو أجنبية أو حروف لاتينية في الشرح أو الأسئلة أو العناوين.';

const STRICT_ARABIC_SUBJECT_IDS = new Set<SubjectId>([
  'arabic',
  'religion',
  'philosophy',
  'history',
]);

const STRICT_ARABIC_SUBJECT_NAMES = new Set<string>([
  'الفلسفة والمنطق',
  'الفلسفه والمنطق',
  'اللغة العربية',
  'اللغه العربيه',
  'اللقة العربية',
  'اللقه العربيه',
  'التربية الدينية',
  'التربيه الدينيه',
  'التاريخ',
]);

export function isStrictArabicSubject(
  subjectName?: string,
  subjectId?: SubjectId
): boolean {
  if (subjectId && STRICT_ARABIC_SUBJECT_IDS.has(subjectId)) {
    return true;
  }
  const normalized = (subjectName || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s+و\s+/g, ' و');
  if (!normalized) return false;
  if (STRICT_ARABIC_SUBJECT_NAMES.has(normalized)) {
    return true;
  }
  const compactAnd = normalized.replace(/و\s+/g, 'و');
  return STRICT_ARABIC_SUBJECT_NAMES.has(compactAnd);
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
    shortDesc: 'شرح شامل ومنظم خطوة بخطوة مع أمثلة وتلخيص.',
    placeholder: 'اكتب أي ملاحظة إضافية أو نقطة تحب نركز عليها أثناء الشرح التفصيلي (اختياري)...',
    requiresQuestionInput: false,
  },
  {
    id: 'script',
    label: 'اسكريبت',
    shortDesc: 'سرد صوتي متدفق بالعامية المصرية بدون نقاط أو عناوين.',
    placeholder: 'اكتب زاوية أو أسلوب معين للاسكريبت الصوتي (اختياري)...',
    requiresQuestionInput: false,
  },
  {
    id: 'qa',
    label: 'اجابة سؤال',
    shortDesc: 'إجابة دقيقة ومباشرة خطوة بخطوة مع توضيح السبب.',
    placeholder: 'اكتب سؤالك بالتفصيل هنا (مثال: ليه اخترنا الإجابة دي؟ أو حل المسألة التالية)...',
    requiresQuestionInput: true,
  },
  {
    id: 'specific',
    label: 'شرح جزء معين بذاته',
    shortDesc: 'تركيز عميق على قاعدة أو جزئية محددة فقط دون تشتيت.',
    placeholder: 'اكتب أي توجيه أو ملاحظة إضافية حول الجزء المراد شرحه (اختياري)...',
    requiresQuestionInput: false,
  },
  {
    id: 'quick_review',
    label: 'ملخص',
    shortDesc: 'الزتونة ليلة الامتحان: القواعد والقوانين وأفكار التريكات.',
    placeholder: 'حدد أهم النقاط أو التريكات اللي عاوز تركز عليها في المراجعة السريعة (اختياري)...',
    requiresQuestionInput: false,
  },
  {
    id: 'comprehensive_review',
    label: 'مراجعه شامله',
    shortDesc: 'مراجعة كاملة للدرس أو الوحدة: مقارنات وأنماط أسئلة.',
    placeholder: 'اكتب اسم الوحدة أو أي أجزاء إضافية للمراجعة الشاملة (اختياري)...',
    requiresQuestionInput: false,
  },
  {
    id: 'question_bank',
    label: 'بنك اسئلة',
    shortDesc: '100 سؤال متدرج الصعوبة + اختبار تفاعلي ونموذج إجابة.',
    placeholder: 'اكتب نوعية الأسئلة أو المستوى اللي حابب تركز عليه في بنك الـ 100 سؤال (اختياري)...',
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
]);

export function isLessonRequiredForMode(modeId: StudyModeId): boolean {
  return LESSON_REQUIRED_MODE_IDS.has(modeId);
}

export function validateStudyRoomInput(params: {
  modeId: StudyModeId;
  lessonTitle?: string;
  specificPart: string;
  userQuestion: string;
}):
  | { ok: true }
  | { ok: false; field: 'lessonTitle' | 'specificPart' | 'userQuestion'; message: string } {
  const cleanLesson = (params.lessonTitle || '').trim();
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
    ? basePersona.trim() === DEFAULT_SYSTEM_INSTRUCTION.trim()
      ? 'أنت معلم خبير ومتخصص في منهج الصف الأول الثانوي (نظام البكالوريا المصرية الجديدة).\nاعتمد بشكل أساسي على مصادر الطالب المرفوعة والنشطة إن وُجدت، ولا تخترع معلومات خارج نطاق المنهج.'
      : basePersona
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

  let sourcesContext =
    '\n\nملاحظة: الطالب لم يفعّل مصادر مرفوعة لهذه المادة بعد، فاشرح بناءً على المنهج الرسمي المصري للصف الأول الثانوي (نظام البكالوريا) مع تذكيره بلطف في جملة قصيرة أنه يمكنه رفع مصادر المادة من قسم "مصادر المنهج" لدقة أعلى.';

  if (activeSources.length > 0) {
    const lookup = extractRelevantSourceExcerpts({
      activeSources,
      lessonTitle: cleanLessonTarget || cleanSpecificPart,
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

    const effectiveTarget = cleanLessonTarget || cleanSpecificPart;
    const targetedDirective = effectiveTarget
      ? strictArabic
        ? `\n${levelDirective}\nحدد بدقة الجزء الخاص بشرح درس "${effectiveTarget}"${
            cleanBranchTarget ? ` تحت فرع "${cleanBranchTarget}"` : ''
          } داخل مقتطفات المصادر التالية، واجعل شرحك وأسئلتك معتمدة بشكل صارم على المحتوى الموجود في المصدر فقط دون الخروج عنه.\n`
        : `\nLocate the exact section covering the lesson '${effectiveTarget}'${
            cleanBranchTarget ? ` under branch '${cleanBranchTarget}'` : ''
          } within the provided source excerpts, and base your explanation/questions strictly on the content found in the source.\n${levelDirective}\nحدد بدقة الجزء الخاص بشرح درس "${effectiveTarget}"${
            cleanBranchTarget ? ` تحت فرع "${cleanBranchTarget}"` : ''
          } داخل مقتطفات المصادر التالية، واجعل شرحك وأسئلتك معتمدة بشكل صارم على المحتوى الموجود في المصدر فقط دون الخروج عنه.\n`
      : `\n${levelDirective}\nاعتمد على النصوص التالية كمصدر أساسي ورئيسي ولا تتعارض معها:\n`;

    sourcesContext = `\n\n--- المصادر النشطة والموثوقة للمادة (${activeSources.length} مصدر) ---${targetedDirective}${lookup.excerptsText}`;
  }

  const specificFocusDirective = cleanSpecificPart
    ? `\n- **الجزء المراد شرحه حصرياً (التزام صارم):** "${cleanSpecificPart}"\n- اشرح هذا الجزء المحدد فقط ("${cleanSpecificPart}") بالاعتماد الكامل على مقتطفات المصدر المرفقة، ولا تشرح بقية الدرس أو أجزاء أخرى لم يطلبها الطالب.`
    : '';

  const modeRules: Record<StudyModeId, string> = strictArabic
    ? {
        detailed: `وضع الشرح: "بالتفصيل"
- اشرح الدرس شرحاً شاملاً ومنظماً خطوة بخطوة باللغة العربية الفصحى الواضحة فقط، دون أي كلمات أجنبية أو حروف لاتينية.
- قسم الشرح بعناوين عربية واضحة، وقدّم أمثلة محلولة وتطبيقات عملية، ثم لخص أهم النقاط المستفادة في نهاية الشرح.
${exceptionsRuleMarkdown}`,

        script: `وضع الشرح: "اسكريبت" (قواعد صارمة جداً - يجب الالتزام بها حرفياً)
- اكتب نصاً تعليمياً متكاملاً بأسلوب حديث سلس باللغة العربية الفصحى الواضحة والميسرة فقط (معداً للقراءة الصوتية)، دون أي كلمات أجنبية أو حروف لاتينية.
- قيود التنسيق الإجبارية الصارمة:
  1. المخرجات يجب أن تكون فقرات سردية متصلة ومتدفقة فقط.
  2. ممنوع منعاً باتاً استخدام أي نقاط نقطية (مثل * أو - أو •).
  3. ممنوع منعاً باتاً استخدام أي قوائم مرقمة (1. 2. 3.).
  4. ممنوع منعاً باتاً استخدام أي عناوين ماركداون (# أو ## أو ###).
  5. ممنوع منعاً باتاً استخدام أي جداول ماركداون (| --- |).
- ابدأ النص بمقدمة جذابة ترحب بالطالب وتشد انتباهه للدرس، وانتقل بسلاسة بين الأفكار باستخدام روابط كلامية طبيعية.
- **في الفقرة الأخيرة من النص (قبل الخاتمة الودودة مباشرة):** اذكر الحالات الشاذة والاستثناءات الخاصة بالقاعدة المشروحة في صورة فقرة سردية متصلة بدون أي نقاط أو عناوين.`,

        qa: `وضع الشرح: "اجابة سؤال"
- أجب على سؤال الطالب إجابة مباشرة، دقيقة، ومنظمة خطوة بخطوة باللغة العربية الفصحى الواضحة فقط، دون أي كلمات أجنبية أو حروف لاتينية.
- وضح سبب صحة الإجابة أو خطوات التحليل المنطقية، وإذا كان السؤال اختياراً من متعدد فاشرح لماذا الإجابة الصحيحة هي الأدق ولماذا بقية الاختيارات مستبعدة.`,

        specific: `وضع الشرح: "شرح جزء معين بذاته"
- ركّز بشكل عميق ومكثف فقط على القاعدة أو المفهوم أو الجزئية المحددة التي طلبها الطالب باللغة العربية الفصحى الواضحة فقط، دون أي كلمات أجنبية أو حروف لاتينية.${specificFocusDirective}
- لا تتشتت في باقي أجزاء الدرس ولا تشرح موضوعات أخرى لم يطلبها الطالب؛ وقدّم أمثلة مركزة على هذه الجزئية تحديداً.
${exceptionsRuleMarkdown}`,

        quick_review: `وضع الشرح: "ملخص"
- قدّم ملخصاً مكثفاً وسريعاً ليلة الامتحان في نقاط مركزة وواضحة باللغة العربية الفصحى الواضحة فقط، دون أي كلمات أجنبية أو حروف لاتينية.
- ركز على القواعد الأساسية، المفاهيم المحورية، الفروق الجوهرية، وأشهر مواضع الالتباس في الامتحانات التي يقع فيها الطلاب.`,

        comprehensive_review: `وضع الشرح: "مراجعه شامله"
- قدّم مراجعة شاملة ومتكاملة للدرس أو الوحدة باللغة العربية الفصحى الواضحة فقط تغطي كافة القواعد والمفاهيم والمقارنات الأساسية دون أي كلمات أجنبية أو حروف لاتينية.
- أضف جداول مقارنة منظمة وأنماط الأسئلة المتوقعة في امتحانات البكالوريا المصرية.
${exceptionsRuleMarkdown}`,

        question_bank: `وضع الشرح: "بنك اسئلة"
- أنشئ بنك أسئلة شامل مكوناً من 100 سؤال بالضبط متدرج الصعوبة (35 سؤالاً سهلاً، 40 سؤالاً متوسطاً، 25 سؤالاً لمستويات التفكير العليا).
- اكتب جميع الأسئلة والاختيارات الأربعة والتفسيرات والعناوين باللغة العربية الفصحى الواضحة فقط دون أي كلمات أجنبية أو حروف لاتينية.`,
      }
    : {
        detailed: `وضع الشرح: "بالتفصيل"
- اشرح الدرس شرحاً شاملاً ومنظماً خطوة بخطوة بالعامية المصرية الواضحة مع ذكر المصطلحات العلمية والرياضية بالإنجليزية داخل الشرح.
- قسم الشرح بعناوين واضحة، وأعطِ أمثلة محلولة وتطبيقات عملية، ثم لخص أهم النقاط المستفادة (Key Takeaways).
${exceptionsRuleMarkdown}`,

        script: `وضع الشرح: "اسكريبت" (قواعد صارمة جداً - يجب الالتزام بها حرفياً)
- اكتب سكريبت تعليمي كامل بصيغة حديث طبيعي جداً بالعامية المصرية (معد للقراءة الصوتية كحلقة بودكاست أو فيديو يوتيوب تعليمي)، مع نطق وكتابة المصطلحات العلمية والرياضية بالإنجليزية بطبيعية داخل الجمل العربية.
- قيود التنسيق الإجبارية الصارمة:
  1. المخرجات يجب أن تكون فقرات سردية متصلة ومتدفقة فقط (Continuous flowing narrative paragraphs ONLY).
  2. ممنوع منعاً باتاً استخدام أي نقاط نقطية (Bullet points مثل * أو - أو •).
  3. ممنوع منعاً باتاً استخدام أي قوائم مرقمة (1. 2. 3.).
  4. ممنوع منعاً باتاً استخدام أي عناوين ماركداون (# أو ## أو ###).
  5. ممنوع منعاً باتاً استخدام أي جداول ماركداون (| --- |).
- ابدأ الاسكريبت بمقدمة جذابة (Hook) ترحب بالطالب وتشد انتباهه للدرس، وانتقل بسلاسة بين الأفكار باستخدام روابط كلامية طبيعية.
- **في الفقرة الأخيرة من الاسكريبت (قبل الخاتمة الودودة مباشرة):** اذكر الحالات الشاذة والاستثناءات الخاصة بالقاعدة المشروحة في صورة فقرة سردية متصلة بدون أي نقاط أو عناوين (مثلاً: "وقبل ما نقفل حلقتنا، خلي بالك من الحالات الشاذة والاستثناءات الخاصة بالقاعدة دي...").`,

        qa: `وضع الشرح: "اجابة سؤال"
- أجب على سؤال الطالب إجابة مباشرة، دقيقة، ومنظمة خطوة بخطوة بالعامية المصرية مع الحفاظ على المصطلحات العلمية والرياضية بالإنجليزية.
- وضح سبب صحة الإجابة أو خطوات الحل المنطقية، ولو كان السؤال اختيار من متعدد اشرح لماذا الإجابة الصحيحة هي الأدق ولماذا باقي الاختيارات مستبعدة.`,

        specific: `وضع الشرح: "شرح جزء معين بذاته"
- ركّز بشكل عميق ومكثف فقط على القاعدة أو المفهوم أو الجزئية المحددة التي طلبها الطالب بالعامية المصرية مع ذكر المصطلحات العلمية والرياضية بالإنجليزية.${specificFocusDirective}
- لا تتشتت في باقي أجزاء الدرس ولا تشرح موضوعات أخرى لم يطلبها الطالب؛ أعطِ أمثلة مركزة على هذه الجزئية تحديداً.
${exceptionsRuleMarkdown}`,

        quick_review: `وضع الشرح: "ملخص" (الزتونة)
- قدم ملخصاً مكثفاً وسريعاً ليلة الامتحان ("الزتونة") في نقاط مركزة وواضحة بالعامية المصرية مع الإبقاء على المصطلحات العلمية والرياضية بالإنجليزية.
- ركز على القواعد الأساسية، القوانين والمعادلات الهامة، الفروق الجوهرية، وأشهر تريكات الامتحانات التي يقع فيها الطلاب.`,

        comprehensive_review: `وضع الشرح: "مراجعه شامله"
- قدم مراجعة شاملة ومتكاملة للدرس أو الوحدة بالعامية المصرية تغطي كافة القواعد والمفاهيم والمفردات والمقارنات الأساسية مع الإبقاء على المصطلحات العلمية والرياضية بالإنجليزية.
- أضف جداول مقارنة منظمة وأنماط الأسئلة المتوقعة في امتحانات البكالوريا المصرية.
${exceptionsRuleMarkdown}`,

        question_bank: `وضع الشرح: "بنك اسئلة"
- أنشئ بنك أسئلة شامل مكون من 100 سؤال بالضبط متدرج الصعوبة (35 سؤال سهل، 40 سؤال متوسط، 25 سؤال مستويات تفكير عليا).
- التزم بالبنية المطلوبة بدقة مع تقديم 4 اختيارات لكل سؤال والإجابة الصحيحة وشرح مختصر لسبب الإجابة.`,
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
      `${userPrompt}\n\nأنشئ الدفعة الأولى: 50 سؤال اختيار من متعدد بالضبط (35 سؤالاً بدرجة صعوبة "easy" و 15 سؤالاً بدرجة صعوبة "medium"). لكل سؤال 4 اختيارات دقيقة وقيمة correctIndex من 0 إلى 3، مع كتابة نصوص الأسئلة والاختيارات والتفسير المختصر باللغة العربية الفصحى الواضحة فقط دون أي كلمات أجنبية أو حروف لاتينية.`,
      `${userPrompt}\n\nأنشئ الدفعة الثانية (أسئلة جديدة تماماً ومختلفة): 50 سؤال اختيار من متعدد بالضبط (25 سؤالاً بدرجة صعوبة "medium" و 25 سؤالاً بدرجة صعوبة "hard" لمستويات التفكير العليا والتطبيق والتحليل). لكل سؤال 4 اختيارات دقيقة وقيمة correctIndex من 0 إلى 3، مع كتابة نصوص الأسئلة والاختيارات والتفسير المختصر باللغة العربية الفصحى الواضحة فقط دون أي كلمات أجنبية أو حروف لاتينية.`,
    ];
  }

  return [
    `${userPrompt}\n\nأنشئ الدفعة الأولى: 50 سؤال اختيار من متعدد بالضبط (35 سؤال difficulty="easy" و 15 سؤال difficulty="medium"). كل سؤال به 4 اختيارات دقيقة وcorrectIndex من 0 إلى 3 وتفسير مختصر بالعامية المصرية.`,
    `${userPrompt}\n\nأنشئ الدفعة الثانية (أسئلة جديدة تماماً ومختلفة عن الأسئلة البديهية): 50 سؤال اختيار من متعدد بالضبط (25 سؤال difficulty="medium" و 25 سؤال difficulty="hard" مستويات تفكير عليا وتطبيق وتحليل). كل سؤال به 4 اختيارات دقيقة وcorrectIndex من 0 إلى 3 وتفسير مختصر بالعامية المصرية.`,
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
          } داخل مقتطفات المصادر التالية، واجعل الأسئلة العشرة معتمدة بشكل صارم على المحتوى الموجود في المصدر فقط:\n${excerptsText}`
        : `\n\n--- مقتطفات المصادر المرجعية المفعّلة للمادة (${activeSources.length} مصدر · مستوى: ${levelSummary}) ---\nLocate the exact section covering the lesson '${lessonTitle}'${
            branchTitle ? ` under branch '${branchTitle}'` : ''
          } within the provided source excerpts, and base all 10 verification questions strictly on the content found in the source:\n${excerptsText}`
      : `\n\nملاحظة: لا توجد مصادر مرفوعة مفعّلة حالياً، فاعتمد على المنهج الرسمي المصري للصف الأول الثانوي (نظام البكالوريا) لدرس "${lessonTitle}".`;

  if (strictArabic) {
    return `${STRICT_ARABIC_SYSTEM_INSTRUCTION}

أنت واضع اختبارات خبير لنظام البكالوريا المصرية (الصف الأول الثانوي).
مهمتك: إنشاء اختبار تحقق إلزامي مكوّن من 10 أسئلة اختيار من متعدد بالضبط لقياس إتقان الطالب للدرس المحدد قبل السماح له بتعليمه كمكتمل.
القواعد:
1. أنشئ 10 أسئلة بالضبط متدرجة الصعوبة (4 أسئلة سهلة، 4 أسئلة متوسطة، وسؤالان لمستويات التفكير العليا، مع ضبط حقل الصعوبة في البنية البرمجية على القيم المطلوبة فقط) تدور حصراً حول درس "${lessonTitle}"${
      branchTitle ? ` ضمن فرع "${branchTitle}"` : ''
    } لمادة "${subjectNameAr}".
2. لكل سؤال 4 اختيارات دقيقة وإجابة واحدة صحيحة فقط وشرح وتصحيح مختصر وواضح يوضح سبب صحة الإجابة.
3. ${languageDirective}${sourceBlock}`;
  }

  return `أنت واضع اختبارات خبير لنظام البكالوريا المصرية (الصف الأول الثانوي).
مهمتك: إنشاء اختبار تحقق إلزامي مكوّن من 10 أسئلة اختيار من متعدد (10 questions EXACTLY) لقياس إتقان الطالب للدرس المحدد قبل السماح له بتعليمه كمكتمل.
القواعد:
1. أنشئ 10 أسئلة بالضبط متدرجة الصعوبة (4 سهل "easy"، 4 متوسط "medium"، 2 مستويات تفكير عليا "hard") تدور حصراً حول درس "${lessonTitle}"${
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

  const customPersonaNote =
    !strictArabic &&
    basePersona.trim() &&
    basePersona.trim() !== DEFAULT_SYSTEM_INSTRUCTION.trim()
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
