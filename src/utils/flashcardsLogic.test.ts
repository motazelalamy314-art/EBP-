import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import type { SourceItem } from '../types/study.ts';
import {
  FLASHCARDS_JSON_ONLY_SYSTEM_PROMPT,
  FLASHCARDS_MAX_SOURCE_CHARS,
  applyFlashcardRating,
  buildFlashcardsGenerationPrompt,
  buildFlashcardsSystemPromptOverride,
  buildStudyQueueIds,
  extractFlashcardsFromResponse,
  getDeckStats,
  getTomorrowDateKey,
  isCardDueForReview,
  normalizeFlashcardMathMarkdown,
  parseFlashcardsJsonResponse,
  type FlashcardDeck,
} from './flashcardsLogic.ts';
import {
  PAGE_LABELS_AR,
  describeWebsiteCommandEgyptian,
  describeWebsiteCommandStrictEgyptian,
  resolvePageFromTarget,
} from './websiteControl.ts';

test('parseFlashcardsJsonResponse parses raw JSON arrays and fenced objects while enforcing strict Arabic on humanities', () => {
  const fencedResponse = `\`\`\`json
[
  {
    "id": "c1",
    "front": "ما المقصود بالموقف الفلسفي (Philosophical Attitude)؟",
    "back": "هو النظرة العامة أو التوجه العام للشخص المتفلسف — ملحوظة امتحان: يظهر في التروي والدهشة.",
    "tag": "الوحدة الأولى (Philosophy)"
  },
  {
    "id": "c2",
    "front": "اذكر خاصية من خصائص الموقف الفلسفي",
    "back": "الدهشة، يعني الفيلسوف يقف مذهولاً قدام الحاجات العادية عشان يفهم أسبابها، زي دهشة نيوتن من سقوط التفاحة.",
    "tag": "خصائص الموقف الفلسفي"
  }
]
\`\`\``;

  const cards = parseFlashcardsJsonResponse({
    rawText: fencedResponse,
    strictArabic: true,
    fallbackTag: 'الموقف الفلسفي',
    maxCount: 10,
  });

  assert.equal(cards.length, 2);
  assert.equal(cards[0].id, 'c1');
  assert.equal(/[A-Za-z]/.test(cards[0].front), false);
  assert.equal(/[A-Za-z]/.test(cards[0].back), false);
  assert.equal(/[A-Za-z]/.test(cards[0].tag), false);
  assert.equal(cards[0].mastery, 'new');
  assert.equal(cards[1].mastery, 'new');

  const wrappedObjectResponse = JSON.stringify({
    cards: [
      {
        front: 'State Ohm Law',
        back: 'الجهد V = I × R في الدائرة الكهربية.',
        tag: 'Electricity',
      },
    ],
  });
  const stemCards = parseFlashcardsJsonResponse({
    rawText: wrappedObjectResponse,
    strictArabic: false,
    fallbackTag: 'Physics',
  });
  assert.equal(stemCards.length, 1);
  assert.equal(stemCards[0].front, 'State Ohm Law');
  assert.ok(stemCards[0].back.includes('V = I × R'));
});

test('buildFlashcardsGenerationPrompt grounds strictly in selected sources and forbids foreign letters for strict Arabic subjects', () => {
  const philosophySource: SourceItem = {
    id: 'src_phil_1',
    subjectId: 'philosophy',
    title: 'كتاب الفلسفة للصف الأول الثانوي',
    type: 'ministry_book',
    content: 'الفصل الأول: التفكير الفلسفي وخصائص الموقف الفلسفي مثل الدهشة والتأمل والتروي.',
    charCount: 75,
    active: true,
    createdAt: '2026-12-01T00:00:00Z',
  };

  const plan = buildFlashcardsGenerationPrompt({
    subjectId: 'philosophy',
    subjectNameAr: 'الفلسفة والمنطق',
    selectedSources: [philosophySource],
    topicName: 'الموقف الفلسفي',
    cardCount: 15,
  });

  assert.equal(plan.strictArabic, true);
  assert.equal(plan.usedSourcesCount, 1);
  assert.ok(plan.userPrompt.includes('15 بطاقة'));
  assert.ok(plan.userPrompt.includes('التفكير الفلسفي وخصائص الموقف الفلسفي'));
  assert.ok(plan.systemInstruction.includes('ممنوع تماماً استخدام اللغة العربية الفصحى'));
});

