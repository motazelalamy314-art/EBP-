import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEMINI_API_BASE,
  GEMINI_VIDEO_TIMEOUT_MS,
  GEMINI_YOUTUBE_MODEL,
  YOUTUBE_EXTRACT_PROMPT,
  YOUTUBE_NO_CAPTIONS_MESSAGE,
  YouTubeTranscriptError,
  buildYoutubeChunkOffsets,
  extractYouTubeFree,
  extractYouTubePlaylistId,
  extractYouTubeTranscriptTwoTier,
  extractYouTubeVideoId,
  extractYouTubeVideoWithGemini,
  extractYouTubeWithGeminiDirect,
  fetchYouTubePlaylist,
  fetchYouTubeTranscript,
  isGeminiTokenLimitError,
  parseYouTubeJinaReaderOutput,
  parseYouTubePlaylistXmlFeed,
  parseYouTubePlaylistYtInitialData,
  parseYouTubeSearchYtInitialData,
  parseYouTubeTranscriptPayload,
  searchYouTubeVideos,
  selectBestCaptionTrack,
  validateCaptionTrackUrl,
} from './youtube.ts';

test('extractYouTubeVideoId supports standard, short, shorts, live, and embed URLs while rejecting non-YouTube domains', () => {
  assert.deepEqual(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), {
    videoId: 'dQw4w9WgXcQ',
    canonicalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  });
  assert.equal(extractYouTubeVideoId('https://youtu.be/abcDEF12345').videoId, 'abcDEF12345');
  assert.equal(
    extractYouTubeVideoId('https://m.youtube.com/shorts/xyz12345678?feature=share').videoId,
    'xyz12345678'
  );
  assert.equal(
    extractYouTubeVideoId('https://www.youtube.com/live/LiveId12345').videoId,
    'LiveId12345'
  );
  assert.equal(
    extractYouTubeVideoId('https://www.youtube-nocookie.com/embed/EmbId123456').videoId,
    'EmbId123456'
  );

  assert.throws(
    () => extractYouTubeVideoId('https://moe.gov.eg/watch?v=dQw4w9WgXcQ'),
    YouTubeTranscriptError
  );
  assert.throws(
    () => extractYouTubeVideoId('http://127.0.0.1/watch?v=dQw4w9WgXcQ'),
    YouTubeTranscriptError
  );
});

test('selectBestCaptionTrack prioritizes Arabic manual, then auto Arabic (a.ar), then English', () => {
  const withAll = selectBestCaptionTrack([
    { baseUrl: 'https://www.youtube.com/api/timedtext?lang=en', languageCode: 'en', vssId: '.en' },
    { baseUrl: 'https://www.youtube.com/api/timedtext?lang=ar&kind=asr', languageCode: 'ar', kind: 'asr', vssId: 'a.ar' },
    { baseUrl: 'https://www.youtube.com/api/timedtext?lang=ar', languageCode: 'ar', vssId: '.ar' },
  ]);
  assert.equal(withAll?.vssId, '.ar');

  const withAutoArAndEn = selectBestCaptionTrack([
    { baseUrl: 'https://www.youtube.com/api/timedtext?lang=en', languageCode: 'en', vssId: '.en' },
    { baseUrl: 'https://www.youtube.com/api/timedtext?lang=ar&kind=asr', languageCode: 'ar', kind: 'asr', vssId: 'a.ar' },
  ]);
  assert.equal(withAutoArAndEn?.vssId, 'a.ar');

  const withOnlyEn = selectBestCaptionTrack([
    { baseUrl: 'https://www.youtube.com/api/timedtext?lang=fr', languageCode: 'fr', vssId: '.fr' },
    { baseUrl: 'https://www.youtube.com/api/timedtext?lang=en', languageCode: 'en', vssId: '.en' },
  ]);
  assert.equal(withOnlyEn?.languageCode, 'en');
});

test('parseYouTubeTranscriptPayload parses XML and JSON3 captions and decodes HTML entities', () => {
  const xml = `<?xml version="1.0" encoding="utf-8" ?><transcript><text start="0" dur="3">أهلاً بكم في درس &amp;quot;التمثيل الضوئي&amp;quot;</text><text start="3" dur="4">تحدث العملية داخل البلاستيدات الخضراء.</text></transcript>`;
  const parsedXml = parseYouTubeTranscriptPayload(xml);
  assert.ok(parsedXml.includes('أهلاً بكم في درس "التمثيل الضوئي"'));
  assert.ok(parsedXml.includes('تحدث العملية داخل البلاستيدات الخضراء.'));

  const json3 = JSON.stringify({
    events: [
      { segs: [{ utf8: 'الدرس الأول: ' }, { utf8: 'الأعداد المركبة' }] },
      { segs: [{ utf8: 'تخيل معي أن ت تربيع تساوي سالب واحد.' }] },
    ],
  });
  const parsedJson = parseYouTubeTranscriptPayload(json3);
  assert.ok(parsedJson.includes('الدرس الأول: الأعداد المركبة'));
  assert.ok(parsedJson.includes('تخيل معي أن ت تربيع تساوي سالب واحد.'));
});

test('validateCaptionTrackUrl blocks untrusted domains', () => {
  assert.throws(
    () => validateCaptionTrackUrl('https://127.0.0.1/api/timedtext'),
    YouTubeTranscriptError
  );
  assert.throws(
    () => validateCaptionTrackUrl('http://www.youtube.com/api/timedtext'),
    YouTubeTranscriptError
  );
  assert.ok(
    validateCaptionTrackUrl('https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=ar').startsWith(
      'https://www.youtube.com/'
    )
  );
});

