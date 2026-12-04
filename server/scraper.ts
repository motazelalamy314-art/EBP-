import dns from 'node:dns/promises';
import net from 'node:net';

export const MAX_SCRAPED_CONTENT_CHARS = 120_000;
const SCRAPE_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export type ScrapeSourceResult = {
  title: string;
  content: string;
  url: string;
  sourceType: 'web_article';
};

export type LookupAddress = {
  address: string;
  family: number;
};

export type HostLookupFn = (hostname: string) => Promise<LookupAddress[]>;

export class ScrapeError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ScrapeError';
    this.status = status;
  }
}

export function isYouTubeUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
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

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8 (this network)
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const clean = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const zoneStripped = clean.split('%')[0];
  const ipVersion = net.isIP(zoneStripped);

  if (ipVersion === 4) {
    return isPrivateIpv4(zoneStripped);
  }

  if (ipVersion === 6) {
    if (zoneStripped === '::' || zoneStripped === '::1') return true;
    // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
    if (zoneStripped.startsWith('::ffff:')) {
      const v4Part = zoneStripped.slice('::ffff:'.length);
      if (net.isIP(v4Part) === 4) {
        return isPrivateIpv4(v4Part);
      }
      const hexMatch = v4Part.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
      if (hexMatch) {
        const hi = parseInt(hexMatch[1], 16);
        const lo = parseInt(hexMatch[2], 16);
        const mappedV4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateIpv4(mappedV4);
      }
      return true;
    }
    // Unique local fc00::/7 (fc.. or fd..)
    if (zoneStripped.startsWith('fc') || zoneStripped.startsWith('fd')) {
      return true;
    }
    // Link-local fe80::/10 (fe80..febf)
    if (/^fe[89ab][0-9a-f]:/.test(zoneStripped)) {
      return true;
    }
    // Multicast ff00::/8
    if (zoneStripped.startsWith('ff')) {
      return true;
    }
    return false;
  }

  return true;
}

export function validateScrapeTargetUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new ScrapeError(400, 'يرجى إدخال رابط صفحة أو مقال صالح.');
  }

  const trimmed = rawUrl.trim();
  if (/\s/.test(trimmed)) {
    throw new ScrapeError(400, 'الرابط غير صالح: يحتوي على مسافات.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ScrapeError(400, 'صيغة الرابط غير صالحة. يجب أن يبدأ بـ http:// أو https://.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ScrapeError(400, 'يجب أن يبدأ الرابط بـ http:// أو https:// فقط.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new ScrapeError(400, 'الرابط لا يحتوي على اسم نطاق صالح.');
  }

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal' ||
    !hostname.includes('.')
  ) {
    throw new ScrapeError(400, 'غير مسموح بجلب الروابط المحلية أو الشبكات الداخلية.');
  }

  if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
    throw new ScrapeError(400, 'غير مسموح بجلب عناوين IP الخاصة أو المحلية.');
  }

  if (isYouTubeUrl(parsed.toString())) {
    throw new ScrapeError(
      400,
      'روابط يوتيوب تُحفظ كفيديو مباشرة ولا تُرسل إلى مستخرج المقالات.'
    );
  }

  return parsed.toString();
}

const defaultLookup: HostLookupFn = async (hostname: string) => {
  const results = await dns.lookup(hostname, { all: true });
  return results.map((r) => ({ address: r.address, family: r.family }));
};

export async function assertPublicHostname(
  hostname: string,
  lookupFn: HostLookupFn = defaultLookup
): Promise<void> {
  const cleanHost = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(cleanHost)) {
    if (isPrivateOrReservedIp(cleanHost)) {
      throw new ScrapeError(400, 'غير مسموح بالوصول إلى عنوان IP داخلي أو محجوز.');
    }
    return;
  }

  let addresses: LookupAddress[];
  try {
    addresses = await lookupFn(cleanHost);
  } catch {
    throw new ScrapeError(502, `تعذر العثور على النطاق (${cleanHost}). تأكد من صحة الرابط.`);
  }

  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new ScrapeError(502, `تعذر حل عنوان النطاق (${cleanHost}).`);
  }

  for (const entry of addresses) {
    if (!entry?.address || isPrivateOrReservedIp(entry.address)) {
      throw new ScrapeError(400, 'الرابط يشير إلى عنوان شبكة خاص غير مسموح بالوصول إليه.');
    }
  }
}

