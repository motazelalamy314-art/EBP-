import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import vercelHandler from '../api/index.ts';
import youtubeTranscriptHandler from '../api/youtube-transcript.ts';
import defaultApp, { createApp } from '../server.ts';

async function withTestServer(
  run: (baseUrl: string) => Promise<void>,
  options?: { isProduction?: boolean; includeFrontend?: boolean }
) {
  const app = await createApp({
    isProduction: options?.isProduction ?? true,
    includeFrontend: options?.includeFrontend ?? true,
    openRouterApiKey: '',
    geminiApiKey: '',
  });
  const server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  try {
    const { port } = server.address() as AddressInfo;
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('All /api/* routes return application/json before HTML fallback and unknown /api/* paths return 404 JSON', async () => {
  await withTestServer(async (baseUrl) => {
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.match(health.headers.get('content-type') || '', /application\/json/i);
    const healthJson = (await health.json()) as { ok?: boolean };
    assert.equal(healthJson.ok, true);

    const statusResp = await fetch(`${baseUrl}/api/ai/status`);
    assert.equal(statusResp.status, 200);
    assert.match(statusResp.headers.get('content-type') || '', /application\/json/i);

    const postTest = await fetch(`${baseUrl}/api/ai/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'openrouter/free' }),
    });
    assert.equal(postTest.status, 503);
    assert.match(postTest.headers.get('content-type') || '', /application\/json/i);
    const postTestJson = (await postTest.json()) as { ok?: boolean; error?: string };
    assert.equal(postTestJson.ok, false);
    assert.ok(postTestJson.error?.includes('OPENROUTER_API_KEY'));

    const getTest = await fetch(`${baseUrl}/api/ai/test`);
    assert.equal(getTest.status, 503);
    assert.match(getTest.headers.get('content-type') || '', /application\/json/i);
    const getTestJson = (await getTest.json()) as { ok?: boolean };
    assert.equal(getTestJson.ok, false);

    const chatAlias = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'أهلاً' }] }),
    });
    assert.equal(chatAlias.status, 503);
    assert.match(chatAlias.headers.get('content-type') || '', /application\/json/i);

    const aiChat = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'أهلاً' }] }),
    });
    assert.equal(aiChat.status, 503);
    assert.match(aiChat.headers.get('content-type') || '', /application\/json/i);

    const scrapeBad = await fetch(`${baseUrl}/api/scrape-source`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }),
    });
    assert.equal(scrapeBad.status, 400);
    assert.match(scrapeBad.headers.get('content-type') || '', /application\/json/i);

    const ytBadUrl = await fetch(`${baseUrl}/api/youtube-transcript`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://moe.gov.eg/ar/lesson' }),
    });
    assert.equal(ytBadUrl.status, 400);
    assert.match(ytBadUrl.headers.get('content-type') || '', /application\/json/i);
    const ytBadUrlJson = (await ytBadUrl.json()) as {
      ok?: boolean;
      error?: string;
      details?: string;
    };
    assert.equal(ytBadUrlJson.ok, false);
    assert.ok(ytBadUrlJson.details && ytBadUrlJson.details === ytBadUrlJson.error);

    const ytMissingKey = await fetch(`${baseUrl}/api/youtube-transcript`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://youtu.be/M7lc1UVf-VE' }),
    });
    assert.notEqual(ytMissingKey.status, 402);
    assert.match(ytMissingKey.headers.get('content-type') || '', /application\/json/i);
    if (ytMissingKey.status !== 200) {
      assert.equal(ytMissingKey.status, 503);
      const ytMissingKeyJson = (await ytMissingKey.json()) as {
        ok?: boolean;
        error?: string;
        details?: string;
      };
      assert.equal(ytMissingKeyJson.ok, false);
      assert.ok(ytMissingKeyJson.error?.includes('GEMINI_API_KEY'));
      assert.ok(ytMissingKeyJson.details?.includes('GEMINI_API_KEY'));
    }

    const ytWrongMethod = await fetch(`${baseUrl}/api/youtube-transcript`);
    assert.equal(ytWrongMethod.status, 405);
    assert.match(ytWrongMethod.headers.get('content-type') || '', /application\/json/i);

    const malformedJson = await fetch(`${baseUrl}/api/ai/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(malformedJson.status, 400);
    assert.match(malformedJson.headers.get('content-type') || '', /application\/json/i);
    const malformedBody = (await malformedJson.json()) as { ok?: boolean; error?: string };
    assert.equal(malformedBody.ok, false);

    const imgSearchMissingQ = await fetch(`${baseUrl}/api/search-images`);
    assert.equal(imgSearchMissingQ.status, 400);
    assert.match(imgSearchMissingQ.headers.get('content-type') || '', /application\/json/i);
    const imgSearchMissingQJson = (await imgSearchMissingQ.json()) as { ok?: boolean };
    assert.equal(imgSearchMissingQJson.ok, false);

    const imgSearchBadMethod = await fetch(`${baseUrl}/api/search-images`, {
      method: 'DELETE',
    });
    assert.equal(imgSearchBadMethod.status, 405);
    assert.match(imgSearchBadMethod.headers.get('content-type') || '', /application\/json/i);

    const wikiImageMissingQ = await fetch(`${baseUrl}/api/wiki-image`);
    assert.equal(wikiImageMissingQ.status, 400);
    assert.match(wikiImageMissingQ.headers.get('content-type') || '', /application\/json/i);
    const wikiImageMissingQJson = (await wikiImageMissingQ.json()) as { ok?: boolean };
    assert.equal(wikiImageMissingQJson.ok, false);

    const unknownGet = await fetch(`${baseUrl}/api/unknown-endpoint`);
    assert.equal(unknownGet.status, 404);
    assert.match(unknownGet.headers.get('content-type') || '', /application\/json/i);
    const unknownGetJson = (await unknownGet.json()) as { ok?: boolean };
    assert.equal(unknownGetJson.ok, false);

    const unknownPost = await fetch(`${baseUrl}/api/unknown/nested/path`, {
      method: 'POST',
    });
    assert.equal(unknownPost.status, 404);
    assert.match(unknownPost.headers.get('content-type') || '', /application\/json/i);
  });
});

test('Vercel handler api/index.ts forwards requests to default exported Express app and returns JSON', async () => {
  assert.equal(typeof defaultApp, 'function');
  assert.equal(typeof vercelHandler, 'function');

  const server = http.createServer((req, res) => {
    vercelHandler(req, res);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  try {
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.match(health.headers.get('content-type') || '', /application\/json/i);

    const unknown = await fetch(`${baseUrl}/api/non-existent`);
    assert.equal(unknown.status, 404);
    assert.match(unknown.headers.get('content-type') || '', /application\/json/i);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Dedicated Vercel serverless handler api/youtube-transcript.ts never crashes and always returns structured JSON', async () => {
  const server = http.createServer((req, res) => {
    void youtubeTranscriptHandler(req, res);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  try {
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    const wrongMethod = await fetch(baseUrl, { method: 'GET' });
    assert.equal(wrongMethod.status, 405);
    assert.match(wrongMethod.headers.get('content-type') || '', /application\/json/i);

    const invalidJson = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not-json',
    });
    assert.equal(invalidJson.status, 400);
    assert.match(invalidJson.headers.get('content-type') || '', /application\/json/i);

    const badUrl = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/not-youtube' }),
    });
    assert.equal(badUrl.status, 400);
    const badJson = (await badUrl.json()) as { ok?: boolean; error?: string };
    assert.equal(badJson.ok, false);
    assert.ok(badJson.error);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});


