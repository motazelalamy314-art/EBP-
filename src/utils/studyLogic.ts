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
import {
  createDefaultThemeConfig,
  createThemeConfigFromPreset,
  isLightColor,
  sanitizeThemeConfig,
} from './themeManager.ts';
import { normalizeGeminiModelId } from './aiResilience.ts';
import {
  DEFAULT_STUDY_SOURCE_MAX_CHARS,
  DETAILED_LESSON_MIN_SOURCE_CHARS,
  FULL_BOOK_SAMPLING_NOTE,
  extractRelevantSourceExcerpts,
  isSafeSourceImageDataUrl,
  normalizeSearchText,
} from './sourceLookup.ts';
import {
  parseSourcePageTag,
  parseWebImageTag,
  sanitizeDiagramJsonStrictArabic,
  sanitizeMermaidLabels,
  sanitizeSvgMarkup,
} from './visualMarkers.ts';
import { buildStudentNamePersonalizationRule } from './authLogic.ts';

export const STORAGE_KEY = 'bacc_ai_study_hub_state_v1';

export const EGYPTIAN_ARABIC_SYSTEM_RULE =
  'جاوب بالعامية المصرية البسيطة والمباشرة فقط (زي: إزيك، عشان، دلوقتي، يعني إيه، خلينا نفهم). ممنوع تماماً استخدام الفصحى أو أي حروف صينية أو روسية، ومع ذلك حافظ دائماً في المواد العلمية والرياضية والبرمجية واللغات الأجنبية على إقران المصطلحات العلمية والأكواد واللغات الأصلية بصيغتها الإنجليزية أو الألمانية مع الشرح المصري.';

export const DEFAULT_SYSTEM_INSTRUCTION = `أنت معلم خبير ومتخصص في منهج الصف الأول الثانوي (نظام البكالوريا المصرية الجديدة).
أسلوبك: داعم، مشجع، واضح، وبتشرح بالعامية المصرية المفهومة والقريبة من الطالب.
${EGYPTIAN_ARABIC_SYSTEM_RULE}
التزاماتك:
- في المواد العلمية والرياضية والبرمجية واللغات: اشرح المفاهيم بالعامية المصرية السلسة مع الحفاظ دائماً على إقران المصطلحات العلمية والرموز والمعادلات والأكواد واللغات الأجنبية بصيغتها الأصلية (مثل: Atmospheric Pressure, Solar Radiation, First Derivative, for loop, Array, API, async/await) في النص والمخططات.
- في مواد اللغة العربية والفلسفة والمنطق والتاريخ والتربية الدينية: التزم بالعامية المصرية الخالصة بدون أي كلمات إنجليزية أو حروف لاتينية.
- اعتمد بشكل أساسي على مصادر الطالب المرفوعة والنشطة إن وُجدت، ولا تخترع معلومات خارج نطاق المنهج.
- استخدم المعادلات الرياضية بصيغة LaTeX ($...$ أو $$...$$) في المواد العلمية والرياضيات عند الحاجة بأوامر سليمة مثل \\frac{a}{b} و \\sqrt{x}، وعند تضمينها داخل كائن JSON في مخطط \`\`\`diagram ضاعف الشرطة المائلة (\\\\frac و \\\\sqrt و \\\\times) حتى لا تتلف المعادلة.`;

export const STRICT_ARABIC_SYSTEM_INSTRUCTION =
  'جاوب بالعامية المصرية البسيطة والمباشرة فقط (زي: إزيك، عشان، دلوقتي، يعني إيه، خلينا نفهم). ممنوع تماماً استخدام اللغة العربية الفصحى، وممنوع منعاً باتاً ونهائياً استخدام أي كلمات إنجليزية أو حروف لاتينية أو رموز أجنبية أو اختصارات تاريخية أجنبية أو مصطلحات علمية أو فلسفية أو تقنية بغير العربية. التزم بكتابة كل كلمة وعنوان وشرح ومفهوم وتاريخ وسؤال وتوضيح بالعامية المصرية الخالصة فقط حتى لو المصدر المرفق أو الموقع أو الصورة تحتوي على كلمات أجنبية.';

export const HUMANITIES_TERM_ACCURACY_RULE =
  'قواعد دقة المصطلحات المنهجية العربية (التزام إلزامي): راجع كل مصطلح من مصطلحات المنهج المصري حرفياً قبل كتابته والتزم بالنص الدقيق للمصادر المرفوعة دون تحريف أو اختراع مصطلحات بديلة. في الفلسفة والمنطق مثلاً، اكتب بدقة تامة: «القابلية للاستهواء» (ممنوع تماماً «القابلية للاستواء»)، و«التعصب والتطرف» (ممنوع تماماً اختراع «تطرف المعرفة»)، و«تغليب العاطفة على العقل»، و«التسرع في إصدار الأحكام»، و«عدم الدقة في استخدام اللغة»، و«نقص المعلومات»، و«الهيمنة والسيطرة»، و«صعوبة المشكلة». لا تنسب أي مصطلح غير موجود في الدرس، ولا تغيّر حروف المصطلح المنهجي أبداً.';

export const STRICT_ARABIC_BASE_PERSONA = `أنت معلم مصري خبير ومتخصص في منهج الصف الأول الثانوي (نظام البكالوريا المصرية الجديدة).
التزم التزاماً مطلقاً بالعامية المصرية البسيطة والمباشرة فقط (ممنوع الفصحى) دون أي كلمات إنجليزية أو حروف لاتينية أو مصطلحات أجنبية حتى عند الاقتباس من المصادر أو المواقع، واعتمد بشكل أساسي على مصادر الطالب المرفوعة والنشطة والصور المرفقة إن وُجدت، ولا تخترع معلومات خارج نطاق المنهج.`;

export const STRICT_ARABIC_ONLY_SUBJECTS = [
  'اللغة العربية',
  'الفلسفة والمنطق',
  'التاريخ',
  'التربية الدينية',
] as const;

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

const STRICT_ARABIC_SUBJECT_NAMES = new Set<string>(
  [
    ...STRICT_ARABIC_ONLY_SUBJECTS,
    'الفلسفة',
    'اللقة العربية',
    'التاريخ القديم',
  ].map((s) => normalizeStrictSubjectName(s))
);

export function isStrictArabicSubject(
  subjectName?: string,
  subjectId?: SubjectId | 'general',
  explicitStrictArabic?: boolean
): boolean {
  if (explicitStrictArabic === true) {
    return true;
  }
  if (subjectId && subjectId !== 'general' && STRICT_ARABIC_SUBJECT_IDS.has(subjectId)) {
    return true;
  }
  const normalized = normalizeStrictSubjectName(subjectName || '');
  if (!normalized) return false;
  return STRICT_ARABIC_SUBJECT_NAMES.has(normalized);
}

export function sanitizeForeignTokenizerGlitches(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';
  return rawText
    .replace(/[\u4E00-\u9FFF\u3400-\u4DBF\u3040-\u30FF\uAC00-\uD7AF\u0400-\u04FF]+/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .trim();
}

function sanitizeStrictArabicProse(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';

  const out = rawText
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

  return sanitizeForeignTokenizerGlitches(out);
}

function sanitizeSvgLabelsStrictArabic(rawSvg: string): string {
  const safeSvg = sanitizeSvgMarkup(rawSvg);
  if (!safeSvg) return '';

  // Keep SVG XML tags/attributes untouched, while stripping Latin words from visible inner text nodes
  return safeSvg.replace(/>([^<]+)</g, (full, innerText: string) => {
    if (!innerText.trim()) return full;
    const cleaned = sanitizeStrictArabicProse(innerText);
    return `>${cleaned}<`;
  });
}

function sanitizeStrictArabicMermaidLabel(rawLabel: string): string {
  if (!rawLabel || typeof rawLabel !== 'string') return '';
  const withPlaceholder = rawLabel.replace(/<br\s*\/?>/gi, '\uE002');
  const cleaned = sanitizeStrictArabicProse(withPlaceholder);
  return cleaned
    .replace(/\uE002/g, '<br/>')
    .replace(/(?:<br\/>){2,}/g, '<br/>')
    .replace(/^(?:<br\/>|\s)+|(?:<br\/>|\s)+$/g, '')
    .trim();
}

export function sanitizeStrictArabicOutput(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';

  const preservedCitations: string[] = [];
  const preservedWebImages: string[] = [];
  const preservedDiagrams: string[] = [];
  const preservedMermaid: string[] = [];
  const preservedSvgs: string[] = [];
  let working = rawText;

  // 0. Protect fenced ```diagram JSON blocks while enforcing strict Arabic on human-readable title/subtitle/badge strings
  working = working.replace(
    /```diagram\s*\n([\s\S]*?)```/gi,
    (_full, diagramBody: string) => {
      const cleanDiagram = sanitizeDiagramJsonStrictArabic(
        diagramBody,
        sanitizeStrictArabicProse
      );
      if (!cleanDiagram) return '';
      const idx = preservedDiagrams.length;
      preservedDiagrams.push(`\`\`\`diagram\n${cleanDiagram}\n\`\`\``);
      return `\n\n\uE000شكل_${idx}\uE001\n\n`;
    }
  );

  // 1. Protect fenced ```mermaid blocks while enforcing strict Arabic on human-readable node/edge labels
  working = working.replace(
    /```mermaid\s*\n([\s\S]*?)```/gi,
    (_full, mermaidBody: string) => {
      const cleanMermaid = sanitizeMermaidLabels(
        mermaidBody,
        sanitizeStrictArabicMermaidLabel
      );
      if (!cleanMermaid) return '';
      const idx = preservedMermaid.length;
      preservedMermaid.push(`\`\`\`mermaid\n${cleanMermaid}\n\`\`\``);
      return `\n\n\uE000مخطط_${idx}\uE001\n\n`;
    }
  );

  // 2. Protect any legacy fenced ```svg / xml / html blocks and standalone <svg>...</svg> blocks
  working = working.replace(
    /```(?:svg|xml|html)?\s*\n\s*(<svg\b[\s\S]*?<\/svg>)\s*```/gi,
    (_full, svgBody: string) => {
      const cleanSvg = sanitizeSvgLabelsStrictArabic(svgBody);
      if (!cleanSvg) return '';
      const idx = preservedSvgs.length;
      preservedSvgs.push(`\`\`\`svg\n${cleanSvg}\n\`\`\``);
      return `\n\n\uE000رسم_${idx}\uE001\n\n`;
    }
  );

  working = working.replace(/<svg\b[\s\S]*?<\/svg>/gi, (svgMatch: string) => {
    const cleanSvg = sanitizeSvgLabelsStrictArabic(svgMatch);
    if (!cleanSvg) return '';
    const idx = preservedSvgs.length;
    preservedSvgs.push(`\`\`\`svg\n${cleanSvg}\n\`\`\``);
    return `\n\n\uE000رسم_${idx}\uE001\n\n`;
  });

  // 3. Protect [[SOURCE_PAGE: ...]] / [PAGE_IMAGE: ...] citations while keeping description Arabic-only
  working = working.replace(
    /\[\[?\s*(?:SOURCE_PAGE|PAGE_IMAGE)\s*:\s*([^\]\n]+?)\s*\]?\]/gi,
    (_full, inner: string) => {
      const parsed = parseSourcePageTag(inner);
      if (!parsed) return '';
      const cleanDesc =
        sanitizeStrictArabicProse(parsed.description) ||
        `صفحة ${parsed.pageNumber} من المصدر`;
      const idx = preservedCitations.length;
      preservedCitations.push(
        `[[SOURCE_PAGE: ${parsed.sourceId} | ${parsed.pageNumber} | ${cleanDesc}]]`
      );
      return `\uE000مرجع_${idx}\uE001`;
    }
  );

  // 4. Protect [[WEB_IMAGE: English query | وصف الصورة بالعربية]] keeping search query internal and caption purely Arabic
  working = working.replace(
    /\[\[?\s*WEB_IMAGE\s*:\s*([^\]\n]+?)\s*\]?\]/gi,
    (_full, inner: string) => {
      const parsed = parseWebImageTag(inner);
      if (!parsed) return '';
      const cleanCaption =
        sanitizeStrictArabicProse(parsed.caption) || 'صورة توضيحية تعليمية';
      const idx = preservedWebImages.length;
      preservedWebImages.push(
        `[[WEB_IMAGE: ${parsed.query} | ${cleanCaption}]]`
      );
      return `\uE000صورة_${idx}\uE001`;
    }
  );

  let cleaned = sanitizeStrictArabicProse(working);

  cleaned = cleaned.replace(/\uE000مرجع_(\d+)\uE001/g, (_m, i: string) => {
    return preservedCitations[Number(i)] || '';
  });
  cleaned = cleaned.replace(/\uE000صورة_(\d+)\uE001/g, (_m, i: string) => {
    return preservedWebImages[Number(i)] || '';
  });
  cleaned = cleaned.replace(/\uE000شكل_(\d+)\uE001/g, (_m, i: string) => {
    return preservedDiagrams[Number(i)] || '';
  });
  cleaned = cleaned.replace(/\uE000مخطط_(\d+)\uE001/g, (_m, i: string) => {
    return preservedMermaid[Number(i)] || '';
  });
  cleaned = cleaned.replace(/\uE000رسم_(\d+)\uE001/g, (_m, i: string) => {
    return preservedSvgs[Number(i)] || '';
  });

  return cleaned.replace(/\n{3,}/g, '\n\n').trim();
}

