import type { SourceItem } from '../types/study';
import { splitSourceIntoBookPages } from './sourceLookup';

/**
 * Isolated localStorage key for cached per-(source, contentHash, subject, branch, lesson)
 * Gemini verification results so we never re-check unchanged sources across clicks or mode switches,
 * and never alter existing AppState / source schemas.
 */
export const SOURCE_LESSON_VERIFY_CACHE_KEY = 'meridian_source_lesson_verify_v1';
const MAX_CACHE_ENTRIES = 250;
const VERIFY_API_TIMEOUT_MS = 28_000;

export interface CachedSourceVerification {
  sourceId: string;
  containsLesson: boolean;
  confidence: number;
  matchedPages: number[];
  relevantExcerpt: string;
  reason: string;
  checkedAt: string;
  rejectedPages?: number[];
}

export type BookPageNoiseKind =
  | 'ok'
  | 'cover_or_toc'
  | 'illegible'
  | 'non_lesson_exercise';

const COVER_OR_TOC_LINE_RE =
  /(?:^|\s)(?:الفهرس|فهرس\s+الكتاب|قائمة\s+المحتويات|المحتويات|table\s+of\s+contents|contents|index|كتاب\s+الطالب|كتاب\s+الوزارة|دليل\s+المعلم|الطبعة|جميع\s+الحقوق\s+محفوظة|وزارة\s+التربية\s+والتعليم|قطاع\s+الكتب|الغلاف)(?:\s|$)/i;

const UNIT_DIVIDER_RE =
  /^(?:الوحدة|الفصل|الباب|الجزء|القسم|unit|chapter|module|part)\s*(?:الأولى|الثانية|الثالثة|الرابعة|الخامسة|السادسة|الأول|الثاني|الثالث|الرابع|الخامس|السادس|\d+|[ivx]+)(?=\s|$|\||:|—|-|–|،|,|\.)/i;

const AZHAR_ONLY_EXERCISE_RE =
  /(?:خاص(?:ة)?\s+بطلاب\s+الأزهر|أسئلة\s+خاصة\s+بالأزهر|خاص(?:ة)?\s+بالأزهر|تدريبات\s+الأزهر|اختبار\s+الأزهر|امتحان\s+الأزهر)/i;

const EXERCISE_MARKER_RE =
  /(?:اختر|علل|س\s*\d+|السؤال|أجب|تدريبات|أسئلة|بم\s+تفسر|ماذا\s+يحدث|دلل|صح\s+أم\s+خطأ)/i;

/**
 * Classifies an individual source page body as usable lesson content ('ok'),
 * a cover/TOC/unit-divider page ('cover_or_toc'), an Azhar-only exercise page
 * ('non_lesson_exercise'), or fragmented/illegible/corrupted OCR ('illegible').
 */
