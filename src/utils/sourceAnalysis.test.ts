import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCompactCurriculumSourceDigest,
  buildDeepCurriculumPrompt,
  cleanCurriculumTitle,
  extractTableOfContentsSnippet,
  mergeBranchExtractions,
  normalizeArabicKey,
  safeParseAiJson,
  splitSourceIntoChunks,
} from './sourceAnalysis';

test('normalizeArabicKey normalizes diacritics, alef forms, teh marbuta, and spaces', () => {
  assert.equal(normalizeArabicKey('  النَّحْوُ  '), normalizeArabicKey('النحو'));
  assert.equal(normalizeArabicKey('إعراب الأسماء'), normalizeArabicKey('اعراب الاسماء'));
  assert.equal(normalizeArabicKey('البلاغة'), normalizeArabicKey('البلاغه'));
});

test('cleanCurriculumTitle strips TOC dot leaders, trailing page numbers, and bullets', () => {
  assert.equal(
    cleanCurriculumTitle('• Lesson 1: Complex Numbers ...... 14'),
    'Lesson 1: Complex Numbers'
  );
  assert.equal(
    cleanCurriculumTitle('التشبيه البليغ ص 25'),
    'التشبيه البليغ'
  );
});

test('splitSourceIntoChunks preserves full coverage across overlapping chunks', () => {
  const paragraphA = 'الدرس الأول: كان وأخواتها.\n'.repeat(80);
  const paragraphB = 'الدرس الثاني: كاد وأخواتها.\n'.repeat(80);
  const fullText = `${paragraphA}\n\n${paragraphB}`;

  const chunks = splitSourceIntoChunks(fullText, 1200, 150);
  assert.ok(chunks.length > 1);
  assert.ok(chunks[0].includes('كان وأخواتها'));
  assert.ok(chunks[chunks.length - 1].includes('كاد وأخواتها'));
});

test('mergeBranchExtractions combines matching branches, filters noise, and removes duplicate lessons', () => {
  const chunk1 = [
    { title: 'النحو', lessons: ['كان وأخواتها ... 12', 'كاد وأخواتها', 'الفهرس'] },
    { title: 'البلاغة', lessons: ['التشبيه البليغ'] },
    { title: 'Table of Contents', lessons: ['1'] },
  ];
  const chunk2 = [
    { title: 'النَّحْو', lessons: ['كان وأخواتها', 'إن وأخواتها'] },
    { title: 'الأدب', lessons: ['الأدب في العصر الجاهلي'] },
  ];

  const merged = mergeBranchExtractions([chunk1, chunk2]);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].title, 'النحو');
  assert.deepEqual(merged[0].lessons, ['كان وأخواتها', 'كاد وأخواتها', 'إن وأخواتها']);
  assert.deepEqual(merged[1].lessons, ['التشبيه البليغ']);
  assert.deepEqual(merged[2].lessons, ['الأدب في العصر الجاهلي']);
});

test('extractTableOfContentsSnippet captures unit and lesson headings cleanly', () => {
  const text = [
    'Unit 1: Algebra & Relations',
    'Lesson 1: Complex Numbers ..... 5',
    'Some body text describing imaginary unit i.',
    'Unit 2: Trigonometry',
  ].join('\n');

  const toc = extractTableOfContentsSnippet(text);
  assert.ok(toc.includes('Unit 1: Algebra & Relations'));
  assert.ok(toc.includes('Lesson 1: Complex Numbers'));
  assert.ok(toc.includes('Unit 2: Trigonometry'));
});

test('buildDeepCurriculumPrompt enforces strict English branch/lesson names for Language School STEM subjects', () => {
  const prompt = buildDeepCurriculumPrompt({
    subjectNameAr: 'Mathematics',
    subjectId: 'math',
    languageSchoolMode: true,
    chunkText: 'الوحدة الأولى: الأعداد المركبة',
    chunkIndex: 0,
    totalChunks: 2,
    tocOutline: 'Unit 1: Complex Numbers',
  });

  assert.ok(prompt.includes('1 من 2'));
  assert.ok(prompt.includes('باللغة الإنجليزية الأكاديمية فقط'));
  assert.ok(prompt.includes('Unit 1: Complex Numbers'));
  assert.ok(prompt.includes('محلل فهرس صارم'));
  assert.ok(prompt.includes('ممنوع منعاً باتاً'));
});