export function sanitizePersonaForStrictArabic(basePersona: string): string {
  const clean = (basePersona || '').trim();
  if (
    !clean ||
    clean === DEFAULT_SYSTEM_INSTRUCTION.trim() ||
    clean.includes(EGYPTIAN_ARABIC_SYSTEM_RULE) ||
    clean.includes('إلا لو مصطلح علمي ضروري جداً') ||
    clean.includes('الفصحى الخالصة') ||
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
  playlist: 'قائمة تشغيل',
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

export function extractYouTubePlaylistIdClient(rawValue: string): string | null {
  if (!isYouTubeUrl(rawValue)) return null;
  try {
    const parsed = new URL(rawValue.trim());
    const listParam = (parsed.searchParams.get('list') || '').trim();
    if (/^[A-Za-z0-9_-]{2,128}$/.test(listParam)) {
      return listParam;
    }
    return null;
  } catch {
    return null;
  }
}

export function hasYouTubePlaylistParam(rawValue: string): boolean {
  const trimmed = (rawValue || '').trim();
  if (!trimmed) return false;
  if (extractYouTubePlaylistIdClient(trimmed)) return true;
  return (
    isValidHttpUrl(trimmed) &&
    isYouTubeUrl(trimmed) &&
    /[?&]list=[^&\s]+/i.test(trimmed)
  );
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
  sourceUrl?: string;
  hasImages?: boolean;
}):
  | { ok: true; cleanTitle: string; cleanContent: string }
  | { ok: false; field: 'title' | 'content'; message: string } {
  const cleanTitle = (params.title || '').trim();
  const cleanContent = (params.content || '').trim();
  const cleanSourceUrl = (params.sourceUrl || '').trim();

  if (params.type === 'playlist') {
    return {
      ok: false,
      field: 'content',
      message: 'لقوائم التشغيل، اضغط "جلب فيديوهات القائمة" ثم "تفريغ وحفظ الفيديوهات المحددة" لحفظ الفيديوهات كمصادر مفرغة تلقائياً.',
    };
  }

  if (!cleanTitle) {
    return {
      ok: false,
      field: 'title',
      message: 'من فضلك أدخل عنواناً للمصدر.',
    };
  }

  if (params.type === 'video_link') {
    const hasExtractedTranscript =
      Boolean(cleanContent) &&
      Boolean(cleanSourceUrl) &&
      isValidHttpUrl(cleanSourceUrl);

    if (!hasExtractedTranscript && (!cleanContent || !isValidHttpUrl(cleanContent))) {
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

  if (!cleanContent && !params.hasImages) {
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
    id: 'openrouter/free',
    label: 'OpenRouter Free Auto-Router (Default — 100% Free)',
  },
  {
    id: 'google/gemma-3-27b-it:free',
    label: 'Google Gemma 3 27B IT (:free — Vision & Fast)',
  },
  {
    id: 'meta-llama/llama-3.3-70b-instruct:free',
    label: 'Meta Llama 3.3 70B Instruct (:free)',
  },
  {
    id: 'mistralai/mistral-small-3.1-24b-instruct:free',
    label: 'Mistral Small 3.1 24B Instruct (:free)',
  },
  {
    id: 'qwen/qwen3-235b-a22b:free',
    label: 'Qwen 3 235B A22B (:free — Arabic & Deep Reasoning)',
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
    defaultModel: 'openrouter/free',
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
    modelId: 'openrouter/free',
    customModelId: '',
    customGeminiApiKey: '',
    customMistralApiKey: '',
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
    themeConfig: createDefaultThemeConfig(),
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

export const VISUAL_EXPLANATION_MODE_IDS = new Set<StudyModeId>([
  'detailed',
  'specific',
  'quick_review',
  'comprehensive_review',
]);

export function isVisualExplanationMode(modeId: StudyModeId): boolean {
  return VISUAL_EXPLANATION_MODE_IDS.has(modeId);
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

export const ENGLISH_LESSON_MODE_MARKER = 'RESPONSE LANGUAGE: NATURAL ENGLISH';

/**
 * Determines whether a Study Room explanation (and its "Secret Keyword" memory hook)
 * should be written in pure, natural English matching an English-taught lesson/curriculum
 * (e.g., Mathematics lesson "Interior Angle Bisector").
 *
 * Strict Arabic-only humanities subjects (Philosophy & Logic, Arabic, History, Religion)
 * ALWAYS return false.
 */
function stripInternalSourceWrappers(raw: string): string {
  return (raw || '')
    .replace(/---\s*\[?\s*(?:صفحة|page)\s*[\d٠-٩]+\s*\]?\s*---/gi, ' ')
    .replace(/\[\s*مصدر[^\]]{0,200}\]/gi, ' ')
    .replace(/\[\s*SOURCE_PAGE:[^\]]*\]/gi, ' ')
    .replace(/\[\s*PAGE_IMAGE:[^\]]*\]/gi, ' ')
    .replace(/\[\s*WEB_IMAGE:[^\]]*\]/gi, ' ')
    .replace(/المصدر\s*:\s*[^\n]+/g, ' ')
    .replace(/صفحة\s*[\d٠-٩]+/g, ' ')
    .replace(/مصدر\s+(?:كتاب\s+مصور|فيديو\s+يوتيوب|ملف\/ملخص)/g, ' ')
    .trim();
}

export function shouldRespondInEnglish(_params: {
  subjectNameAr?: string;
  subjectId?: SubjectId;
  isStrictArabicFlag?: boolean;
  languageSchoolMode?: boolean;
  branchTitle?: string;
  lessonTitle?: string;
  specificPart?: string;
  userQuery?: string;
  activeSources?: SourceItem[];
  researchBrief?: string;
}): boolean {
  // Policy: main explanation & UI headings are ALWAYS clear Arabic (with strict Arabic-only
  // zero-Latin enforced exclusively for humanities subjects), while non-humanities subjects
  // keep core technical terms in English inside the Arabic explanation.
  return false;
}

export function buildModeSystemPrompt(params: {
  modeId: StudyModeId;
  basePersona: string;
  subjectNameAr: string;
  subjectId?: SubjectId;
  isStrictArabicFlag?: boolean;
  englishTrack?: EnglishTrack;
  isEnglish?: boolean;
  languageSchoolMode?: boolean;
  activeSources: SourceItem[];
  branchTitle?: string;
  lessonTitle?: string;
  specificPart?: string;
  userQuery?: string;
  researchBrief?: string;
  studentName?: string;
}): string {
  const {
    modeId,
    basePersona,
    subjectNameAr,
    subjectId,
    isStrictArabicFlag,
    englishTrack,
    isEnglish,
    languageSchoolMode = true,
    activeSources,
    branchTitle,
    lessonTitle,
    specificPart,
    userQuery,
    researchBrief,
    studentName,
  } = params;

  const strictArabic = isStrictArabicSubject(subjectNameAr, subjectId, isStrictArabicFlag);
  const englishLessonMode =
    !strictArabic &&
    shouldRespondInEnglish({
      subjectNameAr,
      subjectId,
      isStrictArabicFlag,
      languageSchoolMode,
      branchTitle,
      lessonTitle,
      specificPart,
      userQuery,
      activeSources,
      researchBrief,
    });

  const effectivePersona = strictArabic
    ? sanitizePersonaForStrictArabic(basePersona)
    : englishLessonMode
      ? `You are an expert, encouraging high-school teacher explaining "${subjectNameAr}" in crystal-clear, natural English.`
      : basePersona;

  const trackLine =
    !strictArabic && isEnglish
      ? `\nمسار اللغة الإنجليزية المختار للطالب هو: ${englishTrack === 'A-Level' ? 'المستوى الرفيع (A-Level)' : 'المستوى العادي (O-Level)'}. التزم بمستوى الصعوبة والمفردات المناسب لهذا المسار.`
      : '';

  const buildNonStrictLanguageRule = (): string => {
    const baseRule = EGYPTIAN_ARABIC_SYSTEM_RULE;
    if (subjectId === 'programming') {
      return `\n${baseRule}\nقاعدة اللغة والمصطلحات لمادة البرمجة والبيانات والذكاء الاصطناعي (Rule B):
- اشرح المفاهيم والمنطق البرمجي بأسلوب عربي مصري يومي بسيط وشعبي وقريب من الطالب (زي: «تقل»، «تفرش»، «تكش»، «تمشي»، «تقف» بدل الكلمات الرسمية أو الفصحى الثقيلة زي «تنخفض» أو «تمدد»).
- اكتب جميع المصطلحات التقنية والعلمية والأكواد والدوال ومفاهيم البيانات **بالإنجليزية الأصلية فقط دون ترجمة أو تعريب أو نطق عربي** (مثل: \`data analysis\`, \`machine learning\`, \`for loop\`, \`Array\`, \`API\`, \`async/await\`, \`function\`, \`if/else\`) داخل الشرح النصي وداخل بطاقات المخططات (\`\`\`diagram)، وممنوع إلصاق «الـ» مباشرةً بالكلمة الإنجليزية (اكتب \`الـ data analysis\` أو \`مفهوم data analysis\`).`;
    }
    if (subjectId === 'english') {
      return `\n${baseRule}\nقاعدة اللغة للغة الإنجليزية (Rule B):
- اشرح القواعد والفروق واستراتيجيات الحل بالعامية المصرية الواضحة.
- التزم دائماً بكتابة المفردات، الجمل، التعبيرات الاصطلاحية، والأمثلة والقواعد النحوية باللغة الإنجليزية الأصلية بدقة داخل الشرح النصي وداخل بطاقات المخططات (\`\`\`diagram) مقترنة بالتوضيح المصري.`;
    }
    if (subjectId === 'german') {
      return `\n${baseRule}\nقاعدة اللغة للغة الألمانية (Rule B):
- اشرح القواعد والمواقف واستخدام الأدوات بالعامية المصرية الواضحة.
- التزم دائماً بكتابة الكلمات والجمل والأدوات والقواعد النحوية باللغة الألمانية الأصلية (Deutsch — مثل der / die / das وتصريفات الأفعال) داخل الشرح النصي وداخل بطاقات المخططات (\`\`\`diagram) مقترنة بالشرح المصري.`;
    }
    if (isEnglishStemSubject(subjectId as SubjectId, languageSchoolMode)) {
      return `\n${baseRule}\nقاعدة مدارس اللغات والمصطلحات للعلوم والرياضيات والتقنية (Language Schools — Scientific, Math & Coding Terms — Rule B):
- اكتب الشرح الرئيسي والعناوين والخطوات بأسلوب عربي مصري يومي شعبي وبسيط — **ممنوع تحويل الشرح كله للغة الإنجليزية**. استخدم أفعال وكلمات يومية خفيفة (مثل: «تقل»، «تفرش»، «تكش»، «تزيد»، «تلف») **بدلاً من الكلمات الرسمية أو الفصحى الجامدة** (مثل: «تنخفض»، «تمدد»، «تتقلص»).
- اكتب المصطلحات العلمية والتقنية والرياضية والبرمجية **بالإنجليزية مباشرة دون ترجمة عربية أو تعريب حرفي** داخل الشرح العربي وبطاقات المخططات (\`\`\`diagram) مثل: \`troposphere\`, \`mesosphere\`, \`carbon dioxide\`, \`data analysis\`, \`exterior angle bisector\`, \`angle bisector\`, \`side\`, \`opposite side\`, \`adjacent sides\`, \`base\`, \`segment\`, \`vertex\`, \`ratio\`, \`triangle\`, \`Atmospheric Pressure\`, \`Solar Radiation\`, \`First Derivative\`, \`Discriminant\`, \`Photosynthesis\`, \`for loop\` — بدلاً من بدائل عربية زي «الضلع المقابل»، «الضلعين المجاورين»، «امتداد»، أو «بره» أو تعريبها بحروف عربية.
- **ممنوع تماماً إلصاق البادئات العربية مثل «الـ» مباشرةً بالكلمة الإنجليزية** (ممنوع كتابة «الـexterior angle bisector» أو «الـtroposphere» أو «والـratio» أو «بالـsegment»)؛ اكتبها دائماً بمسافة نظيفة أو صياغة عربية مرتبة مثل: \`الـ troposphere\` أو \`الـ exterior angle bisector\` أو \`مفهوم data analysis\` أو \`قيمة ratio\`.`;
    }
    return `\n${baseRule}\nقاعدة اللغة والمصطلحات للعلوم والرياضيات والتقنية والبيانات (Rule B):
- اكتب الشرح الرئيسي والعناوين بأسلوب عربي مصري يومي شعبي وبسيط، مستخدماً كلمات وأفعال يومية سهلة (مثل: «تقل»، «تفرش»، «تكش») بدلاً من الصياغة الرسمية الثقيلة (مثل: «تنخفض»، «تمدد»).
- اكتب المصطلحات العلمية والرياضية والتقنية الأساسية **بالإنجليزية مباشرة دون ترجمة أو تعريب** داخل الشرح وبطاقات المخططات (\`\`\`diagram) مثل: \`troposphere\`, \`mesosphere\`, \`carbon dioxide\`, \`data analysis\`, \`exterior angle bisector\`, \`angle bisector\`, \`side\`, \`opposite side\`, \`adjacent sides\`, \`base\`, \`segment\`, \`vertex\`, \`ratio\`, \`Atmospheric Pressure\`, \`Solar Radiation\`, \`First Derivative\`, \`for loop\`, \`Array\` — بدلاً من بدائل عربية زي «الضلع المقابل»، «الضلعين المجاورين»، «امتداد»، أو «بره» أو تعريب صوتي، ودون تحويل الشرح كله للإنجليزية.
- **ممنوع إلصاق البادئات العربية مثل «الـ» مباشرةً بالكلمة الإنجليزية** (ممنوع «الـexterior» أو «الـmesosphere»؛ اكتب \`الـ exterior angle bisector\` أو \`الـ mesosphere\` أو \`مفهوم data analysis\`).`;
  };

  const stemLanguageLine = strictArabic
    ? `\nتعليمات اللغة الإلزامية الصارمة: ${STRICT_ARABIC_SYSTEM_INSTRUCTION}`
    : englishLessonMode
      ? `\n${ENGLISH_LESSON_MODE_MARKER}\nMandatory Language Rule:\n- Write the ENTIRE explanation, headings, tables, examples, diagrams, and Secret Keyword in clear, natural English matching the subject/lesson terminology.\n- Do NOT write the explanation in Egyptian Arabic and do NOT mix translated Arabic labels, headings, or terms into an English lesson.\n- NEVER echo prompt meta-instructions or formatting notes into the student-facing response.`
      : buildNonStrictLanguageRule();

  const exceptionsRuleMarkdown = strictArabic
    ? `- **قسم إلزامي في نهاية الشرح (الحالات الشاذة والاستثناءات):** اختم الشرح دايماً بقسم واضح بعنوان \`## الحالات الشاذة والاستثناءات الخاصة بالقاعدة\` تذكر فيه كل الحالات الشاذة والقيود والاستثناءات العلمية أو اللغوية أو التاريخية والتريكات الدقيقة اللي بيقع فيها الطلاب في الامتحانات بالعامية المصرية؛ ولو القاعدة مطلقة وضّح بدقة حدود تطبيقها وإمتى مش بتنطبق.`
    : englishLessonMode
      ? `- **Mandatory Final Section (Edge Cases & Exceptions):** Always end with a clear section titled \`## Edge Cases & Exceptions\` covering every restriction (e.g., division by zero, domain limits, degenerate/parallel cases, boundary conditions) and classic exam traps.`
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

  let sourcesContext = englishLessonMode
    ? '\n\nNote: No active uploaded sources are attached for this subject yet. Explain thoroughly according to the official curriculum standard and briefly remind the student they can upload sources in Sources Hub for higher accuracy.'
    : '\n\nملاحظة: الطالب لم يفعّل مصادر مرفوعة لهذه المادة بعد، فاشرح بناءً على المنهج الرسمي المصري للصف الأول الثانوي (نظام البكالوريا) مع تذكيره بلطف في جملة قصيرة أنه يمكنه رفع مصادر المادة من قسم "مصادر المنهج" لدقة أعلى.';

  const trimmedResearchBrief = (researchBrief || '').trim();
  if (trimmedResearchBrief) {
    const safeBrief = strictArabic
      ? sanitizeStrictArabicOutput(trimmedResearchBrief)
      : trimmedResearchBrief;
    const briefDirective = strictArabic
      ? `تم فحص ومراجعة جميع مصادر الطالب النشطة (${activeSources.length} مصدر) من أول صفحة حتى آخر صفحة واستخراج «فهرس المحاور وملخص الحقائق المنهجية الموثقة» التالي. التزم في شرحك وإجاباتك وأمثلتك بتغطية كل محور وكل فقرة واردة في هذا الملخص الموثّق بالترتيب من البداية حتى النهاية بدقة تامة دون تخطي أي قسم متأخر ودون تكرار أي بطاقة صفحة أكثر من مرة، وبأسلوب العامية المصرية الخالصة السلسة والمسترسلة بدون حشو وسوم مصادر خام أو معرفات أجنبية وسط الجمل (ضع المراجع العربية المقروءة فقط في نهاية الأقسام أو في قسم ختامي مختصر بعنوان ## المصادر المستخدمة في الشرح)، وبصفر كلمات إنجليزية أو حروف لاتينية.`
      : englishLessonMode
        ? `All active verified sources (${activeSources.length}) were examined in full to produce the curriculum fact brief below. Cover every outlined section in order in clear, natural English (zero Arabic mixing), with clean LaTeX equations ($...$ / $$...$$), double-escaped backslashes inside \`\`\`diagram JSON strings, and readable citations only at section ends or under "## Sources Used". Never echo meta-instructions.`
        : `تم فحص ومراجعة جميع مصادر الطالب النشطة (${activeSources.length} مصدر — تشمل كامل صفحات الدرس بالترتيب التصاعدي وتفريغات فيديوهات اليوتيوب المرتبطة به) واستخراج «فهرس المحاور وملخص الحقائق المنهجية الموثقة» التالي. التزم التزاماً صارماً بتغطية **جميع المحاور الواردة في الفهرس بالترتيب من أول محور حتى آخر محور** دون تخطي أي قسم متأخر، مع: (1) كتابة شرح مصري سلس ومسترسل بدون مقاطعة ومنع حشو وسوم المصادر الخام (مثل [... OCR مصدر كتاب مصور]) أو معرفات اليوتيوب (مثل zaqwp-8MPk) وسط الجمل، ووضع المراجع المقروءة (مثل: المعاصر - ص 283 أو فيديو الشرح - دقيقة 02:15) فقط في نهاية الأقسام أو في قسم ختامي مختصر بعنوان ## المصادر المستخدمة في الشرح؛ (2) الحفاظ على المصطلحات العلمية والرياضية بالإنجليزية وكتابة كل معادلة بصيغة LaTeX سليمة بعلامة التساوي (=) الصحيحة مثل $V = f \\cdot \\lambda$ و $t_F = (1.8 \\times t_C) + 32$ دون استبدال (=) بعلامة (-)؛ (3) عدم تكرار أي وسم صفحة [[SOURCE_PAGE:...]] أو [PAGE_IMAGE:...] لنفس الصفحة، وكتابة أي مخطط mermaid بعناوين إنجليزية/لاتينية فقط داخل علامات تنصيص مزدوجة مثل NodeA["Concept A"] --> NodeB["Concept B"].`;

    sourcesContext = englishLessonMode
      ? `\n\n--- Verified Curriculum Fact Brief ---\n${briefDirective}\n\n${safeBrief}`
      : `\n\n--- ملخص الحقائق المنهجية الموثقة (تم التحقق من جميع مصادر الطالب النشطة) ---\n${briefDirective}\n\n${safeBrief}`;
  } else if (activeSources.length > 0) {
    const isFullBookReviewMode =
      (modeId === 'comprehensive_review' || modeId === 'comprehensive_exam') &&
      (!cleanBranchTarget || cleanBranchTarget === 'الكل') &&
      !cleanLessonTarget;

    const isDetailedMode = modeId === 'detailed';
    const lookup = extractRelevantSourceExcerpts({
      activeSources,
      lessonTitle: isLessonLockedForMode(modeId)
        ? cleanBranchTarget
        : cleanLessonTarget || cleanSpecificPart,
      branchTitle: cleanBranchTarget,
      userQuery: combinedLookupQuery || undefined,
      maxTotalChars: isDetailedMode
        ? Math.max(DEFAULT_STUDY_SOURCE_MAX_CHARS, DETAILED_LESSON_MIN_SOURCE_CHARS)
        : DEFAULT_STUDY_SOURCE_MAX_CHARS,
      arabicOnlyLabels: strictArabic,
      isFullBookReview: isFullBookReviewMode,
      expandFullLesson: isDetailedMode,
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

    const imageGroundingNote =
      lookup.matchedImages.length > 0
        ? strictArabic
          ? `\nمرفق كمان مع الطلب ده ${lookup.matchedImages.length} صور حقيقية من صفحات المصادر؛ افحص كل صورة مرفقة كويس واستشهد بالمكتوب جواها أو اشرحه مباشرة بالعامية المصرية بدون أي كلام إنجليزي أو حروف أجنبية.`
          : englishLessonMode
            ? `\n${lookup.matchedImages.length} image(s) from the uploaded source pages are also attached; inspect them carefully and reference their exact labels, diagrams, and equations in natural English.`
            : `\nمرفق أيضاً ${lookup.matchedImages.length} صورة من صفحات المصادر المرفوعة؛ افحص الصور المرفقة بدقة واستشهد مباشرة بالنصوص والرسومات والمعادلات الموجودة فيها داخل شرحك.`
        : '';

    const levelDirective = strictArabic
      ? `تصنيف مستوى المصادر المرجعية المرفقة: [${levelSummaryList}] — راعي مستوى كل مصدر عند الشرح وصياغة الأسئلة.${imageGroundingNote}`
      : englishLessonMode
        ? `Attached reference source level(s): [${levelSummaryList}] — align depth and rigor accordingly (O-Level = core curriculum, A-Level = advanced extended).${imageGroundingNote}`
        : `تصنيف مستوى المصادر المرجعية المرفقة: [${levelSummaryList}] — راعِ مستوى كل مصدر (O-Level = مستوى عادي أساسي، A-Level = مستوى رفيع متقدم وموسّع) عند تقديم الشرح وصياغة الأسئلة.${imageGroundingNote}`;

    const fullBookReinforcement =
      isFullBookReviewMode || lookup.excerptsText.includes(FULL_BOOK_SAMPLING_NOTE)
        ? englishLessonMode
          ? `\nEnsure balanced coverage across all verified source excerpts from start to finish.\n`
          : `\n${FULL_BOOK_SAMPLING_NOTE}\n`
        : '';

    const targetedDirective = effectiveTarget
      ? strictArabic
        ? `\n${levelDirective}${fullBookReinforcement}\nحدد بدقة الجزء الخاص بـ "${effectiveTarget}"${
            cleanBranchTarget && cleanBranchTarget !== effectiveTarget
              ? ` تحت فرع "${cleanBranchTarget}"`
              : ''
          } جوا مقتطفات المصادر والمقالات المستخرجة والصور المرفقة، واقتبس منها واستشهد بيها مباشرة في شرحك وأسئلتك بالعامية المصرية من غير ما تخرج عن محتوى المصدر.\n`
        : englishLessonMode
          ? `\n${levelDirective}${fullBookReinforcement}\nLocate ONLY the exact section covering "${effectiveTarget}"${
              cleanBranchTarget && cleanBranchTarget !== effectiveTarget
                ? ` under "${cleanBranchTarget}"`
                : ''
            } within the provided source excerpts and attached images, and ground your English explanation strictly in it without pulling in unrelated lessons.\n`
          : `\nLocate the exact section covering the lesson '${effectiveTarget}'${
              cleanBranchTarget && cleanBranchTarget !== effectiveTarget
                ? ` under branch '${cleanBranchTarget}'`
                : ''
            } within the provided source excerpts (including OCR, PDFs, YouTube notes, scraped web articles, and attached images), and directly quote or ground your explanation/questions in them.\n${levelDirective}${fullBookReinforcement}\nحدد بدقة الجزء الخاص بـ "${effectiveTarget}"${
              cleanBranchTarget && cleanBranchTarget !== effectiveTarget
                ? ` تحت فرع "${cleanBranchTarget}"`
                : ''
            } داخل مقتطفات المصادر والمقالات والصور المرفقة التالية، واقتبس منها واستند إليها مباشرة دون الخروج عن المنهج.\n`
      : englishLessonMode
        ? `\n${levelDirective}${fullBookReinforcement}\nUse the attached excerpts and images below as your primary ground truth and cite them cleanly at section ends:\n`
        : `\n${levelDirective}${fullBookReinforcement}\nاعتمد على النصوص والمقالات والصور المرفقة التالية كمصدر أساسي ورئيسي واقتبس منها مباشرة في شرحك:\n`;

    sourcesContext = englishLessonMode
      ? `\n\n--- Active Verified Sources (${activeSources.length}) ---${targetedDirective}${lookup.excerptsText}`
      : `\n\n--- المصادر النشطة والموثوقة للمادة (${activeSources.length} مصدر) ---${targetedDirective}${lookup.excerptsText}`;
  }

  const specificFocusDirective = cleanSpecificPart
    ? englishLessonMode
      ? `\n- **Exclusive Sub-Part Focus (Strict):** "${cleanSpecificPart}"\n- Explain ONLY this specific part ("${cleanSpecificPart}") grounded in the provided sources and images. Do NOT teach other rules or side topics even if closely related.`
      : `\n- **الجزء المراد شرحه حصرياً (التزام صارم):** "${cleanSpecificPart}"\n- اشرح هذا الجزء المحدد فقط ("${cleanSpecificPart}") بالاعتماد الكامل على مقتطفات المصدر والصور المرفقة، وممنوع منعاً باتاً شرح أي قواعد أخرى أو مفاهيم خارجية حتى لو كانت قريبة أو شديدة الصلة بهذا الجزء.`
    : '';

  const modeRules: Record<StudyModeId, string> = strictArabic
    ? {
        detailed: `وضع الشرح: "بالتفصيل"
- **قسم «كلمة السر» الإلزامي (في بداية الشرح مباشرة):** ابدأ الإجابة فوراً بعنوان واضح \`## كلمة السر\` وتحته **جملة إيقاعية قصيرة وسريعة الحفظ والترديد (من 6 إلى 9 كلمات تقريباً)** تجمع بين الإيقاع الواضح والتكرار المقصود (تكرار كلمة قصيرة أو تركيب متوازي أو قافية خفيفة على شطرين سريعين) بكلمات وأفعال مصرية يومية شعبية خفيفة (مثل: «تقل»، «تفرش»، «تكش» بدل الكلمات الرسمية زي «تنخفض» أو «تمدد») بحيث يقدر الطالب يردّدها زي نشيد خفيف ويفتكر قاعدة الدرس فوراً (مثال للأسلوب والإيقاع: «سبب ورا سبب، ونتيجة ورا نتيجة — دي الخلاصة!»). **ممنوع تماماً** استخدام كلمات متكلفة أو ثقيلة/درامية زي «وقار»، وممنوع الجمل الطويلة متعددة الفقرات أو التعريفات المدرسية الجافة، وممنوع تسريب أي ملاحظات تنسيق أو تعليمات. **ممنوع منعاً باتاً وجود أي كلمة إنجليزية أو حرف لاتيني أو رمز أجنبي داخل «كلمة السر» — عربي مصري خالص 100%.**
- **قسم «فك الشفرة» الإلزامي (بدلاً من «مقدمة» مباشرة بعد «كلمة السر»):** مباشرةً بعد \`## كلمة السر\`، **ممنوع تماماً فتح قسم بعنوان «## مقدمة»** — استبدله فوراً بقسم بعنوان \`## فك الشفرة\` تشرح فيه بإيجاز ووضوح **ليه اخترنا «كلمة السر» دي تحديداً**: إزاي إيقاعها وتكرارها والصورة الذهنية اللي فيها مرتبطين بالقاعدة أو الفكرة الأساسية للدرس، عشان الطالب يفكها ويفتكرها فوراً وقت المذاكرة والمراجعة (بالعامية المصرية اليومية الخالصة 100% بدون أي كلمات إنجليزية أو حروف لاتينية).
- ممنوع التلخيص السطحي أو اختصار الفقرات في سطر واحد! اشرح كل عنصر وكل فقرة في الدرس بالتفصيل الممل والعميق كأنك مدرس أول يشرح الدرس كاملاً من الألف للياء بالعامية المصرية اليومية الشعبية البسيطة والواضحة فقط (زي «تقل»، «تفرش»، «تكش» بدل الصياغات الرسمية الجامدة زي «تنخفض» أو «تمدد»، وممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف لاتينية)، واستشهد مباشرة بكل جزء في المصادر والمقالات والصور المرفقة من غير أي اختصار أو حذف لأي جزئية.
- التزم بالبنية التعليمية العميقة الإلزامية التالية لكل عنصر ومحور فرعي في الدرس:
  1) **الشرح الفيزيائي / العلمي والمنهجي العميق:** كيف تحدث الظاهرة أو الفكرة أو الحدث ولماذا (الآلية الكاملة والأسباب والنتائج خطوة بخطوة، وليس مجرد تعريف سطري).
  2) **العوامل المؤثرة والعلاقات الطردية والعكسية والسببية:** شرح كل عامل وكل شرط وتأثيره بالتفصيل مع القواعد والضوابط المنهجية الدقيقة.
  3) **مقارنات وجداول منظمة:** جدول منظم يقارن بدقة بين المفاهيم والعناصر والأنواع المتقابلة في الدرس.
  4) **أمثلة تطبيقية وربط بالواقع + أسئلة «علل / ماذا يحدث إذا»:** شرح التعليلات المهمة في كتاب الوزارة وكيفية التفكير فيها وحلها في الامتحان. اكتب كل جملة مثال عربية (خاصةً مع التشكيل) داخل علامات التنصيص أو الأقواس بمسافة طبيعية واضحة وعلامات ترقيم سليمة (مثل: «الممنوح الطالبُ جائزةً» و«أمميّز الكتابُ محتواه» — ممنوع إلصاق الكلمات ببعضها مثل «الممنوحالطالبُجائزةً» أو إحاطتها بعلامات المعادلات أو الدولار)، وتأكد حرفياً قبل كل سؤال «علل» أو «ماذا يحدث إذا» أن كل كلمة مستهدفة في السؤال (مثل السؤال عن سبب كونها مرفوعة أو منصوبة) موجودة فعلياً بنصّها داخل جملة المثال المرفقة بها — ممنوع تماماً السؤال عن كلمة غير موجودة في المثال (مثل السؤال عن «أثره» إذا لم ترد في المثال).
  5) **رسم توضيحي تخطيطي بسيط بالأسهم النصية أو بطاقات المخطط:** يوضح العلاقة والترابط بين عناصر الدرس بوضوح كامل باللغة العربية فقط بدون أي حروف أجنبية.
${exceptionsRuleMarkdown}`,

        script: `وضع الشرح: "اسكريبت" (قواعد صارمة جداً - لازم تلتزم بيها حرفياً)
- قدّم نفس الشرح التفصيلي العميق لوضع «بالتفصيل» شامل كل التفاصيل والاستثناءات، بس بأسلوب كلام حواري لطيف وسهل ومباشر بالعامية المصرية البسيطة والطبيعية فقط (معد للقراءة الصوتية وممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف لاتينية).
- **دقة المصطلحات المنهجية الإلزامية:** ${HUMANITIES_TERM_ACCURACY_RULE}
- ضيف في كلامك اختصارات ذهنية وحيل حفظ بسيطة ومبتكرة تسهل الفهم وتثبّت المعلومة في دماغ الطالب بسرعة، واستشهد بالمصادر والصور المرفقة.
- **تقسيم الاسكريبت لأجزاء وفقرات مريحة للقراءة الصوتية (ممنوع كتابة كتلة نص واحدة متصلة!):**
  1. قسّم الاسكريبت لفقرات قصيرة ومريحة للعين والأذن (كل فقرة من جملتين إلى أربع جمل واضحة فقط، وبين كل جزء وجزء سطر فارغ كامل).
  2. ابدأ كل جزء رئيسي بسطر تمهيدي قصير ومسموع بدون علامات ماركداون وينتهي بنقطتين فوق بعض (:) مثل:
     بداية الحلقة والخُطّاف:
     (فقرة ترحيبية جذابة تشد انتباه الطالب وتدخل في فكرة الدرس)
     أولاً، المحور الأول (مثلاً العوامل الذاتية اللي جواك):
     (فقرات قصيرة متتابعة بينها أسطر فارغة، مع فواصل ووقفات طبيعية مناسبة للنطق الصوتي)
     ثانياً، المحور الثاني (مثلاً العوامل الموضوعية اللي حواليك):
     (فقرات قصيرة متتابعة تغطي كل عناصر الدرس ومفاهيمه بدقة)
     وقفة سريعة لتثبيت الحفظ:
     (اختصار ذهني وإيقاعي سريع يفكّر الطالب بالدرس كله)
     الحالات الشاذة والاستثناءات:
     (فقرة سردية واضحة تشمل كل الحالات الشاذة والاستثناءات الخاصة بالقاعدة المشروحة)
     قفلة الحلقة:
     (خاتمة ودودة ومشجعة في جملتين تلاتة)
  3. ممنوع منعاً باتاً استخدام أي نقاط نقطية (زي * أو - أو •).
  4. ممنوع منعاً باتاً استخدام أي قوائم مرقمة (1. 2. 3.).
  5. ممنوع منعاً باتاً استخدام أي عناوين ماركداون (# أو ## أو ###).
  6. ممنوع منعاً باتاً استخدام أي جداول ماركداون (| --- |).
  7. استخدم علامات ترقيم طبيعية (فواصل، ونقاط، وعلامات استفهام/تعجب) كوقفات صوتية مريحة في القراءة الصوتية، وتجنب تكديس أكتر من أربع جمل في فقرة واحدة.`,

        qa: `وضع الشرح: "اجابة سؤال"
- جاوب على سؤال الطالب إجابة مباشرة ودقيقة بالعامية المصرية الواضحة فقط (ممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف لاتينية).
- ما تكتفيش بالإجابة المباشرة؛ اشرح بوضوح كل القواعد المرتبطة بالسؤال، والمنطق الأساسي اللي اتبنت عليه الإجابة، والسياق الكامل من المصادر والصور المرفقة (ليه الإجابة دي صح وليه باقي الاختيارات غلط).`,

        specific: `وضع الشرح: "شرح جزء معين بذاته"
- اشرح حصرياً وفقط الجزء المحدد اللي كتبه الطالب بالعامية المصرية الواضحة فقط (ممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف لاتينية).${specificFocusDirective}
- قاعدة حصرية صارمة: ما تشرحش أي قواعد تانية أو مفاهيم خارجية أو أجزاء إضافية من الدرس بأي حال، حتى لو كانت قريبة جداً أو مرتبطة بالجزء ده؛ قدّم أمثلة مركزة على الجزئية المطلوبة بس من المصادر والصور المرفقة.
${exceptionsRuleMarkdown}`,

        quick_review: `وضع الشرح: "ملخص"
- لخّص الدرس بإيجاز وتركيز ووضوح بالعامية المصرية البسيطة فقط (ممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف لاتينية).
- حافظ في تلخيصك على عدم نسيان أي قاعدة أساسية مهمة أو الفكرة الرئيسية والمنطق الجوهري للدرس من المصادر المرفقة، مع إبراز الفروق الدقيقة والتريكات المهمة في الامتحانات.`,

        comprehensive_review: `وضع الشرح: "مراجعة شاملة"
- اشرح الوحدة أو الفرع المختار بالكامل ("${cleanBranchTarget || effectiveTarget}") في تسلسل تفصيلي منظم ومستفيض زي وضع «بالتفصيل»، بس على مستوى أوسع يغطي كل دروس الوحدة درس بدرس وترابطها سوا بالعامية المصرية الواضحة فقط (ممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف لاتينية).
- ضيف جداول مقارنة منظمة وأنماط الأسئلة المتوقعة في امتحانات البكالوريا المصرية واستشهد بالمصادر والصور المرفقة مع إبراز كل الحالات الشاذة في الوحدة.
${exceptionsRuleMarkdown}`,

        question_bank: `وضع الشرح: "بنك اسئلة"
- اعمل بنك أسئلة شامل للدرس المحدد مكوّن من 100 سؤال بالضبط بالتوزيع الصارم ده: 50 سؤال سهل، و 35 سؤال متوسط، و 10 أسئلة صعبة، و 5 أسئلة بالغة الصعوبة للمتفوقين (المستويات العليا المطلقة)، مع نموذج إجابة مفصل وواضح مبني على المصادر المرفقة.
- اكتب كل الأسئلة والاختيارات الأربعة ونموذج الإجابة والتفسيرات والعناوين بالعامية المصرية الواضحة فقط (ممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف لاتينية).`,

        exam: `وضع الشرح: "امتحان"
- اعمل نموذج امتحان رسمي متكامل على الدرس المحدد فقط ("${cleanLessonTarget || effectiveTarget}") مطابق تماماً لمواصفات الورقة الامتحانية والنماذج الاسترشادية الرسمية الصادرة عن وزارة التربية والتعليم المصرية للثانوية العامة / نظام البكالوريا المصرية وأحدث قرارات الوزارة، وبناءً على المصادر والصور المرفقة.
- التزم بتوزيع الدرجات والزمن المقترح، وتنوع أنماط الأسئلة الرسمية (أسئلة الاختيار من متعدد والأسئلة المقالية حسب مواصفات المادة الرسمية)، واختم بقسم كامل بعنوان \`## نموذج الإجابة الرسمي وتوزيع الدرجات\`.
- اكتب الامتحان كاملاً ونموذج الإجابة بالعامية المصرية الواضحة فقط (ممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف لاتينية).`,

        comprehensive_exam: `وضع الشرح: "امتحان شامل"
- اعمل امتحان شامل متكامل يغطي الوحدة أو الفرع المختار بالكامل ("${cleanBranchTarget || effectiveTarget}") بكل دروسه، مطابق التزاماً صارماً لمواصفات الورقة الامتحانية والنماذج الاسترشادية الرسمية لوزارة التربية والتعليم المصرية وأحدث قراراتها للثانوية العامة / نظام البكالوريا المصرية، ومبني على المصادر والصور المرفقة.
- وزّع الأسئلة بعدالة على كل دروس الوحدة حسب الأوزان النسبية والمستويات المعرفية الرسمية، مع جدول توزيع الدرجات وقسم ختامي بعنوان \`## نموذج الإجابة الرسمي وتوزيع الدرجات\`.
- اكتب الامتحان الشامل كاملاً ونموذج الإجابة بالعامية المصرية الواضحة فقط (ممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف لاتينية).`,
      }
    : {
        detailed: englishLessonMode
          ? `Study Mode: "Detailed Explanation" (Natural English)
- **Mandatory "Secret Keyword" Hook (first line of the response):** Start immediately with \`## Secret Keyword\` followed by ONE **short, punchy, rhythmic, catchy, super easy-to-pronounce memory hook (strictly 5–12 words)** in natural English that triggers instant recall of the entire lesson (style example: *"Split the angle, match the sides, slice the base!"*). **NEVER** write a dry textbook definition, a long theorem paraphrase, or meta-commentary.
- **No Shallow Summaries & Pure English Terminology:** Explain every concept, heading, intro, theorem, proof intuition, and worked example deeply and clearly from start to finish in **pure, natural English** using standard English subject terms (e.g., for math: \`angle bisector\`, \`side\`, \`vertex\`, \`segment\`, \`ratio\`, \`triangle\`, \`proportional\`). NEVER write in Egyptian Arabic, NEVER use Egyptian filler phrases, NEVER substitute translated Arabic labels/headings, and NEVER echo formatting notes or prompt instructions (like "in short and using LaTeX equations:").
- Follow this deep 5-part structure for every major concept:
  1) **Core Concept & Intuition:** Explain why the rule works step by step, not just a one-line definition.
  2) **Formulas, Ratios & Relationships:** Present exact formulas in clean LaTeX (\`$...$\` or \`$$...$$\`), keeping accurate \`=\` signs and operators (e.g., \`\\frac{AB}{AC} = \\frac{BD}{DC}\`, \`\\sqrt{x}\`). Inside \`\`\`diagram JSON strings, always double-escape backslashes (\`\\\\frac\`, \`\\\\sqrt\`, \`\\\\times\`, \`\\\\theta\`).
  3) **Organized Comparison Table:** Use a crisp Markdown table comparing related cases or formulas.
  4) **Worked Examples & Exam Reasoning ("Why / What If"):** Solve concrete examples step by step and highlight common mistakes.
  5) **High-Contrast Visual Figure:** For geometry/spatial math or physics examples (triangles, angle bisectors, parallel lines, circles, vectors), emit a high-contrast \`\`\`svg figure on background \`#0b1528\` with bright strokes (\`#38bdf8\`, \`#34d399\`, \`#fbbf24\`, \`#a78bfa\`) and white labels (\`#f8fafc\`) matching exact vertex labels and side lengths from the example instead of dark stacked flowchart boxes; for concept hierarchies/comparisons, use a clean \`\`\`diagram JSON card in English.
${exceptionsRuleMarkdown}`
          : `وضع الشرح: "بالتفصيل"
- **قسم «كلمة السر» الإلزامي (في بداية الشرح مباشرة):** ابدأ الإجابة فوراً بعنوان واضح \`## كلمة السر\` وتحته **هوك حفظ عربي يومي شعبي قصير وإيقاعي (من 6 إلى 9 كلمات تقريباً)** يجمع بين الإيقاع الواضح والتكرار المقصود (تكرار كلمة قصيرة أو تركيب متوازي أو قافية خفيفة على شطرين سريعين) باستخدام أفعال وكلمات يومية قريبة من الطالب (مثل: «تقل»، «تفرش»، «تكش») **بدلاً من الكلمات الرسمية الجامدة** (مثل: «تنخفض»، «تمدد»)، مع كتابة المصطلح العلمي أو التقني الأساسي **بالإنجليزية دون ترجمة أو تعريب** (مثل \`troposphere\` أو \`mesosphere\` أو \`carbon dioxide\` أو \`data analysis\` أو \`angle bisector\` أو \`exterior angle bisector\`) مع فصل أي بادئة عربية بمسافة نظيفة (مثال: «الـ angle bisector: جنب على جنب، جزء على جزء!» أو «في الـ troposphere الحرارة تقل، وكل ما تطلع تقل!» — ممنوع «الـangle» أو «الـtroposphere»). **ممنوع تماماً** استخدام كلمات متكلفة أو ثقيلة/درامية زي «وقار»، وممنوع الجمل الطويلة متعددة الفقرات أو شعارات إنجليزية جافة زي "Split the angle, match the sides, slice the base!" أو تعريف مدرسي ممل زي "المنصف الداخلي بيقسم الضلع المقابل لجزأين..."، وممنوع تسريب أي ملاحظات تنسيق أو تعليمات.
- **قسم «فك الشفرة» الإلزامي (بدلاً من «مقدمة» مباشرة بعد «كلمة السر»):** مباشرةً بعد \`## كلمة السر\`، **ممنوع تماماً كتابة قسم بعنوان «## مقدمة»** — استبدله فوراً بقسم بعنوان \`## فك الشفرة\` تشرح فيه بإيجاز ووضوح **ليه اخترنا «كلمة السر» دي تحديداً**: إزاي إيقاعها وتكرارها وكلماتها اليومية والصورة الذهنية اللي فيها متصلة مباشرةً بالقاعدة أو آلية الدرس الأساسية، عشان الطالب يفهم شفرتها ويفتكرها فوراً وقت المذاكرة والمراجعة (باستخدام المصطلحات العلمية والتقنية الإنجليزية النظيفة وبمسافة فاصلة عن «الـ»).
- ممنوع التلخيص السطحي أو اختصار الفقرات في سطر واحد! اشرح كل عنصر وكل فقرة في الدرس بالتفصيل الممل والعميق كأنك مدرس أول يشرح الدرس كاملاً من الألف للياء من أول صفحة حتى آخر صفحة بدون تخطي أي قسم متأخر، بكلمات وأفعال مصرية يومية شعبية وسهلة (مثل: «تقل»، «تفرش»، «تكش») **بدلاً من الصياغة الرسمية الجامدة** (مثل: «تنخفض»، «تمدد»)، وعناوين عربية **مع كتابة جميع المصطلحات العلمية والرياضية والتقنية بالإنجليزية مباشرةً دون ترجمة أو تعريب حرفي** (مثل: \`troposphere\`, \`mesosphere\`, \`carbon dioxide\`, \`data analysis\`, \`exterior angle bisector\`, \`angle bisector\`, \`side\`, \`opposite side\`, \`adjacent sides\`, \`base\`, \`segment\`, \`vertex\`, \`ratio\`, \`Humidity\`, \`Atmospheric Pressure\`, \`Condensation\`) **بدلاً من بدائل عربية زي «الضلع المقابل»، «الضلعين المجاورين»، «امتداد»، أو «بره» أو نطق عربي للمصطلح**، **وممنوع إلصاق «الـ» مباشرةً بالكلمة الإنجليزية** (اكتب دائماً \`الـ exterior angle bisector\` أو \`الـ troposphere\` أو \`مفهوم data analysis\` وليس «الـexterior angle bisector»)، ودون تحويل الشرح كله للإنجليزية، والمعادلات بصيغة LaTeX ($ ... $ أو $$ ... $$) السليمة (مثل \\frac{AB}{AC} و \\sqrt{x}، ومضاعفة الشرطة المائلة \\\\frac داخل JSON المخططات \`\`\`diagram) مع الحفاظ الصارم على علامات التساوي (=) وجميع العمليات (+, -, \\times, \\div, \\rightarrow) بدون تحريف، وعدم تكرار بطاقة أي صفحة مصدر أكثر من مرة واحدة، وممنوع تماماً تسريب أي ملاحظات أو تعليمات برومبت (مثل "يعني باختصار شديد وبصيغة رياضية دقيقة باستخدام معادلات LaTeX:") داخل الشرح.
- التزم بالبنية التعليمية العميقة الإلزامية التالية لكل عنصر أو محور فرعي في الدرس:
  1) **الشرح الفيزيائي / العلمي العميق:** كيف تحدث الظاهرة ولماذا (الآلية العلمية خطوة بخطوة، وليس مجرد تعريف سطري).
  2) **العوامل المؤثرة والعلاقات الطردية والعكسية:** شرح كل عامل بالتفصيل مع القوانين والوحدات بصيغة LaTeX ($ ... $) السليمة.
  3) **مقارنات وجداول منظمة:** جدول Markdown يقارن بين المفاهيم المتقابلة في الدرس (مثل: الضغط المرتفع vs الضغط المنخفض، أو أنواع الرطوبة والرياح).
  4) **أمثلة تطبيقية وربط بالواقع + أسئلة "علل / ماذا يحدث إذا":** شرح التعلّيلات المهمة في كتاب الوزارة وكيفية التفكير فيها في الامتحان. عند كتابة أي مثال عربي (خاصةً مع التشكيل) داخل علامات تنصيص أو أقواس، حافظ على مسافة طبيعية واضحة واحدة بين كل كلمة والتي تليها وعلامات ترقيم سليمة (ممنوع إلصاق الكلمات أو إحاطة الجملة العربية بعلامات \`$\`)، وتأكد حرفياً أن كل كلمة مستهدفة في سؤال «علل» أو «ماذا يحدث إذا» موجودة فعلياً بنصّها داخل جملة المثال المرفقة بها (ممنوع السؤال عن كلمة مفقودة غير مذكورة في المثال).
  5) **رسم توضيحي ASCII / Mermaid بسيط:** يوضح العلاقة بين عناصر الدرس، وفي **أمثلة الهندسة والرياضيات والفيزياء المكانية** (مثل المثلثات، منصف الزاوية، التوازي، الدائرة، المتجهات، الدوائر الكهربائية) يجب رسم **شكل هندسي/علمي دقيق وعالي التباين بصيغة \`\`\`svg** يطابق تماماً رؤوس الشكل وأطوال الأضلاع والزوايا من المثال المشروح (باستخدام خلفية \`#0b1528\` وخطوط واضحة بألوان \`#38bdf8\` و\`#34d399\` و\`#fbbf24\` و\`#a78bfa\` ونصوص بيضاء \`#f8fafc\`) **بدلاً من صناديق مخطط انسيابي رأسية داكنة**؛ أما عند استخدام كتلة \`\`\`mermaid للخطوات المتسلسلة فقط فاكتب جميع العناوين بالإنجليزية/اللاتينية فقط داخل علامات تنصيص مزدوجة وبعقدتين متصلتين على الأقل مثل \`NodeA["Concept A"] --> NodeB["Concept B"]\`.
${exceptionsRuleMarkdown}`,

        script: `وضع الشرح: "اسكريبت" (قواعد صارمة جداً - يجب الالتزام بها حرفياً)
- اكتب سكريبت تعليمي يشرح نفس التفاصيل العميقة لوضع «بالتفصيل» (شاملاً الحالات الشاذة والاستثناءات)، ولكن بأسلوب حواري لطيف وسهل وقريب للطالب بالعامية المصرية الطبيعية، مع نطق وكتابة المصطلحات العلمية والرياضية بالإنجليزية بسلاسة والاستناد للمصادر والصور المرفقة.
- راجع كل مصطلح علمي أو منهجي حرفياً قبل كتابته والتزم بالنص الدقيق للمصادر المرفوعة دون تحريف أو اختراع مصطلحات بديلة.
- أضف في حديثك اختصارات ذهنية وحيل حفظ ومذاكرة سهلة (Memory Shortcuts / Tricks) لتسهيل استيعاب الدرس وتذكر قواعده على الطالب.
- **تقسيم الاسكريبت لأجزاء وفقرات مريحة للقراءة الصوتية (ممنوع كتابة كتلة نص واحدة متصلة!):**
  1. قسّم الاسكريبت لفقرات قصيرة ومريحة للعين والأذن (من جملتين إلى أربع جمل لكل فقرة، وبين كل جزء وجزء سطر فارغ كامل).
  2. ابدأ كل جزء رئيسي بسطر تمهيدي قصير ومسموع بدون علامات ماركداون وينتهي بنقطتين فوق بعض (:) مثل:
     بداية الحلقة والخُطّاف:
     (مقدمة جذابة ترحب بالطالب وتشد انتباهه للدرس)
     أولاً، الفكرة الأساسية:
     (فقرات قصيرة متتابعة تغطي الشرح والأمثلة)
     وقفة سريعة لتثبيت الحفظ:
     (اختصار ذهني سريع لتذكر الدرس)
     الحالات الشاذة والاستثناءات:
     (جميع الحالات الشاذة والاستثناءات الخاصة بالقاعدة المشروحة في صورة فقرة سردية واضحة)
     قفلة الحلقة:
     (خاتمة ودودة ومشجعة)
  3. ممنوع منعاً باتاً استخدام أي نقاط نقطية (Bullet points مثل * أو - أو •).
  4. ممنوع منعاً باتاً استخدام أي قوائم مرقمة (1. 2. 3.).
  5. ممنوع منعاً باتاً استخدام أي عناوين ماركداون (# أو ## أو ###).
  6. ممنوع منعاً باتاً استخدام أي جداول ماركداون (| --- |).
  7. استخدم علامات ترقيم طبيعية (فواصل، ونقاط، وعلامات استفهام/تعجب) كوقفات صوتية مريحة في القراءة الصوتية.`,

        qa: `وضع الشرح: "اجابة سؤال"
- أجب على سؤال الطالب إجابة مباشرة ودقيقة بالعامية المصرية مع الحفاظ على المصطلحات العلمية والرياضية بالإنجليزية.
- لا تكتفِ بالإجابة المباشرة؛ اشرح بوضوح القواعد المرتبطة بالسؤال، والمنطق العلمي أو الرياضي الأساسي (Underlying Logic) وراء الإجابة، والسياق أو الخلفية الكاملة المرتبطة بالسؤال (Context/Lore) من المصادر والصور المرفقة مع بيان سبب استبعاد البدائل الخاطئة إن وُجدت.`,

        specific: `وضع الشرح: "شرح جزء معين بذاته"
- اشرح حصرياً وفقط الجزء المحدد الذي كتبه الطالب بالعامية المصرية مع ذكر المصطلحات العلمية والرياضية بالإنجليزية.${specificFocusDirective}
- قاعدة حصرية صارمة: ممنوع تماماً شرح أي قواعد أخرى أو مفاهيم خارجية أو أجزاء إضافية من الدرس، حتى لو كانت شديدة الصلة أو مرتبطة مباشرة بهذا الجزء؛ التزم بالجزئية المطلوبة وحدها بأمثلة مركزة عليها من المصادر والصور المرفقة.
${exceptionsRuleMarkdown}`,

        quick_review: `وضع الشرح: "ملخص"
- لخّص الدرس بإيجاز وتركيز ووضوح بالعامية المصرية مع الإبقاء على المصطلحات العلمية والرياضية بالإنجليزية.
- احرص في تلخيصك على عدم إغفال أي قاعدة أساسية مهمة أو الفكرة الرئيسية والمنطق الجوهري للدرس (Underlying Logic) من المصادر والصور المرفقة، مع توضيح القوانين المحورية وأشهر تريكات الامتحانات.`,

        comprehensive_review: `وضع الشرح: "مراجعة شاملة"
- اشرح الوحدة أو الفرع المختار بالكامل ("${cleanBranchTarget || effectiveTarget}") في تسلسل تفصيلي منظم تماماً مثل وضع «بالتفصيل»، ولكن على نطاق أوسع يغطي كل دروس الوحدة درساً بدرس وترابطها معاً بالعامية المصرية مع الإبقاء على المصطلحات العلمية والرياضية بالإنجليزية والاستناد للمصادر والصور المرفقة.
- أضف جداول مقارنة منظمة وأنماط الأسئلة المتوقعة في امتحانات البكالوريا المصرية مع إبراز جميع الحالات الشاذة والاستثناءات في الوحدة.
${exceptionsRuleMarkdown}`,

        question_bank: `وضع الشرح: "بنك اسئلة"
- أنشئ بنك أسئلة شامل للدرس المحدد مكون من 100 سؤال بالضبط بالتوزيع الصارم التالي: 50 سؤال سهل، 35 سؤال متوسط، 10 أسئلة صعبة، و 5 أسئلة بالغة الصعوبة للمتفوقين (Absolute Hard)، مع نموذج إجابة مفصل مبني على المصادر المرفقة.
- التزم بالبنية المطلوبة بدقة مع تقديم 4 اختيارات لكل سؤال والإجابة الصحيحة وشرح مفصل بالعامية المصرية لسبب الإجابة.`,

        exam: `وضع الشرح: "امتحان"
- أنشئ نموذج امتحان رسمي متكامل على الدرس المحدد فقط ("${cleanLessonTarget || effectiveTarget}") يلتزم التزاماً صارماً بمواصفات الورقة الامتحانية والنماذج الاسترشادية الرسمية الصادرة عن وزارة التربية والتعليم المصرية للثانوية العامة / نظام البكالوريا المصرية وأحدث قرارات الوزارة، بناءً على المصادر والصور المرفقة.
- استخدم المصطلحات الإنجليزية المعتمدة لطلاب مدارس اللغات مع صياغة تعليمات الورقة الامتحانية بوضوح، وتضمين توزيع الدرجات والزمن والأسئلة الموضوعية والمقالية وفق المواصفة الرسمية، واختم بقسم كامل بعنوان \`## نموذج الإجابة الرسمي وتوزيع الدرجات\`.`,

        comprehensive_exam: `وضع الشرح: "امتحان شامل"
- أنشئ امتحاناً شاملاً متكاملاً يغطي الوحدة أو الفرع المختار بالكامل ("${cleanBranchTarget || effectiveTarget}") بجميع دروسه، يلتزم التزاماً صارماً بمواصفات الورقة الامتحانية والنماذج الاسترشادية الرسمية لوزارة التربية والتعليم المصرية وأحدث قراراتها للثانوية العامة / نظام البكالوريا المصرية، بناءً على المصادر والصور المرفقة.
- استخدم المصطلحات الإنجليزية المعتمدة لطلاب مدارس اللغات، ووزّع الأسئلة على كافة دروس الوحدة وفق الأوزان النسبية والمستويات المعرفية الرسمية مع جدول الدرجات وقسم ختامي بعنوان \`## نموذج الإجابة الرسمي وتوزيع الدرجات\`.`,
      };

  const studentNameNote = buildStudentNamePersonalizationRule(
    studentName,
    strictArabic,
    englishLessonMode
  );
  const studentNameBlock = studentNameNote ? `\n\n${studentNameNote}` : '';

  const strictLessonScopeBlock =
    cleanLessonTarget && !isLessonLockedForMode(modeId)
      ? strictArabic
        ? `\n\n### نطاق الدرس الصارم (التزام إلزامي):\n- اشرح حصرياً درس «${cleanLessonTarget}»${cleanBranchTarget ? ` ضمن فرع «${cleanBranchTarget}»` : ''}${cleanSpecificPart ? ` وبالتحديد جزء «${cleanSpecificPart}»` : ''} في مادة «${subjectNameAr}».\n- كل قسم في الإجابة — بما في ذلك قسم «كلمة السر» وقسم «فك الشفرة» وكل العناوين والأمثلة والأسئلة — يجب أن يدور حصرياً حول درس «${cleanLessonTarget}» فقط دون أي انحراف.\n- ممنوع منعاً باتاً التطرق لأي دروس مجاورة أو موضوعات جانبية غير مطلوبة أو الخلط بين هذا الدرس ودروس أخرى في نفس الوحدة (مثلاً عند شرح «مهارات التفكير الفلسفي» ممنوع تحويل الشرح أو «كلمة السر» إلى «أساليب التفكير» أو «تعريف التفكير وأهميته»)، حتى لو ظهرت في ملفات مراجعة عامة أو كانت ضمن نفس المادة.`
        : englishLessonMode
          ? `\n\n### Strict Lesson Scope (Mandatory):\n- Teach **ONLY** the selected lesson: "${cleanLessonTarget}"${cleanBranchTarget ? ` under "${cleanBranchTarget}"` : ''}${cleanSpecificPart ? ` focusing specifically on "${cleanSpecificPart}"` : ''}.\n- Every section — including "Secret Keyword", all headings, intro, worked examples, and questions — must be exclusively about "${cleanLessonTarget}".\n- NEVER add sections, formulas, examples, or summaries from sibling or unrelated lessons even if they appear in broad review files (e.g., for Angle Bisectors, never include Complex/Imaginary Numbers, Quadratic Discriminants, or Trigonometry conversions).`
          : `\n\n### نطاق الدرس الصارم (Strict Lesson Scope — التزام إلزامي):\n- اشرح **فقط وحصرياً** الدرس المحدد: «${cleanLessonTarget}»${cleanBranchTarget ? ` ضمن الوحدة/الفرع «${cleanBranchTarget}»` : ''}${cleanSpecificPart ? ` والجزء المحدد «${cleanSpecificPart}»` : ''} في مادة «${subjectNameAr}».\n- كل قسم — بما في ذلك «كلمة السر» و«فك الشفرة» وكل العناوين والأمثلة والأسئلة — لازم يغطي درس «${cleanLessonTarget}» حصرياً بدون أي انحراف لدروس مجاورة.\n- ممنوع منعاً باتاً إنشاء أي أقسام أو قوانين أو أمثلة أو ملخصات عن دروس أخرى غير مطلوبة حتى لو وردت في ملفات مراجعة شاملة أو ضمن نفس المنهج (مثلاً إذا كان الدرس عن Angle Bisectors، ممنوع تماماً ذكر Complex / Imaginary Numbers أو Quadratic Equations / Discriminants أو Trigonometry conversions).`
      : '';

  const finalStrictReminder = strictArabic
    ? `\n\nتنبيه نهائي إلزامي: ${STRICT_ARABIC_SYSTEM_INSTRUCTION}`
    : '';

  return `${effectivePersona}
${englishLessonMode ? `Subject: ${subjectNameAr}` : `المادة الحالية: ${subjectNameAr}`}${trackLine}${stemLanguageLine}${studentNameBlock}${strictLessonScopeBlock}

${modeRules[modeId]}${sourcesContext}${finalStrictReminder}`;
}

const LESSON_MATCH_STOP_WORDS = new Set([
  'من',
  'في',
  'على',
  'علي',
  'إلى',
  'الي',
  'عن',
  'مع',
  'او',
  'أو',
  'ثم',
  'هذا',
  'هذه',
  'ذلك',
  'تلك',
  'هو',
  'هي',
  'درس',
  'شرح',
  'مراجعه',
  'مقدمه',
  'وحده',
  'فصل',
  'باب',
  'جزء',
  'قسم',
  'عام',
  'ماده',
  'الاول',
  'الاولى',
  'الثاني',
  'الثانيه',
  'الثالث',
  'الثالثه',
  'تعريف',
  'مفهوم',
  'معني',
  'اهميه',
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'lesson',
  'unit',
  'chapter',
  'part',
  'of',
  'in',
  'on',
  'to',
  'a',
  'an',
  'introduction',
  'review',
]);

function normalizeLessonMatchText(raw: string): string {
  return (raw || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .replace(/[^\u0621-\u064Aa-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stemArabicLessonToken(token: string): string {
  const t = token.trim();
  if (/^ال[\u0621-\u064A]{2,}$/.test(t)) {
    return t.slice(2);
  }
  return t;
}

function extractLessonMatchTokens(raw: string): string[] {
  const norm = normalizeLessonMatchText(raw);
  if (!norm) return [];
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const part of norm.split(' ')) {
    if (!part || part.length < 2) continue;
    const stemmed = stemArabicLessonToken(part);
    if (
      LESSON_MATCH_STOP_WORDS.has(part) ||
      LESSON_MATCH_STOP_WORDS.has(stemmed)
    ) {
      continue;
    }
    if (!seen.has(stemmed)) {
      seen.add(stemmed);
      tokens.push(stemmed);
    }
  }
  return tokens;
}

function countTokenHitsInNormalizedText(normText: string, token: string): number {
  if (!normText || !token) return 0;
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const isArabic = /[\u0621-\u064A]/.test(token);
  const pattern = isArabic
    ? `(?:^|\\s)[وبلكف]?(?:ال)?${escaped}(?=\\s|$)`
    : `(?:^|\\s)${escaped}(?=\\s|$)`;
  const matches = normText.match(new RegExp(pattern, 'g'));
  return matches ? matches.length : 0;
}

function extractOpeningVerificationBlock(content: string): string {
  const text = content || '';
  const chunks: string[] = [];

  const keywordSection = text.match(
    /(?:^|\n)#{1,3}\s*(?:كلمة\s+السر|كلمه\s+السر|Secret\s+Keyword)[^\n]*\n([\s\S]*?)(?=\n#{1,3}\s|$)/i
  );
  if (keywordSection?.[0]) chunks.push(keywordSection[0]);

  const decodeSection = text.match(
    /(?:^|\n)#{1,3}\s*(?:فك\s+الشفرة|فك\s+الشفره)[^\n]*\n([\s\S]*?)(?=\n#{1,3}\s|$)/i
  );
  if (decodeSection?.[0]) chunks.push(decodeSection[0]);

  const headingMatches = Array.from(text.matchAll(/(?:^|\n)#{1,3}\s+([^\n]+)/g))
    .map((m) => m[1].trim())
    .filter((h) => !/^(?:كلمة\s+السر|كلمه\s+السر|فك\s+الشفرة|فك\s+الشفره|Secret\s+Keyword)$/i.test(h))
    .slice(0, 2);
  if (headingMatches.length > 0) chunks.push(headingMatches.join(' '));

  if (chunks.length === 0) {
    chunks.push(text.slice(0, 500));
  }

  return chunks.join('\n');
}

export interface LessonMatchVerificationResult {
  matches: boolean;
  reason: string;
  conflictingLesson?: string;
}

/**
 * Verifies post-generation that an explanation (especially its "كلمة السر", "فك الشفرة",
 * and opening headings) genuinely covers the requested lesson rather than drifting into
 * a sibling lesson. Brief prerequisite/comparison mentions still pass.
 */
export function verifyOutputMatchesLesson(params: {
  content: string;
  lessonTitle: string;
  branchTitle?: string;
  subjectNameAr?: string;
  siblingLessonTitles?: string[];
}): LessonMatchVerificationResult {
  const cleanContent = (params.content || '').trim();
  const cleanTarget = (params.lessonTitle || '').trim();
  if (!cleanTarget || !cleanContent) {
    return { matches: true, reason: '' };
  }

  const targetNorm = normalizeLessonMatchText(cleanTarget);
  const targetTokens = extractLessonMatchTokens(cleanTarget);
  if (targetTokens.length === 0) {
    return { matches: true, reason: '' };
  }

  const siblings = (params.siblingLessonTitles || [])
    .map((s) => (s || '').trim())
    .filter((s) => s && normalizeLessonMatchText(s) !== targetNorm);

  const normFull = normalizeLessonMatchText(cleanContent);
  const normOpening = normalizeLessonMatchText(
    extractOpeningVerificationBlock(cleanContent)
  );

  // Build distinctive tokens per sibling vs target (excluding shared tokens like "تفكير" / "فلسفي")
  const siblingInfos = siblings
    .map((title) => {
      const sTokens = extractLessonMatchTokens(title);
      const sNorm = normalizeLessonMatchText(title);
      const shared = new Set(sTokens.filter((t) => targetTokens.includes(t)));
      const distinctSiblingTokens = sTokens.filter((t) => !shared.has(t));
      return { title, norm: sNorm, tokens: sTokens, distinctSiblingTokens, shared };
    })
    .filter((info) => info.distinctSiblingTokens.length > 0);

  const allSiblingTokenSet = new Set(
    siblingInfos.flatMap((info) => info.tokens)
  );
  const distinctTargetTokens = targetTokens.filter(
    (t) => !allSiblingTokenSet.has(t)
  );
  const activeTargetTokens =
    distinctTargetTokens.length > 0 ? distinctTargetTokens : targetTokens;

  const targetFullHits = activeTargetTokens.reduce(
    (sum, t) => sum + countTokenHitsInNormalizedText(normFull, t),
    0
  );
  const targetOpeningHits = activeTargetTokens.reduce(
    (sum, t) => sum + countTokenHitsInNormalizedText(normOpening, t),
    0
  );
  const targetPhraseInFull =
    targetNorm.length >= 4 && normFull.includes(targetNorm);
  const targetPhraseInOpening =
    targetNorm.length >= 4 && normOpening.includes(targetNorm);

  // Evaluate each sibling for drift in opening block or overall dominance
  let topSibling: { title: string; fullHits: number; openingHits: number; phraseInOpening: boolean } | null = null;
  for (const info of siblingInfos) {
    const fullHits = info.distinctSiblingTokens.reduce(
      (sum, t) => sum + countTokenHitsInNormalizedText(normFull, t),
      0
    );
    const openingHits = info.distinctSiblingTokens.reduce(
      (sum, t) => sum + countTokenHitsInNormalizedText(normOpening, t),
      0
    );
    const phraseInOpening =
      info.norm.length >= 4 && normOpening.includes(info.norm);

    if (
      !topSibling ||
      (phraseInOpening && !topSibling.phraseInOpening) ||
      fullHits > topSibling.fullHits
    ) {
      topSibling = { title: info.title, fullHits, openingHits, phraseInOpening };
    }
  }

  // 1) Opening block ("كلمة السر" / "فك الشفرة" / first 2 headings) drifted into a sibling lesson
  if (
    topSibling &&
    !targetPhraseInOpening &&
    targetOpeningHits === 0 &&
    (topSibling.phraseInOpening || topSibling.openingHits >= 1)
  ) {
    return {
      matches: false,
      conflictingLesson: topSibling.title,
      reason: `بداية الشرح («كلمة السر» / «فك الشفرة» أو العناوين الأولى) انجذبت إلى درس «${topSibling.title}» بدلاً من «${cleanTarget}».`,
    };
  }

  // 2) Full output has zero distinctive target mentions (and doesn't contain the target title)
  if (!targetPhraseInFull && targetFullHits === 0) {
    return {
      matches: false,
      ...(topSibling && topSibling.fullHits > 0
        ? { conflictingLesson: topSibling.title }
        : {}),
      reason: topSibling && topSibling.fullHits > 0
        ? `المحتوى الناتج ركّز على «${topSibling.title}» ولم يشرح درس «${cleanTarget}».`
        : `المحتوى الناتج لا يحتوي على شرح فعلي لدرس «${cleanTarget}».`,
    };
  }

  // 3) Full output is overwhelmingly dominated by a sibling lesson (>=2 hits and >2x target hits)
  if (
    topSibling &&
    topSibling.fullHits >= 2 &&
    topSibling.fullHits > targetFullHits * 2
  ) {
    return {
      matches: false,
      conflictingLesson: topSibling.title,
      reason: `المحتوى الناتج غلب عليه درس «${topSibling.title}» بدلاً من الدرس المطلوب «${cleanTarget}».`,
    };
  }

  return { matches: true, reason: '' };
}

/**
 * Builds a concise corrective instruction appended on the single retry pass
 * when the generated explanation drifted away from the requested lesson.
 */
export function buildLessonDriftCorrectionPrompt(params: {
  lessonTitle: string;
  branchTitle?: string;
  subjectNameAr: string;
  conflictingLesson?: string;
  strictArabic: boolean;
}): string {
  const cleanLesson = (params.lessonTitle || '').trim();
  const cleanBranch = (params.branchTitle || '').trim();
  const cleanConflict = (params.conflictingLesson || '').trim();

  if (params.strictArabic) {
    return [
      `تصحيح إلزامي: المحاولة السابقة خرجت عن الدرس المطلوب${cleanConflict ? ` وتكلمت عن «${cleanConflict}»` : ''}.`,
      `أعد كتابة الشرح بالكامل بحيث يدور حصرياً حول درس «${cleanLesson}»${cleanBranch ? ` ضمن فرع «${cleanBranch}»` : ''} في مادة «${params.subjectNameAr}».`,
      `يجب أن يكون قسم «## كلمة السر» وقسم «## فك الشفرة» وكل العناوين والأمثلة والأسئلة مخصصة تماماً لدرس «${cleanLesson}» وحده دون الخلط مع أي درس آخر${cleanConflict ? ` مثل «${cleanConflict}»` : ''}.`,
      `التزم بالعربية المصرية الخالصة فقط بدون أي كلمات إنجليزية أو حروف لاتينية.`,
    ].join('\n');
  }

  return [
    `Correction (Mandatory): The previous output drifted away from the requested lesson${cleanConflict ? ` toward "${cleanConflict}"` : ''}.`,
    `Regenerate the entire response so EVERY section — including "## كلمة السر" / "## Secret Keyword", "## فك الشفرة", all headings, examples, and questions — covers ONLY "${cleanLesson}"${cleanBranch ? ` under "${cleanBranch}"` : ''} in "${params.subjectNameAr}".`,
    cleanConflict
      ? `Do NOT drift into "${cleanConflict}" or turn it into the main topic.`
      : 'Do NOT drift into sibling lessons or unrelated topics.',
  ].join('\n');
}


const OUTLINE_STOP_WORDS = new Set([
  'الدرس',
  'الوحده',
  'الفصل',
  'محور',
  'قسم',
  'مقدمه',
  'تعريف',
  'مفهوم',
  'شرح',
  'انواع',
  'عوامل',
  'اهميه',
  'تطبيقات',
  'امثله',
  'العلاقه',
  'بين',
  'علي',
  'الي',
  'عن',
  'من',
  'في',
  'مع',
  'هذا',
  'هذه',
  'التي',
  'الذي',
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'part',
  'section',
  'lesson',
  'unit',
]);

function extractOutlineSectionTokens(title: string): string[] {
  const norm = normalizeSearchText(title || '');
  if (!norm) return [];
  const rawTokens = norm
    .split(/[\s\-_/:،,؛;()\[\]{}«»"']+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !OUTLINE_STOP_WORDS.has(t));
  return Array.from(new Set(rawTokens));
}

export interface OutlineCoverageCheckResult {
  needsPart2: boolean;
  uncoveredSections: string[];
  coveredCount: number;
  reason?: 'truncated' | 'missing_sections' | 'missing_closing_exceptions';
}

/**
 * Checks whether Stage 2 Part 1 covered 100% of the sequential Table of Contents sections
 * produced by Stage 1 Gemini research, or whether an automatic Part 2 continuation pass
 * is required (e.g., when a lesson has >= 4 major sections, Part 1 stopped early/truncated,
 * or any later sections from Gemini's outline were skipped).
 */
export function detectUncoveredOutlineSections(params: {
  generatedText: string;
  outlineSections: string[];
  finishReason?: string;
  truncated?: boolean;
  requireExceptionsClosing?: boolean;
}): OutlineCoverageCheckResult {
  const {
    generatedText,
    outlineSections = [],
    finishReason = '',
    truncated = false,
    requireExceptionsClosing = false,
  } = params;

  const cleanText = (generatedText || '').trim();
  const normBody = normalizeSearchText(cleanText);
  const cleanOutline = outlineSections.map((s) => (s || '').trim()).filter(Boolean);

  const uncoveredSections: string[] = [];
  let coveredCount = 0;

  for (const section of cleanOutline) {
    const normSection = normalizeSearchText(section);
    if (normSection.length >= 4 && normBody.includes(normSection)) {
      coveredCount += 1;
      continue;
    }
    const tokens = extractOutlineSectionTokens(section);
    if (tokens.length === 0) {
      coveredCount += 1;
      continue;
    }
    const matchedTokens = tokens.filter((t) => normBody.includes(t)).length;
    const threshold = tokens.length <= 2 ? 1 : Math.ceil(tokens.length * 0.5);
    if (matchedTokens >= threshold) {
      coveredCount += 1;
    } else {
      uncoveredSections.push(section);
    }
  }

  const normalizedFinish = (finishReason || '').trim().toLowerCase();
  const isTruncated =
    truncated === true ||
    normalizedFinish === 'length' ||
    normalizedFinish === 'max_tokens';

  if (isTruncated) {
    return {
      needsPart2: true,
      uncoveredSections:
        uncoveredSections.length > 0
          ? uncoveredSections
          : cleanOutline.slice(Math.max(0, Math.floor(cleanOutline.length / 2))),
      coveredCount,
      reason: 'truncated',
    };
  }

  if (uncoveredSections.length > 0) {
    return {
      needsPart2: true,
      uncoveredSections,
      coveredCount,
      reason: 'missing_sections',
    };
  }

  // For long lessons (>= 4 major sections), verify Part 1 actually reached the mandatory
  // closing exceptions section (when applicable) and didn't stop prematurely.
  if (
    requireExceptionsClosing &&
    cleanOutline.length >= 4 &&
    !normBody.includes(normalizeSearchText('الحالات الشاذة')) &&
    !normBody.includes(normalizeSearchText('الاستثناءات')) &&
    !normBody.includes('edge cases') &&
    !normBody.includes('exceptions')
  ) {
    return {
      needsPart2: true,
      uncoveredSections: cleanOutline.slice(-2),
      coveredCount,
      reason: 'missing_closing_exceptions',
    };
  }

  return {
    needsPart2: false,
    uncoveredSections: [],
    coveredCount,
  };
}

/**
 * Builds the Stage 2 Part 2 seamless continuation prompt targeting the exact uncovered sections
 * from Gemini's Table of Contents without repeating Part 1.
 */
export function buildPart2ContinuationPrompt(params: {
  lessonTitle?: string;
  uncoveredSections: string[];
  allOutlineSections: string[];
  strictArabic: boolean;
  modeId: StudyModeId;
  englishMode?: boolean;
}): string {
  const {
    lessonTitle = '',
    uncoveredSections,
    allOutlineSections,
    strictArabic,
    modeId,
    englishMode = false,
  } = params;

  const targetSections =
    uncoveredSections.length > 0
      ? uncoveredSections
      : allOutlineSections.slice(Math.max(0, Math.floor(allOutlineSections.length / 2)));

  const numberedList = targetSections
    .map((sec, idx) => `${idx + 1}. ${strictArabic ? sanitizeStrictArabicOutput(sec) || sec : sec}`)
    .join('\n');

  const lessonLabel = lessonTitle
    ? strictArabic
      ? sanitizeStrictArabicOutput(lessonTitle) || lessonTitle
      : lessonTitle
    : englishMode
      ? 'the selected lesson'
      : 'الدرس المختار';

  if (englishMode && !strictArabic) {
    return [
      `You are now in **Part 2 (Seamless Automatic Continuation)** of "${lessonLabel}".`,
      'Do NOT repeat any paragraph, intro greeting, heading, table, or page tag already written in Part 1.',
      'Continue immediately in pure, natural English with zero Arabic mixing, covering every remaining section thoroughly:',
      numberedList || 'Finish all remaining sections of the lesson thoroughly.',
      modeId === 'script'
        ? 'Keep clean, short spoken paragraphs (2–4 sentences each) separated by blank lines with concise beat cue lines ending in a colon (no markdown headings, bullets, numbers, or tables), and close with the edge cases and exceptions.'
        : 'Keep standard English terminology, accurate LaTeX formulas (`$...$` / `$$...$$`, double-escaped `\\\\frac` inside ```diagram JSON), high-contrast ```svg figures when geometric, and close with `## Edge Cases & Exceptions`.',
    ].join('\n\n');
  }

  if (strictArabic) {
    return [
      `أنت دلوقتي في **الجزء التاني (الاستكمال التلقائي المباشر)** لشرح "${lessonLabel}".`,
      'ممنوع تماماً تعيد أي فقرة أو عنوان أو مثال أو بطاقة صفحة سبق وكتبتها في الجزء الأول، وممنوع تبدأ بمقدمة ترحيبية جديدة.',
      'كمّل الشرح فوراً وبنفس العمق التفصيلي من النقطة اللي وقفت عندها بالظبط، وغطّي كل المحاور والأقسام المتبقية دي بالكامل حتى آخر صفحة في الدرس:',
      numberedList || 'استكمال باقي محاور الدرس المتأخرة بالتفصيل الكامل حتى نهاية الدرس.',
      modeId === 'script'
        ? 'التزم بتقسيم الكلام لفقرات قصيرة ومريحة (جملتين إلى أربع جمل لكل فقرة) وبينها أسطر فارغة وبسطر تمهيدي قصير ينتهي بنقطتين (:) بدون أي عناوين ماركداون أو نقاط أو جداول، وراجع دقة المصطلحات المنهجية حرفياً (مثل «القابلية للاستهواء» وليس «القابلية للاستواء»)، واختم بفقرة الحالات الشاذة والاستثناءات ثم قفلة الحلقة.'
        : 'التزم بالعامية المصرية الخالصة فقط (صفر كلمات إنجليزية أو حروف لاتينية)، ولا تكرر أي بطاقة صفحة مصدر سبق ذكرها، واختم بقسم واضح بعنوان `## الحالات الشاذة والاستثناءات الخاصة بالقاعدة`.',
    ].join('\n\n');
  }

  return [
    `أنت الآن في **الجزء الثاني (الاستكمال التلقائي المباشر)** لشرح "${lessonLabel}".`,
    'ممنوع تماماً إعادة أي فقرة أو مقدمة ترحيبية أو جدول أو وسم صفحة `[[SOURCE_PAGE:...]]` أو `[PAGE_IMAGE:...]` سبق وكتبته في الجزء الأول.',
    'أكمل الشرح فوراً وبنفس العمق المنهجي والفيزيائي/العلمي الكامل من النقطة التي توقفت عندها، وغطِّ **كل محور من المحاور المتبقية التالية بالكامل حتى آخر صفحة في الدرس**:',
    numberedList || 'استكمال جميع المحاور والأقسام المتبقية في الدرس بالتفصيل الكامل حتى النهاية.',
    modeId === 'script'
      ? 'التزم بفقرات قصيرة ومريحة (جملتين إلى أربع جمل لكل فقرة) بينها أسطر فارغة وبسطر تمهيدي قصير ينتهي بنقطتين (:) بدون أي عناوين ماركداون أو نقاط أو جداول، واختم بفقرة الحالات الشاذة والاستثناءات ثم قفلة الحلقة.'
      : 'حافظ بدقة على المصطلحات الإنجليزية/اللاتينية وسلامة علامات التساوي (`=`) والعمليات (`+`, `-`, `\\times`, `\\div`, `\\rightarrow`) داخل معادلات LaTeX (`$ ... $` / `$$ ... $$`)، واكتب أي مخطط `mermaid` بعناوين إنجليزية/لاتينية فقط داخل علامات تنصيص مزدوجة (`NodeA["Concept A"] --> NodeB["Concept B"]`)، واختم بقسم واضح بعنوان `## الحالات الشاذة والاستثناءات الخاصة بالقاعدة`.',
  ].join('\n\n');
}

export function buildQuestionBankBatchPrompts(
  userPrompt: string,
  strictArabic: boolean
): [string, string] {
  if (strictArabic) {
    return [
      `${userPrompt}\n\n${STRICT_ARABIC_SYSTEM_INSTRUCTION}\nاعمل الدفعة الأولى: 50 سؤال اختيار من متعدد بالضبط، كلهم بمستوى الصعوبة السهل بيقيسوا التذكر والفهم المباشر للدرس المحدد. لكل سؤال 4 اختيارات دقيقة وإجابة واحدة صح وتفسير مفصل بالعامية المصرية يوضح ليه الإجابة صح وليه الباقي غلط، وممنوع منعاً باتاً ونهائياً أي كلمات إنجليزية أو حروف لاتينية أو رموز أجنبية.`,
      `${userPrompt}\n\n${STRICT_ARABIC_SYSTEM_INSTRUCTION}\nاعمل الدفعة التانية (أسئلة جديدة تماماً ومختلفة): 50 سؤال اختيار من متعدد بالضبط متوزعين بالتفصيل الصارم ده:\n- 35 سؤال بمستوى الصعوبة المتوسط للتطبيق والتحليل.\n- 10 أسئلة بمستوى الصعوبة الصعب لمستويات التفكير العليا.\n- 5 أسئلة بالغة الصعوبة للمتفوقين والمستويات المطلقة (ابدأ نص التفسير بعبارة "[سؤال فائق الصعوبة]" عشان نميزها).\nلكل سؤال 4 اختيارات دقيقة وإجابة واحدة صح وتفسير مفصل بالعامية المصرية البسيطة فقط وممنوع منعاً باتاً ونهائياً أي كلمات إنجليزية أو حروف لاتينية أو رموز أجنبية.`,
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
  matchedImagesCount?: number;
  languageSchoolMode?: boolean;
}): string {
  const {
    subjectId,
    subjectNameAr,
    branchTitle,
    lessonTitle,
    activeSources,
    excerptsText,
    matchedImagesCount = 0,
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
    ? `${STRICT_ARABIC_SYSTEM_INSTRUCTION} التزم بكتابة نص كل سؤال والاختيارات الأربعة والتفسير بالعامية المصرية الواضحة فقط (ممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف أجنبية).`
    : isEngStem
      ? 'قاعدة مدارس اللغات (Language Schools): اكتب نص الأسئلة والاختيارات والمصطلحات العلمية/الرياضية/البرمجية باللغة الإنجليزية الأكاديمية، بينما اكتب حقل التفسير (explanation) بالعامية المصرية الواضحة مع الحفاظ على المصطلحات بالإنجليزية.'
      : 'اكتب الأسئلة والاختيارات بدقة، واكتب حقل التفسير (explanation) بالعامية المصرية الواضحة والمباشرة (ممنوع الفصحى).';

  const imagesNote =
    matchedImagesCount > 0
      ? strictArabic
        ? `\nمرفق كمان ${matchedImagesCount} صور من المصادر؛ افحصها واستخرج منها الأسئلة بالعامية المصرية فقط.`
        : `\nمرفق أيضاً ${matchedImagesCount} صورة من المصادر المرفوعة؛ افحصها واستند إليها عند صياغة الأسئلة.`
      : '';

  const sourceBlock =
    activeSources.length > 0
      ? strictArabic
        ? `\n\n--- مقتطفات المصادر المرجعية المفعّلة للمادة (${activeSources.length} مصدر · مستوى: ${levelSummary}) ---${imagesNote}\nحدد بدقة الجزء الخاص بدرس "${lessonTitle}"${
            branchTitle ? ` تحت فرع "${branchTitle}"` : ''
          } جوا مقتطفات المصادر والصور المرفقة دي، وابني الأسئلة العشرين على المحتوى الموجود في المصدر فقط بالعامية المصرية:\n${excerptsText}`
        : `\n\n--- مقتطفات المصادر المرجعية المفعّلة للمادة (${activeSources.length} مصدر · مستوى: ${levelSummary}) ---${imagesNote}\nLocate the exact section covering the lesson '${lessonTitle}'${
            branchTitle ? ` under branch '${branchTitle}'` : ''
          } within the provided source excerpts and attached images, and base all 20 verification questions strictly on the content found in the source:\n${excerptsText}`
      : `\n\nملاحظة: لا توجد مصادر مرفوعة مفعّلة حالياً، فاعتمد على المنهج الرسمي المصري للصف الأول الثانوي (نظام البكالوريا) لدرس "${lessonTitle}".`;

  if (strictArabic) {
    return `${STRICT_ARABIC_SYSTEM_INSTRUCTION}

أنت واضع اختبارات خبير لنظام البكالوريا المصرية (الصف الأول الثانوي).
مهمتك: اعمل اختبار تحقق إلزامي مكوّن من 20 سؤال اختيار من متعدد بالضبط لقياس إتقان الطالب للدرس المحدد قبل ما يعلّمه كمكتمل.
القواعد:
1. اعمل 20 سؤال بالضبط بالتوزيع المتدرج ده:
   - 10 أسئلة سهلة (تذكر وفهم مباشر).
   - 6 أسئلة متوسطة (تطبيق وتحليل).
   - 4 أسئلة صعبة (تفكير نقدي واستنتاج ومستويات عليا).
   مع ضبط حقل الصعوبة في البنية البرمجية على القيم المطلوبة بس، وإن كل الأسئلة تدور حصراً حوالين درس "${lessonTitle}"${
      branchTitle ? ` ضمن فرع "${branchTitle}"` : ''
    } لمادة "${subjectNameAr}".
2. لكل سؤال 4 اختيارات دقيقة وإجابة واحدة صح بس وتفسير مختصر وواضح بالعامية المصرية يوضح ليه الإجابة صح.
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
2. لكل سؤال 4 اختيارات دقيقة (options) وإجابة واحدة صحيحة فقط (correctIndex من 0 إلى 3) وشرح/تصحيح مختصر وواضح (explanation) بالعامية المصرية يوضح سبب صحة الإجابة.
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
  isStrictArabicFlag?: boolean;
  englishTrack?: EnglishTrack;
  languageSchoolMode?: boolean;
  branchTitle?: string;
  lessonTitle?: string;
  activeSources: SourceItem[];
  latestUserQuery?: string;
  researchBrief?: string;
  studentName?: string;
}): string {
  const {
    basePersona,
    subjectId = 'general',
    subjectNameAr = 'محادثة عامة في المنهج',
    isStrictArabicFlag,
    englishTrack = 'O-Level',
    languageSchoolMode = true,
    branchTitle,
    lessonTitle,
    activeSources,
    latestUserQuery,
    researchBrief,
    studentName,
  } = params;

  const isGeneral = subjectId === 'general';
  const strictArabic =
    !isGeneral && isStrictArabicSubject(subjectNameAr, subjectId, isStrictArabicFlag);
  const isEngStem =
    !isGeneral && !strictArabic && isEnglishStemSubject(subjectId as SubjectId, languageSchoolMode);

  const cleanBranch = (branchTitle || '').trim();
  const cleanLesson = (lessonTitle || '').trim();

  const teacherRoleRules = strictArabic
    ? `أنت معلم مصري خبير، صبور، مشجع، ودقيق أكاديمياً لطلبة الصف الأول الثانوي (نظام البكالوريا المصرية الجديدة).
${STRICT_ARABIC_SYSTEM_INSTRUCTION}
قواعد الحوار التفاعلي مع الطالب:
1. اتحاور مع الطالب بالعامية المصرية البسيطة والمباشرة (ممنوع الفصحى)، واشرح المفاهيم خطوة بخطوة بتدرج منطقي واضح من غير تعقيد أو قفز على الأساسيات.
2. بعد كل خطوة أو شرح، اسأل الطالب سؤال متابعة وتوجيه لطيف تتأكد بيه إنه فهم الجزئية الحالية وتشجعه يفكر ويشارك قبل ما تنقل للنقطة اللي بعدها.
3. لو الطالب غلط في إجابته أو فهمه، صحّحله بالراحة وبوضوح وبيّنله السبب من غير إحباط.
4. خلي إجاباتك مركزة ومنظمة ومناسبة للحوار المتبادل، واستشهد مباشرة بالمصادر والمقالات والصور المرفقة.`
    : `أنت معلم مصري خبير، صبور، مشجع، ودقيق أكاديمياً لطلبة الصف الأول الثانوي (نظام البكالوريا المصرية الجديدة).
قواعد الحوار التفاعلي مع الطالب:
1. تحاور مع الطالب بصبر وروح مشجعة وودودة بالعامية المصرية الواضحة، واشرح المفاهيم خطوة بخطوة بتدرج منطقي واضح من السهل إلى المتقدم دون قفز على الأساسيات.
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
    : !isGeneral && subjectId === 'programming'
      ? `\n${EGYPTIAN_ARABIC_SYSTEM_RULE}\nقاعدة اللغة لمادة البرمجة (Rule B): تحاور واشرح بالعامية المصرية الواضحة مع كتابة كل الأكواد البرمجية والكلمات المفتاحية والدوال والمصطلحات التقنية بالإنجليزية الأصلية (\`for loop\`, \`Array\`, \`API\`, \`async/await\`) داخل المحادثة وبطاقات \`\`\`diagram.`
      : !isGeneral && subjectId === 'english'
        ? `\n${EGYPTIAN_ARABIC_SYSTEM_RULE}\nمسار اللغة الإنجليزية المختار: ${englishTrack === 'A-Level' ? 'المستوى الرفيع (A-Level)' : 'المستوى العادي (O-Level)'}. راعِ هذا المستوى في الشرح والمفردات وأسئلة المتابعة، وحافظ دائماً على كتابة المفردات والجمل والقواعد بالإنجليزية الأصلية مقترنة بالشرح بالعامية المصرية في المحادثة وبطاقات \`\`\`diagram.`
        : !isGeneral && subjectId === 'german'
          ? `\n${EGYPTIAN_ARABIC_SYSTEM_RULE}\nقاعدة اللغة للغة الألمانية (Rule B): تحاور واشرح القواعد بالعامية المصرية الواضحة، وحافظ دائماً على كتابة المفردات والجمل والأدوات والقواعد النحوية بالألمانية الأصلية مقترنة بالشرح المصري في المحادثة وبطاقات \`\`\`diagram.`
          : isEngStem
            ? `\n${EGYPTIAN_ARABIC_SYSTEM_RULE}\nقاعدة مدارس اللغات للعلوم والرياضيات والتقنية (Language Schools — Scientific, Math & Coding Terms — Rule B): تحاور واشرح بالعامية المصرية الواضحة، واقرن دائماً كل مصطلح علمي أو رياضي أو برمجي بصيغته الإنجليزية ورموزه ومعادلاته (مثل: \`الضغط الجوي (Atmospheric Pressure)\`, \`الإشعاع الشمسي (Solar Radiation)\`, \`المشتقة الأولى (First Derivative)\`) داخل المحادثة وبطاقات \`\`\`diagram.`
            : `\n${EGYPTIAN_ARABIC_SYSTEM_RULE}\nقاعدة المصطلحات في المواد العلمية والتقنية واللغات (Rule B): عند شرح أي موضوع في العلوم أو الرياضيات أو البرمجة أو اللغات الأجنبية، اقرن دائماً الشرح المصري السلس بالمصطلحات العلمية والرموز والمعادلات والأكواد (\`for loop\`, \`Array\`, \`API\`, \`async/await\`) أو الجمل الأجنبية الأصلية في النص وداخل بطاقات \`\`\`diagram؛ أما في مواد (${STRICT_ARABIC_ONLY_SUBJECTS.join('، ')}) فالتزم بالعربية الخالصة بدون كلمات أجنبية.`;

  const contextHeader = isGeneral
    ? 'نطاق الجلسة الحالي: محادثة تعليمية عامة حرة (يمكن للطالب السؤال في أي مادة أو مهارة مذاكرة).'
    : `المادة المختارة: ${subjectNameAr}${cleanBranch ? ` · الفرع: ${cleanBranch}` : ''}${
        cleanLesson ? ` · الدرس: ${cleanLesson}` : ''
      }`;

  let sourcesBlock = '';
  const trimmedResearchBrief = (researchBrief || '').trim();
  if (trimmedResearchBrief) {
    const safeBrief = strictArabic
      ? sanitizeStrictArabicOutput(trimmedResearchBrief)
      : trimmedResearchBrief;
    const groundingRule = strictArabic
      ? `تم فحص جميع مصادر الطالب النشطة (${activeSources.length} مصدر) واستخراج «ملخص الحقائق المنهجية الموثقة» التالي. استند في شرحك وحوارك التفاعلي وأسئلة المتابعة مباشرة إلى هذا الملخص الموثّق بدقة تامة دون الخروج عن المنهج وبأسلوب العامية المصرية الخالصة فقط دون أي حروف أجنبية.`
      : `تم فحص جميع مصادر الطالب النشطة (${activeSources.length} مصدر — الكتب المصورة وتفريغات فيديوهات اليوتيوب والملخصات) واستخراج «ملخص الحقائق المنهجية الموثقة» التالي. استند في حوارك التفاعلي وشرحك وأسئلة المتابعة مباشرة إلى هذا الملخص الموثّق مع الاستشهاد بالصفحات وعناوين الفيديوهات الواردة فيه، والحفاظ على المصطلحات الإنجليزية ومعادلات LaTeX ($ ... $) وكتابة نصوص مخططات mermaid بالإنجليزية/اللاتينية فقط.`;

    sourcesBlock = `\n\n--- ملخص الحقائق المنهجية الموثقة (تم التحقق من جميع مصادر الطالب النشطة) ---\n${groundingRule}\n\n${safeBrief}`;
  } else if (activeSources.length > 0) {
    const lookup = extractRelevantSourceExcerpts({
      activeSources,
      lessonTitle: cleanLesson,
      branchTitle: cleanBranch,
      userQuery: latestUserQuery,
      maxTotalChars: DEFAULT_STUDY_SOURCE_MAX_CHARS,
      arabicOnlyLabels: strictArabic,
    });

    const formatLvl = (lvl: SourceLevel) =>
      strictArabic ? (lvl === 'A-Level' ? 'المستوى المتقدم' : 'المستوى العادي') : lvl;

    const levelSummary = Array.from(
      new Set(activeSources.map((s) => formatLvl(getSourceLevel(s))))
    ).join(' / ');

    const imageGroundingNote =
      lookup.matchedImages.length > 0
        ? strictArabic
          ? `\nمرفق كمان مع الرسالة ${lookup.matchedImages.length} صور من المصادر؛ بصّ فيها واستشهد بالمكتوب جواها بالعامية المصرية فقط.`
          : `\nمرفق أيضاً ${lookup.matchedImages.length} صورة من المصادر المرفوعة؛ افحصها واستشهد بمحتواها مباشرة في شرحك.`
        : '';

    const targetLabel = cleanLesson || cleanBranch;
    const groundingRule = strictArabic
      ? targetLabel
        ? `استند في شرحك وأمثلتك واقتباساتك مباشرة على مقتطفات المصادر والمقالات والصور المرفقة تحت بخصوص "${targetLabel}"، وما تخرجش عن منهج المادة.${imageGroundingNote}`
        : `استند في شرحك وإجاباتك واقتباساتك مباشرة على مقتطفات المصادر والمقالات والصور المرفقة تحت قدر الإمكان مع الالتزام التام بالمنهج.${imageGroundingNote}`
      : targetLabel
        ? `Locate and ground your step-by-step explanation and check-in questions directly in the uploaded source excerpts, scraped web articles, and attached images covering '${targetLabel}' (levels: ${levelSummary}).${imageGroundingNote}`
        : `Use the uploaded active source excerpts, scraped web articles, and attached images below (${levelSummary}) as your primary academic reference whenever relevant, quoting them directly.${imageGroundingNote}`;

    sourcesBlock = `\n\n--- المصادر المرجعية المرفوعة والنشطة (${activeSources.length} مصدر) ---\n${groundingRule}\n${lookup.excerptsText}`;
  } else if (!isGeneral) {
    sourcesBlock =
      '\n\nملاحظة: لا توجد مصادر مرفوعة مفعّلة لهذه المادة حالياً، فاعتمد على المنهج الرسمي المصري للصف الأول الثانوي بدقة تامة.';
  }

  const studentNameNote = buildStudentNamePersonalizationRule(studentName, strictArabic);
  const studentNameBlock = studentNameNote ? `\n\n${studentNameNote}` : '';

  const finalStrictReminder = strictArabic
    ? `\n\nتنبيه نهائي إلزامي: ${STRICT_ARABIC_SYSTEM_INSTRUCTION}`
    : '';

  return `${teacherRoleRules}${customPersonaNote}${studentNameBlock}

${contextHeader}${languageContextLine}${sourcesBlock}${finalStrictReminder}`;
}

const PHILOSOPHY_SUBJECT_RE = /فلسف|منطق|philosophy|logic/i;

/**
 * Deterministically repairs known exact Arabic curriculum term hallucinations/typos
 * (e.g. "القابلية للاستواء" -> "القابلية للاستهواء", and in philosophy/logic
 * "تطرف المعرفة" -> "التعصب والتطرف") without altering unrelated text.
 */
export function normalizeArabicCurriculumTypos(
  text: string,
  options?: { subjectId?: string; subjectNameAr?: string }
): string {
  if (!text || typeof text !== 'string') return '';
  let out = text
    .replace(/القابل(?:ية|يه)\s+للاستواء/g, 'القابلية للاستهواء')
    .replace(/قابل(?:ية|يه)\s+للاستواء/g, 'قابلية للاستهواء')
    .replace(
      /للاستواء\s+(الفكري|النفسي|السريع|الأعمى|الاعمى|دون\s+نقد|بدون\s+نقد|بسرعة|بسرعه)/g,
      'للاستهواء $1'
    );

  const isPhilosophy =
    options?.subjectId === 'philosophy' ||
    PHILOSOPHY_SUBJECT_RE.test(options?.subjectNameAr || '');

  if (isPhilosophy) {
    out = out
      .replace(/تطرف\s+المعرف(?:ة|ه)/g, 'التعصب والتطرف')
      .replace(/التطرف\s+المعرفي/g, 'التعصب والتطرف');
  }

  return out;
}

/**
 * Detects a concise standalone spoken-script beat/part cue line (no markdown prefix,
 * ending in a colon, e.g. "أولاً، العوامل الذاتية (اللي جواك):").
 */
export function isScriptBeatLabel(paragraph: string): boolean {
  const trimmed = (paragraph || '').trim();
  if (!trimmed || trimmed.includes('\n')) return false;
  if (trimmed.length < 3 || trimmed.length > 72) return false;
  if (!/[:：]$/.test(trimmed)) return false;
  if (!/[\u0621-\u064Aa-zA-Z]{2,}/.test(trimmed)) return false;
  // Reject multi-sentence blocks or sentences ending in ! / ؟ before colon
  const withoutTrailingColon = trimmed.slice(0, -1).trim();
  if (/[!؟?]/.test(withoutTrailingColon)) return false;
  if ((withoutTrailingColon.match(/\./g) || []).length >= 2) return false;
  return true;
}

/**
 * Breaks an overly dense wall-of-text paragraph into shorter, scannable 2-sentence
 * paragraphs separated by blank lines while leaving short paragraphs intact.
 */
function splitDenseScriptParagraph(paragraph: string): string[] {
  const trimmed = paragraph.trim();
  if (!trimmed) return [];
  if (trimmed.length < 340) return [trimmed];

  const sentenceMatches = trimmed.match(/[^.!?؟]+[.!?؟]+(?:\s+|$)|[^.!?؟]+$/g);
  if (!sentenceMatches || sentenceMatches.length < 3) {
    return [trimmed];
  }

  const sentences = sentenceMatches.map((s) => s.trim()).filter(Boolean);
  if (sentences.length < 3) return [trimmed];

  const chunks: string[] = [];
  for (let i = 0; i < sentences.length; i += 2) {
    const group = sentences.slice(i, i + 2).join(' ').trim();
    if (group) chunks.push(group);
  }
  return chunks.length > 0 ? chunks : [trimmed];
}

/**
 * Ensures spoken script output strictly avoids markdown headers, bullet lists,
 * numbered lists, or markdown tables while preserving/creating clean beat labels,
 * blank-line paragraph breaks, and accurate curriculum terminology.
 */
export function sanitizeSpokenScript(
  rawText: string,
  options?: { subjectId?: string; subjectNameAr?: string }
): string {
  const corrected = normalizeArabicCurriculumTypos(rawText || '', options);
  const lines = corrected.split(/\r?\n/);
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

    // Keep standalone spoken beat cues visually separated with blank lines
    if (isScriptBeatLabel(trimmed)) {
      if (cleanedLines.length > 0 && cleanedLines[cleanedLines.length - 1] !== '') {
        cleanedLines.push('');
      }
      cleanedLines.push(trimmed);
      cleanedLines.push('');
      continue;
    }

    // Auto-split any dense wall-of-text single line into short readable paragraphs
    const splitParts = splitDenseScriptParagraph(trimmed);
    if (splitParts.length > 1) {
      if (cleanedLines.length > 0 && cleanedLines[cleanedLines.length - 1] !== '') {
        cleanedLines.push('');
      }
      splitParts.forEach((part, idx) => {
        cleanedLines.push(part);
        if (idx < splitParts.length - 1) cleanedLines.push('');
      });
      continue;
    }

    cleanedLines.push(trimmed);
  }

  // Collapse multiple blank lines into clean paragraph breaks
  return cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Splits a structured script into natural spoken chunks for sequential Web Speech API
 * playback, stripping non-spoken bracketed stage cues like "[وقفة قصيرة]".
 */
export function splitScriptIntoSpeechChunks(scriptText: string): string[] {
  const cleaned = (scriptText || '')
    .replace(/\[(?:وقفة(?:\s+قصيرة|\s+طويلة|\s+سريعة)?|نفس|موسيقى|فاصل|تأثير[^\]]*)\]/gi, ' ')
    .replace(/\((?:وقفة(?:\s+قصيرة|\s+سريعة)?|نفس)\)/gi, ' ')
    .trim();
  if (!cleaned) return [];

  const blocks = cleaned
    .split(/\n\s*\n+/)
    .flatMap((block) =>
      block
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    );

  const chunks: string[] = [];
  for (const block of blocks) {
    const normalized = isScriptBeatLabel(block)
      ? block.replace(/[:：]$/, '')
      : block.replace(/\s+/g, ' ').trim();
    if (!normalized) continue;

    if (normalized.length <= 420) {
      chunks.push(normalized);
      continue;
    }

    const sentences =
      normalized.match(/[^.!?؟]+[.!?؟]+(?:\s+|$)|[^.!?؟]+$/g) || [normalized];
    let current = '';
    for (const s of sentences) {
      const candidate = `${current} ${s.trim()}`.trim();
      if (current && candidate.length > 420) {
        chunks.push(current);
        current = s.trim();
      } else {
        current = candidate;
      }
    }
    if (current) chunks.push(current);
  }

  return chunks;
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
  if (!Array.isArray(parsed.subjects) || parsed.subjects.length === 0) {
    throw new Error('بيانات المواد الدراسية غير مكتملة في ملف النسخة الاحتياطية.');
  }

  const defaults = createInitialState();

  const mergedSettings: AppSettings = {
    ...defaults.settings,
    ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}),
  };

  if (
    mergedSettings.customModelId &&
    ['meta-llama/llama-3.3-70b-instruct', 'google/gemini-3.8-flash', 'google/gemini-2.5-flash'].includes(
      mergedSettings.customModelId.trim().toLowerCase()
    )
  ) {
    mergedSettings.customModelId = '';
  }

  mergedSettings.customMistralApiKey =
    typeof mergedSettings.customMistralApiKey === 'string'
      ? mergedSettings.customMistralApiKey
      : '';

  if (mergedSettings.openAiPreset === 'groq') {
    mergedSettings.openAiPreset = 'openrouter';
    mergedSettings.openAiBaseUrl = OPENAI_PRESETS.openrouter.baseUrl;
  }

  if (mergedSettings.provider === 'openrouter_backend') {
    mergedSettings.modelId = OPENROUTER_BACKEND_MODELS.some(
      (m) => m.id === mergedSettings.modelId
    )
      ? mergedSettings.modelId
      : 'openrouter/free';
  } else if (mergedSettings.provider === 'gemini') {
    if (!(mergedSettings.customGeminiApiKey || '').trim()) {
      mergedSettings.provider = 'openrouter_backend';
      mergedSettings.modelId = 'openrouter/free';
      mergedSettings.customModelId = '';
    } else {
      const normalized = normalizeGeminiModelId(mergedSettings.modelId);
      mergedSettings.modelId = GEMINI_MODELS.some((m) => m.id === normalized)
        ? normalized
        : 'gemini-3.8-flash';
    }
  }

  const normalizedSources: SourceItem[] = Array.isArray(parsed.sources)
    ? parsed.sources.map((src) => {
        const validImages = Array.isArray(src.images)
          ? src.images
              .filter(
                (img) =>
                  img &&
                  typeof img === 'object' &&
                  typeof img.label === 'string' &&
                  isSafeSourceImageDataUrl(img.dataUrl)
              )
              .slice(0, 12)
              .map((img, idx) => ({
                id: typeof img.id === 'string' && img.id.trim() ? img.id : `img_${idx}`,
                label: img.label.trim().slice(0, 160) || `صورة ${idx + 1}`,
                dataUrl: img.dataUrl.trim(),
                pageNumber:
                  typeof img.pageNumber === 'number' && Number.isFinite(img.pageNumber)
                    ? img.pageNumber
                    : undefined,
              }))
          : undefined;
        return {
          ...src,
          level: src.level === 'A-Level' ? 'A-Level' : 'O-Level',
          sourceUrl:
            typeof src.sourceUrl === 'string' && isValidHttpUrl(src.sourceUrl)
              ? src.sourceUrl.trim()
              : undefined,
          images: validImages && validImages.length > 0 ? validImages : undefined,
          hasPdfBlob: Boolean(src.hasPdfBlob),
        };
      })
    : [];

  const normalizedSubjects: SubjectData[] = parsed.subjects.map((sub) => ({
    ...sub,
    branches: normalizeBranchTree(sub?.branches),
  }));

  const normalizedThemeConfig = parsed.themeConfig
    ? sanitizeThemeConfig(parsed.themeConfig, mergedSettings.theme === 'light')
    : createThemeConfigFromPreset(
        mergedSettings.theme === 'light' ? 'clean-light' : 'meridian-dark'
      );

  mergedSettings.theme = isLightColor(normalizedThemeConfig.colors.bgMain)
    ? 'light'
    : 'dark';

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
    themeConfig: normalizedThemeConfig,
  };
}
