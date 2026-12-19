import {
  OPENROUTER_DEFAULT_MODELS,
  OPENROUTER_ENDPOINT,
  STRICT_ARABIC_ONLY_SUBJECTS,
  extractOpenRouterText,
} from './openrouter.ts';

export const CURRICULUM_DISCOVERY_TIMEOUT_MS = 60_000;
export const CURRICULUM_DIRECT_FALLBACK_TIMEOUT_MS = 25_000;
export const OPENROUTER_WEB_SEARCH_TOOL = {
  type: 'openrouter:web_search' as const,
};

export type CurriculumDiscoverySource = 'web_search' | 'direct_ai' | 'preset';

export interface DiscoveredSubjectItem {
  id: string;
  nameAr: string;
  nameEn: string;
  description: string;
  branches: string[];
  isStrictArabic: boolean;
}

export interface DiscoverCurriculumResult {
  ok: boolean;
  subjects: DiscoveredSubjectItem[];
  fallbackUsed: boolean;
  source?: CurriculumDiscoverySource;
  model?: string;
  reason?: string;
  error?: string;
  statusCode?: number;
}

const STRICT_ARABIC_KEYWORD_REGEX =
  /(?:اللغ[ةه]\s*العربي[ةه]|عربي|النحو|البلاغ[ةه]|الأدب|التربي[ةه]\s*الديني[ةه]|الدين\s*الإسلامي|القرآن|التربي[ةه]\s*الإسلامي[ةه]|التوحيد|الفقه|الحديث|التاريخ|الدراسات\s*الإسلامي[ةه]|الفلسف[ةه]|المنطق|التربي[ةه]\s*الوطني[ةه]|الاجتماعيات|الدراسات\s*الاجتماعي[ةه])/i;

const KNOWN_SUBJECT_ID_RULES: Array<{ id: string; pattern: RegExp }> = [
  { id: 'arabic', pattern: /(?:اللغ[ةه]\s*العربي[ةه]|arabic\s*language|\barabic\b)/i },
  { id: 'english', pattern: /(?:اللغ[ةه]\s*الإنجليزي[ةه]|اللغ[ةه]\s*الانجليزي[ةه]|english)/i },
  { id: 'german', pattern: /(?:اللغ[ةه]\s*الألماني[ةه]|german|deutsch)/i },
  { id: 'math', pattern: /(?:الرياضيات|رياضيات|math|mathematics|algebra|calculus|geometry)/i },
  { id: 'science', pattern: /(?:العلوم\s*المتكامل[ةه]|integrated\s*science|general\s*science|^science$)/i },
  { id: 'programming', pattern: /(?:البرمج[ةه]|الذكاء\s*الاصطناعي|الحاسب|computer\s*science|programming|ict)/i },
  { id: 'religion', pattern: /(?:التربي[ةه]\s*الديني[ةه]|التربي[ةه]\s*الإسلامي[ةه]|الدراسات\s*الإسلامي[ةه]|islamic|religious)/i },
  { id: 'philosophy', pattern: /(?:الفلسف[ةه]|المنطق|philosophy|logic)/i },
  { id: 'history', pattern: /(?:التاريخ|تاريخ|history)/i },
];

export function isLikelyStrictArabicSubjectName(
  name: string,
  explicitFlag?: unknown
): boolean {
  if (explicitFlag === true) return true;
  const clean = (name || '').trim();
  if (!clean) return false;
  if (STRICT_ARABIC_ONLY_SUBJECTS.some((s) => clean.includes(s))) return true;
  // Never force foreign-language or STEM subjects into strict Arabic
  if (/(?:english|french|german|spanish|physics|chemistry|biology|math|computer|programming|coding|economics|business|accounting|psychology|sociology)/i.test(clean)) {
    return false;
  }
  return STRICT_ARABIC_KEYWORD_REGEX.test(clean);
}

function slugifySubjectId(rawName: string, fallbackIndex: number): string {
  const clean = (rawName || '').trim();
  for (const rule of KNOWN_SUBJECT_ID_RULES) {
    if (rule.pattern.test(clean)) {
      return rule.id;
    }
  }
  const asciiSlug = clean
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  if (asciiSlug.length >= 2) {
    return asciiSlug;
  }
  return `subject_${fallbackIndex + 1}`;
}

