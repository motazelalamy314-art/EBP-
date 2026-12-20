import test from 'node:test';
import assert from 'node:assert/strict';
import type { SourceItem } from '../types/study';
import {
  SOURCE_LESSON_VERIFY_CACHE_KEY,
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
  assert.ok(stemPrompt.includes('Strict Lesson Scope'));
  assert.ok(stemPrompt.includes('Angle Bisectors'));
  assert.ok(stemPrompt.includes('Geometry'));
  assert.ok(stemPrompt.includes('Interior Bisector Theorem'));
  assert.ok(stemPrompt.includes('Complex/Imaginary Numbers'));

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