export function decodeHtmlEntities(input: string): string {
  const named: Record<string, string> = {
    '&nbsp;': ' ',
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&ndash;': '–',
    '&mdash;': '—',
    '&hellip;': '...',
    '&laquo;': '«',
    '&raquo;': '»',
    '&copy;': '©',
    '&reg;': '®',
  };

  return input
    .replace(
      /&(?:nbsp|amp|lt|gt|quot|apos|ndash|mdash|hellip|laquo|raquo|copy|reg);/gi,
      (match) => named[match.toLowerCase()] ?? match
    )
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return '';
      return String.fromCodePoint(code);
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return '';
      return String.fromCodePoint(code);
    });
}

function fallbackTitleFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./i, '');
    const lastSeg = parsed.pathname
      .split('/')
      .filter(Boolean)
      .pop();
    if (lastSeg) {
      const decoded = decodeURIComponent(lastSeg).replace(/[-_]+/g, ' ').trim();
      if (decoded && decoded.length >= 3 && decoded.length <= 80) {
        return `${decoded} — ${host}`;
      }
    }
    return `مقال تعليمي — ${host}`;
  } catch {
    return 'مقال / موقع تعليمي خارجي';
  }
}

function truncateContent(text: string): string {
  const clean = text.trim();
  if (clean.length <= MAX_SCRAPED_CONTENT_CHARS) return clean;
  return `${clean.slice(0, MAX_SCRAPED_CONTENT_CHARS).trim()}\n\n... [تم اختصار بقية الصفحة لتناسب سعة التخزين]`;
}

export function extractTitleAndTextFromHtml(
  html: string,
  fallbackUrl: string
): { title: string; content: string } {
  const raw = (html || '').trim();
  if (!raw) {
    return { title: fallbackTitleFromUrl(fallbackUrl), content: '' };
  }

  let extractedTitle = '';
  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch?.[1]) {
    extractedTitle = decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ''))
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (!extractedTitle) {
    const ogTitleMatch =
      raw.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
      raw.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
    if (ogTitleMatch?.[1]) {
      extractedTitle = decodeHtmlEntities(ogTitleMatch[1]).replace(/\s+/g, ' ').trim();
    }
  }

  let cleaned = raw
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, ' ')
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, ' ');

  // Preserve readable line structure across block elements and headings
  cleaned = cleaned
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*hr\s*\/?>/gi, '\n---\n')
    .replace(/<\/\s*(?:p|div|section|article|main|aside|header|footer|nav|h[1-6]|li|tr|blockquote|pre)\s*>/gi, '\n')
    .replace(/<\s*(?:h[1-6]|li|tr|p)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const decoded = decodeHtmlEntities(cleaned)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ');

  const lines = decoded
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const normalizedContent = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();

  if (!extractedTitle) {
    const h1Match = raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    if (h1Match?.[1]) {
      extractedTitle = decodeHtmlEntities(h1Match[1].replace(/<[^>]+>/g, ''))
        .replace(/\s+/g, ' ')
        .trim();
    }
  }

  return {
    title: extractedTitle || fallbackTitleFromUrl(fallbackUrl),
    content: truncateContent(normalizedContent),
  };
}

function looksLikeBlockedOrErrorBody(text: string): boolean {
  const sample = (text || '').trim().slice(0, 1200).toLowerCase();
  if (!sample || sample.length < 40) return true;
  const blockMarkers = [
    'warning: target url returned error',
    'attention required! | cloudflare',
    'just a moment...',
    'enable javascript and cookies to continue',
    'access denied',
    '403 forbidden',
    '404 not found',
    'request blocked',
  ];
  return blockMarkers.some((marker) => sample.includes(marker)) && text.trim().length < 800;
}

