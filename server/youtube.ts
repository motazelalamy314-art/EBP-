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
  sourceType: 'youtube';
}

export class YouTubeTranscriptError extends Error {
  status: number;
  captionsDisabled: boolean;

  constructor(status: number, message: string, captionsDisabled = false) {
    super(message);
    this.name = 'YouTubeTranscriptError';
    this.status = status;
    this.captionsDisabled = captionsDisabled;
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

export function selectBestCaptionTrack(
  tracks: YouTubeCaptionTrack[]
): YouTubeCaptionTrack | null {
  if (!Array.isArray(tracks) || tracks.length === 0) return null;

  const validTracks = tracks.filter(
    (t) => t && typeof t.baseUrl === 'string' && t.baseUrl.trim().length > 0
  );
  if (validTracks.length === 0) return null;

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

  return [...validTracks].sort((a, b) => scoreTrack(b) - scoreTrack(a))[0];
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

const GEMINI_VIDEO_TIMEOUT_MS = 55_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  fetchFn: typeof fetch,
  timeoutMs = YOUTUBE_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, {
      ...init,
      signal: controller.signal,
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
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const resp = await fetchImpl(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(
          params.url
        )}&format=json`,
        { method: 'GET', signal: controller.signal }
      );
      if (!resp.ok) return '';
      const data = (await resp.json()) as { title?: unknown };
      return typeof data?.title === 'string' ? data.title.trim() : '';
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return '';
  }
}

export const YOUTUBE_EXTRACT_PROMPT =
  'فرّغ كل محتوى الفيديو ده وشرحه والأمثلة والقوانين اللي فيه بدقة وأمانة باللغة العربية الواضحة بدون اختصار.';

export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
export const GEMINI_YOUTUBE_MODEL = 'gemini-2.5-flash';
export const GEMINI_YOUTUBE_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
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
      return `مفتاح GEMINI_API_KEY غير صالح أو غير مفعّل (${status}). تأكد من إعداد مفتاح Google AI Studio الصحيح في متغيرات البيئة (Secrets).`;
    }
    if (status === 429) {
      return 'تم تجاوز الحد المجاني المسموح حالياً لـ Google Gemini API (429). حاول مرة أخرى بعد لحظات أو ارفع ملخص PDF.';
    }
    if (msg) {
      return `Gemini API (${status}): ${msg}`;
    }
  } catch {
    // Non-JSON error body
  }
  return `تعذر تحليل الفيديو عبر Google Gemini API (HTTP ${status}).`;
}

function inferTitleFromNotes(notes: string): string {
  const lines = notes
    .split(/\r?\n/)
    .map((line) => line.replace(/^#{1,6}\s*/, '').replace(/\*\*/g, '').trim())
    .filter((line) => line.length >= 4 && line.length <= 120);
  return lines[0] || 'شرح فيديو يوتيوب';
}

export async function extractYouTubeVideoWithGemini(params: {
  apiKey: string | undefined;
  youtubeUrl: string;
  title?: string;
  videoId?: string;
  fetchFn?: typeof fetch;
}): Promise<
  YouTubeTranscriptResult & {
    model: string;
    provider: string;
  }
> {
  const apiKey = (params.apiKey || '').trim();
  if (!apiKey) {
    throw new YouTubeTranscriptError(
      503,
      'مفتاح GEMINI_API_KEY غير مُعدّ على الخادم لتفريغ فيديو يوتيوب مباشرة. أضف GEMINI_API_KEY في متغيرات البيئة أو ارفع ملف PDF / ملخص الدرس مكانه.',
      true
    );
  }

  const { videoId: extractedId, canonicalUrl } = extractYouTubeVideoId(params.youtubeUrl);
  const videoId = params.videoId || extractedId;
  const fetchImpl = params.fetchFn || fetch;

  const callModel = async (modelName: string) => {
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
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    file_data: {
                      file_uri: canonicalUrl,
                    },
                  },
                  {
                    text: YOUTUBE_EXTRACT_PROMPT,
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.3,
              topP: 0.85,
            },
          }),
        },
        fetchImpl,
        GEMINI_VIDEO_TIMEOUT_MS
      );
    } catch (fetchErr) {
      const isAbort =
        fetchErr instanceof Error &&
        (fetchErr.name === 'AbortError' || /abort/i.test(fetchErr.message));
      throw new YouTubeTranscriptError(
        isAbort ? 504 : 502,
        isAbort
          ? 'استغرق تفريغ الفيديو وقتاً طويلاً عبر Google Gemini API. جرب رابط فيديو أقصر أو ارفع ملخص الدرس بصيغة PDF.'
          : 'تعذر الاتصال بخادم Google Gemini API لتفريغ الفيديو. تأكد من الاتصال وحاول مرة أخرى.'
      );
    }

    const rawText = await resp.text();
    if (!resp.ok) {
      throw new YouTubeTranscriptError(
        resp.status,
        parseGeminiUpstreamErrorMessage(rawText, resp.status)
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

    const content = extractGeminiResponseText(data).slice(0, MAX_YOUTUBE_TRANSCRIPT_CHARS);
    if (!content) {
      throw new YouTubeTranscriptError(
        502,
        'لم يُرجع Google Gemini API تفريغاً للفيديو. تأكد أن الفيديو متاح للعامة.'
      );
    }

    const finalTitle = (params.title || '').trim() || inferTitleFromNotes(content);
    return {
      title: finalTitle,
      description: '',
      transcript: content,
      content,
      url: canonicalUrl,
      videoId,
      languageCode: 'ar',
      model: modelName,
      provider: 'Google Gemini API',
      sourceType: 'youtube' as const,
    };
  };

  try {
    return await callModel(GEMINI_YOUTUBE_MODEL);
  } catch (err) {
    if (
      err instanceof YouTubeTranscriptError &&
      (err.status === 404 || err.status === 503 || err.status === 504)
    ) {
      let lastErr: unknown = err;
      for (const fallbackModel of GEMINI_YOUTUBE_FALLBACK_MODELS) {
        try {
          return await callModel(fallbackModel);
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
}

/**
 * Stage 1 of the two-stage YouTube study pipeline:
 * Extracts the complete video explanation, examples, and formulas directly via
 * Google Gemini API (GEMINI_API_KEY) without touching OpenRouter's $1 video credit limit.
 */
export async function extractYouTubeWithGeminiDirect(params: {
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


