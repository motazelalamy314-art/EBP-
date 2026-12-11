const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const YOUTUBE_TIMEOUT_MS = 15_000;
export const MAX_YOUTUBE_TRANSCRIPT_CHARS = 120_000;

export const YOUTUBE_NO_CAPTIONS_MESSAGE =
  'الفيديو ده مفهوش ترجمة أو نص مكتوب متاح، ارفع ملف PDF أو ملخص الدرس مكانه';

export interface YouTubeCaptionTrack {
  baseUrl: string;
  languageCode?: string;
  vssId?: string;
  kind?: string;
  name?: { simpleText?: string; runs?: Array<{ text?: string }> };
}

export interface YouTubeTranscriptResult {
  title: string;
  description: string;
  transcript: string;
  content: string;
  url: string;
  videoId: string;
  languageCode: string;
  durationSeconds?: number;
  lengthSeconds?: number;
  chunksCount?: number;
  hasMoreChunks?: boolean;
  chunkStartSec?: number;
  chunkEndSec?: number;
  sourceType: 'youtube';
}

export class YouTubeTranscriptError extends Error {
  status: number;
  captionsDisabled: boolean;
  retryDelayMs?: number;

  constructor(
    status: number,
    message: string,
    captionsDisabled = false,
    retryDelayMs?: number
  ) {
    super(message);
    this.name = 'YouTubeTranscriptError';
    this.status = status;
    this.captionsDisabled = captionsDisabled;
    this.retryDelayMs = retryDelayMs;
  }
}

export function isAllowedYouTubeHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return (
    host === 'youtu.be' ||
    host === 'www.youtu.be' ||
    host === 'youtube.com' ||
    host.endsWith('.youtube.com') ||
    host === 'youtube-nocookie.com' ||
    host.endsWith('.youtube-nocookie.com')
  );
}

export function extractYouTubeVideoId(rawUrl: unknown): {
  videoId: string;
  canonicalUrl: string;
} {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new YouTubeTranscriptError(400, 'يرجى إدخال رابط فيديو يوتيوب صالح.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new YouTubeTranscriptError(
      400,
      'صيغة رابط يوتيوب غير صالحة. يجب أن يبدأ بـ http:// أو https://'
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new YouTubeTranscriptError(
      400,
      'يجب أن يبدأ رابط يوتيوب بـ http:// أو https://'
    );
  }

  if (!isAllowedYouTubeHost(parsed.hostname)) {
    throw new YouTubeTranscriptError(
      400,
      'الرابط المدخل ليس رابط يوتيوب صالحاً.'
    );
  }

  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  let candidate = '';
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    candidate = segments[0] || '';
  } else {
    const vParam = parsed.searchParams.get('v');
    if (vParam) {
      candidate = vParam;
    } else if (
      segments.length >= 2 &&
      ['shorts', 'embed', 'live', 'v'].includes(segments[0].toLowerCase())
    ) {
      candidate = segments[1];
    }
  }

  const cleanId = candidate.trim();
  if (!/^[A-Za-z0-9_-]{11}$/.test(cleanId)) {
    throw new YouTubeTranscriptError(
      400,
      'تعذر استخراج معرف فيديو يوتيوب (Video ID) من الرابط.'
    );
  }

  return {
    videoId: cleanId,
    canonicalUrl: `https://www.youtube.com/watch?v=${cleanId}`,
  };
}

export function validateCaptionTrackUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new YouTubeTranscriptError(502, YOUTUBE_NO_CAPTIONS_MESSAGE, true);
  }

  if (parsed.protocol !== 'https:') {
    throw new YouTubeTranscriptError(502, YOUTUBE_NO_CAPTIONS_MESSAGE, true);
  }

  const host = parsed.hostname.toLowerCase();
  const isAllowed =
    host === 'youtube.com' ||
    host.endsWith('.youtube.com') ||
    host === 'googlevideo.com' ||
    host.endsWith('.googlevideo.com');

  if (!isAllowed) {
    throw new YouTubeTranscriptError(502, YOUTUBE_NO_CAPTIONS_MESSAGE, true);
  }

  return parsed.toString();
}

export function decodeHtmlEntities(text: string): string {
  let decoded = text;
  // Decode up to twice to handle double-encoded caption XML entities
  for (let pass = 0; pass < 2; pass += 1) {
    const next = decoded
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&apos;/gi, "'")
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/gi, ' ')
      .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
        const code = Number.parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
      })
      .replace(/&#(\d+);/g, (_m, num: string) => {
        const code = Number.parseInt(num, 10);
        return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
      });
    if (next === decoded) break;
    decoded = next;
  }
  return decoded;
}

export function extractBalancedJsonAfterMarker(
  source: string,
  markers: string[]
): Record<string, unknown> | null {
  for (const marker of markers) {
    const markerIdx = source.indexOf(marker);
    if (markerIdx === -1) continue;

    const braceStart = source.indexOf('{', markerIdx + marker.length - 1);
    if (braceStart === -1) continue;

    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = braceStart; i < source.length; i += 1) {
      const ch = source[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          const jsonSlice = source.slice(braceStart, i + 1);
          try {
            const parsed = JSON.parse(jsonSlice) as unknown;
            if (parsed && typeof parsed === 'object') {
              return parsed as Record<string, unknown>;
            }
          } catch {
            // Try next marker
          }
          break;
        }
      }
    }
  }
  return null;
}

export function rankCaptionTracks(
  tracks: YouTubeCaptionTrack[]
): YouTubeCaptionTrack[] {
  if (!Array.isArray(tracks) || tracks.length === 0) return [];

  const validTracks = tracks.filter(
    (t) => t && typeof t.baseUrl === 'string' && t.baseUrl.trim().length > 0
  );
  if (validTracks.length === 0) return [];

  const scoreTrack = (track: YouTubeCaptionTrack): number => {
    const lang = (track.languageCode || '').toLowerCase();
    const vss = (track.vssId || '').toLowerCase();
    const isAsr = track.kind === 'asr' || vss.startsWith('a.');

    if ((lang === 'ar' || lang.startsWith('ar-')) && !isAsr) return 100;
    if (vss === 'a.ar' || lang === 'ar' || lang.startsWith('ar-')) return 90;
    if ((lang === 'en' || lang.startsWith('en-')) && !isAsr) return 70;
    if (vss === 'a.en' || lang === 'en' || lang.startsWith('en-')) return 60;
    if (!isAsr) return 40;
    return 20;
  };

  return [...validTracks].sort((a, b) => scoreTrack(b) - scoreTrack(a));
}

export function selectBestCaptionTrack(
  tracks: YouTubeCaptionTrack[]
): YouTubeCaptionTrack | null {
  return rankCaptionTracks(tracks)[0] || null;
}

export function parseYouTubeTranscriptPayload(rawBody: string): string {
  const trimmed = (rawBody || '').trim();
  if (!trimmed) return '';

  // Format 1: json3 transcript
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        events?: Array<{
          segs?: Array<{ utf8?: string }>;
        }>;
      };
      if (Array.isArray(parsed.events)) {
        const lines: string[] = [];
        for (const ev of parsed.events) {
          if (!Array.isArray(ev?.segs)) continue;
          const line = ev.segs
            .map((seg) => (typeof seg?.utf8 === 'string' ? seg.utf8 : ''))
            .join('')
            .replace(/\s+/g, ' ')
            .trim();
          if (line && line !== '\n') {
            lines.push(line);
          }
        }
        return normalizeTranscriptLines(lines);
      }
    } catch {
      // Fall through to XML parser
    }
  }

  // Format 2: YouTube XML (<transcript><text>...</text></transcript> or <timedtext><p><s>...</s></p></timedtext>)
  const segments: string[] = [];
  const textTagRegex = /<(?:text|p)\b[^>]*>([\s\S]*?)<\/(?:text|p)>/gi;
  let match: RegExpExecArray | null;
  while ((match = textTagRegex.exec(trimmed)) !== null) {
    const inner = match[1].replace(/<[^>]+>/g, ' ');
    const clean = decodeHtmlEntities(inner).replace(/\s+/g, ' ').trim();
    if (clean) segments.push(clean);
  }

  if (segments.length > 0) {
    return normalizeTranscriptLines(segments);
  }

  const sTagRegex = /<s\b[^>]*>([\s\S]*?)<\/s>/gi;
  while ((match = sTagRegex.exec(trimmed)) !== null) {
    const clean = decodeHtmlEntities(match[1].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (clean) segments.push(clean);
  }

  if (segments.length > 0) {
    return normalizeTranscriptLines(segments);
  }

  return '';
}

function normalizeTranscriptLines(lines: string[]): string {
  const deduped: string[] = [];
  for (const raw of lines) {
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    if (deduped[deduped.length - 1] === clean) continue;
    deduped.push(clean);
  }

  // Group every ~6 spoken segments into readable paragraphs for clean LLM comprehension
  const paragraphs: string[] = [];
  for (let i = 0; i < deduped.length; i += 6) {
    paragraphs.push(deduped.slice(i, i + 6).join(' '));
  }

  return paragraphs.join('\n\n').slice(0, MAX_YOUTUBE_TRANSCRIPT_CHARS).trim();
}