export function buildOfficialCurriculumDiscoveryMessages(params: {
  studySystem: string;
  yearOfStudy: string;
  customStudySystem?: string;
}): Array<{ role: 'system' | 'user'; content: string }> {
  const systemLabel = (params.customStudySystem || params.studySystem || '').trim();
  const gradeLabel = (params.yearOfStudy || '').trim();

  const systemPrompt = [
    'You are an official school curriculum researcher.',
    'Use the openrouter:web_search tool to search ONLY the most official education websites, ministries of education, or accredited exam boards for the requested study system and grade level (for example: moe.gov.eg, cambridgeinternational.org, qualifications.pearson.com, collegeboard.org, ibo.org, moe.gov.sa, moe.gov.ae, moe.edu.kw, edu.gov.qa, moe.gov.bh, home.moe.gov.om, or the official national ministry portal).',
    'Return ONLY a strict valid JSON array (no markdown fences, no commentary, no intro, no outro) containing the official subjects taught in that exact study system and grade level.',
    'Each element in the JSON array MUST follow this exact schema:',
    '{',
    '  "displayName": "Official subject name in the curriculum\'s native language",',
    '  "nameAr": "Arabic display name (use the native name if the curriculum is Arabic, or concise Arabic translation/original name)",',
    '  "nameEn": "English display name (or native name if English/international)",',
    '  "description": "1 concise sentence describing what is covered (in Arabic for Arabic curricula, in English for international curricula)",',
    '  "branches": ["Optional official branch/strand 1", "Optional branch/strand 2"],',
    '  "isStrictArabic": true or false',
    '}',
    'Set "isStrictArabic": true ONLY for pure Arabic-only subjects such as اللغة العربية, التاريخ, التربية الدينية, الفلسفة والمنطق (and equivalent pure Arabic/Islamic humanities subjects). Set "isStrictArabic": false for Mathematics, Science, Physics, Chemistry, Biology, Programming/CS, English, German, French, and all international/English-medium subjects.',
    'Include 4 to 16 authentic, distinct official subjects matching that exact grade level.',
  ].join('\n');

  const userPrompt = [
    `Study System: ${systemLabel}`,
    `Year of Study / Grade Level: ${gradeLabel}`,
    'Search official ministry/exam board websites for this exact system and grade level, and output ONLY the strict JSON array of official subjects.',
  ].join('\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

export function buildDirectCurriculumDiscoveryMessages(params: {
  studySystem: string;
  yearOfStudy: string;
  customStudySystem?: string;
}): Array<{ role: 'system' | 'user'; content: string }> {
  const systemLabel = (params.customStudySystem || params.studySystem || '').trim();
  const gradeLabel = (params.yearOfStudy || '').trim();

  const systemPrompt = [
    'You are an official school curriculum expert with deep knowledge of global education systems (IB, Cambridge IGCSE, Pearson Edexcel GCSE, American Diploma / AP / SAT, Saudi MOE, UAE MOE, GCC, Jordanian MOE, Egyptian Baccalaureate, Egyptian Thanaweya Amma, and national curricula worldwide).',
    'Using your built-in knowledge of the official curriculum (no web search tool needed), return ONLY a strict valid JSON array (no markdown fences, no commentary, no intro, no outro) listing the authentic official subjects taught in the requested study system and grade level.',
    'Each element MUST follow this exact JSON schema:',
    '{',
    '  "displayName": "Official subject name in the curriculum\'s native language",',
    '  "nameAr": "Arabic display name (or native name if English/international)",',
    '  "nameEn": "English display name (or native name if English/international)",',
    '  "description": "1 concise sentence describing what is covered (in Arabic for Arabic curricula, in English for international curricula)",',
    '  "branches": ["Optional official branch/strand 1", "Optional branch/strand 2"],',
    '  "isStrictArabic": true or false',
    '}',
    'Set "isStrictArabic": true ONLY for pure Arabic-only subjects (اللغة العربية, التاريخ, التربية الدينية, الفلسفة والمنطق, and equivalent pure Arabic/Islamic humanities). Set "isStrictArabic": false for Mathematics, Science, Physics, Chemistry, Biology, CS/Programming, English, German, French, and all international/English-medium subjects.',
    'Return 5 to 12 distinct official subjects.',
  ].join('\n');

  const userPrompt = [
    `Study System: ${systemLabel}`,
    `Year of Study / Grade Level: ${gradeLabel}`,
    'Output ONLY the strict JSON array of official subjects for this exact study system and grade level.',
  ].join('\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

function stripCodeFences(raw: string): string {
  const trimmed = (raw || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  return trimmed;
}

function unwrapSubjectsArray(parsed: unknown): unknown[] | null {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    for (const key of ['subjects', 'data', 'curriculum', 'courses', 'items']) {
      if (Array.isArray(obj[key])) {
        return obj[key] as unknown[];
      }
    }
  }
  return null;
}

function tryParseJsonArrayText(rawText: string): unknown[] | null {
  const candidate = stripCodeFences(rawText);
  if (!candidate) return null;

  try {
    const parsed = JSON.parse(candidate);
    const unwrapped = unwrapSubjectsArray(parsed);
    if (unwrapped) return unwrapped;
  } catch {
    // Try extracting the outermost JSON array or object slice
  }

  const firstBracket = candidate.indexOf('[');
  const lastBracket = candidate.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    try {
      const slice = candidate.slice(firstBracket, lastBracket + 1);
      const parsed = JSON.parse(slice);
      const unwrapped = unwrapSubjectsArray(parsed);
      if (unwrapped) return unwrapped;
    } catch {
      // Fall through to object extraction
    }
  }

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const slice = candidate.slice(firstBrace, lastBrace + 1);
      const parsed = JSON.parse(slice);
      const unwrapped = unwrapSubjectsArray(parsed);
      if (unwrapped) return unwrapped;
    } catch {
      return null;
    }
  }

  return null;
}

export function parseDiscoveredSubjectsJson(rawText: string): DiscoveredSubjectItem[] {
  const rawArray = tryParseJsonArrayText(rawText);
  if (!rawArray || rawArray.length === 0) {
    return [];
  }

  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const out: DiscoveredSubjectItem[] = [];

  for (let i = 0; i < rawArray.length && out.length < 18; i += 1) {
    const entry = rawArray[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as {
      id?: unknown;
      displayName?: unknown;
      name?: unknown;
      nameAr?: unknown;
      nameEn?: unknown;
      officialName?: unknown;
      description?: unknown;
      branches?: unknown;
      isStrictArabic?: unknown;
      arabicOnly?: unknown;
    };

    const nativeDisplay = [
      obj.displayName,
      obj.officialName,
      obj.name,
      obj.nameAr,
      obj.nameEn,
    ]
      .find((v): v is string => typeof v === 'string' && v.trim().length > 0)
      ?.trim()
      .slice(0, 90);

    if (!nativeDisplay) continue;

    const rawNameAr =
      typeof obj.nameAr === 'string' && obj.nameAr.trim()
        ? obj.nameAr.trim().slice(0, 90)
        : nativeDisplay;
    const rawNameEn =
      typeof obj.nameEn === 'string' && obj.nameEn.trim()
        ? obj.nameEn.trim().slice(0, 90)
        : nativeDisplay;

    // Preserve native display name as the primary label so Arabic curricula show Arabic
    // and English/international curricula show their official English/native name.
    const isNativeArabic = /[\u0600-\u06FF]/.test(nativeDisplay);
    const nameAr = isNativeArabic ? nativeDisplay : rawNameAr || nativeDisplay;
    const nameEn = !isNativeArabic ? nativeDisplay : rawNameEn || nativeDisplay;

    const nameKey = nativeDisplay.toLowerCase();
    if (seenNames.has(nameKey)) continue;
    seenNames.add(nameKey);

    const rawIdHint =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 40)
        : '';
    let id =
      rawIdHint ||
      slugifySubjectId(`${nameEn} ${nameAr}`, out.length);
    if (!id || seenIds.has(id)) {
      let suffix = 2;
      while (seenIds.has(`${id || 'subject'}_${suffix}`)) {
        suffix += 1;
      }
      id = `${id || 'subject'}_${suffix}`;
    }
    seenIds.add(id);

    const description =
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim().slice(0, 220)
        : isNativeArabic
          ? `مقرر رسمي في منهج ${nameAr}`
          : `Official curriculum subject: ${nameEn}`;

    const branches = Array.isArray(obj.branches)
      ? Array.from(
          new Set(
            obj.branches
              .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
              .map((b) => b.trim().slice(0, 80))
          )
        ).slice(0, 10)
      : [];

    const explicitArabicFlag =
      typeof obj.isStrictArabic === 'boolean'
        ? obj.isStrictArabic
        : typeof obj.arabicOnly === 'boolean'
          ? obj.arabicOnly
          : undefined;
    const isStrictArabic = isLikelyStrictArabicSubjectName(
      `${nameAr} ${nameEn}`,
      explicitArabicFlag
    );

    out.push({
      id,
      nameAr,
      nameEn,
      description,
      branches,
      isStrictArabic,
    });
  }

  return out;
}

export const MIN_DISCOVERED_SUBJECTS = 3;

const EGYPTIAN_DEFAULT_CORE_IDS = new Set([
  'arabic',
  'religion',
  'philosophy',
  'history',
  'science',
]);

export function validateDiscoveredSubjectsMatchSystem(
  subjects: DiscoveredSubjectItem[],
  studySystem: string,
  customStudySystem = ''
): { ok: boolean; reason?: string } {
  if (!Array.isArray(subjects) || subjects.length < MIN_DISCOVERED_SUBJECTS) {
    return { ok: false, reason: 'too_few_subjects' };
  }

  const combinedSystem = `${studySystem} ${customStudySystem}`.toLowerCase();
  const isInternationalNonArabicSystem =
    /(?:igcse|gcse|cambridge|edexcel|pearson|american|sat\b|\bap\b|collegeboard|\bib\b|international baccalaureate|british|french\s+bac|german\s+abitur)/i.test(
      combinedSystem
    );

  if (isInternationalNonArabicSystem) {
    const egyptianOnlyMatches = subjects.filter(
      (s) =>
        EGYPTIAN_DEFAULT_CORE_IDS.has(s.id) ||
        /البكالوريا المصرية|الثانوية العامة المصرية|التربية الدينية الإسلامية|العلوم المتكاملة/i.test(
          `${s.nameAr} ${s.description}`
        )
    );
    const hasInternationalEnglishName = subjects.some((s) =>
      /[A-Za-z]{3,}/.test(s.nameEn || '')
    );
    if (
      egyptianOnlyMatches.length >= Math.ceil(subjects.length * 0.6) &&
      subjects.every((s) => s.isStrictArabic || /[\u0600-\u06FF]/.test(s.nameAr))
    ) {
      const pureArabicNativeCount = subjects.filter(
        (s) => /[\u0600-\u06FF]/.test(s.nameAr) && !/[A-Za-z]{3,}/.test(s.nameAr)
      ).length;
      if (pureArabicNativeCount >= Math.ceil(subjects.length * 0.7) && !hasInternationalEnglishName) {
        return { ok: false, reason: 'system_mismatch' };
      }
      if (
        subjects.some((s) =>
          /البكالوريا المصرية|الثانوية العامة المصرية|العلوم المتكاملة/i.test(
            `${s.nameAr} ${s.nameEn} ${s.description}`
          )
        )
      ) {
        return { ok: false, reason: 'system_mismatch' };
      }
    }
  }

  return { ok: true };
}

function extractOpenRouterErrorDetail(raw: unknown): string {
  if (!raw) return '';
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { message?: unknown; code?: unknown } | string;
        message?: unknown;
      };
      return extractOpenRouterErrorDetail(parsed);
    } catch {
      return trimmed.slice(0, 200);
    }
  }
  if (typeof raw === 'object') {
    const obj = raw as {
      error?: { message?: unknown; code?: unknown } | string;
      message?: unknown;
    };
    if (typeof obj.error === 'string' && obj.error.trim()) {
      return obj.error.trim().slice(0, 200);
    }
    if (obj.error && typeof obj.error === 'object' && typeof obj.error.message === 'string') {
      return obj.error.message.trim().slice(0, 200);
    }
    if (typeof obj.message === 'string' && obj.message.trim()) {
      return obj.message.trim().slice(0, 200);
    }
  }
  return '';
}

