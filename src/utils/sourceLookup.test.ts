import test from 'node:test';
import assert from 'node:assert/strict';
import type { SourceItem } from '../types/study.ts';
import {
  DEFAULT_YOUTUBE_TRANSCRIPT_TIMEOUT_MS,
  DEFAULT_STUDY_SOURCE_MAX_CHARS,
  FULL_BOOK_SAMPLING_NOTE,
  RESEARCH_SOURCES_MAX_CHARS,
  buildYouTubeSearchSelectionDraft,
  collectFormattedActiveSourcesForResearch,
  extractRelevantSourceExcerpts,
  fetchFullYouTubeTranscriptWithChunkProgress,
  fetchYouTubeTranscriptFromApi,
  parseManualCurriculumOutline,
  type YouTubeChunkProgressInfo,
} from './sourceLookup.ts';

test('parseManualCurriculumOutline parses markdown headings, bulleted lessons, colon lists, and block outlines', () => {
  const markdownOutline = `
# الجبر
- الأعداد المركبة
- تحديد نوع جذري المعادلة التربيعية
# حساب المثلثات
- الزاوية الموجهة
`;
  const parsedMd = parseManualCurriculumOutline(markdownOutline);
  assert.equal(parsedMd.length, 2);
  assert.equal(parsedMd[0].title, 'الجبر');
  assert.deepEqual(parsedMd[0].lessons, [
    'الأعداد المركبة',
    'تحديد نوع جذري المعادلة التربيعية',
  ]);
  assert.equal(parsedMd[1].title, 'حساب المثلثات');
  assert.deepEqual(parsedMd[1].lessons, ['الزاوية الموجهة']);

  const inlineOutline = `
Algebra: Complex Numbers, Quadratic Equations
Geometry: Similar Triangles, Parallel Lines
`;
  const parsedInline = parseManualCurriculumOutline(inlineOutline);
  assert.equal(parsedInline.length, 2);
  assert.equal(parsedInline[0].title, 'Algebra');
  assert.deepEqual(parsedInline[0].lessons, ['Complex Numbers', 'Quadratic Equations']);
  assert.equal(parsedInline[1].title, 'Geometry');
  assert.deepEqual(parsedInline[1].lessons, ['Similar Triangles', 'Parallel Lines']);

  const blockOutline = `
النحو
كان وأخواتها
كاد وأخواتها

البلاغة
التشبيه البليغ
`;
  const parsedBlocks = parseManualCurriculumOutline(blockOutline);
  assert.equal(parsedBlocks.length, 2);
  assert.equal(parsedBlocks[0].title, 'النحو');
  assert.deepEqual(parsedBlocks[0].lessons, ['كان وأخواتها', 'كاد وأخواتها']);
  assert.equal(parsedBlocks[1].title, 'البلاغة');
  assert.deepEqual(parsedBlocks[1].lessons, ['التشبيه البليغ']);
});

test('extractRelevantSourceExcerpts locates a lesson deep inside a large source with page metadata and outranks TOC noise', () => {
  const tocPage = `--- صفحة 1 ---
فهرس الكتاب
الوحدة الأولى: الأعداد المركبة ............ 5
الوحدة الثانية: المعادلات التربيعية ............ 22
الدرس الثالث: كاد وأخواتها ............ 45
`;
  const fillerPages = Array.from({ length: 16 }, (_, idx) => {
    const pageNum = idx + 2;
    return `--- صفحة ${pageNum} ---\nمقدمة وتمارين تمهيدية حول الجملة الاسمية والمبتدأ والخبر في اللغة العربية للصف الأول الثانوي.\n`.repeat(
      14
    );
  }).join('\n');

  const targetPage = `--- صفحة 45 ---
النحو: كاد وأخواتها (أفعال المقاربة والرجاء والشروع)
تعمل كاد وأخواتها عمل كان فتدخل على الجملة الاسمية، ويشترط أن يكون خبرها جملة فعلية فعلها مضارع.
أمثلة محلولة: كاد القطار يصل، أوشك الطالب أن يتفوق.
`;

  const largeSource: SourceItem = {
    id: 'src_large',
    subjectId: 'arabic',
    title: 'كتاب الوزارة - اللغة العربية',
    type: 'ministry_book',
    content: `${tocPage}\n\n${fillerPages}\n\n${targetPage}`,
    charCount: tocPage.length + fillerPages.length + targetPage.length,
    active: true,
    createdAt: '2026-11-28T00:00:00Z',
  };

  assert.ok(largeSource.content.length > 20000);

  const result = extractRelevantSourceExcerpts({
    activeSources: [largeSource],
    branchTitle: 'النحو',
    lessonTitle: 'كاد وأخواتها',
  });

  assert.equal(result.usedFallback, false);
  assert.ok(result.matchedCount >= 1);
  assert.ok(result.excerptsText.includes('أفعال المقاربة والرجاء والشروع'));
  assert.ok(result.excerptsText.includes('صفحة 45'));
});

test('extractRelevantSourceExcerpts falls back gracefully when manual lesson has no literal text match', () => {
  const src: SourceItem = {
    id: 'src_1',
    subjectId: 'math',
    title: 'Ministry Math Book',
    type: 'ministry_book',
    content: 'Unit 1 Algebra introduction and basic operations.',
    charCount: 48,
    active: true,
    createdAt: '2026-11-28T00:00:00Z',
  };

  const result = extractRelevantSourceExcerpts({
    activeSources: [src],
    branchTitle: 'Trigonometry',
    lessonTitle: 'Circular Measure',
  });

  assert.equal(result.usedFallback, true);
  assert.equal(result.matchedCount, 0);
  assert.ok(result.excerptsText.includes('Ministry Math Book'));
});

