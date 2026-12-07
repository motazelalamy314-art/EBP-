import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SNAP_SOLVE_MODE_META,
  buildSnapSolveSystemPrompt,
  canSubmitSnapSolve,
  isValidSnapImageDataUrl,
  stripMarkdownForSpeech,
} from './snapSolveLogic.ts';
import {
  DEFAULT_SYSTEM_INSTRUCTION,
  STRICT_ARABIC_SYSTEM_INSTRUCTION,
} from './studyLogic.ts';
import {
  PAGE_LABELS_AR,
  describeWebsiteCommandEgyptian,
  describeWebsiteCommandStrictEgyptian,
  extractWebsiteCommandsFromText,
  resolvePageFromTarget,
} from './websiteControl.ts';
import type { SourceItem } from '../types/study.ts';

const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('canSubmitSnapSolve validates non-empty text or valid base64 image and respects loading', () => {
  assert.equal(canSubmitSnapSolve({ imageDataUrl: '', questionText: '   ', isLoading: false }), false);
  assert.equal(canSubmitSnapSolve({ imageDataUrl: 'javascript:alert(1)', questionText: '', isLoading: false }), false);
  assert.equal(canSubmitSnapSolve({ imageDataUrl: SAMPLE_PNG_DATA_URL, questionText: '', isLoading: false }), true);
  assert.equal(canSubmitSnapSolve({ imageDataUrl: '', questionText: 'أوجد س', isLoading: false }), true);
  assert.equal(canSubmitSnapSolve({ imageDataUrl: SAMPLE_PNG_DATA_URL, questionText: 'أوجد س', isLoading: true }), false);
  assert.equal(isValidSnapImageDataUrl(SAMPLE_PNG_DATA_URL), true);
  assert.equal(isValidSnapImageDataUrl('https://evil.example/a.png'), false);
});

test('buildSnapSolveSystemPrompt distinguishes detailed vs socratic tutor mode and grounds active sources', () => {
  const sources: SourceItem[] = [
    {
      id: 'src_math_1',
      subjectId: 'math',
      title: 'ملزمة الجبر - المعادلات',
      type: 'summary_sheet',
      content: '--- [صفحة 3] ---\nقانون المميز: Δ = b^2 - 4ac لتحديد نوع جذري المعادلة التربيعية.',
      charCount: 82,
      pageCount: 3,
      active: true,
      createdAt: '2026-12-01T10:00:00Z',
    },
  ];

  const detailedPlan = buildSnapSolveSystemPrompt({
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'math',
    subjectNameAr: 'Mathematics',
    languageSchoolMode: true,
    solveMode: 'detailed',
    activeSources: sources,
    userQuestion: 'احسب نوع جذري المعادلة باستخدام قانون المميز',
  });

  assert.equal(detailedPlan.strictArabic, false);
  assert.equal(detailedPlan.usedSourcesCount, 1);
  assert.ok(detailedPlan.systemInstruction.includes('الحل الكامل بالتفصيل'));
  assert.ok(detailedPlan.systemInstruction.includes('قانون المميز'));
  assert.equal(SNAP_SOLVE_MODE_META.detailed.label, 'الحل الكامل بالتفصيل');
  assert.equal(SNAP_SOLVE_MODE_META.socratic.label, 'ساعدني خطوة بخطوة');

  const socraticPlan = buildSnapSolveSystemPrompt({
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'math',
    subjectNameAr: 'Mathematics',
    languageSchoolMode: true,
    solveMode: 'socratic',
    activeSources: sources,
    userQuestion: 'احسب نوع جذري المعادلة',
  });

  assert.ok(socraticPlan.systemInstruction.includes('ساعدني خطوة بخطوة'));
  assert.ok(socraticPlan.systemInstruction.includes('تلميحاً واحداً فقط'));
  assert.ok(socraticPlan.systemInstruction.includes('ممنوع تماماً'));
});