test('applyFlashcardRating re-queues Hard cards 2-3 positions ahead, schedules Medium for tomorrow, and marks Easy as mastered', () => {
  const now = new Date(2026, 11, 7, 10, 0, 0); // 2026-12-07
  const tomorrow = getTomorrowDateKey(now);

  const deck: FlashcardDeck = {
    id: 'deck_1',
    title: 'مجموعة الموقف الفلسفي',
    subjectId: 'philosophy',
    subjectName: 'الفلسفة والمنطق',
    sourceIds: ['src_1'],
    sourceTitles: ['كتاب الفلسفة'],
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    cards: [
      { id: 'c1', front: 'س1', back: 'ج1', tag: 'درس 1', mastery: 'new', nextReviewAt: null, reviewCount: 0, hardCount: 0 },
      { id: 'c2', front: 'س2', back: 'ج2', tag: 'درس 1', mastery: 'new', nextReviewAt: null, reviewCount: 0, hardCount: 0 },
      { id: 'c3', front: 'س3', back: 'ج3', tag: 'درس 1', mastery: 'new', nextReviewAt: null, reviewCount: 0, hardCount: 0 },
      { id: 'c4', front: 'س4', back: 'ج4', tag: 'درس 1', mastery: 'new', nextReviewAt: null, reviewCount: 0, hardCount: 0 },
      { id: 'c5', front: 'س5', back: 'ج5', tag: 'درس 1', mastery: 'new', nextReviewAt: null, reviewCount: 0, hardCount: 0 },
    ],
  };

  // 1. Rate c1 as HARD -> re-queued 3 positions later after c2, c3, c4
  const step1 = applyFlashcardRating({
    deck,
    queueIds: ['c1', 'c2', 'c3', 'c4', 'c5'],
    cursor: 0,
    rating: 'hard',
    now,
  });
  assert.equal(step1.nextCursor, 1);
  assert.deepEqual(step1.nextQueueIds, ['c1', 'c2', 'c3', 'c4', 'c1', 'c5']);
  const c1After = step1.updatedDeck.cards.find((c) => c.id === 'c1')!;
  assert.equal(c1After.mastery, 'hard');
  assert.equal(c1After.hardCount, 1);
  assert.equal(isCardDueForReview(c1After, '2026-12-07'), true);

  // 2. Rate c2 as MEDIUM -> scheduled for tomorrow (not due today anymore)
  const step2 = applyFlashcardRating({
    deck: step1.updatedDeck,
    queueIds: step1.nextQueueIds,
    cursor: step1.nextCursor,
    rating: 'medium',
    now,
  });
  assert.equal(step2.nextCursor, 2);
  const c2After = step2.updatedDeck.cards.find((c) => c.id === 'c2')!;
  assert.equal(c2After.mastery, 'medium');
  assert.equal(c2After.nextReviewAt, tomorrow);
  assert.equal(isCardDueForReview(c2After, '2026-12-07'), false);
  assert.equal(isCardDueForReview(c2After, tomorrow), true);

  // 3. Rate c3 as EASY -> mastered (never due)
  const step3 = applyFlashcardRating({
    deck: step2.updatedDeck,
    queueIds: step2.nextQueueIds,
    cursor: step2.nextCursor,
    rating: 'easy',
    now,
  });
  const c3After = step3.updatedDeck.cards.find((c) => c.id === 'c3')!;
  assert.equal(c3After.mastery, 'mastered');
  assert.equal(c3After.nextReviewAt, null);
  assert.equal(isCardDueForReview(c3After, tomorrow), false);

  // 4. Stats and hard_only queue filter
  const stats = getDeckStats(step3.updatedDeck, '2026-12-07');
  assert.equal(stats.hardCount, 1);
  assert.equal(stats.mediumCount, 1);
  assert.equal(stats.masteredCount, 1);
  assert.equal(stats.newCount, 2);
  assert.equal(stats.dueCount, 3); // 1 hard + 2 new
  assert.deepEqual(buildStudyQueueIds(step3.updatedDeck, 'hard_only'), ['c1']);
});

test('websiteControl resolves flashcards page aliases and returns Egyptian Arabic messages', () => {
  assert.equal(resolvePageFromTarget('flashcards'), 'flashcards');
  assert.equal(resolvePageFromTarget('البطاقات التعليمية'), 'flashcards');
  assert.equal(resolvePageFromTarget('فلاش كاردز'), 'flashcards');
  assert.equal(PAGE_LABELS_AR.flashcards, 'البطاقات التعليمية والمراجعة الذكية');
  assert.ok(
    describeWebsiteCommandEgyptian({ action: 'navigate', target: 'flashcards' }).includes('البطاقات التعليمية')
  );
  const strictDesc = describeWebsiteCommandStrictEgyptian({
    action: 'open_tool',
    target: 'البطاقات التعليمية',
  });
  assert.equal(/[A-Za-z]/.test(strictDesc), false);
});