test('extractRelevantSourceExcerpts cleans markdown links and includes web_article label & URL', () => {
  const webSrc: SourceItem = {
    id: 'src_web',
    subjectId: 'science',
    title: 'درس التمثيل الضوئي — بوابة الوزارة',
    type: 'web_article',
    sourceUrl: 'https://moe.gov.eg/science/photosynthesis',
    content:
      'URL Source: https://moe.gov.eg/science/photosynthesis\n# [التمثيل الضوئي](https://moe.gov.eg/link)\nتحدث عملية التمثيل الضوئي داخل البلاستيدات الخضراء لإنتاج الجلوكوز.',
    charCount: 150,
    active: true,
    createdAt: '2026-12-04T00:00:00Z',
  };

  const result = extractRelevantSourceExcerpts({
    activeSources: [webSrc],
    lessonTitle: 'التمثيل الضوئي',
  });

  assert.equal(result.usedFallback, false);
  assert.ok(result.excerptsText.includes('مقال / موقع خارجي'));
  assert.ok(result.excerptsText.includes('https://moe.gov.eg/science/photosynthesis'));
  assert.ok(result.excerptsText.includes('البلاستيدات الخضراء'));
  assert.equal(result.excerptsText.includes('https://moe.gov.eg/link'), false);
});

test('extractRelevantSourceExcerpts omits Latin sourceUrl when arabicOnlyLabels is true', () => {
  const historyWebSrc: SourceItem = {
    id: 'src_hist_web',
    subjectId: 'history',
    title: 'حضارة مصر القديمة',
    type: 'web_article',
    sourceUrl: 'https://moe.gov.eg/history/ancient-egypt',
    content: 'تُعد الحضارة المصرية القديمة من أعرق حضارات العالم القديم.',
    charCount: 58,
    active: true,
    createdAt: '2026-12-04T00:00:00Z',
  };

  const strictResult = extractRelevantSourceExcerpts({
    activeSources: [historyWebSrc],
    lessonTitle: 'حضارة مصر القديمة',
    arabicOnlyLabels: true,
  });

  assert.equal(/[A-Za-z]/.test(strictResult.excerptsText), false);
  assert.ok(strictResult.excerptsText.includes('مقال / موقع خارجي'));
});

test('extractRelevantSourceExcerpts ranks matchedImages by matched pageNumber and keywords across sources', () => {
  const safeImg1 = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD=';
  const safeImg2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ';
  const filler = 'مقدمة تمهيدية عن الحضارات القديمة في منطقة الشرق الأوسط.\n'.repeat(120);

  const bookSource: SourceItem = {
    id: 'src_book_imgs',
    subjectId: 'history',
    title: 'كتاب التاريخ - الصف الأول',
    type: 'ministry_book',
    level: 'O-Level',
    content: `--- صفحة 1 ---\n${filler}\n--- صفحة 12 ---\nالدرس الثاني: حضارة فينيقيا والتجارة البحرية في البحر المتوسط.\n`,
    images: [
      { id: 'img_1', label: 'صفحة 1', dataUrl: safeImg1, pageNumber: 1 },
      { id: 'img_12', label: 'صفحة 12 - خريطة فينيقيا', dataUrl: safeImg2, pageNumber: 12 },
    ],
    charCount: filler.length + 120,
    active: true,
    createdAt: '2026-12-05T00:00:00Z',
  };

  const result = extractRelevantSourceExcerpts({
    activeSources: [bookSource],
    lessonTitle: 'حضارة فينيقيا',
    maxImages: 2,
    arabicOnlyLabels: true,
  });

  assert.equal(result.matchedImages.length, 2);
  // Page 12 image matches both the matched page (12) and keyword "فينيقيا", so it must outrank page 1
  assert.equal(result.matchedImages[0].pageNumber, 12);
  assert.equal(result.matchedImages[0].dataUrl, safeImg2);
});

test('buildYouTubeSearchSelectionDraft populates exact title, URL, and verbatim text without auto-save or branch splitting', () => {
  const video = {
    title: 'الموقف الفلسفي للصف الثاني الثانوي - شرح كامل',
    url: 'https://www.youtube.com/watch?v=abc123XYZ89',
  };

  const pendingDraft = buildYouTubeSearchSelectionDraft(video);
  assert.equal(pendingDraft.sourceType, 'video_link');
  assert.equal(pendingDraft.externalUrlInput, video.url);
  assert.equal(pendingDraft.title, video.title);
  assert.equal(pendingDraft.rawText, '');
  assert.equal(pendingDraft.autoSaved, false);
  assert.equal(pendingDraft.autoSplitBranches, false);

  const extractedDraft = buildYouTubeSearchSelectionDraft(video, {
    url: video.url,
    content: 'أهلاً بكم طلاب الصف الثاني الثانوي، النهارده هنتكلم عن الموقف الفلسفي كما ورد على السبورة.',
  });
  assert.equal(extractedDraft.sourceType, 'video_link');
  assert.equal(extractedDraft.externalUrlInput, video.url);
  assert.equal(extractedDraft.scrapedSourceUrl, video.url);
  assert.equal(extractedDraft.title, video.title);
  assert.equal(
    extractedDraft.rawText,
    'أهلاً بكم طلاب الصف الثاني الثانوي، النهارده هنتكلم عن الموقف الفلسفي كما ورد على السبورة.'
  );
  assert.equal(extractedDraft.autoSaved, false);
  assert.equal(extractedDraft.autoSplitBranches, false);
});

