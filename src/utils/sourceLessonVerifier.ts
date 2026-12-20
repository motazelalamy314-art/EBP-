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
    const slicedContent = sliceSourceContentToMatchedPages(
      src.content || '',
      verification.matchedPages
    );
    const pageSet = new Set(verification.matchedPages);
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
      verificationMap[src.id] = entry;
      if (entry.containsLesson) {
        verifiedSources.push(buildScopedVerifiedSource(src, entry));
      } else {
        excludedSources.push({ source: src, reason: entry.reason });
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
      verificationMap[src.id] = cached;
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
          sources: uncachedSources.map(({ src }) => ({
            id: src.id,
            title: src.title,
            type: src.type,
            content: src.content,
          })),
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
            const entry: CachedSourceVerification = {
              sourceId: id,
              containsLesson: item.containsLesson,
              confidence:
                typeof item.confidence === 'number' ? item.confidence : 0.85,
              matchedPages: Array.isArray(item.matchedPages)
                ? item.matchedPages.filter((p): p is number => typeof p === 'number')
                : [],
              relevantExcerpt:
                typeof item.relevantExcerpt === 'string' ? item.relevantExcerpt : '',
              reason: typeof item.reason === 'string' ? item.reason : '',
              checkedAt: nowIso,
            };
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
