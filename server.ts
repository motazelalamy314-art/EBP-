import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import {
  OPENROUTER_DEFAULT_MODELS,
  OPENROUTER_ENDPOINT,
  OPENROUTER_PROVIDER_ORDER,
  OpenRouterError,
  callOpenRouterChat,
  validateChatMessages,
} from './server/openrouter.ts';
import { ScrapeError, scrapeExternalSource } from './server/scraper.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      endpoint: OPENROUTER_ENDPOINT,
      configured: Boolean((process.env.OPENROUTER_API_KEY || '').trim()),
      models: [...OPENROUTER_DEFAULT_MODELS],
      providerOrder: [...OPENROUTER_PROVIDER_ORDER],
    });
  });

  app.get('/api/ai/status', (_req: Request, res: Response) => {
    res.json({
      configured: Boolean((process.env.OPENROUTER_API_KEY || '').trim()),
      endpoint: OPENROUTER_ENDPOINT,
      models: [...OPENROUTER_DEFAULT_MODELS],
      providerOrder: [...OPENROUTER_PROVIDER_ORDER],
    });
  });

  app.post('/api/ai/test', async (req: Request, res: Response) => {
    const started = Date.now();
    try {
      const requestedModel =
        req.body && typeof req.body === 'object' && typeof req.body.model === 'string'
          ? req.body.model
          : undefined;

      const result = await callOpenRouterChat({
        apiKey: process.env.OPENROUTER_API_KEY,
        model: requestedModel,
        appUrl: process.env.APP_URL,
        messages: [
          {
            role: 'system',
            content: 'أجب بعبارة قصيرة باللغة العربية فقط: تم الاتصال بنجاح.',
          },
          {
            role: 'user',
            content: 'اختبار اتصال الخادم',
          },
        ],
        temperature: 0.3,
        top_p: 0.85,
      });

      res.json({
        ok: true,
        model: result.model,
        provider: result.provider,
        latencyMs: Date.now() - started,
        message: `تم الاتصال بنجاح عبر OpenRouter (${result.model}${
          result.provider ? ` / ${result.provider}` : ''
        }) في ${Date.now() - started}ms`,
      });
    } catch (err) {
      const status = err instanceof OpenRouterError ? err.status : 500;
      const message =
        err instanceof Error ? err.message : 'فشل الاتصال بخادم OpenRouter.';
      res.status(status).json({ ok: false, error: message });
    }
  });

  app.post('/api/ai/chat', async (req: Request, res: Response) => {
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
        apiKey: process.env.OPENROUTER_API_KEY,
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
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/scrape-source', async (req: Request, res: Response) => {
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
      res.status(status).json({ error: message });
    }
  });

  if (!isProduction) {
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
    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(indexHtmlPath)) {
        res.sendFile(indexHtmlPath);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
