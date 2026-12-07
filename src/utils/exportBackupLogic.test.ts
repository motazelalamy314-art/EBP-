import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState } from './studyLogic.ts';
import {
  WORKSPACE_BACKUP_SCHEMA,
  buildCombinedBookletContent,
  buildFullWorkspaceBackupPayload,
  computePdfPageSlices,
  mergeWorkspaceBackups,
  parseAndValidateWorkspaceBackup,
  parseDataUrlBytes,
  parseInlineMarkdownRuns,
  parseMarkdownToDocxBlocks,
  sanitizeExportFilename,
} from './exportBackupLogic.ts';
import type { FlashcardDeck } from './flashcardsLogic.ts';
import {
  PAGE_LABELS_AR,
  describeWebsiteCommandEgyptian,
  describeWebsiteCommandStrictEgyptian,
  resolvePageFromTarget,
} from './websiteControl.ts';

test('sanitizeExportFilename preserves Arabic characters and removes unsafe filesystem chars', () => {
  assert.equal(
    sanitizeExportFilename('ملخص: الموقف الفلسفي / الباب الأول؟', 'docx'),
    'ملخص_الموقف_الفلسفي_الباب_الأول.docx'
  );
  assert.equal(
    sanitizeExportFilename('درس <<الدهشة>>*', 'PNG'),
    'درس_الدهشة.png'
  );
});

test('parseMarkdownToDocxBlocks extracts headings, lists, bold runs, and Mermaid/SVG diagram placeholders cleanly', () => {
  const md = `# الموقف الفلسفي

ده شرح **مبسط** عن \`الدهشة\` عند الفلاسفة.

- نقطة أولى مهمة
- نقطة ثانية مع [[WEB_IMAGE: Averroes | ابن رشد]]

\`\`\`mermaid
flowchart TD
  A["البداية"] --> B["النهاية"]
\`\`\`

1. سؤال الأول
2. سؤال الثاني

> ملحوظة امتحان مهمة جداً`;

  const blocks = parseMarkdownToDocxBlocks(md);
  assert.equal(blocks[0].type, 'heading');
  assert.equal((blocks[0] as { text: string }).text, 'الموقف الفلسفي');

  const paraRuns = parseInlineMarkdownRuns('شرح **مبسط** و`قانون`');
  assert.equal(paraRuns.some((r) => r.bold && r.text === 'مبسط'), true);
  assert.equal(paraRuns.some((r) => r.code && r.text === 'قانون'), true);

  const diagramBlock = blocks.find((b) => b.type === 'diagram');
  assert.ok(diagramBlock && diagramBlock.type === 'diagram');
  assert.equal(diagramBlock.index, 0);
  assert.equal(diagramBlock.kind, 'mermaid');

  const bulletWithImage = blocks.find(
    (b) => b.type === 'bullet' && b.runs.some((r) => r.text.includes('ابن رشد'))
  );
  assert.ok(bulletWithImage);
  const serialized = JSON.stringify(blocks);
  assert.equal(serialized.includes('[[WEB_IMAGE'), false);
});

test('buildCombinedBookletContent merges multiple summaries into a structured study booklet', () => {
  const result = buildCombinedBookletContent({
    notes: [
      {
        id: 'n1',
        subjectId: 'philosophy',
        branchTitle: 'الفلسفة',
        lessonTitle: 'الموقف الفلسفي',
        modeId: 'detailed',
        title: 'ملخص الموقف الفلسفي',
        content: 'المحتوى الأول',
        createdAt: '2026-12-07T10:00:00Z',
      },
      {
        id: 'n2',
        subjectId: 'philosophy',
        branchTitle: 'المنطق',
        lessonTitle: 'الاستدلال',
        modeId: 'quick_review',
        title: 'مراجعة الاستدلال',
        content: 'المحتوى الثاني',
        createdAt: '2026-12-07T11:00:00Z',
      },
    ],
    getSubjectName: (id) => (id === 'philosophy' ? 'الفلسفة والمنطق' : id),
  });

  assert.equal(result.noteCount, 2);
  assert.ok(result.title.includes('الفلسفة والمنطق'));
  assert.ok(result.combinedMarkdown.includes('## 1. ملخص الموقف الفلسفي'));
  assert.ok(result.combinedMarkdown.includes('## 2. مراجعة الاستدلال'));
});

