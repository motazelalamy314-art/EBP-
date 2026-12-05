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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

export interface CreateAppOptions {
  isProduction?: boolean;
  includeFrontend?: boolean;
  openRouterApiKey?: string;
}

export async function createApp(options: CreateAppOptions = {}): Promise<Express> {
  const app = express();
  const prodMode = options.isProduction ?? isProduction;
  const includeFrontend = options.includeFrontend ?? true;
  const resolveApiKey = () =>
    options.openRouterApiKey !== undefined
      ? options.openRouterApiKey
      : process.env.OPENROUTER_API_KEY;

  app.disable('x-powered-by');

  const apiRouter = express.Router();

  // Ensure every /api/* response always carries Content-Type: application/json
  apiRouter.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    next();
  });

  apiRouter.use(express.json({ limit: '25mb' }));

  apiRouter.get('/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      endpoint: OPENROUTER_ENDPOINT,
      configured: Boolean((resolveApiKey() || '').trim()),
      models: [...OPENROUTER_DEFAULT_MODELS],
      providerOrder: [...OPENROUTER_PROVIDER_ORDER],
    });
  });

  apiRouter.get('/ai/status', (_req: Request, res: Response) => {
    res.json({
      configured: Boolean((resolveApiKey() || '').trim()),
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

      const result = await testOpenRouterConnection({
        apiKey: resolveApiKey(),
        model: requestedModel,
        appUrl: process.env.APP_URL,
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
        jsonMode?: unknown;
        enableWebsiteControl?: unknown;
      };

      const messages = validateChatMessages(body.messages);
      const model = typeof body.model === 'string' ? body.model : undefined;
      const temperature =
        typeof body.temperature === 'number' ? body.temperature : 0.3;
      const top_p = typeof body.top_p === 'number' ? body.top_p : 0.85;
      const jsonMode = body.jsonMode === true;
      const enableWebsiteControl =
        body.enableWebsiteControl !== false && !jsonMode;

      const result = await callOpenRouterChat({
        apiKey: resolveApiKey(),
        messages,
        model,
        temperature,
        top_p,
        jsonMode,
        enableWebsiteControl,
        appUrl: process.env.APP_URL,
      });

      res.json({
        text: result.text,
        model: result.model,
        provider: result.provider,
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
        : 500;
    const status =
      statusCandidate >= 400 && statusCandidate < 600 ? statusCandidate : 500;
    const message =
      err instanceof Error && err.message
        ? err.message
        : 'حدث خطأ غير متوقع في خادم الـ API.';
    res
      .status(status)
      .setHeader('Content-Type', 'application/json; charset=utf-8')
      .json({ ok: false, error: message });
  });

  // Mount all /api/* handlers BEFORE Vite middleware and before any HTML fallback
  app.use('/api', apiRouter);

  app.all('/api/*', (_req: Request, res: Response) => {
    res
      .status(404)
      .setHeader('Content-Type', 'application/json; charset=utf-8')
      .json({ ok: false, error: 'نقطة نهاية API غير موجودة.' });
  });

  if (includeFrontend) {
    if (!prodMode) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(__dirname, 'dist');
      const indexHtmlPath = path.join(distDir, 'index.html');
      app.use(express.static(distDir));
      app.get('*', (req: Request, res: Response) => {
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
  }

  return app;
}

async function startServer() {
  const app = await createApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

const isDirectEntry =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === __filename;

if (isDirectEntry) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