function extractHtmlMetaTitleAndDescription(html: string): {
  title: string;
  description: string;
} {
  const ogTitle =
    html.match(/<meta\s+(?:property|name)=["']og:title["']\s+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta\s+content=["']([^"']+)["']\s+(?:property|name)=["']og:title["']/i)?.[1] ||
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ||
    '';
  const cleanTitle = decodeHtmlEntities(ogTitle)
    .replace(/\s*-\s*YouTube\s*$/i, '')
    .trim();

  const metaDesc =
    html.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i)?.[1] ||
    html.match(/<meta\s+content=["']([^"']*)["']\s+name=["']description["']/i)?.[1] ||
    '';
  const cleanDesc = decodeHtmlEntities(metaDesc).trim();

  return { title: cleanTitle, description: cleanDesc };
}

const EXTERNAL_FETCH_TIMEOUT_MS = 25_000;
export const GEMINI_VIDEO_TIMEOUT_MS = 65_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  fetchFn: typeof fetch,
  timeoutMs = YOUTUBE_TIMEOUT_MS
): Promise<Response> {
  const safeTimeoutMs = Math.min(
    Math.max(1000, timeoutMs),
    GEMINI_VIDEO_TIMEOUT_MS
  );
  if (
    typeof AbortSignal !== 'undefined' &&
    typeof AbortSignal.timeout === 'function'
  ) {
    return await fetchFn(url, {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(safeTimeoutMs),
    });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), safeTimeoutMs);
  try {
    return await fetchFn(url, {
      ...init,
      signal: init.signal ?? controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchYouTubeTranscript(params: {
  url: unknown;
  fetchFn?: typeof fetch;
}): Promise<YouTubeTranscriptResult> {
  const fetchImpl = params.fetchFn || fetch;
  const { videoId, canonicalUrl } = extractYouTubeVideoId(params.url);

  let title = '';
  let description = '';
  let captionTracks: YouTubeCaptionTrack[] = [];
  let innertubeApiKey = '';
  let innertubeClientVersion = '2.20250101.00.00';

  // Step 1: Fetch watch page & parse ytInitialPlayerResponse
  try {
    const watchResp = await fetchWithTimeout(
      `${canonicalUrl}&hl=ar&bpctr=9999999999`,
      {
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          'Accept-Language': 'ar,en;q=0.9',
          Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+999',
        },
      },
      fetchImpl
    );

    if (watchResp.ok) {
      const html = await watchResp.text();
      const metaFallback = extractHtmlMetaTitleAndDescription(html);
      title = metaFallback.title;
      description = metaFallback.description;

      innertubeApiKey =
        html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] || '';
      innertubeClientVersion =
        html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] ||
        innertubeClientVersion;

      const playerResp = extractBalancedJsonAfterMarker(html, [
        'var ytInitialPlayerResponse =',
        'window["ytInitialPlayerResponse"] =',
        'ytInitialPlayerResponse =',
      ]);

      if (playerResp) {
        const videoDetails = playerResp.videoDetails as
          | { title?: string; shortDescription?: string }
          | undefined;
        if (typeof videoDetails?.title === 'string' && videoDetails.title.trim()) {
          title = videoDetails.title.trim();
        }
        if (
          typeof videoDetails?.shortDescription === 'string' &&
          videoDetails.shortDescription.trim()
        ) {
          description = videoDetails.shortDescription.trim();
        }

        const captionsObj = playerResp.captions as
          | {
              playerCaptionsTracklistRenderer?: {
                captionTracks?: YouTubeCaptionTrack[];
              };
            }
          | undefined;
        const rawTracks =
          captionsObj?.playerCaptionsTracklistRenderer?.captionTracks;
        if (Array.isArray(rawTracks)) {
          captionTracks = rawTracks;
        }
      }
    }
  } catch {
    // Continue to Innertube / oEmbed fallbacks
  }

  // Step 2: Direct Innertube player endpoint (works with Android context even without watch HTML key)
  if (captionTracks.length === 0) {
    const innertubeEndpoint = innertubeApiKey
      ? `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(
          innertubeApiKey
        )}`
      : 'https://www.youtube.com/youtubei/v1/player';

    const contexts = [
      {
        client: {
          clientName: 'ANDROID',
          clientVersion: '20.10.38',
          hl: 'ar',
        },
      },
      ...(innertubeApiKey
        ? [
            {
              client: {
                clientName: 'WEB',
                clientVersion: innertubeClientVersion,
                hl: 'ar',
              },
            },
          ]
        : []),
    ];

    for (const ctx of contexts) {
      try {
        const innertubeResp = await fetchWithTimeout(
          innertubeEndpoint,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': BROWSER_USER_AGENT,
              'Accept-Language': 'ar,en;q=0.9',
            },
            body: JSON.stringify({ videoId, context: ctx }),
          },
          fetchImpl
        );
        if (!innertubeResp.ok) continue;

        const data = (await innertubeResp.json()) as {
          videoDetails?: { title?: string; shortDescription?: string };
          captions?: {
            playerCaptionsTracklistRenderer?: {
              captionTracks?: YouTubeCaptionTrack[];
            };
          };
        };

        if (!title && typeof data?.videoDetails?.title === 'string') {
          title = data.videoDetails.title.trim();
        }
        if (
          !description &&
          typeof data?.videoDetails?.shortDescription === 'string'
        ) {
          description = data.videoDetails.shortDescription.trim();
        }
        const tracks =
          data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
        if (Array.isArray(tracks) && tracks.length > 0) {
          captionTracks = tracks;
          break;
        }
      } catch {
        // Try next client context
      }
    }
  }

  // Step 3: oEmbed fallback for clean title if still empty
  if (!title) {
    try {
      const oembedResp = await fetchWithTimeout(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(
          canonicalUrl
        )}&format=json`,
        { method: 'GET' },
        fetchImpl
      );
      if (oembedResp.ok) {
        const oe = (await oembedResp.json()) as { title?: string };
        if (typeof oe?.title === 'string' && oe.title.trim()) {
          title = oe.title.trim();
        }
      }
    } catch {
      // Ignore oEmbed failure
    }
  }

  const chosenTrack = selectBestCaptionTrack(captionTracks);
  let transcript = '';
  let languageCode = chosenTrack?.languageCode || '';

  if (chosenTrack?.baseUrl) {
    const safeTrackUrl = validateCaptionTrackUrl(chosenTrack.baseUrl);
    const jsonUrl = safeTrackUrl.includes('fmt=')
      ? safeTrackUrl
      : `${safeTrackUrl}&fmt=json3`;

    try {
      const capResp = await fetchWithTimeout(
        jsonUrl,
        {
          method: 'GET',
          headers: {
            'User-Agent': BROWSER_USER_AGENT,
            'Accept-Language': 'ar,en;q=0.9',
          },
        },
        fetchImpl
      );
      if (capResp.ok) {
        const capBody = await capResp.text();
        transcript = parseYouTubeTranscriptPayload(capBody);
      }
    } catch {
      // Retry raw XML URL without fmt=json3 below
    }

    if (!transcript) {
      try {
        const xmlResp = await fetchWithTimeout(
          safeTrackUrl,
          {
            method: 'GET',
            headers: {
              'User-Agent': BROWSER_USER_AGENT,
              'Accept-Language': 'ar,en;q=0.9',
            },
          },
          fetchImpl
        );
        if (xmlResp.ok) {
          const xmlBody = await xmlResp.text();
          transcript = parseYouTubeTranscriptPayload(xmlBody);
        }
      } catch {
        // Handled below
      }
    }
  }

  // Step 4: Public timedtext endpoint fallback (ar, a.ar, en, a.en)
  if (!transcript) {
    const timedTextCandidates = [
      { lang: 'ar', extra: '' },
      { lang: 'ar', extra: '&kind=asr' },
      { lang: 'en', extra: '' },
      { lang: 'en', extra: '&kind=asr' },
    ];
    for (const candidate of timedTextCandidates) {
      try {
        const ttResp = await fetchWithTimeout(
          `https://www.youtube.com/api/timedtext?v=${encodeURIComponent(
            videoId
          )}&lang=${candidate.lang}${candidate.extra}`,
          {
            method: 'GET',
            headers: { 'User-Agent': BROWSER_USER_AGENT },
          },
          fetchImpl
        );
        if (!ttResp.ok) continue;
        const body = await ttResp.text();
        const parsed = parseYouTubeTranscriptPayload(body);
        if (parsed) {
          transcript = parsed;
          languageCode = candidate.lang;
          break;
        }
      } catch {
        // Try next candidate
      }
    }
  }

  // Step 5: Free Jina Reader fallback for YouTube page description/transcript
  if (!transcript) {
    try {
      const jinaResp = await fetchWithTimeout(
        `https://r.jina.ai/${canonicalUrl}`,
        {
          method: 'GET',
          headers: {
            Accept: 'text/plain',
            'X-Retain-Images': 'none',
          },
        },
        fetchImpl
      );
      if (jinaResp.ok) {
        const rawJina = await jinaResp.text();
        const parsedJina = parseYouTubeJinaReaderOutput(rawJina);
        if (!title && parsedJina.title) {
          title = parsedJina.title;
        }
        if (parsedJina.text) {
          transcript = parsedJina.text;
          languageCode = /[\u0600-\u06FF]/.test(parsedJina.text) ? 'ar' : 'en';
        }
      }
    } catch {
      // Fall through to captions-disabled error / Gemini free-tier fallback
    }
  }

  if (!transcript || transcript.replace(/\s+/g, '').length < 10) {
    throw new YouTubeTranscriptError(422, YOUTUBE_NO_CAPTIONS_MESSAGE, true);
  }

  const finalTitle = title || 'شرح فيديو يوتيوب';
  const cleanDescription = description.slice(0, 2000).trim();
  const langLabel = languageCode
    ? languageCode.startsWith('ar')
      ? 'العربية'
      : languageCode.startsWith('en')
      ? 'الإنجليزية'
      : languageCode
    : 'غير محدد';

  const sections = [
    `عنوان الفيديو: ${finalTitle}`,
    cleanDescription ? `وصف الفيديو:\n${cleanDescription}` : '',
    `النص الكامل لمحتوى الفيديو (${langLabel}):\n${transcript}`,
  ].filter(Boolean);

  const content = sections.join('\n\n').slice(0, MAX_YOUTUBE_TRANSCRIPT_CHARS);

  return {
    title: finalTitle,
    description: cleanDescription,
    transcript,
    content,
    url: canonicalUrl,
    videoId,
    languageCode: languageCode || 'ar',
    sourceType: 'youtube',
  };
}

export function parseYouTubeJinaReaderOutput(rawText: string): {
  title: string;
  text: string;
} {
  const normalized = (rawText || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return { title: '', text: '' };
  }
  if (/^(?:<!doctype|<html\b|<head\b|<body\b)/i.test(normalized) || /ytInitialPlayerResponse/i.test(normalized)) {
    return { title: '', text: '' };
  }

  const lines = normalized.split('\n');
  let title = '';
  let hasTargetErrorWarning = false;
  let inHeader = true;
  const bodyLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (inHeader) {
      if (/^Title:\s*/i.test(trimmed)) {
        title = trimmed
          .replace(/^Title:\s*/i, '')
          .replace(/\s*-\s*YouTube\s*$/i, '')
          .trim();
        continue;
      }
      if (/^Warning:\s*Target URL returned error/i.test(trimmed)) {
        hasTargetErrorWarning = true;
        continue;
      }
      if (/^(?:URL Source|Published Time|Warning|Markdown Content):\s*/i.test(trimmed)) {
        if (/^Markdown Content:/i.test(trimmed)) {
          inHeader = false;
        }
        continue;
      }
      if (!trimmed) continue;
      inHeader = false;
    }
    bodyLines.push(trimmed);
  }

  if (hasTargetErrorWarning) {
    return { title, text: '' };
  }

  const boilerplateRegex =
    /^(?:Back|Skip navigation|Search|Search with your voice|Sign in|YouTube Home|Home|Shorts|Subscriptions|Library|History|Watch later|Liked videos|Show more|Show less|Transcript|Share|Save|Download|Subscribe|Subscribed|Comments?|\d+\s+views?)$/i;

  const meaningfulLines = bodyLines.filter((line) => {
    if (!line || line.length < 4) return false;
    if (boilerplateRegex.test(line)) return false;
    if (/^!?\[(?:[^\]]*)\]\(https?:\/\/(?:www\.)?youtube\.com\/[^)]*\)$/i.test(line)) {
      return false;
    }
    if (/^\[(?:Sign in|YouTube Home|Video \d+)\]/i.test(line)) {
      return false;
    }
    return true;
  });

  const joined = meaningfulLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Require enough non-chrome text so a YouTube login shell is never misclassified as content
  if (joined.replace(/\s+/g, '').length < 120) {
    return { title, text: '' };
  }

  return {
    title,
    text: joined.slice(0, MAX_YOUTUBE_TRANSCRIPT_CHARS),
  };
}

