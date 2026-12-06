export const WIKIPEDIA_API_URL = 'https://en.wikipedia.org/w/api.php';
export const WIKIPEDIA_USER_AGENT =
  'BaccAIStudyHub/1.0 (https://meridian-crylo.vercel.app)';
export const WIKIMEDIA_USER_AGENT = WIKIPEDIA_USER_AGENT;

const IMAGE_SEARCH_CACHE_TTL_MS = 15 * 60 * 1000;
const IMAGE_SEARCH_CACHE_MAX = 200;

export interface WikipediaImageSearchResult {
  ok: true;
  query: string;
  url: string | null;
  thumburl: string | null;
  imageUrl: string | null;
  title: string | null;
  sourceUrl: string | null;
}

export type WikimediaImageSearchResult = WikipediaImageSearchResult;

export class ImageSearchError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = 'ImageSearchError';
    this.status = status;
  }
}

interface CacheEntry {
  expiresAt: number;
  result: WikipediaImageSearchResult;
}

const searchCache = new Map<string, CacheEntry>();

export function normalizeImageSearchQuery(rawQuery: unknown): string {
  if (typeof rawQuery !== 'string') {
    throw new ImageSearchError('يرجى تحديد عبارة البحث عن الصورة (q).', 400);
  }
  const cleaned = rawQuery
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);

  if (!cleaned) {
    throw new ImageSearchError('عبارة البحث عن الصورة فارغة.', 400);
  }
  return cleaned;
}

export function isAllowedWikimediaImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL((rawUrl || '').trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'upload.wikimedia.org' ||
      host.endsWith('.wikimedia.org') ||
      host === 'en.wikipedia.org' ||
      host.endsWith('.wikipedia.org')
    );
  } catch {
    return false;
  }
}

function isCleanLeadThumbnailUrl(url: string): boolean {
  if (!isAllowedWikimediaImageUrl(url)) return false;
  if (/\.(pdf|djvu|ogv|webm|mp3|wav|ogg|flac|stl|mid)(\?|$)/i.test(url)) {
    return false;
  }
  return true;
}

export function buildWikipediaImageSearchUrl(query: string): string {
  return `${WIKIPEDIA_API_URL}?action=query&generator=search&gsrsearch=${encodeURIComponent(
    query
  )}&gsrnamespace=0&gsrlimit=5&prop=pageimages&piprop=thumbnail&pithumbsize=640&format=json`;
}

export interface WikipediaLeadImagePage {
  pageid?: number;
  ns?: number;
  title?: string;
  index?: number;
  thumbnail?: {
    source?: string;
    width?: number;
    height?: number;
  };
}

export function selectLeadWikipediaImage(
  pagesMap: Record<string, WikipediaLeadImagePage> | undefined
): { url: string; title: string | null; sourceUrl: string | null } | null {
  if (!pagesMap || typeof pagesMap !== 'object') {
    return null;
  }

  const pages = Object.values(pagesMap).sort(
    (a, b) =>
      (a?.index ?? Number.MAX_SAFE_INTEGER) - (b?.index ?? Number.MAX_SAFE_INTEGER)
  );

  for (const page of pages) {
    const rawThumb =
      typeof page?.thumbnail?.source === 'string'
        ? page.thumbnail.source.trim()
        : '';

    if (!rawThumb || !isCleanLeadThumbnailUrl(rawThumb)) {
      continue;
    }

    const cleanTitle =
      typeof page.title === 'string' && page.title.trim()
        ? page.title.trim()
        : null;
    const sourceUrl = cleanTitle
      ? `https://en.wikipedia.org/wiki/${encodeURIComponent(cleanTitle.replace(/ /g, '_'))}`
      : null;

    return {
      url: rawThumb,
      title: cleanTitle,
      sourceUrl,
    };
  }

  return null;
}

export async function searchWikipediaImages(params: {
  query: unknown;
  fetchFn?: typeof fetch;
}): Promise<WikipediaImageSearchResult> {
  const cleanQuery = normalizeImageSearchQuery(params.query);
  const useCache = !params.fetchFn;
  const cacheKey = cleanQuery.toLowerCase();

  if (useCache) {
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }
    if (cached) {
      searchCache.delete(cacheKey);
    }
  }

  const fetchImpl = params.fetchFn || fetch;
  const requestUrl = buildWikipediaImageSearchUrl(cleanQuery);

  let resp: Response;
  try {
    resp = await fetchImpl(requestUrl, {
      method: 'GET',
      headers: {
        'User-Agent': WIKIPEDIA_USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
  } catch (err) {
    throw new ImageSearchError(
      err instanceof Error && err.name === 'TimeoutError'
        ? 'انتهت مهلة البحث عن الصورة الموثقة في ويكيبيديا.'
        : 'تعذر الاتصال بخدمة الصور الموثقة في ويكيبيديا.',
      502
    );
  }

  if (!resp.ok) {
    throw new ImageSearchError(
      `تعذر جلب نتائج الصور من ويكيبيديا (HTTP ${resp.status}).`,
      502
    );
  }

  let data: unknown;
  try {
    data = await resp.json();
  } catch {
    throw new ImageSearchError('استجابة غير صالحة من خدمة البحث عن الصور.', 502);
  }

  const pagesMap = (
    data as { query?: { pages?: Record<string, WikipediaLeadImagePage> } }
  )?.query?.pages;
  const selected = selectLeadWikipediaImage(pagesMap);

  const result: WikipediaImageSearchResult = {
    ok: true,
    query: cleanQuery,
    url: selected ? selected.url : null,
    thumburl: selected ? selected.url : null,
    imageUrl: selected ? selected.url : null,
    title: selected ? selected.title : null,
    sourceUrl: selected ? selected.sourceUrl : null,
  };

  if (useCache) {
    if (searchCache.size >= IMAGE_SEARCH_CACHE_MAX) {
      const oldestKey = searchCache.keys().next().value;
      if (oldestKey) searchCache.delete(oldestKey);
    }
    searchCache.set(cacheKey, {
      expiresAt: Date.now() + IMAGE_SEARCH_CACHE_TTL_MS,
      result,
    });
  }

  return result;
}

export const searchWikimediaImages = searchWikipediaImages;