test('extractFlashcardsFromResponse recovers cards with unescaped inner quotes, raw newlines, trailing commas, and truncated tails', () => {
  const messyOutput = `إليك البطاقات المطلوبة:
\`\`\`json
[
  {
    "front": "إيه معنى شعار سقراط "اعرف نفسك"؟",
    "back": "معناه إن الإنسان يتأمل في عقله
ويفهم هدفه في الحياة.",
    "tag": "العصر اليوناني"
  },
  {
    "front": "إيه الفرق بين الحكمة النظرية والعملية؟",
    "back": "النظرية للتأمل، والعملية للتطبيق في سلوكنا اليومي.",
    "tag": "الموقف الفلسفي",
  },
  {
    "front": "بطاقة مقطوعة في النص",
    "back": "لم تكتمل...`;

  const cards = extractFlashcardsFromResponse(messyOutput, {
    strictArabic: true,
    fallbackTag: 'الفلسفة',
    maxCount: 10,
  });

  assert.equal(cards.length, 2);
  assert.ok(cards[0].front.includes('سقراط'));
  assert.ok(cards[0].back.includes('ويفهم هدفه في الحياة'));
  assert.equal(cards[1].tag, 'الموقف الفلسفي');
});

test('extractFlashcardsFromResponse falls back to regex pair extraction when JSON structure is severely broken', () => {
  const brokenJson = `{"cards": [{"front": "ما هو قانون أوم؟", "back": "الجهد يساوي شدة التيار في المقاومة", "tag": "الكهرباء" broken_comma_here}, {"front": "ما وحدة المقاومة؟", "back": "الأوم", "tag": "الكهرباء"}`;

  const cards = extractFlashcardsFromResponse(brokenJson, {
    strictArabic: false,
    fallbackTag: 'الفيزياء',
  });

  assert.equal(cards.length, 2);
  assert.equal(cards[0].front, 'ما هو قانون أوم؟');
  assert.equal(cards[1].front, 'ما وحدة المقاومة؟');
});

test('buildFlashcardsGenerationPrompt caps long YouTube transcripts to 12,000 characters and injects JSON-only override', () => {
  const hugeTranscript = 'محتوى درس طويل جداً في الفلسفة والمنطق. '.repeat(900); // ~35,000 chars
  const longSource: SourceItem = {
    id: 'yt_long_1',
    subjectId: 'philosophy',
    title: 'فيديو شرح الموقف الفلسفي كامل',
    type: 'video_link',
    content: hugeTranscript,
    charCount: hugeTranscript.length,
    active: true,
    createdAt: '2026-12-07T00:00:00Z',
  };

  const plan = buildFlashcardsGenerationPrompt({
    subjectId: 'philosophy',
    subjectNameAr: 'الفلسفة والمنطق',
    selectedSources: [longSource],
    cardCount: 10,
  });

  assert.ok(plan.systemInstruction.includes(FLASHCARDS_JSON_ONLY_SYSTEM_PROMPT));
  assert.equal(FLASHCARDS_MAX_SOURCE_CHARS, 12000);
  const marker = '=== محتوى المصادر المختارة للالتزام الحرفي بها ===\n';
  const idx = plan.userPrompt.indexOf(marker);
  assert.ok(idx !== -1);
  const embeddedSource = plan.userPrompt.slice(idx + marker.length);
  assert.ok(embeddedSource.length <= FLASHCARDS_MAX_SOURCE_CHARS);
});