export async function fetchYouTubeOEmbedTitle(params: {
  url: string;
  fetchFn?: typeof fetch;
}): Promise<string> {
  const fetchImpl = params.fetchFn || fetch;
  try {
    const resp = await fetchWithTimeout(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(
        params.url
      )}&format=json`,
      { method: 'GET' },
      fetchImpl,
      3_500
    );
    if (!resp.ok) return '';
    const data = (await resp.json()) as { title?: unknown };
    return typeof data?.title === 'string' ? data.title.trim() : '';
  } catch {
    return '';
  }
}

export const YOUTUBE_EXTRACT_PROMPT =
  'قم بتفريغ الكلام المنطوق والنص الظاهر على السبورة/الشاشة في الفيديو حرفياً كما ورد بالضبط بدون تلخيص أو تقسيم إلى دروس أو فروع أو إضافة أي معلومات من خارج الفيديو.';

export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
export const GEMINI_YOUTUBE_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_YOUTUBE_FALLBACK_MODELS = [
  'gemini-3-flash',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
] as const;

function extractGeminiResponseText(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const root = data as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: unknown; thought?: unknown }>;
      };
    }>;
  };
  const parts = root.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((p) => p && !p.thought && typeof p.text === 'string')
    .map((p) => String(p.text))
    .join('')
    .trim();
}

function parseGeminiUpstreamErrorMessage(rawBody: string, status: number): string {
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: { message?: string; status?: string } | string;
    };
    const msg =
      typeof parsed?.error === 'string'
        ? parsed.error.trim()
        : typeof parsed?.error?.message === 'string'
        ? parsed.error.message.trim()
        : '';
    if (status === 401 || status === 403) {
      return `Gemini API (${status}): ${msg || 'مفتاح GEMINI_API_KEY غير صالح أو غير مفعّل في Secrets.'}`;
    }
    if (status === 429) {
      return `Gemini API (429): ${msg || 'تم تجاوز حد الطلبات المسموح حالياً. حاول مرة أخرى بعد لحظات.'}`;
    }
    if (msg) {
      return `Gemini API (${status}): ${msg}`;
    }
  } catch {
    // Non-JSON error body
  }
  const snippet = (rawBody || '').trim().slice(0, 220);
  return snippet
    ? `Gemini API (HTTP ${status}): ${snippet}`
    : `تعذر تحليل الفيديو عبر Google Gemini API (HTTP ${status}).`;
}

function parseGeminiRetryDelayMs(rawBody: string): number | undefined {
  const parseDelayString = (raw: string): number | undefined => {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const minSecMatch = trimmed.match(/^(\d+)m(\d+(?:\.\d+)?)s$/i);
    if (minSecMatch) {
      const secs = Number(minSecMatch[1]) * 60 + Number(minSecMatch[2]);
      if (Number.isFinite(secs) && secs > 0) {
        return Math.min(Math.max(Math.ceil(secs * 1000) + 1500, 5_000), 120_000);
      }
    }
    const secMatch = trimmed.match(/^(\d+(?:\.\d+)?)s$/i);
    if (secMatch) {
      const secs = Number(secMatch[1]);
      if (Number.isFinite(secs) && secs > 0) {
        return Math.min(Math.max(Math.ceil(secs * 1000) + 1500, 5_000), 120_000);
      }
    }
    return undefined;
  };

  try {
    const parsed = JSON.parse(rawBody) as {
      error?: {
        message?: string;
        details?: Array<{ retryDelay?: unknown }>;
      };
    };
    const details = parsed?.error?.details;
    if (Array.isArray(details)) {
      for (const detail of details) {
        if (detail && typeof detail.retryDelay === 'string') {
          const parsedMs = parseDelayString(detail.retryDelay);
          if (parsedMs) return parsedMs;
        }
      }
    }
    const msg = parsed?.error?.message || '';
    const msgMatch = msg.match(/retry\s+in\s+(\d+(?:\.\d+)?)\s*s/i);
    if (msgMatch) {
      const secs = Number(msgMatch[1]);
      if (Number.isFinite(secs) && secs > 0) {
        return Math.min(Math.max(Math.ceil(secs * 1000) + 1500, 5_000), 120_000);
      }
    }
  } catch {
    // Try regex directly on raw text
  }

  const rawMatch = (rawBody || '').match(
    /(?:retryDelay["':\s]+|retry\s+in\s+)(\d+(?:\.\d+)?)\s*s/i
  );
  if (rawMatch) {
    const secs = Number(rawMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(Math.max(Math.ceil(secs * 1000) + 1500, 5_000), 120_000);
    }
  }
  return undefined;
}

function inferTitleFromNotes(notes: string): string {
  const lines = notes
    .split(/\r?\n/)
    .map((line) => line.replace(/^#{1,6}\s*/, '').replace(/\*\*/g, '').trim())
    .filter((line) => line.length >= 4 && line.length <= 120);
  return lines[0] || 'شرح فيديو يوتيوب';
}

export const YOUTUBE_CHUNK_DURATION_SECONDS = 1500;
export const YOUTUBE_PROACTIVE_CHUNK_THRESHOLD_SECONDS = 1800;
export const MAX_YOUTUBE_GEMINI_CHUNKS = 12;
export const YOUTUBE_INTER_CHUNK_DELAY_MS = 65_000;

export interface YoutubeVideoChunkRange {
  chunkIndex: number;
  startSec: number;
  endSec: number;
}

export function parseYouTubeDurationSeconds(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Number(raw.trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(parsed);
    }
  }
  return undefined;
}

export function buildYoutubeChunkOffsets(
  lengthSeconds?: number
): YoutubeVideoChunkRange[] {
  if (
    typeof lengthSeconds === 'number' &&
    Number.isFinite(lengthSeconds) &&
    lengthSeconds > 0
  ) {
    const totalClamped = Math.min(
      Math.ceil(lengthSeconds),
      MAX_YOUTUBE_GEMINI_CHUNKS * YOUTUBE_CHUNK_DURATION_SECONDS
    );
    const chunks: YoutubeVideoChunkRange[] = [];
    for (
      let startSec = 0, idx = 1;
      startSec < totalClamped && idx <= MAX_YOUTUBE_GEMINI_CHUNKS;
      startSec += YOUTUBE_CHUNK_DURATION_SECONDS, idx += 1
    ) {
      const endSec = Math.min(
        totalClamped,
        startSec + YOUTUBE_CHUNK_DURATION_SECONDS
      );
      if (chunks.length > 0 && endSec - startSec < 10) {
        break;
      }
      chunks.push({ chunkIndex: idx, startSec, endSec });
    }
    if (chunks.length > 0) {
      return chunks;
    }
  }

  return Array.from({ length: MAX_YOUTUBE_GEMINI_CHUNKS }, (_, idx) => ({
    chunkIndex: idx + 1,
    startSec: idx * YOUTUBE_CHUNK_DURATION_SECONDS,
    endSec: (idx + 1) * YOUTUBE_CHUNK_DURATION_SECONDS,
  }));
}

export function isGeminiTokenLimitError(err: unknown): boolean {
  if (!(err instanceof YouTubeTranscriptError)) return false;
  if (err.status !== 400 && err.status !== 429) return false;
  return /exceeds the maximum number of tokens|maximum number of tokens allowed|input token count|1048576|250000|input_token_count|generate_content_free_tier_input_token_count|tokens per min|token count|context length/i.test(
    err.message
  );
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function extractYouTubeVideoWithGemini(params: {
  apiKey: string | undefined;
  youtubeUrl: string;
  title?: string;
  videoId?: string;
  lengthSeconds?: number;
  startSec?: number;
  endSec?: number;
  singleChunkMode?: boolean;
  diagnosticPrefix?: string;
  prompt?: string;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
}): Promise<
  YouTubeTranscriptResult & {
    model: string;
    provider: string;
    source: 'gemini-video';
  }
> {
  const apiKey = (params.apiKey || '').trim();
  const diagPrefix = (params.diagnosticPrefix || '').trim();
  if (!apiKey) {
    throw new YouTubeTranscriptError(
      503,
      `${diagPrefix ? `${diagPrefix} — ` : ''}مفتاح GEMINI_API_KEY غير مُعدّ على الخادم لتفريغ فيديو يوتيوب مباشرة.`,
      true
    );
  }

  const { videoId: extractedId, canonicalUrl } = extractYouTubeVideoId(params.youtubeUrl);
  const videoId = params.videoId || extractedId;
  const fetchImpl = params.fetchFn || fetch;
  const sleepImpl = params.sleepFn || defaultSleep;
  const basePrompt = params.prompt?.trim() || YOUTUBE_EXTRACT_PROMPT;

  const callSingleModel = async (
    modelName: string,
    requestBody: Record<string, unknown>
  ): Promise<{ text: string; model: string }> => {
    const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(
      modelName
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    let resp: Response;
    try {
      resp = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'aistudio-build',
          },
          body: JSON.stringify(requestBody),
        },
        fetchImpl,
        GEMINI_VIDEO_TIMEOUT_MS
      );
    } catch (fetchErr) {
      const rawReason =
        fetchErr instanceof Error && fetchErr.message
          ? fetchErr.message
          : String(fetchErr || '');
      const isAbort =
        fetchErr instanceof Error &&
        (fetchErr.name === 'AbortError' ||
          fetchErr.name === 'TimeoutError' ||
          /abort|timeout|timed out/i.test(rawReason));
      const detail = isAbort
        ? `استغرق تفريغ الفيديو وقتاً طويلاً عبر Google Gemini API (Timeout ${Math.round(
            GEMINI_VIDEO_TIMEOUT_MS / 1000
          )}s). جرب فيديو أقصر أو ارفع ملخص الدرس بصيغة PDF.`
        : `تعذر الاتصال بخادم Google Gemini API: ${rawReason || 'خطأ في الشبكة'}`;
      throw new YouTubeTranscriptError(
        isAbort ? 504 : 502,
        diagPrefix ? `${diagPrefix}; ${detail}` : detail
      );
    }

    const rawText = await resp.text();
    if (!resp.ok) {
      const retryDelayMs =
        resp.status === 429 ? parseGeminiRetryDelayMs(rawText) : undefined;
      throw new YouTubeTranscriptError(
        resp.status,
        parseGeminiUpstreamErrorMessage(rawText, resp.status),
        false,
        retryDelayMs
      );
    }

    let data: unknown;
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new YouTubeTranscriptError(
        502,
        'تعذر تحليل استجابة Google Gemini API بصيغة JSON.'
      );
    }

    const text = extractGeminiResponseText(data).trim();
    if (!text) {
      throw new YouTubeTranscriptError(
        502,
        diagPrefix
          ? `${diagPrefix} and GEMINI_API_KEY returned empty output.`
          : 'YouTube blocked server captions and GEMINI_API_KEY returned empty output.'
      );
    }

    return { text, model: modelName };
  };

  const callWithModelFallback = async (
    requestBody: Record<string, unknown>
  ): Promise<{ text: string; model: string }> => {
    try {
      return await callSingleModel(GEMINI_YOUTUBE_MODEL, requestBody);
    } catch (err) {
      if (
        err instanceof YouTubeTranscriptError &&
        (err.status === 404 || err.status === 503 || err.status === 504)
      ) {
        let lastErr: unknown = err;
        for (const fallbackModel of GEMINI_YOUTUBE_FALLBACK_MODELS) {
          try {
            return await callSingleModel(fallbackModel, requestBody);
          } catch (fallbackErr) {
            lastErr = fallbackErr;
            if (
              fallbackErr instanceof YouTubeTranscriptError &&
              (fallbackErr.status === 404 ||
                fallbackErr.status === 503 ||
                fallbackErr.status === 504)
            ) {
              continue;
            }
            throw fallbackErr;
          }
        }
        throw lastErr;
      }
      throw err;
    }
  };

  const buildSingleResult = (
    rawContent: string,
    modelName: string,
    extras?: {
      chunksCount?: number;
      hasMoreChunks?: boolean;
      chunkStartSec?: number;
      chunkEndSec?: number;
    }
  ) => {
    const trimmed = rawContent.trim();
    if (!trimmed) {
      throw new YouTubeTranscriptError(
        502,
        diagPrefix
          ? `${diagPrefix} and GEMINI_API_KEY returned empty output.`
          : 'YouTube blocked server captions and GEMINI_API_KEY returned empty output.'
      );
    }
    const content = trimmed.slice(0, MAX_YOUTUBE_TRANSCRIPT_CHARS);
    const finalTitle = (params.title || '').trim() || inferTitleFromNotes(content);
    return {
      title: finalTitle,
      description: '',
      transcript: content,
      content,
      url: canonicalUrl,
      videoId,
      languageCode: 'ar',
      durationSeconds: params.lengthSeconds,
      lengthSeconds: params.lengthSeconds,
      chunksCount: extras?.chunksCount,
      hasMoreChunks: extras?.hasMoreChunks,
      chunkStartSec: extras?.chunkStartSec,
      chunkEndSec: extras?.chunkEndSec,
      model: modelName,
      provider: 'Google Gemini API',
      source: 'gemini-video' as const,
      sourceType: 'youtube' as const,
    };
  };

  const callSingleChunkRange = async (
    startSec: number,
    endSec: number,
    chunkIndex = Math.floor(startSec / YOUTUBE_CHUNK_DURATION_SECONDS) + 1
  ) => {
    const startMin = Math.floor(startSec / 60);
    const endMin = Math.floor(endSec / 60);
    const chunkPrompt = `${basePrompt}\n\nركّز على تفريغ هذا الجزء الزمني فقط من الدقيقة ${startMin} إلى الدقيقة ${endMin} ([الجزء ${chunkIndex}]).`;

    return callWithModelFallback({
      contents: [
        {
          parts: [
            {
              fileData: {
                fileUri: canonicalUrl,
              },
              videoMetadata: {
                startOffset: `${startSec}s`,
                endOffset: `${endSec}s`,
              },
            },
            {
              text: chunkPrompt,
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.3,
        topP: 0.85,
        mediaResolution: 'MEDIA_RESOLUTION_LOW',
      },
    });
  };

  // Explicit single-slice request (startSec & endSec provided by client loop)
  if (
    typeof params.startSec === 'number' &&
    typeof params.endSec === 'number' &&
    Number.isFinite(params.startSec) &&
    Number.isFinite(params.endSec) &&
    params.startSec >= 0 &&
    params.endSec > params.startSec
  ) {
    const startSec = Math.floor(params.startSec);
    const endSec = Math.floor(params.endSec);
    const chunkIdx = Math.floor(startSec / YOUTUBE_CHUNK_DURATION_SECONDS) + 1;
    const res = await callSingleChunkRange(startSec, endSec, chunkIdx);
    const cappedTotal =
      typeof params.lengthSeconds === 'number' && params.lengthSeconds > 0
        ? Math.min(
            Math.ceil(params.lengthSeconds),
            MAX_YOUTUBE_GEMINI_CHUNKS * YOUTUBE_CHUNK_DURATION_SECONDS
          )
        : undefined;
    const hasMore =
      typeof cappedTotal === 'number' ? endSec < cappedTotal : false;
    return buildSingleResult(res.text, res.model, {
      chunksCount: cappedTotal
        ? buildYoutubeChunkOffsets(cappedTotal).length
        : 1,
      hasMoreChunks: hasMore,
      chunkStartSec: startSec,
      chunkEndSec: endSec,
    });
  }

  // Serverless single-chunk first-pass mode: transcribe only slice 0..1500s when duration > 1500s
  if (
    params.singleChunkMode &&
    typeof params.lengthSeconds === 'number' &&
    params.lengthSeconds > YOUTUBE_CHUNK_DURATION_SECONDS
  ) {
    const endSec = Math.min(
      Math.ceil(params.lengthSeconds),
      YOUTUBE_CHUNK_DURATION_SECONDS
    );
    const firstSlice = await callSingleChunkRange(0, endSec, 1);
    const chunks = buildYoutubeChunkOffsets(params.lengthSeconds);
    return buildSingleResult(firstSlice.text, firstSlice.model, {
      chunksCount: chunks.length,
      hasMoreChunks: chunks.length > 1,
      chunkStartSec: 0,
      chunkEndSec: endSec,
    });
  }

  const callWith429Retry = async (
    requestBody: Record<string, unknown>,
    max429Retries = 2
  ): Promise<{ text: string; model: string }> => {
    for (let attempt = 0; attempt <= max429Retries; attempt += 1) {
      try {
        return await callWithModelFallback(requestBody);
      } catch (err) {
        if (
          err instanceof YouTubeTranscriptError &&
          err.status === 429 &&
          attempt < max429Retries
        ) {
          const waitMs = err.retryDelayMs || YOUTUBE_INTER_CHUNK_DELAY_MS;
          await sleepImpl(waitMs);
          continue;
        }
        throw err;
      }
    }
    throw new YouTubeTranscriptError(
      429,
      'تم تجاوز حد التوكنات في الدقيقة على Gemini Free Tier بعد عدة محاولات.'
    );
  };

  const transcribeInChunks = async (knownLengthSeconds?: number) => {
    const durationKnown =
      typeof knownLengthSeconds === 'number' &&
      Number.isFinite(knownLengthSeconds) &&
      knownLengthSeconds > 0;
    const chunks = buildYoutubeChunkOffsets(knownLengthSeconds);
    const chunkTexts: Array<{ chunkIndex: number; text: string; model: string }> = [];

    for (const chunk of chunks) {
      // Wait 65 seconds between 25-minute chunks so the 250K TPM bucket resets cleanly
      if (chunkTexts.length > 0) {
        await sleepImpl(YOUTUBE_INTER_CHUNK_DELAY_MS);
      }

      const startMin = Math.floor(chunk.startSec / 60);
      const endMin = Math.floor(chunk.endSec / 60);
      const chunkPrompt = `${basePrompt}\n\nركّز على تفريغ هذا الجزء الزمني فقط من الدقيقة ${startMin} إلى الدقيقة ${endMin} ([الجزء ${chunk.chunkIndex}]).`;

      try {
        const res = await callWith429Retry({
          contents: [
            {
              parts: [
                {
                  fileData: {
                    fileUri: canonicalUrl,
                  },
                  videoMetadata: {
                    startOffset: `${chunk.startSec}s`,
                    endOffset: `${chunk.endSec}s`,
                  },
                },
                {
                  text: chunkPrompt,
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.3,
            topP: 0.85,
            mediaResolution: 'MEDIA_RESOLUTION_LOW',
          },
        });
        chunkTexts.push({
          chunkIndex: chunk.chunkIndex,
          text: res.text.trim(),
          model: res.model,
        });
      } catch (chunkErr) {
        if (
          chunkTexts.length > 0 &&
          !durationKnown &&
          chunkErr instanceof YouTubeTranscriptError &&
          (chunkErr.status === 400 || chunkErr.status === 502)
        ) {
          break;
        }
        throw chunkErr;
      }
    }

    if (chunkTexts.length === 0) {
      throw new YouTubeTranscriptError(
        502,
        diagPrefix
          ? `${diagPrefix} and GEMINI_API_KEY returned empty output.`
          : 'YouTube blocked server captions and GEMINI_API_KEY returned empty output.'
      );
    }

    const formattedSections = chunkTexts.map(
      (part) => `[الجزء ${part.chunkIndex}]\n${part.text}`
    );
    let combined = formattedSections.join('\n\n');
    if (combined.length > MAX_YOUTUBE_TRANSCRIPT_CHARS) {
      const perPartBudget = Math.max(
        500,
        Math.floor(
          (MAX_YOUTUBE_TRANSCRIPT_CHARS - chunkTexts.length * 24) /
            chunkTexts.length
        )
      );
      combined = chunkTexts
        .map(
          (part) =>
            `[الجزء ${part.chunkIndex}]\n${part.text.slice(0, perPartBudget)}`
        )
        .join('\n\n');
    }

    return buildSingleResult(combined, chunkTexts[0].model, {
      chunksCount: chunkTexts.length,
      hasMoreChunks: false,
    });
  };

  if (
    !params.singleChunkMode &&
    typeof params.lengthSeconds === 'number' &&
    params.lengthSeconds > YOUTUBE_PROACTIVE_CHUNK_THRESHOLD_SECONDS
  ) {
    return transcribeInChunks(params.lengthSeconds);
  }

  try {
    const single = await callWithModelFallback({
      contents: [
        {
          parts: [
            {
              fileData: {
                fileUri: canonicalUrl,
              },
            },
            {
              text: basePrompt,
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.3,
        topP: 0.85,
        mediaResolution: 'MEDIA_RESOLUTION_LOW',
      },
    });
    return buildSingleResult(single.text, single.model, {
      chunksCount: 1,
      hasMoreChunks: false,
    });
  } catch (err) {
    if (params.singleChunkMode) {
      // On 400 token-limit without duration, fall back to a fast single 0..1500s chunk immediately
      if (
        err instanceof YouTubeTranscriptError &&
        err.status === 400 &&
        isGeminiTokenLimitError(err)
      ) {
        const firstSlice = await callSingleChunkRange(
          0,
          YOUTUBE_CHUNK_DURATION_SECONDS,
          1
        );
        return buildSingleResult(firstSlice.text, firstSlice.model, {
          chunksCount: undefined,
          hasMoreChunks: true,
          chunkStartSec: 0,
          chunkEndSec: YOUTUBE_CHUNK_DURATION_SECONDS,
        });
      }
      throw err;
    }

    if (isGeminiTokenLimitError(err)) {
      if (err instanceof YouTubeTranscriptError && err.status === 429) {
        await sleepImpl(err.retryDelayMs || YOUTUBE_INTER_CHUNK_DELAY_MS);
      }
      return transcribeInChunks(params.lengthSeconds);
    }
    if (err instanceof YouTubeTranscriptError && err.status === 429) {
      await sleepImpl(err.retryDelayMs || YOUTUBE_INTER_CHUNK_DELAY_MS);
      const retriedSingle = await callWithModelFallback({
        contents: [
          {
            parts: [
              {
                fileData: {
                  fileUri: canonicalUrl,
                },
              },
              {
                text: basePrompt,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.3,
          topP: 0.85,
          mediaResolution: 'MEDIA_RESOLUTION_LOW',
        },
      });
      return buildSingleResult(retriedSingle.text, retriedSingle.model, {
        chunksCount: 1,
        hasMoreChunks: false,
      });
    }
    throw err;
  }
}

/**
 * Stage 1 of the two-stage YouTube study pipeline:
 * Extracts the complete video explanation, examples, and formulas directly via
 * Google Gemini API (GEMINI_API_KEY) without touching OpenRouter's $1 video credit limit.
 */
export async function extractYouTubeWithGeminiDirect(params: {
  url: unknown;
  geminiApiKey?: string;
  title?: string;
  lengthSeconds?: number;
  startSec?: number;
  endSec?: number;
  singleChunkMode?: boolean;
  diagnosticPrefix?: string;
  prompt?: string;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
}): Promise<
  YouTubeTranscriptResult & {
    model: string;
    provider: string;
    source: 'gemini-video';
  }
> {
  const fetchImpl = params.fetchFn || fetch;
  const { videoId, canonicalUrl } = extractYouTubeVideoId(params.url);

  const resolvedTitle =
    (params.title || '').trim() ||
    (await fetchYouTubeOEmbedTitle({
      url: canonicalUrl,
      fetchFn: fetchImpl,
    }));

  return extractYouTubeVideoWithGemini({
    apiKey: params.geminiApiKey,
    youtubeUrl: canonicalUrl,
    title: resolvedTitle || undefined,
    videoId,
    lengthSeconds: params.lengthSeconds,
    startSec: params.startSec,
    endSec: params.endSec,
    singleChunkMode: params.singleChunkMode,
    diagnosticPrefix: params.diagnosticPrefix,
    prompt: params.prompt,
    fetchFn: fetchImpl,
    sleepFn: params.sleepFn,
  });
}

export interface TwoTierYouTubeTranscriptResult extends YouTubeTranscriptResult {
  model: string;
  provider: string;
  source: 'youtube-captions' | 'supadata' | 'socialfetch' | 'gemini-video';
}

export interface YouTubePlayerMetadata {
  title: string;
  description: string;
  lengthSeconds?: number;
  captionTracks: YouTubeCaptionTrack[];
  diagnostics?: string[];
}

export async function fetchYouTubePlayerMetadata(params: {
  videoId: string;
  canonicalUrl: string;
  fetchFn?: typeof fetch;
}): Promise<YouTubePlayerMetadata> {
  const fetchImpl = params.fetchFn || fetch;
  let title = '';
  let description = '';
  let lengthSeconds: number | undefined;
  let captionTracks: YouTubeCaptionTrack[] = [];
  let innertubeApiKey = '';
  const diagnostics: string[] = [];

  // Step 2A: Fetch YouTube watch page first to extract INNERTUBE_API_KEY and ytInitialPlayerResponse
  try {
    const watchResp = await fetchWithTimeout(
      `https://www.youtube.com/watch?v=${encodeURIComponent(params.videoId)}`,
      {
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          'Accept-Language': 'ar,en;q=0.9',
          Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+999',
        },
      },
      fetchImpl,
      EXTERNAL_FETCH_TIMEOUT_MS
    );

    if (watchResp.ok) {
      const html = await watchResp.text();
      innertubeApiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] || '';

      const metaFallback = extractHtmlMetaTitleAndDescription(html);
      if (!title && metaFallback.title) title = metaFallback.title;
      if (!description && metaFallback.description) description = metaFallback.description;

      const playerResp = extractBalancedJsonAfterMarker(html, [
        'var ytInitialPlayerResponse =',
        'window["ytInitialPlayerResponse"] =',
        'ytInitialPlayerResponse =',
      ]);

      if (playerResp) {
        const videoDetails = playerResp.videoDetails as
          | {
              title?: string;
              shortDescription?: string;
              lengthSeconds?: string | number;
            }
          | undefined;
        if (!title && typeof videoDetails?.title === 'string' && videoDetails.title.trim()) {
          title = videoDetails.title.trim();
        }
        if (
          !description &&
          typeof videoDetails?.shortDescription === 'string' &&
          videoDetails.shortDescription.trim()
        ) {
          description = videoDetails.shortDescription.trim();
        }
        if (!lengthSeconds) {
          lengthSeconds = parseYouTubeDurationSeconds(videoDetails?.lengthSeconds);
        }
        const captionsObj = playerResp.captions as
          | {
              playerCaptionsTracklistRenderer?: {
                captionTracks?: YouTubeCaptionTrack[];
              };
            }
          | undefined;
        const rawTracks = captionsObj?.playerCaptionsTracklistRenderer?.captionTracks;
        if (captionTracks.length === 0 && Array.isArray(rawTracks) && rawTracks.length > 0) {
          captionTracks = rawTracks;
        } else if (!Array.isArray(rawTracks) || rawTracks.length === 0) {
          diagnostics.push('Watch page: no captionTracks in ytInitialPlayerResponse');
        }
      }
    } else {
      diagnostics.push(`Watch page: HTTP ${watchResp.status}`);
    }
  } catch (watchErr) {
    diagnostics.push(
      `Watch page: ${watchErr instanceof Error ? watchErr.message : String(watchErr)}`
    );
  }

  const innertubeEndpoint = innertubeApiKey
    ? `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(innertubeApiKey)}`
    : 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';

  const tryInnerTubeClient = async (
    client: Record<string, unknown>,
    userAgent: string
  ) => {
    const clientLabel =
      typeof client.clientName === 'string' ? client.clientName : 'UNKNOWN';
    try {
      const resp = await fetchWithTimeout(
        innertubeEndpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': userAgent,
            'Accept-Language': 'ar,en;q=0.9',
          },
          body: JSON.stringify({
            context: { client },
            videoId: params.videoId,
          }),
        },
        fetchImpl,
        EXTERNAL_FETCH_TIMEOUT_MS
      );

      if (!resp.ok) {
        diagnostics.push(`InnerTube ${clientLabel}: HTTP ${resp.status}`);
        return;
      }

      const data = (await resp.json()) as {
        videoDetails?: {
          title?: string;
          shortDescription?: string;
          lengthSeconds?: string | number;
        };
        captions?: {
          playerCaptionsTracklistRenderer?: {
            captionTracks?: YouTubeCaptionTrack[];
          };
        };
      };
      if (!title && typeof data?.videoDetails?.title === 'string' && data.videoDetails.title.trim()) {
        title = data.videoDetails.title.trim();
      }
      if (
        !description &&
        typeof data?.videoDetails?.shortDescription === 'string' &&
        data.videoDetails.shortDescription.trim()
      ) {
        description = data.videoDetails.shortDescription.trim();
      }
      if (!lengthSeconds) {
        lengthSeconds = parseYouTubeDurationSeconds(data?.videoDetails?.lengthSeconds);
      }
      const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      if (captionTracks.length === 0 && Array.isArray(tracks) && tracks.length > 0) {
        captionTracks = tracks;
      } else if (!Array.isArray(tracks) || tracks.length === 0) {
        diagnostics.push(`InnerTube ${clientLabel}: no captionTracks`);
      }
    } catch (err) {
      diagnostics.push(
        `InnerTube ${clientLabel}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  // Step 2B: Mobile InnerTube ANDROID client using extracted ?key=${INNERTUBE_API_KEY}
  if (captionTracks.length === 0 || !lengthSeconds) {
    await tryInnerTubeClient(
      {
        clientName: 'ANDROID',
        clientVersion: '20.10.38',
        hl: 'ar',
        gl: 'EG',
      },
      'com.google.android.youtube/20.10.38 (Linux; U; Android 14)'
    );
  }

  // Step 2C: Mobile InnerTube IOS client fallback if ANDROID still lacked captionTracks or duration
  if (captionTracks.length === 0 || !lengthSeconds) {
    await tryInnerTubeClient(
      {
        clientName: 'IOS',
        clientVersion: '19.29.1',
        deviceMake: 'Apple',
        deviceModel: 'iPhone16,2',
        hl: 'ar',
        gl: 'EG',
      },
      'com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)'
    );
  }

  return { title, description, lengthSeconds, captionTracks, diagnostics };
}

async function fetchYouTubeInstantCaptionsWithMetadata(params: {
  url: unknown;
  fetchFn?: typeof fetch;
}): Promise<{
  result: TwoTierYouTubeTranscriptResult | null;
  metadata: YouTubePlayerMetadata;
}> {
  const fetchImpl = params.fetchFn || fetch;
  const { videoId, canonicalUrl } = extractYouTubeVideoId(params.url);

  const metadata = await fetchYouTubePlayerMetadata({
    videoId,
    canonicalUrl,
    fetchFn: fetchImpl,
  });

  let { title } = metadata;
  const { description, lengthSeconds, captionTracks } = metadata;
  let transcript = '';
  let languageCode = '';

  const rankedTracks = rankCaptionTracks(captionTracks);
  for (const track of rankedTracks.slice(0, 4)) {
    let safeTrackUrl = '';
    try {
      safeTrackUrl = validateCaptionTrackUrl(track.baseUrl);
    } catch {
      continue;
    }

    const jsonUrl = safeTrackUrl.includes('fmt=')
      ? safeTrackUrl
      : `${safeTrackUrl}&fmt=json3`;

    try {
      const capResp = await fetchWithTimeout(
        jsonUrl,
        {
          method: 'GET',
          headers: {
            'User-Agent': BROWSER_USER_AGENT,
            'Accept-Language': 'ar,en;q=0.9',
          },
        },
        fetchImpl,
        10_000
      );
      if (capResp.ok) {
        const capBody = await capResp.text();
        transcript = parseYouTubeTranscriptPayload(capBody);
      }
    } catch {
      // Try raw XML baseUrl below
    }

    if (!transcript) {
      try {
        const xmlResp = await fetchWithTimeout(
          safeTrackUrl,
          {
            method: 'GET',
            headers: {
              'User-Agent': BROWSER_USER_AGENT,
              'Accept-Language': 'ar,en;q=0.9',
            },
          },
          fetchImpl,
          10_000
        );
        if (xmlResp.ok) {
          const xmlBody = await xmlResp.text();
          transcript = parseYouTubeTranscriptPayload(xmlBody);
        }
      } catch {
        // Try next ranked track
      }
    }

    if (transcript && transcript.replace(/\s+/g, '').length >= 10) {
      languageCode = (track.languageCode || 'ar').trim();
      break;
    }
    transcript = '';
  }

  // Tier 1C: Fast parallel public timedtext check (ar, a.ar, en, a.en) if captionTracks were absent or failed
  if (!transcript || transcript.replace(/\s+/g, '').length < 10) {
    const timedTextCandidates = [
      { lang: 'ar', extra: '' },
      { lang: 'ar', extra: '&kind=asr' },
      { lang: 'en', extra: '' },
      { lang: 'en', extra: '&kind=asr' },
    ];
    const settled = await Promise.all(
      timedTextCandidates.map(async (candidate) => {
        try {
          const ttResp = await fetchWithTimeout(
            `https://www.youtube.com/api/timedtext?v=${encodeURIComponent(
              videoId
            )}&lang=${candidate.lang}${candidate.extra}`,
            {
              method: 'GET',
              headers: {
                'User-Agent': BROWSER_USER_AGENT,
                'Accept-Language': 'ar,en;q=0.9',
              },
            },
            fetchImpl,
            5_000
          );
          if (!ttResp.ok) return null;
          const body = await ttResp.text();
          const parsed = parseYouTubeTranscriptPayload(body);
          if (parsed && parsed.replace(/\s+/g, '').length >= 10) {
            return { transcript: parsed, languageCode: candidate.lang };
          }
        } catch {
          // Ignore individual candidate failures
        }
        return null;
      })
    );
    const firstMatch = settled.find((item) => item !== null);
    if (firstMatch) {
      transcript = firstMatch.transcript;
      languageCode = firstMatch.languageCode;
    }
  }

  if (!transcript || transcript.replace(/\s+/g, '').length < 10) {
    return { result: null, metadata };
  }

  if (!title) {
    title = await fetchYouTubeOEmbedTitle({ url: canonicalUrl, fetchFn: fetchImpl });
  }

  const finalTitle = title || 'شرح فيديو يوتيوب';
  const cleanDescription = description.slice(0, 2000).trim();
  const finalLanguageCode = languageCode || 'ar';
  const langLabel = finalLanguageCode.startsWith('ar')
    ? 'العربية'
    : finalLanguageCode.startsWith('en')
    ? 'الإنجليزية'
    : finalLanguageCode;

  const sections = [
    `عنوان الفيديو: ${finalTitle}`,
    cleanDescription ? `وصف الفيديو:\n${cleanDescription}` : '',
    `النص الكامل لمحتوى الفيديو (${langLabel}):\n${transcript}`,
  ].filter(Boolean);

  const content = sections.join('\n\n').slice(0, MAX_YOUTUBE_TRANSCRIPT_CHARS);

  return {
    metadata: { ...metadata, title: finalTitle },
    result: {
      title: finalTitle,
      description: cleanDescription,
      transcript,
      content,
      url: canonicalUrl,
      videoId,
      languageCode: finalLanguageCode,
      lengthSeconds,
      chunksCount: 1,
      model: 'youtube-captions',
      provider: 'YouTube Captions',
      source: 'youtube-captions',
      sourceType: 'youtube',
    },
  };
}

export async function fetchYouTubeInstantCaptions(params: {
  url: unknown;
  fetchFn?: typeof fetch;
}): Promise<TwoTierYouTubeTranscriptResult | null> {
  const { result } = await fetchYouTubeInstantCaptionsWithMetadata(params);
  return result;
}

export function extractSupadataTranscriptText(data: unknown): {
  transcript: string;
  languageCode: string;
} {
  if (!data || typeof data !== 'object') {
    return { transcript: '', languageCode: '' };
  }
  const obj = data as {
    content?: unknown;
    lang?: unknown;
    language?: unknown;
  };
  const languageCode =
    (typeof obj.lang === 'string' && obj.lang.trim()) ||
    (typeof obj.language === 'string' && obj.language.trim()) ||
    '';
  const raw =
    typeof obj.content === 'string'
      ? obj.content
      : Array.isArray(obj.content)
      ? obj.content
          .map((c) =>
            c && typeof c === 'object' && typeof (c as { text?: unknown }).text === 'string'
              ? String((c as { text: string }).text)
              : ''
          )
          .filter(Boolean)
          .join(' ')
      : '';
  return {
    transcript: raw.replace(/\r\n/g, '\n').trim(),
    languageCode,
  };
}

export function extractSocialFetchTranscriptText(data: unknown): {
  transcript: string;
  languageCode: string;
} {
  if (!data || typeof data !== 'object') {
    return { transcript: '', languageCode: '' };
  }
  const obj = data as {
    transcript?: unknown;
    content?: unknown;
    language?: unknown;
    lang?: unknown;
    data?: {
      language?: unknown;
      transcript?:
        | string
        | {
            plainText?: unknown;
            segments?: Array<{ text?: unknown }>;
            language?: unknown;
          };
    };
  };
  const languageCode =
    (typeof obj.data?.transcript === 'object' &&
      obj.data?.transcript !== null &&
      typeof obj.data.transcript.language === 'string' &&
      obj.data.transcript.language.trim()) ||
    (typeof obj.data?.language === 'string' && obj.data.language.trim()) ||
    (typeof obj.lang === 'string' && obj.lang.trim()) ||
    (typeof obj.language === 'string' && obj.language.trim()) ||
    '';

  const nestedTranscript = obj.data?.transcript;
  const plainText =
    nestedTranscript && typeof nestedTranscript === 'object'
      ? nestedTranscript.plainText
      : undefined;
  const segments =
    nestedTranscript && typeof nestedTranscript === 'object'
      ? nestedTranscript.segments
      : undefined;

  const extracted =
    (typeof plainText === 'string' && plainText.trim()) ||
    (typeof nestedTranscript === 'string' ? nestedTranscript : '') ||
    (Array.isArray(segments)
      ? segments
          .map((s) => (s && typeof s.text === 'string' ? s.text : ''))
          .filter(Boolean)
          .join(' ')
      : '') ||
    (typeof obj.transcript === 'string' ? obj.transcript : '') ||
    (typeof obj.content === 'string' ? obj.content : '');

  return {
    transcript: extracted.replace(/\r\n/g, '\n').trim(),
    languageCode,
  };
}

export async function fetchYouTubeDedicatedTranscriptApi(params: {
  canonicalUrl: string;
  videoId: string;
  metadata?: YouTubePlayerMetadata;
  supadataApiKey?: string;
  socialfetchApiKey?: string;
  fetchFn?: typeof fetch;
}): Promise<{
  result: TwoTierYouTubeTranscriptResult | null;
  errors: string[];
}> {
  const fetchImpl = params.fetchFn || fetch;
  const supadataKey = (params.supadataApiKey || '').trim();
  const socialfetchKey = (params.socialfetchApiKey || '').trim();
  const errors: string[] = [];

  const buildApiResult = (paramsInner: {
    transcript: string;
    languageCode: string;
    source: 'supadata' | 'socialfetch';
    provider: string;
    model: string;
  }): TwoTierYouTubeTranscriptResult => {
    const cleanTitle = (params.metadata?.title || '').trim() || 'شرح فيديو يوتيوب';
    const cleanDescription = (params.metadata?.description || '').slice(0, 2000).trim();
    const finalLang =
      paramsInner.languageCode ||
      (/[\u0600-\u06FF]/.test(paramsInner.transcript) ? 'ar' : 'en');
    const langLabel = finalLang.startsWith('ar')
      ? 'العربية'
      : finalLang.startsWith('en')
      ? 'الإنجليزية'
      : finalLang;

    const sections = [
      `عنوان الفيديو: ${cleanTitle}`,
      cleanDescription ? `وصف الفيديو:\n${cleanDescription}` : '',
      `النص الكامل لمحتوى الفيديو (${langLabel}):\n${paramsInner.transcript}`,
    ].filter(Boolean);

    const content = sections.join('\n\n').slice(0, MAX_YOUTUBE_TRANSCRIPT_CHARS);
    return {
      title: cleanTitle,
      description: cleanDescription,
      transcript: paramsInner.transcript,
      content,
      url: params.canonicalUrl,
      videoId: params.videoId,
      languageCode: finalLang,
      durationSeconds: params.metadata?.lengthSeconds,
      lengthSeconds: params.metadata?.lengthSeconds,
      chunksCount: 1,
      hasMoreChunks: false,
      model: paramsInner.model,
      provider: paramsInner.provider,
      source: paramsInner.source,
      sourceType: 'youtube',
    };
  };

  if (supadataKey) {
    const supadataEndpoints = [
      `https://api.supadata.ai/v1/transcript?url=${encodeURIComponent(
        params.canonicalUrl
      )}&text=true`,
      `https://api.supadata.ai/v1/youtube/transcript?url=${encodeURIComponent(
        params.canonicalUrl
      )}&text=true`,
    ];
    for (const endpoint of supadataEndpoints) {
      try {
        const resp = await fetchWithTimeout(
          endpoint,
          {
            method: 'GET',
            headers: {
              'x-api-key': supadataKey,
              Accept: 'application/json',
            },
          },
          fetchImpl,
          25_000
        );
        if (!resp.ok) {
          if (resp.status === 404 && endpoint.includes('/v1/transcript?')) {
            continue;
          }
          const errBody = (await resp.text().catch(() => '')).trim().slice(0, 140);
          errors.push(`Supadata returned HTTP ${resp.status}${errBody ? `: ${errBody}` : ''}`);
          break;
        }
        const json = (await resp.json()) as unknown;
        const parsed = extractSupadataTranscriptText(json);
        if (parsed.transcript && parsed.transcript.trim().length > 0) {
          return {
            result: buildApiResult({
              transcript: parsed.transcript,
              languageCode: parsed.languageCode,
              source: 'supadata',
              provider: 'Supadata API',
              model: 'supadata-transcript',
            }),
            errors,
          };
        }
        errors.push('Supadata returned empty content');
        break;
      } catch (err) {
        errors.push(
          `Supadata request error: ${err instanceof Error ? err.message : String(err)}`
        );
        break;
      }
    }
  }

  if (socialfetchKey) {
    try {
      const endpoint = `https://api.socialfetch.dev/v1/youtube/videos/transcript?url=${encodeURIComponent(
        params.canonicalUrl
      )}`;
      const resp = await fetchWithTimeout(
        endpoint,
        {
          method: 'GET',
          headers: {
            'x-api-key': socialfetchKey,
            Accept: 'application/json',
          },
        },
        fetchImpl,
        25_000
      );
      if (!resp.ok) {
        const errBody = (await resp.text().catch(() => '')).trim().slice(0, 140);
        errors.push(`SocialFetch returned HTTP ${resp.status}${errBody ? `: ${errBody}` : ''}`);
      } else {
        const json = (await resp.json()) as unknown;
        const parsed = extractSocialFetchTranscriptText(json);
        if (parsed.transcript && parsed.transcript.trim().length > 0) {
          return {
            result: buildApiResult({
              transcript: parsed.transcript,
              languageCode: parsed.languageCode,
              source: 'socialfetch',
              provider: 'SocialFetch API',
              model: 'socialfetch-transcript',
            }),
            errors,
          };
        }
        errors.push('SocialFetch returned empty transcript');
      }
    } catch (err) {
      errors.push(
        `SocialFetch request error: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return { result: null, errors };
}