function build250PageMultiChapterBook(): SourceItem {
  const pages: string[] = [];
  pages.push(
    `--- [صفحة 1] ---\nفهرس الكتاب الكامل\n${Array.from(
      { length: 13 },
      (_, idx) => `الفصل ${idx + 1}: موضوع الفصل ${idx + 1} ............ ${idx * 19 + 5}`
    ).join('\n')}`
  );

  for (let p = 2; p <= 250; p += 1) {
    const ch = Math.min(13, Math.max(1, Math.ceil((p - 1) / 19)));
    const isChapterOpening = (p - 2) % 19 === 0;
    const chapterHeader = isChapterOpening ? `## الفصل ${ch}: مفاهيم وتطبيقات متقدمة في الفصل رقم ${ch}\n` : '';
    const uniqueMarker =
      p === 210
        ? 'الموضوع التخصصي الحصري: قانون الديناميكا الحرارية المغلق وحساب الشغل المبذول على الغاز.'
        : p === 242
          ? 'ملخص الفصل الثالث عشر الختامي: تطبيقات التكامل والحسابات الختامية.'
          : '';
    const fillerLine = `شرح تفصيلي في الصفحة ${p} التابعة للفصل ${ch} مع أمثلة ومسائل تدريبية لطلاب الصف الأول الثانوي.\n`;
    pages.push(`--- [صفحة ${p}] ---\n${chapterHeader}${uniqueMarker}\n${fillerLine.repeat(3)}`);
  }

  const content = pages.join('\n\n');
  return {
    id: 'src_250_book',
    subjectId: 'science',
    title: 'كتاب العلوم الشامل 13 فصلاً',
    type: 'ministry_book',
    content,
    pageCount: 250,
    charCount: content.length,
    active: true,
    createdAt: '2026-12-09T00:00:00Z',
  };
}

test('extractRelevantSourceExcerpts retrieves late chapters (page 210) and explicit page ranges (240-243) from a 250-page PDF within 35,000 chars', () => {
  const bigBook = build250PageMultiChapterBook();
  assert.ok(bigBook.content.length > 60000);
  assert.equal(DEFAULT_STUDY_SOURCE_MAX_CHARS, 35000);

  const lateTopicResult = extractRelevantSourceExcerpts({
    activeSources: [bigBook],
    lessonTitle: 'قانون الديناميكا الحرارية المغلق',
    maxTotalChars: 35000,
  });

  assert.equal(lateTopicResult.usedFallback, false);
  assert.ok(lateTopicResult.matchedCount >= 1);
  assert.ok(lateTopicResult.excerptsText.includes('--- [صفحة 210] ---'));
  assert.ok(lateTopicResult.excerptsText.includes('حساب الشغل المبذول على الغاز'));
  assert.ok(lateTopicResult.excerptsText.length <= 36000);

  const pageRangeResult = extractRelevantSourceExcerpts({
    activeSources: [bigBook],
    userQuery: 'اشرحلي من صفحة 240 إلى 243',
    maxTotalChars: 35000,
  });

  assert.equal(pageRangeResult.usedFallback, false);
  assert.ok(pageRangeResult.excerptsText.includes('--- [صفحة 242] ---'));
  assert.ok(pageRangeResult.excerptsText.includes('ملخص الفصل الثالث عشر الختامي'));
});

test('extractRelevantSourceExcerpts full-book overview proportionally samples Chapters 1 through 13 and emits required non-omission directive', () => {
  const bigBook = build250PageMultiChapterBook();

  const fullBookResult = extractRelevantSourceExcerpts({
    activeSources: [bigBook],
    userQuery: 'مراجعة الكتاب كامل كل الفصول من الفصل 1 إلى 13',
    maxTotalChars: 35000,
    isFullBookReview: true,
  });

  assert.ok(fullBookResult.excerptsText.includes(FULL_BOOK_SAMPLING_NOTE));
  assert.ok(fullBookResult.excerptsText.includes('فهرس الكتاب الكامل'));
  assert.ok(fullBookResult.excerptsText.includes('الفصل 1'));
  assert.ok(fullBookResult.excerptsText.includes('الفصل 7'));
  assert.ok(fullBookResult.excerptsText.includes('الفصل 13'));
  assert.ok(fullBookResult.excerptsText.length <= 36500);
});

test('fetchYouTubeTranscriptFromApi uses extended timeout (>= 480s) for long chunked videos and preserves lengthSeconds/chunksCount', async () => {
  assert.ok(DEFAULT_YOUTUBE_TRANSCRIPT_TIMEOUT_MS >= 480_000);

  const mockFetch = (async () =>
    new Response(
      JSON.stringify({
        ok: true,
        title: 'مراجعة نهائية 4 ساعات',
        content: '[الجزء 1]\nمقدمة\n\n[الجزء 4]\nخاتمة',
        url: 'https://www.youtube.com/watch?v=LongVid1234',
        videoId: 'LongVid1234',
        languageCode: 'ar',
        lengthSeconds: 14400,
        chunksCount: 4,
        model: 'gemini-3.5-flash-lite',
        provider: 'Google Gemini API',
        source: 'gemini-video',
      }),
      { status: 200 }
    )) as typeof fetch;

  const result = await fetchYouTubeTranscriptFromApi(
    'https://www.youtube.com/watch?v=LongVid1234',
    mockFetch
  );
  assert.equal(result.lengthSeconds, 14400);
  assert.equal(result.chunksCount, 4);
  assert.ok(result.content.includes('[الجزء 4]'));

  const detailFetch = (async () =>
    new Response(
      JSON.stringify({
        ok: false,
        error: 'فشل التحليل',
        details: 'Gemini API (400): Invalid JSON payload received at file_data',
      }),
      { status: 400 }
    )) as typeof fetch;

  await assert.rejects(
    () => fetchYouTubeTranscriptFromApi('https://www.youtube.com/watch?v=LongVid1234', detailFetch),
    (err: unknown) =>
      err instanceof Error &&
      err.message.includes('Invalid JSON payload received at file_data')
  );

  const nonJsonFetch = (async () =>
    new Response('Gateway Timeout from Upstream', { status: 504 })) as typeof fetch;

  await assert.rejects(
    () => fetchYouTubeTranscriptFromApi('https://www.youtube.com/watch?v=LongVid1234', nonJsonFetch),
    (err: unknown) =>
      err instanceof Error &&
      err.message.includes('HTTP 504') &&
      err.message.includes('Gateway Timeout from Upstream')
  );

  // Rejects explicit empty transcript even if HTTP 200 returned
  const emptyTranscriptFetch = (async () =>
    new Response(
      JSON.stringify({
        ok: true,
        title: 'عنوان فقط',
        content: 'عنوان الفيديو فقط',
        transcript: '   ',
      }),
      { status: 200 }
    )) as typeof fetch;

  await assert.rejects(
    () =>
      fetchYouTubeTranscriptFromApi(
        'https://www.youtube.com/watch?v=EmptyTr1234',
        emptyTranscriptFetch
      ),
    (err: unknown) =>
      err instanceof Error && err.message.includes('لم يرجع الخادم نصاً مفرغاً للفيديو.')
  );
});

