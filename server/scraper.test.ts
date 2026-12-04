import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ScrapeError,
  cleanJinaReaderOutput,
  extractTitleAndTextFromHtml,
  isPrivateOrReservedIp,
  isYouTubeUrl,
  scrapeExternalSource,
  validateScrapeTargetUrl,
} from './scraper.ts';

test('isYouTubeUrl accurately distinguishes YouTube URLs from external educational sites', () => {
  assert.equal(isYouTubeUrl('https://www.youtube.com/watch?v=abc123'), true);
  assert.equal(isYouTubeUrl('https://youtu.be/abc123'), true);
  assert.equal(isYouTubeUrl('https://m.youtube.com/shorts/xyz'), true);
  assert.equal(isYouTubeUrl('https://moe.gov.eg/ar/curriculum'), false);
  assert.equal(isYouTubeUrl('https://example.com/articles/physics-101'), false);
});

test('validateScrapeTargetUrl enforces http/https, rejects YouTube, and blocks SSRF targets', () => {
  assert.equal(
    validateScrapeTargetUrl('  https://moe.gov.eg/ar/elearning  '),
    'https://moe.gov.eg/ar/elearning'
  );

  assert.throws(
    () => validateScrapeTargetUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    (err) => err instanceof ScrapeError && err.status === 400
  );
  assert.throws(
    () => validateScrapeTargetUrl('http://localhost:3000/secret'),
    (err) => err instanceof ScrapeError && err.status === 400
  );
  assert.throws(
    () => validateScrapeTargetUrl('http://127.0.0.1/admin'),
    (err) => err instanceof ScrapeError && err.status === 400
  );
  assert.throws(
    () => validateScrapeTargetUrl('http://169.254.169.254/latest/meta-data/'),
    (err) => err instanceof ScrapeError && err.status === 400
  );
  assert.throws(
    () => validateScrapeTargetUrl('ftp://moe.gov.eg/file.pdf'),
    (err) => err instanceof ScrapeError && err.status === 400
  );

  assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
});

test('cleanJinaReaderOutput strips Jina metadata headers and extracts Title and content', () => {
  const jinaPayload = [
    'Title: بوابة التعليم الإلكتروني - وزارة التربية والتعليم',
    'URL Source: https://moe.gov.eg/elearning',
    'Published Time: 2026-10-01',
    'Markdown Content:',
    '# الفصل الدراسي الأول',
    'شرح الدرس الأول في الفيزياء للصف الأول الثانوي.',
  ].join('\n');

  const parsed = cleanJinaReaderOutput(jinaPayload, 'https://moe.gov.eg/elearning');
  assert.equal(parsed.title, 'بوابة التعليم الإلكتروني - وزارة التربية والتعليم');
  assert.ok(parsed.content.includes('الفصل الدراسي الأول'));
  assert.equal(parsed.content.includes('URL Source:'), false);
});

test('extractTitleAndTextFromHtml strips scripts/styles and extracts clean Arabic and English text', () => {
  const html = `<!DOCTYPE html>
  <html lang="ar">
  <head>
    <title>وزارة التربية والتعليم &amp; التعليم الفني</title>
    <style>body { color: red; }</style>
    <script>console.log("secret");</script>
  </head>
  <body>
    <noscript>Enable JS</noscript>
    <h1>الوحدة الأولى: الكميات الفيزيائية</h1>
    <p>تُقاس الكتلة بوحدة الكيلوجرام (kg)&nbsp;والتسارع بوحدة m/s^2.</p>
  </body>
  </html>`;

  const extracted = extractTitleAndTextFromHtml(html, 'https://moe.gov.eg/physics');
  assert.equal(extracted.title, 'وزارة التربية والتعليم & التعليم الفني');
  assert.ok(extracted.content.includes('الوحدة الأولى: الكميات الفيزيائية'));
  assert.ok(extracted.content.includes('تُقاس الكتلة بوحدة الكيلوجرام (kg) والتسارع'));
  assert.equal(extracted.content.includes('console.log'), false);
  assert.equal(extracted.content.includes('color: red'), false);
});

test('scrapeExternalSource uses Jina Reader first and sends Accept and X-Retain-Images headers', async () => {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const reqUrl = String(input);
    const headers = Object.fromEntries(
      new Headers(init?.headers as HeadersInit).entries()
    );
    calls.push({ url: reqUrl, headers });
    return new Response(
      'Title: منصة التعليم\nURL Source: https://moe.gov.eg/lesson\nMarkdown Content:\n# الدرس الأول\nمحتوى تعليمي موثق للصف الأول الثانوي في الفيزياء والكيمياء.',
      { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
    );
  };

  const result = await scrapeExternalSource({
    url: 'https://moe.gov.eg/lesson',
    fetchFn: fakeFetch,
    lookupFn: async () => [{ address: '41.33.10.10', family: 4 }],
  });

  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    `https://r.jina.ai/${encodeURIComponent('https://moe.gov.eg/lesson')}`
  );
  assert.equal(calls[0].headers['accept'], 'text/plain');
  assert.equal(calls[0].headers['x-retain-images'], 'none');
  assert.equal(result.sourceType, 'web_article');
  assert.equal(result.title, 'منصة التعليم');
  assert.ok(result.content.includes('محتوى تعليمي موثق'));
});

test('scrapeExternalSource falls back to direct browser fetch when Jina Reader is blocked', async () => {
  const calls: Array<{ url: string; userAgent?: string }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const reqUrl = String(input);
    const headers = new Headers(init?.headers as HeadersInit);
    calls.push({ url: reqUrl, userAgent: headers.get('user-agent') || undefined });

    if (reqUrl.startsWith('https://r.jina.ai/')) {
      return new Response('403 Forbidden by WAF', { status: 403 });
    }

    return new Response(
      '<html><head><title>بوابة الوزارة التعليمية</title></head><body><script>evil()</script><article><h2>الدرس الثاني: الحركة</h2><p>تتغير سرعة الجسم بمرور الزمن في الحركة المعجلة للصف الأول الثانوي.</p></article></body></html>',
      { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  };

  const result = await scrapeExternalSource({
    url: 'https://moe.gov.eg/ar/physics',
    fetchFn: fakeFetch,
    lookupFn: async () => [{ address: '41.33.10.10', family: 4 }],
  });

  assert.equal(calls.length, 2);
  assert.ok(calls[0].url.startsWith('https://r.jina.ai/'));
  assert.equal(calls[1].url, 'https://moe.gov.eg/ar/physics');
  assert.ok(calls[1].userAgent && calls[1].userAgent.includes('Mozilla/5.0'));
  assert.equal(result.sourceType, 'web_article');
  assert.equal(result.title, 'بوابة الوزارة التعليمية');
  assert.ok(result.content.includes('الدرس الثاني: الحركة'));
  assert.equal(result.content.includes('evil()'), false);
});