export async function extractYouTubeTranscriptTwoTier(params: {
  url: unknown;
  geminiApiKey?: string;
  supadataApiKey?: string;
  socialfetchApiKey?: string;
  startSec?: number;
  endSec?: number;
  titleHint?: string;
  durationSeconds?: number;
  singleChunkMode?: boolean;
  prompt?: string;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
}): Promise<TwoTierYouTubeTranscriptResult> {
  const fetchImpl = params.fetchFn || fetch;
  const { videoId, canonicalUrl } = extractYouTubeVideoId(params.url);

  // Fast explicit slice path: skip Step 1/2 ONLY for continuation slices (startSec > 0)
  if (
    typeof params.startSec === 'number' &&
    typeof params.endSec === 'number' &&
    Number.isFinite(params.startSec) &&
    Number.isFinite(params.endSec) &&
    params.startSec > 0 &&
    params.endSec > params.startSec
  ) {
    return extractYouTubeWithGeminiDirect({
      url: params.url,
      geminiApiKey: params.geminiApiKey,
      title: params.titleHint || undefined,
      lengthSeconds: params.durationSeconds,
      startSec: params.startSec,
      endSec: params.endSec,
      singleChunkMode: true,
      prompt: params.prompt,
      fetchFn: fetchImpl,
      sleepFn: params.sleepFn,
    });
  }

  // Step 1: Supadata (if SUPADATA_API_KEY configured) / optional SocialFetch before touching YouTube/Gemini
  const supadataKey =
    params.supadataApiKey !== undefined
      ? params.supadataApiKey
      : process.env.SUPADATA_API_KEY;
  const socialfetchKey =
    params.socialfetchApiKey !== undefined
      ? params.socialfetchApiKey
      : process.env.SOCIALFETCH_API_KEY;

  const diagnosticParts: string[] = [];
  if ((supadataKey || '').trim() || (socialfetchKey || '').trim()) {
    const dedicated = await fetchYouTubeDedicatedTranscriptApi({
      canonicalUrl,
      videoId,
      metadata: params.titleHint
        ? { title: params.titleHint, description: '', captionTracks: [] }
        : undefined,
      supadataApiKey: supadataKey,
      socialfetchApiKey: socialfetchKey,
      fetchFn: fetchImpl,
    });
    if (dedicated.result) {
      if (!params.titleHint && dedicated.result.title === 'شرح فيديو يوتيوب') {
        const oembedTitle = await fetchYouTubeOEmbedTitle({
          url: canonicalUrl,
          fetchFn: fetchImpl,
        });
        if (oembedTitle) {
          dedicated.result.title = oembedTitle;
          dedicated.result.content = dedicated.result.content.replace(
            'عنوان الفيديو: شرح فيديو يوتيوب',
            `عنوان الفيديو: ${oembedTitle}`
          );
        }
      }
      return dedicated.result;
    }
    diagnosticParts.push(...dedicated.errors);
  } else {
    diagnosticParts.push('Step 1 (Supadata): skipped (SUPADATA_API_KEY not configured)');
  }

  // Step 2: YouTube Watch HTML (INNERTUBE_API_KEY + ytInitialPlayerResponse) + InnerTube ANDROID/IOS captionTracks -> XML/JSON3 parser
  const { result: instantCaptions, metadata } =
    await fetchYouTubeInstantCaptionsWithMetadata({
      url: params.url,
      fetchFn: fetchImpl,
    });
  if (instantCaptions) {
    return {
      ...instantCaptions,
      durationSeconds: instantCaptions.durationSeconds ?? instantCaptions.lengthSeconds,
      hasMoreChunks: false,
    };
  }

  const innerTubeNote =
    metadata.diagnostics && metadata.diagnostics.length > 0
      ? `Step 2 (YouTube InnerTube): ${metadata.diagnostics.join(', ')}`
      : 'Step 2 (YouTube InnerTube): no usable captionTracks returned';
  diagnosticParts.push(innerTubeNote);

  const diagnosticPrefix = diagnosticParts.join('; ');

  // Step 3: Gemini fallback (gemini-3.5-flash-lite + MEDIA_RESOLUTION_LOW, 65s video fetch timeout)
  try {
    return await extractYouTubeWithGeminiDirect({
      url: params.url,
      geminiApiKey: params.geminiApiKey,
      title: metadata.title || params.titleHint || undefined,
      lengthSeconds: metadata.lengthSeconds ?? params.durationSeconds,
      startSec: params.startSec,
      endSec: params.endSec,
      singleChunkMode: params.singleChunkMode,
      diagnosticPrefix,
      prompt: params.prompt,
      fetchFn: fetchImpl,
      sleepFn: params.sleepFn,
    });
  } catch (geminiErr) {
    if (geminiErr instanceof YouTubeTranscriptError) {
      const msg = geminiErr.message || '';
      const enriched =
        diagnosticPrefix && !msg.includes(diagnosticPrefix)
          ? `${diagnosticPrefix}; Step 3 (Gemini): ${msg}`
          : msg;
      throw new YouTubeTranscriptError(
        geminiErr.status === 500 ? 502 : geminiErr.status,
        enriched,
        geminiErr.captionsDisabled,
        geminiErr.retryDelayMs
      );
    }
    const errMsg = geminiErr instanceof Error ? geminiErr.message : String(geminiErr);
    throw new YouTubeTranscriptError(
      502,
      `${diagnosticPrefix}; Step 3 (Gemini): ${errMsg || 'failed'}`,
      true
    );
  }
}