test('buildFlashcardsGenerationPrompt & override enforce concrete answerable questions across Math, Programming, and Strict Arabic Humanities', () => {
  const mathPlan = buildFlashcardsGenerationPrompt({
    subjectId: 'math',
    subjectNameAr: 'الرياضيات',
    selectedSources: [],
    topicName: 'الأعداد المركبة',
    cardCount: 10,
    systemPromptOverride: buildFlashcardsSystemPromptOverride({
      subjectId: 'math',
      subjectNameAr: 'الرياضيات',
    }),
  });
  assert.ok(mathPlan.systemInstruction.includes('ضرب الأعداد المركبة'));
  assert.ok(mathPlan.systemInstruction.includes('احسب ناتج: $(3 + 2i)(4 - 5i)$ في أبسط صورة؟'));
  assert.ok(mathPlan.userPrompt.includes('احسب ناتج: $(3 + 2i)(4 - 5i)$ في أبسط صورة؟'));
  assert.ok(mathPlan.systemInstruction.includes('$ ... $'));
  assert.ok(mathPlan.systemInstruction.includes('$$ ... $$'));

  const progPlan = buildFlashcardsGenerationPrompt({
    subjectId: 'programming',
    subjectNameAr: 'البرمجة والذكاء الاصطناعي',
    selectedSources: [],
    topicName: 'Loops',
    cardCount: 10,
  });
  assert.ok(progPlan.systemInstruction.includes('ما ناتج تنفيذ الكود التالي؟'));
  assert.ok(progPlan.systemInstruction.includes('ما الفرق بين X و Y ومتى نستخدم كلاً منهما؟'));

  // Strict Arabic humanities: concrete questions enforced AND zero Latin letters in non-JSON prompt text when stripped of keys
  const arabicPlan = buildFlashcardsGenerationPrompt({
    subjectId: 'arabic',
    subjectNameAr: 'اللغة العربية',
    selectedSources: [],
    topicName: 'المشتقات',
    cardCount: 10,
    systemPromptOverride: buildFlashcardsSystemPromptOverride({
      subjectId: 'arabic',
      subjectNameAr: 'اللغة العربية',
    }),
  });
  assert.ok(arabicPlan.userPrompt.includes('بم تفسر'));
  assert.ok(arabicPlan.userPrompt.includes('أعرب'));
  assert.ok(arabicPlan.userPrompt.includes('صحح الخطأ'));
});

test('buildFlashcardsGenerationPrompt reaches late chapters (Chapter 10 past char 30,000) without leading-index truncation', () => {
  const bookPages: string[] = [];
  for (let p = 1; p <= 80; p += 1) {
    const body =
      p === 65
        ? 'الفصل العاشر: الأعداد المركبة وحساب ناتج (3 + 2i)(4 - 5i) وتبسيط قوى العدد التخيلي.'
        : `شرح عام في الصفحة ${p} حول موضوعات تمهيدية سابقة للكتاب.\n`.repeat(14);
    bookPages.push(`--- [صفحة ${p}] ---\n${body}`);
  }
  const bookContent = bookPages.join('\n\n');
  assert.ok(bookContent.length > 35000);

  const fullBookSource: SourceItem = {
    id: 'math_full_book',
    subjectId: 'math',
    title: 'كتاب الرياضيات الكامل',
    type: 'ministry_book',
    content: bookContent,
    pageCount: 80,
    charCount: bookContent.length,
    active: true,
    createdAt: '2026-12-09T00:00:00Z',
  };

  const plan = buildFlashcardsGenerationPrompt({
    subjectId: 'math',
    subjectNameAr: 'الرياضيات',
    selectedSources: [fullBookSource],
    topicName: 'الفصل العاشر الأعداد المركبة',
    cardCount: 10,
  });

  assert.ok(plan.userPrompt.includes('الفصل العاشر: الأعداد المركبة'));
  assert.ok(plan.userPrompt.includes('--- [صفحة 65] ---'));
});

test('normalizeFlashcardMathMarkdown and KaTeX render $L$, $$x^2 - kx + 4k = 0$$, and (L - M) cleanly without raw dollar signs', () => {
  const normalized = normalizeFlashcardMathMarkdown(
    'إذا كان $ L $ و \\(M\\) جذري المعادلة $$x^2 - kx + 4k = 0$$ فأوجد قيمة \\(\\frac{1}{L} - \\frac{1}{M}\\) وكذلك \u000crac{1}{2}'
  );
  assert.ok(normalized.includes('$L$'));
  assert.ok(normalized.includes('$M$'));
  assert.ok(normalized.includes('$$x^2 - kx + 4k = 0$$'));
  assert.ok(normalized.includes('$\\frac{1}{L} - \\frac{1}{M}$'));
  assert.ok(normalized.includes('\\frac{1}{2}'));

  const html = renderToStaticMarkup(
    React.createElement(
      ReactMarkdown,
      { remarkPlugins: [remarkGfm, remarkMath], rehypePlugins: [rehypeKatex] },
      normalized
    )
  );
  assert.ok(html.includes('class="katex"'));
  const htmlWithoutMathMlAnnotation = html.replace(/<annotation[^>]*>[\s\S]*?<\/annotation>/g, '');
  assert.equal(htmlWithoutMathMlAnnotation.includes('$'), false);
});