test('fetchYouTubeTranscript extracts title, description, and Arabic transcript from ytInitialPlayerResponse', async () => {
  const playerResponse = {
    videoDetails: {
      title: 'شرح التمثيل الضوئي للصف الأول الثانوي',
      shortDescription: 'ملخص شامل لمعادلة البناء الضوئي والتفاعلات الضوئية واللاضوئية.',
    },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [
          {
            baseUrl: 'https://www.youtube.com/api/timedtext?v=EduVid12345&lang=ar',
            languageCode: 'ar',
            vssId: '.ar',
          },
        ],
      },
    },
  };

  const mockHtml = `<html><head><title>شرح التمثيل الضوئي</title></head><body><script>var ytInitialPlayerResponse = ${JSON.stringify(
    playerResponse
  )};</script></body></html>`;

  const mockFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes('/watch?')) {
      return new Response(mockHtml, { status: 200 });
    }
    if (u.includes('timedtext')) {
      return new Response(
        JSON.stringify({
          events: [
            { segs: [{ utf8: 'التمثيل الضوئي هو عملية حيوية تقوم بها النباتات الخضراء.' }] },
            { segs: [{ utf8: 'يتم امتصاص الضوء بواسطة صبغة الكلوروفيل داخل البلاستيدات.' }] },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const result = await fetchYouTubeTranscript({
    url: 'https://www.youtube.com/watch?v=EduVid12345',
    fetchFn: mockFetch,
  });

  assert.equal(result.sourceType, 'youtube');
  assert.equal(result.title, 'شرح التمثيل الضوئي للصف الأول الثانوي');
  assert.equal(result.url, 'https://www.youtube.com/watch?v=EduVid12345');
  assert.ok(result.content.includes('شرح التمثيل الضوئي للصف الأول الثانوي'));
  assert.ok(result.content.includes('معادلة البناء الضوئي'));
  assert.ok(result.content.includes('صبغة الكلوروفيل'));
});

test('fetchYouTubeTranscript throws Egyptian Arabic captions-disabled warning when video has no captions', async () => {
  const playerResponse = {
    videoDetails: {
      title: 'فيديو بدون ترجمة',
      shortDescription: 'وصف مختصر',
    },
  };

  const mockFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes('/watch?')) {
      return new Response(
        `<html><body><script>var ytInitialPlayerResponse = ${JSON.stringify(
          playerResponse
        )};</script></body></html>`,
        { status: 200 }
      );
    }
    return new Response('', { status: 200 });
  }) as typeof fetch;

  await assert.rejects(
    () =>
      fetchYouTubeTranscript({
        url: 'https://youtu.be/NoCap123456',
        fetchFn: mockFetch,
      }),
    (err: unknown) =>
      err instanceof YouTubeTranscriptError &&
      err.status === 422 &&
      err.captionsDisabled === true &&
      err.message === YOUTUBE_NO_CAPTIONS_MESSAGE
  );
});