export async function extractYouTubeFree(params: {
  url: unknown;
  geminiApiKey?: string;
  fetchFn?: typeof fetch;
}): Promise<
  YouTubeTranscriptResult & {
    model: string;
    provider: string;
  }
> {
  const fetchImpl = params.fetchFn || fetch;
  const { videoId, canonicalUrl } = extractYouTubeVideoId(params.url);

  // Step 1: 100% free caption & description extraction (Innertube Android + Timedtext + Watch + Jina Reader)
  try {
    const freeResult = await fetchYouTubeTranscript({
      url: canonicalUrl,
      fetchFn: fetchImpl,
    });
    return {
      ...freeResult,
      model: 'innertube/jina',
      provider: 'YouTube Free Transcript',
    };
  } catch {
    // Continue to free-tier Google Gemini API fallback
  }

  // Step 2: Direct Google Gemini API free-tier multimodal fallback (no OpenRouter credits required)
  const oembedTitle = await fetchYouTubeOEmbedTitle({
    url: canonicalUrl,
    fetchFn: fetchImpl,
  });

  return extractYouTubeVideoWithGemini({
    apiKey: params.geminiApiKey,
    youtubeUrl: canonicalUrl,
    title: oembedTitle || undefined,
    videoId,
    fetchFn: fetchImpl,
  });
}

