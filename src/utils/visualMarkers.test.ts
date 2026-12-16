import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractPdfPageNumbersFromContent,
  normalizeMermaidSyntax,
  normalizeMixedArabicEnglishSpacing,
  normalizeSvgCodeBlocksInMarkdown,
  parseSourcePageTag,
  parseSvgDimensions,
  parseWebImageTag,
  sanitizeMermaidLabels,
  sanitizeSvgMarkup,
  splitMarkdownWithSourcePages,
  splitMarkdownWithVisualMarkers,
} from './visualMarkers.ts';

test('extractPdfPageNumbersFromContent parses Arabic and English page markers and image page numbers', () => {
  const pages = extractPdfPageNumbersFromContent(
    `--- [صفحة 1] ---\nمقدمة\n\n--- [صفحة ١٢] ---\nرسم توضيحي\n\n--- صفحة 4 ---\nجدول`,
    [{ pageNumber: 19 }]
  );
  assert.deepEqual(pages, [1, 4, 12, 19]);
});

test('parseSourcePageTag and splitMarkdownWithSourcePages split citations cleanly outside code fences', () => {
  const parsed = parseSourcePageTag(' src_pdf_9 | ١٤ | مخطط دورة الماء ');
  assert.deepEqual(parsed, {
    sourceId: 'src_pdf_9',
    pageNumber: 14,
    description: 'مخطط دورة الماء',
  });

  const md = [
    '# الدرس الأول',
    '',
    '[[SOURCE_PAGE: src_pdf_9 | 14 | خريطة نهر النيل]]',
    '',
    '```markdown',
    '[[SOURCE_PAGE: src_ignored | 2 | داخل الكود]]',
    '```',
    '',
    'نهاية الشرح.',
  ].join('\n');

  const segments = splitMarkdownWithSourcePages(md);
  assert.equal(segments.length, 3);
  assert.equal(segments[0]?.type, 'markdown');
  assert.equal(segments[1]?.type, 'source_page');
  if (segments[1]?.type === 'source_page') {
    assert.equal(segments[1].citation.sourceId, 'src_pdf_9');
    assert.equal(segments[1].citation.pageNumber, 14);
    assert.equal(segments[1].citation.description, 'خريطة نهر النيل');
  }
  assert.equal(segments[2]?.type, 'markdown');
  if (segments[2]?.type === 'markdown') {
    assert.ok(segments[2].content.includes('src_ignored'));
  }
});