test('fetchFullYouTubeTranscriptWithChunkProgress loops sequentially over 1500s chunks with 65s pauses and progress updates', async () => {
  const sentBodies: Array<{ startSec?: number; endSec?: number; titleHint?: string }> = [];
  const sleepCalls: number[] = [];
  const progressEvents: YouTubeChunkProgressInfo[] = [];

  const chunkedFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}')) as {
      startSec?: number;
      endSec?: number;
      titleHint?: string;
    };
    sentBodies.push(body);

    if (typeof body.startSec !== 'number') {
      return new Response(
        JSON.stringify({
          ok: true,
          title: 'مراجعة فيزياء شاملة',
          content: 'تفريغ الفصل الأول',
          transcript: 'تفريغ الفصل الأول',
          url: 'https://www.youtube.com/watch?v=Phys3600Sec',
          videoId: 'Phys3600Sec',
          languageCode: 'ar',
          durationSeconds: 3600,
          hasMoreChunks: true,
          chunkStartSec: 0,
          chunkEndSec: 1500,
          chunksCount: 3,
          source: 'gemini-video',
        }),
        { status: 200 }
      );
    }

    if (body.startSec === 1500 && body.endSec === 3000) {
      return new Response(
        JSON.stringify({
          ok: true,
          title: body.titleHint || 'مراجعة فيزياء شاملة',
          content: 'تفريغ الفصل الثاني',
          transcript: 'تفريغ الفصل الثاني',
          url: 'https://www.youtube.com/watch?v=Phys3600Sec',
          videoId: 'Phys3600Sec',
          durationSeconds: 3600,
          hasMoreChunks: true,
          chunkStartSec: 1500,
          chunkEndSec: 3000,
          source: 'gemini-video',
        }),
        { status: 200 }
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        title: body.titleHint || 'مراجعة فيزياء شاملة',
        content: 'تفريغ الفصل الثالث والأخير',
        transcript: 'تفريغ الفصل الثالث والأخير',
        url: 'https://www.youtube.com/watch?v=Phys3600Sec',
        videoId: 'Phys3600Sec',
        durationSeconds: 3600,
        hasMoreChunks: false,
        chunkStartSec: 3000,
        chunkEndSec: 3600,
        source: 'gemini-video',
      }),
      { status: 200 }
    );
  }) as typeof fetch;

  const fullResult = await fetchFullYouTubeTranscriptWithChunkProgress(
    'https://www.youtube.com/watch?v=Phys3600Sec',
    chunkedFetch,
    {
      onProgress: (info) => progressEvents.push(info),
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
    }
  );

  assert.deepEqual(sleepCalls, [65_000, 65_000]);
  assert.equal(sentBodies.length, 3);
  assert.equal(sentBodies[1].startSec, 1500);
  assert.equal(sentBodies[1].endSec, 3000);
  assert.equal(sentBodies[2].startSec, 3000);
  assert.equal(sentBodies[2].endSec, 3600);
  assert.ok(
    progressEvents.some((e) =>
      e.statusText.includes('جاري تفريغ الجزء 2 من 3... (انتظار 65 ثانية لتجنب حد المجاني)')
    )
  );
  assert.equal(fullResult.chunksCount, 3);
  assert.equal(fullResult.hasMoreChunks, false);
  assert.ok(fullResult.content.includes('[الجزء 1]\nتفريغ الفصل الأول'));
  assert.ok(fullResult.content.includes('[الجزء 2]\nتفريغ الفصل الثاني'));
  assert.ok(fullResult.content.includes('[الجزء 3]\nتفريغ الفصل الثالث والأخير'));

  // When duration > 1500s is known upfront (e.g. search/playlist), first request sends startSec: 0, endSec: 1500
  const upfrontBodies: Array<{ startSec?: number; endSec?: number; durationSeconds?: number }> = [];
  const upfrontFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}')) as {
      startSec?: number;
      endSec?: number;
      durationSeconds?: number;
    };
    upfrontBodies.push(body);
    return new Response(
      JSON.stringify({
        ok: true,
        title: 'مراجعة طويلة',
        content: `محتوى ${body.startSec ?? 0}-${body.endSec ?? 0}`,
        transcript: `محتوى ${body.startSec ?? 0}-${body.endSec ?? 0}`,
        durationSeconds: 3000,
        hasMoreChunks: (body.endSec ?? 0) < 3000,
        chunkStartSec: body.startSec ?? 0,
        chunkEndSec: body.endSec ?? 1500,
        source: 'gemini-video',
      }),
      { status: 200 }
    );
  }) as typeof fetch;

  const upfrontRes = await fetchFullYouTubeTranscriptWithChunkProgress(
    'https://www.youtube.com/watch?v=Upfront3000',
    upfrontFetch,
    {
      durationSeconds: 3000,
      interChunkDelayMs: 0,
      sleepFn: async () => {},
    }
  );

  assert.equal(upfrontBodies.length, 2);
  assert.equal(upfrontBodies[0].startSec, 0);
  assert.equal(upfrontBodies[0].endSec, 1500);
  assert.equal(upfrontBodies[0].durationSeconds, 3000);
  assert.equal(upfrontBodies[1].startSec, 1500);
  assert.equal(upfrontBodies[1].endSec, 3000);
  assert.equal(upfrontRes.chunksCount, 2);
});