export interface YouTubeVideoListItem {
  videoId: string;
  title: string;
  channelName: string;
  duration: string;
  thumbnail: string;
  url: string;
}

export interface YouTubeSearchResult {
  ok: true;
  query: string;
  videos: YouTubeVideoListItem[];
}

export interface YouTubePlaylistResult {
  ok: true;
  playlistId: string;
  playlistTitle: string;
  videos: YouTubeVideoListItem[];
}

const MAX_PLAYLIST_VIDEOS = 100;
const DEFAULT_SEARCH_LIMIT = 8;

function extractYtText(node: unknown): string {
  if (typeof node === 'string') {
    return decodeHtmlEntities(node).replace(/\s+/g, ' ').trim();
  }
  if (!node || typeof node !== 'object') {
    return '';
  }
  const obj = node as {
    simpleText?: unknown;
    runs?: Array<{ text?: unknown }>;
    content?: unknown;
  };
  if (typeof obj.simpleText === 'string') {
    return decodeHtmlEntities(obj.simpleText).replace(/\s+/g, ' ').trim();
  }
  if (Array.isArray(obj.runs)) {
    const combined = obj.runs
      .map((part) => (part && typeof part.text === 'string' ? part.text : ''))
      .join('');
    if (combined.trim()) {
      return decodeHtmlEntities(combined).replace(/\s+/g, ' ').trim();
    }
  }
  if (typeof obj.content === 'string') {
    return decodeHtmlEntities(obj.content).replace(/\s+/g, ' ').trim();
  }
  return '';
}

