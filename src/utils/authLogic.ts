import type { SubjectData } from '../types/study.ts';

export const AUTH_USERS_STORAGE_KEY = 'meridian_auth_users_v1';
export const AUTH_SESSION_STORAGE_KEY = 'meridian_auth_session_v1';
export const USER_STATE_STORAGE_PREFIX = 'meridian_user_state_v1_';

export function getUserStateStorageKey(userId: string): string {
  const safeId = (userId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return `${USER_STATE_STORAGE_PREFIX}${safeId}`;
}

export interface StudySystemOption {
  id: string;
  labelAr: string;
  labelEn: string;
  countryHint: string;
  queryName: string;
}

export const STUDY_SYSTEM_OPTIONS: StudySystemOption[] = [
  {
    id: 'eg_baccalaureate',
    labelAr: 'البكالوريا المصرية الجديدة',
    labelEn: 'Egyptian Baccalaureate System',
    countryHint: 'مصر',
    queryName: 'Egyptian Baccalaureate System (وزارة التربية والتعليم المصرية - moe.gov.eg)',
  },
  {
    id: 'eg_general_secondary',
    labelAr: 'الثانوية العامة / المنهج المصري',
    labelEn: 'Egyptian National Curriculum',
    countryHint: 'مصر',
    queryName: 'Egyptian National Curriculum / Thanaweya Amma (وزارة التربية والتعليم المصرية - moe.gov.eg)',
  },
  {
    id: 'ig_gcse',
    labelAr: 'IG / GCSE (Cambridge / Edexcel)',
    labelEn: 'IGCSE / GCSE',
    countryHint: 'دولي / بريطانيا',
    queryName: 'Cambridge IGCSE / Pearson Edexcel GCSE (cambridgeinternational.org / qualifications.pearson.com)',
  },
  {
    id: 'american_diploma',
    labelAr: 'الدبلومة الأمريكية (American Diploma / SAT / AP)',
    labelEn: 'American Diploma',
    countryHint: 'أمريكا / دولي',
    queryName: 'American High School Diploma / SAT / AP (collegeboard.org)',
  },
  {
    id: 'ib',
    labelAr: 'البكالوريا الدولية (IB)',
    labelEn: 'International Baccalaureate',
    countryHint: 'دولي',
    queryName: 'International Baccalaureate IB Programme (ibo.org)',
  },
  {
    id: 'saudi',
    labelAr: 'المنهج السعودي',
    labelEn: 'Saudi National Curriculum',
    countryHint: 'السعودية',
    queryName: 'Saudi National Curriculum (وزارة التعليم السعودية - moe.gov.sa)',
  },
  {
    id: 'uae',
    labelAr: 'المنهج الإماراتي',
    labelEn: 'UAE National Curriculum',
    countryHint: 'الإمارات',
    queryName: 'UAE Ministry of Education Curriculum (moe.gov.ae)',
  },
  {
    id: 'gulf_other',
    labelAr: 'مناهج الخليج (الكويت / قطر / البحرين / عُمان)',
    labelEn: 'GCC National Curriculum',
    countryHint: 'دول الخليج',
    queryName: 'GCC Ministry of Education Curriculum (Kuwait / Qatar / Bahrain / Oman)',
  },
  {
    id: 'jordan',
    labelAr: 'المنهج الأردني',
    labelEn: 'Jordanian Curriculum',
    countryHint: 'الأردن',
    queryName: 'Jordanian Ministry of Education Curriculum (moe.gov.jo)',
  },
  {
    id: 'other',
    labelAr: 'دولة أو نظام دراسي آخر',
    labelEn: 'Other Country / Study System',
    countryHint: 'دول أخرى',
    queryName: 'Other Official National Curriculum',
  },
];

export interface YearOfStudyOption {
  id: string;
  labelAr: string;
  labelEn: string;
  stageGroup: 'primary' | 'preparatory' | 'secondary';
}

export const YEAR_OF_STUDY_OPTIONS: YearOfStudyOption[] = [
  // Primary (3rd - 6th)
  { id: 'grade_3', labelAr: 'الصف الثالث الابتدائي', labelEn: 'Grade 3 / Year 4', stageGroup: 'primary' },
  { id: 'grade_4', labelAr: 'الصف الرابع الابتدائي', labelEn: 'Grade 4 / Year 5', stageGroup: 'primary' },
  { id: 'grade_5', labelAr: 'الصف الخامس الابتدائي', labelEn: 'Grade 5 / Year 6', stageGroup: 'primary' },
  { id: 'grade_6', labelAr: 'الصف السادس الابتدائي', labelEn: 'Grade 6 / Year 7', stageGroup: 'primary' },
  // Preparatory / Middle School (7th - 9th)
  { id: 'grade_7', labelAr: 'الصف الأول الإعدادي', labelEn: 'Grade 7 / Year 8', stageGroup: 'preparatory' },
  { id: 'grade_8', labelAr: 'الصف الثاني الإعدادي', labelEn: 'Grade 8 / Year 9', stageGroup: 'preparatory' },
  { id: 'grade_9', labelAr: 'الصف الثالث الإعدادي', labelEn: 'Grade 9 / Year 10 (IGCSE Year 1)', stageGroup: 'preparatory' },
  // Secondary / Pre-College (10th - 12th)
  { id: 'grade_10', labelAr: 'الصف الأول الثانوي', labelEn: 'Grade 10 / Year 11 (IGCSE / MYP5)', stageGroup: 'secondary' },
  { id: 'grade_11', labelAr: 'الصف الثاني الثانوي', labelEn: 'Grade 11 / Year 12 (AS / IB DP1)', stageGroup: 'secondary' },
  { id: 'grade_12', labelAr: 'الصف الثالث الثانوي (قبل الجامعة)', labelEn: 'Grade 12 / Year 13 (A-Level / IB DP2 / Senior)', stageGroup: 'secondary' },
];

export const STAGE_GROUP_LABELS_AR: Record<YearOfStudyOption['stageGroup'], string> = {
  primary: 'المرحلة الابتدائية (3 - 6 ابتدائي)',
  preparatory: 'المرحلة الإعدادية / المتوسطة',
  secondary: 'المرحلة الثانوية (حتى قبل الجامعة)',
};

export interface AuthUserAccount {
  id: string;
  name: string;
  nameNormalized: string;
  yearOfBirth: number;
  studySystem: string;
  studySystemLabel: string;
  customStudySystem?: string;
  yearOfStudy: string;
  yearOfStudyLabel: string;
  passwordHash: string;
  passwordSalt: string;
  subjectsInitialized: boolean;
  discoveredWithFallback?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AuthSession =
  | { mode: 'user'; userId: string; loggedInAt: string }
  | { mode: 'guest'; loggedInAt: string };

export interface DiscoveredSubjectPayload {
  id: string;
  nameAr: string;
  nameEn: string;
  description: string;
  branches?: string[];
  isStrictArabic?: boolean;
}

export interface DiscoverSubjectsApiResponse {
  ok: boolean;
  subjects: DiscoveredSubjectPayload[];
  fallbackUsed: boolean;
  model?: string;
  reason?: string;
  error?: string;
}

export function normalizeAuthName(name: string): string {
  return (name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .toLowerCase();
}

export function extractFirstNameForGreeting(fullName: string): string {
  const clean = (fullName || '').trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  return clean.split(' ')[0].slice(0, 32);
}

/**
 * Generates a warm, natural, occasional student-name personalization rule for AI prompts.
 * - Returns '' when studentName is empty (e.g., Guest Mode).
 * - In strict Arabic-only subjects, strips any Latin characters so the zero-foreign rule is NEVER breached.
 */
export function buildStudentNamePersonalizationRule(
  studentName: string | undefined,
  strictArabic = false
): string {
  const first = extractFirstNameForGreeting(studentName || '');
  if (!first) return '';

  if (strictArabic) {
    const arabicOnlyName = first
      .replace(/[A-Za-z0-9_'"`()\[\]{}<>/\\|~@#$%^&*+=.:;?!,-]+/g, '')
      .trim();
    if (!arabicOnlyName) return '';
    return `ملاحظة تواصل شخصي دافئ: اسم الطالب هو «${arabicOnlyName}». نادِ الطالب باسمه بلطف وبشكل طبيعي من حين لآخر فقط (مثلاً في بداية الشرح أو عند التشجيع أو توضيح نقطة مهمة)، وممنوع تكرار اسمه في كل جملة أو فقرة. التزم التزاماً مطلقاً بالعامية المصرية الخالصة بدون أي كلمات إنجليزية أو حروف لاتينية.`;
  }

  return `ملاحظة تواصل شخصي دافئ: اسم الطالب هو «${first}». نادِ الطالب باسمه بلطف وبشكل طبيعي من حين لآخر فقط (مثلاً في الترحيب أو التشجيع أو عند توضيح فكرة مهمة)، وممنوع تماماً تكرار اسمه في كل جملة حتى يبدو الحوار طبيعياً وودوداً.`;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generatePasswordSalt(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const arr = new Uint8Array(16);
    globalThis.crypto.getRandomValues(arr);
    return bytesToHex(arr);
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 18)}`;
}

export async function hashPasswordWithSalt(password: string, salt: string): Promise<string> {
  const input = `${salt}:${password}`;
  if (
    typeof globalThis.crypto !== 'undefined' &&
    globalThis.crypto.subtle &&
    typeof TextEncoder !== 'undefined'
  ) {
    const encoded = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return bytesToHex(new Uint8Array(digest));
  }
  // Deterministic fallback hash only for environments without Web Crypto Subtle
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function verifyPasswordWithSalt(
  password: string,
  salt: string,
  expectedHash: string
): Promise<boolean> {
  const actual = await hashPasswordWithSalt(password, salt);
  if (actual.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i += 1) {
    diff |= actual.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

export function loadAuthUsers(): AuthUserAccount[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(AUTH_USERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (u): u is AuthUserAccount =>
        Boolean(u) &&
        typeof u === 'object' &&
        typeof u.id === 'string' &&
        typeof u.name === 'string' &&
        typeof u.passwordHash === 'string' &&
        typeof u.passwordSalt === 'string'
    );
  } catch {
    return [];
  }
}

export function saveAuthUsers(users: AuthUserAccount[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(AUTH_USERS_STORAGE_KEY, JSON.stringify(users));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadAuthSession(): AuthSession | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.mode === 'guest') {
      return {
        mode: 'guest',
        loggedInAt: typeof parsed.loggedInAt === 'string' ? parsed.loggedInAt : new Date().toISOString(),
      };
    }
    if (parsed.mode === 'user' && typeof parsed.userId === 'string' && parsed.userId.trim()) {
      return {
        mode: 'user',
        userId: parsed.userId,
        loggedInAt: typeof parsed.loggedInAt === 'string' ? parsed.loggedInAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveAuthSession(session: AuthSession | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (!session) {
      window.localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function validateSignUpInput(input: {
  name: string;
  yearOfBirth: string;
  studySystem: string;
  customStudySystem?: string;
  yearOfStudy: string;
  password: string;
}): { ok: true; yearOfBirthNum: number } | { ok: false; message: string } {
  const cleanName = (input.name || '').trim();
  if (cleanName.length < 2) {
    return { ok: false, message: 'من فضلك اكتب اسمك (حرفين على الأقل).' };
  }
  const yob = Number.parseInt((input.yearOfBirth || '').trim(), 10);
  const currentYear = new Date().getFullYear();
  if (!Number.isFinite(yob) || yob < 1950 || yob > currentYear - 4) {
    return {
      ok: false,
      message: `يرجى إدخال سنة ميلاد صحيحة (بين 1950 و ${currentYear - 4}).`,
    };
  }
  if (!input.studySystem || !input.studySystem.trim()) {
    return { ok: false, message: 'يرجى اختيار النظام الدراسي.' };
  }
  if (input.studySystem === 'other' && !(input.customStudySystem || '').trim()) {
    return { ok: false, message: 'يرجى كتابة اسم النظام الدراسي أو الدولة.' };
  }
  if (!input.yearOfStudy || !input.yearOfStudy.trim()) {
    return { ok: false, message: 'يرجى اختيار السنة الدراسية.' };
  }
  if ((input.password || '').length < 6) {
    return { ok: false, message: 'كلمة المرور يجب أن تكون 6 أحرف أو أرقام على الأقل.' };
  }
  return { ok: true, yearOfBirthNum: yob };
}

export function mapDiscoveredSubjectsToSubjectData(
  items: DiscoveredSubjectPayload[]
): SubjectData[] {
  const now = Date.now();
  return items
    .filter((item) => item && typeof item.id === 'string' && (item.nameAr || item.nameEn))
    .map((item, sIdx) => {
      const branches = Array.isArray(item.branches)
        ? item.branches
            .map((b) => (typeof b === 'string' ? b.trim() : ''))
            .filter(Boolean)
            .map((branchTitle, bIdx) => ({
              id: `branch_${now}_${sIdx}_${bIdx}`,
              title: branchTitle,
              lessons: [],
              subBranches: [],
            }))
        : [];
      return {
        id: item.id,
        nameAr: (item.nameAr || item.nameEn).trim(),
        nameEn: (item.nameEn || item.nameAr).trim(),
        description: (item.description || '').trim(),
        branches,
        isStrictArabic: item.isStrictArabic === true,
      };
    });
}

export function getStudySystemOption(systemId: string): StudySystemOption | undefined {
  return STUDY_SYSTEM_OPTIONS.find((opt) => opt.id === systemId);
}

export function getYearOfStudyOption(yearId: string): YearOfStudyOption | undefined {
  return YEAR_OF_STUDY_OPTIONS.find((opt) => opt.id === yearId);
}

export async function discoverOfficialSubjectsFromApi(params: {
  studySystem: string;
  customStudySystem?: string;
  yearOfStudy: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<DiscoverSubjectsApiResponse> {
  const sysOpt = getStudySystemOption(params.studySystem);
  const yearOpt = getYearOfStudyOption(params.yearOfStudy);

  const studySystemQuery =
    params.studySystem === 'other' && params.customStudySystem?.trim()
      ? params.customStudySystem.trim()
      : sysOpt
        ? sysOpt.queryName
        : params.studySystem;

  const yearOfStudyQuery = yearOpt
    ? `${yearOpt.labelAr} (${yearOpt.labelEn})`
    : params.yearOfStudy;

  const fetchImpl = params.fetchFn || fetch;
  const timeoutMs =
    typeof params.timeoutMs === 'number' && params.timeoutMs > 0
      ? params.timeoutMs
      : 32_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetchImpl('/api/curriculum/discover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        studySystem: studySystemQuery,
        customStudySystem: params.customStudySystem?.trim() || undefined,
        yearOfStudy: yearOfStudyQuery,
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      return {
        ok: false,
        subjects: [],
        fallbackUsed: true,
        reason: `http_${resp.status}`,
        error: 'تعذر جلب المواد الرسمية حالياً. تم تفعيل المواد الافتراضية.',
      };
    }

    const data = (await resp.json().catch(() => null)) as DiscoverSubjectsApiResponse | null;
    if (!data || !Array.isArray(data.subjects) || data.subjects.length === 0) {
      return {
        ok: false,
        subjects: [],
        fallbackUsed: true,
        reason: data?.reason || 'empty_result',
        error: data?.error || 'لم يتم العثور على قائمة مواد رسمية. تم تفعيل المواد الافتراضية.',
      };
    }

    return {
      ok: true,
      subjects: data.subjects,
      fallbackUsed: false,
      model: data.model,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      subjects: [],
      fallbackUsed: true,
      reason: isAbort ? 'timeout' : 'network_error',
      error: isAbort
        ? 'انتهت مهلة جلب المواد الرسمية. تم تفعيل المواد الافتراضية.'
        : 'تعذر الاتصال بخدمة البحث عن المواد الرسمية. تم تفعيل المواد الافتراضية.',
    };
  } finally {
    clearTimeout(timer);
  }
}
