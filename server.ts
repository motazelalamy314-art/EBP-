import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import {
  OPENROUTER_DEFAULT_MODELS,
  OPENROUTER_ENDPOINT,
  OPENROUTER_PROVIDER_ORDER,
  OpenRouterError,
  callOpenRouterChat,
  testOpenRouterConnection,
  validateChatMessages,
} from './server/openrouter.ts';
import { ScrapeError, scrapeExternalSource } from './server/scraper.ts';
import {
  YOUTUBE_EXTRACT_PROMPT,
  YouTubeTranscriptError,
  extractYouTubeTranscriptTwoTier,
  fetchYouTubePlaylist,
  searchYouTubeVideos,
} from './server/youtube.ts';
import { ImageSearchError, searchWikipediaImages } from './server/images.ts';
import {
  SnapSolveExtractError,
  extractSnapQuestionsWithGemini,
} from './server/snapSolve.ts';
import {
  researchSourcesWithGemini,
  verifySourcesForLessonWithGemini,
  type ResearchGeminiGenerateFn,
} from './server/researchSources.ts';
import { discoverOfficialCurriculumSubjects } from './server/curriculumDiscovery.ts';

let __filename = '';
let __dirname = process.cwd();
try {
  __filename = fileURLToPath(import.meta.url);
  __dirname = path.dirname(__filename);
} catch {
  __dirname = process.cwd();
}
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const isRunningOnVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);

export interface CreateAppOptions {
  isProduction?: boolean;
  includeFrontend?: boolean;
  openRouterApiKey?: string;
  geminiApiKey?: string;
  mistralApiKey?: string;
  researchGenerateFn?: ResearchGeminiGenerateFn;
  verifySourcesGenerateFn?: ResearchGeminiGenerateFn;
}

function resolveRequestAppUrl(req: Request): string | undefined {
  const envAppUrl = (process.env.APP_URL || '').trim();
  if (
    envAppUrl &&
    envAppUrl !== 'MY_APP_URL' &&
    /^https?:\/\//i.test(envAppUrl)
  ) {
    return envAppUrl;
  }

  const forwardedHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '';
  const rawHost =
    forwardedHost ||
    (typeof req.headers.host === 'string' ? req.headers.host.trim() : '');

  if (rawHost && /^[a-zA-Z0-9.-]+(:\d+)?$/.test(rawHost)) {
    const protoHeader =
      typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0].trim()
        : '';
    const proto =
      protoHeader === 'http' || protoHeader === 'https'
        ? protoHeader
        : rawHost.startsWith('localhost') || rawHost.startsWith('127.0.0.1')
        ? 'http'
        : 'https';
    return `${proto}://${rawHost}`;
  }

  const vercelUrl = (
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.VERCEL_URL ||
    ''
  ).trim();
  if (vercelUrl && /^[a-zA-Z0-9.-]+(:\d+)?$/.test(vercelUrl)) {
    return `https://${vercelUrl}`;
  }

  return undefined;
}