test('buildSnapSolveSystemPrompt enforces strict zero-English Arabic for Philosophy, Arabic, History, and Religion', () => {
  const dirtySource: SourceItem = {
    id: 'src_phil_1',
    subjectId: 'philosophy',
    title: 'Philosophy Unit 1',
    type: 'summary_sheet',
    content: 'التفكير الفلسفي (Philosophical Thinking) يعتمد على التأمل.',
    charCount: 59,
    active: true,
    createdAt: '2026-12-01T10:00:00Z',
  };

  for (const subject of [
    { id: 'philosophy' as const, name: 'الفلسفة والمنطق' },
    { id: 'arabic' as const, name: 'اللغة العربية' },
    { id: 'history' as const, name: 'التاريخ' },
    { id: 'religion' as const, name: 'التربية الدينية' },
  ]) {
    const plan = buildSnapSolveSystemPrompt({
      basePersona: DEFAULT_SYSTEM_INSTRUCTION,
      subjectId: subject.id,
      subjectNameAr: subject.name,
      languageSchoolMode: true,
      solveMode: 'detailed',
      activeSources: subject.id === 'philosophy' ? [dirtySource] : [],
      userQuestion: 'اشرح السؤال ده',
    });

    assert.equal(plan.strictArabic, true);
    assert.ok(plan.systemInstruction.includes(STRICT_ARABIC_SYSTEM_INSTRUCTION));
    // Verify no English words leak from DEFAULT_SYSTEM_INSTRUCTION or dirty source
    assert.equal(/[A-Za-z]/.test(plan.systemInstruction), false);
  }
});

test('stripMarkdownForSpeech cleans markdown, mermaid blocks, citations, and latex into natural spoken Arabic', () => {
  const raw = `### الحل خطوة بخطوة
أولاً بنحسب **المميز**: $\\frac{1}{2}$ وجذر $\\sqrt{9}$

\`\`\`mermaid
flowchart TD
  A["خطوة 1"] --> B["خطوة 2"]
\`\`\`

[[SOURCE_PAGE: src_1 | 12 | جدول القوانين]]
النتيجة النهائية \`س = 3\`.`;

  const spoken = stripMarkdownForSpeech(raw);
  assert.equal(spoken.includes('```'), false);
  assert.equal(spoken.includes('flowchart'), false);
  assert.equal(spoken.includes('**'), false);
  assert.equal(spoken.includes('[['), false);
  assert.ok(spoken.includes('1 على 2'));
  assert.ok(spoken.includes('جذر 9'));
  assert.ok(spoken.includes('صفحة 12'));
  assert.ok(spoken.includes('يوجد مخطط توضيحي على الشاشة'));
  assert.ok(spoken.includes('س = 3'));
});

test('websiteControl resolves snap-solve routes and descriptions accurately', () => {
  assert.equal(PAGE_LABELS_AR['snap-solve'], 'حل المسائل بالصورة');
  assert.equal(resolvePageFromTarget('snap-solve'), 'snap-solve');
  assert.equal(resolvePageFromTarget('حل المسائل بالصورة والصوت'), 'snap-solve');
  assert.equal(resolvePageFromTarget('حل مسألة'), 'snap-solve');

  const desc = describeWebsiteCommandEgyptian({
    action: 'navigate',
    target: 'snap-solve',
  });
  assert.ok(desc.includes('حل المسائل بالصورة والصوت'));

  const strictDesc = describeWebsiteCommandStrictEgyptian({
    action: 'open_tool',
    target: 'حل المسائل',
  });
  assert.equal(/[A-Za-z]/.test(strictDesc), false);
  assert.ok(strictDesc.includes('حل المسائل بالصورة والصوت'));

  const extracted = extractWebsiteCommandsFromText(
    '{"action":"navigate","target":"snap-solve"}'
  );
  assert.equal(extracted.commands.length, 1);
  assert.equal(extracted.commands[0].target, 'snap-solve');
});