test('extractRelevantSourceExcerpts with expandFullLesson preserves full multi-page & single-lesson text (>= 18,000 chars) without mid-lesson truncation', () => {
  const unit2Lesson3Pages: string[] = [
    '--- [صفحة 1] ---\nفهرس العلوم المتكاملة\nUnit 2 Lesson 3: Atmospheric Pressure & Humidity ............ 60\nUnit 2 Lesson 4: Ozone Layer ............ 71',
    '--- [صفحة 59] ---\nLesson 2: Solar Radiation and Temperature Distribution.\n' + 'محتوى الدرس الثاني عن الإشعاع الشمسي.\n'.repeat(40),
  ];

  // Lesson 3 spans 10 contiguous pages (~21,000 chars total); only page 60 has the lesson title,
  // while pages 61-69 cover Humidity, Condensation, Wind, Barometer, Isobars, and Real-World Applications.
  const subTopics = [
    'Lesson 3: Atmospheric Pressure & Humidity — Introduction and Barometric Laws (P = rho * g * h).',
    'Sub-topic 2: Factors affecting Atmospheric Pressure (Altitude, Temperature, Water Vapor).',
    'Sub-topic 3: Absolute Humidity vs Relative Humidity and Saturation Point.',
    'Sub-topic 4: Dew Point and Condensation Mechanisms in the Troposphere.',
    'Sub-topic 5: High Pressure vs Low Pressure Systems and Isobars.',
    'Sub-topic 6: Local and Global Wind Generation and Pressure Gradient Force.',
    'Sub-topic 7: Mercury Barometer vs Aneroid Barometer Comparison.',
    'Sub-topic 8: Biological Effects of Pressure Changes on Living Organisms.',
    'Sub-topic 9: Real-World Weather Forecasting and Cyclone Formation.',
    'Sub-topic 10: Ministry Exam Solved Applications (Give Reasons / What Happens If) for Lesson 3.',
  ];

  subTopics.forEach((topic, idx) => {
    const pageNum = 60 + idx;
    const body = `${topic}\n${`شرح علمي مفصل للفقرة رقم ${idx + 1} في الدرس الثالث بالوحدة الثانية مع القوانين والوحدات والأمثلة التطبيقية.\n`.repeat(22)}`;
    unit2Lesson3Pages.push(`--- [صفحة ${pageNum}] ---\n${body}`);
  });

  // Page 70 starts Lesson 4 (must stop cleanly here!)
  unit2Lesson3Pages.push(
    '--- [صفحة 70] ---\nLesson 4: Ozone Layer Depletion and Chemical Reactions.\n' +
      'محتوى الدرس الرابع عن طبقة الأوزون.\n'.repeat(20)
  );

  const bookContent = unit2Lesson3Pages.join('\n\n');
  const paginatedBook: SourceItem = {
    id: 'src_sci_book',
    subjectId: 'science',
    title: 'Integrated Science Ministry Book',
    type: 'ministry_book',
    content: bookContent,
    charCount: bookContent.length,
    active: true,
    createdAt: '2026-12-14T00:00:00Z',
  };

  const expandedPaginated = extractRelevantSourceExcerpts({
    activeSources: [paginatedBook],
    branchTitle: 'Unit 2: The Atmosphere',
    lessonTitle: 'Lesson 3: Atmospheric Pressure & Humidity',
    expandFullLesson: true,
  });

  assert.equal(expandedPaginated.usedFallback, false);
  assert.ok(
    expandedPaginated.excerptsText.length >= 18000,
    `Expected >= 18,000 chars for full lesson, got ${expandedPaginated.excerptsText.length}`
  );
  assert.ok(expandedPaginated.excerptsText.includes('Sub-topic 5: High Pressure vs Low Pressure'));
  assert.ok(expandedPaginated.excerptsText.includes('Sub-topic 10: Ministry Exam Solved Applications'));
  assert.equal(expandedPaginated.excerptsText.includes('Lesson 4: Ozone Layer Depletion'), false);

  // Dedicated >20,000-char unpaginated OCR source for a single lesson must also be passed intact (never truncated to 2,900 chars)
  const dedicatedLessonText =
    'Unit 2 Lesson 3: Atmospheric Pressure & Humidity\n' +
    'تفاصيل المحور الأول عن الضغط الجوي والبارومتر.\n'.repeat(240) +
    '\nالمحور الأخير في الدرس: العلاقة بين الرطوبة النسبية ونقطة الندى Condensation وتكون السحب.\n' +
    'تطبيقات وأسئلة علل في نهاية الدرس الثالث.\n'.repeat(240);
  assert.ok(dedicatedLessonText.length >= 18000);

  const ocrSingleLesson: SourceItem = {
    id: 'src_ocr_lesson3',
    subjectId: 'science',
    title: 'OCR Unit 2 Lesson 3',
    type: 'summary_sheet',
    content: dedicatedLessonText,
    charCount: dedicatedLessonText.length,
    active: true,
    createdAt: '2026-12-14T00:00:00Z',
  };

  const expandedUnpaginated = extractRelevantSourceExcerpts({
    activeSources: [ocrSingleLesson],
    branchTitle: 'Unit 2',
    lessonTitle: 'Lesson 3: Atmospheric Pressure & Humidity',
    expandFullLesson: true,
  });

  assert.equal(expandedUnpaginated.usedFallback, false);
  assert.ok(
    expandedUnpaginated.excerptsText.length >= 18000,
    `Expected >= 18,000 chars for dedicated single-lesson OCR, got ${expandedUnpaginated.excerptsText.length}`
  );
  assert.ok(expandedUnpaginated.excerptsText.includes('المحور الأخير في الدرس'));
  assert.ok(expandedUnpaginated.excerptsText.includes('تطبيقات وأسئلة علل في نهاية الدرس الثالث'));
});

