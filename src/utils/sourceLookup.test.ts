import test from 'node:test';
import assert from 'node:assert/strict';
import type { SourceItem } from '../types/study.ts';
import {
  DEFAULT_YOUTUBE_TRANSCRIPT_TIMEOUT_MS,
  DEFAULT_STUDY_SOURCE_MAX_CHARS,
  FULL_BOOK_SAMPLING_NOTE,
  buildYouTubeSearchSelectionDraft,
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