function mountApiRoutes(targetApp: Express, options: CreateAppOptions = {}): void {
  const resolveApiKey = () =>
    options.openRouterApiKey !== undefined
      ? options.openRouterApiKey
      : process.env.OPENROUTER_API_KEY;
  const resolveGeminiApiKey = () =>
    options.geminiApiKey !== undefined
      ? options.geminiApiKey
      : process.env.GEMINI_API_KEY;
  const resolveMistralApiKey = (requestKey?: unknown) => {
    if (typeof requestKey === 'string' && requestKey.trim()) {
      const trimmed = requestKey.trim();
      if (trimmed.length <= 256) {
        return trimmed;
      }
    }
    if (options.mistralApiKey !== undefined) {
      return options.mistralApiKey;
    }
    if (options.openRouterApiKey !== undefined && options.geminiApiKey !== undefined) {
      return '';
    }
    return process.env.MISTRAL_API_KEY;
  };

  const isAnyAiKeyConfigured = () =>
    Boolean(
      (resolveApiKey() || '').trim() ||
        (resolveGeminiApiKey() || '').trim() ||
        (resolveMistralApiKey() || '').trim()
    );

  targetApp.disable('x-powered-by');

  const apiRouter = express.Router();
  const jsonBodyParser = express.json({ limit: '25mb' });

  // Ensure every /api/* response always carries Content-Type: application/json
  apiRouter.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    next();
  });

  // Support both raw HTTP streams (Express/AI Studio) and pre-parsed bodies (Vercel runtime)
  apiRouter.use((req: Request, res: Response, next: NextFunction) => {
    if (req.body !== undefined && req.readableEnded) {
      if (typeof req.body === 'string') {
        const trimmed = req.body.trim();
        if (trimmed) {
          try {
            req.body = JSON.parse(trimmed);
          } catch (parseErr) {
            next(
              Object.assign(
                new Error(
                  parseErr instanceof Error
                    ? parseErr.message
                    : 'صيغة JSON غير صالحة.'
                ),
                { status: 400 }
              )
            );
            return;
          }
        } else {
          req.body = {};
        }
      }
      next();
      return;
    }
    jsonBodyParser(req, res, next);
  });

  apiRouter.get('/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      endpoint: OPENROUTER_ENDPOINT,
      configured: isAnyAiKeyConfigured(),
      models: [...OPENROUTER_DEFAULT_MODELS],
      providerOrder: [...OPENROUTER_PROVIDER_ORDER],
      runtime: isRunningOnVercel ? 'vercel' : 'node',
    });
  });

  apiRouter.get('/ai/status', (_req: Request, res: Response) => {
    res.json({
      configured: isAnyAiKeyConfigured(),
      endpoint: OPENROUTER_ENDPOINT,
      models: [...OPENROUTER_DEFAULT_MODELS],
      providerOrder: [...OPENROUTER_PROVIDER_ORDER],
    });
  });

  const handleAiTest = async (req: Request, res: Response) => {
    try {
      const bodyModel =
        req.body && typeof req.body === 'object' && typeof req.body.model === 'string'
          ? req.body.model
          : undefined;
      const queryModel =
        typeof req.query?.model === 'string' ? req.query.model : undefined;
      const requestedModel = (bodyModel || queryModel || '').trim() || undefined;

      const bodyMistralKey =
        req.body && typeof req.body === 'object' && typeof req.body.mistralApiKey === 'string'
          ? req.body.mistralApiKey
          : undefined;

      const result = await testOpenRouterConnection({
        apiKey: resolveApiKey(),
        geminiApiKey: resolveGeminiApiKey(),
        mistralApiKey: resolveMistralApiKey(bodyMistralKey),
        model: requestedModel,
        appUrl: resolveRequestAppUrl(req),
      });

      res.json(result);
    } catch (err) {
      const status = err instanceof OpenRouterError ? err.status : 500;
      const message =
        err instanceof Error ? err.message : 'فشل الاتصال بخادم OpenRouter.';
      res.status(status).json({ ok: false, error: message });
    }
  };

  apiRouter
    .route('/ai/test')
    .get(handleAiTest)
    .post(handleAiTest)
    .all((_req: Request, res: Response) => {
      res.status(405).json({
        ok: false,
        error: 'طريقة الطلب غير مدعومة. استخدم POST أو GET.',
      });
    });

  const handleAiChat = async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        messages?: unknown;
        model?: unknown;
        temperature?: unknown;
        top_p?: unknown;
        frequency_penalty?: unknown;
        presence_penalty?: unknown;
        maxTokens?: unknown;
        jsonMode?: unknown;
        enableWebsiteControl?: unknown;
        preferHighReasoning?: unknown;
        preferOpenRouterFirst?: unknown;
        expectedQuestionCount?: unknown;
        requestTimeoutMs?: unknown;
        mistralApiKey?: unknown;
      };

      const messages = validateChatMessages(body.messages);
      const model = typeof body.model === 'string' ? body.model : undefined;
      const temperature =
        typeof body.temperature === 'number' ? body.temperature : 0.3;
      const top_p = typeof body.top_p === 'number' ? body.top_p : 0.85;
      const frequency_penalty =
        typeof body.frequency_penalty === 'number' &&
        Number.isFinite(body.frequency_penalty)
          ? Math.min(2, Math.max(-2, body.frequency_penalty))
          : undefined;
      const presence_penalty =
        typeof body.presence_penalty === 'number' &&
        Number.isFinite(body.presence_penalty)
          ? Math.min(2, Math.max(-2, body.presence_penalty))
          : undefined;
      const maxTokens =
        typeof body.maxTokens === 'number' ? body.maxTokens : undefined;
      const jsonMode = body.jsonMode === true;
      const enableWebsiteControl =
        body.enableWebsiteControl !== false && !jsonMode;
      const preferHighReasoning = body.preferHighReasoning === true;
      const preferOpenRouterFirst = body.preferOpenRouterFirst === true;
      const expectedQuestionCount =
        typeof body.expectedQuestionCount === 'number' &&
        Number.isFinite(body.expectedQuestionCount) &&
        body.expectedQuestionCount > 0
          ? Math.floor(body.expectedQuestionCount)
          : undefined;

      const requestTimeoutMs =
        typeof body.requestTimeoutMs === 'number' &&
        Number.isFinite(body.requestTimeoutMs) &&
        body.requestTimeoutMs > 0
          ? Math.min(50_000, Math.max(5_000, Math.floor(body.requestTimeoutMs)))
          : undefined;

      const result = await callOpenRouterChat({
        apiKey: resolveApiKey(),
        geminiApiKey: resolveGeminiApiKey(),
        mistralApiKey: resolveMistralApiKey(body.mistralApiKey),
        messages,
        model,
        temperature,
        top_p,
        frequency_penalty,
        presence_penalty,
        maxTokens,
        jsonMode,
        enableWebsiteControl,
        preferHighReasoning,
        preferOpenRouterFirst,
        expectedQuestionCount,
        requestTimeoutMs,
        appUrl: resolveRequestAppUrl(req),
      });

      res.json({
        text: result.text,
        model: result.model,
        provider: result.provider,
        finishReason: result.finishReason,
        truncated: result.truncated === true,
        toolCalls: result.toolCalls,
        tool_calls: result.tool_calls,
      });
    } catch (err) {
      const status = err instanceof OpenRouterError ? err.status : 500;
      const message =
        err instanceof Error
          ? err.message
          : 'حدث خطأ غير متوقع أثناء الاتصال بـ OpenRouter.';
      res.status(status).json({ ok: false, error: message });
    }
  };

  apiRouter
    .route('/ai/chat')
    .post(handleAiChat)
    .all((_req: Request, res: Response) => {
      res.status(405).json({
        ok: false,
        error: 'طريقة الطلب غير مدعومة. استخدم POST.',
      });
    });

  apiRouter
    .route('/chat')
    .post(handleAiChat)
    .all((_req: Request, res: Response) => {
      res.status(405).json({
        ok: false,
        error: 'طريقة الطلب غير مدعومة. استخدم POST.',
      });
    });

  const handleResearchSources = async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        subject?: unknown;
        branchTitle?: unknown;
        lessonTitle?: unknown;
        specificPart?: unknown;
        queryOrExtractedQuestions?: unknown;
        sourcesText?: unknown;
        mode?: unknown;
      };

      const result = await researchSourcesWithGemini({
        geminiApiKey: resolveGeminiApiKey(),
        input: body,
        generateFn: options.researchGenerateFn,
      });

      res.json(result);
    } catch {
      res.json({
        ok: true,
        researchBrief: '',
        outlineSections: [],
        fallbackUsed: true,
        reason: 'unexpected_error',
      });
    }
  };

  apiRouter
    .route('/ai/research-sources')
    .post(handleResearchSources)
    .all((_req: Request, res: Response) => {
      res.status(405).json({
        ok: false,
        error: 'طريقة الطلب غير مدعومة. استخدم POST.',
      });
    });

  const handleVerifySourcesLesson = async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        subject?: unknown;
        branchTitle?: unknown;
        lessonTitle?: unknown;
        specificPart?: unknown;
        sources?: unknown;
      };

      const result = await verifySourcesForLessonWithGemini({
        geminiApiKey: resolveGeminiApiKey(),
        input: body,
        generateFn: options.verifySourcesGenerateFn || options.researchGenerateFn,
      });

      res.json(result);
    } catch {
      res.json({
        ok: true,
        results: [],
        fallbackUsed: true,
        reason: 'unexpected_error',
      });
    }
  };

  apiRouter
    .route('/ai/verify-sources-lesson')
    .post(handleVerifySourcesLesson)
    .all((_req: Request, res: Response) => {
      res.status(405).json({
        ok: false,
        error: 'طريقة الطلب غير مدعومة. استخدم POST.',
      });
    });

  const handleDiscoverCurriculum = async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        studySystem?: unknown;
        customStudySystem?: unknown;
        yearOfStudy?: unknown;
        preferredModel?: unknown;
      };

      const result = await discoverOfficialCurriculumSubjects({
        apiKey: resolveApiKey(),
        studySystem: body.studySystem,
        customStudySystem: body.customStudySystem,
        yearOfStudy: body.yearOfStudy,
        preferredModel: body.preferredModel,
        appUrl: resolveRequestAppUrl(req),
      });

      res.json(result);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'unexpected_error';
      res.json({
        ok: false,
        subjects: [],
        fallbackUsed: true,
        reason: 'unexpected_error',
        error: `تعذر البحث عن المواد الرسمية حالياً (${detail}).`,
      });
    }
  };

  apiRouter
    .route('/curriculum/discover')
    .post(handleDiscoverCurriculum)
    .all((_req: Request, res: Response) => {
      res.status(405).json({
        ok: false,
        error: 'طريقة الطلب غير مدعومة. استخدم POST.',
      });
    });

  const handleSnapSolveExtract = async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        images?: unknown;
        subjectNameAr?: unknown;
        strictArabic?: unknown;
      };

      const result = await extractSnapQuestionsWithGemini({
        geminiApiKey: resolveGeminiApiKey(),
        images: body.images,
        subjectNameAr:
          typeof body.subjectNameAr === 'string' ? body.subjectNameAr : undefined,
        strictArabic: body.strictArabic === true,
      });

      res.json(result);
    } catch (err) {
      const status =
        err instanceof SnapSolveExtractError &&
        err.status >= 400 &&
        err.status < 600
          ? err.status
          : 502;
      const message =
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : 'تعذر استخراج الأسئلة من الصورة عبر Gemini.';
      if (!res.headersSent) {
        res.status(status).json({ ok: false, error: message });
      }
    }
  };

  apiRouter
    .route('/snap-solve/extract')
    .post(handleSnapSolveExtract)
    .all((_req: Request, res: Response) => {
      res.status(405).json({
        ok: false,
        error: 'طريقة الطلب غير مدعومة. استخدم POST.',
      });
    });

  const handleScrapeSource = async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        url?: unknown;
      };
      const result = await scrapeExternalSource({ url: body.url });
      res.json(result);
    } catch (err) {
      const status = err instanceof ScrapeError ? err.status : 500;
      const message =
        err instanceof Error
          ? err.message
          : 'تعذر جلب النص من الرابط الخارجي.';
      res.status(status).json({ ok: false, error: message });
    }
  };

  apiRouter
    .route('/scrape-source')
    .post(handleScrapeSource)
    .all((_req: Request, res: Response) => {
      res.status(405).json({
        ok: false,
        error: 'طريقة الطلب غير مدعومة. استخدم POST.',
      });
    });

  const handleYouTubeTranscript = async (req: Request, res: Response) => {
    try {
      try {
        if (typeof req.setTimeout === 'function') {
          req.setTimeout(120_000);
        }
        if (typeof res.setTimeout === 'function') {
          res.setTimeout(120_000);
        }
      } catch {
        // Some serverless runtimes expose read-only req/res streams
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        url?: unknown;
        startSec?: unknown;
        endSec?: unknown;
        titleHint?: unknown;
        durationSeconds?: unknown;
      };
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
        geminiApiKey: resolveGeminiApiKey(),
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
          'YouTube blocked server captions and GEMINI_API_KEY returned empty output.';
        if (!res.headersSent) {
          res.status(502).json({
            ok: false,
            captionsDisabled: true,
            error: emptyMsg,
            details: emptyMsg,
          });
        }
        return;
      }

      const resolvedDuration = result.durationSeconds ?? result.lengthSeconds;
      if (!res.headersSent) {
        res.json({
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
      }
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
      const rawDetails =
        err &&
        typeof err === 'object' &&
        typeof err.message === 'string' &&
        err.message.trim()
          ? err.message.trim()
          : 'Transcript extraction failed';
      const stack =
        process.env.NODE_ENV !== 'production' && err instanceof Error
          ? err.stack
          : undefined;
      console.error('[youtube-transcript] extraction failed:', {
        status,
        details: rawDetails,
      });
      if (!res.headersSent) {
        res.status(status).json({
          ok: false,
          captionsDisabled,
          retryDelayMs,
          error: rawDetails,
          details: rawDetails,
          stack,
        });
      }
    }
  };

  apiRouter
    .route('/youtube-transcript')
    .post(handleYouTubeTranscript)
    .all((_req: Request, res: Response) => {
      res.status(405).json({
        ok: false,
        error: 'طريقة الطلب غير مدعومة. استخدم POST.',
      });
    });

  const handleYouTubeSearch = async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        query?: unknown;
        limit?: unknown;
      };
      const result = await searchYouTubeVideos({
        query: body.query,
        limit: typeof body.limit === 'number' ? body.limit : undefined,
      });
      res.json(result);
    } catch (err) {
      const status = err instanceof YouTubeTranscriptError ? err.status : 500;
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'تعذر البحث على يوتيوب حالياً.';
      res.status(status).json({ ok: false, error: message });
    }
  };

  apiRouter
    .route('/youtube-search')
    .post(handleYouTubeSearch)
    .all((_req: Request, res: Response) => {
      res.status(405).json({
        ok: false,
        error: 'طريقة الطلب غير مدعومة. استخدم POST.',
      });
    });

  const handleYouTubePlaylist = async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        url?: unknown;
      };
      const result = await fetchYouTubePlaylist({ url: body.url });
      res.json(result);
    } catch (err) {
      const status = err instanceof YouTubeTranscriptError ? err.status : 500;
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'تعذر جلب دروس قائمة التشغيل من يوتيوب.';
      res.status(status).json({ ok: false, error: message });
    }
  };

  apiRouter
    .route('/youtube-playlist')
    .post(handleYouTubePlaylist)
    .all((_req: Request, res: Response) => {
      res.status(405).json({
        ok: false,
        error: 'طريقة الطلب غير مدعومة. استخدم POST.',
      });
    });

  const handleSearchImages = async (req: Request, res: Response) => {
    try {
      const queryParam =
        typeof req.query?.q === 'string'
          ? req.query.q
          : typeof req.query?.query === 'string'
            ? req.query.query
            : undefined;
      const bodyObj =
        req.body && typeof req.body === 'object'
          ? (req.body as { q?: unknown; query?: unknown })
          : {};
      const rawQuery =
        queryParam !== undefined
          ? queryParam
          : bodyObj.q !== undefined
            ? bodyObj.q
            : bodyObj.query;

      const result = await searchWikipediaImages({ query: rawQuery });
      res.json(result);
    } catch (err) {
      const status = err instanceof ImageSearchError ? err.status : 500;
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'تعذر البحث عن الصورة التوضيحية الآن.';
      res.status(status).json({ ok: false, error: message });
    }
  };

  apiRouter
    .route('/search-images')
    .get(handleSearchImages)
    .post(handleSearchImages)
    .all((_req: Request, res: Response) => {
      res.status(405).json({
        ok: false,
        error: 'طريقة الطلب غير مدعومة. استخدم GET أو POST.',
      });
    });

  apiRouter
    .route('/wiki-image')
    .get(handleSearchImages)
    .post(handleSearchImages)
    .all((_req: Request, res: Response) => {
      res.status(405).json({
        ok: false,
        error: 'طريقة الطلب غير مدعومة. استخدم GET أو POST.',
      });
    });

  // Fallback 404 JSON handler for any unmatched /api/* route
  apiRouter.use((_req: Request, res: Response) => {
    res.status(404).json({ ok: false, error: 'نقطة نهاية API غير موجودة.' });
  });

  // Always return JSON for errors inside /api/* (including malformed JSON bodies)
  apiRouter.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const statusCandidate =
      err &&
      typeof err === 'object' &&
      'status' in err &&
      typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 502;
    const status =
      statusCandidate >= 400 && statusCandidate < 600 && statusCandidate !== 500
        ? statusCandidate
        : 502;
    const message =
      err instanceof Error && err.message
        ? err.message
        : 'حدث خطأ غير متوقع في خادم الـ API.';
    const stack =
      process.env.NODE_ENV !== 'production' && err instanceof Error
        ? err.stack
        : undefined;
    if (!res.headersSent) {
      res
        .status(status)
        .setHeader('Content-Type', 'application/json; charset=utf-8')
        .json({ ok: false, error: message, details: message, stack });
    }
  });

  // Mount all /api/* handlers BEFORE Vite middleware and before any HTML fallback
  targetApp.use('/api', apiRouter);

  targetApp.all('/api/*', (_req: Request, res: Response) => {
    res
      .status(404)
      .setHeader('Content-Type', 'application/json; charset=utf-8')
      .json({ ok: false, error: 'نقطة نهاية API غير موجودة.' });
  });
}