function resolveCurriculumDiscoveryModel(preferredModel: unknown): string {
  if (typeof preferredModel === 'string') {
    const clean = preferredModel.trim();
    if (clean && clean.includes('/') && !clean.startsWith('gemini-') && !clean.startsWith('ollama')) {
      return clean.slice(0, 120);
    }
  }
  return OPENROUTER_DEFAULT_MODELS[0];
}

export function getBuiltInOfficialCurriculumPreset(
  studySystem: string,
  yearOfStudy: string,
  customStudySystem = ''
): DiscoveredSubjectItem[] {
  const combined = `${studySystem} ${customStudySystem}`.toLowerCase();
  const isUpperSecondary = /grade\s*(11|12)|year\s*(12|13)|dp1|dp2|a-level|as\b|الثاني الثانوي|الثالث الثانوي/i.test(
    yearOfStudy
  );

  // 1) International Baccalaureate (IB)
  if (/(?:\bib\b|international baccalaureate|البكالوريا الدولية)/i.test(combined)) {
    return [
      {
        id: 'ib_lang_lit',
        nameAr: isUpperSecondary ? 'Studies in Language & Literature (Group 1)' : 'Language & Literature (MYP)',
        nameEn: isUpperSecondary ? 'Studies in Language & Literature (Group 1)' : 'Language & Literature (MYP)',
        description: isUpperSecondary
          ? 'IB Diploma Group 1: critical reading, literary analysis, and academic writing.'
          : 'MYP Language & Literature: textual analysis, writing, and communication.',
        branches: ['Literary Analysis', 'Non-Literary Texts', 'Academic Writing'],
        isStrictArabic: false,
      },
      {
        id: 'ib_lang_acq',
        nameAr: isUpperSecondary ? 'Language Acquisition (Group 2)' : 'Language Acquisition (MYP)',
        nameEn: isUpperSecondary ? 'Language Acquisition (Group 2)' : 'Language Acquisition (MYP)',
        description: 'Second language proficiency, comprehension, and intercultural communication.',
        branches: ['Reading & Listening', 'Writing & Speaking'],
        isStrictArabic: false,
      },
      {
        id: 'ib_individuals_societies',
        nameAr: isUpperSecondary ? 'Individuals & Societies (Group 3)' : 'Individuals & Societies (MYP)',
        nameEn: isUpperSecondary ? 'Individuals & Societies (Group 3)' : 'Individuals & Societies (MYP)',
        description: 'History, Economics, Geography, Business Management, and Global Politics.',
        branches: ['History', 'Economics', 'Geography'],
        isStrictArabic: false,
      },
      {
        id: 'ib_sciences',
        nameAr: isUpperSecondary ? 'Experimental Sciences (Group 4)' : 'Sciences (MYP)',
        nameEn: isUpperSecondary ? 'Experimental Sciences (Group 4)' : 'Sciences (MYP)',
        description: 'Biology, Chemistry, Physics, Environmental Systems, and Computer Science.',
        branches: ['Physics', 'Chemistry', 'Biology'],
        isStrictArabic: false,
      },
      {
        id: 'ib_math',
        nameAr: isUpperSecondary ? 'Mathematics: AA / AI (Group 5)' : 'Mathematics (MYP)',
        nameEn: isUpperSecondary ? 'Mathematics: AA / AI (Group 5)' : 'Mathematics (MYP)',
        description: isUpperSecondary
          ? 'Analysis & Approaches (AA) and Applications & Interpretation (AI).'
          : 'Number, Algebra, Geometry, Trigonometry, and Statistics.',
        branches: ['Algebra', 'Functions', 'Calculus & Statistics'],
        isStrictArabic: false,
      },
      {
        id: 'ib_arts',
        nameAr: isUpperSecondary ? 'The Arts (Group 6)' : 'Arts & Design (MYP)',
        nameEn: isUpperSecondary ? 'The Arts (Group 6)' : 'Arts & Design (MYP)',
        description: 'Visual Arts, Music, Theatre, Film, or an elective from Groups 1–4.',
        branches: ['Visual Arts', 'Design Thinking'],
        isStrictArabic: false,
      },
      ...(isUpperSecondary
        ? [
            {
              id: 'ib_tok',
              nameAr: 'Theory of Knowledge (TOK)',
              nameEn: 'Theory of Knowledge (TOK)',
              description: 'IB Core: nature of knowledge, critical inquiry, exhibition, and TOK essay.',
              branches: ['Knowledge Questions', 'TOK Exhibition', 'TOK Essay'],
              isStrictArabic: false,
            },
            {
              id: 'ib_ee_cas',
              nameAr: 'Extended Essay (EE) & CAS',
              nameEn: 'Extended Essay (EE) & CAS',
              description: 'Independent 4,000-word research essay and Creativity, Activity, Service.',
              branches: ['Research Methodology', 'CAS Reflections'],
              isStrictArabic: false,
            },
          ]
        : []),
    ];
  }

  // 2) IG / GCSE (Cambridge / Edexcel)
  if (/(?:igcse|gcse|cambridge|edexcel|pearson|british|oxford)/i.test(combined)) {
    return [
      {
        id: 'math',
        nameAr: 'Mathematics (Extended / Core)',
        nameEn: 'Mathematics',
        description: 'Number, Algebra, Geometry, Trigonometry, Probability, and Statistics.',
        branches: ['Algebra & Graphs', 'Geometry & Trigonometry', 'Statistics & Probability'],
        isStrictArabic: false,
      },
      {
        id: 'english',
        nameAr: 'English Language',
        nameEn: 'English Language',
        description: 'Reading comprehension, summary, directed writing, and composition.',
        branches: ['Reading', 'Writing & Grammar'],
        isStrictArabic: false,
      },
      {
        id: 'physics',
        nameAr: 'Physics',
        nameEn: 'Physics',
        description: 'Motion, forces, energy, waves, electricity, magnetism, and nuclear physics.',
        branches: ['Mechanics', 'Waves & Optics', 'Electricity & Magnetism'],
        isStrictArabic: false,
      },
      {
        id: 'chemistry',
        nameAr: 'Chemistry',
        nameEn: 'Chemistry',
        description: 'Atomic structure, bonding, stoichiometry, reactions, and organic chemistry.',
        branches: ['Physical Chemistry', 'Inorganic Chemistry', 'Organic Chemistry'],
        isStrictArabic: false,
      },
      {
        id: 'biology',
        nameAr: 'Biology',
        nameEn: 'Biology',
        description: 'Cells, human physiology, genetics, ecology, and plant biology.',
        branches: ['Cell Biology', 'Human Physiology', 'Genetics & Ecology'],
        isStrictArabic: false,
      },
      {
        id: 'programming',
        nameAr: 'Computer Science / ICT',
        nameEn: 'Computer Science / ICT',
        description: 'Data representation, algorithms, programming, networks, and hardware.',
        branches: ['Algorithms & Programming', 'Computer Systems'],
        isStrictArabic: false,
      },
      {
        id: 'economics',
        nameAr: 'Economics / Business Studies',
        nameEn: 'Economics / Business Studies',
        description: 'Microeconomics, macroeconomics, markets, finance, and enterprise.',
        branches: ['Microeconomics', 'Macroeconomics'],
        isStrictArabic: false,
      },
      {
        id: 'history_ig',
        nameAr: 'History / Geography',
        nameEn: 'History / Geography',
        description: 'Modern world history, source analysis, physical and human geography.',
        branches: ['Modern World History', 'Physical & Human Geography'],
        isStrictArabic: false,
      },
    ];
  }

  // 3) American Diploma (SAT / AP / High School)
  if (/(?:american|sat\b|\bap\b|collegeboard|us diploma|الدبلومة الأمريكية)/i.test(combined)) {
    return [
      {
        id: 'english',
        nameAr: 'English Language Arts (ELA)',
        nameEn: 'English Language Arts',
        description: 'Literature, rhetoric, analytical essays, grammar, and reading comprehension.',
        branches: ['Literature', 'Rhetoric & Composition'],
        isStrictArabic: false,
      },
      {
        id: 'math',
        nameAr: isUpperSecondary ? 'Pre-Calculus / Calculus / Algebra II' : 'Algebra & Geometry',
        nameEn: isUpperSecondary ? 'Pre-Calculus / Calculus / Algebra II' : 'Algebra & Geometry',
        description: 'Functions, equations, proofs, trigonometry, data analysis, and calculus.',
        branches: ['Algebra', 'Geometry', 'Functions & Calculus'],
        isStrictArabic: false,
      },
      {
        id: 'biology',
        nameAr: 'Biology',
        nameEn: 'Biology',
        description: 'Cellular processes, genetics, evolution, anatomy, and ecosystems.',
        branches: ['Molecular Biology', 'Genetics', 'Ecology'],
        isStrictArabic: false,
      },
      {
        id: 'chemistry',
        nameAr: 'Chemistry',
        nameEn: 'Chemistry',
        description: 'Matter, chemical reactions, stoichiometry, thermodynamics, and equilibrium.',
        branches: ['General Chemistry', 'Stoichiometry & Equilibrium'],
        isStrictArabic: false,
      },
      {
        id: 'physics',
        nameAr: 'Physics',
        nameEn: 'Physics',
        description: 'Kinematics, dynamics, energy, waves, circuits, and electromagnetism.',
        branches: ['Mechanics', 'Electricity & Waves'],
        isStrictArabic: false,
      },
      {
        id: 'social_studies_us',
        nameAr: 'World & US History / Economics',
        nameEn: 'World & US History / Economics',
        description: 'Historical inquiry, civics, government, and economic principles.',
        branches: ['World History', 'US History & Civics'],
        isStrictArabic: false,
      },
      {
        id: 'programming',
        nameAr: 'Computer Science (AP CSP / CSA)',
        nameEn: 'Computer Science',
        description: 'Programming fundamentals, data structures, algorithms, and computing systems.',
        branches: ['Programming', 'Algorithms & Data'],
        isStrictArabic: false,
      },
    ];
  }

  // 4) Saudi National Curriculum
  if (/(?:saudi|moe\.gov\.sa|السعود)/i.test(combined)) {
    return [
      {
        id: 'arabic',
        nameAr: 'اللغة العربية (الكفايات اللغوية)',
        nameEn: 'Arabic Language',
        description: 'الكفاية النحوية والإملائية والقرائية والتواصل الشفهي والكتابي.',
        branches: ['الكفاية النحوية', 'الكفاية الإملائية', 'الكفاية القرائية'],
        isStrictArabic: true,
      },
      {
        id: 'religion',
        nameAr: 'الدراسات الإسلامية',
        nameEn: 'Islamic Studies',
        description: 'التوحيد والتفسير والحديث والفقه والقيم الإسلامية.',
        branches: ['التوحيد', 'التفسير والحديث', 'الفقه'],
        isStrictArabic: true,
      },
      {
        id: 'math',
        nameAr: 'الرياضيات',
        nameEn: 'Mathematics',
        description: 'الجبر والهندسة وحساب المثلثات والدوال والاحتمالات.',
        branches: ['الجبر والدوال', 'الهندسة', 'الاحتمالات والإحصاء'],
        isStrictArabic: false,
      },
      {
        id: 'science',
        nameAr: 'العلوم (الفيزياء / الكيمياء / الأحياء)',
        nameEn: 'Sciences',
        description: 'المفاهيم العلمية والتجارب المعملية في الفيزياء والكيمياء والأحياء.',
        branches: ['الفيزياء', 'الكيمياء', 'الأحياء'],
        isStrictArabic: false,
      },
      {
        id: 'english',
        nameAr: 'اللغة الإنجليزية',
        nameEn: 'English Language',
        description: 'مهارات القراءة والاستماع والقواعد والكتابة باللغة الإنجليزية.',
        branches: ['Reading & Vocabulary', 'Grammar & Writing'],
        isStrictArabic: false,
      },
      {
        id: 'history',
        nameAr: 'الدراسات الاجتماعية والتاريخ',
        nameEn: 'Social Studies & History',
        description: 'التاريخ الإسلامي والوطني والجغرافيا والحضارات.',
        branches: ['التاريخ', 'الجغرافيا'],
        isStrictArabic: true,
      },
      {
        id: 'programming',
        nameAr: 'المهارات الرقمية / علم البيانات',
        nameEn: 'Digital Skills',
        description: 'البرمجة وقواعد البيانات والأمن السيبراني والتقنية الحديثة.',
        branches: ['البرمجة', 'الشبكات والبيانات'],
        isStrictArabic: false,
      },
    ];
  }

  // 5) UAE / GCC National Curricula
  if (/(?:uae|moe\.gov\.ae|الإمارات|gcc|gulf|الخليج|kuwait|qatar|bahrain|oman)/i.test(combined)) {
    return [
      {
        id: 'arabic',
        nameAr: 'اللغة العربية',
        nameEn: 'Arabic Language',
        description: 'النحو والبلاغة والأدب والنصوص ومهارات القراءة والكتابة.',
        branches: ['النحو', 'البلاغة والأدب', 'النصوص'],
        isStrictArabic: true,
      },
      {
        id: 'religion',
        nameAr: 'التربية الإسلامية',
        nameEn: 'Islamic Education',
        description: 'القرآن الكريم والحديث الشريف والعقيدة والفقه والسيرة.',
        branches: ['القرآن والحديث', 'العقيدة والفقه'],
        isStrictArabic: true,
      },
      {
        id: 'english',
        nameAr: 'اللغة الإنجليزية',
        nameEn: 'English Language',
        description: 'Academic reading, listening, speaking, grammar, and writing.',
        branches: ['Reading', 'Writing & Grammar'],
        isStrictArabic: false,
      },
      {
        id: 'math',
        nameAr: 'الرياضيات',
        nameEn: 'Mathematics',
        description: 'الجبر والهندسة والدوال وحساب المثلثات والإحصاء.',
        branches: ['الجبر', 'الهندسة', 'الإحصاء'],
        isStrictArabic: false,
      },
      {
        id: 'science',
        nameAr: 'العلوم (الفيزياء / الكيمياء / الأحياء)',
        nameEn: 'Sciences',
        description: 'المفاهيم والتطبيقات العلمية في الفيزياء والكيمياء والأحياء.',
        branches: ['الفيزياء', 'الكيمياء', 'الأحياء'],
        isStrictArabic: false,
      },
      {
        id: 'history',
        nameAr: 'الدراسات الاجتماعية والتاريخ',
        nameEn: 'Social Studies & History',
        description: 'التاريخ والجغرافيا والتربية الوطنية.',
        branches: ['التاريخ', 'الجغرافيا'],
        isStrictArabic: true,
      },
      {
        id: 'programming',
        nameAr: 'علوم الحاسب / التصميم والتقنية',
        nameEn: 'Computer Science',
        description: 'أساسيات البرمجة والذكاء الاصطناعي والمهارات الرقمية.',
        branches: ['البرمجة', 'التقنية والبيانات'],
        isStrictArabic: false,
      },
    ];
  }

  // 6) Jordanian Curriculum
  if (/(?:jordan|moe\.gov\.jo|الأردن)/i.test(combined)) {
    return [
      {
        id: 'arabic',
        nameAr: 'اللغة العربية',
        nameEn: 'Arabic Language',
        description: 'النحو والصرف والبلاغة والعروض والأدب ومهارات الاتصال.',
        branches: ['القواعد', 'البلاغة والأدب'],
        isStrictArabic: true,
      },
      {
        id: 'religion',
        nameAr: 'التربية الإسلامية',
        nameEn: 'Islamic Education',
        description: 'القرآن الكريم والحديث والعقيدة والفقه والأخلاق.',
        branches: ['القرآن والحديث', 'الفقه والعقيدة'],
        isStrictArabic: true,
      },
      {
        id: 'english',
        nameAr: 'اللغة الإنجليزية',
        nameEn: 'English Language',
        description: 'Reading comprehension, grammar, vocabulary, and writing.',
        branches: ['Reading', 'Writing & Grammar'],
        isStrictArabic: false,
      },
      {
        id: 'math',
        nameAr: 'الرياضيات',
        nameEn: 'Mathematics',
        description: 'الجبر والاقترانات والهندسة والتفاضل والتكامل والإحصاء.',
        branches: ['الجبر', 'الهندسة', 'التفاضل والإحصاء'],
        isStrictArabic: false,
      },
      {
        id: 'science',
        nameAr: 'العلوم (الفيزياء / الكيمياء / الأحياء)',
        nameEn: 'Sciences',
        description: 'الفيزياء والكيمياء وعلوم الحياة والأرض.',
        branches: ['الفيزياء', 'الكيمياء', 'الأحياء'],
        isStrictArabic: false,
      },
      {
        id: 'history',
        nameAr: 'التاريخ والجغرافيا',
        nameEn: 'History & Geography',
        description: 'تاريخ الأردن والحضارة العربية والإسلامية والجغرافيا.',
        branches: ['التاريخ', 'الجغرافيا'],
        isStrictArabic: true,
      },
      {
        id: 'programming',
        nameAr: 'علوم الحاسوب',
        nameEn: 'Computer Science',
        description: 'الأنظمة العددية والخوارزميات والبرمجة وأمن المعلومات.',
        branches: ['الخوارزميات والبرمجة', 'الشبكات'],
        isStrictArabic: false,
      },
    ];
  }

  // 7) Egyptian Baccalaureate / Egyptian National Curriculum
  if (
    /(?:egypt|baccalaureate|thanaweya|moe\.gov\.eg|البكالوريا المصرية|الثانوية العامة|المنهج المصري)/i.test(
      combined
    )
  ) {
    return [
      {
        id: 'arabic',
        nameAr: 'اللغة العربية',
        nameEn: 'Arabic Language',
        description: 'النحو والبلاغة والأدب والنصوص والقراءة المتحررة والتعبير.',
        branches: ['النحو', 'البلاغة', 'الأدب', 'النصوص'],
        isStrictArabic: true,
      },
      {
        id: 'english',
        nameAr: 'اللغة الإنجليزية',
        nameEn: 'English Language',
        description: 'Grammar, vocabulary, reading comprehension, translation, and essay writing.',
        branches: ['Grammar', 'Reading & Translation', 'Writing'],
        isStrictArabic: false,
      },
      {
        id: 'german',
        nameAr: 'اللغة الألمانية',
        nameEn: 'German Language',
        description: 'المفردات والقواعد والقراءة والكتابة والتواصل باللغة الألمانية.',
        branches: ['Grammatik', 'Wortschatz & Lesen'],
        isStrictArabic: false,
      },
      {
        id: 'math',
        nameAr: 'الرياضيات',
        nameEn: 'Mathematics',
        description: 'الجبر وحساب المثلثات والهندسة التحليلية والمستوية.',
        branches: ['الجبر', 'حساب المثلثات', 'الهندسة'],
        isStrictArabic: false,
      },
      {
        id: 'science',
        nameAr: 'العلوم المتكاملة',
        nameEn: 'Integrated Science',
        description: 'التكامل بين الفيزياء والكيمياء والأحياء وعلوم الأرض والبيئة.',
        branches: ['الأنظمة البيئية', 'الكيمياء والفيزياء'],
        isStrictArabic: false,
      },
      {
        id: 'programming',
        nameAr: 'البرمجة والذكاء الاصطناعي',
        nameEn: 'Programming & AI',
        description: 'التفكير الخوارزمي وأساسيات البرمجة وتطبيقات الذكاء الاصطناعي.',
        branches: ['الخوارزميات', 'أساسيات البرمجة'],
        isStrictArabic: false,
      },
      {
        id: 'religion',
        nameAr: 'التربية الدينية',
        nameEn: 'Religious Education',
        description: 'القرآن الكريم والحديث والعقيدة والأخلاق والسيرة.',
        branches: ['القرآن والحديث', 'العقيدة والسيرة'],
        isStrictArabic: true,
      },
      {
        id: 'philosophy',
        nameAr: 'الفلسفة والمنطق',
        nameEn: 'Philosophy & Logic',
        description: 'مبادئ التفكير الفلسفي وأسس التفكير المنطقي والاستدلال.',
        branches: ['الفلسفة', 'المنطق'],
        isStrictArabic: true,
      },
      {
        id: 'history',
        nameAr: 'التاريخ',
        nameEn: 'History',
        description: 'دراسة الحضارة المصرية القديمة وحضارات العالم القديم والحديث.',
        branches: ['تاريخ مصر', 'تاريخ الحضارات'],
        isStrictArabic: true,
      },
    ];
  }

  return [];
}

