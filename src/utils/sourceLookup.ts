import type { SourceImageAttachment, SourceItem, SourceType } from '../types/study.ts';

const SAFE_DATA_IMAGE_REGEX =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export function isSafeSourceImageDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 2_500_000 &&
    SAFE_DATA_IMAGE_REGEX.test(value.trim())
  );
}

export const YOUTUBE_NO_CAPTIONS_WARNING =
  'الفيديو ده مفهوش ترجمة أو نص مكتوب متاح، ارفع ملف PDF أو ملخص الدرس مكانه';

export const YOUTUBE_EXTRACTION_ERROR =
  'تعذر استخراج شرح الفيديو عبر الذكاء الاصطناعي. تأكد من أن الرابط عام وصالح أو جرب رفع ملف PDF أو ملخص الدرس مكانه.';

export interface YouTubeTranscriptLookupResult {
  title: string;
  content: string;
  transcript?: string;
  description?: string;
  url: string;
  videoId?: string;
  languageCode?: string;
  durationSeconds?: number;
  lengthSeconds?: number;
  hasMoreChunks?: boolean;
  chunkStartSec?: number;
  chunkEndSec?: number;
  chunksCount?: number;
  model?: string;
  provider?: string;
  source?: string;
  sourceType: 'youtube';
}

export function isBareUrlOnlySourceContent(content: string): boolean {
  const trimmed = (content || '').trim();
  return Boolean(trimmed) && /^https?:\/\/\S+$/i.test(trimmed);
}

export interface YouTubeVideoListItem {
  videoId: string;
  title: string;
  channelName: string;
  duration: string;
  thumbnail: string;
  url: string;
}

export interface YouTubePlaylistLookupResult {
  playlistId: string;
  playlistTitle: string;
  videos: YouTubeVideoListItem[];
}

export const DEFAULT_YOUTUBE_TRANSCRIPT_TIMEOUT_MS = 1_200_000;
export const YOUTUBE_CLIENT_CHUNK_DURATION_SECONDS = 1500;
export const YOUTUBE_CLIENT_INTER_CHUNK_DELAY_MS = 65_000;
export const MAX_YOUTUBE_CLIENT_CHUNKS = 12;

export interface YouTubeChunkProgressInfo {
  currentChunk: number;
  totalChunks: number;
  phase: 'initial' | 'waiting' | 'transcribing';
  statusText: string;
}

export type YouTubeTranscriptApiError = Error & {
  status?: number;
  retryDelayMs?: number;
};