test('normalizeSvgCodeBlocksInMarkdown normalizes xml/html fenced and standalone SVGs into ```svg blocks', () => {
  const input = [
    'مقدمة الشرح',
    '',
    '```xml',
    '<svg viewBox="0 0 800 450"><rect x="10" y="10" width="100" height="50" /></svg>',
    '```',
    '',
    '<svg viewBox="0 0 600 300"><text x="300" y="150">خريطة ذهنية</text></svg>',
  ].join('\n');

  const normalized = normalizeSvgCodeBlocksInMarkdown(input);
  const svgFences = normalized.match(/```svg\n/g) || [];
  assert.equal(svgFences.length, 2);
});

test('sanitizeSvgMarkup strips scripts, foreignObject, event handlers, and external URLs while keeping valid RTL diagrams', () => {
  const dirtySvg = `
    <svg viewBox="0 0 900 500" onload="alert(1)" style="background:url(https://evil.com/x.png);fill:#1e293b">
      <defs>
        <marker id="arrow" markerWidth="10" markerHeight="10" refX="6" refY="3" orient="auto">
          <path d="M0,0 L0,6 L9,3 z" fill="#38bdf8" />
        </marker>
      </defs>
      <script>alert('xss')</script>
      <foreignObject x="0" y="0" width="200" height="200"><body xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="alert(2)"/></body></foreignObject>
      <image href="https://evil.com/track.png" width="10" height="10" />
      <rect x="40" y="40" width="220" height="80" rx="12" fill="#1e293b" stroke="#6366f1" onclick="evil()" />
      <line x1="260" y1="80" x2="360" y2="80" stroke="#38bdf8" marker-end="url(#arrow)" />
      <text x="150" y="85" text-anchor="middle" fill="#f8fafc">التفكير المنطقي</text>
    </svg>
  `;

  const clean = sanitizeSvgMarkup(dirtySvg);
  assert.ok(clean.startsWith('<svg '));
  assert.ok(clean.includes('xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(clean.includes('viewBox="0 0 900 500"'));
  assert.ok(clean.includes('direction="rtl"'));
  assert.ok(clean.includes('marker-end="url(#arrow)"'));
  assert.ok(clean.includes('التفكير المنطقي'));
  assert.equal(/<script/i.test(clean), false);
  assert.equal(/<foreignObject/i.test(clean), false);
  assert.equal(/<image/i.test(clean), false);
  assert.equal(/onload|onclick|onerror|javascript:|evil\.com/i.test(clean), false);

  assert.deepEqual(parseSvgDimensions(clean), { width: 900, height: 500 });
  assert.deepEqual(parseSvgDimensions('<svg></svg>'), { width: 800, height: 450 });
});

test('normalizeMermaidSyntax quotes unquoted Arabic node labels, strips unsafe click/script lines, and prepends flowchart TD when missing', () => {
  const raw = [
    'A[الموقف الفلسفي: تعريف] --> B[خصائص الموقف (الدهشة)]',
    'click A "javascript:alert(1)"',
    '<script>alert(1)</script>',
  ].join('\n');

  const normalized = normalizeMermaidSyntax(raw);
  assert.ok(normalized.startsWith('flowchart TD\n'));
  assert.ok(normalized.includes('A["الموقف الفلسفي: تعريف"] --> B["خصائص الموقف (الدهشة)"]'));
  assert.equal(/click|javascript:|<script/i.test(normalized), false);
});

test('sanitizeMermaidLabels preserves Mermaid flowchart/mindmap keywords while cleaning labels', () => {
  const raw = [
    'flowchart TD',
    '  subgraph مجموعة 1 Group One',
    '    A["الموقف الفلسفي Philosophy"] -->|يؤدي إلى Leads| B["الدهشة Wonder"]',
    '  end',
  ].join('\n');

  const cleaned = sanitizeMermaidLabels(raw, (label) =>
    label.replace(/[A-Za-z]+/g, '').replace(/\s+/g, ' ').trim()
  );
  assert.ok(cleaned.includes('flowchart TD'));
  assert.ok(cleaned.includes('subgraph "مجموعة 1"'));
  assert.ok(cleaned.includes('A["الموقف الفلسفي"] -->|يؤدي إلى| B["الدهشة"]'));
  assert.ok(cleaned.includes('end'));
});

test('parseWebImageTag and splitMarkdownWithVisualMarkers extract [[WEB_IMAGE]] and [[SOURCE_PAGE]] outside code fences while keeping captions Arabic', () => {
  assert.deepEqual(
    parseWebImageTag(' Penaeus shrimp anatomy | صورة توضيحية للجمبري '),
    {
      query: 'Penaeus shrimp anatomy',
      caption: 'صورة توضيحية للجمبري',
    }
  );
  assert.deepEqual(parseWebImageTag('medieval knights battle'), {
    query: 'medieval knights battle',
    caption: 'صورة توضيحية تعليمية',
  });

  const md = [
    '# معركة حطين',
    '',
    '[[WEB_IMAGE: medieval knights swords battle painting | رسم توضيحي لمعركة تاريخية بالسيوف]]',
    '',
    '```markdown',
    '[[WEB_IMAGE: ignored inside code | داخل الكود]]',
    '```',
    '',
    '[[SOURCE_PAGE: src_hist_1 | 7 | خريطة المعركة]]',
  ].join('\n');

  const segments = splitMarkdownWithVisualMarkers(md);
  assert.equal(segments.length, 4);
  assert.equal(segments[0]?.type, 'markdown');
  assert.equal(segments[1]?.type, 'web_image');
  if (segments[1]?.type === 'web_image') {
    assert.equal(segments[1].image.query, 'medieval knights swords battle painting');
    assert.equal(segments[1].image.caption, 'رسم توضيحي لمعركة تاريخية بالسيوف');
  }
  assert.equal(segments[2]?.type, 'markdown');
  if (segments[2]?.type === 'markdown') {
    assert.ok(segments[2].content.includes('ignored inside code'));
  }
  assert.equal(segments[3]?.type, 'source_page');
});