async function executeOpenRouterDiscoveryCall(params: {
  apiKey: string;
  model: string;
  messages: Array<{ role: 'system' | 'user'; content: string }>;
  useWebSearchTool: boolean;
  referer: string;
  studySystem: string;
  customStudySystem: string;
  yearOfStudy: string;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}): Promise<DiscoverCurriculumResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);
  const label = params.useWebSearchTool ? 'web_search' : 'direct_ai';

  const payload: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    temperature: 0.1,
    max_tokens: 2048,
  };
  if (params.useWebSearchTool) {
    payload.tools = [OPENROUTER_WEB_SEARCH_TOOL];
  }

  try {
    const resp = await params.fetchImpl(OPENROUTER_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
        'HTTP-Referer': params.referer,
        'X-Title': 'MERIDIAN Smart Study Hub',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      const detail = extractOpenRouterErrorDetail(errBody);
      console.warn(`[curriculumDiscovery:${label}] OpenRouter HTTP error:`, {
        status: resp.status,
        model: params.model,
        studySystem: params.studySystem,
        yearOfStudy: params.yearOfStudy,
        detail,
        bodyPreview: errBody.slice(0, 500),
      });
      return {
        ok: false,
        subjects: [],
        fallbackUsed: true,
        statusCode: resp.status,
        reason: `http_${resp.status}`,
        error: `فشل الاتصال بـ OpenRouter (HTTP ${resp.status}${detail ? ` — ${detail}` : ''}).`,
      };
    }

    const data = (await resp.json().catch(() => null)) as {
      model?: unknown;
      error?: { message?: unknown; code?: unknown } | string;
      choices?: Array<{ finish_reason?: unknown; message?: unknown }>;
      [key: string]: unknown;
    } | null;

    if (data?.error) {
      const detail = extractOpenRouterErrorDetail(data);
      console.warn(`[curriculumDiscovery:${label}] OpenRouter payload error:`, {
        model: params.model,
        studySystem: params.studySystem,
        yearOfStudy: params.yearOfStudy,
        detail,
      });
      return {
        ok: false,
        subjects: [],
        fallbackUsed: true,
        reason: 'openrouter_error',
        error: `أعاد OpenRouter خطأ أثناء البحث (${detail || 'خطأ في النموذج أو أداة البحث'}).`,
      };
    }

    const rawText = extractOpenRouterText(data);
    console.log(`[curriculumDiscovery:${label}] OpenRouter response:`, {
      studySystem: params.studySystem,
      customStudySystem: params.customStudySystem || undefined,
      yearOfStudy: params.yearOfStudy,
      model: typeof data?.model === 'string' ? data.model : params.model,
      finishReason: data?.choices?.[0]?.finish_reason,
      rawText,
    });

    const parsedSubjects = parseDiscoveredSubjectsJson(rawText);
    console.log(`[curriculumDiscovery:${label}] Parsed subjects JSON:`, parsedSubjects);

    if (parsedSubjects.length === 0) {
      return {
        ok: false,
        subjects: [],
        fallbackUsed: true,
        reason: 'invalid_json',
        error: `أعاد البحث نتيجة فارغة أو غير صالحة لنظام «${params.customStudySystem || params.studySystem}» (invalid_json).`,
      };
    }

    const matchCheck = validateDiscoveredSubjectsMatchSystem(
      parsedSubjects,
      params.studySystem,
      params.customStudySystem
    );
    if (!matchCheck.ok) {
      console.warn(`[curriculumDiscovery:${label}] Validation failed:`, {
        reason: matchCheck.reason,
        studySystem: params.studySystem,
        yearOfStudy: params.yearOfStudy,
        count: parsedSubjects.length,
      });
      return {
        ok: false,
        subjects: [],
        fallbackUsed: true,
        reason: matchCheck.reason || 'system_mismatch',
        error: `المواد المسترجعة لم تطابق «${params.customStudySystem || params.studySystem} (${params.yearOfStudy})» (${matchCheck.reason || 'system_mismatch'}).`,
      };
    }

    return {
      ok: true,
      subjects: parsedSubjects,
      fallbackUsed: !params.useWebSearchTool,
      source: params.useWebSearchTool ? 'web_search' : 'direct_ai',
      model: typeof data?.model === 'string' ? data.model : params.model,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[curriculumDiscovery:${label}] Request failed:`, {
      reason: isAbort ? 'timeout' : 'network_error',
      model: params.model,
      studySystem: params.studySystem,
      yearOfStudy: params.yearOfStudy,
      message,
    });
    return {
      ok: false,
      subjects: [],
      fallbackUsed: true,
      reason: isAbort ? 'timeout' : 'network_error',
      error: isAbort
        ? `انتهت مهلة البحث عن مواد «${params.customStudySystem || params.studySystem}» (${Math.round(params.timeoutMs / 1000)} ثانية).`
        : `تعذر الاتصال بخدمة البحث عن المواد (${message || 'network_error'}).`,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverOfficialCurriculumSubjects(params: {
  apiKey: string | undefined;
  studySystem: unknown;
  yearOfStudy: unknown;
  customStudySystem?: unknown;
  preferredModel?: unknown;
  appUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  directTimeoutMs?: number;
}): Promise<DiscoverCurriculumResult> {
  const studySystem =
    typeof params.studySystem === 'string' ? params.studySystem.trim().slice(0, 140) : '';
  const customStudySystem =
    typeof params.customStudySystem === 'string'
      ? params.customStudySystem.trim().slice(0, 140)
      : '';
  const yearOfStudy =
    typeof params.yearOfStudy === 'string' ? params.yearOfStudy.trim().slice(0, 140) : '';

  if ((!studySystem && !customStudySystem) || !yearOfStudy) {
    return {
      ok: false,
      subjects: [],
      fallbackUsed: true,
      reason: 'invalid_input',
      error: 'يرجى تحديد النظام الدراسي والسنة الدراسية أولاً.',
    };
  }

  const presetSubjects = getBuiltInOfficialCurriculumPreset(
    studySystem,
    yearOfStudy,
    customStudySystem
  );

  const apiKey = (params.apiKey || '').trim();
  if (!apiKey) {
    if (presetSubjects.length >= MIN_DISCOVERED_SUBJECTS) {
      console.log('[curriculumDiscovery:preset] Loaded built-in official preset (missing API key):', {
        studySystem,
        yearOfStudy,
        count: presetSubjects.length,
      });
      return {
        ok: true,
        subjects: presetSubjects,
        fallbackUsed: true,
        source: 'preset',
        reason: 'missing_api_key',
        model: 'built-in-official-preset',
      };
    }
    return {
      ok: false,
      subjects: [],
      fallbackUsed: true,
      reason: 'missing_api_key',
      error: 'مفتاح OPENROUTER_API_KEY غير متاح على الخادم حالياً. أضف المفتاح ثم اضغط «إعادة جلب المواد».',
    };
  }

  const activeModel = resolveCurriculumDiscoveryModel(params.preferredModel);
  const fetchImpl = params.fetchFn || fetch;
  const webSearchTimeoutMs =
    typeof params.timeoutMs === 'number' && params.timeoutMs > 0
      ? params.timeoutMs
      : CURRICULUM_DISCOVERY_TIMEOUT_MS;
  const directTimeoutMs =
    typeof params.directTimeoutMs === 'number' && params.directTimeoutMs > 0
      ? params.directTimeoutMs
      : Math.min(CURRICULUM_DIRECT_FALLBACK_TIMEOUT_MS, Math.max(webSearchTimeoutMs, 10_000));
  const referer =
    params.appUrl && /^https?:\/\//i.test(params.appUrl)
      ? params.appUrl
      : 'https://meridian.local';

  // Tier 1: OpenRouter with openrouter:web_search tool (60s timeout)
  const webSearchResult = await executeOpenRouterDiscoveryCall({
    apiKey,
    model: activeModel,
    messages: buildOfficialCurriculumDiscoveryMessages({
      studySystem,
      yearOfStudy,
      customStudySystem,
    }),
    useWebSearchTool: true,
    referer,
    studySystem,
    customStudySystem,
    yearOfStudy,
    fetchImpl,
    timeoutMs: webSearchTimeoutMs,
  });

  if (webSearchResult.ok && webSearchResult.subjects.length >= MIN_DISCOVERED_SUBJECTS) {
    return webSearchResult;
  }

  // Tier 2: Immediate fast direct OpenRouter call WITHOUT tools
  console.warn('[curriculumDiscovery] Web search failed/timed out, running direct non-tool fallback:', {
    reason: webSearchResult.reason,
    studySystem,
    yearOfStudy,
  });
  const directResult = await executeOpenRouterDiscoveryCall({
    apiKey,
    model: activeModel,
    messages: buildDirectCurriculumDiscoveryMessages({
      studySystem,
      yearOfStudy,
      customStudySystem,
    }),
    useWebSearchTool: false,
    referer,
    studySystem,
    customStudySystem,
    yearOfStudy,
    fetchImpl,
    timeoutMs: directTimeoutMs,
  });

  if (directResult.ok && directResult.subjects.length >= MIN_DISCOVERED_SUBJECTS) {
    return directResult;
  }

  // Tier 3: Instant built-in official preset map matching the user's selected system
  if (presetSubjects.length >= MIN_DISCOVERED_SUBJECTS) {
    console.log('[curriculumDiscovery:preset] Both OpenRouter calls failed; loaded built-in official preset:', {
      studySystem,
      yearOfStudy,
      count: presetSubjects.length,
      webSearchReason: webSearchResult.reason,
      directReason: directResult.reason,
    });
    return {
      ok: true,
      subjects: presetSubjects,
      fallbackUsed: true,
      source: 'preset',
      reason: directResult.reason || webSearchResult.reason,
      model: 'built-in-official-preset',
    };
  }

  return directResult.reason ? directResult : webSearchResult;
}
