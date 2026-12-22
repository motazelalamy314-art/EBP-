import test from 'node:test';
import assert from 'node:assert/strict';
import type { SourceItem } from '../types/study';
import {
  SOURCE_LESSON_VERIFY_CACHE_KEY,
  classifyBookPageNoise,
  filterSubstantiveMatchedPages,
  computeSourceFingerprint,
  buildSourceLessonCacheKey,
  sliceSourceContentToMatchedPages,
  readCachedLessonVerification,
  verifySourcesForLessonClient,
} from './sourceLessonVerifier';
import { buildModeSystemPrompt } from './studyLogic';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => {
      map.clear();
    },
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    get length() {
      return map.size;
    },
  };
}

function makeSource(overrides: Partial<SourceItem> & Pick<SourceItem, 'id' | 'title' | 'content'>): SourceItem {
  return {
    subjectId: 'math',
    type: 'ministry_book',
    charCount: overrides.content.length,
    createdAt: '2026-12-01T00:00:00.000Z',
    active: true,
    ...overrides,
  };
}

test('computeSourceFingerprint and buildSourceLessonCacheKey stay stable for identical source and change on content edit', () => {
  const srcA = makeSource({
    id: 'src-geo',
    title: 'Geometry Review',
    content: 'Angle bisector divides the opposite side proportionally.',
  });
  const srcASame = makeSource({
    id: 'src-geo',
    title: 'Geometry Review',
    content: 'Angle bisector divides the opposite side proportionally.',
  });
  const srcAEdited = makeSource({
    id: 'src-geo',
    title: 'Geometry Review',
    content: 'Angle bisector divides the opposite side proportionally (updated note).',
  });

  assert.equal(computeSourceFingerprint(srcA), computeSourceFingerprint(srcASame));
  assert.notEqual(computeSourceFingerprint(srcA), computeSourceFingerprint(srcAEdited));

  const key1 = buildSourceLessonCacheKey({
    source: srcA,
    subject: 'Mathematics',
    branchTitle: 'Geometry',
    lessonTitle: 'Angle Bisectors',
  });
  const key2 = buildSourceLessonCacheKey({
    source: srcASame,
    subject: '  mathematics ',
    branchTitle: 'geometry',
    lessonTitle: 'angle   bisectors',
  });
  const key3 = buildSourceLessonCacheKey({
    source: srcAEdited,
    subject: 'Mathematics',
    branchTitle: 'Geometry',
    lessonTitle: 'Angle Bisectors',
  });

  assert.equal(key1, key2);
  assert.notEqual(key1, key3);
});

test('sliceSourceContentToMatchedPages keeps ONLY matched book pages without mutating original content', () => {
  const original = [
    '--- [صفحة 10] ---',
    'Complex and imaginary numbers: i^2 = -1.',
    '',
    '--- [صفحة 44] ---',
    'Interior angle bisector theorem: AB / AC = BD / DC.',
    '',
    '--- [صفحة 45] ---',
    'Exterior angle bisector theorem and worked examples.',
    '',
    '--- [صفحة 90] ---',
    'Quadratic discriminant b^2 - 4ac.',
  ].join('\n');

  const sliced = sliceSourceContentToMatchedPages(original, [44, 45]);

  assert.ok(sliced.includes('صفحة 44'));
  assert.ok(sliced.includes('Interior angle bisector theorem'));
  assert.ok(sliced.includes('صفحة 45'));
  assert.ok(sliced.includes('Exterior angle bisector theorem'));
  assert.equal(sliced.includes('Complex and imaginary numbers'), false);
  assert.equal(sliced.includes('Quadratic discriminant'), false);

  // Original string must remain intact
  assert.ok(original.includes('Complex and imaginary numbers'));
  assert.ok(original.includes('Quadratic discriminant'));
});