export function cleanJinaReaderOutput(
  rawText: string,
  fallbackUrl: string
): { title: string; content: string } {
  const normalized = (rawText || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return { title: fallbackTitleFromUrl(fallbackUrl), content: '' };
  }

  const lines = normalized.split('\n');
  let title = '';
  const bodyLines: string[] = [];
  let inHeader = true;

  for (const line of lines) {
    const trimmed = line.trim();
    if (inHeader) {
      if (/^Title:\s*/i.test(trimmed)) {
        title = trimmed.replace(/^Title:\s*/i, '').trim();
        continue;
      }
      if (/^(?:URL Source|Published Time|Warning|Markdown Content):\s*/i.test(trimmed)) {
        if (/^Markdown Content:/i.test(trimmed)) {
          inHeader = false;
        }
        continue;
      }
      if (trimmed === '') {
        continue;
      }
      inHeader = false;
    }
    bodyLines.push(line);
  }

  const body = bodyLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return {
    title: title || fallbackTitleFromUrl(fallbackUrl),
    content: truncateContent(body),
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  fetchFn: typeof fetch
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SCRAPE_TIMEOUT_MS);
  try {
    return await fetchFn(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDirectWithSafeRedirects(
  startUrl: string,
  fetchFn: typeof fetch,
  lookupFn: HostLookupFn
): Promise<globalThis.Response> {
  let currentUrl = startUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const parsed = new URL(currentUrl);
    await assertPublicHostname(parsed.hostname, lookupFn);

    const resp = await fetchWithTimeout(
      currentUrl,
      {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.7',
          'Accept-Language': 'ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      },
      fetchFn
    );

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        return resp;
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = validateScrapeTargetUrl(nextUrl);
      continue;
    }

    return resp;
  }

  throw new ScrapeError(502, 'تجاوز الموقع الحد الأقصى لعمليات إعادة التوجيه (Redirects).');
}

export async function scrapeExternalSource(params: {
  url: unknown;
  fetchFn?: typeof fetch;
  lookupFn?: HostLookupFn;
}): Promise<ScrapeSourceResult> {
  const fetchFn = params.fetchFn ?? fetch;
  const lookupFn = params.lookupFn ?? defaultLookup;

  const validatedUrl = validateScrapeTargetUrl(params.url);
  const parsed = new URL(validatedUrl);
  await assertPublicHostname(parsed.hostname, lookupFn);

  // 1. Primary path: Jina Reader API
  const jinaUrl = `https://r.jina.ai/${encodeURIComponent(validatedUrl)}`;
  try {
    const jinaResp = await fetchWithTimeout(
      jinaUrl,
      {
        method: 'GET',
        headers: {
          Accept: 'text/plain',
          'X-Retain-Images': 'none',
        },
      },
      fetchFn
    );

    if (jinaResp.ok) {
      const rawJina = await jinaResp.text();
      const parsedJina = cleanJinaReaderOutput(rawJina, validatedUrl);
      if (parsedJina.content && !looksLikeBlockedOrErrorBody(parsedJina.content)) {
        return {
          title: parsedJina.title,
          content: parsedJina.content,
          url: validatedUrl,
          sourceType: 'web_article',
        };
      }
    }
  } catch {
    // Fall through to direct server-side HTML fetch
  }

  // 2. Fallback path: Direct server-side fetch + HTML stripping (e.g. moe.gov.eg firewalls)
  let directResp: globalThis.Response;
  try {
    directResp = await fetchDirectWithSafeRedirects(validatedUrl, fetchFn, lookupFn);
  } catch (err) {
    if (err instanceof ScrapeError) {
      throw err;
    }
    throw new ScrapeError(
      502,
      'تعذر الاتصال بالموقع الخارجي أو حظر الموقع طلب الجلب. يمكنك نسخ النص ولصقه يدوياً في خانة محتوى المصدر.'
    );
  }

  if (!directResp.ok) {
    throw new ScrapeError(
      502,
      `رفض الموقع الخارجي الطلب (HTTP ${directResp.status}). يمكنك نسخ نص المقال ولصقه يدوياً.`
    );
  }

  const contentType = (directResp.headers.get('content-type') || '').toLowerCase();
  if (
    contentType &&
    !contentType.includes('text/') &&
    !contentType.includes('html') &&
    !contentType.includes('xml') &&
    !contentType.includes('json')
  ) {
    throw new ScrapeError(
      422,
      'هذا الرابط يشير إلى ملف غير نصي (مثل PDF أو صورة أو وسائط). يرجى تحميل الملف ورفعه من قسم الملفات.'
    );
  }

  const rawBody = await directResp.text();
  const isPlain = contentType.includes('text/plain') && !/<html|<body/i.test(rawBody);
  const extracted = isPlain
    ? {
        title: fallbackTitleFromUrl(validatedUrl),
        content: truncateContent(rawBody.replace(/\r\n/g, '\n').trim()),
      }
    : extractTitleAndTextFromHtml(rawBody, validatedUrl);

  if (!extracted.content || extracted.content.length < 30) {
    throw new ScrapeError(
      422,
      'لم يتم العثور على نص قابل للقراءة داخل الصفحة (قد تعتمد الصفحة بالكامل على JavaScript أو محمية بجدار حماية).'
    );
  }

  return {
    title: extracted.title,
    content: extracted.content,
    url: validatedUrl,
    sourceType: 'web_article',
  };
}