test('collectFormattedActiveSourcesForResearch collects ALL active source formats with explicit tags, preserves timestamps, deduplicates, and respects RESEARCH_SOURCES_MAX_CHARS', () => {
  assert.equal(RESEARCH_SOURCES_MAX_CHARS, 120_000);

  const ocrBook: SourceItem = {
    id: 'src_book_1',
    subjectId: 'history',
    title: 'كتاب الوزارة التاريخ',
    type: 'ministry_book',
    content: [
      '--- [صفحة 26] ---\nأرسل الملك سنفرو 40 سفينة إلى فينيقيا لجلب خشب الأرز في عصر بناة الأهرام.',
      '--- [صفحة 68] ---\nخاض الملك رمسيس الثالث أول معركة بحرية ضد شعوب البحر في عصر المجد الحربي.',
    ].join('\n\n'),
    charCount: 300,
    active: true,
    createdAt: '2026-12-14T00:00:00Z',
  };

  const ytVideo: SourceItem = {
    id: 'src_yt_1',
    subjectId: 'history',
    title: 'مراجعة الدولة القديمة والتريكات',
    type: 'video_link',
    sourceUrl: 'https://www.youtube.com/watch?v=abc123XYZ89',
    content:
      '[01:20] أهلاً بكم في شرح عصر بناة الأهرام.\n[04:15] تريكة مهمة: أول أسطول بحري كان في عهد سنفرو وليس رمسيس الثالث.',
    charCount: 220,
    active: true,
    createdAt: '2026-12-14T00:00:00Z',
  };

  const summaryNote: SourceItem = {
    id: 'src_note_1',
    subjectId: 'history',
    title: 'ملخص ليلة الامتحان.docx',
    type: 'summary_sheet',
    content: 'مقارنة سريعة بين عصور الدولة القديمة والوسطى والحديثة.',
    charCount: 80,
    active: true,
    createdAt: '2026-12-14T00:00:00Z',
  };

  // Duplicate of summaryNote should be deduplicated cleanly
  const duplicateNote: SourceItem = {
    ...summaryNote,
    id: 'src_note_dup',
  };

  // Inactive source must NOT be included
  const inactiveSource: SourceItem = {
    id: 'src_inactive',
    subjectId: 'history',
    title: 'مصدر غير مفعل',
    type: 'summary_sheet',
    content: 'محتوى غير مفعل لا يجب أن يظهر',
    charCount: 40,
    active: false,
    createdAt: '2026-12-14T00:00:00Z',
  };

  const collected = collectFormattedActiveSourcesForResearch({
    activeSources: [summaryNote, ytVideo, ocrBook, duplicateNote, inactiveSource],
    lessonTitle: 'عصر بناة الأهرام',
    queryText: 'الأساطيل البحرية لأول مرة',
  });

  assert.equal(collected.includedSourcesCount, 3);
  assert.ok(collected.sourcesText.includes('[مصدر كتاب مصور OCR: كتاب الوزارة التاريخ - صفحة 26]'));
  assert.ok(collected.sourcesText.includes('[مصدر كتاب مصور OCR: كتاب الوزارة التاريخ - صفحة 68]'));
  assert.ok(
    collected.sourcesText.includes(
      '[مصدر فيديو يوتيوب: مراجعة الدولة القديمة والتريكات | الرابط/المعرف: abc123XYZ89]'
    )
  );
  assert.ok(collected.sourcesText.includes('[04:15]'));
  assert.ok(collected.sourcesText.includes('[مصدر ملف/ملخص: ملخص ليلة الامتحان.docx]'));
  assert.equal(collected.sourcesText.includes('محتوى غير مفعل'), false);

  // Official OCRed book must be prioritized first ahead of notes
  assert.ok(
    collected.sourcesText.indexOf('[مصدر كتاب مصور OCR:') <
      collected.sourcesText.indexOf('[مصدر ملف/ملخص:')
  );

  // When total sources exceed 60,000 chars, output stays <= 60,000 chars AND retains BOTH OCR book AND YouTube transcript
  const hugeOcrPages = Array.from(
    { length: 70 },
    (_, i) =>
      `--- [صفحة ${i + 1}] ---\nشرح تفصيلي لعصر بناة الأهرام والملك سنفرو وخشب الأرز صفحة رقم ${i + 1}. ` +
      'تفاصيل منهجية إضافية من كتاب الوزارة. '.repeat(28)
  ).join('\n\n');

  const hugeOcrBook: SourceItem = {
    ...ocrBook,
    id: 'src_huge_book',
    content: hugeOcrPages,
    charCount: hugeOcrPages.length,
  };

  const capped = collectFormattedActiveSourcesForResearch({
    activeSources: [hugeOcrBook, ytVideo, summaryNote],
    lessonTitle: 'عصر بناة الأهرام',
    queryText: 'سنفرو الأساطيل البحرية',
  });

  assert.ok(capped.totalChars <= RESEARCH_SOURCES_MAX_CHARS);
  assert.ok(capped.sourcesText.includes('[مصدر كتاب مصور OCR: كتاب الوزارة التاريخ'));
  assert.ok(capped.sourcesText.includes('[مصدر فيديو يوتيوب: مراجعة الدولة القديمة والتريكات'));
  assert.ok(capped.sourcesText.includes('[04:15]'));
});

