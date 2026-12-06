import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ImageSearchError,
  WIKIPEDIA_USER_AGENT,
  buildWikipediaImageSearchUrl,
  normalizeImageSearchQuery,
  searchWikipediaImages,
  selectLeadWikipediaImage,
} from './images.ts';

test('normalizeImageSearchQuery rejects empty inputs and trims control chars', () => {
  assert.throws(() => normalizeImageSearchQuery(''), ImageSearchError);
  assert.throws(() => normalizeImageSearchQuery(undefined), ImageSearchError);
  assert.equal(normalizeImageSearchQuery('  Caridea\t\nshrimp  '), 'Caridea shrimp');
});

test('buildWikipediaImageSearchUrl queries English Wikipedia pageimages only and returns lead thumbnail sorted by index', async () => {
  const expectedUrl = buildWikipediaImageSearchUrl('Averroes');
  assert.ok(expectedUrl.includes('en.wikipedia.org/w/api.php'));
  assert.ok(expectedUrl.includes('gsrnamespace=0'));
  assert.ok(expectedUrl.includes('gsrlimit=5'));
  assert.ok(expectedUrl.includes('prop=pageimages'));
  assert.ok(expectedUrl.includes('piprop=thumbnail'));
  assert.ok(expectedUrl.includes('pithumbsize=640'));
  assert.equal(expectedUrl.includes('commons.wikimedia.org'), false);
  assert.equal(expectedUrl.includes('filetype%3Abitmap'), false);

  let capturedUrl = '';
  let capturedUserAgent = '';

  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    const headers = init?.headers as Record<string, string>;
    capturedUserAgent = headers['User-Agent'];
    return new Response(
      JSON.stringify({
        query: {
          pages: {
            '999': {
              pageid: 999,
              ns: 0,
              index: 2,
              title: 'Averroes in art',
              thumbnail: {
                source: 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/bb/Secondary_Averroes.jpg/640px-Secondary_Averroes.jpg',
                width: 640,
                height: 480,
              },
            },
            '111': {
              pageid: 111,
              ns: 0,
              index: 1,
              title: 'Averroes',
              thumbnail: {
                source: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/Averroes_portrait.jpg/640px-Averroes_portrait.jpg',
                width: 640,
                height: 800,
              },
            },
          },
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const result = await searchWikipediaImages({
    query: 'Averroes',
    fetchFn: mockFetch,
  });

  assert.equal(capturedUrl, expectedUrl);
  assert.equal(capturedUserAgent, WIKIPEDIA_USER_AGENT);
  assert.equal(result.ok, true);
  assert.equal(
    result.url,
    'https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/Averroes_portrait.jpg/640px-Averroes_portrait.jpg'
  );
  assert.equal(result.thumburl, result.url);
  assert.equal(result.imageUrl, result.url);
  assert.equal(result.title, 'Averroes');
  assert.equal(result.sourceUrl, 'https://en.wikipedia.org/wiki/Averroes');
});

test('selectLeadWikipediaImage filters untrusted hosts and returns { url: null } with no Wikimedia Commons fallback when no lead image matches', async () => {
  const picked = selectLeadWikipediaImage({
    '1': {
      index: 1,
      title: 'Untrusted Page',
      thumbnail: { source: 'https://evil.example.com/bad.jpg' },
    },
    '2': {
      index: 2,
      title: 'No Image Article',
    },
    '3': {
      index: 3,
      title: 'Caridea',
      thumbnail: {
        source:
          'https://upload.wikimedia.org/wikipedia/commons/thumb/1/11/Caridea_shrimp.jpg/640px-Caridea_shrimp.jpg',
      },
    },
  });
  assert.equal(
    picked?.url,
    'https://upload.wikimedia.org/wikipedia/commons/thumb/1/11/Caridea_shrimp.jpg/640px-Caridea_shrimp.jpg'
  );

  let fetchCallCount = 0;
  const emptyFetch = (async () => {
    fetchCallCount += 1;
    return new Response(
      JSON.stringify({
        query: {
          pages: {
            '50': {
              pageid: 50,
              index: 1,
              title: 'Abstract Philosophy',
            },
          },
        },
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }) as typeof fetch;

  const emptyRes = await searchWikipediaImages({
    query: 'Muslim scholars studying books',
    fetchFn: emptyFetch,
  });
  assert.equal(fetchCallCount, 1);
  assert.equal(emptyRes.ok, true);
  assert.equal(emptyRes.url, null);
  assert.equal(emptyRes.thumburl, null);
  assert.equal(emptyRes.imageUrl, null);
});