test('fetchYouTubeTranscript tries direct Innertube Android player even without watch HTML API key and supports Jina Reader fallback', async () => {
  // Case 1: Direct Innertube Android player succeeds when /watch returns 401
  const innertubeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.includes('/watch?')) {
      return new Response('', { status: 401 });
    }
    if (u === 'https://www.youtube.com/youtubei/v1/player') {
      const body = JSON.parse(String(init?.body)) as {
        context?: { client?: { clientName?: string } };
      };
      assert.equal(body.context?.client?.clientName, 'ANDROID');
      return new Response(
        JSON.stringify({
          videoDetails: {
            title: 'درس المصفوفات - الجبر',
            shortDescription: 'شرح جمع وضرب المصفوفات للصف الأول الثانوي.',
          },
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: [
                {
                  baseUrl: 'https://www.youtube.com/api/timedtext?v=MatVid12345&lang=ar',
                  languageCode: 'ar',
                  vssId: '.ar',
                },
              ],
            },
          },
        }),
        { status: 200 }
      );
    }
    if (u.includes('timedtext')) {
      return new Response(
        JSON.stringify({
          events: [
            { segs: [{ utf8: 'المصفوفة هي ترتيب للأعداد في صفوف وأعمدة.' }] },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const innertubeRes = await fetchYouTubeTranscript({
    url: 'https://www.youtube.com/watch?v=MatVid12345',
    fetchFn: innertubeFetch,
  });
  assert.equal(innertubeRes.title, 'درس المصفوفات - الجبر');
  assert.ok(innertubeRes.content.includes('ترتيب للأعداد في صفوف وأعمدة'));

  // Case 2: Jina Reader ignores 401 Sign-in chrome and extracts genuine video description/transcript
  const rejectedJina = parseYouTubeJinaReaderOutput(
    'Title: Demo\nWarning: Target URL returned error 401: Unauthorized\nMarkdown Content:\nBack\nSign in'
  );
  assert.equal(rejectedJina.text, '');

  const acceptedJina = parseYouTubeJinaReaderOutput(
    [
      'Title: شرح التفاعلات الكيميائية - YouTube',
      'URL Source: https://www.youtube.com/watch?v=ChemVid1234',
      'Markdown Content:',
      'Skip navigation',
      'Sign in',
      'يتناول هذا الفيديو شرح التفاعلات الكيميائية وأنواع الروابط الأيونية والتساهمية بالتفصيل مع أمثلة تطبيقية مهمة للامتحان.',
      'كما يوضح خطوات وزن المعادلات الكيميائية بطريقة مبسطة لطلاب الصف الأول الثانوي في المنهج المصري الحديث.',
    ].join('\n')
  );
  assert.equal(acceptedJina.title, 'شرح التفاعلات الكيميائية');
  assert.ok(acceptedJina.text.includes('التفاعلات الكيميائية'));
});

test('extractYouTubeFree falls back to direct Google Gemini API with file_data.file_uri when free transcripts fail', async () => {
  let geminiEndpointCalled = '';
  let geminiHeaders: Record<string, string> = {};
  let geminiBody: Record<string, unknown> | null = null;
  let openRouterCalled = false;

  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.includes('openrouter.ai')) {
      openRouterCalled = true;
    }
    if (u.includes('/oembed')) {
      return new Response(JSON.stringify({ title: 'شرح الفيزياء - الكميات الفيزيائية' }), {
        status: 200,
      });
    }
    if (u.startsWith(GEMINI_API_BASE)) {
      geminiEndpointCalled = u;
      geminiHeaders = (init?.headers as Record<string, string>) || {};
      geminiBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '١. الكميات الفيزيائية الأساسية والمشتقة\n٢. وحدات القياس في النظام الدولي.',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 401 });
  }) as typeof fetch;

  const ytUrl = 'https://www.youtube.com/watch?v=PhysVid1234';
  const result = await extractYouTubeFree({
    url: ytUrl,
    geminiApiKey: 'AIzaTestFreeGeminiKey',
    fetchFn: mockFetch,
  });

  assert.equal(openRouterCalled, false);
  assert.equal(
    geminiEndpointCalled,
    `${GEMINI_API_BASE}/${GEMINI_YOUTUBE_MODEL}:generateContent?key=AIzaTestFreeGeminiKey`
  );
  assert.equal(geminiHeaders['User-Agent'], 'aistudio-build');
  assert.deepEqual(geminiBody, {
    contents: [
      {
        parts: [
          { fileData: { fileUri: ytUrl } },
          { text: YOUTUBE_EXTRACT_PROMPT },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.3,
      topP: 0.85,
      mediaResolution: 'MEDIA_RESOLUTION_LOW',
    },
  });
  assert.equal(result.provider, 'Google Gemini API');
  assert.equal(result.model, 'gemini-3.5-flash-lite');
  assert.equal(result.title, 'شرح الفيزياء - الكميات الفيزيائية');
  assert.ok(result.content.includes('الكميات الفيزيائية الأساسية'));

  // Direct Stage 1 pipeline goes straight to Gemini API with exact verbatim prompt (no scraping/OpenRouter)
  let directCalledWatch = false;
  let directCalledOpenRouter = false;
  let directEndpoint = '';
  let directBody: Record<string, unknown> | null = null;

  const directFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.includes('youtube.com/watch') || u.includes('youtubei') || u.includes('r.jina.ai')) {
      directCalledWatch = true;
    }
    if (u.includes('openrouter.ai')) {
      directCalledOpenRouter = true;
    }
    if (u.includes('/oembed')) {
      return new Response(JSON.stringify({ title: 'الدرس الأول - التفاضل' }), { status: 200 });
    }
    if (u.startsWith(GEMINI_API_BASE)) {
      directEndpoint = u;
      directBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: 'تفريغ كامل للدرس: القانون العام للمشتقة الأولى مع أمثلة محلولة.',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const directRes = await extractYouTubeWithGeminiDirect({
    url: ytUrl,
    geminiApiKey: 'AIzaDirectStage1Key',
    fetchFn: directFetch,
  });

  assert.equal(directCalledWatch, false);
  assert.equal(directCalledOpenRouter, false);
  assert.equal(
    directEndpoint,
    `${GEMINI_API_BASE}/gemini-3.5-flash-lite:generateContent?key=AIzaDirectStage1Key`
  );
  assert.equal(
    YOUTUBE_EXTRACT_PROMPT,
    'قم بتفريغ الكلام المنطوق والنص الظاهر على السبورة/الشاشة في الفيديو حرفياً كما ورد بالضبط بدون تلخيص أو تقسيم إلى دروس أو فروع أو إضافة أي معلومات من خارج الفيديو.'
  );
  assert.deepEqual(directBody, {
    contents: [
      {
        parts: [
          { fileData: { fileUri: ytUrl } },
          { text: YOUTUBE_EXTRACT_PROMPT },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.3,
      topP: 0.85,
      mediaResolution: 'MEDIA_RESOLUTION_LOW',
    },
  });
  assert.equal(directRes.title, 'الدرس الأول - التفاضل');
  assert.ok(directRes.content.includes('تفريغ كامل للدرس'));

  let fallbackAttempts = 0;
  const fallbackModelFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes('/oembed')) {
      return new Response('', { status: 404 });
    }
    if (u.startsWith(GEMINI_API_BASE)) {
      fallbackAttempts += 1;
      if (fallbackAttempts === 1) {
        assert.ok(u.includes('gemini-3.5-flash-lite:generateContent'));
        return new Response(
          JSON.stringify({ error: { code: 404, message: 'not available' } }),
          { status: 404 }
        );
      }
      assert.ok(u.includes('gemini-3-flash:generateContent'));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: 'تفريغ الفيديو عبر النموذج البديل بنجاح.' }],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const fallbackDirectRes = await extractYouTubeWithGeminiDirect({
    url: ytUrl,
    geminiApiKey: 'AIzaDirectFallbackKey',
    fetchFn: fallbackModelFetch,
  });
  assert.equal(fallbackAttempts, 2);
  assert.equal(fallbackDirectRes.model, 'gemini-3-flash');
  assert.ok(fallbackDirectRes.content.includes('تفريغ الفيديو عبر النموذج البديل'));

  await assert.rejects(
    () =>
      extractYouTubeVideoWithGemini({
        apiKey: '',
        youtubeUrl: ytUrl,
        fetchFn: mockFetch,
      }),
    (err: unknown) =>
      err instanceof YouTubeTranscriptError &&
      err.status === 503 &&
      err.message.includes('GEMINI_API_KEY')
  );
});

test('extractYouTubePlaylistId validates YouTube hosts and list= parameters strictly', () => {
  assert.deepEqual(
    extractYouTubePlaylistId('https://www.youtube.com/playlist?list=PLTT2xsDBuWt4'),
    {
      playlistId: 'PLTT2xsDBuWt4',
      canonicalUrl: 'https://www.youtube.com/playlist?list=PLTT2xsDBuWt4',
    }
  );
  assert.deepEqual(
    extractYouTubePlaylistId('https://www.youtube.com/watch?v=EduVid12345&list=PLmath2026'),
    {
      playlistId: 'PLmath2026',
      canonicalUrl: 'https://www.youtube.com/playlist?list=PLmath2026',
    }
  );

  assert.throws(
    () => extractYouTubePlaylistId('https://evil.com/playlist?list=PLabc123'),
    YouTubeTranscriptError
  );
  assert.throws(
    () => extractYouTubePlaylistId('https://www.youtube.com/watch?v=EduVid12345'),
    YouTubeTranscriptError
  );
});

test('searchYouTubeVideos parses top 6-8 ytInitialData videoRenderer items and sanitizes thumbnails', async () => {
  const sampleYtInitialData = {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [
              {
                itemSectionRenderer: {
                  contents: [
                    {
                      videoRenderer: {
                        videoId: 'EduMath0001',
                        title: { runs: [{ text: 'شرح الأعداد المركبة للصف الأول الثانوي' }] },
                        ownerText: { runs: [{ text: 'قناة التفوق' }] },
                        lengthText: { simpleText: '24:15' },
                        thumbnail: {
                          thumbnails: [
                            { url: 'http://insecure.example.com/bad.jpg' },
                            { url: 'https://i.ytimg.com/vi/EduMath0001/hqdefault.jpg' },
                          ],
                        },
                      },
                    },
                    {
                      videoRenderer: {
                        videoId: 'EduMath0002',
                        title: { simpleText: 'حل تمارين المعادلات التربيعية' },
                        longBylineText: { runs: [{ text: 'أستاذ رياضيات' }] },
                        thumbnailOverlays: [
                          {
                            thumbnailOverlayTimeStatusRenderer: {
                              text: { simpleText: '18:40' },
                            },
                          },
                        ],
                        thumbnail: {
                          thumbnails: [{ url: '//127.0.0.1/ssrf.jpg' }],
                        },
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    },
  };

  const directParsed = parseYouTubeSearchYtInitialData(sampleYtInitialData, 8);
  assert.equal(directParsed.length, 2);
  assert.equal(directParsed[0].title, 'شرح الأعداد المركبة للصف الأول الثانوي');
  assert.equal(directParsed[0].channelName, 'قناة التفوق');
  assert.equal(directParsed[0].duration, '24:15');
  assert.equal(directParsed[0].thumbnail, 'https://i.ytimg.com/vi/EduMath0001/hqdefault.jpg');
  assert.equal(directParsed[1].thumbnail, 'https://i.ytimg.com/vi/EduMath0002/hqdefault.jpg');

  const mockFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.startsWith('https://www.youtube.com/results?')) {
      return new Response(
        `<html><body><script>var ytInitialData = ${JSON.stringify(
          sampleYtInitialData
        )};</script></body></html>`,
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const res = await searchYouTubeVideos({
    query: 'الأعداد المركبة',
    limit: 8,
    fetchFn: mockFetch,
  });
  assert.equal(res.ok, true);
  assert.equal(res.videos.length, 2);
  assert.equal(res.videos[0].url, 'https://www.youtube.com/watch?v=EduMath0001');
});

test('fetchYouTubePlaylist uses official XML feed primary, merges >15 videos via InnerTube browse, and logs status on total failure', async () => {
  const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
  <title>سلسلة اللغة العربية أولى ثانوي</title>
  <entry>
    <yt:videoId>ArLesson001</yt:videoId>
    <title>الدرس الأول: كان وأخواتها</title>
    <author><name>أستاذ النحو</name></author>
  </entry>
  <entry>
    <yt:videoId>ArLesson002</yt:videoId>
    <title>الدرس الثاني: كاد وأخواتها</title>
    <author><name>أستاذ النحو</name></author>
  </entry>
</feed>`;

  const parsedXml = parseYouTubePlaylistXmlFeed(sampleXml);
  assert.equal(parsedXml.playlistTitle, 'سلسلة اللغة العربية أولى ثانوي');
  assert.equal(parsedXml.videos.length, 2);
  assert.equal(parsedXml.videos[0].thumbnail, 'https://i.ytimg.com/vi/ArLesson001/hqdefault.jpg');

  // Case 1: Primary XML feed succeeds without needing InnerTube browse when <=14 items
  let browseCalledOnShortXml = false;
  const xmlOnlyFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u === 'https://www.youtube.com/feeds/videos.xml?playlist_id=PLTT2xsDBuWt4') {
      return new Response(sampleXml, { status: 200 });
    }
    if (u.includes('youtubei/v1/browse')) {
      browseCalledOnShortXml = true;
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const xmlRes = await fetchYouTubePlaylist({
    url: 'https://www.youtube.com/playlist?list=PLTT2xsDBuWt4',
    fetchFn: xmlOnlyFetch,
  });
  assert.equal(browseCalledOnShortXml, false);
  assert.equal(xmlRes.ok, true);
  assert.equal(xmlRes.playlistId, 'PLTT2xsDBuWt4');
  assert.equal(xmlRes.playlistTitle, 'سلسلة اللغة العربية أولى ثانوي');
  assert.equal(xmlRes.videos.length, 2);
  assert.equal(xmlRes.videos[0].channelName, 'أستاذ النحو');
  assert.equal(xmlRes.videos[1].url, 'https://www.youtube.com/watch?v=ArLesson002');

  // Case 2: XML returns 15 videos -> InnerTube browse is called to merge >15 items & deduplicate
  const fifteenXmlEntries = Array.from({ length: 15 }, (_, idx) => {
    const id = `Vid15Item${String(idx + 1).padStart(2, '0')}`;
    return `<entry><yt:videoId>${id}</yt:videoId><title>درس رقم ${idx + 1}</title><author><name>القناة</name></author></entry>`;
  }).join('');
  const fifteenXml = `<feed><title>قائمة طويلة</title>${fifteenXmlEntries}</feed>`;

  const browse18Items = Array.from({ length: 18 }, (_, idx) => ({
    playlistVideoRenderer: {
      videoId: `Vid15Item${String(idx + 1).padStart(2, '0')}`,
      title: { runs: [{ text: `درس رقم ${idx + 1}` }] },
      shortBylineText: { runs: [{ text: 'القناة' }] },
      lengthText: { simpleText: `${10 + idx}:00` },
    },
  }));

  const mergedFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u === 'https://www.youtube.com/feeds/videos.xml?playlist_id=PLlong2026') {
      return new Response(fifteenXml, { status: 200 });
    }
    if (u === 'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false') {
      const body = JSON.parse(String(init?.body)) as {
        browseId?: string;
        context?: { client?: { clientVersion?: string } };
      };
      assert.equal(body.browseId, 'VLPLlong2026');
      assert.equal(body.context?.client?.clientVersion, '2.20261001.00.00');
      return new Response(
        JSON.stringify({
          contents: {
            twoColumnBrowseResultsRenderer: {
              tabs: [
                {
                  tabRenderer: {
                    content: {
                      sectionListRenderer: {
                        contents: [
                          {
                            itemSectionRenderer: {
                              contents: [
                                {
                                  playlistVideoListRenderer: {
                                    contents: browse18Items,
                                  },
                                },
                              ],
                            },
                          },
                        ],
                      },
                    },
                  },
                },
              ],
            },
          },
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const mergedRes = await fetchYouTubePlaylist({
    url: 'https://www.youtube.com/playlist?list=PLlong2026',
    fetchFn: mergedFetch,
  });
  assert.equal(mergedRes.videos.length, 18);
  assert.equal(mergedRes.videos[0].duration, '10:00');
  assert.equal(mergedRes.videos[17].videoId, 'Vid15Item18');

  // Case 3: Both XML feed and InnerTube browse fail -> error includes prefix + HTTP status codes
  const bothFailFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes('feeds/videos.xml')) {
      return new Response('', { status: 404 });
    }
    if (u.includes('youtubei/v1/browse')) {
      return new Response('', { status: 403 });
    }
    return new Response('', { status: 500 });
  }) as typeof fetch;

  await assert.rejects(
    () =>
      fetchYouTubePlaylist({
        url: 'https://www.youtube.com/playlist?list=PLfail123',
        fetchFn: bothFailFetch,
      }),
    (err: unknown) =>
      err instanceof YouTubeTranscriptError &&
      err.message.includes('تعذر جلب فيديوهات قائمة التشغيل') &&
      err.message.includes('404') &&
      err.message.includes('403')
  );
});
test('extractYouTubeTranscriptTwoTier prioritizes instant Tier 1 captions and falls back to Tier 2 low-res Gemini only when captions are empty', async () => {
  // Tier 1: ANDROID Innertube player with prettyPrint=false + gl=EG returns Arabic + English tracks
  let tier1GeminiCalled = false;
  const tier1Fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith(GEMINI_API_BASE)) {
      tier1GeminiCalled = true;
    }
    if (u === 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false') {
      const payload = JSON.parse(String(init?.body)) as {
        videoId?: string;
        context?: { client?: { clientName?: string; clientVersion?: string; hl?: string; gl?: string } };
      };
      assert.equal(payload.videoId, 'CapVid12345');
      assert.equal(payload.context?.client?.clientName, 'ANDROID');
      assert.equal(payload.context?.client?.clientVersion, '20.10.38');
      assert.equal(payload.context?.client?.hl, 'ar');
      assert.equal(payload.context?.client?.gl, 'EG');
      return new Response(
        JSON.stringify({
          videoDetails: {
            title: 'شرح قانون أوم - فيزياء ٣ ثانوي',
            shortDescription: 'الدرس الأول',
          },
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: [
                {
                  baseUrl: 'https://www.youtube.com/api/timedtext?v=CapVid12345&lang=en',
                  languageCode: 'en',
                  vssId: '.en',
                },
                {
                  baseUrl: 'https://www.youtube.com/api/timedtext?v=CapVid12345&lang=ar',
                  languageCode: 'ar',
                  vssId: '.ar',
                },
              ],
            },
          },
        }),
        { status: 200 }
      );
    }
    if (u.includes('lang=ar&fmt=json3')) {
      return new Response('', { status: 404 });
    }
    if (u === 'https://www.youtube.com/api/timedtext?v=CapVid12345&lang=ar') {
      return new Response(
        '<transcript><text>فرق الجهد بين طرفي &quot;موصل&quot; يتناسب طردياً مع شدة التيار المار فيه &#39;ثابت&#39;.</text></transcript>',
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const tier1Res = await extractYouTubeTranscriptTwoTier({
    url: 'https://www.youtube.com/watch?v=CapVid12345',
    geminiApiKey: 'AIzaShouldNotBeCalled',
    fetchFn: tier1Fetch,
  });
  assert.equal(tier1GeminiCalled, false);
  assert.equal(tier1Res.source, 'youtube-captions');
  assert.equal(tier1Res.languageCode, 'ar');
  assert.ok(tier1Res.transcript.includes('فرق الجهد بين طرفي "موصل"'));
  assert.ok(tier1Res.transcript.includes("'ثابت'"));

  // Tier 2: When captionTracks is empty in both Innertube & watch HTML, falls back to Gemini with MEDIA_RESOLUTION_LOW
  let tier2MediaResolution = '';
  const tier2Fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.includes('youtubei/v1/player')) {
      return new Response(JSON.stringify({ captions: { playerCaptionsTracklistRenderer: { captionTracks: [] } } }), {
        status: 200,
      });
    }
    if (u.includes('/watch?')) {
      return new Response('<html><script>var ytInitialPlayerResponse = {"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[]}}};</script></html>', {
        status: 200,
      });
    }
    if (u.includes('/oembed')) {
      return new Response(JSON.stringify({ title: 'مسائل الكيمياء العضوية' }), { status: 200 });
    }
    if (u.startsWith(GEMINI_API_BASE)) {
      const parsedBody = JSON.parse(String(init?.body)) as {
        generationConfig?: { mediaResolution?: string };
      };
      tier2MediaResolution = parsedBody?.generationConfig?.mediaResolution || '';
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: 'تفريغ كامل للمسائل المعروضة على السبورة.' }],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const tier2Res = await extractYouTubeTranscriptTwoTier({
    url: 'https://www.youtube.com/watch?v=NoCap987654',
    geminiApiKey: 'AIzaTier2GeminiKey',
    fetchFn: tier2Fetch,
  });
  assert.equal(tier2Res.source, 'gemini-video');
  assert.equal(tier2Res.model, 'gemini-3.5-flash-lite');
  assert.equal(tier2MediaResolution, 'MEDIA_RESOLUTION_LOW');
  assert.ok(tier2Res.content.includes('تفريغ كامل للمسائل'));
});

test('extractYouTubeTranscriptTwoTier Tier-1 falls back from ANDROID to watch ytInitialPlayerResponse and supports English auto-captions (Upstream B2)', async () => {
  let geminiCalled = false;
  let watchAcceptLang = '';

  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith(GEMINI_API_BASE)) {
      geminiCalled = true;
      return new Response('', { status: 500 });
    }
    if (u.includes('youtubei/v1/player')) {
      return new Response(
        JSON.stringify({
          videoDetails: {
            title: 'Upstream B2 Unit 3 Revision',
            lengthSeconds: '14400',
          },
          captions: { playerCaptionsTracklistRenderer: { captionTracks: [] } },
        }),
        { status: 200 }
      );
    }
    if (u.includes('/watch?')) {
      const headers = (init?.headers || {}) as Record<string, string>;
      watchAcceptLang = headers['Accept-Language'] || '';
      const playerJson = JSON.stringify({
        videoDetails: {
          title: 'Upstream B2 Complete Marathon Revision',
          lengthSeconds: '14400',
        },
        captions: {
          playerCaptionsTracklistRenderer: {
            captionTracks: [
              {
                baseUrl: 'https://www.youtube.com/api/timedtext?v=UpB2Rev1234&lang=en&kind=asr',
                languageCode: 'en',
                kind: 'asr',
                vssId: 'a.en',
              },
            ],
          },
        },
      });
      return new Response(
        `<html><script>var ytInitialPlayerResponse = ${playerJson};</script></html>`,
        { status: 200 }
      );
    }
    if (u.includes('timedtext?v=UpB2Rev1234&lang=en&kind=asr&fmt=json3')) {
      return new Response(
        JSON.stringify({
          events: [
            { segs: [{ utf8: 'Welcome to Upstream B2 complete revision covering vocabulary and grammar.' }] },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const res = await extractYouTubeTranscriptTwoTier({
    url: 'https://www.youtube.com/watch?v=UpB2Rev1234',
    geminiApiKey: 'AIzaShouldNotCall',
    fetchFn: mockFetch,
  });

  assert.equal(geminiCalled, false);
  assert.equal(watchAcceptLang, 'ar,en;q=0.9');
  assert.equal(res.source, 'youtube-captions');
  assert.equal(res.languageCode, 'en');
  assert.equal(res.lengthSeconds, 14400);
  assert.ok(res.transcript.includes('Upstream B2 complete revision'));
});

test('buildYoutubeChunkOffsets & Gemini 25-minute (1500s) videoMetadata chunking handles 4+ hour videos, 65s backoff, and 400/429 fallback cleanly', async () => {
  const chunks4h = buildYoutubeChunkOffsets(14400);
  assert.equal(chunks4h.length, 10);
  assert.deepEqual(chunks4h[0], { chunkIndex: 1, startSec: 0, endSec: 1500 });
  assert.deepEqual(chunks4h[1], { chunkIndex: 2, startSec: 1500, endSec: 3000 });
  assert.deepEqual(chunks4h[9], { chunkIndex: 10, startSec: 13500, endSec: 14400 });
  assert.equal(buildYoutubeChunkOffsets(25000).length, 12);
  assert.equal(buildYoutubeChunkOffsets(undefined).length, 12);

  assert.equal(
    isGeminiTokenLimitError(
      new YouTubeTranscriptError(
        400,
        'Gemini API (400): The input token count exceeds the maximum number of tokens allowed (1048576).'
      )
    ),
    true
  );
  assert.equal(
    isGeminiTokenLimitError(
      new YouTubeTranscriptError(
        429,
        'Gemini API (429): Quota exceeded for quota metric generate_content_free_tier_input_token_count, limit: 250000'
      )
    ),
    true
  );

  // Case A: Proactive 4-hour (14400s) chunking when lengthSeconds > 1800 and no captions exist
  const chunkRequests: Array<{ startOffset?: string; endOffset?: string; fileUri?: string }> = [];
  const recordedSleeps: number[] = [];
  const proactiveFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.includes('youtubei/v1/player')) {
      return new Response(
        JSON.stringify({
          videoDetails: {
            title: 'مراجعة ليلة الامتحان - 4 ساعات كاملة',
            lengthSeconds: '14400',
          },
          captions: { playerCaptionsTracklistRenderer: { captionTracks: [] } },
        }),
        { status: 200 }
      );
    }
    if (u.includes('/watch?')) {
      return new Response('<html><script>var ytInitialPlayerResponse = {};</script></html>', {
        status: 200,
      });
    }
    if (u.startsWith(GEMINI_API_BASE)) {
      const body = JSON.parse(String(init?.body)) as {
        contents?: Array<{
          parts?: Array<{
            fileData?: { fileUri?: string };
            videoMetadata?: { startOffset?: string; endOffset?: string };
          }>;
        }>;
        generationConfig?: { mediaResolution?: string };
      };
      assert.equal(body.generationConfig?.mediaResolution, 'MEDIA_RESOLUTION_LOW');
      const part0 = body.contents?.[0]?.parts?.[0];
      chunkRequests.push({
        fileUri: part0?.fileData?.fileUri,
        startOffset: part0?.videoMetadata?.startOffset,
        endOffset: part0?.videoMetadata?.endOffset,
      });
      const idx = chunkRequests.length;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: `محتوى الجزء رقم ${idx} بالتفصيل الكامل.` }],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const res4h = await extractYouTubeTranscriptTwoTier({
    url: 'https://www.youtube.com/watch?v=LongVid1234',
    geminiApiKey: 'AIzaLong4HoursKey',
    supadataApiKey: '',
    socialfetchApiKey: '',
    fetchFn: proactiveFetch,
    sleepFn: async (ms) => {
      recordedSleeps.push(ms);
    },
  });

  assert.equal(chunkRequests.length, 10);
  assert.deepEqual(chunkRequests[0], {
    fileUri: 'https://www.youtube.com/watch?v=LongVid1234',
    startOffset: '0s',
    endOffset: '1500s',
  });
  assert.deepEqual(chunkRequests[9], {
    fileUri: 'https://www.youtube.com/watch?v=LongVid1234',
    startOffset: '13500s',
    endOffset: '14400s',
  });
  assert.deepEqual(recordedSleeps, Array(9).fill(65_000));
  assert.equal(res4h.chunksCount, 10);
  assert.equal(res4h.lengthSeconds, 14400);
  assert.ok(res4h.content.includes('[الجزء 1]'));
  assert.ok(res4h.content.includes('[الجزء 10]'));

  // Case B: Automatic fallback when single-call returns 429 250K TPM limit with retryDelay, waiting exact delay then chunking into 25-min parts
  let calls = 0;
  const fallbackSleeps: number[] = [];
  const fallback429Fetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.startsWith(GEMINI_API_BASE)) {
      calls += 1;
      if (calls === 1) {
        return new Response(
          JSON.stringify({
            error: {
              message:
                'Quota exceeded for quota metric generate_content_free_tier_input_token_count, limit: 250000. Please retry in 41s.',
              details: [
                {
                  '@type': 'type.googleapis.com/google.rpc.RetryInfo',
                  retryDelay: '41s',
                },
              ],
            },
          }),
          { status: 429 }
        );
      }
      if (calls === 2 || calls === 3) {
        return new Response(
          JSON.stringify({
            candidates: [
              { content: { parts: [{ text: `تفريغ المقطع ${calls - 1}` }] } },
            ],
          }),
          { status: 200 }
        );
      }
      // Out-of-range slice stops loop gracefully once >= 1 chunk succeeded
      return new Response(
        JSON.stringify({ error: { message: 'startOffset exceeds video duration' } }),
        { status: 400 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const fallbackRes = await extractYouTubeVideoWithGemini({
    apiKey: 'AIzaFallback429Key',
    youtubeUrl: 'https://www.youtube.com/watch?v=UnknownLen1',
    title: 'محاضرة طويلة بدون مدة',
    fetchFn: fallback429Fetch,
    sleepFn: async (ms) => {
      fallbackSleeps.push(ms);
    },
  });

  assert.equal(fallbackRes.chunksCount, 2);
  assert.deepEqual(fallbackSleeps, [42_500, 65_000, 65_000]);
  assert.ok(fallbackRes.content.includes('[الجزء 1]\nتفريغ المقطع 1'));
  assert.ok(fallbackRes.content.includes('[الجزء 2]\nتفريغ المقطع 2'));
});

test('fetchYouTubePlayerMetadata extracts INNERTUBE_API_KEY from watch HTML first, calls ANDROID InnerTube with ?key=, and short Gemini calls omit videoMetadata', async () => {
  assert.equal(GEMINI_VIDEO_TIMEOUT_MS, 65_000);

  const playerClientsSeen: Array<{ clientName?: string; clientVersion?: string; url: string }> = [];

  const watchKeyThenAndroidFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('https://www.youtube.com/watch?v=')) {
      return new Response(
        '<html><script>ytcfg.set({"INNERTUBE_API_KEY":"TEST_YT_API_KEY_99"});</script></html>',
        { status: 200 }
      );
    }
    if (u.includes('youtubei/v1/player')) {
      const parsed = JSON.parse(String(init?.body)) as {
        context?: { client?: { clientName?: string; clientVersion?: string } };
      };
      const client = parsed.context?.client || {};
      playerClientsSeen.push({
        clientName: client.clientName,
        clientVersion: client.clientVersion,
        url: u,
      });
      if (client.clientName === 'ANDROID') {
        return new Response(
          JSON.stringify({
            videoDetails: { title: 'درس حساب المثلثات', lengthSeconds: '1200' },
            captions: {
              playerCaptionsTracklistRenderer: {
                captionTracks: [
                  {
                    baseUrl: 'https://www.youtube.com/api/timedtext?v=IosAnd12345&lang=ar',
                    languageCode: 'ar',
                    vssId: '.ar',
                  },
                ],
              },
            },
          }),
          { status: 200 }
        );
      }
      return new Response('', { status: 404 });
    }
    if (u.includes('timedtext?v=IosAnd12345&lang=ar&fmt=json3')) {
      return new Response(
        JSON.stringify({
          events: [{ segs: [{ utf8: 'قانون الجيب وجيب التمام في حساب المثلثات.' }] }],
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const captionRes = await extractYouTubeTranscriptTwoTier({
    url: 'https://www.youtube.com/watch?v=IosAnd12345',
    geminiApiKey: 'AIzaUnused',
    fetchFn: watchKeyThenAndroidFetch,
  });

  assert.deepEqual(playerClientsSeen, [
    {
      clientName: 'ANDROID',
      clientVersion: '20.10.38',
      url: 'https://www.youtube.com/youtubei/v1/player?key=TEST_YT_API_KEY_99',
    },
  ]);
  assert.equal(captionRes.source, 'youtube-captions');
  assert.ok(captionRes.transcript.includes('قانون الجيب وجيب التمام'));

  // Under 90 min (1800s): Gemini payload omits videoMetadata completely and puts fileUri directly in fileData
  let capturedPart0: Record<string, unknown> | null = null;
  const shortVideoFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.includes('youtubei/v1/player')) {
      return new Response(
        JSON.stringify({
          videoDetails: { title: 'درس قصير بدون ترجمة', lengthSeconds: '1800' },
          captions: { playerCaptionsTracklistRenderer: { captionTracks: [] } },
        }),
        { status: 200 }
      );
    }
    if (u.includes('/watch?')) {
      return new Response('<html></html>', { status: 200 });
    }
    if (u.startsWith(GEMINI_API_BASE)) {
      const parsed = JSON.parse(String(init?.body)) as {
        contents?: Array<{ parts?: Array<Record<string, unknown>> }>;
      };
      capturedPart0 = parsed.contents?.[0]?.parts?.[0] || null;
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'تفريغ الدرس القصير بنجاح.' }] } }],
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  await extractYouTubeTranscriptTwoTier({
    url: 'https://www.youtube.com/watch?v=ShortVid123',
    geminiApiKey: 'AIzaShortKey',
    fetchFn: shortVideoFetch,
  });

  assert.deepEqual(capturedPart0, {
    fileData: { fileUri: 'https://www.youtube.com/watch?v=ShortVid123' },
  });
  assert.equal('videoMetadata' in (capturedPart0 || {}), false);
});

test('extractYouTubeTranscriptTwoTier uses optional Supadata / SocialFetch APIs before calling Gemini', async () => {
  let geminiCalled = false;
  let supadataHeader = '';

  const supadataFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith(GEMINI_API_BASE)) {
      geminiCalled = true;
      return new Response('', { status: 500 });
    }
    if (u.includes('youtubei/v1/player')) {
      return new Response(
        JSON.stringify({
          videoDetails: { title: 'مراجعة تاريخ شاملة 4 ساعات', lengthSeconds: '14400' },
          captions: { playerCaptionsTracklistRenderer: { captionTracks: [] } },
        }),
        { status: 200 }
      );
    }
    if (u.includes('/watch?')) {
      return new Response('<html></html>', { status: 200 });
    }
    if (u.startsWith('https://api.supadata.ai/v1/transcript')) {
      const headers = (init?.headers || {}) as Record<string, string>;
      supadataHeader = headers['x-api-key'] || '';
      return new Response(
        JSON.stringify({
          content: 'النص الكامل لمراجعة التاريخ المستخرج عبر Supadata API بسرعة فائقة.',
          lang: 'ar',
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const supaRes = await extractYouTubeTranscriptTwoTier({
    url: 'https://www.youtube.com/watch?v=SupaVid1234',
    geminiApiKey: 'AIzaShouldSkip',
    supadataApiKey: 'supa_test_key_123',
    fetchFn: supadataFetch,
  });

  assert.equal(geminiCalled, false);
  assert.equal(supadataHeader, 'supa_test_key_123');
  assert.equal(supaRes.source, 'supadata');
  assert.equal(supaRes.provider, 'Supadata API');
  assert.ok(supaRes.transcript.includes('Supadata API'));

  // Supadata array content: [{ text }]
  const supadataArrayFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes('youtubei/v1/player')) {
      return new Response(
        JSON.stringify({
          videoDetails: { title: 'درس كيمياء عضوية', lengthSeconds: '7200' },
          captions: { playerCaptionsTracklistRenderer: { captionTracks: [] } },
        }),
        { status: 200 }
      );
    }
    if (u.includes('/watch?')) return new Response('<html></html>', { status: 200 });
    if (u.startsWith('https://api.supadata.ai/v1/transcript')) {
      return new Response(
        JSON.stringify({
          content: [
            { text: 'مقدمة الهيدروكربونات' },
            { text: 'الألكانات والألكينات' },
          ],
          lang: 'ar',
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const supaArrayRes = await extractYouTubeTranscriptTwoTier({
    url: 'https://www.youtube.com/watch?v=SupaArr1234',
    supadataApiKey: 'supa_arr_key',
    fetchFn: supadataArrayFetch,
  });
  assert.equal(supaArrayRes.source, 'supadata');
  assert.ok(supaArrayRes.transcript.includes('مقدمة الهيدروكربونات'));
  assert.ok(supaArrayRes.transcript.includes('الألكانات والألكينات'));

  // Falls through cleanly to SocialFetch (nested data.transcript.plainText + segments)
  let socialGeminiCalled = false;
  const socialFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.startsWith(GEMINI_API_BASE)) {
      socialGeminiCalled = true;
      return new Response('', { status: 500 });
    }
    if (u.includes('youtubei/v1/player')) {
      return new Response(
        JSON.stringify({
          videoDetails: { title: 'English Grammar Marathon', lengthSeconds: '15000' },
          captions: { playerCaptionsTracklistRenderer: { captionTracks: [] } },
        }),
        { status: 200 }
      );
    }
    if (u.includes('/watch?')) {
      return new Response('<html></html>', { status: 200 });
    }
    if (u.startsWith('https://api.socialfetch.dev/v1/youtube/videos/transcript')) {
      return new Response(
        JSON.stringify({
          data: {
            transcript: {
              plainText: 'Complete Upstream B2 grammar and vocabulary marathon transcript.',
              language: 'en',
            },
          },
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const socialRes = await extractYouTubeTranscriptTwoTier({
    url: 'https://www.youtube.com/watch?v=SocialVid12',
    geminiApiKey: 'AIzaShouldSkip',
    socialfetchApiKey: 'social_test_key_456',
    fetchFn: socialFetch,
  });

  assert.equal(socialGeminiCalled, false);
  assert.equal(socialRes.source, 'socialfetch');
  assert.equal(socialRes.languageCode, 'en');
  assert.ok(socialRes.transcript.includes('Upstream B2 grammar'));

  // SocialFetch segments fallback
  const socialSegmentsFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes('youtubei/v1/player')) {
      return new Response(
        JSON.stringify({
          videoDetails: { title: 'Physics Revision', lengthSeconds: '5000' },
          captions: { playerCaptionsTracklistRenderer: { captionTracks: [] } },
        }),
        { status: 200 }
      );
    }
    if (u.includes('/watch?')) return new Response('<html></html>', { status: 200 });
    if (u.startsWith('https://api.socialfetch.dev/v1/youtube/videos/transcript')) {
      return new Response(
        JSON.stringify({
          data: {
            transcript: {
              segments: [{ text: 'First law of thermodynamics.' }, { text: 'Second law entropy.' }],
            },
          },
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const segRes = await extractYouTubeTranscriptTwoTier({
    url: 'https://www.youtube.com/watch?v=SocialSeg12',
    socialfetchApiKey: 'social_seg_key',
    fetchFn: socialSegmentsFetch,
  });
  assert.ok(segRes.transcript.includes('First law of thermodynamics.'));
  assert.ok(segRes.transcript.includes('Second law entropy.'));
});

test('extractYouTubeTranscriptTwoTier never returns empty output and supports singleChunkMode + explicit startSec/endSec slices', async () => {
  const emptyGeminiFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes('youtubei/v1/player')) {
      return new Response(
        JSON.stringify({
          videoDetails: { title: 'فيديو فارغ', lengthSeconds: '900' },
          captions: { playerCaptionsTracklistRenderer: { captionTracks: [] } },
        }),
        { status: 200 }
      );
    }
    if (u.includes('/watch?')) return new Response('<html></html>', { status: 200 });
    if (u.startsWith(GEMINI_API_BASE)) {
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '   ' }] } }],
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  await assert.rejects(
    () =>
      extractYouTubeTranscriptTwoTier({
        url: 'https://www.youtube.com/watch?v=EmptyOut123',
        geminiApiKey: 'AIzaTestEmpty',
        fetchFn: emptyGeminiFetch,
      }),
    (err: unknown) =>
      err instanceof YouTubeTranscriptError &&
      err.status === 502 &&
      err.message.includes('GEMINI_API_KEY returned empty output')
  );

  // singleChunkMode on 4h video returns only 0..1500s immediately without sleeping, with hasMoreChunks: true
  const recordedPayloads: Array<Record<string, unknown>> = [];
  let sleepCalled = false;
  const singleSliceFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.includes('youtubei/v1/player')) {
      return new Response(
        JSON.stringify({
          videoDetails: { title: 'مراجعة جبر 4 ساعات', lengthSeconds: '14400' },
          captions: { playerCaptionsTracklistRenderer: { captionTracks: [] } },
        }),
        { status: 200 }
      );
    }
    if (u.includes('/watch?')) return new Response('<html></html>', { status: 200 });
    if (u.startsWith(GEMINI_API_BASE)) {
      const body = JSON.parse(String(init?.body)) as {
        contents?: Array<{ parts?: Array<Record<string, unknown>> }>;
      };
      const part0 = body.contents?.[0]?.parts?.[0] || {};
      recordedPayloads.push(part0);
      const vm = (part0.videoMetadata || {}) as { startOffset?: string; endOffset?: string };
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: `تفريغ الشريحة ${vm.startOffset} - ${vm.endOffset}` }],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const firstPass = await extractYouTubeTranscriptTwoTier({
    url: 'https://www.youtube.com/watch?v=Chunk4Hr123',
    geminiApiKey: 'AIzaTestChunk',
    singleChunkMode: true,
    fetchFn: singleSliceFetch,
    sleepFn: async () => {
      sleepCalled = true;
    },
  });

  assert.equal(sleepCalled, false);
  assert.equal(recordedPayloads.length, 1);
  assert.deepEqual(recordedPayloads[0], {
    fileData: { fileUri: 'https://www.youtube.com/watch?v=Chunk4Hr123' },
    videoMetadata: { startOffset: '0s', endOffset: '1500s' },
  });
  assert.equal(firstPass.hasMoreChunks, true);
  assert.equal(firstPass.durationSeconds, 14400);
  assert.equal(firstPass.chunkStartSec, 0);
  assert.equal(firstPass.chunkEndSec, 1500);
  assert.ok(firstPass.transcript.includes('0s - 1500s'));

  // Subsequent explicit startSec/endSec slice
  const secondPass = await extractYouTubeTranscriptTwoTier({
    url: 'https://www.youtube.com/watch?v=Chunk4Hr123',
    geminiApiKey: 'AIzaTestChunk',
    startSec: 1500,
    endSec: 3000,
    durationSeconds: 14400,
    titleHint: 'مراجعة جبر 4 ساعات',
    fetchFn: singleSliceFetch,
  });

  assert.equal(secondPass.hasMoreChunks, true);
  assert.equal(secondPass.chunkStartSec, 1500);
  assert.equal(secondPass.chunkEndSec, 3000);
  assert.ok(secondPass.transcript.includes('1500s - 3000s'));
});

test('extractYouTubeTranscriptTwoTier runs Supadata Step 1 before InnerTube Step 2 and catches TimeoutError cleanly with multi-step diagnostics', async () => {
  let innerTubeCalled = false;
  const supadataFirstFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes('youtubei/v1/player')) {
      innerTubeCalled = true;
      return new Response('', { status: 500 });
    }
    if (u.startsWith('https://api.supadata.ai/v1/transcript')) {
      return new Response(
        JSON.stringify({
          content: 'شرح الدرس الأول مستخرج فوراً من الخطوة الأولى Supadata.',
          lang: 'ar',
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const fastRes = await extractYouTubeTranscriptTwoTier({
    url: 'https://www.youtube.com/watch?v=Step1Supa12',
    supadataApiKey: 'supa_step1_key',
    fetchFn: supadataFirstFetch,
  });

  assert.equal(innerTubeCalled, false);
  assert.equal(fastRes.source, 'supadata');
  assert.ok(fastRes.transcript.includes('Supadata'));

  // Simulate Supadata HTTP 500 + InnerTube blocked + Gemini AbortSignal.timeout TimeoutError
  const timeoutFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.startsWith('https://api.supadata.ai/v1/transcript')) {
      return new Response('Upstream error', { status: 500 });
    }
    if (u.includes('youtubei/v1/player')) {
      return new Response('Forbidden', { status: 403 });
    }
    if (u.includes('/watch?')) {
      return new Response('<html></html>', { status: 200 });
    }
    if (u.startsWith(GEMINI_API_BASE)) {
      const timeoutErr = new Error('The operation timed out');
      timeoutErr.name = 'TimeoutError';
      throw timeoutErr;
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  await assert.rejects(
    () =>
      extractYouTubeTranscriptTwoTier({
        url: 'https://www.youtube.com/watch?v=TimeoutVid1',
        supadataApiKey: 'supa_fail_key',
        geminiApiKey: 'AIzaTimeoutKey',
        fetchFn: timeoutFetch,
      }),
    (err: unknown) =>
      err instanceof YouTubeTranscriptError &&
      err.status === 504 &&
      err.message.includes('Supadata returned HTTP 500') &&
      err.message.includes('InnerTube IOS: HTTP 403') &&
      err.message.includes('Timeout')
  );
});


