import {
  OPENROUTER_DEFAULT_MODELS,
  OPENROUTER_ENDPOINT,
  STRICT_ARABIC_ONLY_SUBJECTS,
  extractOpenRouterText,
} from './openrouter.ts';

export const CURRICULUM_DISCOVERY_TIMEOUT_MS = 28_000;
export const OPENROUTER_WEB_SEARCH_TOOL = {
  type: 'openrouter:web_search' as const,
};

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
  model?: string;
  reason?: string;
  error?: string;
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

function stripCodeFences(raw: string): string {
  const trimmed = (raw || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  return trimmed;
}

function tryParseJsonArrayText(rawText: string): unknown[] | null {
  const candidate = stripCodeFences(rawText);
  if (!candidate) return null;

  try {
    const parsed = JSON.parse(candidate);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as { subjects?: unknown; data?: unknown };
      if (Array.isArray(obj.subjects)) return obj.subjects;
      if (Array.isArray(obj.data)) return obj.data;
    }
  } catch {
    // Try extracting the outermost JSON array slice
  }

  const firstBracket = candidate.indexOf('[');
  const lastBracket = candidate.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    try {
      const slice = candidate.slice(firstBracket, lastBracket + 1);
      const parsed = JSON.parse(slice);
      if (Array.isArray(parsed)) return parsed;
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

export async function discoverOfficialCurriculumSubjects(params: {
  apiKey: string | undefined;
  studySystem: unknown;
  yearOfStudy: unknown;
  customStudySystem?: unknown;
  appUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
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

  const apiKey = (params.apiKey || '').trim();
  if (!apiKey) {
    return {
      ok: false,
      subjects: [],
      fallbackUsed: true,
      reason: 'missing_api_key',
      error: 'مفتاح OpenRouter غير متاح على الخادم حالياً. سيتم استخدام المواد الافتراضية.',
    };
  }

  const fetchImpl = params.fetchFn || fetch;
  const timeoutMs =
    typeof params.timeoutMs === 'number' && params.timeoutMs > 0
      ? params.timeoutMs
      : CURRICULUM_DISCOVERY_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const messages = buildOfficialCurriculumDiscoveryMessages({
    studySystem,
    yearOfStudy,
    customStudySystem,
  });

  const payload = {
    model: OPENROUTER_DEFAULT_MODELS[0],
    messages,
    tools: [OPENROUTER_WEB_SEARCH_TOOL],
    temperature: 0.1,
    max_tokens: 2048,
  };

  const referer =
    params.appUrl && /^https?:\/\//i.test(params.appUrl)
      ? params.appUrl
      : 'https://meridian.local';

  try {
    const resp = await fetchImpl(OPENROUTER_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': referer,
        'X-Title': 'MERIDIAN Smart Study Hub',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!resp.ok) {
      return {
        ok: false,
        subjects: [],
        fallbackUsed: true,
        reason: `http_${resp.status}`,
        error: 'تعذر جلب المواد الرسمية من OpenRouter حالياً.',
      };
    }

    const data = (await resp.json().catch(() => null)) as { model?: unknown } | null;
    const rawText = extractOpenRouterText(data);
    const parsedSubjects = parseDiscoveredSubjectsJson(rawText);

    if (parsedSubjects.length === 0) {
      return {
        ok: false,
        subjects: [],
        fallbackUsed: true,
        reason: 'invalid_json',
        error: 'لم يُرجع البحث قائمة مواد رسمية صالحة. تم تفعيل المواد الافتراضية.',
      };
    }

    return {
      ok: true,
      subjects: parsedSubjects,
      fallbackUsed: false,
      model: typeof data?.model === 'string' ? data.model : OPENROUTER_DEFAULT_MODELS[0],
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      subjects: [],
      fallbackUsed: true,
      reason: isAbort ? 'timeout' : 'network_error',
      error: isAbort
        ? 'انتهت مهلة البحث عن المواد الرسمية. تم تفعيل المواد الافتراضية.'
        : 'تعذر الاتصال بخدمة البحث عن المواد الرسمية. تم تفعيل المواد الافتراضية.',
    };
  } finally {
    clearTimeout(timer);
  }
}