test('normalizeMixedArabicEnglishSpacing and parseSourcePageTag prevent Arabic و from merging with English terms', () => {
  assert.equal(
    normalizeMixedArabicEnglishSpacing('صفحة 12 تحتوي على قسم Algorithm وPython Functions'),
    'صفحة 12 تحتوي على قسم Algorithm و Python Functions'
  );
  assert.equal(
    normalizeMixedArabicEnglishSpacing('شرحAlgorithmوFunctions في ملف الـPDF'),
    'شرح Algorithm و Functions في ملف الـPDF'
  );

  const parsed = parseSourcePageTag(
    'src_prog_1 | 12 | صفحة 12 تحتوي على قسم Algorithm وPython Functions'
  );
  assert.deepEqual(parsed, {
    sourceId: 'src_prog_1',
    pageNumber: 12,
    description: 'صفحة 12 تحتوي على قسم Algorithm و Python Functions',
  });
});

test('deduplicatePageImageTags and splitMarkdownWithVisualMarkers embed each textbook page at most once across PAGE_IMAGE and SOURCE_PAGE tags', async () => {
  const { deduplicatePageImageTags } = await import('./visualMarkers.ts');

  const md = [
    '# شرح الدرس',
    '[[SOURCE_PAGE: src_sci_1 | 14 | الضغط الجوي]]',
    'فقرة الشرح الأولى',
    '[[SOURCE_PAGE: src_sci_1 | 14 | تكرار لنفس الصفحة]]',
    '[PAGE_IMAGE: 14]',
    '[[SOURCE_PAGE: src_sci_1 | 15 | الرطوبة النسبية]]',
    '[PAGE_IMAGE: src_sci_1 | 15 | تكرار آخر]]',
  ].join('\n\n');

  const deduped = deduplicatePageImageTags(md);
  const segments = splitMarkdownWithVisualMarkers(md);
  const pageSegments = segments.filter((s) => s.type === 'source_page');

  assert.equal(pageSegments.length, 2);
  if (pageSegments[0]?.type === 'source_page' && pageSegments[1]?.type === 'source_page') {
    assert.equal(pageSegments[0].citation.pageNumber, 14);
    assert.equal(pageSegments[1].citation.pageNumber, 15);
  }
  assert.equal(
    splitMarkdownWithVisualMarkers(deduped).filter((s) => s.type === 'source_page').length,
    2
  );
});

test('sanitizeLatexEquations preserves equality signs and restores OCR-corrupted operators inside LaTeX blocks without touching code fences', async () => {
  const { sanitizeLatexEquations } = await import('./visualMarkers.ts');

  const input = [
    'القانون الأول: $P — \\frac{F}{A}$ والضغط الهيدروستاتيكي $$P ＝ \\rho × g × h$$',
    'معادلة كيميائية: $2H_2 + O_2 → 2H_2O$ والفرق $T_2 − T_1$ وسعر الكتاب $50.',
    '```js',
    'const x = a — b;',
    '```',
  ].join('\n');

  const sanitized = sanitizeLatexEquations(input);
  assert.ok(sanitized.includes('$P = \\frac{F}{A}$'));
  assert.ok(sanitized.includes('P = \\rho \\times g \\times h'));
  assert.ok(sanitized.includes('$2H_2 + O_2 \\rightarrow 2H_2O$'));
  assert.ok(sanitized.includes('$T_2 - T_1$'));
  assert.ok(sanitized.includes('$50.'));
  assert.ok(sanitized.includes('const x = a — b;'));
});