test('collectFormattedActiveSourcesForResearch scopes strictly to exact selected unit + lesson, collects 100% of sequential pages without arbitrary page caps, and excludes neighboring lessons', () => {
  const unit1Pages = [
    '--- [صفحة 10] ---\nالوحدة الأولى: الغلاف المائي\nالدرس الثالث: توازن الأنظمة المائية\nمحتوى درس مختلف في الوحدة الأولى لا ينتمي للوحدة الثانية.',
    '--- [صفحة 11] ---\nتابع الدرس الثالث في الوحدة الأولى فقط.',
  ];

  // Unit 2 Lesson 2 (neighboring lesson before)
  const unit2Lesson2Pages = [
    '--- [صفحة 38] ---\nالوحدة الثانية: الغلاف الجوي\nالدرس الثاني: طبقات الغلاف الجوي\nتروبوسفير وستراتوسفير — درس مجاور سابق.',
    '--- [صفحة 39] ---\nتابع طبقات الغلاف الجوي — درس مجاور سابق.',
  ];

  // Unit 2 Lesson 3: 26 sequential pages (> old 11/12/24 caps!)
  const unit2Lesson3Pages = Array.from({ length: 26 }, (_, idx) => {
    const pageNum = 40 + idx;
    if (idx === 0) {
      return `--- [صفحة ${pageNum}] ---\nالدرس الثالث: الرطوبة والضغط الجوي\nمقدمة الضغط الجوي والبارومتر صفحة ${pageNum}.`;
    }
    if (idx === 25) {
      return `--- [صفحة ${pageNum}] ---\nخاتمة الدرس الثالث: أنواع الرياح والتطبيقات النهائية صفحة ${pageNum}.`;
    }
    return `--- [صفحة ${pageNum}] ---\nتابع الرطوبة والضغط الجوي — محور رقم ${idx + 1} صفحة ${pageNum}.`;
  });

  // Unit 2 Lesson 4 (neighboring lesson after)
  const unit2Lesson4Pages = [
    '--- [صفحة 66] ---\nالدرس الرابع: التغيرات المناخية\nالاحتباس الحراري — درس مجاور لاحق يجب استبعاده.',
  ];

  const bookContent = [
    ...unit1Pages,
    ...unit2Lesson2Pages,
    ...unit2Lesson3Pages,
    ...unit2Lesson4Pages,
  ].join('\n\n');

  const bookSource: SourceItem = {
    id: 'src_sci_book',
    subjectId: 'science',
    title: 'كتاب العلوم المتكاملة',
    type: 'ministry_book',
    content: bookContent,
    charCount: bookContent.length,
    active: true,
    createdAt: '2026-12-15T00:00:00Z',
  };

  const ytLesson3: SourceItem = {
    id: 'src_yt_l3',
    subjectId: 'science',
    title: 'شرح الدرس الثالث الرطوبة والضغط الجوي كامل',
    type: 'video_link',
    sourceUrl: 'https://www.youtube.com/watch?v=sciLesson301',
    content: '[01:20] شرح البارومتر.\n[14:55] تريكة أنواع الرياح في نهاية الدرس الثالث.',
    charCount: 90,
    active: true,
    createdAt: '2026-12-15T00:00:00Z',
  };

  const ytOtherLesson: SourceItem = {
    id: 'src_yt_l4',
    subjectId: 'science',
    title: 'شرح الدرس الرابع التغيرات المناخية',
    type: 'video_link',
    sourceUrl: 'https://www.youtube.com/watch?v=sciLesson401',
    content: '[02:10] الاحتباس الحراري في الدرس الرابع.',
    charCount: 45,
    active: true,
    createdAt: '2026-12-15T00:00:00Z',
  };

  const collected = collectFormattedActiveSourcesForResearch({
    activeSources: [bookSource, ytLesson3, ytOtherLesson],
    branchTitle: 'الوحدة الثانية: الغلاف الجوي',
    lessonTitle: 'الدرس الثالث: الرطوبة والضغط الجوي',
    exactLessonScoped: true,
  });

  // Must include ALL 26 sequential pages (page 40 through page 65) in ascending order!
  assert.ok(collected.sourcesText.includes('صفحة 40]'));
  assert.ok(collected.sourcesText.includes('صفحة 52]'));
  assert.ok(collected.sourcesText.includes('صفحة 65]'));
  assert.ok(collected.sourcesText.includes('خاتمة الدرس الثالث: أنواع الرياح والتطبيقات النهائية صفحة 65'));
  assert.ok(collected.sourcesText.indexOf('صفحة 40]') < collected.sourcesText.indexOf('صفحة 65]'));

  // Must include linked Lesson 3 YouTube transcript with timestamps
  assert.ok(collected.sourcesText.includes('[14:55] تريكة أنواع الرياح'));

  // Must EXCLUDE Unit 1 Lesson 3, Unit 2 Lesson 2, Unit 2 Lesson 4 pages, and Lesson 4 YouTube video!
  assert.equal(collected.sourcesText.includes('توازن الأنظمة المائية'), false);
  assert.equal(collected.sourcesText.includes('درس مجاور سابق'), false);
  assert.equal(collected.sourcesText.includes('درس مجاور لاحق يجب استبعاده'), false);
  assert.equal(collected.sourcesText.includes('الاحتباس الحراري في الدرس الرابع'), false);
});