test('safeParseAiJson parses markdown-fenced JSON responses cleanly', () => {
  const parsed = safeParseAiJson<{ branches: Array<{ title: string; lessons: string[] }> }>(
    '```json\n{"branches":[{"title":"Algebra","lessons":["Complex Numbers"]}]}\n```',
    { branches: [] }
  );
  assert.equal(parsed.branches.length, 1);
  assert.equal(parsed.branches[0].title, 'Algebra');
});

test('cleanCurriculumTitle and extractTableOfContentsSnippet handle web markdown links and Jina metadata cleanly', () => {
  assert.equal(
    cleanCurriculumTitle('## [الوحدة الأولى: الحركة الموجية](https://moe.gov.eg/unit1)'),
    'الوحدة الأولى: الحركة الموجية'
  );

  const scrapedMarkdown = [
    'Title: بوابة الوزارة',
    'URL Source: https://moe.gov.eg/physics',
    'Markdown Content:',
    '## [الوحدة الأولى: القياس الفيزيائي](https://moe.gov.eg/u1)',
    '## [الدرس الأول: الكميات الأساسية والمشتقة](https://moe.gov.eg/l1)',
  ].join('\n');

  const toc = extractTableOfContentsSnippet(scrapedMarkdown);
  assert.equal(toc.includes('URL Source:'), false);
  assert.equal(toc.includes('https://moe.gov.eg/u1'), false);
  assert.ok(toc.includes('الوحدة الأولى: القياس الفيزيائي'));
  assert.ok(toc.includes('الدرس الأول: الكميات الأساسية والمشتقة'));
});

test('buildDeepCurriculumPrompt uses pure formal Arabic with zero Latin text for all 4 Arabic-only subjects', () => {
  for (const [id, nameAr] of [
    ['philosophy', 'الفلسفة والمنطق'],
    ['arabic', 'اللغة العربية'],
    ['history', 'التاريخ'],
    ['religion', 'التربية الدينية'],
  ] as const) {
    const prompt = buildDeepCurriculumPrompt({
      subjectNameAr: nameAr,
      subjectId: id,
      languageSchoolMode: true,
      chunkText: 'الوحدة الأولى: مبادئ التفكير الفلسفي\nالدرس الأول: معنى التفكير وأهميته',
      chunkIndex: 0,
      totalChunks: 1,
      tocOutline: 'الوحدة الأولى: مبادئ التفكير الفلسفي',
    });

    assert.equal(
      /[A-Za-z]/.test(prompt),
      false,
      `Found unexpected Latin text in buildDeepCurriculumPrompt for ${nameAr}: ${prompt}`
    );
    assert.ok(prompt.includes('بالعامية المصرية الواضحة فقط'));
    assert.ok(prompt.includes('ممنوع الفصحى'));
  }
});

test('buildCompactCurriculumSourceDigest distills large textbooks to headings/TOC and samples prose-only transcripts within maxChars', () => {
  const bigBook = [
    'Unit 1: Python Fundamentals',
    'Lesson 1: Variables & Data Types ..... 4',
    'Lesson 2: Loops & Conditionals ..... 18',
    'Long body paragraph explaining variables and integers. '.repeat(200),
    'Unit 2: Artificial Intelligence',
    'Lesson 1: Machine Learning Basics ..... 45',
    'Lesson 2: Neural Networks ..... 62',
    'Long body paragraph explaining neural layers and weights. '.repeat(200),
    'Unit 3: Web APIs & Data',
    'Lesson 1: REST APIs ..... 80',
    'Lesson 2: JSON Parsing ..... 96',
  ].join('\n');

  const digest = buildCompactCurriculumSourceDigest(bigBook, 3500);
  assert.ok(digest.length <= 3500);
  assert.ok(digest.includes('Unit 1: Python Fundamentals'));
  assert.ok(digest.includes('Unit 2: Artificial Intelligence'));
  assert.ok(digest.includes('Unit 3: Web APIs & Data'));
  assert.ok(digest.includes('Lesson 2: JSON Parsing'));

  const proseTranscript = Array.from(
    { length: 200 },
    (_, i) => `Sentence number ${i + 1} discussing programming concepts in continuous spoken style without headings.`
  ).join(' ');
  const sampled = buildCompactCurriculumSourceDigest(proseTranscript, 2200);
  assert.ok(sampled.length <= 2200);
  assert.ok(sampled.includes('Sentence number 1 '));
  assert.ok(sampled.includes('Sentence number 200'));
});