test('prepareStrictEnglishMermaidCode enforces English/Latin double-quoted labels and rejects Arabic or broken single-node boxes', async () => {
  const { prepareStrictEnglishMermaidCode } = await import('./visualMarkers.ts');

  const validRaw = 'flowchart TD\nNodeA[Solar Radiation] --> NodeB[Atmospheric Heating]\nNodeB --> NodeC[Wind Flow]';
  const validPrepared = prepareStrictEnglishMermaidCode(validRaw);
  assert.equal(validPrepared.isValidStructure, true);
  assert.equal(validPrepared.hasForbiddenNonLatin, false);
  assert.equal(validPrepared.nodeCount, 3);
  assert.equal(validPrepared.edgeCount, 2);
  assert.ok(validPrepared.code.includes('NodeA["Solar Radiation"] --> NodeB["Atmospheric Heating"]'));

  const arabicRejected = prepareStrictEnglishMermaidCode('flowchart TD\nA["الضغط الجوي"] --> B["الرياح"]');
  assert.equal(arabicRejected.isValidStructure, false);
  assert.equal(arabicRejected.hasForbiddenNonLatin, true);

  const singleNodeRejected = prepareStrictEnglishMermaidCode('flowchart TD\nOnlyOne["Single Isolated Box"]');
  assert.equal(singleNodeRejected.isValidStructure, false);
  assert.equal(singleNodeRejected.edgeCount, 0);
});

test('sanitizeLatexEquations restores OCR hyphen-corrupted equals signs in formulas while keeping genuine subtractions intact', async () => {
  const { sanitizeLatexEquations } = await import('./visualMarkers.ts');

  const input = [
    'سرعة الموجة: $V - f \\cdot \\lambda$',
    'تحويل الحرارة: $t_F - (1.8 \\times t_C) + 32$ و $T_K - t_C + 273$',
    'معادلة صحيحة أصلاً: $t_C = \\frac{5}{9}(t_F - 32)$',
    'طرح حقيقي يجب أن يبقى سالب: $x - y$ و $T_2 - T_1$ و $(a - b)^2$',
  ].join('\n');

  const cleaned = sanitizeLatexEquations(input);
  assert.ok(cleaned.includes('$V = f \\cdot \\lambda$'));
  assert.ok(cleaned.includes('$t_F = (1.8 \\times t_C) + 32$'));
  assert.ok(cleaned.includes('$T_K = t_C + 273$'));
  assert.ok(cleaned.includes('$t_C = \\frac{5}{9}(t_F - 32)$'));
  assert.ok(cleaned.includes('$x - y$'));
  assert.ok(cleaned.includes('$T_2 - T_1$'));
  assert.ok(cleaned.includes('$(a - b)^2$'));
});

test('cleanLeakedInlineSourceTags removes raw OCR tags and stray YouTube IDs mid-sentence while keeping human-readable citations and SOURCE_PAGE cards', async () => {
  const { cleanLeakedInlineSourceTags } = await import('./visualMarkers.ts');

  const dirty = [
    'الضغط الجوي بيقل كل ما نطلع لفوق [مصدر كتاب مصور OCR: المعاصر - صفحة 283] وده بيأثر على درجة الحرارة (temperature) حسب الشرح [مصدر فيديو يوتيوب: شرح الدرس | الرابط/المعرف: zaqwp-8MPk] (zaqwp-8MPk).',
    'مثال آخر [... OCR مصدر كتاب مصور] مع رابط خام https://www.youtube.com/watch?v=zaqwp-8MPk وسط السطر.',
    '[[SOURCE_PAGE: src_moasser | 283 | مخطط العلاقة بين الضغط والارتفاع]]',
    '',
    '## المصادر المستخدمة في الشرح',
    '- المعاصر - ص 283',
    '- فيديو الشرح - دقيقة 02:15',
  ].join('\n');

  const cleaned = cleanLeakedInlineSourceTags(dirty);
  assert.equal(cleaned.includes('مصدر كتاب مصور'), false);
  assert.equal(cleaned.includes('مصدر فيديو يوتيوب'), false);
  assert.equal(cleaned.includes('zaqwp-8MPk'), false);
  assert.equal(cleaned.includes('youtube.com/watch'), false);
  // Preserves valid English terms, SOURCE_PAGE card, and clean footer references
  assert.ok(cleaned.includes('(temperature)'));
  assert.ok(cleaned.includes('[[SOURCE_PAGE: src_moasser | 283 | مخطط العلاقة بين الضغط والارتفاع]]'));
  assert.ok(cleaned.includes('## المصادر المستخدمة في الشرح'));
  assert.ok(cleaned.includes('المعاصر - ص 283'));
  assert.ok(cleaned.includes('فيديو الشرح - دقيقة 02:15'));
});



