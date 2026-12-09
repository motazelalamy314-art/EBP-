import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEMINI_API_BASE,
  GEMINI_YOUTUBE_MODEL,
  YOUTUBE_EXTRACT_PROMPT,
  YOUTUBE_NO_CAPTIONS_MESSAGE,
  YouTubeTranscriptError,
  extractYouTubeFree,
  extractYouTubePlaylistId,
  extractYouTubeTranscriptTwoTier,
  extractYouTubeVideoId,
  extractYouTubeVideoWithGemini,
  extractYouTubeWithGeminiDirect,
  fetchYouTubePlaylist,
  fetchYouTubeTranscript,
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
          { file_data: { file_uri: ytUrl } },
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
          { file_data: { file_uri: ytUrl } },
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
