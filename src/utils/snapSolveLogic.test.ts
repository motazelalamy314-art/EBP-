import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SNAP_CHRONOLOGICAL_COMPARISON_RULE,
  SNAP_CURRICULUM_EXCERPTS_MAX_CHARS,
  SNAP_FIRST_APPEARANCE_VS_PEAK_RULE,
  SNAP_MINISTRY_CURRICULUM_RULE,
  SNAP_QUESTION_WORDING_VERIFICATION_RULE,
  SNAP_SOLVE_MODE_META,
  SNAP_SOLVE_MODE_ORDER,
  buildSnapSolveSystemPrompt,
  canSubmitSnapSolve,
  extractSnapQuestionSegments,
  extractSnapSolveCurriculumChunks,
  getSnapSolveMaxTokens,
  inferExpectedQuestionCount,
  isValidSnapImageDataUrl,
  stripMarkdownForSpeech,
  verifySnapSolveCompleteness,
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

test('buildSnapSolveSystemPrompt distinguishes steps, fast, and model_answer modes with tailored prompts and maxTokens', () => {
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

  assert.deepEqual(SNAP_SOLVE_MODE_ORDER, ['steps', 'fast', 'model_answer']);
  assert.equal(SNAP_SOLVE_MODE_META.steps.label, 'حل بالخطوات');
  assert.equal(SNAP_SOLVE_MODE_META.fast.label, 'حل بسرعه');
  assert.equal(SNAP_SOLVE_MODE_META.model_answer.label, 'حل نموذجي');
  assert.equal(getSnapSolveMaxTokens('steps'), 4096);
  assert.equal(getSnapSolveMaxTokens('fast'), 1200);
  assert.equal(getSnapSolveMaxTokens('model_answer'), 8192);

  const stepsPlan = buildSnapSolveSystemPrompt({
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'math',
    subjectNameAr: 'Mathematics',
    languageSchoolMode: true,
    solveMode: 'steps',
    activeSources: sources,
    userQuestion: 'احسب نوع جذري المعادلة باستخدام قانون المميز',
  });

  assert.equal(stepsPlan.strictArabic, false);
  assert.equal(stepsPlan.usedSourcesCount, 1);
  assert.ok(stepsPlan.systemInstruction.includes('حل بالخطوات'));
  assert.ok(stepsPlan.systemInstruction.includes('الخطوة 1'));
  assert.ok(stepsPlan.systemInstruction.includes('الخطوة 2'));
  assert.ok(stepsPlan.systemInstruction.includes('قانون المميز'));

  const fastPlan = buildSnapSolveSystemPrompt({
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'math',
    subjectNameAr: 'Mathematics',
    languageSchoolMode: true,
    solveMode: 'fast',
    activeSources: sources,
    userQuestion: 'احسب نوع جذري المعادلة',
  });

  assert.ok(fastPlan.systemInstruction.includes('حل بسرعه'));
  assert.ok(fastPlan.systemInstruction.includes('الإجابة النهائية المباشرة فقط'));
  assert.ok(fastPlan.systemInstruction.includes('ممنوع تماماً'));

  const modelAnswerPlan = buildSnapSolveSystemPrompt({
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'math',
    subjectNameAr: 'Mathematics',
    languageSchoolMode: true,
    solveMode: 'model_answer',
    activeSources: sources,
    userQuestion: 'احسب نوع جذري المعادلة',
  });

  assert.ok(modelAnswerPlan.systemInstruction.includes('إجابة نموذجية كاملة'));
  assert.ok(modelAnswerPlan.systemInstruction.includes('المعطيات'));
  assert.ok(modelAnswerPlan.systemInstruction.includes('القوانين المستخدمة'));
  assert.ok(modelAnswerPlan.systemInstruction.includes('التحقق من الحل'));
});