test('filterSourcesForExactUnitAndLesson and collectFormattedActiveSourcesForResearch strictly stop cross-unit mixing on generic words like Physical or System', async () => {
  const { filterSourcesForExactUnitAndLesson } = await import('./sourceLookup.ts');

  const multiUnitBook: SourceItem = {
    id: 'src_moasser_full',
    subjectId: 'science',
    title: 'El-Moasser Integrated Science',
    type: 'ministry_book',
    content: [
      '--- [صفحة 12] ---\nUnit 1: Aquatic Ecosystem\nLesson 3: Physical Properties of Water\nUNIT1_AQUATIC_LEAK_MARKER: Density and buoyancy of water in Unit 1.',
      '--- [صفحة 13] ---\nContinuation of Physical Properties in Aquatic System — UNIT1_PAGE13_MARKER.',
      '--- [صفحة 282] ---\nUnit 2: Atmospheric System\nLesson 3: Physical Factors in the Atmosphere\nPage 282 start: Atmospheric pressure and solar radiation.',
      '--- [صفحة 283] ---\nPage 283: Temperature scales t_F = (1.8 * t_C) + 32 and Kelvin scale.',
      '--- [صفحة 284] ---\nPage 284: Wave speed V = f * lambda and electromagnetic spectrum.',
      '--- [صفحة 285] ---\nPage 285: Wind systems and humidity closing notes.',
      '--- [صفحة 286] ---\nLesson 4: Climate Change\nUNIT2_LESSON4_MARKER: Greenhouse gases.',
    ].join('\n\n'),
    charCount: 800,
    active: true,
    createdAt: '2026-12-15T00:00:00Z',
  };

  const unit1OnlyPdf: SourceItem = {
    id: 'src_u1_only',
    subjectId: 'science',
    title: 'Unit 1 Summary - Physical System',
    type: 'summary_sheet',
    content: '--- [صفحة 1] ---\nUnit 1: Aquatic Ecosystem\nUNIT1_SEPARATE_PDF_MARKER\n--- [صفحة 2] ---\nWater density.',
    charCount: 120,
    active: true,
    createdAt: '2026-12-15T00:00:00Z',
  };

  const ytUnit1: SourceItem = {
    id: 'src_yt_u1',
    subjectId: 'science',
    title: 'Unit 1 Lesson 3 Physical Properties of Aquatic System',
    type: 'video_link',
    sourceUrl: 'https://www.youtube.com/watch?v=unit1Vid123',
    content: '[01:00] UNIT1_YT_MARKER aquatic density.',
    charCount: 60,
    active: true,
    createdAt: '2026-12-15T00:00:00Z',
  };

  const ytUnit2Lesson3: SourceItem = {
    id: 'src_yt_u2_l3',
    subjectId: 'science',
    title: 'Unit 2 Lesson 3 Atmospheric System Physical Factors',
    type: 'video_link',
    sourceUrl: 'https://www.youtube.com/watch?v=zaqwp-8MPk1',
    content: '[02:15] UNIT2_YT_VALID_MARKER Fahrenheit conversion and atmospheric pressure.',
    charCount: 80,
    active: true,
    createdAt: '2026-12-15T00:00:00Z',
  };

  const ytUnrelated: SourceItem = {
    id: 'src_yt_unrelated',
    subjectId: 'science',
    title: 'General Biology Revision Cell Organelles',
    type: 'video_link',
    sourceUrl: 'https://www.youtube.com/watch?v=unrelVid123',
    content: '[03:00] UNRELATED_YT_MARKER mitochondria and ribosomes.',
    charCount: 65,
    active: true,
    createdAt: '2026-12-15T00:00:00Z',
  };

  const scoped = filterSourcesForExactUnitAndLesson({
    activeSources: [multiUnitBook, unit1OnlyPdf, ytUnit1, ytUnit2Lesson3, ytUnrelated],
    branchTitle: 'Unit 2: Atmospheric System',
    lessonTitle: 'Lesson 3: Physical Factors in the Atmosphere',
  });

  const scopedIds = scoped.map((s) => s.id);
  assert.ok(scopedIds.includes('src_moasser_full'));
  assert.ok(scopedIds.includes('src_yt_u2_l3'));
  assert.equal(scopedIds.includes('src_u1_only'), false);
  assert.equal(scopedIds.includes('src_yt_u1'), false);
  assert.equal(scopedIds.includes('src_yt_unrelated'), false);

  const collected = collectFormattedActiveSourcesForResearch({
    activeSources: scoped,
    branchTitle: 'Unit 2: Atmospheric System',
    lessonTitle: 'Lesson 3: Physical Factors in the Atmosphere',
    exactLessonScoped: true,
  });

  // Must load all sequential Unit 2 Lesson 3 pages (282, 283, 284, 285) in ascending order + Unit 2 YouTube transcript
  assert.ok(collected.sourcesText.includes('صفحة 282]'));
  assert.ok(collected.sourcesText.includes('صفحة 283]'));
  assert.ok(collected.sourcesText.includes('صفحة 284]'));
  assert.ok(collected.sourcesText.includes('صفحة 285]'));
  assert.ok(collected.sourcesText.indexOf('صفحة 282]') < collected.sourcesText.indexOf('صفحة 283]'));
  assert.ok(collected.sourcesText.indexOf('صفحة 283]') < collected.sourcesText.indexOf('صفحة 285]'));
  assert.ok(collected.sourcesText.includes('UNIT2_YT_VALID_MARKER'));

  // Must NEVER pull Unit 1 pages or Lesson 4 pages or unrelated transcripts
  assert.equal(collected.sourcesText.includes('UNIT1_AQUATIC_LEAK_MARKER'), false);
  assert.equal(collected.sourcesText.includes('UNIT1_PAGE13_MARKER'), false);
  assert.equal(collected.sourcesText.includes('UNIT2_LESSON4_MARKER'), false);
  assert.equal(collected.sourcesText.includes('UNIT1_YT_MARKER'), false);
  assert.equal(collected.sourcesText.includes('UNRELATED_YT_MARKER'), false);
});







