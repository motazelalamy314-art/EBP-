import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  YOUTUBE_EXTRACT_PROMPT,
  YouTubeTranscriptError,
  extractYouTubeTranscriptTwoTier,
} from '../server/youtube.ts';

interface ServerlessReq extends IncomingMessage {
  body?: unknown;
}

interface ServerlessRes extends ServerResponse {
  status?: (code: number) => ServerlessRes;
  json?: (payload: unknown) => void;
}

function sendJson(res: ServerlessRes, statusCode: number, payload: unknown): void {
  if (res.headersSent) return;
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const chained = res.status(statusCode);
    if (chained && typeof chained.json === 'function') {
      chained.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: ServerlessReq): Promise<Record<string, unknown>> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body as Record<string, unknown>;
    }
    const rawStr = Buffer.isBuffer(req.body)
      ? req.body.toString('utf8').trim()
      : String(req.body).trim();
    if (!rawStr) return {};
    return JSON.parse(rawStr) as Record<string, unknown>;
  }

  if (req.readableEnded) {
    return {};
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > 2_000_000) {
      throw new YouTubeTranscriptError(413, 'حجم الطلب كبير جداً.');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw) as unknown;
  return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
}

export default async function handler(
  req: ServerlessReq,
  res: ServerlessRes
): Promise<void> {
  try {
    if ((req.method || 'GET').toUpperCase() !== 'POST') {
      sendJson(res, 405, {
        ok: false,
        error: 'طريقة الطلب غير مدعومة. استخدم POST.',
      });
      return;
    }

    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, {
        ok: false,
        error: 'صيغة JSON غير صالحة.',
      });
      return;
    }

    const startSec =
      typeof body.startSec === 'number' && Number.isFinite(body.startSec)
        ? Math.max(0, Math.floor(body.startSec))
        : undefined;
    const endSec =
      typeof body.endSec === 'number' && Number.isFinite(body.endSec)
        ? Math.max(0, Math.floor(body.endSec))
        : undefined;
    const titleHint =
      typeof body.titleHint === 'string' && body.titleHint.trim()
        ? body.titleHint.trim()
        : undefined;
    const durationSeconds =
      typeof body.durationSeconds === 'number' &&
      Number.isFinite(body.durationSeconds) &&
      body.durationSeconds > 0
        ? Math.round(body.durationSeconds)
        : undefined;

    const result = await extractYouTubeTranscriptTwoTier({
      url: body.url,
      geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
      supadataApiKey: (process.env.SUPADATA_API_KEY || '').trim(),
      socialfetchApiKey: (process.env.SOCIALFETCH_API_KEY || '').trim(),
      startSec,
      endSec,
      titleHint,
      durationSeconds,
      singleChunkMode: true,
      prompt: YOUTUBE_EXTRACT_PROMPT,
    });

    const nonEmptyTranscript = (result.transcript || '').trim();
    const nonEmptyContent = (result.content || '').trim();
    if (!nonEmptyTranscript || !nonEmptyContent) {
      const emptyMsg =
        'All transcript extraction steps returned empty output.';
      sendJson(res, 502, {
        ok: false,
        captionsDisabled: true,
        error: emptyMsg,
        details: emptyMsg,
      });
      return;
    }

    const resolvedDuration = result.durationSeconds ?? result.lengthSeconds;
    sendJson(res, 200, {
      ok: true,
      title: result.title,
      content: result.content,
      transcript: result.transcript,
      description: result.description,
      url: result.url,
      videoId: result.videoId,
      languageCode: result.languageCode,
      durationSeconds: resolvedDuration,
      lengthSeconds: resolvedDuration,
      hasMoreChunks: Boolean(result.hasMoreChunks),
      chunkStartSec: result.chunkStartSec,
      chunkEndSec: result.chunkEndSec,
      chunksCount: result.chunksCount,
      model: result.model,
      provider: result.provider,
      source: result.source,
      sourceType: result.sourceType,
    });
  } catch (err: any) {
    const status =
      err instanceof YouTubeTranscriptError &&
      err.status >= 400 &&
      err.status < 600 &&
      err.status !== 500
        ? err.status
        : 502;
    const captionsDisabled =
      err instanceof YouTubeTranscriptError ? err.captionsDisabled : false;
    const retryDelayMs =
      err instanceof YouTubeTranscriptError ? err.retryDelayMs : undefined;
    const message =
      err && typeof err === 'object' && typeof err.message === 'string' && err.message.trim()
        ? err.message.trim()
        : 'Transcript extraction failed';

    console.error('[api/youtube-transcript] extraction failed:', {
      status,
      error: message,
    });

    sendJson(res, status, {
      ok: false,
      captionsDisabled,
      retryDelayMs,
      error: message,
      details: message,
      stack: process.env.NODE_ENV !== 'production' ? err?.stack : undefined,
    });
  }
}