test('verifySourcesForLessonClient excludes containsLesson:false, slices multi-page matches + images in memory, and caches results in isolated localStorage key', async () => {
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const memStorage = createMemoryStorage();
  (globalThis as { localStorage?: Storage }).localStorage = memStorage as unknown as Storage;

  try {
    const multiPageBook = makeSource({
      id: 'book-math-1',
      title: 'El-Moasser Math',
      content: [
        '--- [صفحة 12] ---',
        'Complex numbers i^2 = -1 and quadratic equations.',
        '',
        '--- [صفحة 52] ---',
        'Angle bisectors of a triangle: interior bisector ratio.',
        '',
        '--- [صفحة 53] ---',
        'Exterior angle bisector examples.',
      ].join('\n'),
      images: [
        { id: 'img-12', pageNumber: 12, label: 'p12', dataUrl: 'data:image/png;base64,AAA' },
        { id: 'img-52', pageNumber: 52, label: 'p52', dataUrl: 'data:image/png;base64,BBB' },
        { id: 'img-53', pageNumber: 53, label: 'p53', dataUrl: 'data:image/png;base64,CCC' },
      ],
    });

    const unrelatedReview = makeSource({
      id: 'review-algebra',
      title: 'Final Revision PDF',
      content: 'Complex and imaginary numbers, quadratic discriminants, and trig conversions.',
    });

    let fetchCount = 0;
    const mockFetch = (async () => {
      fetchCount += 1;
      return new Response(
        JSON.stringify({
          ok: true,
          fallbackUsed: false,
          results: [
            {
              sourceId: 'book-math-1',
              containsLesson: true,
              confidence: 0.96,
              matchedPages: [52, 53],
              relevantExcerpt: 'Angle bisectors of a triangle',
              reason: 'الكتاب يشرح درس منصف الزاوية في صفحتي 52 و53.',
            },
            {
              sourceId: 'review-algebra',
              containsLesson: false,
              confidence: 0.98,
              matchedPages: [],
              relevantExcerpt: '',
              reason: 'الملف يغطي الأعداد المركبة وحساب المثلثات فقط.',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const first = await verifySourcesForLessonClient({
      subject: 'Mathematics',
      branchTitle: 'Geometry',
      lessonTitle: 'Angle Bisectors',
      sources: [multiPageBook, unrelatedReview],
      fetchFn: mockFetch,
    });

    assert.equal(fetchCount, 1);
    assert.equal(first.fromCacheCount, 0);
    assert.equal(first.checkedRemoteCount, 2);
    assert.equal(first.fallbackUsed, false);
    assert.equal(first.verifiedSources.length, 1);
    assert.equal(first.excludedSources.length, 1);
    assert.equal(first.excludedSources[0].source.id, 'review-algebra');

    // Verified source is sliced strictly to matched pages & images IN MEMORY
    const verified = first.verifiedSources[0];
    assert.ok(verified.content.includes('صفحة 52'));
    assert.ok(verified.content.includes('صفحة 53'));
    assert.equal(verified.content.includes('Complex numbers'), false);
    assert.deepEqual(
      verified.images?.map((i) => i.pageNumber),
      [52, 53]
    );

    // Original source object MUST NOT be mutated
    assert.ok(multiPageBook.content.includes('Complex numbers'));
    assert.equal(multiPageBook.images?.length, 3);

    // Cache is persisted in the isolated key
    assert.ok(memStorage.getItem(SOURCE_LESSON_VERIFY_CACHE_KEY));

    // Second call with identical sources & lesson hits cache with 0 remote requests
    const second = await verifySourcesForLessonClient({
      subject: 'Mathematics',
      branchTitle: 'Geometry',
      lessonTitle: 'Angle Bisectors',
      sources: [multiPageBook, unrelatedReview],
      fetchFn: mockFetch,
    });
    assert.equal(fetchCount, 1);
    assert.equal(second.fromCacheCount, 2);
    assert.equal(second.checkedRemoteCount, 0);
    assert.equal(second.verifiedSources.length, 1);
    assert.equal(second.excludedSources.length, 1);

    // Synchronous cache reader reflects exact cached state
    const cachedSnap = readCachedLessonVerification({
      subject: 'Mathematics',
      branchTitle: 'Geometry',
      lessonTitle: 'Angle Bisectors',
      sources: [multiPageBook, unrelatedReview],
    });
    assert.equal(cachedSnap.hasAllCached, true);
    assert.equal(cachedSnap.verifiedSources.length, 1);
    assert.equal(cachedSnap.excludedSources.length, 1);
  } finally {
    (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
  }
});

test('buildModeSystemPrompt adds strict lesson scope block for selected lessons (STEM and strict-Arabic) and omits it when no lesson is selected', () => {
  const stemPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: 'مدرس رياضيات',
    subjectNameAr: 'الرياضيات',
    subjectId: 'math',
    isStrictArabicFlag: false,
    activeSources: [],
    branchTitle: 'Geometry',
    lessonTitle: 'Angle Bisectors',
    specificPart: 'Interior Bisector Theorem',
  });
  assert.ok(stemPrompt.includes('نطاق الدرس الصارم'));
  assert.ok(stemPrompt.includes('Angle Bisectors'));
  assert.ok(stemPrompt.includes('Geometry'));
  assert.ok(stemPrompt.includes('Interior Bisector Theorem'));
  assert.ok(stemPrompt.includes('Complex / Imaginary Numbers'));

  const arabicPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: 'مدرس تاريخ',
    subjectNameAr: 'التاريخ',
    subjectId: 'history',
    isStrictArabicFlag: true,
    activeSources: [],
    branchTitle: 'الوحدة الأولى',
    lessonTitle: 'عصر الدولة القديمة',
  });
  assert.ok(arabicPrompt.includes('نطاق الدرس الصارم'));
  assert.ok(arabicPrompt.includes('عصر الدولة القديمة'));
  // Strict Arabic block must NOT inject English tokens like "Complex / Imaginary Numbers"
  assert.equal(arabicPrompt.includes('Strict Lesson Scope'), false);
  assert.equal(arabicPrompt.includes('Complex / Imaginary Numbers'), false);

  const noLessonPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: 'مدرس رياضيات',
    subjectNameAr: 'الرياضيات',
    subjectId: 'math',
    isStrictArabicFlag: false,
    activeSources: [],
  });
  assert.equal(noLessonPrompt.includes('نطاق الدرس الصارم'), false);
});

test('classifyBookPageNoise and filterSubstantiveMatchedPages reject unit dividers, TOCs, and illegible OCR while keeping substantive lesson pages', () => {
  assert.equal(classifyBookPageNoise('الوحدة الأولى | الفلسفة'), 'cover_or_toc');
  assert.equal(
    classifyBookPageNoise(
      'الفهرس\nالوحدة الأولى: الفلسفة ........ 5\nالوحدة الثانية: القياس ........ 42\nالوحدة الثالثة: الاستدلال ........ 80'
    ),
    'cover_or_toc'
  );
  assert.equal(classifyBookPageNoise('§$#@ %% ___ 12 ^^^ ** ??'), 'illegible');
  assert.equal(classifyBookPageNoise('ص 4'), 'illegible');
  assert.equal(
    classifyBookPageNoise(
      'القياس الأرسطي يتكون من مقدمة كبرى ومقدمة صغرى ونتيجة لازمة عنهما بالضرورة المنطقية.'
    ),
    'ok'
  );
  assert.equal(
    classifyBookPageNoise('Exterior angle bisector examples.'),
    'ok'
  );

  const bookContent = [
    '--- [صفحة 1] ---',
    'الوحدة الأولى | الفلسفة',
    '',
    '--- [صفحة 2] ---',
    'المحتويات\nالدرس الأول ........ 5\nالدرس الثاني ........ 18',
    '',
    '--- [صفحة 3] ---',
    '### $$$ %%% ^^^ &&& ***',
    '',
    '--- [صفحة 44] ---',
    'القياس في المنطق الأرسطي: يتألف القياس من ثلاث قضايا هي المقدمة الكبرى والمقدمة الصغرى والنتيجة.',
  ].join('\n');

  const filtered = filterSubstantiveMatchedPages(bookContent, [1, 2, 3, 44]);
  assert.deepEqual(filtered.keptPages, [44]);
  assert.deepEqual(filtered.removedPages, [1, 2, 3]);
});

test('verifySourcesForLessonClient flips containsLesson to false when all matched pages are cover/TOC/illegible and forwards candidate pageImages', async () => {
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const memStorage = createMemoryStorage();
  (globalThis as { localStorage?: Storage }).localStorage = memStorage as unknown as Storage;

  try {
    const coverOnlyBook = makeSource({
      id: 'logic-book-cover',
      subjectId: 'philosophy',
      title: 'كتاب الفلسفة والمنطق',
      content: [
        '--- [صفحة 1] ---',
        'الوحدة الأولى | الفلسفة',
        '',
        '--- [صفحة 2] ---',
        'الفهرس\nالوحدة الأولى: الفلسفة ........ 5\nدرس القياس ........ 42',
      ].join('\n'),
      images: [
        {
          id: 'img-p1',
          pageNumber: 1,
          label: 'p1',
          dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        },
        {
          id: 'img-p2',
          pageNumber: 2,
          label: 'p2',
          dataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        },
      ],
    });

    const captured: {
      body: {
        sources?: Array<{ pageImages?: Array<{ pageNumber: number; dataUrl: string }> }>;
      } | null;
    } = { body: null };

    const res = await verifySourcesForLessonClient({
      subject: 'الفلسفة والمنطق',
      branchTitle: 'المنطق',
      lessonTitle: 'القياس',
      sources: [coverOnlyBook],
      fetchFn: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        captured.body = JSON.parse(String(init?.body || '{}'));
        return new Response(
          JSON.stringify({
            ok: true,
            fallbackUsed: false,
            results: [
              {
                sourceId: 'logic-book-cover',
                containsLesson: true,
                confidence: 0.88,
                matchedPages: [1, 2],
                relevantExcerpt: 'الوحدة الأولى | الفلسفة',
                reason: 'مذكور في الفهرس',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch,
    });

    assert.equal(captured.body?.sources?.[0]?.pageImages?.length, 2);
    assert.equal(res.verifiedSources.length, 0);
    assert.equal(res.excludedSources.length, 1);
    assert.equal(res.verificationMap['logic-book-cover'].containsLesson, false);
    assert.deepEqual(res.verificationMap['logic-book-cover'].matchedPages, []);
    assert.deepEqual(res.verificationMap['logic-book-cover'].rejectedPages, [1, 2]);
    assert.ok(res.verificationMap['logic-book-cover'].reason.includes('غلاف'));

    // Cached entry read back via verifySourcesForLessonClient & readCachedLessonVerification stays excluded
    const cachedSnap = readCachedLessonVerification({
      subject: 'الفلسفة والمنطق',
      branchTitle: 'المنطق',
      lessonTitle: 'القياس',
      sources: [coverOnlyBook],
    });
    assert.equal(cachedSnap.hasAllCached, true);
    assert.equal(cachedSnap.verifiedSources.length, 0);
    assert.equal(cachedSnap.excludedSources.length, 1);
  } finally {
    (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
  }
});

test('classifyBookPageNoise rejects Azhar-only exercise pages and replacement-char OCR corruption, and verifySourcesForLessonClient forwards siblingLessons', async () => {
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const memStorage = createMemoryStorage();
  (globalThis as { localStorage?: Storage }).localStorage = memStorage as unknown as Storage;

  try {
    assert.equal(
      classifyBookPageNoise(
        'أسئلة خاصة بطلاب الأزهر الشريف\nالسؤال الأول: اختر الإجابة الصحيحة مما بين القوسين\nعلل لما يأتي في ضوء دراستك لمفهوم التفكير.'
      ),
      'non_lesson_exercise'
    );
    assert.equal(
      classifyBookPageNoise('مهارات التفكير \uFFFD\uFFFD\uFFFD نص مشوه غير مقروء'),
      'illegible'
    );

    const philoSource = makeSource({
      id: 'philo-skills-book',
      subjectId: 'philosophy',
      title: 'كتاب الفلسفة أولى ثانوي',
      content: [
        '--- [صفحة 18] ---',
        'أسئلة خاصة بطلاب الأزهر\nاختر الإجابة الصحيحة حول تعريف التفكير.',
        '',
        '--- [صفحة 24] ---',
        'مهارات التفكير الفلسفي: مهارة الشك المنهجي ومهارة النقد ومهارة الحوار والتسامح الفكري.',
      ].join('\n'),
    });

    const captured: { body: { siblingLessons?: string[] } | null } = { body: null };
    const res = await verifySourcesForLessonClient({
      subject: 'الفلسفة والمنطق',
      branchTitle: 'الفلسفة',
      lessonTitle: 'مهارات التفكير الفلسفي',
      siblingLessons: ['تعريف التفكير وأهميته', 'أساليب التفكير'],
      sources: [philoSource],
      fetchFn: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        captured.body = JSON.parse(String(init?.body || '{}'));
        return new Response(
          JSON.stringify({
            ok: true,
            fallbackUsed: false,
            results: [
              {
                sourceId: 'philo-skills-book',
                containsLesson: true,
                confidence: 0.92,
                matchedPages: [18, 24],
                relevantExcerpt: 'مهارات التفكير الفلسفي',
                reason: 'يشرح مهارات التفكير الفلسفي في صفحة 24.',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch,
    });

    assert.deepEqual(captured.body?.siblingLessons, [
      'تعريف التفكير وأهميته',
      'أساليب التفكير',
    ]);
    assert.deepEqual(res.verificationMap['philo-skills-book'].matchedPages, [24]);
    assert.deepEqual(res.verificationMap['philo-skills-book'].rejectedPages, [18]);
  } finally {
    (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
  }
});