async function mountFrontendMiddleware(
  targetApp: Express,
  prodMode: boolean
): Promise<void> {
  if (!prodMode) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    targetApp.use(vite.middlewares);
    return;
  }

  const distDir = path.resolve(__dirname, 'dist');
  const indexHtmlPath = path.join(distDir, 'index.html');
  targetApp.use(express.static(distDir));
  targetApp.get('*', (req: Request, res: Response) => {
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      res
        .status(404)
        .setHeader('Content-Type', 'application/json; charset=utf-8')
        .json({ ok: false, error: 'نقطة نهاية API غير موجودة.' });
      return;
    }
    if (fs.existsSync(indexHtmlPath)) {
      res.sendFile(indexHtmlPath);
    } else {
      res.status(404).send('Build output not found. Run npm run build first.');
    }
  });
}

// Pre-configured Express app ready for Vercel Serverless Functions (api/index.ts)
export const app: Express = express();
mountApiRoutes(app);

export async function createApp(options: CreateAppOptions = {}): Promise<Express> {
  const instance = express();
  const prodMode = options.isProduction ?? isProduction;
  const includeFrontend = options.includeFrontend ?? !isRunningOnVercel;

  mountApiRoutes(instance, options);

  if (includeFrontend) {
    await mountFrontendMiddleware(instance, prodMode);
  }

  return instance;
}

async function startServer() {
  if (isRunningOnVercel) {
    return;
  }
  await mountFrontendMiddleware(app, isProduction);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

const isDirectEntry =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === __filename;

if (isDirectEntry && !isRunningOnVercel) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

export default app;