export function classifyBookPageNoise(rawBody: string): BookPageNoiseKind {
  const cleaned = (rawBody || '')
    .replace(/---+\s*\[?صفحة\s*\d+\]?\s*---+/g, ' ')
    .replace(/\[مصدر\s+[^\]]*\]/g, ' ')
    .replace(/\[صفحة\s+مصوّرة\s+أو\s+تحتوي\s+على\s+رسومات\s+وأشكال\s+توضيحية\]/g, ' ')
    .trim();

  if (!cleaned) return 'illegible';

  // Corrupted OCR replacement characters (U+FFFD)
  if ((cleaned.match(/\uFFFD/g) || []).length >= 2) {
    return 'illegible';
  }

  // Azhar-only exercise/exam pages that don't represent general lesson explanations
  if (AZHAR_ONLY_EXERCISE_RE.test(cleaned) && EXERCISE_MARKER_RE.test(cleaned)) {
    return 'non_lesson_exercise';
  }

  const letters = (cleaned.match(/[\u0600-\u06FFa-zA-Z]/g) || []).length;
  const wordCount = (cleaned.match(/[\u0600-\u06FFa-zA-Z]{2,}/g) || []).length;
  if (letters < 45) {
    // Very short pages that match unit/chapter cover dividers are cover_or_toc
    const firstLines = cleaned
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (
      firstLines.some(
        (l) => COVER_OR_TOC_LINE_RE.test(l) || UNIT_DIVIDER_RE.test(l)
      )
    ) {
      return 'cover_or_toc';
    }
    if (letters < 20 || wordCount < 4) {
      return 'illegible';
    }
  }

  // Mostly symbols/garbage ratio check
  const nonSpaceChars = cleaned.replace(/\s+/g, '').length;
  const meaningfulChars = (cleaned.match(/[\u0600-\u06FFa-zA-Z0-9]/g) || []).length;
  if (nonSpaceChars > 0 && meaningfulChars / nonSpaceChars < 0.48) {
    return 'illegible';
  }

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // TOC detection: dot leaders (.... 12) or explicit TOC heading with numbered page rows
  const dotLeaderLines = lines.filter((l) => /\.{3,}\s*\d+/.test(l)).length;
  const trailingPageNumLines = lines.filter((l) => /\s\d{1,3}\s*$/.test(l)).length;
  const hasTocKeyword = lines.some((l) => COVER_OR_TOC_LINE_RE.test(l));

  if (dotLeaderLines >= 2) return 'cover_or_toc';
  if (
    hasTocKeyword &&
    lines.length >= 2 &&
    (dotLeaderLines >= 1 || trailingPageNumLines >= 3 || letters < 350)
  ) {
    return 'cover_or_toc';
  }

  // Unit divider / cover page detection: short page dominated by unit title + subject name
  if (letters < 170) {
    const firstMeaningful = lines.slice(0, 4).join(' ');
    if (
      UNIT_DIVIDER_RE.test(lines[0] || '') ||
      (COVER_OR_TOC_LINE_RE.test(firstMeaningful) && lines.length <= 8) ||
      lines.some((l) => UNIT_DIVIDER_RE.test(l) && l.includes('|'))
    ) {
      return 'cover_or_toc';
    }
  }

  return 'ok';
}

/**
 * Removes cover, unit-divider, table-of-contents, and illegible OCR page numbers
 * from Gemini's matchedPages list using deterministic content checks.
 */
export function filterSubstantiveMatchedPages(
  content: string,
  matchedPages: number[]
): { keptPages: number[]; removedPages: number[] } {
  if (!content || !Array.isArray(matchedPages) || matchedPages.length === 0) {
    return { keptPages: matchedPages || [], removedPages: [] };
  }

  const bookPages = splitSourceIntoBookPages(content);
  const byNumber = new Map<number, string>();
  for (const p of bookPages) {
    if (p.pageNumber !== null) {
      byNumber.set(p.pageNumber, p.bodyText);
    }
  }

  // If the source isn't paginated with page markers, keep caller's list as-is
  if (byNumber.size === 0) {
    return { keptPages: matchedPages, removedPages: [] };
  }

  const keptPages: number[] = [];
  const removedPages: number[] = [];

  for (const pageNum of matchedPages) {
    const body = byNumber.get(pageNum);
    if (typeof body !== 'string') {
      removedPages.push(pageNum);
      continue;
    }
    const kind = classifyBookPageNoise(body);
    if (kind === 'ok') {
      keptPages.push(pageNum);
    } else {
      removedPages.push(pageNum);
    }
  }

  return { keptPages, removedPages };
}

function selectCandidatePageImagesForVerification(
  src: SourceItem,
  maxImages = 4
): Array<{ pageNumber: number; dataUrl: string }> {
  if (!Array.isArray(src.images) || src.images.length === 0) return [];
  const usable = src.images.filter(
    (img) =>
      typeof img?.pageNumber === 'number' &&
      typeof img?.dataUrl === 'string' &&
      /^data:image\/(?:png|jpe?g|webp);base64,/i.test(img.dataUrl)
  );
  if (usable.length === 0) return [];

  const bookPages = splitSourceIntoBookPages(src.content || '');
  const bodyByPage = new Map<number, string>();
  for (const p of bookPages) {
    if (p.pageNumber !== null) {
      bodyByPage.set(p.pageNumber, p.bodyText);
    }
  }

  // Prioritize pages whose OCR text is short/suspicious so Gemini can inspect the actual image
  const ranked = [...usable].sort((a, b) => {
    const lenA = (bodyByPage.get(a.pageNumber!) || '').trim().length;
    const lenB = (bodyByPage.get(b.pageNumber!) || '').trim().length;
    return lenA - lenB;
  });

  return ranked.slice(0, maxImages).map((img) => ({
    pageNumber: img.pageNumber!,
    dataUrl: img.dataUrl,
  }));
}