test('buildSnapSolveSystemPrompt enforces strict zero-English Arabic across all 3 modes for Philosophy, Arabic, History, and Religion', () => {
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
    for (const mode of SNAP_SOLVE_MODE_ORDER) {
      const plan = buildSnapSolveSystemPrompt({
        basePersona: DEFAULT_SYSTEM_INSTRUCTION,
        subjectId: subject.id,
        subjectNameAr: subject.name,
        languageSchoolMode: true,
        solveMode: mode,
        activeSources: subject.id === 'philosophy' ? [dirtySource] : [],
        userQuestion: 'اشرح السؤال ده',
      });

      assert.equal(plan.strictArabic, true);
      assert.ok(plan.systemInstruction.includes(STRICT_ARABIC_SYSTEM_INSTRUCTION));
      // Verify no English words leak from DEFAULT_SYSTEM_INSTRUCTION or dirty source
      assert.equal(/[A-Za-z]/.test(plan.systemInstruction), false);
    }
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

test('single question mode disables submit on multiple files or detectedQuestionCount > 1, while multi mode allows them', async () => {
  const {
    SINGLE_QUESTION_CONFLICT_WARNING,
    SNAP_QUESTION_SCOPE_META,
    hasSingleQuestionConflict,
  } = await import('./snapSolveLogic.ts');

  assert.equal(SNAP_QUESTION_SCOPE_META.single.label, 'سؤال واحد');
  assert.equal(SNAP_QUESTION_SCOPE_META.multi.label, 'اسئلة / صفحة');
  assert.equal(SNAP_SOLVE_MODE_META.steps.ctaLabel, 'حل بالخطوات');
  assert.equal(SNAP_SOLVE_MODE_META.fast.ctaLabel, 'حل بسرعه');
  assert.equal(SNAP_SOLVE_MODE_META.model_answer.ctaLabel, 'حل نموذجي');
  assert.ok(SINGLE_QUESTION_CONFLICT_WARNING.includes('تم اختيار وضع (سؤال واحد)'));

  // 1 image in single mode -> allowed
  assert.equal(
    hasSingleQuestionConflict({ questionScope: 'single', imageCount: 1, detectedQuestionCount: 1 }),
    false
  );
  assert.equal(
    canSubmitSnapSolve({
      images: [SAMPLE_PNG_DATA_URL],
      questionScope: 'single',
      detectedQuestionCount: 1,
    }),
    true
  );

  // 2 images in single mode -> conflict + disabled
  assert.equal(
    hasSingleQuestionConflict({ questionScope: 'single', imageCount: 2, detectedQuestionCount: null }),
    true
  );
  assert.equal(
    canSubmitSnapSolve({
      images: [SAMPLE_PNG_DATA_URL, SAMPLE_PNG_DATA_URL],
      questionScope: 'single',
    }),
    false
  );

  // 1 image containing >1 detected question in single mode -> conflict + disabled
  assert.equal(
    hasSingleQuestionConflict({ questionScope: 'single', imageCount: 1, detectedQuestionCount: 3 }),
    true
  );
  assert.equal(
    canSubmitSnapSolve({
      images: [SAMPLE_PNG_DATA_URL],
      questionScope: 'single',
      detectedQuestionCount: 3,
    }),
    false
  );

  // Switching to multi mode clears conflict and re-enables submit
  assert.equal(
    hasSingleQuestionConflict({ questionScope: 'multi', imageCount: 2, detectedQuestionCount: 3 }),
    false
  );
  assert.equal(
    canSubmitSnapSolve({
      images: [SAMPLE_PNG_DATA_URL, SAMPLE_PNG_DATA_URL],
      questionScope: 'multi',
      detectedQuestionCount: 3,
    }),
    true
  );
});

test('buildSnapSolveSystemPrompt enforces numbered question-by-question formatting in multi mode while staying strict Arabic when required', () => {
  const multiMath = buildSnapSolveSystemPrompt({
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'math',
    subjectNameAr: 'Mathematics',
    languageSchoolMode: true,
    solveMode: 'steps',
    questionScope: 'multi',
    detectedQuestionCount: 4,
    activeSources: [],
    userQuestion: 'حل كل الأسئلة',
  });
  assert.ok(multiMath.systemInstruction.includes('### السؤال 1'));
  assert.ok(multiMath.systemInstruction.includes('### السؤال 2'));
  assert.ok(multiMath.systemInstruction.includes('4 أسئلة'));

  const multiArabic = buildSnapSolveSystemPrompt({
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'arabic',
    subjectNameAr: 'اللغة العربية',
    languageSchoolMode: true,
    solveMode: 'model_answer',
    questionScope: 'multi',
    detectedQuestionCount: 3,
    activeSources: [],
    userQuestion: 'أعرب الجمل التالية',
  });
  assert.equal(multiArabic.strictArabic, true);
  assert.ok(multiArabic.systemInstruction.includes('### السؤال 1'));
  assert.ok(multiArabic.systemInstruction.includes('إجابة نموذجية كاملة'));
  assert.equal(/[A-Za-z]/.test(multiArabic.systemInstruction), false);
});

test('detectSnapFileKind, formatSnapFileSize, and buildSnapDocumentSnippet handle images, PDF, DOCX, TXT, and unsupported files', async () => {
  const {
    buildSnapDocumentSnippet,
    detectSnapFileKind,
    formatSnapFileSize,
  } = await import('./snapSolveLogic.ts');

  assert.equal(detectSnapFileKind('worksheet.pdf', 'application/pdf'), 'pdf');
  assert.equal(detectSnapFileKind('SHEET.PDF', ''), 'pdf');
  assert.equal(
    detectSnapFileKind(
      'homework.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ),
    'docx'
  );
  assert.equal(detectSnapFileKind('questions.txt', 'text/plain'), 'txt');
  assert.equal(detectSnapFileKind('photo.jpg', 'image/jpeg'), 'image');
  assert.equal(detectSnapFileKind('screenshot.webp', ''), 'image');
  assert.equal(detectSnapFileKind('legacy.doc', 'application/msword'), 'unsupported');
  assert.equal(detectSnapFileKind('archive.zip', 'application/zip'), 'unsupported');

  assert.equal(formatSnapFileSize(512), '512 B');
  assert.equal(formatSnapFileSize(1536), '1.5 KB');
  assert.equal(formatSnapFileSize(2 * 1024 * 1024), '2.00 MB');

  const snippet = buildSnapDocumentSnippet(
    '--- [صفحة 1] ---\nالسؤال الأول: احسب قيمة س في المعادلة 2س + 4 = 10.',
    45
  );
  assert.equal(snippet.includes('صفحة 1'), false);
  assert.ok(snippet.startsWith('السؤال الأول'));
  assert.ok(snippet.endsWith('…'));
});

test('canSubmitSnapSolve supports text documents and enforces single-question conflict on multi-page scanned PDFs', () => {
  assert.equal(
    canSubmitSnapSolve({
      document: {
        id: 'doc_1',
        fileName: 'exam.docx',
        kind: 'docx',
        fileSizeBytes: 12000,
        extractedText: '1) أوجد مجموعة حل المعادلة س² - 4 = 0',
        snippet: '1) أوجد مجموعة حل المعادلة س² - 4 = 0',
      },
      questionText: '',
      questionScope: 'single',
    }),
    true
  );

  // Scanned 2-page PDF in single-question mode triggers conflict -> disabled
  assert.equal(
    canSubmitSnapSolve({
      document: {
        id: 'doc_scan',
        fileName: 'scanned.pdf',
        kind: 'pdf',
        fileSizeBytes: 420000,
        pageCount: 2,
        isScannedPdf: true,
        extractedText: '',
        snippet: '',
        renderedImageDataUrls: [SAMPLE_PNG_DATA_URL, SAMPLE_PNG_DATA_URL],
      },
      questionText: '',
      questionScope: 'single',
    }),
    false
  );

  // Same scanned 2-page PDF in multi-question mode -> enabled
  assert.equal(
    canSubmitSnapSolve({
      document: {
        id: 'doc_scan',
        fileName: 'scanned.pdf',
        kind: 'pdf',
        fileSizeBytes: 420000,
        pageCount: 2,
        isScannedPdf: true,
        extractedText: '',
        snippet: '',
        renderedImageDataUrls: [SAMPLE_PNG_DATA_URL, SAMPLE_PNG_DATA_URL],
      },
      questionText: '',
      questionScope: 'multi',
    }),
    true
  );
});

test('mammoth extracts Arabic and math questions accurately from a real .docx buffer', async () => {
  const { Document, Packer, Paragraph } = await import('docx');
  const mammothModule = await import('mammoth');
  const mammothApi =
    (mammothModule as unknown as { default?: typeof mammothModule }).default ||
    mammothModule;

  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph('السؤال 1: أوجد قيمة x في المعادلة 3x + 6 = 15'),
          new Paragraph('السؤال 2: ما هي وحدة قياس القوة في النظام الدولي؟'),
        ],
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  const extracted = await mammothApi.extractRawText({ buffer });
  assert.ok(extracted.value.includes('3x + 6 = 15'));
  assert.ok(extracted.value.includes('وحدة قياس القوة'));
});

test('extractSnapSolveCurriculumChunks and buildSnapSolveSystemPrompt inject keyword-matched Ministry chunks capped at 4000 chars with accuracy rules', () => {
  const filler = 'فقرة عامة عن الاقتصاد والزراعة في العصور المختلفة. '.repeat(120);
  const historyBook: SourceItem = {
    id: 'src_hist_ministry',
    subjectId: 'history',
    title: 'كتاب الوزارة - التاريخ للصف الأول الثانوي',
    type: 'ministry_book',
    content: [
      `--- [صفحة 10] ---\n${filler}`,
      '--- [صفحة 42] ---\nخاض الملك أحمس معركة تحرير مصر من الهكسوس واستخدم العجلات الحربية لأول مرة بنجاح في طردهم من عاصمتهم أواريس.',
      `--- [صفحة 85] ---\n${filler}`,
      '--- [صفحة 112] ---\nمعركة مجدو هي أول معركة كبرى قادها تحتمس الثالث ضد حلف أمراء آسيا بقيادة أمير قادش، وانتصر فيها بمفاجأة العدو.',
    ].join('\n\n'),
    charCount: 15000,
    pageCount: 120,
    active: true,
    createdAt: '2026-12-01T10:00:00Z',
  };

  const retrieved = extractSnapSolveCurriculumChunks({
    activeSources: [historyBook],
    queryText:
      'السؤال 1: ما هي أول معركة كبرى قادها تحتمس الثالث ضد حلف أمراء آسيا؟ (أ) قادش (ب) مجدو (ج) أواريس (د) حطين',
  });

  assert.ok(retrieved.matchedCount >= 1);
  assert.ok(retrieved.excerptsText.length <= SNAP_CURRICULUM_EXCERPTS_MAX_CHARS);
  assert.ok(retrieved.excerptsText.includes('معركة مجدو'));
  assert.ok(retrieved.excerptsText.includes('تحتمس الثالث'));

  const histPlan = buildSnapSolveSystemPrompt({
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'history',
    subjectNameAr: 'التاريخ',
    languageSchoolMode: true,
    solveMode: 'steps',
    activeSources: [historyBook],
    userQuestion: 'أول معركة قادها تحتمس الثالث ضد حلف أمراء آسيا',
  });

  assert.equal(histPlan.strictArabic, true);
  assert.equal(/[A-Za-z]/.test(histPlan.systemInstruction), false);
  assert.ok(histPlan.systemInstruction.includes(SNAP_MINISTRY_CURRICULUM_RULE));
  assert.ok(histPlan.systemInstruction.includes(SNAP_QUESTION_WORDING_VERIFICATION_RULE));
  assert.ok(histPlan.systemInstruction.includes('معركة مجدو'));
});

test('verifySnapSolveCompleteness detects mid-sentence cutoffs, max_tokens truncation, and missing questions accurately', () => {
  // Complete 3-question answer passes cleanly
  const completeAnswer = [
    '### السؤال 1\nالإجابة الصحيحة هي (ب) معركة مجدو لأنها أول معركة قادها تحتمس الثالث.',
    '### السؤال 2\nالإجابة الصحيحة هي (أ) أواريس لأنها عاصمة الهكسوس في شرق الدلتا.',
    '### السؤال 3\nالإجابة الصحيحة هي (ج) عصر الدولة الحديثة لأنه عصر المجد الحربي.',
  ].join('\n\n');

  const okCheck = verifySnapSolveCompleteness({
    text: completeAnswer,
    expectedQuestionCount: 3,
    finishReason: 'stop',
  });
  assert.equal(okCheck.isComplete, true);
  assert.equal(okCheck.coveredQuestionCount, 3);
  assert.deepEqual(okCheck.missingQuestionNumbers, []);

  // Missing Question 3 detected
  const missingQ3 = verifySnapSolveCompleteness({
    text: '### السؤال 1\nالإجابة (أ).\n\n### السؤال 2\nالإجابة (ب).',
    expectedQuestionCount: 3,
    finishReason: 'stop',
  });
  assert.equal(missingQ3.isComplete, false);
  assert.ok(missingQ3.reasons.includes('missing_questions'));
  assert.deepEqual(missingQ3.missingQuestionNumbers, [3]);

  // Mid-sentence cutoff detected
  const cutOff = verifySnapSolveCompleteness({
    text: 'الخطوة 1: نستخدم قانون نيوتن الثاني لحساب القوة المحصلة المؤثرة على الجسم، وبالتعويض في المعادلة نجد أن القوة تساوي بسبب',
    expectedQuestionCount: 1,
    finishReason: 'stop',
  });
  assert.equal(cutOff.isComplete, false);
  assert.ok(cutOff.reasons.includes('mid_sentence_cutoff'));

  // finishReason length detected
  const lengthTrunc = verifySnapSolveCompleteness({
    text: 'الإجابة النهائية هي 5.',
    expectedQuestionCount: 1,
    finishReason: 'length',
  });
  assert.equal(lengthTrunc.isComplete, false);
  assert.ok(lengthTrunc.reasons.includes('max_tokens'));

  // inferExpectedQuestionCount parses numbered multi-question document text
  assert.equal(
    inferExpectedQuestionCount('السؤال 1: ما السبب؟\nالسؤال 2: دلل تاريخياً.\nالسؤال 3: قارن بينهما.'),
    3
  );
});

test('extractSnapQuestionSegments and extractSnapSolveCurriculumChunks cover stem + ALL 4 MCQ choices (including Sneferu/40 ships synonym match) up to 6000 chars', () => {
  assert.equal(SNAP_CURRICULUM_EXCERPTS_MAX_CHARS, 6000);

  const mcqQuestion = [
    'عرفت مصر الفرعونية الأساطيل البحرية لأول مرة في عصر ......',
    '(أ) الوحدة التاريخية',
    '(ب) بناة الأهرام',
    '(ج) الرخاء الاقتصادي',
    '(د) المجد الحربي',
  ].join('\n');

  const segments = extractSnapQuestionSegments(mcqQuestion);
  assert.ok(segments.stem.includes('الأساطيل البحرية'));
  assert.equal(segments.options.length, 4);
  assert.ok(segments.options[0].includes('الوحدة التاريخية'));
  assert.ok(segments.options[1].includes('بناة الأهرام'));
  assert.ok(segments.options[2].includes('الرخاء الاقتصادي'));
  assert.ok(segments.options[3].includes('المجد الحربي'));

  const filler = 'فقرة عامة عن الجغرافيا والمناخ والمحاصيل الزراعية في وادي النيل. '.repeat(90);
  const textbookSource: SourceItem = {
    id: 'src_hist_full',
    subjectId: 'history',
    title: 'كتاب الوزارة - التاريخ أولى ثانوي',
    type: 'ministry_book',
    content: [
      `--- [صفحة 10] ---\nالعصر العتيق: نجح الملك مينا (نعرمر) في تحقيق الوحدة التاريخية وتوحيد القطرين عام 3200 ق.م وبناء مدينة منف.`,
      `--- [صفحة 18] ---\n${filler}`,
      `--- [صفحة 26] ---\nعصر الدولة القديمة (بناة الأهرام): أرسل الملك سنفرو مؤسس الأسرة الرابعة بعثة مكونة من 40 سفينة إلى فينيقيا لجلب خشب الأرز.`,
      `--- [صفحة 35] ---\n${filler}`,
      `--- [صفحة 44] ---\nعصر الدولة الوسطى (الرخاء الاقتصادي): اهتم الملك سنوسرت الثالث بحفر قناة سيزوستريس وبنى أمنمحات الثالث سد اللاهون.`,
      `--- [صفحة 55] ---\n${filler}`,
      `--- [صفحة 68] ---\nعصر الدولة الحديثة (المجد الحربي): انتصر الملك رمسيس الثالث على شعوب البحر في أول معركة بحرية كبرى دفاعاً عن حدود مصر.`,
    ].join('\n\n'),
    charCount: 25000,
    pageCount: 70,
    active: true,
    createdAt: '2026-12-01T10:00:00Z',
  };

  const retrieved = extractSnapSolveCurriculumChunks({
    activeSources: [textbookSource],
    queryText: mcqQuestion,
  });

  assert.ok(retrieved.excerptsText.length <= 6000);
  assert.ok(retrieved.matchedCount >= 4);
  // Every single one of the 4 MCQ options must have its textbook evidence retrieved
  assert.ok(retrieved.excerptsText.includes('الوحدة التاريخية'));
  assert.ok(retrieved.excerptsText.includes('سنفرو'));
  assert.ok(retrieved.excerptsText.includes('40 سفينة'));
  assert.ok(retrieved.excerptsText.includes('الرخاء الاقتصادي'));
  assert.ok(retrieved.excerptsText.includes('رمسيس الثالث'));

  // Fast mode must still enforce silent chronological & first-appearance vs peak verification with zero English in strict Arabic subjects
  const fastHistoryPlan = buildSnapSolveSystemPrompt({
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'history',
    subjectNameAr: 'التاريخ',
    languageSchoolMode: true,
    solveMode: 'fast',
    activeSources: [textbookSource],
    userQuestion: mcqQuestion,
  });

  assert.equal(fastHistoryPlan.strictArabic, true);
  assert.equal(/[A-Za-z]/.test(fastHistoryPlan.systemInstruction), false);
  assert.ok(fastHistoryPlan.systemInstruction.includes(SNAP_FIRST_APPEARANCE_VS_PEAK_RULE));
  assert.ok(fastHistoryPlan.systemInstruction.includes(SNAP_CHRONOLOGICAL_COMPARISON_RULE));
  assert.ok(fastHistoryPlan.systemInstruction.includes('سنفرو'));
  assert.ok(fastHistoryPlan.systemInstruction.includes('40 سفينة'));
  assert.ok(fastHistoryPlan.systemInstruction.includes('رمسيس الثالث'));

  // Two-stage Stage 2: verified Gemini researchBrief replaces raw noisy OCR dump while staying 100% pure Arabic for History
  const noisyBook: SourceItem = {
    ...textbookSource,
    content: 'RAW_OCR_DUMP_SHOULD_NOT_APPEAR_WHEN_BRIEF_EXISTS ' + textbookSource.content,
  };
  const stage2Plan = buildSnapSolveSystemPrompt({
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'history',
    subjectNameAr: 'التاريخ',
    languageSchoolMode: true,
    solveMode: 'steps',
    activeSources: [noisyBook],
    userQuestion: mcqQuestion,
    researchBrief:
      '## ملخص الحقائق المنهجية الموثقة\n- كتاب الوزارة التاريخ (صفحة 26): سنفرو أرسل 40 سفينة في عصر بناة الأهرام.\n- الاختيار الصحيح: (ب) بناة الأهرام.',
  });
  assert.equal(stage2Plan.strictArabic, true);
  assert.equal(/[A-Za-z]/.test(stage2Plan.systemInstruction), false);
  assert.ok(stage2Plan.systemInstruction.includes('ملخص الحقائق المنهجية الموثقة'));
  assert.ok(stage2Plan.systemInstruction.includes('صفحة 26'));
  assert.equal(stage2Plan.systemInstruction.includes('RAW_OCR_DUMP_SHOULD_NOT_APPEAR'), false);
});