test('workspace backup bundles sources, notes, flashcards, and settings, validates schema, and merges cleanly', () => {
  const baseState = createInitialState();
  baseState.sources.push({
    id: 'src_1',
    subjectId: 'arabic',
    title: 'كتاب النحو',
    type: 'ministry_book',
    content: 'كان وأخواتها',
    charCount: 12,
    active: true,
    createdAt: '2026-12-07T00:00:00Z',
  });
  baseState.notes.push({
    id: 'note_1',
    subjectId: 'arabic',
    branchTitle: 'النحو',
    lessonTitle: 'كان وأخواتها',
    modeId: 'detailed',
    title: 'ملخص كان وأخواتها',
    content: 'شرح الدرس كامل',
    createdAt: '2026-12-07T00:00:00Z',
  });

  const decks: FlashcardDeck[] = [
    {
      id: 'deck_1',
      title: 'بطاقات النحو',
      subjectId: 'arabic',
      subjectName: 'اللغة العربية',
      sourceIds: ['src_1'],
      sourceTitles: ['كتاب النحو'],
      createdAt: '2026-12-07T00:00:00Z',
      updatedAt: '2026-12-07T01:00:00Z',
      cards: [
        {
          id: 'c1',
          front: 'عمل كان',
          back: 'ترفع المبتدأ وتنصب الخبر',
          tag: 'النحو',
          mastery: 'mastered',
          nextReviewAt: null,
          reviewCount: 2,
          hardCount: 0,
        },
      ],
    },
  ];

  const payload = buildFullWorkspaceBackupPayload({
    state: baseState,
    flashcardDecks: decks,
    exportedAt: '2026-12-07T12:00:00Z',
  });
  assert.equal(payload.schema, WORKSPACE_BACKUP_SCHEMA);
  assert.equal(payload.counts.sources, 1);
  assert.equal(payload.counts.notes, 1);
  assert.equal(payload.counts.flashcardDecks, 1);

  const parsed = parseAndValidateWorkspaceBackup(JSON.stringify(payload));
  assert.equal(parsed.summaryCounts.sources, 1);
  assert.equal(parsed.summaryCounts.notes, 1);
  assert.equal(parsed.summaryCounts.flashcardDecks, 1);
  assert.equal(parsed.flashcardDecks[0].cards[0].mastery, 'mastered');

  // Legacy AppState-only backup also restores cleanly
  const legacyParsed = parseAndValidateWorkspaceBackup(JSON.stringify(baseState));
  assert.equal(legacyParsed.summaryCounts.notes, 1);
  assert.equal(legacyParsed.summaryCounts.flashcardDecks, 0);

  // Merge combines incoming without losing existing items
  const emptyCurrent = createInitialState();
  const merged = mergeWorkspaceBackups(
    { state: emptyCurrent, flashcardDecks: [] },
    { appState: parsed.appState, flashcardDecks: parsed.flashcardDecks }
  );
  assert.equal(merged.mergedState.sources.length, 1);
  assert.equal(merged.mergedState.notes.length, 1);
  assert.equal(merged.mergedDecks.length, 1);

  assert.throws(() => parseAndValidateWorkspaceBackup('{bad json'), /JSON صالحة/);
});

test('websiteControl resolves export-backup aliases and provides Egyptian Arabic descriptions', () => {
  assert.equal(resolvePageFromTarget('export-backup'), 'export-backup');
  assert.equal(resolvePageFromTarget('تصدير الملخصات والنسخ الاحتياطي'), 'export-backup');
  assert.equal(resolvePageFromTarget('نسخ احتياطي'), 'export-backup');
  assert.equal(PAGE_LABELS_AR['export-backup'], 'تصدير الملخصات والنسخ الاحتياطي');
  assert.ok(
    describeWebsiteCommandEgyptian({ action: 'navigate', target: 'export-backup' }).includes(
      'تصدير الملخصات والنسخ الاحتياطي'
    )
  );
  const strictDesc = describeWebsiteCommandStrictEgyptian({
    action: 'open_tool',
    target: 'تصدير الملخصات',
  });
  assert.equal(/[A-Za-z]/.test(strictDesc), false);
});

test('computePdfPageSlices splits tall A4 captures across exact pages and parseDataUrlBytes decodes base64 cleanly', () => {
  const singlePage = computePdfPageSlices({ imageWidthPx: 1588, imageHeightPx: 1800 });
  assert.equal(singlePage.length, 1);
  assert.equal(singlePage[0].sourceY, 0);
  assert.equal(singlePage[0].targetWidthMm, 194);

  const multiPage = computePdfPageSlices({ imageWidthPx: 1588, imageHeightPx: 5000 });
  assert.ok(multiPage.length >= 2);
  const coveredHeight = multiPage.reduce((sum, s) => sum + s.sourceHeight, 0);
  assert.equal(coveredHeight, 5000);
  assert.ok(multiPage.every((s) => s.targetHeightMm <= 281.01));

  const decoded = parseDataUrlBytes('data:image/png;base64,aGVsbG8=');
  assert.equal(decoded.mimeType, 'image/png');
  assert.equal(new TextDecoder().decode(decoded.bytes), 'hello');
  assert.throws(() => parseDataUrlBytes('not-a-data-url'));
});