export interface VerifySourcesLessonClientResult {
  verifiedSources: SourceItem[];
  excludedSources: Array<{ source: SourceItem; reason: string }>;
  verificationMap: Record<string, CachedSourceVerification>;
  fallbackUsed: boolean;
  fromCacheCount: number;
  checkedRemoteCount: number;
}

function normalizeKeyPart(raw?: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fast deterministic FNV-1a fingerprint over source title + length + sampled content slices
 * so editing a source automatically invalidates its cached verification entry.
 */
export function computeSourceFingerprint(src: Pick<SourceItem, 'id' | 'title' | 'content'>): string {
  const content = src.content || '';
  const len = content.length;
  const sample =
    len <= 1800
      ? content
      : `${content.slice(0, 600)}|${content.slice(Math.floor(len / 2) - 300, Math.floor(len / 2) + 300)}|${content.slice(-600)}`;
  const input = `${src.id}|${src.title || ''}|${len}|${sample}`;

  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

export function buildSourceLessonCacheKey(params: {
  source: Pick<SourceItem, 'id' | 'title' | 'content'>;
  subject: string;
  branchTitle?: string;
  lessonTitle: string;
  specificPart?: string;
}): string {
  const fp = computeSourceFingerprint(params.source);
  return [
    params.source.id,
    fp,
    normalizeKeyPart(params.subject),
    normalizeKeyPart(params.branchTitle),
    normalizeKeyPart(params.lessonTitle),
    normalizeKeyPart(params.specificPart),
  ].join('::');
}

function readCacheStore(): Record<string, CachedSourceVerification> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SOURCE_LESSON_VERIFY_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, CachedSourceVerification>;
  } catch {
    return {};
  }
}