function extractOverlayDuration(renderer: Record<string, unknown>): string {
  const direct = extractYtText(renderer.lengthText);
  if (direct) return direct;

  const overlays = renderer.thumbnailOverlays;
  if (Array.isArray(overlays)) {
    for (const overlay of overlays) {
      if (!overlay || typeof overlay !== 'object') continue;
      const status = (overlay as {
        thumbnailOverlayTimeStatusRenderer?: { text?: unknown };
      }).thumbnailOverlayTimeStatusRenderer;
      const text = extractYtText(status?.text);
      if (text) return text;
    }
  }
  return '';
}

function sanitizeYouTubeThumbnailUrl(thumbnailsNode: unknown, videoId: string): string {
  const fallback = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  const list = Array.isArray(thumbnailsNode)
    ? thumbnailsNode
    : thumbnailsNode &&
        typeof thumbnailsNode === 'object' &&
        Array.isArray((thumbnailsNode as { thumbnails?: unknown }).thumbnails)
      ? ((thumbnailsNode as { thumbnails: unknown[] }).thumbnails)
      : [];

  for (let i = list.length - 1; i >= 0; i -= 1) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    const raw = typeof (item as { url?: unknown }).url === 'string'
      ? (item as { url: string }).url.trim()
      : '';
    if (!raw) continue;
    const normalized = raw.startsWith('//') ? `https:${raw}` : raw;
    try {
      const parsed = new URL(normalized);
      const host = parsed.hostname.toLowerCase();
      if (
        parsed.protocol === 'https:' &&
        (host === 'ytimg.com' ||
          host.endsWith('.ytimg.com') ||
          host === 'ggpht.com' ||
          host.endsWith('.ggpht.com'))
      ) {
        return parsed.toString();
      }
    } catch {
      // Try earlier thumbnail
    }
  }

  return fallback;
}

function collectRendererObjects(
  root: unknown,
  targetKeys: string[],
  maxDepth = 45
): Array<{ key: string; value: Record<string, unknown> }> {
  const results: Array<{ key: string; value: Record<string, unknown> }> = [];
  const keySet = new Set(targetKeys);
  const visited = new Set<object>();

  const walk = (node: unknown, depth: number) => {
    if (depth > maxDepth || !node || typeof node !== 'object') return;
    if (visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) {
        walk(item, depth + 1);
      }
      return;
    }

    const record = node as Record<string, unknown>;
    for (const [k, v] of Object.entries(record)) {
      if (keySet.has(k) && v && typeof v === 'object' && !Array.isArray(v)) {
        results.push({ key: k, value: v as Record<string, unknown> });
      }
      if (v && typeof v === 'object') {
        walk(v, depth + 1);
      }
    }
  };

  walk(root, 0);
  return results;
}

export function extractYouTubePlaylistId(rawUrl: unknown): {
  playlistId: string;
  canonicalUrl: string;
} {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new YouTubeTranscriptError(400, 'يرجى إدخال رابط قائمة تشغيل يوتيوب صالحة.');
  }

  const trimmedUrl = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmedUrl);
  } catch {
    throw new YouTubeTranscriptError(
      400,
      'صيغة رابط قائمة التشغيل غير صالحة. يجب أن يبدأ بـ http:// أو https://'
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new YouTubeTranscriptError(
      400,
      'يجب أن يبدأ رابط قائمة التشغيل بـ http:// أو https://'
    );
  }

  if (!isAllowedYouTubeHost(parsed.hostname)) {
    throw new YouTubeTranscriptError(
      400,
      'الرابط المدخل ليس رابط يوتيوب صالحاً.'
    );
  }

  const regexMatch = trimmedUrl.match(/[?&]list=([a-zA-Z0-9_-]+)/);
  const listParam = (regexMatch?.[1] || parsed.searchParams.get('list') || '').trim();
  if (!/^[a-zA-Z0-9_-]{2,128}$/.test(listParam)) {
    throw new YouTubeTranscriptError(
      400,
      'تعذر استخراج معرف قائمة التشغيل (list=) من الرابط.'
    );
  }

  return {
    playlistId: listParam,
    canonicalUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(listParam)}`,
  };
}

export function parseYouTubeSearchYtInitialData(
  data: unknown,
  limit = DEFAULT_SEARCH_LIMIT
): YouTubeVideoListItem[] {
  const safeLimit = Math.min(Math.max(1, limit), 12);
  const renderers = collectRendererObjects(data, ['videoRenderer']);
  const seenIds = new Set<string>();
  const videos: YouTubeVideoListItem[] = [];

  for (const { value: v } of renderers) {
    const videoId = typeof v.videoId === 'string' ? v.videoId.trim() : '';
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId) || seenIds.has(videoId)) {
      continue;
    }

    const title = extractYtText(v.title);
    if (!title) continue;

    const channelName =
      extractYtText(v.ownerText) ||
      extractYtText(v.longBylineText) ||
      extractYtText(v.shortBylineText) ||
      'قناة يوتيوب';
    const duration = extractOverlayDuration(v);
    const thumbnail = sanitizeYouTubeThumbnailUrl(v.thumbnail, videoId);

    seenIds.add(videoId);
    videos.push({
      videoId,
      title,
      channelName,
      duration,
      thumbnail,
      url: `https://www.youtube.com/watch?v=${videoId}`,
    });

    if (videos.length >= safeLimit) break;
  }

  return videos;
}

export function parseYouTubePlaylistYtInitialData(
  data: unknown,
  fallbackTitle = 'قائمة تشغيل يوتيوب'
): { playlistTitle: string; videos: YouTubeVideoListItem[] } {
  let playlistTitle = '';

  if (data && typeof data === 'object') {
    const root = data as {
      metadata?: { playlistMetadataRenderer?: { title?: unknown } };
      header?: { playlistHeaderRenderer?: { title?: unknown } };
      microformat?: { microformatDataRenderer?: { title?: unknown } };
    };
    playlistTitle =
      extractYtText(root.metadata?.playlistMetadataRenderer?.title) ||
      extractYtText(root.header?.playlistHeaderRenderer?.title) ||
      extractYtText(root.microformat?.microformatDataRenderer?.title) ||
      '';
  }

  if (!playlistTitle) {
    const headerNodes = collectRendererObjects(data, [
      'playlistMetadataRenderer',
      'playlistHeaderRenderer',
      'playlistSidebarPrimaryInfoRenderer',
    ]);
    for (const { value } of headerNodes) {
      const candidate = extractYtText(value.title);
      if (candidate) {
        playlistTitle = candidate;
        break;
      }
    }
  }

  const renderers = collectRendererObjects(data, [
    'playlistVideoRenderer',
    'playlistPanelVideoRenderer',
  ]);
  const seenIds = new Set<string>();
  const videos: YouTubeVideoListItem[] = [];

  for (const { value: v } of renderers) {
    const videoId = typeof v.videoId === 'string' ? v.videoId.trim() : '';
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId) || seenIds.has(videoId)) {
      continue;
    }

    const title = extractYtText(v.title);
    if (!title || /^\[(?:Deleted video|Private video)\]$/i.test(title)) {
      continue;
    }

    const channelName =
      extractYtText(v.shortBylineText) ||
      extractYtText(v.longBylineText) ||
      'قناة يوتيوب';
    const duration = extractOverlayDuration(v);
    const thumbnail = sanitizeYouTubeThumbnailUrl(v.thumbnail, videoId);

    seenIds.add(videoId);
    videos.push({
      videoId,
      title,
      channelName,
      duration,
      thumbnail,
      url: `https://www.youtube.com/watch?v=${videoId}`,
    });

    if (videos.length >= MAX_PLAYLIST_VIDEOS) break;
  }

  return {
    playlistTitle: playlistTitle || fallbackTitle,
    videos,
  };
}