function normalizeSafeYouTubeItem(raw: unknown): YouTubeVideoListItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Partial<YouTubeVideoListItem>;
  const videoId = typeof item.videoId === 'string' ? item.videoId.trim() : '';
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;

  const title = typeof item.title === 'string' ? item.title.trim() : '';
  if (!title) return null;

  const channelName =
    typeof item.channelName === 'string' && item.channelName.trim()
      ? item.channelName.trim()
      : 'قناة يوتيوب';
  const duration = typeof item.duration === 'string' ? item.duration.trim() : '';
  const fallbackThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  let thumbnail = fallbackThumb;
  if (typeof item.thumbnail === 'string' && item.thumbnail.trim()) {
    try {
      const parsed = new URL(item.thumbnail.trim());
      const host = parsed.hostname.toLowerCase();
      if (
        parsed.protocol === 'https:' &&
        (host === 'ytimg.com' ||
          host.endsWith('.ytimg.com') ||
          host === 'ggpht.com' ||
          host.endsWith('.ggpht.com'))
      ) {
        thumbnail = parsed.toString();
      }
    } catch {
      thumbnail = fallbackThumb;
    }
  }

  return {
    videoId,
    title,
    channelName,
    duration,
    thumbnail,
    url: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

export async function fetchYouTubeTranscriptFromApi(
  url: string,
  fetchFn: typeof fetch = fetch,
  options?: {
    timeoutMs?: number;
    startSec?: number;
    endSec?: number;
    titleHint?: string;
    durationSeconds?: number;
  }
): Promise<YouTubeTranscriptLookupResult> {
  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_YOUTUBE_TRANSCRIPT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const payload: Record<string, unknown> = { url: url.trim() };
  if (typeof options?.startSec === 'number' && Number.isFinite(options.startSec)) {
    payload.startSec = Math.max(0, Math.floor(options.startSec));
  }
  if (typeof options?.endSec === 'number' && Number.isFinite(options.endSec)) {
    payload.endSec = Math.max(0, Math.floor(options.endSec));
  }
  if (typeof options?.titleHint === 'string' && options.titleHint.trim()) {
    payload.titleHint = options.titleHint.trim();
  }
  if (
    typeof options?.durationSeconds === 'number' &&
    Number.isFinite(options.durationSeconds) &&
    options.durationSeconds > 0
  ) {
    payload.durationSeconds = Math.round(options.durationSeconds);
  }

  let resp: Response;
  try {
    resp = await fetchFn('/api/youtube-transcript', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === 'AbortError' || /abort/i.test(err.message))
    ) {
      const timeoutSeconds = Math.round(timeoutMs / 1000);
      throw new Error(
        `انتهت مهلة استخراج شرح الفيديو (${timeoutSeconds} ثانية). للفيديوهات الطويلة جداً تأكد من توفر ترجمة أو ارفع ملخص الدرس بصيغة PDF.`
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const rawText = await resp.text();
  let data:
    | (Partial<YouTubeTranscriptLookupResult> & {
        error?: string;
        details?: string;
        retryDelayMs?: number;
      })
    | null = null;
  if (rawText.trim()) {
    try {
      data = JSON.parse(rawText) as Partial<YouTubeTranscriptLookupResult> & {
        error?: string;
        details?: string;
        retryDelayMs?: number;
      };
    } catch {
      data = null;
    }
  }

  if (!resp.ok) {
    const errMsg = data?.error?.trim();
    const detailsMsg = data?.details?.trim();
    let finalMsg = '';
    if (errMsg && detailsMsg && !errMsg.includes(detailsMsg)) {
      finalMsg = `${errMsg} — ${detailsMsg}`;
    } else if (detailsMsg || errMsg) {
      finalMsg = detailsMsg || errMsg || '';
    } else {
      const rawSnippet = rawText.trim().slice(0, 240);
      finalMsg = rawSnippet
        ? `فشل استخراج الفيديو من الخادم (HTTP ${resp.status}): ${rawSnippet}`
        : `فشل استخراج الفيديو من الخادم (HTTP ${resp.status}).`;
    }
    throw Object.assign(new Error(finalMsg), {
      status: resp.status,
      retryDelayMs:
        typeof data?.retryDelayMs === 'number' && data.retryDelayMs > 0
          ? data.retryDelayMs
          : undefined,
    });
  }

  const content = (data?.content || '').trim();
  const hasTranscriptField = typeof data?.transcript === 'string';
  const transcriptText = hasTranscriptField ? data!.transcript!.trim() : '';
  if (!content || isBareUrlOnlySourceContent(content) || (hasTranscriptField && !transcriptText)) {
    throw new Error(
      data?.details?.trim() ||
        data?.error?.trim() ||
        'لم يرجع الخادم نصاً مفرغاً للفيديو.'
    );
  }

  const resolvedDuration =
    typeof data?.durationSeconds === 'number'
      ? data.durationSeconds
      : data?.lengthSeconds;

  return {
    title: (data?.title || '').trim() || 'شرح فيديو يوتيوب',
    content,
    transcript: data?.transcript,
    description: data?.description,
    url: (data?.url || url).trim(),
    videoId: data?.videoId,
    languageCode: data?.languageCode,
    durationSeconds: resolvedDuration,
    lengthSeconds: resolvedDuration,
    hasMoreChunks: Boolean(data?.hasMoreChunks),
    chunkStartSec: data?.chunkStartSec,
    chunkEndSec: data?.chunkEndSec,
    chunksCount: data?.chunksCount,
    model: data?.model,
    provider: data?.provider,
    source: data?.source,
    sourceType: 'youtube',
  };
}

export function parseYouTubeDurationLabel(rawLabel: unknown): number | undefined {
  if (typeof rawLabel !== 'string' || !rawLabel.trim()) return undefined;
  const parts = rawLabel
    .trim()
    .split(':')
    .map((p) => Number.parseInt(p.trim(), 10));
  if (parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return undefined;
  }
  const totalSeconds =
    parts.length === 3
      ? parts[0] * 3600 + parts[1] * 60 + parts[2]
      : parts[0] * 60 + parts[1];
  return totalSeconds > 0 ? totalSeconds : undefined;
}

export async function fetchFullYouTubeTranscriptWithChunkProgress(
  url: string,
  fetchFn: typeof fetch = fetch,
  options?: {
    timeoutMs?: number;
    durationSeconds?: number;
    interChunkDelayMs?: number;
    onProgress?: (info: YouTubeChunkProgressInfo) => void;
    sleepFn?: (ms: number) => Promise<void>;
  }
): Promise<YouTubeTranscriptLookupResult> {
  const sleepImpl =
    options?.sleepFn ||
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const interChunkDelayMs =
    typeof options?.interChunkDelayMs === 'number' && options.interChunkDelayMs >= 0
      ? options.interChunkDelayMs
      : YOUTUBE_CLIENT_INTER_CHUNK_DELAY_MS;

  const knownDuration =
    typeof options?.durationSeconds === 'number' &&
    Number.isFinite(options.durationSeconds) &&
    options.durationSeconds > 0
      ? Math.round(options.durationSeconds)
      : undefined;
  const shouldSliceFirstChunk =
    typeof knownDuration === 'number' &&
    knownDuration > YOUTUBE_CLIENT_CHUNK_DURATION_SECONDS;

  options?.onProgress?.({
    currentChunk: 1,
    totalChunks: shouldSliceFirstChunk
      ? Math.min(
          MAX_YOUTUBE_CLIENT_CHUNKS,
          Math.ceil(knownDuration / YOUTUBE_CLIENT_CHUNK_DURATION_SECONDS)
        )
      : 1,
    phase: 'initial',
    statusText: 'جاري تفريغ الفيديو واستخراج النص...',
  });

  let first: YouTubeTranscriptLookupResult;
  try {
    first = await fetchYouTubeTranscriptFromApi(url, fetchFn, {
      timeoutMs: options?.timeoutMs,
      ...(shouldSliceFirstChunk
        ? {
            startSec: 0,
            endSec: YOUTUBE_CLIENT_CHUNK_DURATION_SECONDS,
            durationSeconds: knownDuration,
          }
        : {}),
    });
  } catch (err) {
    const apiErr = err as YouTubeTranscriptApiError;
    const isSliceableTimeoutOrTokenErr =
      !shouldSliceFirstChunk &&
      (apiErr?.status === 504 ||
        (apiErr?.status === 400 &&
          /token|exceeds|1048576|250000|timeout|65s/i.test(apiErr.message || '')));

    if (apiErr?.status === 429) {
      const waitMs =
        typeof apiErr.retryDelayMs === 'number' && apiErr.retryDelayMs > 0
          ? apiErr.retryDelayMs
          : interChunkDelayMs;
      const waitSec = Math.max(1, Math.round(waitMs / 1000));
      options?.onProgress?.({
        currentChunk: 1,
        totalChunks: 1,
        phase: 'waiting',
        statusText: `جاري تفريغ الجزء 1... (انتظار ${waitSec} ثانية لتجنب حد المجاني)`,
      });
      await sleepImpl(waitMs);
      options?.onProgress?.({
        currentChunk: 1,
        totalChunks: 1,
        phase: 'transcribing',
        statusText: 'جاري تفريغ الجزء 1...',
      });
      first = await fetchYouTubeTranscriptFromApi(url, fetchFn, {
        startSec: 0,
        endSec: YOUTUBE_CLIENT_CHUNK_DURATION_SECONDS,
        durationSeconds: knownDuration,
        timeoutMs: 120_000,
      });
    } else if (isSliceableTimeoutOrTokenErr) {
      options?.onProgress?.({
        currentChunk: 1,
        totalChunks: 1,
        phase: 'transcribing',
        statusText: 'جاري تفريغ الجزء 1 (أول 25 دقيقة)...',
      });
      first = await fetchYouTubeTranscriptFromApi(url, fetchFn, {
        startSec: 0,
        endSec: YOUTUBE_CLIENT_CHUNK_DURATION_SECONDS,
        durationSeconds: knownDuration,
        timeoutMs: 120_000,
      });
    } else {
      throw err;
    }
  }

  const totalDuration = first.durationSeconds ?? first.lengthSeconds ?? knownDuration ?? 0;
  const needsMoreChunks =
    Boolean(first.hasMoreChunks) ||
    (first.source === 'gemini-video' &&
      totalDuration > YOUTUBE_CLIENT_CHUNK_DURATION_SECONDS &&
      (first.chunkEndSec ?? 0) > 0 &&
      (first.chunkEndSec ?? 0) < totalDuration);

  if (!needsMoreChunks) {
    return first;
  }

  const nextStart =
    typeof first.chunkEndSec === 'number' && first.chunkEndSec > 0
      ? first.chunkEndSec
      : YOUTUBE_CLIENT_CHUNK_DURATION_SECONDS;

  const slices: Array<{ chunkIndex: number; startSec: number; endSec: number }> = [];
  if (totalDuration > 0) {
    const cappedTotal = Math.min(
      Math.ceil(totalDuration),
      MAX_YOUTUBE_CLIENT_CHUNKS * YOUTUBE_CLIENT_CHUNK_DURATION_SECONDS
    );
    for (
      let s = nextStart, idx = 2;
      s < cappedTotal && idx <= MAX_YOUTUBE_CLIENT_CHUNKS;
      s += YOUTUBE_CLIENT_CHUNK_DURATION_SECONDS, idx += 1
    ) {
      const e = Math.min(cappedTotal, s + YOUTUBE_CLIENT_CHUNK_DURATION_SECONDS);
      if (e - s < 10) break;
      slices.push({ chunkIndex: idx, startSec: s, endSec: e });
    }
  } else {
    for (let idx = 2; idx <= MAX_YOUTUBE_CLIENT_CHUNKS; idx += 1) {
      slices.push({
        chunkIndex: idx,
        startSec: (idx - 1) * YOUTUBE_CLIENT_CHUNK_DURATION_SECONDS,
        endSec: idx * YOUTUBE_CLIENT_CHUNK_DURATION_SECONDS,
      });
    }
  }

  if (slices.length === 0) {
    return first;
  }

  const totalChunks = 1 + slices.length;
  const firstText = (first.transcript || first.content)
    .trim()
    .replace(/^\[الجزء\s+1\]\s*/i, '')
    .trim();
  const parts: Array<{ chunkIndex: number; text: string }> = [
    { chunkIndex: 1, text: firstText },
  ];

  for (const slice of slices) {
    const waitSec = Math.max(1, Math.round(interChunkDelayMs / 1000));
    options?.onProgress?.({
      currentChunk: slice.chunkIndex,
      totalChunks,
      phase: 'waiting',
      statusText: `جاري تفريغ الجزء ${slice.chunkIndex} من ${totalChunks}... (انتظار ${waitSec} ثانية لتجنب حد المجاني)`,
    });
    await sleepImpl(interChunkDelayMs);

    options?.onProgress?.({
      currentChunk: slice.chunkIndex,
      totalChunks,
      phase: 'transcribing',
      statusText: `جاري تفريغ الجزء ${slice.chunkIndex} من ${totalChunks}...`,
    });

    try {
      let chunkRes: YouTubeTranscriptLookupResult;
      try {
        chunkRes = await fetchYouTubeTranscriptFromApi(url, fetchFn, {
          startSec: slice.startSec,
          endSec: slice.endSec,
          titleHint: first.title,
          durationSeconds: totalDuration > 0 ? totalDuration : undefined,
          timeoutMs: 120_000,
        });
      } catch (chunkErr) {
        const apiErr = chunkErr as YouTubeTranscriptApiError;
        if (apiErr?.status === 429) {
          const retryMs =
            typeof apiErr.retryDelayMs === 'number' && apiErr.retryDelayMs > 0
              ? apiErr.retryDelayMs
              : interChunkDelayMs;
          const retrySec = Math.max(1, Math.round(retryMs / 1000));
          options?.onProgress?.({
            currentChunk: slice.chunkIndex,
            totalChunks,
            phase: 'waiting',
            statusText: `جاري تفريغ الجزء ${slice.chunkIndex} من ${totalChunks}... (انتظار ${retrySec} ثانية لتجنب حد المجاني)`,
          });
          await sleepImpl(retryMs);
          options?.onProgress?.({
            currentChunk: slice.chunkIndex,
            totalChunks,
            phase: 'transcribing',
            statusText: `جاري تفريغ الجزء ${slice.chunkIndex} من ${totalChunks}...`,
          });
          chunkRes = await fetchYouTubeTranscriptFromApi(url, fetchFn, {
            startSec: slice.startSec,
            endSec: slice.endSec,
            titleHint: first.title,
            durationSeconds: totalDuration > 0 ? totalDuration : undefined,
            timeoutMs: 120_000,
          });
        } else {
          throw chunkErr;
        }
      }

      const sliceText = (chunkRes.transcript || chunkRes.content)
        .trim()
        .replace(new RegExp(`^\\[الجزء\\s+${slice.chunkIndex}\\]\\s*`, 'i'), '')
        .trim();
      if (sliceText) {
        parts.push({ chunkIndex: slice.chunkIndex, text: sliceText });
      }
    } catch (sliceErr) {
      const apiErr = sliceErr as YouTubeTranscriptApiError;
      if (totalDuration === 0 && (apiErr?.status === 400 || apiErr?.status === 502)) {
        break;
      }
      throw sliceErr;
    }
  }

  const combinedTranscript = parts
    .map((p) => `[الجزء ${p.chunkIndex}]\n${p.text}`)
    .join('\n\n');

  return {
    ...first,
    transcript: combinedTranscript,
    content: combinedTranscript,
    chunksCount: parts.length,
    durationSeconds: totalDuration > 0 ? totalDuration : first.durationSeconds,
    lengthSeconds: totalDuration > 0 ? totalDuration : first.lengthSeconds,
    hasMoreChunks: false,
  };
}

export interface YouTubeSearchSelectionDraft {
  sourceType: 'video_link';
  externalUrlInput: string;
  scrapedSourceUrl: string;
  title: string;
  rawText: string;
  autoSaved: false;
  autoSplitBranches: false;
}

export function buildYouTubeSearchSelectionDraft(
  video: Pick<YouTubeVideoListItem, 'title' | 'url'>,
  transcriptResult?: Pick<YouTubeTranscriptLookupResult, 'content' | 'url'> | null
): YouTubeSearchSelectionDraft {
  const cleanVideoTitle = (video.title || '').trim();
  const cleanVideoUrl = (video.url || '').trim();
  const resolvedUrl = (transcriptResult?.url || cleanVideoUrl).trim();
  const verbatimContent = (transcriptResult?.content || '').trim();

  return {
    sourceType: 'video_link',
    externalUrlInput: cleanVideoUrl,
    scrapedSourceUrl: transcriptResult ? resolvedUrl : '',
    title: cleanVideoTitle,
    rawText: verbatimContent,
    autoSaved: false,
    autoSplitBranches: false,
  };
}

export async function searchYouTubeVideosFromApi(
  query: string,
  fetchFn: typeof fetch = fetch
): Promise<YouTubeVideoListItem[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    throw new Error('يرجى إدخال عنوان الدرس المراد البحث عنه.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  let resp: Response;
  try {
    resp = await fetchFn('/api/youtube-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: cleanQuery, limit: 8 }),
      signal: controller.signal,
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === 'AbortError' || /abort/i.test(err.message))
    ) {
      throw new Error('استغرق البحث على يوتيوب وقتاً طويلاً. حاول مرة أخرى.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const rawText = await resp.text();
  let data: { ok?: boolean; videos?: unknown[]; error?: string } | null = null;
  if (rawText.trim()) {
    try {
      data = JSON.parse(rawText) as { ok?: boolean; videos?: unknown[]; error?: string };
    } catch {
      data = null;
    }
  }

  if (!resp.ok) {
    throw new Error(data?.error?.trim() || 'تعذر البحث على يوتيوب حالياً.');
  }

  const rawList = Array.isArray(data?.videos) ? data.videos : [];
  return rawList
    .map(normalizeSafeYouTubeItem)
    .filter((v): v is YouTubeVideoListItem => v !== null)
    .slice(0, 8);
}

export async function fetchYouTubePlaylistFromApi(
  url: string,
  fetchFn: typeof fetch = fetch
): Promise<YouTubePlaylistLookupResult> {
  const cleanUrl = url.trim();
  if (!cleanUrl) {
    throw new Error('يرجى إدخال رابط قائمة التشغيل أولاً.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  let resp: Response;
  try {
    resp = await fetchFn('/api/youtube-playlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: cleanUrl }),
      signal: controller.signal,
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === 'AbortError' || /abort/i.test(err.message))
    ) {
      throw new Error('استغرق جلب قائمة التشغيل وقتاً طويلاً. حاول مرة أخرى.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const rawText = await resp.text();
  let data: {
    ok?: boolean;
    playlistId?: string;
    playlistTitle?: string;
    videos?: unknown[];
    error?: string;
  } | null = null;
  if (rawText.trim()) {
    try {
      data = JSON.parse(rawText) as {
        ok?: boolean;
        playlistId?: string;
        playlistTitle?: string;
        videos?: unknown[];
        error?: string;
      };
    } catch {
      data = null;
    }
  }

  if (!resp.ok) {
    throw new Error(data?.error?.trim() || 'تعذر جلب دروس قائمة التشغيل من يوتيوب.');
  }

  const rawList = Array.isArray(data?.videos) ? data.videos : [];
  const videos = rawList
    .map(normalizeSafeYouTubeItem)
    .filter((v): v is YouTubeVideoListItem => v !== null);

  return {
    playlistId: typeof data?.playlistId === 'string' ? data.playlistId : '',
    playlistTitle:
      typeof data?.playlistTitle === 'string' && data.playlistTitle.trim()
        ? data.playlistTitle.trim()
        : 'قائمة تشغيل يوتيوب',
    videos,
  };
}

const SOURCE_TYPE_NAMES: Record<SourceType, string> = {
  ministry_book: 'كتاب الوزارة',
  summary_sheet: 'ملزمة / تلخيص',
  video_article: 'رابط فيديو / مقال',
  video_link: 'فيديو يوتيوب (شرح مستخرج)',
  playlist: 'قائمة تشغيل',
  web_article: 'مقال / موقع خارجي',
};

export function sanitizeWebSourceContent(content: string): string {
  return (content || '')
    .replace(/\r\n/g, '\n')
    .replace(/^(?:URL Source|Published Time|Markdown Content):\s*.*$/gim, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]+\)/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatSourceLevelTag(
  src: Pick<SourceItem, 'level'>,
  arabicOnlyLabels = false
): string {
  if (arabicOnlyLabels) {
    return src.level === 'A-Level' ? 'المستوى المتقدم' : 'المستوى العادي';
  }
  return src.level === 'A-Level'
    ? 'A-Level (مستوى رفيع / متقدم)'
    : 'O-Level (مستوى عادي)';
}

const STOP_WORDS = new Set([
  'الدرس',
  'درس',
  'الوحده',
  'وحده',
  'الفصل',
  'فصل',
  'الباب',
  'باب',
  'المحور',
  'محور',
  'الموضوع',
  'موضوع',
  'الاول',
  'الثاني',
  'الثالث',
  'الرابع',
  'الخامس',
  'السادس',
  'السابع',
  'الثامن',
  'التاسع',
  'العاشر',
  'في',
  'من',
  'علي',
  'على',
  'عن',
  'الي',
  'إلى',
  'مع',
  'او',
  'أو',
  'هذا',
  'هذه',
  'ما',
  'كيف',
  'لماذا',
  'هل',
  'lesson',
  'unit',
  'chapter',
  'module',
  'topic',
  'section',
  'part',
  'the',
  'and',
  'of',
  'in',
  'on',
  'at',
  'for',
  'to',
  'a',
  'an',
  'with',
  'by',
  'is',
  'are',
]);

export function normalizeSearchText(input: string): string {
  return (input || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u0640]/g, '') // tatweel
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function stripOrdinalPrefix(title: string): string {
  return (title || '')
    .trim()
    .replace(
      /^(?:الدرس|الوحدة|الفصل|الباب|المحور|الموضوع)\s+(?:الأول|الاول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|[\d٠-٩]+)\s*[:\-–—.]?\s*/i,
      ''
    )
    .replace(
      /^(?:lesson|unit|chapter|module|topic|section|part)\s+[\divx]+\s*[:\-–—.]?\s*/i,
      ''
    )
    .replace(/^(?:\d+|[٠-٩]+)\s*[.)\-–—:]\s*/, '')
    .trim();
}

export function extractSearchKeywords(text: string): string[] {
  const norm = normalizeSearchText(text);
  if (!norm) return [];
  const rawTokens = norm.split(' ');
  const seen = new Set<string>();
  const keywords: string[] = [];

  for (const token of rawTokens) {
    if (token.length < 2 || /^\d+$/.test(token) || STOP_WORDS.has(token)) {
      continue;
    }
    if (!seen.has(token)) {
      seen.add(token);
      keywords.push(token);
    }
    // Also add Arabic definite-article-stripped stem when long enough
    if (token.startsWith('ال') && token.length >= 5) {
      const bare = token.slice(2);
      if (!STOP_WORDS.has(bare) && !seen.has(bare)) {
        seen.add(bare);
        keywords.push(bare);
      }
    }
  }

  return keywords;
}

function cleanOutlineLine(raw: string): string {
  return raw
    .trim()
    .replace(/^[\u2022\-*•+]+\s*/, '')
    .replace(/^(?:\d+|[٠-٩]+)\s*[.)\-–—:]\s*/, '')
    .replace(/\.{2,}\s*\d*\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export interface ParsedOutlineBranch {
  title: string;
  lessons: string[];
}

/**
 * Parses a pasted quick outline/list of branches and lessons into structured branches.
 * Supports:
 * 1) Markdown headings (# Branch) + bulleted or plain lessons
 * 2) Colon headers ("الفرع:" + lines underneath) or inline colon lists ("الجبر: درس 1، درس 2")
 * 3) Plain branch lines + bulleted/numbered/indented lesson lines
 * 4) Blank-line separated blocks (first line = branch, remaining lines = lessons)
 */
export function parseManualCurriculumOutline(rawOutline: string): ParsedOutlineBranch[] {
  const normalized = (rawOutline || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const allLines = normalized.split('\n');
  const hasExplicitBulletsOrIndent = allLines.some((line) =>
    /^(?:\s{2,}|\t|[-*•+]\s+|(?:\d+|[٠-٩]+)\s*[.)\-]\s+)/.test(line)
  );
  const hasHashHeaders = allLines.some((line) => /^#{1,6}\s+/.test(line.trim()));

  // Pure blank-line block mode when no # headers and no bullets/indentation are used
  if (!hasExplicitBulletsOrIndent && !hasHashHeaders) {
    const blocks = normalized
      .split(/\n\s*\n/)
      .map((b) =>
        b
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
      )
      .filter((lines) => lines.length > 0);

    const out: ParsedOutlineBranch[] = [];
    for (const blockLines of blocks) {
      if (blockLines.length === 1) {
        const line = blockLines[0];
        const colonIdx = line.indexOf(':');
        const arabicColonIdx = line.indexOf('：');
        const splitIdx = colonIdx !== -1 ? colonIdx : arabicColonIdx;
        if (splitIdx > 0) {
          const left = cleanOutlineLine(line.slice(0, splitIdx));
          const right = line.slice(splitIdx + 1).trim();
          const inlineLessons = right
            ? right
                .split(/[،,;؛|]+/)
                .map((x) => cleanOutlineLine(x))
                .filter(Boolean)
            : [];
          if (left) {
            out.push({ title: left, lessons: inlineLessons });
            continue;
          }
        }
        const cleanSingle = cleanOutlineLine(line);
        if (cleanSingle) {
          out.push({ title: cleanSingle, lessons: [] });
        }
        continue;
      }

      // Multi-line block without bullets/hashes: first line is branch, rest are lessons
      // Unless multiple lines contain inline "Branch: l1, l2" syntax
      const allInlineLists = blockLines.every((l) => {
        const idx = l.indexOf(':');
        return idx > 0 && /[،,;؛|]/.test(l.slice(idx + 1));
      });
      if (allInlineLists) {
        for (const l of blockLines) {
          const idx = l.indexOf(':');
          const title = cleanOutlineLine(l.slice(0, idx));
          const lessons = l
            .slice(idx + 1)
            .split(/[،,;؛|]+/)
            .map((x) => cleanOutlineLine(x))
            .filter(Boolean);
          if (title) out.push({ title, lessons });
        }
      } else {
        const branchTitle = cleanOutlineLine(blockLines[0].replace(/[:：]\s*$/, ''));
        const lessons = blockLines.slice(1).map(cleanOutlineLine).filter(Boolean);
        if (branchTitle) {
          out.push({ title: branchTitle, lessons });
        }
      }
    }
    return out;
  }

  // Structured outline mode (hashes / bullets / indents / colons)
  const branches: ParsedOutlineBranch[] = [];
  let current: ParsedOutlineBranch | null = null;

  const ensureBranch = (fallbackTitle: string) => {
    if (!current) {
      current = { title: fallbackTitle, lessons: [] };
      branches.push(current);
    }
    return current;
  };

  for (const rawLine of allLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // 1. Markdown heading -> always a new branch
    const hashMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (hashMatch) {
      const title = cleanOutlineLine(hashMatch[1].replace(/[:：]\s*$/, ''));
      if (title) {
        current = { title, lessons: [] };
        branches.push(current);
      }
      continue;
    }

    // 2. Indented or bulleted/numbered line -> lesson under current branch
    const isIndented = /^(?:\s{2,}|\t)/.test(rawLine);
    const isBulleted = /^(?:[-*•+]\s+|(?:\d+|[٠-٩]+)\s*[.)\-]\s+)/.test(trimmed);
    if (isIndented || isBulleted) {
      const lessonTitle = cleanOutlineLine(trimmed);
      if (lessonTitle) {
        const target = ensureBranch('عام');
        target.lessons.push(lessonTitle);
      }
      continue;
    }

    // 3. Trailing colon -> explicit branch header
    if (/[:：]\s*$/.test(trimmed)) {
      const title = cleanOutlineLine(trimmed.replace(/[:：]\s*$/, ''));
      if (title) {
        current = { title, lessons: [] };
        branches.push(current);
      }
      continue;
    }

    // 4. Inline "Branch: lesson1, lesson2"
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx > 0 && /[،,;؛|]/.test(trimmed.slice(colonIdx + 1))) {
      const title = cleanOutlineLine(trimmed.slice(0, colonIdx));
      const lessons = trimmed
        .slice(colonIdx + 1)
        .split(/[،,;؛|]+/)
        .map((x) => cleanOutlineLine(x))
        .filter(Boolean);
      if (title) {
        current = { title, lessons };
        branches.push(current);
      }
      continue;
    }

    // 5. Plain unindented line:
    // If the outline uses # headers without bullets, plain lines under a # header are lessons.
    // Otherwise, plain unindented lines are branch headers.
    if (hasHashHeaders && !hasExplicitBulletsOrIndent && current) {
      const lessonTitle = cleanOutlineLine(trimmed);
      if (lessonTitle) current.lessons.push(lessonTitle);
    } else {
      const title = cleanOutlineLine(trimmed);
      if (title) {
        current = { title, lessons: [] };
        branches.push(current);
      }
    }
  }

  return branches;
}

export const DEFAULT_STUDY_SOURCE_MAX_CHARS = 35000;
export const DETAILED_LESSON_MIN_SOURCE_CHARS = 18000;

export const FULL_BOOK_SAMPLING_NOTE =
  'هذا مقتطف ممثل من الكتاب الكامل المكون من جميع الفصول — لا تدّعِ أن الفصول اللاحقة غير مرفوعة.';

export interface BookPageBlock {
  pageNumber: number | null;
  pageLabel: string;
  markerLine: string;
  bodyText: string;
  rawBlock: string;
  index: number;
}

const BOOK_PAGE_HEADER_LINE_REGEX =
  /^\s*-{2,}\s*\[?\s*(?:صفحة|الصفحة|page)\s*([0-9٠-٩۰-۹]+)\s*\]?\s*-{2,}\s*$/i;

const ARABIC_ORDINALS_MAP: Array<[string, number]> = [
  ['الحادي عشر', 11],
  ['الحاديه عشر', 11],
  ['الثاني عشر', 12],
  ['الثانيه عشر', 12],
  ['الثالث عشر', 13],
  ['الثالثه عشر', 13],
  ['الرابع عشر', 14],
  ['الرابع عش', 14],
  ['الخامس عشر', 15],
  ['الاول', 1],
  ['الأول', 1],
  ['الاولى', 1],
  ['الأولى', 1],
  ['الثاني', 2],
  ['الثانية', 2],
  ['التاني', 2],
  ['الثالث', 3],
  ['الثالثة', 3],
  ['التالت', 3],
  ['الرابع', 4],
  ['الرابعة', 4],
  ['الخامس', 5],
  ['الخامسة', 5],
  ['السادس', 6],
  ['السادسة', 6],
  ['السابع', 7],
  ['السابعة', 7],
  ['الثامن', 8],
  ['الثامنة', 8],
  ['التاسع', 9],
  ['التاسعة', 9],
  ['العاشر', 10],
  ['العاشرة', 10],
];

export function splitSourceIntoBookPages(content: string): BookPageBlock[] {
  const normalized = (content || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const lines = normalized.split('\n');
  const pages: BookPageBlock[] = [];
  let currentMarker = '';
  let currentPageNumber: number | null = null;
  let buffer: string[] = [];

  const flushBlock = () => {
    const bodyText = buffer.join('\n').trim();
    if (!currentMarker && !bodyText) return;
    const rawBlock = currentMarker
      ? bodyText
        ? `${currentMarker}\n${bodyText}`
        : currentMarker
      : bodyText;
    const pageLabel =
      currentPageNumber !== null ? `صفحة ${currentPageNumber}` : 'مقدمة المصدر';
    pages.push({
      pageNumber: currentPageNumber,
      pageLabel,
      markerLine: currentMarker,
      bodyText,
      rawBlock,
      index: pages.length,
    });
  };

  for (const line of lines) {
    const match = line.match(BOOK_PAGE_HEADER_LINE_REGEX);
    if (match) {
      flushBlock();
      const parsed = Number.parseInt(toAsciiPageDigits(match[1]), 10);
      currentPageNumber = Number.isFinite(parsed) ? parsed : null;
      currentMarker = line.trim();
      buffer = [];
    } else {
      buffer.push(line);
    }
  }
  flushBlock();

  return pages;
}

export interface RequestedPageCriteria {
  explicitPages: Set<number>;
  explicitRanges: Array<{ start: number; end: number }>;
  chapterNumbers: Set<number>;
}

export function parseRequestedPageCriteria(text: string): RequestedPageCriteria {
  const ascii = toAsciiPageDigits(text || '');
  const explicitPages = new Set<number>();
  const explicitRanges: Array<{ start: number; end: number }> = [];
  const chapterNumbers = new Set<number>();

  // Explicit page ranges: "من صفحة 40 إلى 55", "صفحات 12-20", "pages 30 to 45"
  const rangeRegex =
    /(?:من\s+)?(?:صفح(?:ة|ات)|ص|pages?|pp?\.?)\s*[:.]?\s*(\d{1,4})\s*(?:إلى|الى|حتى|to|and|[-–—:])\s*(?:صفحة\s*|ص\s*)?(\d{1,4})/gi;
  let match: RegExpExecArray | null;
  while ((match = rangeRegex.exec(ascii)) !== null) {
    const a = Number.parseInt(match[1], 10);
    const b = Number.parseInt(match[2], 10);
    if (Number.isFinite(a) && Number.isFinite(b) && a >= 1 && b >= 1) {
      const start = Math.min(a, b);
      const end = Math.max(a, b);
      if (end - start <= 120) {
        explicitRanges.push({ start, end });
        for (let p = start; p <= end; p += 1) {
          explicitPages.add(p);
        }
      }
    }
  }

  // Standalone page mentions: "صفحة 120", "ص 120", "page 120", "p. 120"
  const singlePageRegex = /(?:صفح(?:ة|ات)|ص|pages?|p\.?)\s*[:.]?\s*(\d{1,4})\b/gi;
  while ((match = singlePageRegex.exec(ascii)) !== null) {
    const p = Number.parseInt(match[1], 10);
    if (Number.isFinite(p) && p >= 1) {
      explicitPages.add(p);
    }
  }

  // Chapter / Unit / Part numeric mentions: "الفصل 11", "الوحدة 5", "chapter 8"
  const chapterNumRegex =
    /(?:الفصل|الوحدة|الباب|المحور|الدرس|chapter|unit|module|part)\s*[:.#-]?\s*(\d{1,3})\b/gi;
  while ((match = chapterNumRegex.exec(ascii)) !== null) {
    const c = Number.parseInt(match[1], 10);
    if (Number.isFinite(c) && c >= 1) {
      chapterNumbers.add(c);
    }
  }

  const normText = normalizeSearchText(ascii);
  for (const [ordLabel, ordVal] of ARABIC_ORDINALS_MAP) {
    const normOrd = normalizeSearchText(ordLabel);
    if (
      normOrd &&
      new RegExp(
        `(?:الفصل|الوحده|الباب|المحور|الدرس)\\s+${normOrd}\\b`,
        'i'
      ).test(normText)
    ) {
      chapterNumbers.add(ordVal);
    }
  }

  return { explicitPages, explicitRanges, chapterNumbers };
}

function isFullBookOverviewRequest(params: {
  explicitFullBookReview?: boolean;
  hasSearchTarget: boolean;
  cleanLesson: string;
  cleanBranch: string;
  cleanQuery: string;
}): boolean {
  const { explicitFullBookReview, hasSearchTarget, cleanLesson, cleanBranch, cleanQuery } =
    params;

  if (!hasSearchTarget) return true;

  const combined = `${cleanBranch} ${cleanLesson} ${cleanQuery}`.trim();
  const explicitMultiChapterOrWholeBook =
    /(?:الكتاب\s*كامل|كامل\s*الكتاب|الكتاب\s*بأكمله|الكتاب\s*كله|المنهج\s*كامل|كل\s*الفصول|جميع\s*الفصول|كل\s*الوحدات|جميع\s*الوحدات|كل\s*الأبواب|كل\s*الابواب|جميع\s*الأبواب|جميع\s*الابواب|كل\s*الدروس|جميع\s*الدروس|مراجع[هة]\s*(?:شامل[هة]\s*(?:علي|على)\s*)?الكتاب|ملخص\s*الكتاب|امتحان\s*(?:علي|على)\s*الكتاب|فصول\s*الكتاب|من\s*الغلاف|all\s*chapters|entire\s*book|whole\s*book|full\s*book|all\s*units|chapters?\s*\d+\s*[-–toإلى]+\s*\d+|(?:الفصل|الوحدة|الباب)\s*(?:\d+|الأول|الاول)\s*(?:إلى|الى|حتى|-|–)\s*(?:\d+|الأخير|الاخير))/i.test(
      toAsciiPageDigits(combined)
    );

  if (explicitMultiChapterOrWholeBook) {
    return true;
  }

  const branchMeansAll =
    !cleanBranch ||
    /^(?:الكل|كل\s*الفروع|جميع\s*الفروع|كل\s*الوحدات|جميع\s*الوحدات|الكتاب\s*كامل)$/i.test(
      cleanBranch
    );

  if (explicitFullBookReview && branchMeansAll && !cleanLesson) {
    return true;
  }

  return false;
}

interface CandidateWindow {
  start: number;
  end: number;
  score: number;
}

function isLikelyTocWindow(rawSlice: string): boolean {
  const lines = rawSlice
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return false;
  const dotLeaderLines = lines.filter((l) => /\.{3,}\s*[0-9٠-٩]+/.test(l)).length;
  if (dotLeaderLines >= 2 || dotLeaderLines / lines.length >= 0.35) {
    return true;
  }
  if (lines.length < 4) return false;
  const hasTocHeading = lines.some((l) =>
    /^(?:table of contents|contents|فهرس(?:\s+\S+){0,4}|المحتويات)$/i.test(l)
  );
  const shortLineRatio = lines.filter((l) => l.length <= 56).length / lines.length;
  return hasTocHeading && shortLineRatio > 0.6;
}

function isLikelyChapterStartPage(bodyText: string): boolean {
  const head = bodyText.split(/\r?\n/).slice(0, 6).join('\n');
  return /(?:^|\n)\s*(?:#{1,4}\s*)?(?:الفصل|الوحدة|الباب|المحور|chapter|unit|module|part)\s+(?:[0-9٠-٩IVX]+|الأول|الاول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|الحادي\s+عشر|الثاني\s+عشر|الثالث\s+عشر)/i.test(
    head
  );
}

function trimTextPreservingLines(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const lastBreak = slice.lastIndexOf('\n');
  if (lastBreak > maxChars * 0.55) {
    return slice.slice(0, lastBreak).trim();
  }
  return slice.trim();
}

function samplePaginatedBookProportionally(params: {
  pages: BookPageBlock[];
  budgetChars: number;
  keywords: string[];
}): {
  text: string;
  sampledPages: BookPageBlock[];
} {
  const { pages, budgetChars, keywords } = params;
  if (pages.length === 0) {
    return { text: '', sampledPages: [] };
  }

  // If the whole paginated book already fits comfortably inside budget, return all pages!
  const joinedFull = pages.map((p) => p.rawBlock).join('\n\n');
  if (joinedFull.length <= budgetChars) {
    return { text: joinedFull, sampledPages: pages };
  }

  const selectedIdxSet = new Set<number>();

  // 1. Always capture opening / TOC pages (first 2 non-empty pages or TOC-looking early pages)
  const earlyLimit = Math.min(pages.length, 4);
  let tocIncluded = 0;
  for (let i = 0; i < earlyLimit; i += 1) {
    const p = pages[i];
    if (!p.bodyText.trim()) continue;
    if (i === 0 || isLikelyTocWindow(p.bodyText)) {
      selectedIdxSet.add(i);
      tocIncluded += 1;
      if (tocIncluded >= 2) break;
    }
  }

  // 2. Capture detected chapter-opening pages across the entire book
  const chapterStartIndices: number[] = [];
  for (let i = 0; i < pages.length; i += 1) {
    const body = pages[i].bodyText;
    if (!body.trim()) continue;
    if (!isLikelyTocWindow(body) && isLikelyChapterStartPage(body)) {
      chapterStartIndices.push(i);
    }
  }

  const maxSlots = Math.max(6, Math.min(28, Math.floor(budgetChars / 950)));
  if (chapterStartIndices.length > 0) {
    const step =
      chapterStartIndices.length <= maxSlots
        ? 1
        : chapterStartIndices.length / Math.max(1, maxSlots - 2);
    for (let cursor = 0; cursor < chapterStartIndices.length; cursor += step) {
      selectedIdxSet.add(chapterStartIndices[Math.floor(cursor)]);
    }
    // Always include last detected chapter as well
    selectedIdxSet.add(chapterStartIndices[chapterStartIndices.length - 1]);
  }

  // 3. Always partition the entire book into proportional positional buckets from page 1 to last page
  // so every early, middle, and final chapter/section is guaranteed representation.
  const bucketCount = Math.min(
    pages.length,
    Math.max(6, Math.min(18, Math.floor(budgetChars / 1400)))
  );
  for (let b = 0; b < bucketCount; b += 1) {
    const startIdx = Math.floor((b * pages.length) / bucketCount);
    const endIdx = Math.max(
      startIdx + 1,
      Math.floor(((b + 1) * pages.length) / bucketCount)
    );

    let bestIdx = startIdx;
    let bestScore = -1;
    for (let idx = startIdx; idx < Math.min(pages.length, endIdx); idx += 1) {
      const p = pages[idx];
      const len = p.bodyText.trim().length;
      if (len === 0) continue;
      let score = Math.min(len, 1600) / 100;
      if (selectedIdxSet.has(idx)) score += 30;
      if (isLikelyChapterStartPage(p.bodyText)) score += 12;
      if (keywords.length > 0) {
        const norm = normalizeSearchText(p.bodyText);
        for (const kw of keywords) {
          if (kw && norm.includes(kw)) score += 10;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    }

    // If bucket has no representative yet, add bestIdx
    let bucketCovered = false;
    for (let idx = startIdx; idx < Math.min(pages.length, endIdx); idx += 1) {
      if (selectedIdxSet.has(idx)) {
        bucketCovered = true;
        break;
      }
    }
    if (!bucketCovered && pages[bestIdx]?.bodyText.trim()) {
      selectedIdxSet.add(bestIdx);
    }
  }

  // Ensure the final non-empty page is represented if nothing near the tail was included
  const lastIdx = pages.length - 1;
  const hasTailCoverage = Array.from(selectedIdxSet).some(
    (idx) => idx >= Math.floor(pages.length * 0.85)
  );
  if (!hasTailCoverage && pages[lastIdx]?.bodyText.trim()) {
    selectedIdxSet.add(lastIdx);
  }

  let orderedIndices = Array.from(selectedIdxSet).sort((a, b) => a - b);
  // Enforce hard slot cap evenly if chapterStarts + buckets exceeded maxSlots + 4
  if (orderedIndices.length > maxSlots + 4) {
    const reduced: number[] = [];
    const totalTarget = maxSlots + 4;
    for (let i = 0; i < totalTarget; i += 1) {
      const pick = orderedIndices[Math.min(orderedIndices.length - 1, Math.floor((i * orderedIndices.length) / totalTarget))];
      if (reduced[reduced.length - 1] !== pick) reduced.push(pick);
    }
    if (reduced[reduced.length - 1] !== orderedIndices[orderedIndices.length - 1]) {
      reduced.push(orderedIndices[orderedIndices.length - 1]);
    }
    orderedIndices = reduced;
  }

  const chosenPages = orderedIndices.map((idx) => pages[idx]);
  const separatorCost = chosenPages.length * 14;
  const availableBodyBudget = Math.max(1200, budgetChars - separatorCost);
  const perPageCap = Math.max(550, Math.floor(availableBodyBudget / chosenPages.length));

  const renderedBlocks = chosenPages.map((p) => {
    const header = p.markerLine || `--- [${p.pageLabel}] ---`;
    const body = trimTextPreservingLines(p.bodyText, perPageCap);
    return body ? `${header}\n${body}` : header;
  });

  return {
    text: renderedBlocks.join('\n\n'),
    sampledPages: chosenPages,
  };
}

function sampleUnpaginatedProportionally(
  cleanBody: string,
  budgetChars: number
): string {
  const clean = cleanBody.trim();
  if (clean.length <= budgetChars) return clean;

  const sliceCount = Math.max(4, Math.min(8, Math.floor(budgetChars / 2200)));
  const overhead = sliceCount * 42;
  const perSlice = Math.max(450, Math.floor((budgetChars - overhead) / sliceCount));
  const slices: string[] = [];
  const totalLen = clean.length;

  for (let i = 0; i < sliceCount; i += 1) {
    const approxStart =
      i === sliceCount - 1
        ? Math.max(0, totalLen - perSlice)
        : Math.floor((i * Math.max(0, totalLen - perSlice)) / Math.max(1, sliceCount - 1));
    const snapped = snapRangeToLines(clean, approxStart, approxStart + perSlice);
    const segment = clean.slice(snapped.start, snapped.end).trim();
    if (!segment) continue;
    const pct = Math.round((approxStart / Math.max(1, totalLen)) * 100);
    const tag =
      i === 0
        ? '[بداية المصدر]'
        : i === sliceCount - 1
          ? '[نهاية المصدر]'
          : `[مقطع ~${pct}% من المصدر]`;
    slices.push(`${tag}\n${segment}`);
  }

  return slices.join('\n\n');
}

function detectPageLabelNearIndex(content: string, startIndex: number, endIndex: number): string {
  const lookbackStart = Math.max(0, startIndex - 2200);
  const beforeSlice = content.slice(lookbackStart, startIndex);
  const insideSlice = content.slice(startIndex, endIndex);

  const pageRegex = /---\s*\[?\s*(?:صفحة|الصفحة|page)\s*([0-9٠-٩۰-۹]+)\s*\]?\s*---/gi;
  const pagesFound = new Set<string>();

  let lastBeforePage = '';
  let m: RegExpExecArray | null;
  while ((m = pageRegex.exec(beforeSlice)) !== null) {
    lastBeforePage = m[1];
  }
  if (lastBeforePage) pagesFound.add(lastBeforePage);

  pageRegex.lastIndex = 0;
  while ((m = pageRegex.exec(insideSlice)) !== null) {
    pagesFound.add(m[1]);
  }

  const list = Array.from(pagesFound);
  if (list.length === 0) return '';
  if (list.length === 1) return `صفحة ${list[0]}`;
  return `صفحات ${list[0]}–${list[list.length - 1]}`;
}

function snapRangeToLines(content: string, start: number, end: number): { start: number; end: number } {
  let s = Math.max(0, start);
  let e = Math.min(content.length, end);

  if (s > 0) {
    const prevNl = content.lastIndexOf('\n', s);
    if (prevNl !== -1 && s - prevNl <= 180) {
      s = prevNl + 1;
    }
  }
  if (e < content.length) {
    const nextNl = content.indexOf('\n', e);
    if (nextNl !== -1 && nextNl - e <= 180) {
      e = nextNl;
    }
  }
  return { start: s, end: e };
}

export interface RelevantSourceMatchSummary {
  title: string;
  matchCount: number;
  pages: string[];
}

export interface MatchedSourceImage {
  sourceTitle: string;
  sourceType: SourceType;
  label: string;
  dataUrl: string;
  pageNumber?: number;
}

export interface RelevantSourceExcerptsResult {
  excerptsText: string;
  matchedCount: number;
  matchedSources: RelevantSourceMatchSummary[];
  matchedImages: MatchedSourceImage[];
  usedFallback: boolean;
}

function extractPageNumbersFromLabelList(labels: string[]): Set<number> {
  const nums = new Set<number>();
  for (const label of labels) {
    const matches = label.match(/\d+/g);
    if (!matches) continue;
    if (matches.length >= 2 && (label.includes('–') || label.includes('-'))) {
      const start = Number.parseInt(matches[0], 10);
      const end = Number.parseInt(matches[1], 10);
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start && end - start <= 15) {
        for (let p = start; p <= end; p += 1) {
          nums.add(p);
        }
        continue;
      }
    }
    for (const raw of matches) {
      const n = Number.parseInt(raw, 10);
      if (Number.isFinite(n)) nums.add(n);
    }
  }
  return nums;
}

function collectMatchedImages(params: {
  orderedSources: Array<{
    source: SourceItem;
    pageLabels?: string[];
  }>;
  keywords: string[];
  maxImages: number;
}): MatchedSourceImage[] {
  const { orderedSources, keywords, maxImages } = params;
  if (maxImages <= 0) return [];

  const scored: Array<{ item: MatchedSourceImage; score: number }> = [];
  const seenUrls = new Set<string>();

  for (let sOrder = 0; sOrder < orderedSources.length; sOrder += 1) {
    const { source, pageLabels = [] } = orderedSources[sOrder];
    const imgs: SourceImageAttachment[] = Array.isArray(source.images) ? source.images : [];
    if (imgs.length === 0) continue;

    const matchedPages = extractPageNumbersFromLabelList(pageLabels);
    const sourceRankBonus = Math.max(0, 20 - sOrder * 4);

    for (let i = 0; i < imgs.length; i += 1) {
      const img = imgs[i];
      if (!img || !isSafeSourceImageDataUrl(img.dataUrl)) continue;
      const cleanUrl = img.dataUrl.trim();
      if (seenUrls.has(cleanUrl)) continue;
      seenUrls.add(cleanUrl);

      let score = sourceRankBonus + Math.max(0, 5 - i);
      if (typeof img.pageNumber === 'number' && matchedPages.has(img.pageNumber)) {
        score += 100;
      }

      const normLabel = normalizeSearchText(`${source.title} ${img.label || ''}`);
      for (const kw of keywords) {
        if (kw && normLabel.includes(kw)) {
          score += 18;
        }
      }

      scored.push({
        score,
        item: {
          sourceTitle: source.title,
          sourceType: source.type,
          label: img.label || source.title,
          dataUrl: cleanUrl,
          pageNumber: img.pageNumber,
        },
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxImages).map((s) => s.item);
}

function scoreBookPageRelevance(params: {
  page: BookPageBlock;
  fullLessonNorm: string;
  coreLessonNorm: string;
  lessonKeywords: string[];
  fullBranchNorm: string;
  coreBranchNorm: string;
  branchKeywords: string[];
  queryKeywords: string[];
  pageCriteria: RequestedPageCriteria;
}): number {
  const {
    page,
    fullLessonNorm,
    coreLessonNorm,
    lessonKeywords,
    fullBranchNorm,
    coreBranchNorm,
    branchKeywords,
    queryKeywords,
    pageCriteria,
  } = params;

  const rawSlice = page.bodyText || page.rawBlock;
  const normSlice = normalizeSearchText(rawSlice);
  const headNorm = normalizeSearchText(rawSlice.split(/\r?\n/).slice(0, 5).join(' '));
  let score = 0;

  // Explicit page number or page-range match has top priority anywhere in the book (e.g. page 5 or page 250)
  if (page.pageNumber !== null && pageCriteria.explicitPages.has(page.pageNumber)) {
    score += 240;
  }

  // Chapter / Unit number boost
  if (pageCriteria.chapterNumbers.size > 0) {
    const asciiNorm = toAsciiPageDigits(normSlice);
    for (const chNum of pageCriteria.chapterNumbers) {
      const chRegex = new RegExp(
        `(?:الفصل|الوحده|الباب|المحور|الدرس|chapter|unit|module|part)\\s*${chNum}\\b`,
        'i'
      );
      if (chRegex.test(asciiNorm)) {
        score += 95;
        if (chRegex.test(toAsciiPageDigits(headNorm))) {
          score += 45;
        }
      }
    }
  }

  if (fullLessonNorm && fullLessonNorm.length >= 3 && normSlice.includes(fullLessonNorm)) {
    score += 135;
    if (headNorm.includes(fullLessonNorm)) {
      score += 40;
    }
  }
  if (coreLessonNorm && coreLessonNorm.length >= 3 && normSlice.includes(coreLessonNorm)) {
    score += 95;
    if (headNorm.includes(coreLessonNorm)) {
      score += 25;
    }
  }

  if (lessonKeywords.length > 0) {
    let hits = 0;
    for (const kw of lessonKeywords) {
      if (normSlice.includes(kw)) hits += 1;
    }
    if (hits > 0) {
      const ratio = hits / lessonKeywords.length;
      score += ratio * 60;
      if (hits === lessonKeywords.length) {
        score += 28;
      }
    }
  }

  if (fullBranchNorm && fullBranchNorm.length >= 3 && normSlice.includes(fullBranchNorm)) {
    score += 36;
  } else if (coreBranchNorm && coreBranchNorm.length >= 3 && normSlice.includes(coreBranchNorm)) {
    score += 26;
  } else if (branchKeywords.length > 0) {
    let bHits = 0;
    for (const kw of branchKeywords) {
      if (normSlice.includes(kw)) bHits += 1;
    }
    score += (bHits / branchKeywords.length) * 18;
  }

  if (queryKeywords.length > 0) {
    let qHits = 0;
    for (const kw of queryKeywords) {
      if (normSlice.includes(kw)) qHits += 1;
    }
    score += (qHits / queryKeywords.length) * 32;
  }

  // Down-weight Table of Contents noise unless it matched an explicit page request
  if (
    score > 0 &&
    !(page.pageNumber !== null && pageCriteria.explicitPages.has(page.pageNumber)) &&
    isLikelyTocWindow(rawSlice)
  ) {
    score *= 0.25;
  }

  return score;
}

const NEXT_LESSON_HEADING_REGEX =
  /^\s*(?:#{1,4}\s*)?(?:\*\*\s*)?(?:الدرس|lesson|topic|section)\s*(?:number|no\.?|رقم|#)?\s*(?:[0-9٠-٩]+|I{1,3}|IV|V|VI{0,3}|IX|X|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|one|two|three|four|five|six|seven|eight|nine|ten|الأول|الاول|الأولى|الاولى|الثاني|التاني|الثانية|الثانيه|التانية|التانيه|الثالث|التالت|الثالثة|الثالثه|التالتة|التالته|الرابع|الرابعة|الرابعه|الخامس|الخامسة|الخامسه|السادس|السادسة|السادسه|السابع|السابعة|السابعه|الثامن|الثامنة|الثامنه|التاسع|التاسعة|التاسعه|العاشر|العاشرة|العاشره|الحادي\s+عشر|الثاني\s+عشر)(?![\u0621-\u064A0-9٠-٩A-Za-z])/i;

const NEXT_UNIT_HEADING_REGEX =
  /^\s*(?:#{1,4}\s*)?(?:\*\*\s*)?(?:الوحدة|الوحده|الفصل|الباب|المحور|unit|chapter|ch\.?|module)\s*(?:number|no\.?|رقم|#)?\s*(?:[0-9٠-٩]+|I{1,3}|IV|V|VI{0,3}|IX|X|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|one|two|three|four|five|six|seven|eight|nine|ten|الأولى|الاولى|الأولي|الاولي|الثانية|الثانيه|التانية|التانيه|الثالثة|الثالثه|التالتة|التالته|الرابعة|الرابعه|الخامسة|الخامسه|السادسة|السادسه|السابعة|السابعه|الثامنة|الثامنه|التاسعة|التاسعه|العاشرة|العاشره|الأول|الاول|الثاني|التاني|الثالث|التالت|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر)(?![\u0621-\u064A0-9٠-٩A-Za-z])/i;

/**
 * Common cross-unit academic terms that appear across multiple units (e.g., "Physical" or "System"
 * in both Unit 1 Aquatic System and Unit 2 Atmospheric System). Must NOT trigger loose cross-unit matches.
 */
const GENERIC_CROSS_UNIT_WORDS = new Set([
  'physical',
  'chemical',
  'biological',
  'system',
  'systems',
  'ecosystem',
  'ecosystems',
  'properties',
  'property',
  'factors',
  'factor',
  'effects',
  'effect',
  'changes',
  'change',
  'types',
  'type',
  'introduction',
  'concept',
  'concepts',
  'importance',
  'study',
  'general',
  'part',
  'section',
  'chapter',
  'unit',
  'lesson',
  'topic',
  'module',
  'science',
  'integrated',
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'one',
  'two',
  'three',
  'four',
  'five',
  'الخواص',
  'خواص',
  'الخصائص',
  'خصائص',
  'الفيزيائيه',
  'فيزيائيه',
  'الكيميائيه',
  'كيميائيه',
  'البيولوجيه',
  'بيولوجيه',
  'النظام',
  'نظام',
  'الانظمه',
  'انظمه',
  'العوامل',
  'عوامل',
  'التاثير',
  'تاثير',
  'انواع',
  'مفهوم',
  'اهميه',
  'مقدمه',
  'العلاقه',
  'علاقه',
  'التغيرات',
  'تغيرات',
  'الدرس',
  'درس',
  'الوحده',
  'وحده',
  'الفصل',
  'فصل',
  'الباب',
  'باب',
  'العلوم',
  'المتكامله',
  'الاول',
  'الاولي',
  'الثاني',
  'الثانيه',
  'الثالث',
  'الثالثه',
  'الرابع',
  'الرابعه',
  'الخامس',
  'الخامسه',
]);

function extractDistinctiveKeywords(text: string): string[] {
  const all = extractSearchKeywords(text);
  const distinctive = all.filter((kw) => kw.length >= 3 && !GENERIC_CROSS_UNIT_WORDS.has(kw));
  return distinctive;
}

function isNextLessonBoundaryHeadingLine(params: {
  line: string;
  fullLessonNorm: string;
  coreLessonNorm: string;
  lessonKeywords: string[];
  fullBranchNorm: string;
  coreBranchNorm: string;
}): boolean {
  const trimmed = (params.line || '').trim();
  if (!trimmed || trimmed.length > 140) return false;
  const normLine = normalizeSearchText(trimmed);
  if (!normLine) return false;

  const isLessonHead = NEXT_LESSON_HEADING_REGEX.test(trimmed);
  const isUnitHead = NEXT_UNIT_HEADING_REGEX.test(trimmed);
  if (!isLessonHead && !isUnitHead) return false;

  // Never treat a heading that still names the current lesson as a next-lesson boundary
  if (
    (params.fullLessonNorm &&
      params.fullLessonNorm.length >= 3 &&
      normLine.includes(params.fullLessonNorm)) ||
    (params.coreLessonNorm &&
      params.coreLessonNorm.length >= 3 &&
      normLine.includes(params.coreLessonNorm))
  ) {
    return false;
  }

  // Never treat a running header repeating the current branch/unit as a boundary
  if (isUnitHead && !isLessonHead) {
    if (
      (params.fullBranchNorm &&
        params.fullBranchNorm.length >= 3 &&
        normLine.includes(params.fullBranchNorm)) ||
      (params.coreBranchNorm &&
        params.coreBranchNorm.length >= 3 &&
        normLine.includes(params.coreBranchNorm))
    ) {
      return false;
    }
    return true;
  }

  // If the lesson heading contains >= 60% of the current lesson's keywords, it's the same lesson
  if (params.lessonKeywords.length > 0) {
    let kwHits = 0;
    for (const kw of params.lessonKeywords) {
      if (normLine.includes(kw)) kwHits += 1;
    }
    if (kwHits / params.lessonKeywords.length >= 0.6) {
      return false;
    }
  }

  return true;
}

function pageStartsNewLesson(params: {
  bodyText: string;
  fullLessonNorm: string;
  coreLessonNorm: string;
  lessonKeywords: string[];
  fullBranchNorm: string;
  coreBranchNorm: string;
}): boolean {
  const headLines = (params.bodyText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 6);
  return headLines.some((line) =>
    isNextLessonBoundaryHeadingLine({
      line,
      fullLessonNorm: params.fullLessonNorm,
      coreLessonNorm: params.coreLessonNorm,
      lessonKeywords: params.lessonKeywords,
      fullBranchNorm: params.fullBranchNorm,
      coreBranchNorm: params.coreBranchNorm,
    })
  );
}

const ARABIC_ORDINAL_WORD_TO_NUM: Record<string, number> = {
  الاول: 1,
  الاولي: 1,
  اول: 1,
  اولي: 1,
  الثاني: 2,
  الثانيه: 2,
  التاني: 2,
  التانيه: 2,
  ثاني: 2,
  ثانيه: 2,
  الثالث: 3,
  الثالثه: 3,
  التالت: 3,
  التالته: 3,
  ثالث: 3,
  ثالثه: 3,
  الرابع: 4,
  الرابعه: 4,
  رابع: 4,
  رابعه: 4,
  الخامس: 5,
  الخامسه: 5,
  خامس: 5,
  خامسه: 5,
  السادس: 6,
  السادسه: 6,
  سادس: 6,
  سادسه: 6,
  السابع: 7,
  السابعه: 7,
  الثامن: 8,
  الثامنه: 8,
  التاسع: 9,
  التاسعه: 9,
  العاشر: 10,
  العاشره: 10,
  'الحادي عشر': 11,
  'الثاني عشر': 12,
  first: 1,
  one: 1,
  i: 1,
  second: 2,
  two: 2,
  ii: 2,
  third: 3,
  three: 3,
  iii: 3,
  fourth: 4,
  four: 4,
  iv: 4,
  fifth: 5,
  five: 5,
  v: 5,
  sixth: 6,
  six: 6,
  vi: 6,
  seventh: 7,
  seven: 7,
  vii: 7,
  eighth: 8,
  eight: 8,
  viii: 8,
  ninth: 9,
  nine: 9,
  ix: 9,
  tenth: 10,
  ten: 10,
  x: 10,
};

function parseOrdinalTokenToNumber(rawToken: string): number | null {
  const clean = toAsciiPageDigits(normalizeSearchText(rawToken || '')).trim();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) {
    const n = Number.parseInt(clean, 10);
    return Number.isFinite(n) && n > 0 && n <= 40 ? n : null;
  }
  const mapped = ARABIC_ORDINAL_WORD_TO_NUM[clean];
  return typeof mapped === 'number' ? mapped : null;
}

export function extractExplicitUnitAndLessonNumbers(text: string): {
  unitNums: Set<number>;
  lessonNums: Set<number>;
} {
  const unitNums = new Set<number>();
  const lessonNums = new Set<number>();
  const norm = toAsciiPageDigits(normalizeSearchText(text || ''));
  if (!norm) return { unitNums, lessonNums };

  const ordinalPat =
    '(?:\\d+|الحادي\\s+عشر|الثاني\\s+عشر|الاول|الاولي|اول|اولي|الثاني|الثانيه|التاني|التانيه|ثاني|ثانيه|الثالث|الثالثه|التالت|التالته|ثالث|ثالثه|الرابع|الرابعه|رابع|رابعه|الخامس|الخامسه|خامس|خامسه|السادس|السادسه|سادس|سادسه|السابع|السابعه|الثامن|الثامنه|التاسع|التاسعه|العاشر|العاشره|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|one|two|three|four|five|six|seven|eight|nine|ten|viii|vii|vi|iv|ix|iii|ii|i|v|x)';

  const unitRegex = new RegExp(
    `(?:الوحده|وحده|الفصل|فصل|الباب|باب|المحور|محور|unit|chapter|ch|module)\\s*(?:رقم|number|no)?\\s*(${ordinalPat})(?![\\u0621-\\u064A0-9A-Za-z])`,
    'gi'
  );
  let m: RegExpExecArray | null;
  while ((m = unitRegex.exec(norm)) !== null) {
    const num = parseOrdinalTokenToNumber(m[1]);
    if (num !== null) unitNums.add(num);
  }

  // Also detect compact folder/tag prefixes like `u2` / `unit2` / `ch2`
  const compactUnitRegex = /(?:^|\s)(?:u|unit|ch|chapter)(\d{1,2})(?![0-9A-Za-z])/gi;
  while ((m = compactUnitRegex.exec(norm)) !== null) {
    const num = Number.parseInt(m[1], 10);
    if (Number.isFinite(num) && num > 0 && num <= 40) unitNums.add(num);
  }

  const lessonRegex = new RegExp(
    `(?:الدرس|درس|lesson|topic|section)\\s*(?:رقم|number|no)?\\s*(${ordinalPat})(?![\\u0621-\\u064A0-9A-Za-z])`,
    'gi'
  );
  while ((m = lessonRegex.exec(norm)) !== null) {
    const num = parseOrdinalTokenToNumber(m[1]);
    if (num !== null) lessonNums.add(num);
  }

  const compactLessonRegex = /(?:^|\s)(?:l|les|lesson)(\d{1,2})(?![0-9A-Za-z])/gi;
  while ((m = compactLessonRegex.exec(norm)) !== null) {
    const num = Number.parseInt(m[1], 10);
    if (Number.isFinite(num) && num > 0 && num <= 40) lessonNums.add(num);
  }

  return { unitNums, lessonNums };
}

function setsIntersect(a: Set<number>, b: Set<number>): boolean {
  for (const v of a) {
    if (b.has(v)) return true;
  }
  return false;
}

function resolveLeafBranchTitle(branchTitle: string): string {
  const clean = (branchTitle || '').trim();
  if (!clean) return '';
  const parts = clean
    .split(/\s*>\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : clean;
}

function pageHeadingMatchesUnit(params: {
  bodyText: string;
  fullBranchNorm: string;
  coreBranchNorm: string;
  distinctiveBranchKeywords: string[];
  targetUnitNums: Set<number>;
}): 'match' | 'other_unit' | 'none' {
  const headLines = (params.bodyText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 8);

  const RUNNING_UNIT_HEADER_REGEX =
    /^(?:\[|\||-|—|\*\*|\s)*(?:الوحدة|الوحده|الفصل|الباب|المحور|unit|chapter|ch\.?|module)\s*(?:number|no\.?|رقم|#)?\s*(?:[0-9٠-٩]+|I{1,3}|IV|V|VI{0,3}|IX|X|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|one|two|three|four|five|six|seven|eight|nine|ten|الأولى|الاولى|الأولي|الاولي|الثانية|الثانيه|التانية|التانيه|الثالثة|الثالثه|التالتة|التالته|الرابعة|الرابعه|الخامسة|الخامسه|السادسة|السادسه|السابعة|السابعه|الثامنة|الثامنه|التاسعة|التاسعه|العاشرة|العاشره|الأول|الاول|الثاني|التاني|الثالث|التالت|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر)(?![\u0621-\u064A0-9٠-٩A-Za-z])/i;

  let sawUnitHeading = false;
  for (const line of headLines) {
    if (line.length > 140) continue;
    const isExplicitUnitLine =
      NEXT_UNIT_HEADING_REGEX.test(line) ||
      (line.length <= 95 && RUNNING_UNIT_HEADER_REGEX.test(line));

    if (!isExplicitUnitLine) continue;
    sawUnitHeading = true;

    const lineNums = extractExplicitUnitAndLessonNumbers(line);
    const normLine = normalizeSearchText(line);
    if (params.targetUnitNums.size > 0 && lineNums.unitNums.size > 0) {
      if (setsIntersect(params.targetUnitNums, lineNums.unitNums)) {
        return 'match';
      }
      // Explicit unit heading declares a DIFFERENT unit number -> immediately return other_unit
      return 'other_unit';
    }

    if (
      (params.fullBranchNorm &&
        params.fullBranchNorm.length >= 3 &&
        normLine.includes(params.fullBranchNorm)) ||
      (params.coreBranchNorm &&
        params.coreBranchNorm.length >= 4 &&
        normLine.includes(params.coreBranchNorm))
    ) {
      return 'match';
    }

    if (params.distinctiveBranchKeywords.length > 0) {
      const hits = params.distinctiveBranchKeywords.filter((kw) => normLine.includes(kw)).length;
      if (hits / params.distinctiveBranchKeywords.length >= 0.6) {
        return 'match';
      }
    }
  }

  return sawUnitHeading ? 'other_unit' : 'none';
}

/**
 * Classifies every page in a paginated book in ascending order into `'target' | 'other' | 'unknown'`
 * using a strict state-machine tracker over explicit Unit headings and running page headers.
 */
function buildBookPageUnitMap(params: {
  pages: BookPageBlock[];
  branchTitle: string;
}): {
  tags: Array<'target' | 'other' | 'unknown'>;
  hasAnyTarget: boolean;
  hasAnyOther: boolean;
} {
  const leafBranch = resolveLeafBranchTitle(params.branchTitle);
  const fullBranchNorm = normalizeSearchText(leafBranch);
  const coreBranchNorm = normalizeSearchText(stripOrdinalPrefix(leafBranch));
  const distinctiveBranchKeywords = extractDistinctiveKeywords(leafBranch);
  const targetUnitNums = extractExplicitUnitAndLessonNumbers(params.branchTitle).unitNums;

  const hasUnitConstraint = Boolean(
    leafBranch && (targetUnitNums.size > 0 || distinctiveBranchKeywords.length > 0 || coreBranchNorm.length >= 4)
  );
  if (!hasUnitConstraint) {
    return {
      tags: params.pages.map(() => 'unknown'),
      hasAnyTarget: false,
      hasAnyOther: false,
    };
  }

  const tags: Array<'target' | 'other' | 'unknown'> = [];
  let currentUnit: 'target' | 'other' | 'unknown' = 'unknown';
  let hasAnyTarget = false;
  let hasAnyOther = false;

  for (let i = 0; i < params.pages.length; i += 1) {
    const page = params.pages[i];
    if (isLikelyTocWindow(page.bodyText)) {
      tags.push('unknown');
      continue;
    }
    const headingStatus = pageHeadingMatchesUnit({
      bodyText: page.bodyText,
      fullBranchNorm,
      coreBranchNorm,
      distinctiveBranchKeywords,
      targetUnitNums,
    });
    if (headingStatus === 'match') {
      currentUnit = 'target';
      hasAnyTarget = true;
    } else if (headingStatus === 'other_unit') {
      currentUnit = 'other';
      hasAnyOther = true;
    }
    tags.push(currentUnit);
  }

  return { tags, hasAnyTarget, hasAnyOther };
}

function pageHeadingMatchesTargetLesson(params: {
  bodyText: string;
  fullLessonNorm: string;
  coreLessonNorm: string;
  distinctiveLessonKeywords: string[];
  targetLessonNums: Set<number>;
}): boolean {
  const headLines = (params.bodyText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 8);

  for (const line of headLines) {
    if (line.length > 160) continue;
    const normLine = normalizeSearchText(line);
    if (!normLine) continue;

    // If the heading explicitly declares a DIFFERENT lesson number (e.g. Lesson 2 vs Lesson 3), reject immediately
    if (NEXT_LESSON_HEADING_REGEX.test(line)) {
      const lineNums = extractExplicitUnitAndLessonNumbers(line);
      if (
        params.targetLessonNums.size > 0 &&
        lineNums.lessonNums.size > 0 &&
        !setsIntersect(params.targetLessonNums, lineNums.lessonNums)
      ) {
        continue;
      }
      if (
        params.targetLessonNums.size > 0 &&
        lineNums.lessonNums.size > 0 &&
        setsIntersect(params.targetLessonNums, lineNums.lessonNums)
      ) {
        return true;
      }
    }

    if (
      params.fullLessonNorm &&
      params.fullLessonNorm.length >= 4 &&
      normLine.includes(params.fullLessonNorm)
    ) {
      return true;
    }
    if (
      params.coreLessonNorm &&
      params.coreLessonNorm.length >= 4 &&
      !GENERIC_CROSS_UNIT_WORDS.has(params.coreLessonNorm) &&
      normLine.includes(params.coreLessonNorm)
    ) {
      return true;
    }

    if (NEXT_LESSON_HEADING_REGEX.test(line) && params.distinctiveLessonKeywords.length > 0) {
      const hits = params.distinctiveLessonKeywords.filter((kw) => normLine.includes(kw)).length;
      const requiredHits =
        params.distinctiveLessonKeywords.length === 1
          ? 1
          : Math.max(2, Math.ceil(params.distinctiveLessonKeywords.length * 0.65));
      if (hits >= requiredHits) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Extracts 100% of sequential pages belonging to an exact unit + lesson from a paginated book
 * in ascending page order, with NO arbitrary page-count cap (stops strictly at the next lesson
 * or next unit boundary so neighboring lessons and other units are NEVER mixed in).
 */
export function extractExactLessonPagesFromBook(params: {
  pages: BookPageBlock[];
  lessonTitle: string;
  branchTitle?: string;
  queryKeywords?: string[];
  pageCriteria?: RequestedPageCriteria;
}): BookPageBlock[] {
  const {
    pages: rawPages,
    lessonTitle,
    branchTitle = '',
    queryKeywords = [],
    pageCriteria = parseRequestedPageCriteria(`${branchTitle} ${lessonTitle}`),
  } = params;

  const cleanLesson = (lessonTitle || '').trim();
  const cleanBranch = (branchTitle || '').trim();
  if (!cleanLesson || rawPages.length === 0) return [];

  // Always enforce ascending page order (`page 282`, `283`, `284`, ...)
  const pages = [...rawPages].sort((a, b) => {
    if (a.pageNumber !== null && b.pageNumber !== null && a.pageNumber !== b.pageNumber) {
      return a.pageNumber - b.pageNumber;
    }
    return a.index - b.index;
  });

  const leafBranch = resolveLeafBranchTitle(cleanBranch);
  const fullLessonNorm = normalizeSearchText(cleanLesson);
  const coreLessonNorm = normalizeSearchText(stripOrdinalPrefix(cleanLesson));
  const lessonKeywords = extractSearchKeywords(cleanLesson);
  const distinctiveLessonKeywords = extractDistinctiveKeywords(cleanLesson);

  const fullBranchNorm = normalizeSearchText(leafBranch);
  const coreBranchNorm = normalizeSearchText(stripOrdinalPrefix(leafBranch));

  const targetUnitNums = extractExplicitUnitAndLessonNumbers(cleanBranch).unitNums;
  const targetLessonNums = extractExplicitUnitAndLessonNumbers(cleanLesson).lessonNums;

  // Step 1: Build strict book-wide unit map so pages from other units (e.g. Unit 1 when Unit 2 is selected)
  // can NEVER be matched or leaked by loose keyword overlap on generic words like "Physical" or "System".
  const unitMap = buildBookPageUnitMap({ pages, branchTitle: cleanBranch });
  const isPageAllowedForUnit = (idx: number): boolean => {
    if (unitMap.hasAnyTarget) {
      return unitMap.tags[idx] === 'target';
    }
    if (unitMap.hasAnyOther) {
      // Book explicitly contains ONLY other unit(s) (e.g. Unit 1 book when Unit 2 is requested) -> forbid all `'other'` pages
      return unitMap.tags[idx] !== 'other';
    }
    return true;
  };

  // If the book explicitly belongs only to other unit(s) and has zero pages outside `'other'`, return [] immediately
  if (!unitMap.hasAnyTarget && unitMap.hasAnyOther) {
    const anyAllowed = pages.some((_, idx) => isPageAllowedForUnit(idx));
    if (!anyAllowed) return [];
  }

  // Step 2: Locate the exact non-TOC start page of the selected lesson strictly inside allowed unit pages
  let startIdx = -1;
  for (let i = 0; i < pages.length; i += 1) {
    if (!isPageAllowedForUnit(i)) continue;
    if (isLikelyTocWindow(pages[i].bodyText)) continue;
    if (
      pageHeadingMatchesTargetLesson({
        bodyText: pages[i].bodyText,
        fullLessonNorm,
        coreLessonNorm,
        distinctiveLessonKeywords,
        targetLessonNums,
      })
    ) {
      startIdx = i;
      break;
    }
  }

  // Fallback strictly inside allowed unit pages: require strong distinctive lesson match
  // (NEVER match on generic cross-unit words like "physical" or "system" alone)
  if (startIdx === -1) {
    let bestScore = 0;
    let bestIdx = -1;
    const scoringKeywords =
      distinctiveLessonKeywords.length > 0 ? distinctiveLessonKeywords : lessonKeywords;

    for (let i = 0; i < pages.length; i += 1) {
      if (!isPageAllowedForUnit(i)) continue;
      const page = pages[i];
      if (isLikelyTocWindow(page.bodyText)) continue;

      const normBody = normalizeSearchText(page.bodyText);
      const hasFullOrCore =
        (fullLessonNorm.length >= 4 && normBody.includes(fullLessonNorm)) ||
        (coreLessonNorm.length >= 4 &&
          !GENERIC_CROSS_UNIT_WORDS.has(coreLessonNorm) &&
          normBody.includes(coreLessonNorm));

      if (!hasFullOrCore && distinctiveLessonKeywords.length > 0) {
        const distinctiveHits = distinctiveLessonKeywords.filter((kw) =>
          normBody.includes(kw)
        ).length;
        const minHits = distinctiveLessonKeywords.length === 1 ? 1 : 2;
        if (distinctiveHits < minHits) continue;
      }

      const score = scoreBookPageRelevance({
        page,
        fullLessonNorm,
        coreLessonNorm,
        lessonKeywords: scoringKeywords,
        fullBranchNorm,
        coreBranchNorm,
        branchKeywords: extractDistinctiveKeywords(leafBranch),
        queryKeywords: queryKeywords.filter((kw) => !GENERIC_CROSS_UNIT_WORDS.has(kw)),
        pageCriteria,
      });
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx !== -1 && bestScore >= 28) {
      startIdx = bestIdx;
    }
  }

  if (startIdx === -1) return [];

  // Step 3: Walk forward 100% sequentially in ascending page order until the next lesson OR next unit boundary
  const collected: BookPageBlock[] = [pages[startIdx]];
  for (let i = startIdx + 1; i < pages.length; i += 1) {
    const candidate = pages[i];
    if (!candidate) break;
    if (!isPageAllowedForUnit(i) || unitMap.tags[i] === 'other') {
      break;
    }
    if (
      pageStartsNewLesson({
        bodyText: candidate.bodyText,
        fullLessonNorm,
        coreLessonNorm,
        lessonKeywords:
          distinctiveLessonKeywords.length > 0 ? distinctiveLessonKeywords : lessonKeywords,
        fullBranchNorm,
        coreBranchNorm,
      })
    ) {
      break;
    }
    collected.push(candidate);
  }

  return collected;
}

function classifyNonBookSourceForExactLesson(params: {
  src: SourceItem;
  lessonTitle: string;
  branchTitle?: string;
}): 'exact_match' | 'compatible' | 'other_lesson' | 'unmatched' {
  const { src, lessonTitle, branchTitle = '' } = params;
  const cleanLesson = (lessonTitle || '').trim();
  const cleanBranch = (branchTitle || '').trim();
  if (!cleanLesson && !cleanBranch) return 'compatible';

  const leafBranch = resolveLeafBranchTitle(cleanBranch);
  const fullLessonNorm = normalizeSearchText(cleanLesson);
  const coreLessonNorm = normalizeSearchText(stripOrdinalPrefix(cleanLesson));
  const distinctiveLessonKeywords = extractDistinctiveKeywords(cleanLesson);
  const distinctiveBranchKeywords = extractDistinctiveKeywords(leafBranch);
  const fullBranchNorm = normalizeSearchText(leafBranch);
  const coreBranchNorm = normalizeSearchText(stripOrdinalPrefix(leafBranch));

  const titleNorm = normalizeSearchText(src.title || '');
  const openingBody = (src.content || '').slice(0, 1200);
  const bodySampleNorm = normalizeSearchText((src.content || '').slice(0, 8000));
  const combinedNorm = `${titleNorm} ${bodySampleNorm}`;

  // 1) STRICT UNIT CONFLICT CHECK FIRST (checks title, folder/tag prefix, and opening header before any title/keyword match!)
  const targetUnits = extractExplicitUnitAndLessonNumbers(cleanBranch).unitNums;
  const targetLessons = extractExplicitUnitAndLessonNumbers(cleanLesson).lessonNums;
  const srcTitleNums = extractExplicitUnitAndLessonNumbers(src.title || '');
  const srcOpeningNums = extractExplicitUnitAndLessonNumbers(openingBody);

  if (targetUnits.size > 0) {
    if (srcTitleNums.unitNums.size > 0 && !setsIntersect(targetUnits, srcTitleNums.unitNums)) {
      return 'other_lesson';
    }
    if (
      srcTitleNums.unitNums.size === 0 &&
      srcOpeningNums.unitNums.size > 0 &&
      !setsIntersect(targetUnits, srcOpeningNums.unitNums)
    ) {
      return 'other_lesson';
    }
  }

  // 2) STRICT LESSON CONFLICT CHECK SECOND (in title or opening header)
  if (targetLessons.size > 0) {
    if (srcTitleNums.lessonNums.size > 0 && !setsIntersect(targetLessons, srcTitleNums.lessonNums)) {
      return 'other_lesson';
    }
    if (
      srcTitleNums.lessonNums.size === 0 &&
      srcOpeningNums.lessonNums.size > 0 &&
      !setsIntersect(targetLessons, srcOpeningNums.lessonNums)
    ) {
      return 'other_lesson';
    }
  }

  // 3) Positive Unit + Lesson Match check
  const matchesTargetUnit =
    targetUnits.size === 0 ||
    setsIntersect(targetUnits, srcTitleNums.unitNums) ||
    setsIntersect(targetUnits, srcOpeningNums.unitNums) ||
    (fullBranchNorm.length >= 4 && combinedNorm.includes(fullBranchNorm)) ||
    (coreBranchNorm.length >= 4 &&
      !GENERIC_CROSS_UNIT_WORDS.has(coreBranchNorm) &&
      combinedNorm.includes(coreBranchNorm)) ||
    (distinctiveBranchKeywords.length > 0 &&
      distinctiveBranchKeywords.some((kw) => combinedNorm.includes(kw)));

  const hasExactLessonPhrase =
    Boolean(cleanLesson) &&
    ((fullLessonNorm.length >= 4 && combinedNorm.includes(fullLessonNorm)) ||
      (coreLessonNorm.length >= 4 &&
        !GENERIC_CROSS_UNIT_WORDS.has(coreLessonNorm) &&
        combinedNorm.includes(coreLessonNorm)));

  if (hasExactLessonPhrase) {
    return 'exact_match';
  }

  if (
    targetLessons.size > 0 &&
    (setsIntersect(targetLessons, srcTitleNums.lessonNums) ||
      setsIntersect(targetLessons, srcOpeningNums.lessonNums)) &&
    matchesTargetUnit
  ) {
    return 'exact_match';
  }

  if (distinctiveLessonKeywords.length > 0) {
    const minDistinctiveHits = distinctiveLessonKeywords.length === 1 ? 1 : 2;
    const titleHits = distinctiveLessonKeywords.filter((kw) => titleNorm.includes(kw)).length;
    if (titleHits >= minDistinctiveHits && (matchesTargetUnit || targetUnits.size === 0)) {
      return 'exact_match';
    }
    const bodyHits = distinctiveLessonKeywords.filter((kw) => bodySampleNorm.includes(kw)).length;
    if (bodyHits >= minDistinctiveHits && (matchesTargetUnit || targetUnits.size === 0)) {
      return 'exact_match';
    }
  }

  // If only branch/unit was selected (no lesson), allow sources matching the target unit
  if (!cleanLesson && cleanBranch && matchesTargetUnit) {
    return 'exact_match';
  }

  // If a unit was explicitly selected and this source matches that unit without conflicting lesson -> compatible
  if (cleanBranch && matchesTargetUnit && srcTitleNums.lessonNums.size === 0) {
    return 'compatible';
  }

  // If no specific unit was constrained (branchless general lookup) and this non-video note has no unit/lesson conflict -> compatible
  if (
    !cleanBranch &&
    srcTitleNums.unitNums.size === 0 &&
    srcTitleNums.lessonNums.size === 0 &&
    classifyResearchSourceCategory(src) !== 'youtube'
  ) {
    return 'compatible';
  }

  return 'unmatched';
}

/**
 * Strictly filters active curriculum sources by BOTH the selected Unit (`branchTitle`) AND
 * selected Lesson (`lessonTitle`) before passing them to research or explanation generation:
 * - Keeps multi-unit paginated books (whose pages are strictly unit+lesson filtered in `extractExactLessonPagesFromBook`),
 *   while EXCLUDING single-unit books whose title/header explicitly belongs to a DIFFERENT unit.
 * - Excludes any YouTube video transcript, summary, or note that belongs to a different unit/lesson
 *   OR has no link to the selected unit/lesson when matched sources exist.
 */
export function filterSourcesForExactUnitAndLesson(params: {
  activeSources: SourceItem[];
  branchTitle?: string;
  lessonTitle?: string;
}): SourceItem[] {
  const { activeSources, branchTitle = '', lessonTitle = '' } = params;
  const cleanBranch = (branchTitle || '').trim();
  const cleanLesson = (lessonTitle || '').trim();
  if (
    !Array.isArray(activeSources) ||
    activeSources.length === 0 ||
    (!cleanBranch && !cleanLesson) ||
    (cleanBranch === 'الكل' && !cleanLesson)
  ) {
    return activeSources || [];
  }

  const targetUnits = extractExplicitUnitAndLessonNumbers(cleanBranch).unitNums;
  const kept: SourceItem[] = [];

  for (const src of activeSources) {
    if (!src || src.active === false) continue;
    const category = classifyResearchSourceCategory(src);
    const pages = category === 'ocr_book' ? splitSourceIntoBookPages(src.content || '') : [];
    const numberedPages = pages.filter((p) => p.pageNumber !== null && p.bodyText.trim());
    const isPaginatedBook = numberedPages.length >= 2;

    if (isPaginatedBook) {
      // Check if the book's title itself explicitly declares a DIFFERENT unit (e.g. "El-Moasser Unit 1" when Unit 2 is selected)
      if (targetUnits.size > 0) {
        const titleNums = extractExplicitUnitAndLessonNumbers(src.title || '');
        if (titleNums.unitNums.size > 0 && !setsIntersect(targetUnits, titleNums.unitNums)) {
          continue;
        }
      }
      // If the paginated book contains explicit unit headings and ONLY has pages from OTHER units (zero target unit pages), exclude it
      const unitMap = buildBookPageUnitMap({ pages: numberedPages, branchTitle: cleanBranch });
      if (!unitMap.hasAnyTarget && unitMap.hasAnyOther) {
        continue;
      }
      kept.push(src);
      continue;
    }

    const scope = classifyNonBookSourceForExactLesson({
      src,
      lessonTitle: cleanLesson,
      branchTitle: cleanBranch,
    });

    if (scope === 'other_lesson') {
      continue;
    }
    if (category === 'youtube') {
      // For YouTube transcripts, ONLY keep transcripts linked to the selected unit/lesson
      if (scope === 'exact_match' || scope === 'compatible') {
        kept.push(src);
      }
      continue;
    }
    // For single-file summaries/notes/docs: keep exact matches or unit-compatible notes
    if (scope === 'exact_match' || scope === 'compatible') {
      kept.push(src);
    }
  }

  return kept;
}

function findNextLessonBoundaryOffset(params: {
  content: string;
  startOffset: number;
  maxEndOffset: number;
  minCharsBeforeBoundary?: number;
  fullLessonNorm: string;
  coreLessonNorm: string;
  lessonKeywords: string[];
  fullBranchNorm: string;
  coreBranchNorm: string;
}): number {
  const {
    content,
    startOffset,
    maxEndOffset,
    minCharsBeforeBoundary = 3000,
    fullLessonNorm,
    coreLessonNorm,
    lessonKeywords,
    fullBranchNorm,
    coreBranchNorm,
  } = params;
  const clampedEnd = Math.min(content.length, maxEndOffset);
  const scanStart = Math.min(clampedEnd, startOffset + minCharsBeforeBoundary);
  if (scanStart >= clampedEnd) return clampedEnd;

  let cursor = content.indexOf('\n', scanStart);
  if (cursor === -1 || cursor >= clampedEnd) return clampedEnd;
  cursor += 1;

  while (cursor < clampedEnd) {
    const nextNl = content.indexOf('\n', cursor);
    const lineEnd = nextNl === -1 || nextNl > clampedEnd ? clampedEnd : nextNl;
    const line = content.slice(cursor, lineEnd);
    if (
      isNextLessonBoundaryHeadingLine({
        line,
        fullLessonNorm,
        coreLessonNorm,
        lessonKeywords,
        fullBranchNorm,
        coreBranchNorm,
      })
    ) {
      return cursor;
    }
    if (nextNl === -1 || nextNl >= clampedEnd) break;
    cursor = nextNl + 1;
  }

  return clampedEnd;
}

/**
 * Searches active sources across ALL pages (splitting by `--- [صفحة X] ---` when present)
 * for the selected Lesson title, Branch title, explicit page ranges, or full-book review,
 * returning top-matching or proportionally sampled pages up to `maxTotalChars` (default 35,000).
 * When `expandFullLesson` is true (used by "بالتفصيل" mode), expands contiguous lesson pages/text
 * up to at least 18,000 characters so an entire lesson is passed intact without mid-lesson truncation.
 */
export function extractRelevantSourceExcerpts(params: {
  activeSources: SourceItem[];
  lessonTitle?: string;
  branchTitle?: string;
  userQuery?: string;
  maxTotalChars?: number;
  maxImages?: number;
  arabicOnlyLabels?: boolean;
  isFullBookReview?: boolean;
  expandFullLesson?: boolean;
}): RelevantSourceExcerptsResult {
  const {
    activeSources,
    lessonTitle = '',
    branchTitle = '',
    userQuery = '',
    maxTotalChars = DEFAULT_STUDY_SOURCE_MAX_CHARS,
    maxImages = 4,
    arabicOnlyLabels = false,
    isFullBookReview,
    expandFullLesson = false,
  } = params;

  const effectiveMaxTotalChars = expandFullLesson
    ? Math.max(maxTotalChars, DETAILED_LESSON_MIN_SOURCE_CHARS)
    : maxTotalChars;

  if (!activeSources || activeSources.length === 0) {
    return {
      excerptsText: '',
      matchedCount: 0,
      matchedSources: [],
      matchedImages: [],
      usedFallback: false,
    };
  }

  const cleanLesson = lessonTitle.trim();
  const cleanBranch = branchTitle.trim();
  const cleanQuery = userQuery.trim();

  const fullLessonNorm = normalizeSearchText(cleanLesson);
  const coreLessonNorm = normalizeSearchText(stripOrdinalPrefix(cleanLesson));
  const lessonKeywords = extractSearchKeywords(cleanLesson);

  const fullBranchNorm = normalizeSearchText(cleanBranch);
  const coreBranchNorm = normalizeSearchText(stripOrdinalPrefix(cleanBranch));
  const branchKeywords = extractSearchKeywords(cleanBranch);

  const queryKeywords = extractSearchKeywords(cleanQuery);
  const pageCriteria = parseRequestedPageCriteria(
    `${cleanBranch} ${cleanLesson} ${cleanQuery}`
  );
  const allKeywords = Array.from(
    new Set([...lessonKeywords, ...branchKeywords, ...queryKeywords])
  );

  const hasSearchTarget = Boolean(
    fullLessonNorm ||
      coreLessonNorm ||
      lessonKeywords.length > 0 ||
      fullBranchNorm ||
      queryKeywords.length > 0 ||
      pageCriteria.explicitPages.size > 0 ||
      pageCriteria.chapterNumbers.size > 0
  );

  const fullBookMode = isFullBookOverviewRequest({
    explicitFullBookReview: isFullBookReview,
    hasSearchTarget,
    cleanLesson,
    cleanBranch,
    cleanQuery,
  });

  // Filter out bare URL-only video sources lacking any extracted transcript/images
  const usableSources = activeSources.filter((src) => {
    const raw = (src.content || '').trim();
    const hasImgs = Array.isArray(src.images) && src.images.length > 0;
    if (src.type === 'video_link' && isBareUrlOnlySourceContent(raw) && !hasImgs) {
      return false;
    }
    return Boolean(raw || hasImgs);
  });

  if (usableSources.length === 0) {
    return {
      excerptsText: '',
      matchedCount: 0,
      matchedSources: [],
      matchedImages: [],
      usedFallback: false,
    };
  }

  const buildProportionalMultiSourceResult = (options: {
    asFallback: boolean;
    includeFullBookNote: boolean;
  }): RelevantSourceExcerptsResult => {
    const perSourceBudget = Math.max(
      expandFullLesson ? DETAILED_LESSON_MIN_SOURCE_CHARS : 2500,
      Math.floor(effectiveMaxTotalChars / usableSources.length)
    );
    let totalSampledCount = 0;
    const matchedSources: RelevantSourceMatchSummary[] = [];
    const imageOrdering: Array<{ source: SourceItem; pageLabels: string[] }> = [];
    let anyTruncatedOrSampled = false;

    const blocks = usableSources.map((s, idx) => {
      const cleanBody =
        s.type === 'web_article'
          ? sanitizeWebSourceContent(s.content || '')
          : (s.content || '').trim();
      const pages = splitSourceIntoBookPages(cleanBody);
      const explicitPagesCount = pages.filter((p) => p.pageNumber !== null).length;

      let sampledBody = '';
      let pageLabels: string[] = [];

      if (explicitPagesCount >= 2) {
        const sampled = samplePaginatedBookProportionally({
          pages,
          budgetChars: perSourceBudget,
          keywords: allKeywords,
        });
        sampledBody = sampled.text;
        pageLabels = sampled.sampledPages.map((p) => p.pageLabel);
        totalSampledCount += sampled.sampledPages.length;
        if (sampled.sampledPages.length < pages.length || cleanBody.length > perSourceBudget) {
          anyTruncatedOrSampled = true;
        }
      } else if (cleanBody.length > perSourceBudget) {
        sampledBody = sampleUnpaginatedProportionally(cleanBody, perSourceBudget);
        totalSampledCount += 1;
        anyTruncatedOrSampled = true;
      } else {
        sampledBody = cleanBody;
        if (sampledBody) totalSampledCount += 1;
      }

      if (pageLabels.length > 0 || !options.asFallback) {
        matchedSources.push({
          title: s.title,
          matchCount: Math.max(1, pageLabels.length),
          pages: pageLabels.slice(0, 12),
        });
      }
      imageOrdering.push({ source: s, pageLabels });

      const urlNote = !arabicOnlyLabels && s.sourceUrl ? ` · ${s.sourceUrl}` : '';
      const imgCount = Array.isArray(s.images) ? s.images.length : 0;
      const imgNote = imgCount > 0 ? ` · يحتوي على ${imgCount} صور مرفقة` : '';
      const fallbackTag = options.asFallback
        ? ' — مقتطف ممثل من كامل المصدر للمرجعية'
        : explicitPagesCount >= 2
          ? ` — تغطية متوازنة لجميع الفصول (${explicitPagesCount} صفحة متاحة)`
          : '';
      return `[مصدر ${idx + 1}: ${s.title} (${SOURCE_TYPE_NAMES[s.type]} · مستوى: ${formatSourceLevelTag(s, arabicOnlyLabels)}${urlNote}${imgNote})${fallbackTag}]\n${sampledBody}`;
    });

    const headerNotice =
      options.includeFullBookNote || anyTruncatedOrSampled
        ? `${FULL_BOOK_SAMPLING_NOTE}\n\n`
        : '';

    const matchedImages = collectMatchedImages({
      orderedSources: imageOrdering,
      keywords: allKeywords,
      maxImages,
    });

    return {
      excerptsText: `${headerNotice}${blocks.join('\n\n')}`,
      matchedCount: options.asFallback ? 0 : totalSampledCount,
      matchedSources: options.asFallback ? [] : matchedSources,
      matchedImages,
      usedFallback: options.asFallback,
    };
  };

  // Full-Book Overview / Review Mode or no narrowing target: proportionally sample ALL chapters
  if (!hasSearchTarget || fullBookMode) {
    return buildProportionalMultiSourceResult({
      asFallback: !hasSearchTarget,
      includeFullBookNote: true,
    });
  }

  // Targeted Lesson / Chapter / Page-Range Mode across the ENTIRE book
  const WINDOW_SIZE = 1500;
  const WINDOW_STEP = 750;
  const perSourceHits: Array<{
    source: SourceItem;
    sourceIdx: number;
    snippets: Array<{ text: string; score: number; pageLabel: string; orderKey: number }>;
  }> = [];

  for (let sIdx = 0; sIdx < usableSources.length; sIdx += 1) {
    const src = usableSources[sIdx];
    const content =
      src.type === 'web_article'
        ? sanitizeWebSourceContent(src.content || '')
        : src.content || '';
    const hasAttachedImages = Array.isArray(src.images) && src.images.length > 0;
    if (!content.trim() && !hasAttachedImages) continue;

    const pages = splitSourceIntoBookPages(content);
    const explicitPagesCount = pages.filter((p) => p.pageNumber !== null).length;

    // 1) Page-by-Page Search across the ENTIRE book when `--- [صفحة X] ---` markers exist
    if (explicitPagesCount >= 2) {
      // Exact lesson-scoped sequential retrieval whenever a specific lesson is chosen:
      // collects 100% of that lesson's sequential pages in ascending order with ZERO arbitrary page cap
      // and ZERO random pages from neighboring lessons.
      if (cleanLesson && pageCriteria.explicitPages.size === 0) {
        const exactPages = extractExactLessonPagesFromBook({
          pages,
          lessonTitle: cleanLesson,
          branchTitle: cleanBranch,
          queryKeywords,
          pageCriteria,
        });
        if (exactPages.length > 0) {
          const orderedSnippets: Array<{
            text: string;
            score: number;
            pageLabel: string;
            orderKey: number;
          }> = [];
          const perSourceBudget = expandFullLesson
            ? Math.max(effectiveMaxTotalChars, DETAILED_LESSON_MIN_SOURCE_CHARS)
            : Math.max(effectiveMaxTotalChars, 24000);
          let accLen = 0;
          for (let pIdx = 0; pIdx < exactPages.length; pIdx += 1) {
            const page = exactPages[pIdx];
            if (orderedSnippets.length === 0 || accLen + page.rawBlock.length <= perSourceBudget) {
              orderedSnippets.push({
                text: page.rawBlock,
                score: Math.max(40, 180 - pIdx),
                pageLabel: page.pageLabel,
                orderKey: page.index,
              });
              accLen += page.rawBlock.length + 16;
            }
          }

          perSourceHits.push({
            source: src,
            sourceIdx: sIdx,
            snippets: orderedSnippets,
          });
          continue;
        }
      }

      // Filter out pages belonging explicitly to OTHER units when a specific Unit/Branch is selected
      const unitMapForBook = cleanBranch
        ? buildBookPageUnitMap({ pages, branchTitle: cleanBranch })
        : null;
      const unitScopedPages = unitMapForBook
        ? pages.filter((_, idx) =>
            unitMapForBook.hasAnyTarget
              ? unitMapForBook.tags[idx] === 'target'
              : unitMapForBook.hasAnyOther
                ? unitMapForBook.tags[idx] !== 'other'
                : true
          )
        : pages;

      const scoredPages = unitScopedPages
        .map((page) => ({
          page,
          score: scoreBookPageRelevance({
            page,
            fullLessonNorm,
            coreLessonNorm,
            lessonKeywords:
              extractDistinctiveKeywords(cleanLesson).length > 0
                ? extractDistinctiveKeywords(cleanLesson)
                : lessonKeywords,
            fullBranchNorm,
            coreBranchNorm,
            branchKeywords:
              extractDistinctiveKeywords(cleanBranch).length > 0
                ? extractDistinctiveKeywords(cleanBranch)
                : branchKeywords,
            queryKeywords,
            pageCriteria,
          }),
        }))
        .filter((entry) => entry.score >= 18);

      if (scoredPages.length > 0) {
        // Rank descending by relevance so page 250 matches beat minor page 5 mentions,
        // then expand continuation pages cleanly and sort in book order.
        scoredPages.sort((a, b) => b.score - a.score);
        const perSourceTarget = expandFullLesson
          ? Math.min(
              effectiveMaxTotalChars,
              Math.max(
                DETAILED_LESSON_MIN_SOURCE_CHARS,
                Math.floor(
                  (effectiveMaxTotalChars * 0.94) /
                    Math.max(1, Math.min(usableSources.length, 2))
                )
              )
            )
          : Math.max(
              8000,
              Math.floor(
                (effectiveMaxTotalChars * 0.92) / Math.max(1, usableSources.length)
              )
            );

        const selectedMap = new Map<number, { page: BookPageBlock; score: number }>();

        if (expandFullLesson) {
          // Detailed mode: start from the best non-TOC lesson anchor page and walk forward
          // across 100% of contiguous pages of the lesson until the next lesson/unit boundary.
          const primaryAnchor =
            scoredPages.find(
              (entry) =>
                !isLikelyTocWindow(entry.page.bodyText) &&
                entry.page.bodyText.trim().length >= 250
            ) ||
            scoredPages.find((entry) => !isLikelyTocWindow(entry.page.bodyText)) ||
            scoredPages[0];
          const anchorScore = primaryAnchor.score;
          selectedMap.set(primaryAnchor.page.index, primaryAnchor);

          let contiguousChars = primaryAnchor.page.rawBlock.length;
          for (
            let offset = 1;
            primaryAnchor.page.index + offset < pages.length;
            offset += 1
          ) {
            const candidatePage = pages[primaryAnchor.page.index + offset];
            if (!candidatePage) break;
            if (
              offset >= 1 &&
              pageStartsNewLesson({
                bodyText: candidatePage.bodyText,
                fullLessonNorm,
                coreLessonNorm,
                lessonKeywords,
                fullBranchNorm,
                coreBranchNorm,
              })
            ) {
              break;
            }
            if (contiguousChars + candidatePage.rawBlock.length > perSourceTarget) {
              break;
            }
            selectedMap.set(candidatePage.index, {
              page: candidatePage,
              score: Math.max(20, anchorScore - offset * 1.5),
            });
            contiguousChars += candidatePage.rawBlock.length + 16;
          }
        } else {
          const topEntries = scoredPages.slice(0, 14);
          for (const entry of topEntries) {
            selectedMap.set(entry.page.index, entry);
            // Pull immediate next page as continuation context if it isn't tiny/empty
            const nextPage = pages[entry.page.index + 1];
            if (
              nextPage &&
              !selectedMap.has(nextPage.index) &&
              nextPage.bodyText.trim().length > 80 &&
              selectedMap.size < 18
            ) {
              selectedMap.set(nextPage.index, {
                page: nextPage,
                score: Math.max(18, entry.score * 0.55),
              });
            }
          }
        }

        // Fit within per-source character budget prioritizing highest-scoring pages first
        const byPriority = Array.from(selectedMap.values()).sort(
          (a, b) => b.score - a.score
        );
        const chosen: Array<{ page: BookPageBlock; score: number }> = [];
        let accLen = 0;

        for (const item of byPriority) {
          const textLen = item.page.rawBlock.length;
          if (chosen.length === 0 || accLen + textLen <= perSourceTarget) {
            chosen.push(item);
            accLen += textLen + 16;
          }
        }

        // Restore book page order for clean reading
        chosen.sort((a, b) => a.page.index - b.page.index);

        perSourceHits.push({
          source: src,
          sourceIdx: sIdx,
          snippets: chosen.map((item) => ({
            text: item.page.rawBlock,
            score: item.score,
            pageLabel: item.page.pageLabel,
            orderKey: item.page.index,
          })),
        });
        continue;
      }
      // If paginated book had zero keyword/page hits, continue loop -> triggers smart fallback
      continue;
    }

    const fullSourceInlineThreshold = expandFullLesson
      ? Math.min(
          effectiveMaxTotalChars,
          Math.max(
            DETAILED_LESSON_MIN_SOURCE_CHARS,
            Math.floor(
              (effectiveMaxTotalChars * 0.94) /
                Math.max(1, Math.min(usableSources.length, 2))
            )
          )
        )
      : 5000;

    // 2) Short/medium or dedicated single-lesson sources match on title + content + image labels
    if (content.length <= fullSourceInlineThreshold) {
      const searchableText = `${src.title || ''} ${content} ${(src.images || []).map((img) => img.label || '').join(' ')}`;
      const norm = normalizeSearchText(searchableText);
      const matched =
        (fullLessonNorm && norm.includes(fullLessonNorm)) ||
        (coreLessonNorm && norm.includes(coreLessonNorm)) ||
        lessonKeywords.some((kw) => norm.includes(kw)) ||
        (fullBranchNorm && norm.includes(fullBranchNorm)) ||
        branchKeywords.some((kw) => norm.includes(kw)) ||
        queryKeywords.some((kw) => norm.includes(kw));

      if (matched) {
        const pageLabel = detectPageLabelNearIndex(content, 0, content.length);
        perSourceHits.push({
          source: src,
          sourceIdx: sIdx,
          snippets: [
            {
              text: content || src.title,
              score: 100,
              pageLabel,
              orderKey: 0,
            },
          ],
        });
      }
      continue;
    }

    // 3) Long unpaginated sources: sliding-window scoring across the ENTIRE text
    const candidates: CandidateWindow[] = [];
    for (let pos = 0; pos < content.length; pos += WINDOW_STEP) {
      const winEnd = Math.min(content.length, pos + WINDOW_SIZE);
      const rawSlice = content.slice(pos, winEnd);
      const normSlice = normalizeSearchText(rawSlice);
      if (!normSlice) {
        if (winEnd >= content.length) break;
        continue;
      }

      let score = 0;

      if (fullLessonNorm && fullLessonNorm.length >= 3 && normSlice.includes(fullLessonNorm)) {
        score += 130;
      }
      if (coreLessonNorm && coreLessonNorm.length >= 3 && normSlice.includes(coreLessonNorm)) {
        score += 95;
      }

      if (lessonKeywords.length > 0) {
        let hits = 0;
        for (const kw of lessonKeywords) {
          if (normSlice.includes(kw)) hits += 1;
        }
        if (hits > 0) {
          const ratio = hits / lessonKeywords.length;
          score += ratio * 55;
          if (hits === lessonKeywords.length) {
            score += 25;
          }
        }
      }

      if (fullBranchNorm && fullBranchNorm.length >= 3 && normSlice.includes(fullBranchNorm)) {
        score += 30;
      } else if (coreBranchNorm && coreBranchNorm.length >= 3 && normSlice.includes(coreBranchNorm)) {
        score += 22;
      } else if (branchKeywords.length > 0) {
        let bHits = 0;
        for (const kw of branchKeywords) {
          if (normSlice.includes(kw)) bHits += 1;
        }
        score += (bHits / branchKeywords.length) * 14;
      }

      if (queryKeywords.length > 0) {
        let qHits = 0;
        for (const kw of queryKeywords) {
          if (normSlice.includes(kw)) qHits += 1;
        }
        score += (qHits / queryKeywords.length) * 25;
      }

      if (score > 0 && isLikelyTocWindow(rawSlice)) {
        score *= 0.3;
      }

      if (score >= 18) {
        candidates.push({ start: pos, end: winEnd, score });
      }

      if (winEnd >= content.length) break;
    }

    if (candidates.length === 0) continue;

    candidates.sort((a, b) => b.score - a.score);

    if (expandFullLesson) {
      const perSourceTarget = Math.min(
        effectiveMaxTotalChars,
        Math.max(
          DETAILED_LESSON_MIN_SOURCE_CHARS,
          Math.floor(
            (effectiveMaxTotalChars * 0.94) /
              Math.max(1, Math.min(usableSources.length, 2))
          )
        )
      );
      const primaryCand =
        candidates.find((c) => !isLikelyTocWindow(content.slice(c.start, c.end))) ||
        candidates[0];
      const rangeStart = Math.max(0, primaryCand.start - 600);
      const boundaryEnd = findNextLessonBoundaryOffset({
        content,
        startOffset: rangeStart,
        maxEndOffset: rangeStart + perSourceTarget,
        minCharsBeforeBoundary: 3000,
        fullLessonNorm,
        coreLessonNorm,
        lessonKeywords,
        fullBranchNorm,
        coreBranchNorm,
      });
      const snappedPrimary = snapRangeToLines(content, rangeStart, boundaryEnd);
      const snippets: Array<{ text: string; score: number; pageLabel: string; orderKey: number }> = [
        {
          text: content.slice(snappedPrimary.start, snappedPrimary.end).trim(),
          score: primaryCand.score,
          pageLabel: detectPageLabelNearIndex(content, snappedPrimary.start, snappedPrimary.end),
          orderKey: 0,
        },
      ];

      // Include any distinct non-overlapping high-scoring section if room remains
      let usedLen = snippets[0].text.length;
      for (const cand of candidates.slice(1, 5)) {
        if (usedLen >= perSourceTarget - 2000) break;
        if (cand.end >= snappedPrimary.start && cand.start <= snappedPrimary.end) {
          continue;
        }
        if (isLikelyTocWindow(content.slice(cand.start, cand.end))) continue;
        const extraBudget = Math.min(5000, perSourceTarget - usedLen);
        const snappedExtra = snapRangeToLines(
          content,
          cand.start - 400,
          cand.start + extraBudget
        );
        const extraText = content.slice(snappedExtra.start, snappedExtra.end).trim();
        if (extraText.length > 200) {
          snippets.push({
            text: extraText,
            score: cand.score,
            pageLabel: detectPageLabelNearIndex(content, snappedExtra.start, snappedExtra.end),
            orderKey: snippets.length,
          });
          usedLen += extraText.length;
        }
      }

      perSourceHits.push({
        source: src,
        sourceIdx: sIdx,
        snippets,
      });
      continue;
    }

    const topCandidates = candidates.slice(0, 8);

    const expanded = topCandidates.map((cand) => {
      const snapped = snapRangeToLines(content, cand.start - 500, cand.end + 2400);
      return {
        start: snapped.start,
        end: snapped.end,
        score: cand.score,
      };
    });

    expanded.sort((a, b) => a.start - b.start);
    const merged: Array<{ start: number; end: number; score: number }> = [];
    for (const item of expanded) {
      const prev = merged[merged.length - 1];
      if (prev && item.start <= prev.end + 250) {
        prev.end = Math.max(prev.end, item.end);
        prev.score = Math.max(prev.score, item.score);
      } else {
        merged.push({ ...item });
      }
    }

    const topMerged = [...merged]
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .sort((a, b) => a.start - b.start);

    perSourceHits.push({
      source: src,
      sourceIdx: sIdx,
      snippets: topMerged.map((range, idx) => ({
        text: content.slice(range.start, range.end).trim(),
        score: range.score,
        pageLabel: detectPageLabelNearIndex(content, range.start, range.end),
        orderKey: idx,
      })),
    });
  }

  // Fallback when search found zero matching windows/pages: sample proportionally across all chapters!
  if (perSourceHits.length === 0) {
    return buildProportionalMultiSourceResult({
      asFallback: true,
      includeFullBookNote: false,
    });
  }

  // Build final budget-respecting excerpts output (up to effectiveMaxTotalChars, >= 18,000 in detailed mode)
  let remainingChars = effectiveMaxTotalChars;
  let totalMatches = 0;
  const matchedSources: RelevantSourceMatchSummary[] = [];
  const formattedSections: string[] = [];
  const imageOrdering: Array<{ source: SourceItem; pageLabels: string[] }> = [];

  for (const hit of perSourceHits) {
    if (remainingChars <= 400) break;
    const pages: string[] = [];
    const blocksForSource: string[] = [];

    for (let rIdx = 0; rIdx < hit.snippets.length; rIdx += 1) {
      if (remainingChars <= 300) break;
      const snip = hit.snippets[rIdx];
      const slice =
        snip.text.length <= remainingChars
          ? snip.text.trim()
          : trimTextPreservingLines(snip.text, remainingChars);
      if (!slice) continue;

      remainingChars -= slice.length;
      totalMatches += 1;
      if (snip.pageLabel) pages.push(snip.pageLabel);

      const locationTag = snip.pageLabel ? ` · ${snip.pageLabel}` : '';
      const levelTag = formatSourceLevelTag(hit.source, arabicOnlyLabels);
      const urlNote =
        !arabicOnlyLabels && hit.source.sourceUrl ? ` · ${hit.source.sourceUrl}` : '';
      const imgCount = Array.isArray(hit.source.images) ? hit.source.images.length : 0;
      const imgNote = imgCount > 0 ? ` · ${imgCount} صور` : '';
      blocksForSource.push(
        `[مصدر ${hit.sourceIdx + 1}: ${hit.source.title} (${SOURCE_TYPE_NAMES[hit.source.type]} · مستوى: ${levelTag}${urlNote}${imgNote})${locationTag} — مقتطف ${rIdx + 1}]\n${slice}`
      );
    }

    if (blocksForSource.length > 0) {
      matchedSources.push({
        title: hit.source.title,
        matchCount: blocksForSource.length,
        pages,
      });
      imageOrdering.push({ source: hit.source, pageLabels: pages });
      formattedSections.push(blocksForSource.join('\n\n'));
    }
  }

  // Also include non-matched active sources at lower priority if room remains for images
  const hitSourceIds = new Set(imageOrdering.map((x) => x.source.id));
  for (const src of activeSources) {
    if (!hitSourceIds.has(src.id) && Array.isArray(src.images) && src.images.length > 0) {
      imageOrdering.push({ source: src, pageLabels: [] });
    }
  }

  const matchedImages = collectMatchedImages({
    orderedSources: imageOrdering,
    keywords: allKeywords,
    maxImages,
  });

  return {
    excerptsText: formattedSections.join('\n\n'),
    matchedCount: totalMatches,
    matchedSources,
    matchedImages,
    usedFallback: false,
  };
}

export function normalizePdfTitleKey(title: string): string {
  return (title || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ');
}

export function buildPdfTitleKey(title: string): string {
  const norm = normalizePdfTitleKey(title);
  return norm ? `title::${norm}` : '';
}

function toAsciiPageDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Extracts the text block belonging to `pageNumber` from saved source content
 * formatted with `--- [صفحة N] ---` (or compatible page headers).
 */
export function extractSourcePageTextExcerpt(
  content: string,
  pageNumber: number
): string {
  const raw = (content || '').trim();
  const targetPage = Math.floor(Number(pageNumber));
  if (!raw || !Number.isFinite(targetPage) || targetPage < 1) return '';

  const headerRegex =
    /^\s*-{2,}\s*\[?\s*(?:صفحة|الصفحة|page)\s*([0-9٠-٩۰-۹]+)\s*\]?\s*-{2,}\s*$/i;
  const sourceBoundaryRegex = /^\s*===\s*.+?\s*===\s*$/;

  const lines = raw.split(/\r?\n/);
  let capturing = false;
  const captured: string[] = [];

  for (const line of lines) {
    const headerMatch = line.match(headerRegex);
    if (headerMatch) {
      const parsedPage = Number.parseInt(toAsciiPageDigits(headerMatch[1]), 10);
      if (parsedPage === targetPage) {
        capturing = true;
        continue;
      }
      if (capturing) {
        break;
      }
      continue;
    }

    if (capturing && sourceBoundaryRegex.test(line)) {
      break;
    }

    if (capturing) {
      captured.push(line);
    }
  }

  return captured
    .join('\n')
    .replace(/\[صفحة مصوّرة أو تحتوي على رسومات وأشكال توضيحية\]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const RESEARCH_SOURCES_MAX_CHARS = 120_000;

export interface ResearchSourceCollectionResult {
  sourcesText: string;
  includedSourcesCount: number;
  totalChars: number;
}

type ResearchSourceCategory = 'ocr_book' | 'youtube' | 'file_or_note';

function extractYouTubeIdentifier(src: SourceItem): string {
  const url = (src.sourceUrl || '').trim();
  if (url) {
    const watchMatch = url.match(/[?&]v=([A-Za-z0-9_-]{11})/i);
    if (watchMatch?.[1]) return watchMatch[1];
    const shortMatch = url.match(/youtu\.be\/([A-Za-z0-9_-]{11})/i);
    if (shortMatch?.[1]) return shortMatch[1];
    const shortsMatch = url.match(/\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})/i);
    if (shortsMatch?.[1]) return shortsMatch[1];
    const listMatch = url.match(/[?&]list=([A-Za-z0-9_-]+)/i);
    if (listMatch?.[1]) return listMatch[1];
    return url;
  }
  return src.id || 'غير محدد';
}

function classifyResearchSourceCategory(src: SourceItem): ResearchSourceCategory {
  const rawType = String(
    (src as unknown as { sourceType?: string; type?: string }).sourceType ||
      src.type ||
      ''
  )
    .trim()
    .toLowerCase();
  const rawUrl = (src.sourceUrl || '').trim().toLowerCase();

  if (
    rawType === 'youtube' ||
    rawType === 'playlist_video' ||
    rawType === 'video_link' ||
    rawType === 'playlist' ||
    ((rawType === 'video_article' || !rawType) &&
      /(?:youtube\.com|youtu\.be)/i.test(rawUrl))
  ) {
    return 'youtube';
  }

  const content = (src.content || '').trim();
  const pages = splitSourceIntoBookPages(content);
  const hasNumberedPages = pages.some((p) => p.pageNumber !== null);

  if (
    rawType === 'ocr_book' ||
    rawType === 'ministry_book' ||
    rawType === 'external_book' ||
    hasNumberedPages ||
    Boolean(src.hasPdfBlob) ||
    (Array.isArray(src.images) && src.images.length > 0)
  ) {
    return 'ocr_book';
  }

  return 'file_or_note';
}

function scoreResearchTextRelevance(text: string, keywords: string[]): number {
  if (!text || keywords.length === 0) return 0;
  const norm = normalizeSearchText(text);
  if (!norm) return 0;
  let score = 0;
  for (const kw of keywords) {
    if (kw && norm.includes(kw)) {
      score += kw.length >= 5 ? 4 : 2;
    }
  }
  return score;
}

function formatSingleSourceForResearch(params: {
  src: SourceItem;
  category: ResearchSourceCategory;
  budgetChars: number;
  keywords: string[];
  lessonTitle?: string;
  branchTitle?: string;
  exactLessonScoped?: boolean;
}): string {
  const {
    src,
    category,
    budgetChars,
    keywords,
    lessonTitle = '',
    branchTitle = '',
    exactLessonScoped = false,
  } = params;
  if (budgetChars < 80) return '';

  const cleanTitle = (src.title || 'مصدر بدون عنوان').trim();
  const rawContent =
    src.type === 'web_article'
      ? sanitizeWebSourceContent(src.content || '')
      : (src.content || '').replace(/\r\n/g, '\n').trim();

  if (!rawContent || (category === 'youtube' && isBareUrlOnlySourceContent(rawContent))) {
    return '';
  }

  if (category === 'youtube') {
    const videoIdOrUrl = extractYouTubeIdentifier(src);
    const header = `[مصدر فيديو يوتيوب: ${cleanTitle} | الرابط/المعرف: ${videoIdOrUrl}]`;
    const bodyBudget = budgetChars - header.length - 2;
    if (bodyBudget < 40) return '';

    if (rawContent.length <= bodyBudget) {
      return `${header}\n${rawContent}`;
    }

    // Preserve timestamped lines matching query/lesson keywords first when transcript exceeds budget
    const lines = rawContent.split('\n');
    if (keywords.length > 0 && lines.length > 6) {
      const scoredLines = lines.map((line, idx) => ({
        idx,
        line,
        score: scoreResearchTextRelevance(line, keywords),
      }));
      const hitIndices = scoredLines
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 60)
        .map((x) => x.idx);

      if (hitIndices.length > 0) {
        const keepSet = new Set<number>();
        for (let i = 0; i < Math.min(4, lines.length); i += 1) keepSet.add(i);
        for (const hIdx of hitIndices) {
          for (let offset = -3; offset <= 4; offset += 1) {
            const target = hIdx + offset;
            if (target >= 0 && target < lines.length) keepSet.add(target);
          }
        }
        const ordered = Array.from(keepSet).sort((a, b) => a - b);
        const assembled = ordered.map((i) => lines[i]).join('\n').trim();
        if (assembled.length <= bodyBudget) {
          return `${header}\n${assembled}`;
        }
        return `${header}\n${trimTextPreservingLines(assembled, bodyBudget)}`;
      }
    }

    return `${header}\n${trimTextPreservingLines(rawContent, bodyBudget)}`;
  }

  if (category === 'ocr_book') {
    const pages = splitSourceIntoBookPages(rawContent);
    const numberedPages = pages.filter((p) => p.pageNumber !== null && p.bodyText.trim());

    if (numberedPages.length > 0) {
      const formatPageBlock = (page: BookPageBlock): string => {
        const pageTag =
          page.pageNumber !== null ? `صفحة ${page.pageNumber}` : page.pageLabel || 'مقدمة';
        return `[مصدر كتاب مصور OCR: ${cleanTitle} - ${pageTag}]\n${page.bodyText.trim()}`;
      };

      // Exact lesson-scoped mode: extract 100% of sequential pages for the selected unit + lesson
      // in ascending page order with ZERO arbitrary page cap and ZERO cross-unit / neighboring-lesson leakage.
      if (exactLessonScoped && lessonTitle.trim()) {
        const exactPages = extractExactLessonPagesFromBook({
          pages: numberedPages,
          lessonTitle,
          branchTitle,
          queryKeywords: keywords,
        });

        if (exactPages.length > 0) {
          const orderedBlocks: string[] = [];
          let used = 0;
          for (const page of exactPages) {
            const block = formatPageBlock(page);
            if (used + block.length + 2 <= budgetChars) {
              orderedBlocks.push(block);
              used += block.length + 2;
            } else {
              const remaining = budgetChars - used - 2;
              if (remaining > 180) {
                orderedBlocks.push(trimTextPreservingLines(block, remaining));
              }
              break;
            }
          }
          return orderedBlocks.join('\n\n');
        }

        // Strict cross-unit protection: if a specific unit was selected and this book explicitly contains
        // other-unit pages (or has unit headings without matching this lesson), NEVER fall through and dump other units!
        if (branchTitle.trim()) {
          const unitMap = buildBookPageUnitMap({
            pages: numberedPages,
            branchTitle,
          });
          if (unitMap.hasAnyOther || unitMap.hasAnyTarget) {
            // If the target unit IS present in this book, return ONLY target-unit pages (never Unit 1 pages!)
            if (unitMap.hasAnyTarget) {
              const targetUnitPages = numberedPages
                .filter((_, idx) => unitMap.tags[idx] === 'target')
                .sort((a, b) => (a.pageNumber ?? a.index) - (b.pageNumber ?? b.index));
              const orderedBlocks: string[] = [];
              let used = 0;
              for (const page of targetUnitPages) {
                const block = formatPageBlock(page);
                if (used + block.length + 2 <= budgetChars) {
                  orderedBlocks.push(block);
                  used += block.length + 2;
                } else {
                  break;
                }
              }
              return orderedBlocks.join('\n\n');
            }
            return '';
          }
        }
      }

      const fullFormatted = numberedPages.map(formatPageBlock).join('\n\n');
      if (fullFormatted.length <= budgetChars) {
        return fullFormatted;
      }

      // General/multi-lesson fallback when no single lesson boundary matched:
      // prioritize pages matching keywords in ascending book order without TOC noise
      const selectedIdxSet = new Set<number>();
      if (keywords.length > 0) {
        const scoredPages = numberedPages
          .map((p, idx) => {
            const rawScore = scoreResearchTextRelevance(p.bodyText, keywords);
            const tocPenalty = isLikelyTocWindow(p.bodyText) ? 0.15 : 1;
            return { idx, score: rawScore * tocPenalty };
          })
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score);

        for (const match of scoredPages.slice(0, 18)) {
          selectedIdxSet.add(match.idx);
          for (let neighbor = -1; neighbor <= 2; neighbor += 1) {
            const nIdx = match.idx + neighbor;
            if (nIdx >= 0 && nIdx < numberedPages.length) {
              selectedIdxSet.add(nIdx);
            }
          }
        }
      }

      if (selectedIdxSet.size === 0) {
        const step = Math.max(1, Math.floor(numberedPages.length / 24));
        for (let i = 0; i < numberedPages.length; i += step) {
          selectedIdxSet.add(i);
        }
        selectedIdxSet.add(numberedPages.length - 1);
      }

      const orderedIndices = Array.from(selectedIdxSet).sort((a, b) => a - b);
      const outBlocks: string[] = [];
      let used = 0;
      for (const idx of orderedIndices) {
        const block = formatPageBlock(numberedPages[idx]);
        if (used + block.length + 2 <= budgetChars) {
          outBlocks.push(block);
          used += block.length + 2;
        } else {
          const remaining = budgetChars - used - 2;
          if (remaining > 180) {
            outBlocks.push(trimTextPreservingLines(block, remaining));
          }
          break;
        }
      }

      return outBlocks.join('\n\n');
    }

    const header = `[مصدر كتاب مصور OCR: ${cleanTitle} - صفحة غير محددة]`;
    const bodyBudget = budgetChars - header.length - 2;
    if (bodyBudget < 40) return '';
    return `${header}\n${trimTextPreservingLines(rawContent, bodyBudget)}`;
  }

  // Uploaded files / notes / summaries / web articles
  const header = `[مصدر ملف/ملخص: ${cleanTitle}]`;
  const bodyBudget = budgetChars - header.length - 2;
  if (bodyBudget < 40) return '';
  return `${header}\n${trimTextPreservingLines(rawContent, bodyBudget)}`;
}

/**
 * Collects ALL active curriculum sources regardless of source type (YouTube/playlist transcripts,
 * OCRed books, PDFs, Word docs, TXT files, summaries, web articles, and manual notes),
 * deduplicates them, formats each with explicit source tags, and when a specific lesson is selected
 * scopes strictly to that exact unit + lesson (collecting 100% of sequential pages + matching docs
 * + linked YouTube video transcripts in ascending order without arbitrary page caps).
 */
export function collectFormattedActiveSourcesForResearch(params: {
  activeSources: SourceItem[];
  lessonTitle?: string;
  branchTitle?: string;
  queryText?: string;
  maxTotalChars?: number;
  exactLessonScoped?: boolean;
}): ResearchSourceCollectionResult {
  const {
    activeSources,
    lessonTitle = '',
    branchTitle = '',
    queryText = '',
    maxTotalChars = RESEARCH_SOURCES_MAX_CHARS,
    exactLessonScoped,
  } = params;

  const cleanLesson = (lessonTitle || '').trim();
  const cleanBranch = (branchTitle || '').trim();
  const isExactLessonMode =
    typeof exactLessonScoped === 'boolean'
      ? exactLessonScoped && Boolean(cleanLesson)
      : Boolean(cleanLesson);

  const effectiveCap = Math.max(
    1000,
    Math.min(RESEARCH_SOURCES_MAX_CHARS, Math.floor(maxTotalChars))
  );

  if (!Array.isArray(activeSources) || activeSources.length === 0) {
    return { sourcesText: '', includedSourcesCount: 0, totalChars: 0 };
  }

  const keywords = extractSearchKeywords(
    [cleanLesson, cleanBranch, queryText].filter(Boolean).join(' ')
  ).slice(0, 60);

  // Deduplicate active sources without filtering out ANY source format
  const seenKeys = new Set<string>();
  interface RankedResearchSource {
    src: SourceItem;
    category: ResearchSourceCategory;
    isMinistryBook: boolean;
    relevanceScore: number;
    lessonScope: 'exact_match' | 'compatible' | 'other_lesson' | 'unmatched';
    contentLength: number;
    originalIdx: number;
  }

  const deduped: RankedResearchSource[] = [];
  for (let i = 0; i < activeSources.length; i += 1) {
    const src = activeSources[i];
    if (!src || src.active === false) continue;

    const category = classifyResearchSourceCategory(src);
    const rawContent =
      src.type === 'web_article'
        ? sanitizeWebSourceContent(src.content || '')
        : (src.content || '').trim();
    if (!rawContent) continue;
    if (category === 'youtube' && isBareUrlOnlySourceContent(rawContent)) continue;

    const dedupeKey = `${normalizeSearchText(src.title || '')}::${rawContent.length}::${normalizeSearchText(rawContent.slice(0, 220))}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const distinctiveKeywords = extractDistinctiveKeywords(
      [cleanLesson, cleanBranch, queryText].filter(Boolean).join(' ')
    );
    const scoringKeywords = distinctiveKeywords.length > 0 ? distinctiveKeywords : keywords;
    const titleScore = scoreResearchTextRelevance(src.title || '', scoringKeywords) * 2;
    const bodySampleScore = scoreResearchTextRelevance(
      rawContent.slice(0, 20000),
      scoringKeywords
    );

    const pages = category === 'ocr_book' ? splitSourceIntoBookPages(rawContent) : [];
    const hasPaginatedBook = pages.filter((p) => p.pageNumber !== null).length >= 2;
    let lessonScope: 'exact_match' | 'compatible' | 'other_lesson' | 'unmatched' = 'compatible';
    if (isExactLessonMode) {
      if (hasPaginatedBook) {
        // Reject single-unit books whose title explicitly names a DIFFERENT unit
        const targetUnits = extractExplicitUnitAndLessonNumbers(cleanBranch).unitNums;
        const srcTitleNums = extractExplicitUnitAndLessonNumbers(src.title || '');
        if (
          targetUnits.size > 0 &&
          srcTitleNums.unitNums.size > 0 &&
          !setsIntersect(targetUnits, srcTitleNums.unitNums)
        ) {
          lessonScope = 'other_lesson';
        } else {
          lessonScope = 'compatible';
        }
      } else {
        lessonScope = classifyNonBookSourceForExactLesson({
          src,
          lessonTitle: cleanLesson,
          branchTitle: cleanBranch,
        });
      }
    }

    deduped.push({
      src,
      category,
      isMinistryBook: src.type === 'ministry_book',
      relevanceScore: titleScore + bodySampleScore,
      lessonScope,
      contentLength: rawContent.length,
      originalIdx: i,
    });
  }

  if (deduped.length === 0) {
    return { sourcesText: '', includedSourcesCount: 0, totalChars: 0 };
  }

  // When a specific Unit + Lesson is selected:
  // 1) Strictly drop any source explicitly belonging to a DIFFERENT unit/lesson (`other_lesson`).
  // 2) For YouTube transcripts & non-book sources, keep ONLY those linked to the selected unit/lesson
  //    (drop `unmatched` unrelated videos/notes when at least one matched book/source exists).
  let scopedSources = deduped;
  if (isExactLessonMode) {
    const withoutOtherLessons = deduped.filter((item) => item.lessonScope !== 'other_lesson');
    const strictlyLinked = withoutOtherLessons.filter(
      (item) => item.lessonScope !== 'unmatched'
    );
    if (strictlyLinked.length > 0) {
      scopedSources = strictlyLinked;
    } else if (withoutOtherLessons.length > 0) {
      scopedSources = withoutOtherLessons;
    } else {
      // Every active source explicitly belonged to a DIFFERENT unit/lesson — return empty rather than leaking Unit 1!
      return { sourcesText: '', includedSourcesCount: 0, totalChars: 0 };
    }
  }

  // Sort priority: (1) Official OCRed book pages, (2) Lesson-matched YouTube transcripts, (3) Other files/notes
  const categoryRank = (item: RankedResearchSource): number => {
    if (item.category === 'ocr_book') return item.isMinistryBook ? 0 : 1;
    if (item.category === 'youtube') {
      if (item.lessonScope === 'exact_match' || item.relevanceScore > 0) return 2;
      return 3;
    }
    return item.lessonScope === 'exact_match' ? 3 : 4;
  };

  scopedSources.sort((a, b) => {
    const rankDiff = categoryRank(a) - categoryRank(b);
    if (rankDiff !== 0) return rankDiff;
    if (b.relevanceScore !== a.relevanceScore) return b.relevanceScore - a.relevanceScore;
    return a.originalIdx - b.originalIdx;
  });

  // Fast path: if all formatted lesson-scoped sources fit within effectiveCap, include 100% verbatim in ascending order!
  const fullAttemptBlocks: string[] = [];
  let fullAttemptTotal = 0;
  for (const item of scopedSources) {
    const formatted = formatSingleSourceForResearch({
      src: item.src,
      category: item.category,
      budgetChars: effectiveCap,
      keywords,
      lessonTitle: cleanLesson,
      branchTitle: cleanBranch,
      exactLessonScoped: isExactLessonMode,
    });
    if (formatted) {
      fullAttemptBlocks.push(formatted);
      fullAttemptTotal += formatted.length + 2;
    }
  }

  if (fullAttemptTotal <= effectiveCap) {
    const joined = fullAttemptBlocks.join('\n\n').trim();
    return {
      sourcesText: joined,
      includedSourcesCount: fullAttemptBlocks.length,
      totalChars: joined.length,
    };
  }

  // Balanced multi-category allocation when total active sources exceed effectiveCap
  // Guarantees BOTH OCRed books and YouTube transcripts are represented instead of one huge book starving transcripts.
  const ocrItems = scopedSources.filter((d) => d.category === 'ocr_book');
  const ytItems = scopedSources.filter((d) => d.category === 'youtube');
  const fileItems = scopedSources.filter((d) => d.category === 'file_or_note');

  const categoryWeights: Array<{
    items: RankedResearchSource[];
    weight: number;
  }> = [
    { items: ocrItems, weight: ocrItems.length > 0 ? 0.56 : 0 },
    { items: ytItems, weight: ytItems.length > 0 ? 0.30 : 0 },
    { items: fileItems, weight: fileItems.length > 0 ? 0.14 : 0 },
  ].filter((c) => c.items.length > 0);

  const totalWeight = categoryWeights.reduce((sum, c) => sum + c.weight, 0) || 1;
  const blocks: string[] = [];
  let remainingGlobal = effectiveCap;

  for (let cIdx = 0; cIdx < categoryWeights.length; cIdx += 1) {
    const group = categoryWeights[cIdx];
    const isLastGroup = cIdx === categoryWeights.length - 1;
    const groupBudget = isLastGroup
      ? remainingGlobal
      : Math.min(
          remainingGlobal,
          Math.max(1500, Math.floor((effectiveCap * group.weight) / totalWeight))
        );

    let groupRemaining = groupBudget;
    for (let i = 0; i < group.items.length; i += 1) {
      if (groupRemaining < 180) break;
      const item = group.items[i];
      const remainingItemsInGroup = group.items.length - i;
      const perItemBudget = Math.max(
        600,
        Math.min(groupRemaining, Math.floor(groupRemaining / remainingItemsInGroup) + 1200)
      );

      const formatted = formatSingleSourceForResearch({
        src: item.src,
        category: item.category,
        budgetChars: Math.min(perItemBudget, groupRemaining),
        keywords,
        lessonTitle: cleanLesson,
        branchTitle: cleanBranch,
        exactLessonScoped: isExactLessonMode,
      });
      if (!formatted) continue;

      blocks.push(formatted);
      const consumed = formatted.length + 2;
      groupRemaining = Math.max(0, groupRemaining - consumed);
      remainingGlobal = Math.max(0, remainingGlobal - consumed);
    }
  }

  const finalJoined = trimTextPreservingLines(blocks.join('\n\n'), effectiveCap);
  return {
    sourcesText: finalJoined,
    includedSourcesCount: blocks.length,
    totalChars: finalJoined.length,
  };
}