function writeCacheStore(store: Record<string, CachedSourceVerification>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const entries = Object.entries(store);
    if (entries.length > MAX_CACHE_ENTRIES) {
      entries.sort((a, b) =>
        (b[1]?.checkedAt || '').localeCompare(a[1]?.checkedAt || '')
      );
      const trimmed: Record<string, CachedSourceVerification> = {};
      for (const [k, v] of entries.slice(0, MAX_CACHE_ENTRIES)) {
        trimmed[k] = v;
      }
      localStorage.setItem(SOURCE_LESSON_VERIFY_CACHE_KEY, JSON.stringify(trimmed));
      return;
    }
    localStorage.setItem(SOURCE_LESSON_VERIFY_CACHE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

/**
 * Slices a paginated book source IN MEMORY to ONLY the verified matched pages
 * (leaving the persisted SourceItem in localStorage completely untouched).
 */
export function sliceSourceContentToMatchedPages(
  content: string,
  matchedPages: number[]
): string {
  if (!content || !Array.isArray(matchedPages) || matchedPages.length === 0) {
    return content;
  }
  const pageSet = new Set(matchedPages);
  const pages = splitSourceIntoBookPages(content);
  const keptPages = pages.filter(
    (p) => p.pageNumber !== null && pageSet.has(p.pageNumber) && p.bodyText.trim()
  );
  if (keptPages.length === 0) {
    return content;
  }
  return keptPages
    .map((p) => `--- [صفحة ${p.pageNumber}] ---\n${p.bodyText.trim()}`)
    .join('\n\n');
}

function buildScopedVerifiedSource(
  src: SourceItem,
  verification: CachedSourceVerification
): SourceItem {
  if (!verification.containsLesson) return src;
  if (verification.matchedPages.length > 0) {
    const { keptPages } = filterSubstantiveMatchedPages(
      src.content || '',
      verification.matchedPages
    );
    const activePages = keptPages;
    const slicedContent =
      activePages.length > 0
        ? sliceSourceContentToMatchedPages(src.content || '', activePages)
        : '';
    const pageSet = new Set(activePages);
    const filteredImages = Array.isArray(src.images)
      ? src.images.filter(
          (img) => typeof img.pageNumber === 'number' && pageSet.has(img.pageNumber)
        )
      : undefined;
    return {
      ...src,
      content: slicedContent,
      charCount: slicedContent.length,
      ...(filteredImages ? { images: filteredImages } : {}),
    };
  }
  return src;
}

function normalizeVerificationAgainstSource(
  src: SourceItem,
  entry: CachedSourceVerification
): CachedSourceVerification {
  if (!entry.containsLesson || entry.matchedPages.length === 0) {
    return entry;
  }
  const { keptPages, removedPages } = filterSubstantiveMatchedPages(
    src.content || '',
    entry.matchedPages
  );
  if (keptPages.length === 0) {
    return {
      ...entry,
      containsLesson: false,
      matchedPages: [],
      rejectedPages: Array.from(new Set([...(entry.rejectedPages || []), ...removedPages])),
      relevantExcerpt: '',
      reason: 'الصفحات المطابقة كانت غلاف أو فهرس أو غير مقروءة ولا تحتوي على شرح فعلي للدرس.',
    };
  }
  if (removedPages.length > 0) {
    return {
      ...entry,
      matchedPages: keptPages,
      rejectedPages: Array.from(new Set([...(entry.rejectedPages || []), ...removedPages])),
    };
  }
  return entry;
}

/**
 * Reads cached verification statuses for the active lesson synchronously so the UI can display
 * verified/excluded source badges immediately without extra network calls.
 */
export function readCachedLessonVerification(params: {
  subject: string;
  branchTitle?: string;
  lessonTitle: string;
  specificPart?: string;
  sources: SourceItem[];
}): {
  verificationMap: Record<string, CachedSourceVerification>;
  hasAllCached: boolean;
  verifiedSources: SourceItem[];
  excludedSources: Array<{ source: SourceItem; reason: string }>;
} {
  const store = readCacheStore();
  const verificationMap: Record<string, CachedSourceVerification> = {};
  const verifiedSources: SourceItem[] = [];
  const excludedSources: Array<{ source: SourceItem; reason: string }> = [];
  let hasAllCached = params.sources.length > 0;

  for (const src of params.sources) {
    const key = buildSourceLessonCacheKey({
      source: src,
      subject: params.subject,
      branchTitle: params.branchTitle,
      lessonTitle: params.lessonTitle,
      specificPart: params.specificPart,
    });
    const entry = store[key];
    if (entry && typeof entry.containsLesson === 'boolean') {
      const sanitizedEntry = normalizeVerificationAgainstSource(src, entry);
      verificationMap[src.id] = sanitizedEntry;
      if (sanitizedEntry.containsLesson) {
        verifiedSources.push(buildScopedVerifiedSource(src, sanitizedEntry));
      } else {
        excludedSources.push({ source: src, reason: sanitizedEntry.reason });
      }
    } else {
      hasAllCached = false;
    }
  }

  return {
    verificationMap,
    hasAllCached,
    verifiedSources,
    excludedSources,
  };
}

/**
 * Verifies each candidate source against the exact selected Subject + Unit/Branch + Lesson
 * via POST /api/ai/verify-sources-lesson (Gemini API), caching results per source fingerprint
 * and lesson in an isolated localStorage key.
 *
 * Excludes any source where Gemini returns `containsLesson: false`, and slices multi-page
 * books in memory to ONLY the verified `matchedPages`.
 */
export async function verifySourcesForLessonClient(params: {
  subject: string;
  branchTitle?: string;
  lessonTitle: string;
  specificPart?: string;
  siblingLessons?: string[];
  sources: SourceItem[];
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<VerifySourcesLessonClientResult> {
  const cleanLesson = (params.lessonTitle || '').trim();
  const candidateSources = (params.sources || []).filter(
    (s) => s && s.active !== false && (s.content || '').trim().length > 0
  );

  if (!cleanLesson || candidateSources.length === 0) {
    return {
      verifiedSources: candidateSources,
      excludedSources: [],
      verificationMap: {},
      fallbackUsed: false,
      fromCacheCount: 0,
      checkedRemoteCount: 0,
    };
  }

  const store = readCacheStore();
  const verificationMap: Record<string, CachedSourceVerification> = {};
  const uncachedSources: Array<{ src: SourceItem; cacheKey: string }> = [];
  let fromCacheCount = 0;

  for (const src of candidateSources) {
    const cacheKey = buildSourceLessonCacheKey({
      source: src,
      subject: params.subject,
      branchTitle: params.branchTitle,
      lessonTitle: cleanLesson,
      specificPart: params.specificPart,
    });
    const cached = store[cacheKey];
    if (cached && typeof cached.containsLesson === 'boolean') {
      verificationMap[src.id] = normalizeVerificationAgainstSource(src, cached);
      fromCacheCount += 1;
    } else {
      uncachedSources.push({ src, cacheKey });
    }
  }

  let fallbackUsed = false;
  let checkedRemoteCount = 0;

  if (uncachedSources.length > 0) {
    const fetchImpl = params.fetchFn || fetch;
    const timeoutMs =
      typeof params.timeoutMs === 'number' && params.timeoutMs > 0
        ? params.timeoutMs
        : VERIFY_API_TIMEOUT_MS;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const resp = await fetchImpl('/api/ai/verify-sources-lesson', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: params.subject,
          branchTitle: params.branchTitle || '',
          lessonTitle: cleanLesson,
          specificPart: params.specificPart || '',
          ...(Array.isArray(params.siblingLessons) && params.siblingLessons.length > 0
            ? { siblingLessons: params.siblingLessons.slice(0, 20) }
            : {}),
          sources: uncachedSources.map(({ src }) => {
            const pageImages = selectCandidatePageImagesForVerification(src, 4);
            return {
              id: src.id,
              title: src.title,
              type: src.type,
              content: src.content,
              ...(pageImages.length > 0 ? { pageImages } : {}),
            };
          }),
        }),
        signal: controller.signal,
      });

      if (resp.ok) {
        const data = (await resp.json().catch(() => null)) as {
          results?: Array<{
            sourceId?: unknown;
            containsLesson?: unknown;
            confidence?: unknown;
            matchedPages?: unknown;
            relevantExcerpt?: unknown;
            reason?: unknown;
          }>;
          fallbackUsed?: unknown;
        } | null;

        if (data?.fallbackUsed === true) {
          fallbackUsed = true;
        }

        const keyById = new Map(uncachedSources.map((u) => [u.src.id, u.cacheKey]));
        if (Array.isArray(data?.results)) {
          const nowIso = new Date().toISOString();
          for (const item of data.results) {
            const id = typeof item?.sourceId === 'string' ? item.sourceId : '';
            if (!id || typeof item.containsLesson !== 'boolean') continue;
            const rawEntry: CachedSourceVerification = {
              sourceId: id,
              containsLesson: item.containsLesson,
              confidence:
                typeof item.confidence === 'number' ? item.confidence : 0.85,
              matchedPages: Array.isArray(item.matchedPages)
                ? item.matchedPages.filter((p): p is number => typeof p === 'number')
                : [],
              rejectedPages: Array.isArray((item as { rejectedPages?: unknown }).rejectedPages)
                ? (item as { rejectedPages: unknown[] }).rejectedPages.filter(
                    (p): p is number => typeof p === 'number'
                  )
                : undefined,
              relevantExcerpt:
                typeof item.relevantExcerpt === 'string' ? item.relevantExcerpt : '',
              reason: typeof item.reason === 'string' ? item.reason : '',
              checkedAt: nowIso,
            };
            const matchedSrc = uncachedSources.find((u) => u.src.id === id)?.src;
            const entry = matchedSrc
              ? normalizeVerificationAgainstSource(matchedSrc, rawEntry)
              : rawEntry;
            verificationMap[id] = entry;
            const cKey = keyById.get(id);
            if (cKey) {
              store[cKey] = entry;
            }
            checkedRemoteCount += 1;
          }
          writeCacheStore(store);
        }
      } else {
        fallbackUsed = true;
      }
    } catch {
      fallbackUsed = true;
    } finally {
      clearTimeout(timer);
    }
  }

  const verifiedSources: SourceItem[] = [];
  const excludedSources: Array<{ source: SourceItem; reason: string }> = [];

  for (const src of candidateSources) {
    const entry = verificationMap[src.id];
    if (!entry) {
      // Only keep unverified source when remote verification itself fell back (e.g. missing key/offline)
      if (fallbackUsed) {
        verifiedSources.push(src);
      }
      continue;
    }
    if (entry.containsLesson) {
      verifiedSources.push(buildScopedVerifiedSource(src, entry));
    } else {
      excludedSources.push({ source: src, reason: entry.reason });
    }
  }

  return {
    verifiedSources,
    excludedSources,
    verificationMap,
    fallbackUsed,
    fromCacheCount,
    checkedRemoteCount,
  };
}