export async function searchYouTubeVideos(params: {
  query: unknown;
  limit?: number;
  fetchFn?: typeof fetch;
}): Promise<YouTubeSearchResult> {
  const fetchImpl = params.fetchFn || fetch;
  const cleanQuery =
    typeof params.query === 'string'
      ? params.query
          .replace(/[\u0000-\u001F\u007F]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      : '';

  if (!cleanQuery) {
    throw new YouTubeTranscriptError(400, 'يرجى إدخال عنوان الدرس المراد البحث عنه.');
  }
  if (cleanQuery.length > 200) {
    throw new YouTubeTranscriptError(400, 'عبارة البحث طويلة جداً (الحد الأقصى 200 حرف).');
  }

  const limit = Math.min(Math.max(1, params.limit ?? DEFAULT_SEARCH_LIMIT), 8);
  let videos: YouTubeVideoListItem[] = [];
  let innertubeApiKey = '';
  let innertubeClientVersion = '2.20250101.00.00';
  let hadUpstreamSuccess = false;

  try {
    const searchResp = await fetchWithTimeout(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQuery)}&hl=ar&gl=EG`,
      {
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          'Accept-Language': 'ar,en;q=0.9',
          Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+999',
        },
      },
      fetchImpl
    );

    if (searchResp.ok) {
      hadUpstreamSuccess = true;
      const html = await searchResp.text();
      innertubeApiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] || '';
      innertubeClientVersion =
        html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] ||
        innertubeClientVersion;

      const initialData = extractBalancedJsonAfterMarker(html, [
        'var ytInitialData =',
        'window["ytInitialData"] =',
        'ytInitialData =',
      ]);
      if (initialData) {
        videos = parseYouTubeSearchYtInitialData(initialData, limit);
      }
    }
  } catch {
    // Fallback to Innertube search endpoint
  }

  if (videos.length === 0) {
    const searchEndpoint = innertubeApiKey
      ? `https://www.youtube.com/youtubei/v1/search?key=${encodeURIComponent(innertubeApiKey)}`
      : 'https://www.youtube.com/youtubei/v1/search';

    try {
      const innertubeResp = await fetchWithTimeout(
        searchEndpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': BROWSER_USER_AGENT,
            'Accept-Language': 'ar,en;q=0.9',
            Origin: 'https://www.youtube.com',
            Referer: 'https://www.youtube.com/',
          },
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'WEB',
                clientVersion: innertubeClientVersion,
                hl: 'ar',
                gl: 'EG',
              },
            },
            query: cleanQuery,
          }),
        },
        fetchImpl
      );

      if (innertubeResp.ok) {
        hadUpstreamSuccess = true;
        const json = (await innertubeResp.json()) as unknown;
        videos = parseYouTubeSearchYtInitialData(json, limit);
      }
    } catch {
      // Handled below
    }
  }

  if (videos.length === 0 && !hadUpstreamSuccess) {
    throw new YouTubeTranscriptError(
      502,
      'تعذر البحث على يوتيوب حالياً. تأكد من الاتصال بالإنترنت أو الصق رابط الفيديو مباشرة.'
    );
  }

  return {
    ok: true,
    query: cleanQuery,
    videos,
  };
}

function stripXmlCdataAndDecode(rawValue: string): string {
  const withoutCdata = rawValue.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  return decodeHtmlEntities(withoutCdata.replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseYouTubePlaylistXmlFeed(xmlText: string): {
  playlistTitle: string;
  videos: YouTubeVideoListItem[];
} {
  const text = (xmlText || '').trim();
  if (!text) {
    return { playlistTitle: '', videos: [] };
  }

  const headerSection = text.replace(/<entry\b[\s\S]*?<\/entry>/gi, '');
  const feedTitleMatch = headerSection.match(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i);
  const playlistTitle = feedTitleMatch ? stripXmlCdataAndDecode(feedTitleMatch[1]) : '';

  const entryRegex = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  const seenIds = new Set<string>();
  const videos: YouTubeVideoListItem[] = [];

  let match: RegExpExecArray | null;
  while ((match = entryRegex.exec(text)) !== null) {
    const entry = match[1];
    const videoId = entry.match(/<yt:videoId>\s*([A-Za-z0-9_-]{11})\s*<\/yt:videoId>/i)?.[1]?.trim() || '';
    if (!videoId || seenIds.has(videoId)) continue;

    const rawTitle = entry.match(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i)?.[1] || '';
    const title = stripXmlCdataAndDecode(rawTitle);
    if (!title) continue;

    const rawAuthor =
      entry.match(/<author\b[^>]*>[\s\S]*?<name(?:\s[^>]*)?>([\s\S]*?)<\/name>/i)?.[1] ||
      entry.match(/<name(?:\s[^>]*)?>([\s\S]*?)<\/name>/i)?.[1] ||
      '';
    const channelName = stripXmlCdataAndDecode(rawAuthor) || 'قناة يوتيوب';

    seenIds.add(videoId);
    videos.push({
      videoId,
      title,
      channelName,
      duration: '',
      thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${videoId}`,
    });

    if (videos.length >= MAX_PLAYLIST_VIDEOS) break;
  }

  return { playlistTitle, videos };
}

export async function fetchYouTubePlaylist(params: {
  url: unknown;
  fetchFn?: typeof fetch;
}): Promise<YouTubePlaylistResult> {
  const fetchImpl = params.fetchFn || fetch;
  const { playlistId, canonicalUrl } = extractYouTubePlaylistId(params.url);

  const feedUrl = `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(
    playlistId
  )}`;
  const browseEndpoint = 'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false';
  const browseId = playlistId.startsWith('VL') ? playlistId : `VL${playlistId}`;

  const fetchXmlFeed = async (): Promise<{
    playlistTitle: string;
    videos: YouTubeVideoListItem[];
    statusReason: string;
    ok200: boolean;
  }> => {
    try {
      const resp = await fetchWithTimeout(
        feedUrl,
        {
          method: 'GET',
          headers: {
            'User-Agent': BROWSER_USER_AGENT,
            Accept: 'application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
            'Accept-Language': 'ar,en;q=0.9',
          },
        },
        fetchImpl
      );
      if (!resp.ok) {
        return {
          playlistTitle: '',
          videos: [],
          statusReason: `XML Feed: HTTP ${resp.status}`,
          ok200: false,
        };
      }
      const xml = await resp.text();
      const parsed = parseYouTubePlaylistXmlFeed(xml);
      return {
        playlistTitle: parsed.playlistTitle,
        videos: parsed.videos,
        statusReason: parsed.videos.length > 0 ? 'XML Feed: OK' : 'XML Feed: 0 entries',
        ok200: true,
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'network error';
      return {
        playlistTitle: '',
        videos: [],
        statusReason: `XML Feed: ${reason}`,
        ok200: false,
      };
    }
  };

  const fetchInnerTubeBrowse = async (): Promise<{
    playlistTitle: string;
    videos: YouTubeVideoListItem[];
    statusReason: string;
    ok200: boolean;
  }> => {
    try {
      const resp = await fetchWithTimeout(
        browseEndpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': BROWSER_USER_AGENT,
            'Accept-Language': 'ar,en;q=0.9',
            Origin: 'https://www.youtube.com',
            Referer: canonicalUrl,
          },
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'WEB',
                clientVersion: '2.20261001.00.00',
                hl: 'ar',
                gl: 'EG',
              },
            },
            browseId,
          }),
        },
        fetchImpl
      );
      if (!resp.ok) {
        return {
          playlistTitle: '',
          videos: [],
          statusReason: `InnerTube Browse: HTTP ${resp.status}`,
          ok200: false,
        };
      }
      const json = (await resp.json()) as unknown;
      const parsed = parseYouTubePlaylistYtInitialData(json, '');
      return {
        playlistTitle: parsed.playlistTitle,
        videos: parsed.videos,
        statusReason:
          parsed.videos.length > 0 ? 'InnerTube Browse: OK' : 'InnerTube Browse: 0 videos',
        ok200: true,
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'network error';
      return {
        playlistTitle: '',
        videos: [],
        statusReason: `InnerTube Browse: ${reason}`,
        ok200: false,
      };
    }
  };

  // Run primary XML feed first; also query InnerTube Browse when XML is empty or >= 15 videos
  const xmlResult = await fetchXmlFeed();
  let browseResult: {
    playlistTitle: string;
    videos: YouTubeVideoListItem[];
    statusReason: string;
    ok200: boolean;
  } = {
    playlistTitle: '',
    videos: [],
    statusReason: 'InnerTube Browse: skipped',
    ok200: true,
  };

  if (xmlResult.videos.length === 0 || xmlResult.videos.length >= 15) {
    browseResult = await fetchInnerTubeBrowse();
  }

  // Merge and deduplicate by videoId (prefer InnerTube order when it returns more items)
  const mergedVideos: YouTubeVideoListItem[] = [];
  const seenIds = new Set<string>();
  const xmlById = new Map(xmlResult.videos.map((v) => [v.videoId, v]));
  const browseById = new Map(browseResult.videos.map((v) => [v.videoId, v]));

  const primaryList =
    browseResult.videos.length > xmlResult.videos.length
      ? browseResult.videos
      : xmlResult.videos;
  const secondaryList =
    browseResult.videos.length > xmlResult.videos.length
      ? xmlResult.videos
      : browseResult.videos;

  for (const item of [...primaryList, ...secondaryList]) {
    if (seenIds.has(item.videoId)) continue;
    seenIds.add(item.videoId);

    const xmlItem = xmlById.get(item.videoId);
    const browseItem = browseById.get(item.videoId);
    mergedVideos.push({
      videoId: item.videoId,
      title: browseItem?.title || xmlItem?.title || item.title,
      channelName:
        (browseItem?.channelName && browseItem.channelName !== 'قناة يوتيوب'
          ? browseItem.channelName
          : '') ||
        xmlItem?.channelName ||
        item.channelName ||
        'قناة يوتيوب',
      duration: browseItem?.duration || xmlItem?.duration || item.duration || '',
      thumbnail: `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${item.videoId}`,
    });

    if (mergedVideos.length >= MAX_PLAYLIST_VIDEOS) break;
  }

  const playlistTitle =
    xmlResult.playlistTitle ||
    browseResult.playlistTitle ||
    'قائمة تشغيل يوتيوب';

  if (mergedVideos.length === 0) {
    const debugReason = `${xmlResult.statusReason} | ${browseResult.statusReason}`;
    console.error(`[youtube-playlist] ${playlistId}: ${debugReason}`);
    const status = xmlResult.ok200 && browseResult.ok200 ? 404 : 502;
    throw new YouTubeTranscriptError(
      status,
      `تعذر جلب فيديوهات قائمة التشغيل (${debugReason}). تأكد أن القائمة عامة (Public) وأن الرابط صحيح.`
    );
  }

  return {
    ok: true,
    playlistId,
    playlistTitle,
    videos: mergedVideos,
  };
}

