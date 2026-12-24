import test from 'node:test';
import assert from 'node:assert/strict';
import type { SourceItem } from '../types/study.ts';
import {
  DEFAULT_SYSTEM_INSTRUCTION,
  OFFICIAL_SUBJECTS,
  OPENROUTER_BACKEND_MODELS,
  SOURCE_TYPE_LABELS,
  STRICT_ARABIC_ONLY_SUBJECTS,
  STRICT_ARABIC_SYSTEM_INSTRUCTION,
  STUDY_MODES,
  buildLessonVerificationSystemPrompt,
  buildModeSystemPrompt,
  buildQuestionBankBatchPrompts,
  buildTeacherChatSystemPrompt,
  calculateDailyStreak,
  calculateDashboardKPIs,
  createInitialState,
  detectLinkSourceKind,
  evaluateVerificationQuiz,
  isYouTubeUrl,
  LESSON_QUIZ_DIFFICULTY_BREAKDOWN,
  LESSON_QUIZ_PASS_PERCENT,
  LESSON_QUIZ_TOTAL_QUESTIONS,
  addLessonToBranchInTree,
  addSubBranchToTree,
  deleteBranchFromTree,
  deleteLessonFromBranchTree,
  findBranchAndLessonById,
  flattenBranchesWithPaths,
  flattenLessonsWithPaths,
  formatSecondsToClock,
  getBranchStats,
  getSubjectDisplayDescription,
  getSubjectDisplayName,
  getSubjectStats,
  hasDisallowedScriptFormatting,
  hasYouTubePlaylistParam,
  isBranchRequiredForMode,
  isEnglishStemSubject,
  isLessonLockedForMode,
  isLessonRequiredForMode,
  isStrictArabicSubject,
  isValidHttpUrl,
  isVisualExplanationMode,
  mergeExtractedCurriculum,
  mergeManualCurriculum,
  normalizeBranchTree,
  normalizeTeacherChatTurns,
  renameBranchInTree,
  renameLessonInBranchTree,
  sanitizeForeignTokenizerGlitches,
  sanitizeSpokenScript,
  sanitizeStrictArabicOutput,
  toggleLessonCompletionInTree,
  validateAndParseBackup,
  validateSourceSubmission,
  validateStudyRoomInput,
} from './studyLogic';
import {
  YOUTUBE_NO_CAPTIONS_WARNING,
  buildPdfTitleKey,
  extractRelevantSourceExcerpts,
  extractSourcePageTextExcerpt,
  fetchYouTubePlaylistFromApi,
  fetchYouTubeTranscriptFromApi,
  isBareUrlOnlySourceContent,
  searchYouTubeVideosFromApi,
} from './sourceLookup.ts';
import {
  ARABIC_GRAMMAR_ACCURACY_RULE,
  STRICT_SOURCE_PAGE_SUMMARY_PROMPT,
  buildSourcePageSummaryPrompts,
  buildVisualAndCitationInstructions,
  isArabicSubjectContext,
  isWebImageForbiddenSubject,
  resolveEffectiveModel,
  stripWebImageDirectives,
  summarizeSourcePageContent,
} from './aiClient.ts';
import {
  extractReferencedSourceIdsFromMarkdown,
  parseDiagramBlock,
  parseVisualDiagramSpec,
} from './visualMarkers.ts';

test('zero-start state initializes with 9 official subjects and 0 metrics/branches/lessons', () => {
  const state = createInitialState();

  assert.equal(state.subjects.length, 9);
  assert.deepEqual(
    state.subjects.map((s) => s.id),
    OFFICIAL_SUBJECTS.map((s) => s.id)
  );
  assert.equal(state.settings.languageSchoolMode, true);

  for (const sub of state.subjects) {
    assert.equal(sub.branches.length, 0);
  }

  const kpis = calculateDashboardKPIs(state, '2026-11-21');
  assert.equal(kpis.studyHours, 0);
  assert.equal(kpis.completionPercent, 0);
  assert.equal(kpis.averageQuizScore, 0);
  assert.equal(kpis.dailyStreak, 0);
  assert.equal(kpis.totalLessons, 0);
  assert.equal(kpis.completedLessons, 0);
});

test('Language School mode displays Math, Integrated Science, and Programming & AI in English', () => {
  const state = createInitialState();
  const math = state.subjects.find((s) => s.id === 'math')!;
  const science = state.subjects.find((s) => s.id === 'science')!;
  const programming = state.subjects.find((s) => s.id === 'programming')!;
  const arabic = state.subjects.find((s) => s.id === 'arabic')!;

  assert.equal(isEnglishStemSubject('math', true), true);
  assert.equal(isEnglishStemSubject('arabic', true), false);
  assert.equal(getSubjectDisplayName(math, true), 'Mathematics');
  assert.equal(getSubjectDisplayName(science, true), 'Integrated Science');
  assert.equal(getSubjectDisplayName(programming, true), 'Programming & AI');
  assert.equal(getSubjectDisplayName(arabic, true), 'اللغة العربية');
  assert.ok(getSubjectDisplayDescription(math, true).includes('Algebra'));

  // When toggled off, reverts cleanly to Arabic
  assert.equal(getSubjectDisplayName(math, false), 'الرياضيات');
  assert.equal(getSubjectDisplayName(science, false), 'العلوم المتكاملة');
  assert.equal(getSubjectDisplayName(programming, false), 'البرمجة والذكاء الاصطناعي');
});

test('KPI calculations compute study hours, completion %, average quiz score, and streak accurately', () => {
  const state = createInitialState();
  state.studyMinutes = 90; // 1.5 hours
  state.studyDates = ['2026-11-19', '2026-11-20', '2026-11-21'];
  state.subjects[0].branches = [
    {
      id: 'b1',
      title: 'النحو',
      lessons: [
        { id: 'l1', title: 'المبتدأ والخبر', completed: true },
        { id: 'l2', title: 'كان وأخواتها', completed: false },
      ],
    },
  ];
  state.quizAttempts = [
    {
      id: 'q1',
      subjectId: 'arabic',
      branchTitle: 'النحو',
      lessonTitle: 'المبتدأ والخبر',
      totalQuestions: 100,
      correctAnswers: 80,
      scorePercent: 80,
      createdAt: '2026-11-21T10:00:00Z',
    },
    {
      id: 'q2',
      subjectId: 'math',
      branchTitle: 'الجبر',
      lessonTitle: 'المعادلات',
      totalQuestions: 100,
      correctAnswers: 90,
      scorePercent: 90,
      createdAt: '2026-11-21T12:00:00Z',
    },
  ];

  const kpis = calculateDashboardKPIs(state, '2026-11-21');
  assert.equal(kpis.studyHours, 1.5);
  assert.equal(kpis.completionPercent, 50);
  assert.equal(kpis.averageQuizScore, 85);
  assert.equal(kpis.dailyStreak, 3);
});

test('daily streak resets to 0 when gap exceeds 1 day', () => {
  assert.equal(calculateDailyStreak(['2026-11-18', '2026-11-19'], '2026-11-21'), 0);
  assert.equal(calculateDailyStreak(['2026-11-19', '2026-11-20'], '2026-11-21'), 2);
});

test('mergeExtractedCurriculum preserves existing lesson completion checkmarks on re-analysis', () => {
  const existing = [
    {
      id: 'old_b',
      title: 'النحو',
      lessons: [
        { id: 'old_l1', title: 'كان وأخواتها', completed: true },
        { id: 'old_l2', title: 'كاد وأخواتها', completed: false },
      ],
    },
  ];

  const merged = mergeExtractedCurriculum(existing, [
    {
      title: 'النحو',
      lessons: ['كان وأخواتها', 'كاد وأخواتها', 'إن وأخواتها'],
    },
  ]);

  assert.equal(merged.length, 1);
  assert.equal(merged[0].lessons.length, 3);
  assert.equal(merged[0].lessons[0].completed, true);
  assert.equal(merged[0].lessons[1].completed, false);
  assert.equal(merged[0].lessons[2].completed, false);
});

test('spoken script validator and sanitizer enforce continuous paragraphs without markdown lists/headers/tables', () => {
  const dirty = `# مقدمة
- أهلاً بيك يا بطل في درس النهاردة
1. أول فكرة معانا هي التمييز
| العمود 1 | العمود 2 |
| --- | --- |
| قيمة أ | قيمة ب |`;

  assert.equal(hasDisallowedScriptFormatting(dirty), true);
  const cleaned = sanitizeSpokenScript(dirty);
  assert.equal(hasDisallowedScriptFormatting(cleaned), false);
  assert.ok(cleaned.includes('مقدمة'));
  assert.ok(cleaned.includes('أهلاً بيك يا بطل في درس النهاردة'));
  assert.ok(cleaned.includes('قيمة أ، قيمة ب'));
});

test('all 9 study modes exist and prompt builder injects active sources, English track, and Language School STEM rules', () => {
  assert.equal(STUDY_MODES.length, 9);
  assert.deepEqual(
    STUDY_MODES.map((m) => [m.id, m.label]),
    [
      ['detailed', 'بالتفصيل'],
      ['script', 'اسكريبت'],
      ['qa', 'اجابة سؤال'],
      ['specific', 'شرح جزء معين بذاته'],
      ['quick_review', 'ملخص'],
      ['comprehensive_review', 'مراجعة شاملة'],
      ['question_bank', 'بنك اسئلة'],
      ['exam', 'امتحان'],
      ['comprehensive_exam', 'امتحان شامل'],
    ]
  );

  const quickMode = STUDY_MODES.find((m) => m.id === 'quick_review');
  assert.equal(quickMode?.label, 'ملخص');
  assert.ok(
    buildModeSystemPrompt({
      modeId: 'quick_review',
      basePersona: 'معلم مصري',
      subjectNameAr: 'العلوم المتكاملة',
      subjectId: 'science',
      activeSources: [],
    }).includes('وضع الشرح: "ملخص"')
  );

  const examPrompt = buildModeSystemPrompt({
    modeId: 'exam',
    basePersona: 'معلم مصري',
    subjectNameAr: 'Mathematics',
    subjectId: 'math',
    lessonTitle: 'Quadratic Equations',
    activeSources: [],
  });
  assert.ok(examPrompt.includes('وضع الشرح: "امتحان"'));
  assert.ok(examPrompt.includes('النماذج الاسترشادية الرسمية'));

  const comprehensiveExamPrompt = buildModeSystemPrompt({
    modeId: 'comprehensive_exam',
    basePersona: 'معلم مصري',
    subjectNameAr: 'Mathematics',
    subjectId: 'math',
    branchTitle: 'Algebra',
    lessonTitle: 'Should Not Override Unit',
    activeSources: [],
  });
  assert.ok(comprehensiveExamPrompt.includes('وضع الشرح: "امتحان شامل"'));
  assert.ok(comprehensiveExamPrompt.includes('Algebra'));
  assert.ok(comprehensiveExamPrompt.includes('مواصفات الورقة الامتحانية'));

  const prompt = buildModeSystemPrompt({
    modeId: 'script',
    basePersona: 'معلم مصري',
    subjectNameAr: 'اللغة الإنجليزية',
    subjectId: 'english',
    englishTrack: 'A-Level',
    isEnglish: true,
    activeSources: [
      {
        id: 's1',
        subjectId: 'english',
        title: 'Unit 1 Official Book',
        type: 'ministry_book',
        content: 'Present Perfect tense usage.',
        charCount: 27,
        active: true,
        createdAt: '2026-11-21',
      },
    ],
  });

  assert.ok(prompt.includes('A-Level'));
  assert.ok(prompt.includes('Unit 1 Official Book'));
  assert.ok(prompt.includes('ممنوع منعاً باتاً استخدام أي نقاط نقطية'));
  assert.ok(prompt.includes('اختصارات ذهنية وحيل حفظ'));

  const stemPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: 'معلم مصري',
    subjectNameAr: 'Mathematics',
    subjectId: 'math',
    languageSchoolMode: true,
    activeSources: [],
  });
  assert.ok(stemPrompt.includes('مدارس اللغات'));
  assert.ok(stemPrompt.includes('بالإنجليزية'));
  assert.ok(stemPrompt.includes('ممنوع تحويل الشرح كله للغة الإنجليزية'));
  assert.ok(stemPrompt.includes('بالعامية المصرية'));
  assert.ok(stemPrompt.includes('الحالات الشاذة والاستثناءات الخاصة بالقاعدة'));

  for (const modeId of ['detailed', 'script', 'specific', 'comprehensive_review'] as const) {
    const modePrompt = buildModeSystemPrompt({
      modeId,
      basePersona: 'معلم مصري',
      subjectNameAr: 'Integrated Science',
      subjectId: 'science',
      languageSchoolMode: true,
      activeSources: [],
    });
    assert.ok(modePrompt.includes('الحالات الشاذة والاستثناءات'));
  }
});

test('backup parser validates and restores state cleanly', () => {
  const initial = createInitialState();
  initial.studyMinutes = 50;
  const json = JSON.stringify(initial);
  const restored = validateAndParseBackup(json);
  assert.equal(restored.studyMinutes, 50);
  assert.equal(restored.subjects.length, 9);
  assert.equal(restored.settings.languageSchoolMode, true);

  assert.throws(() => validateAndParseBackup('{"subjects": []}'));
});

test('formatSecondsToClock formats MM:SS cleanly', () => {
  assert.equal(formatSecondsToClock(1500), '25:00');
  assert.equal(formatSecondsToClock(65), '01:05');
  assert.equal(formatSecondsToClock(0), '00:00');
});

test('mergeManualCurriculum adds new branches and lessons while preserving existing completion status', () => {
  const existing = [
    {
      id: 'b_algebra',
      title: 'الجبر',
      lessons: [{ id: 'l1', title: 'الأعداد المركبة', completed: true }],
    },
  ];

  const merged = mergeManualCurriculum(existing, [
    { title: 'الجبر', lessons: ['الأعداد المركبة', 'المعادلات التربيعية'] },
    { title: 'حساب المثلثات', lessons: ['الزاوية الموجهة'] },
    { title: 'الهندسة', lessons: [] },
  ]);

  assert.equal(merged.length, 3);
  assert.equal(merged[0].lessons.length, 2);
  assert.equal(merged[0].lessons[0].completed, true);
  assert.equal(merged[1].title, 'حساب المثلثات');
  assert.equal(merged[1].lessons[0].title, 'الزاوية الموجهة');
  assert.equal(merged[2].title, 'الهندسة');
  assert.equal(merged[2].lessons.length, 0);
});

test('buildModeSystemPrompt embeds exact lesson/branch source lookup directive and deep excerpt', () => {
  const longFiller = 'صفحة تمهيدية عن أساسيات الحساب.\n'.repeat(600);
  const targetSection =
    '\n--- صفحة 30 ---\nLesson: Complex Numbers\nImaginary unit i satisfies i^2 = -1.\n';

  const prompt = buildModeSystemPrompt({
    modeId: 'script',
    basePersona: 'معلم مصري',
    subjectNameAr: 'Mathematics',
    subjectId: 'math',
    languageSchoolMode: true,
    branchTitle: 'Algebra',
    lessonTitle: 'Complex Numbers',
    activeSources: [
      {
        id: 'src_math',
        subjectId: 'math',
        title: 'Official Math Book',
        type: 'ministry_book',
        content: `${longFiller}${targetSection}`,
        charCount: longFiller.length + targetSection.length,
        active: true,
        createdAt: '2026-11-28',
      },
    ],
  });

  assert.ok(
    prompt.includes(
      "Locate the exact section covering the lesson 'Complex Numbers' under branch 'Algebra' within the provided source excerpts (including OCR, PDFs, YouTube notes, scraped web articles, and attached images), and directly quote or ground your explanation/questions in them."
    )
  );
  assert.ok(prompt.includes('Imaginary unit i satisfies i^2 = -1.'));
  assert.ok(prompt.includes('O-Level'));
});

test('source level tags (O-Level vs A-Level) persist through backup restore and pass into Study Room prompt context', () => {
  const initial = createInitialState();
  initial.sources = [
    {
      id: 'src_legacy',
      subjectId: 'english',
      title: 'Standard Textbook',
      type: 'ministry_book',
      content: 'Grammar basics and O-Level units.',
      charCount: 33,
      active: true,
      createdAt: '2026-11-29T00:00:00Z',
    },
    {
      id: 'src_adv',
      subjectId: 'english',
      title: 'Upstream A-Level',
      type: 'summary_sheet',
      level: 'A-Level',
      content: 'Advanced literary analysis and A-Level essay structures.',
      charCount: 56,
      active: true,
      createdAt: '2026-11-29T00:00:00Z',
    },
  ];

  const restored = validateAndParseBackup(JSON.stringify(initial));
  assert.equal(restored.sources[0].level, 'O-Level');
  assert.equal(restored.sources[1].level, 'A-Level');

  const prompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: 'معلم مصري',
    subjectNameAr: 'اللغة الإنجليزية',
    subjectId: 'english',
    isEnglish: true,
    englishTrack: 'A-Level',
    branchTitle: 'Literature',
    lessonTitle: 'Advanced literary analysis',
    activeSources: restored.sources,
  });

  assert.ok(prompt.includes('O-Level'));
  assert.ok(prompt.includes('A-Level'));
  assert.ok(prompt.includes('مستوى: A-Level (مستوى رفيع / متقدم)'));
});

test('evaluateVerificationQuiz passes at >=70% (14/20) and blocks completion below 70% (13/20) with wrong-answer corrections', () => {
  assert.equal(LESSON_QUIZ_TOTAL_QUESTIONS, 20);
  assert.deepEqual(LESSON_QUIZ_DIFFICULTY_BREAKDOWN, {
    easy: 10,
    medium: 6,
    hard: 4,
  });

  const questions = Array.from({ length: LESSON_QUIZ_TOTAL_QUESTIONS }, (_, idx) => ({
    id: idx + 1,
    question: `Question ${idx + 1}`,
    options: ['A', 'B', 'C', 'D'],
    correctIndex: 1,
    difficulty: (idx < 10 ? 'easy' : idx < 16 ? 'medium' : 'hard') as 'easy' | 'medium' | 'hard',
    explanation: `Correction explanation ${idx + 1}`,
  }));

  const passingAnswers: Record<number, number> = {};
  questions.forEach((q, idx) => {
    passingAnswers[q.id] = idx < 14 ? 1 : 0; // 14/20 = 70%
  });

  const passedEval = evaluateVerificationQuiz(
    questions,
    passingAnswers,
    LESSON_QUIZ_PASS_PERCENT
  );
  assert.equal(passedEval.correct, 14);
  assert.equal(passedEval.total, 20);
  assert.equal(passedEval.percent, 70);
  assert.equal(passedEval.passed, true);
  assert.equal(passedEval.wrongItems.length, 6);
  assert.equal(passedEval.wrongItems[0].correctText, 'B');
  assert.equal(passedEval.wrongItems[0].chosenText, 'A');
  assert.ok(passedEval.wrongItems[0].explanation.includes('Correction explanation'));

  const failingAnswers: Record<number, number> = {};
  questions.forEach((q, idx) => {
    failingAnswers[q.id] = idx < 13 ? 1 : 2; // 13/20 = 65%
  });

  const failedEval = evaluateVerificationQuiz(
    questions,
    failingAnswers,
    LESSON_QUIZ_PASS_PERCENT
  );
  assert.equal(failedEval.correct, 13);
  assert.equal(failedEval.total, 20);
  assert.equal(failedEval.percent, 65);
  assert.equal(failedEval.passed, false);
  assert.equal(failedEval.wrongItems.length, 7);
});

test('validateStudyRoomInput enforces rules for all 9 modes including branch-required and comprehensive_exam lesson-lock', () => {
  for (const modeId of ['detailed', 'qa', 'specific', 'question_bank', 'exam'] as const) {
    assert.equal(isLessonRequiredForMode(modeId), true);
    assert.equal(isBranchRequiredForMode(modeId), false);
    assert.equal(isLessonLockedForMode(modeId), false);

    const missingLesson = validateStudyRoomInput({
      modeId,
      branchTitle: 'النحو',
      lessonTitle: '',
      specificPart: 'أنواع خبر كان',
      userQuestion: 'سؤال',
    });
    assert.equal(missingLesson.ok, false);
    if (!missingLesson.ok) {
      assert.equal(missingLesson.field, 'lessonTitle');
      assert.equal(
        missingLesson.message,
        'يرجى اختيار درس محدد أولاً لتفعيل هذا الوضع'
      );
    }

    const allOptionLesson = validateStudyRoomInput({
      modeId,
      branchTitle: 'النحو',
      lessonTitle: 'الكل',
      specificPart: 'أنواع خبر كان',
      userQuestion: 'سؤال',
    });
    assert.equal(allOptionLesson.ok, false);
    if (!allOptionLesson.ok) {
      assert.equal(allOptionLesson.field, 'lessonTitle');
    }
  }

  // Standard selection modes (script, quick_review)
  for (const modeId of ['script', 'quick_review'] as const) {
    assert.equal(isLessonRequiredForMode(modeId), false);
    assert.equal(isBranchRequiredForMode(modeId), false);
    assert.equal(isLessonLockedForMode(modeId), false);
    assert.deepEqual(
      validateStudyRoomInput({
        modeId,
        branchTitle: '',
        lessonTitle: '',
        specificPart: '',
        userQuestion: '',
      }),
      { ok: true }
    );
  }

  // Unit/branch-required modes (comprehensive_review, comprehensive_exam)
  for (const modeId of ['comprehensive_review', 'comprehensive_exam'] as const) {
    assert.equal(isLessonRequiredForMode(modeId), false);
    assert.equal(isBranchRequiredForMode(modeId), true);

    const missingBranch = validateStudyRoomInput({
      modeId,
      branchTitle: '',
      lessonTitle: '',
      specificPart: '',
      userQuestion: '',
    });
    assert.equal(missingBranch.ok, false);
    if (!missingBranch.ok) {
      assert.equal(missingBranch.field, 'branchTitle');
    }

    const allOptionBranch = validateStudyRoomInput({
      modeId,
      branchTitle: 'الكل',
      lessonTitle: '',
      specificPart: '',
      userQuestion: '',
    });
    assert.equal(allOptionBranch.ok, false);
    if (!allOptionBranch.ok) {
      assert.equal(allOptionBranch.field, 'branchTitle');
    }
  }

  // comprehensive_exam locks/blocks single lesson selection
  assert.equal(isLessonLockedForMode('comprehensive_exam'), true);
  const blockedLesson = validateStudyRoomInput({
    modeId: 'comprehensive_exam',
    branchTitle: 'الوحدة الأولى',
    lessonTitle: 'كان وأخواتها',
    specificPart: '',
    userQuestion: '',
  });
  assert.equal(blockedLesson.ok, false);
  if (!blockedLesson.ok) {
    assert.equal(blockedLesson.field, 'lessonTitle');
  }

  assert.deepEqual(
    validateStudyRoomInput({
      modeId: 'comprehensive_exam',
      branchTitle: 'الوحدة الأولى',
      lessonTitle: '',
      specificPart: '',
      userQuestion: '',
    }),
    { ok: true }
  );

  const emptySpecific = validateStudyRoomInput({
    modeId: 'specific',
    lessonTitle: 'كان وأخواتها',
    specificPart: '   ',
    userQuestion: 'ملاحظة إضافية',
  });
  assert.equal(emptySpecific.ok, false);
  if (!emptySpecific.ok) {
    assert.equal(emptySpecific.field, 'specificPart');
    assert.equal(
      emptySpecific.message,
      'يرجى كتابة الجزء المراد شرحه أولاً لتفعيل هذا الوضع'
    );
  }

  const validSpecific = validateStudyRoomInput({
    modeId: 'specific',
    lessonTitle: 'كان وأخواتها',
    specificPart: 'أنواع خبر كان',
    userQuestion: '',
  });
  assert.deepEqual(validSpecific, { ok: true });

  const emptyQa = validateStudyRoomInput({
    modeId: 'qa',
    lessonTitle: 'كان وأخواتها',
    specificPart: 'أنواع خبر كان',
    userQuestion: '  ',
  });
  assert.equal(emptyQa.ok, false);
  if (!emptyQa.ok) {
    assert.equal(emptyQa.field, 'userQuestion');
  }

  const validDetailed = validateStudyRoomInput({
    modeId: 'detailed',
    lessonTitle: 'كان وأخواتها',
    specificPart: '',
    userQuestion: '',
  });
  assert.deepEqual(validDetailed, { ok: true });
});

test('buildModeSystemPrompt injects exact specificPart directive and uses it for source lookup', () => {
  const filler = 'فقرة عامة عن المنهج.\n'.repeat(300);
  const specificExcerpt =
    '\n--- صفحة 18 ---\nحالة شاذة في المميز (Discriminant): عندما يكون b^2 - 4ac < 0 فإن الجذرين مركبان غير حقيقيين.\n';

  const prompt = buildModeSystemPrompt({
    modeId: 'specific',
    basePersona: 'معلم مصري',
    subjectNameAr: 'Mathematics',
    subjectId: 'math',
    languageSchoolMode: true,
    specificPart: 'حالة المميز السالب Discriminant < 0',
    activeSources: [
      {
        id: 'src_math_disc',
        subjectId: 'math',
        title: 'Algebra Guide',
        type: 'summary_sheet',
        level: 'O-Level',
        content: `${filler}${specificExcerpt}`,
        charCount: filler.length + specificExcerpt.length,
        active: true,
        createdAt: '2026-11-29T00:00:00Z',
      },
    ],
  });

  assert.ok(prompt.includes('حالة المميز السالب Discriminant < 0'));
  assert.ok(prompt.includes('الجزء المراد شرحه حصرياً'));
  assert.ok(prompt.includes('b^2 - 4ac < 0'));
});

test('isStrictArabicSubject matches all four Arabic-only humanities subjects and variants while excluding bilingual subjects', () => {
  for (const name of [
    'الفلسفة والمنطق',
    'الفلسفة و المنطق',
    'اللغة العربية',
    'اللقة العربية',
    'التربية الدينية',
    'التاريخ',
  ]) {
    assert.equal(isStrictArabicSubject(name), true, `Expected strict Arabic for ${name}`);
  }

  for (const name of [
    'اللغة الإنجليزية',
    'اللغة الألمانية',
    'Mathematics',
    'الرياضيات',
    'Integrated Science',
    'العلوم المتكاملة',
    'Physics',
    'Chemistry',
    'Biology',
    'Programming & AI',
  ]) {
    assert.equal(isStrictArabicSubject(name), false, `Expected bilingual allowed for ${name}`);
  }
});

test('buildModeSystemPrompt enforces strict Standard Arabic with zero Latin directives for Arabic-only subjects across all 9 modes', () => {
  const arabicSubjects = [
    { id: 'philosophy' as const, name: 'الفلسفة والمنطق' },
    { id: 'arabic' as const, name: 'اللغة العربية' },
    { id: 'religion' as const, name: 'التربية الدينية' },
    { id: 'history' as const, name: 'التاريخ' },
  ];

  for (const subject of arabicSubjects) {
    for (const mode of STUDY_MODES) {
      const prompt = buildModeSystemPrompt({
        modeId: mode.id,
        basePersona: DEFAULT_SYSTEM_INSTRUCTION,
        subjectNameAr: subject.name,
        subjectId: subject.id,
        branchTitle: 'الوحدة الأولى',
        lessonTitle: 'الدرس الأول',
        specificPart: mode.id === 'specific' ? 'مفهوم التفكير الفلسفي' : undefined,
        activeSources: [
          {
            id: 's_ar',
            subjectId: subject.id,
            title: 'كتاب الوزارة',
            type: 'ministry_book',
            level: 'O-Level',
            content: 'محتوى الدرس الأول في المنهج المصري باللغة العربية الفصحى.',
            charCount: 55,
            active: true,
            createdAt: '2026-11-30T00:00:00Z',
          },
        ],
      });

      assert.ok(
        prompt.includes(STRICT_ARABIC_SYSTEM_INSTRUCTION),
        `Missing strict Arabic instruction for ${subject.name} in mode ${mode.id}`
      );
      assert.equal(prompt.includes('Scientific, Mathematical'), false);
      assert.equal(prompt.includes('Key Takeaways'), false);
      assert.equal(prompt.includes('Edge Cases'), false);
      assert.equal(prompt.includes('Locate the exact section'), false);
      assert.equal(prompt.includes('O-Level'), false);
      assert.equal(prompt.includes('Absolute Hard'), false);
    }
  }

  // Bilingual subject still allows bilingual terminology as normal
  const sciencePrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectNameAr: 'Integrated Science',
    subjectId: 'science',
    languageSchoolMode: true,
    activeSources: [],
  });
  assert.equal(sciencePrompt.includes(STRICT_ARABIC_SYSTEM_INSTRUCTION), false);
  assert.ok(sciencePrompt.includes('Scientific, Math & Coding Terms'));
});

test('Quiz generators enforce strict Egyptian Arabic for Arabic-only subjects and exact 50/35/10/5 breakdown for 100-question bank', () => {
  const [batch1Arabic, batch2Arabic] = buildQuestionBankBatchPrompts('اختبار فلسفة', true);
  assert.ok(batch1Arabic.includes('بالعامية المصرية'));
  assert.ok(batch1Arabic.includes('ممنوع تماماً استخدام اللغة العربية الفصحى'));
  assert.ok(batch1Arabic.includes('50 سؤال'));
  assert.ok(batch2Arabic.includes('بالعامية المصرية'));
  assert.ok(batch2Arabic.includes('35 سؤال'));
  assert.ok(batch2Arabic.includes('10 أسئلة'));
  assert.ok(batch2Arabic.includes('5 أسئلة'));
  assert.equal(/[A-Za-z]/.test(batch1Arabic), false);
  assert.equal(/[A-Za-z]/.test(batch2Arabic), false);

  const [batch1Bilingual, batch2Bilingual] = buildQuestionBankBatchPrompts('اختبار علوم', false);
  assert.ok(batch1Bilingual.includes('بالعامية المصرية'));
  assert.ok(batch1Bilingual.includes('50 سؤال'));
  assert.ok(batch2Bilingual.includes('35 سؤال'));
  assert.ok(batch2Bilingual.includes('10 أسئلة'));
  assert.ok(batch2Bilingual.includes('5 أسئلة'));

  const verificationArabic = buildLessonVerificationSystemPrompt({
    subjectId: 'history',
    subjectNameAr: 'التاريخ',
    branchTitle: 'الحضارة المصرية',
    lessonTitle: 'عوامل قيام الحضارة',
    activeSources: [
      {
        id: 's_hist',
        subjectId: 'history',
        title: 'كتاب التاريخ',
        type: 'ministry_book',
        level: 'O-Level',
        content: 'نهر النيل والموقع الجغرافي من عوامل قيام الحضارة المصرية.',
        charCount: 60,
        active: true,
        createdAt: '2026-11-30T00:00:00Z',
      },
    ],
    excerptsText: 'نهر النيل والموقع الجغرافي من عوامل قيام الحضارة المصرية.',
  });
  assert.ok(verificationArabic.includes(STRICT_ARABIC_SYSTEM_INSTRUCTION));
  assert.ok(verificationArabic.includes('20 سؤال'));
  assert.ok(verificationArabic.includes('10 أسئلة سهلة'));
  assert.ok(verificationArabic.includes('6 أسئلة متوسطة'));
  assert.ok(verificationArabic.includes('4 أسئلة صعبة'));
  assert.equal(verificationArabic.includes('20 questions EXACTLY'), false);
  assert.equal(verificationArabic.includes('Locate the exact section'), false);

  const verificationStem = buildLessonVerificationSystemPrompt({
    subjectId: 'math',
    subjectNameAr: 'Mathematics',
    branchTitle: 'Algebra',
    lessonTitle: 'Quadratic Equations',
    activeSources: [],
    excerptsText: '',
    languageSchoolMode: true,
  });
  assert.equal(verificationStem.includes(STRICT_ARABIC_SYSTEM_INSTRUCTION), false);
  assert.ok(verificationStem.includes('قاعدة مدارس اللغات'));
  assert.ok(verificationStem.includes('20 questions EXACTLY'));
  assert.ok(verificationStem.includes('10 أسئلة سهلة'));
  assert.ok(verificationStem.includes('6 أسئلة متوسطة'));
  assert.ok(verificationStem.includes('4 أسئلة صعبة'));
});

test('normalizeBranchTree provides backward compatibility for legacy flat localStorage branches and supports arbitrary nested children', () => {
  const legacyFlat = [
    {
      id: 'b_flat',
      title: 'النحو',
      lessons: [{ id: 'l_flat', title: 'كان وأخواتها', completed: true }],
    },
    {
      id: 'b_parent',
      title: 'الأدب',
      lessons: [],
      children: [
        {
          id: 'b_child',
          title: 'العصر الجاهلي',
          lessons: [{ id: 'l_child', title: 'المعلقات', completed: false }],
          subBranches: [
            {
              id: 'b_grandchild',
              title: 'شعراء المعلقات',
              lessons: [{ id: 'l_grand', title: 'امرؤ القيس', completed: true }],
            },
          ],
        },
      ],
    },
  ];

  const normalized = normalizeBranchTree(legacyFlat);
  assert.equal(normalized.length, 2);
  assert.deepEqual(normalized[0].subBranches, []);
  assert.equal(normalized[0].lessons[0].completed, true);

  assert.equal(normalized[1].subBranches?.length, 1);
  assert.equal(normalized[1].subBranches?.[0].title, 'العصر الجاهلي');
  assert.equal(normalized[1].subBranches?.[0].subBranches?.[0].title, 'شعراء المعلقات');
  assert.deepEqual(normalized[1].subBranches?.[0].subBranches?.[0].subBranches, []);

  // Backward compatibility through validateAndParseBackup (used when loading localStorage)
  const initial = createInitialState();
  (initial.subjects[0].branches as unknown) = legacyFlat;
  const restored = validateAndParseBackup(JSON.stringify(initial));
  assert.deepEqual(restored.subjects[0].branches[0].subBranches, []);
  assert.equal(
    restored.subjects[0].branches[1].subBranches?.[0].subBranches?.[0].lessons[0].title,
    'امرؤ القيس'
  );
});

test('recursive tree CRUD operations, deep stats, and full path formatting work across unlimited sub-branch depths', () => {
  let tree = normalizeBranchTree([
    { id: 'root_1', title: 'الفرع الرئيسي', lessons: [] },
  ]);

  // Add depth-1, depth-2, and depth-3 nested sub-branches
  tree = addSubBranchToTree(tree, 'root_1', 'الفرع الفرعي');
  const sub1Id = tree[0].subBranches![0].id;

  tree = addSubBranchToTree(tree, sub1Id, 'فرع أعمق');
  const sub2Id = tree[0].subBranches![0].subBranches![0].id;

  // Add lessons at root and nested levels
  tree = addLessonToBranchInTree(tree, 'root_1', 'درس تمهيدي');
  tree = addLessonToBranchInTree(tree, sub1Id, 'اسم الدرس');
  tree = addLessonToBranchInTree(tree, sub2Id, 'درس متقدم');

  const sub1LessonId = tree[0].subBranches![0].lessons[0].id;
  const sub2LessonId = tree[0].subBranches![0].subBranches![0].lessons[0].id;

  // Toggle completion inside deep sub-branch and rename lesson/branch
  tree = toggleLessonCompletionInTree(tree, sub2Id, sub2LessonId, true);
  tree = renameLessonInBranchTree(tree, sub2Id, sub2LessonId, 'درس متقدم محدث');
  tree = renameBranchInTree(tree, sub2Id, 'فرع مستوى ثالث');

  // Verify stats aggregate recursively across all depths
  const branchStats = getBranchStats(tree[0]);
  assert.equal(branchStats.branchCount, 3);
  assert.equal(branchStats.lessonCount, 3);
  assert.equal(branchStats.completedCount, 1);

  const subjectStats = getSubjectStats({
    id: 'arabic',
    nameAr: 'اللغة العربية',
    nameEn: 'Arabic Language',
    description: '',
    branches: tree,
  });
  assert.equal(subjectStats.branchCount, 3);
  assert.equal(subjectStats.lessonCount, 3);
  assert.equal(subjectStats.completedCount, 1);
  assert.equal(subjectStats.completionPercent, 33);

  // Verify flattened paths match "الفرع الرئيسي > الفرع الفرعي > اسم الدرس"
  const flatBranches = flattenBranchesWithPaths(tree);
  assert.deepEqual(
    flatBranches.map((b) => `${b.depth}:${b.fullPath}`),
    [
      '0:الفرع الرئيسي',
      '1:الفرع الرئيسي > الفرع الفرعي',
      '2:الفرع الرئيسي > الفرع الفرعي > فرع مستوى ثالث',
    ]
  );

  const flatLessons = flattenLessonsWithPaths(tree);
  assert.deepEqual(
    flatLessons.map((l) => l.fullLabel),
    [
      'الفرع الرئيسي > درس تمهيدي',
      'الفرع الرئيسي > الفرع الفرعي > اسم الدرس',
      'الفرع الرئيسي > الفرع الفرعي > فرع مستوى ثالث > درس متقدم محدث',
    ]
  );

  // Verify recursive lookup for Mastery Quiz modal
  const found = findBranchAndLessonById(tree, sub1Id, sub1LessonId);
  assert.ok(found);
  assert.equal(found.branchPath, 'الفرع الرئيسي > الفرع الفرعي');
  assert.equal(found.fullLabel, 'الفرع الرئيسي > الفرع الفرعي > اسم الدرس');

  // Verify recursive deletion of lesson and nested sub-branch
  tree = deleteLessonFromBranchTree(tree, sub2Id, sub2LessonId);
  assert.equal(getBranchStats(tree[0]).lessonCount, 2);

  tree = deleteBranchFromTree(tree, sub1Id);
  assert.equal(tree[0].subBranches?.length, 0);
  assert.equal(getBranchStats(tree[0]).lessonCount, 1);
});

test('normalizeTeacherChatTurns drops leading model turns, trims blanks, and merges consecutive same-role turns', () => {
  const normalized = normalizeTeacherChatTurns([
    { role: 'model', content: 'مرحباً بك' },
    { role: 'user', content: '   ' },
    { role: 'user', content: 'سؤال أول' },
    { role: 'user', content: 'توضيح إضافي' },
    { role: 'model', content: 'إجابة المعلم' },
    { role: 'user', content: 'سؤال متابعة' },
  ]);

  assert.equal(normalized.length, 3);
  assert.deepEqual(normalized, [
    { role: 'user', content: 'سؤال أول\n\nتوضيح إضافي' },
    { role: 'model', content: 'إجابة المعلم' },
    { role: 'user', content: 'سؤال متابعة' },
  ]);
});

test('buildTeacherChatSystemPrompt supports step-by-step check-ins, source grounding, and strict Standard Arabic for humanities', () => {
  const mathPrompt = buildTeacherChatSystemPrompt({
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'math',
    subjectNameAr: 'Mathematics',
    languageSchoolMode: true,
    branchTitle: 'Algebra',
    lessonTitle: 'Complex Numbers',
    latestUserQuery: 'Imaginary unit i',
    activeSources: [
      {
        id: 's_math_chat',
        subjectId: 'math',
        title: 'Official Algebra Book',
        type: 'ministry_book',
        level: 'O-Level',
        content: 'Complex Numbers: The imaginary unit i satisfies i^2 = -1.',
        charCount: 60,
        active: true,
        createdAt: '2026-11-30T00:00:00Z',
      },
    ],
  });

  assert.ok(mathPrompt.includes('خطوة بخطوة'));
  assert.ok(mathPrompt.includes('سؤال متابعة'));
  assert.ok(mathPrompt.includes('imaginary unit i satisfies i^2 = -1.'));
  assert.ok(mathPrompt.includes('مدارس اللغات'));

  for (const subject of [
    { id: 'philosophy' as const, name: 'الفلسفة والمنطق' },
    { id: 'arabic' as const, name: 'اللغة العربية' },
    { id: 'religion' as const, name: 'التربية الدينية' },
    { id: 'history' as const, name: 'التاريخ' },
  ]) {
    const strictPrompt = buildTeacherChatSystemPrompt({
      basePersona: DEFAULT_SYSTEM_INSTRUCTION,
      subjectId: subject.id,
      subjectNameAr: subject.name,
      branchTitle: 'الوحدة الأولى',
      lessonTitle: 'الدرس الأول',
      latestUserQuery: 'اشرح الفكرة الأولى',
      activeSources: [
        {
          id: `src_${subject.id}`,
          subjectId: subject.id,
          title: 'الكتاب المدرسي',
          type: 'ministry_book',
          level: 'O-Level',
          content: 'نص الدرس الأول في المنهج المصري باللغة العربية الفصحى.',
          charCount: 55,
          active: true,
          createdAt: '2026-11-30T00:00:00Z',
        },
      ],
    });

    assert.ok(strictPrompt.includes(STRICT_ARABIC_SYSTEM_INSTRUCTION));
    assert.ok(strictPrompt.includes('نص الدرس الأول في المنهج المصري'));
    assert.equal(strictPrompt.includes('O-Level'), false);
    assert.equal(strictPrompt.includes('Check-in Question'), false);
    assert.equal(strictPrompt.includes('Locate and ground'), false);
  }
});

test('video_link source type validates http/https URLs strictly and persists alongside existing source types', () => {
  assert.equal(SOURCE_TYPE_LABELS.video_link, 'لينك فيديو');
  assert.equal(isValidHttpUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
  assert.equal(isValidHttpUrl('http://example.com/lesson-1'), true);
  assert.equal(isValidHttpUrl('youtube.com/watch?v=123'), false);
  assert.equal(isValidHttpUrl('ftp://example.com/video.mp4'), false);
  assert.equal(isValidHttpUrl('https://not valid spaces.com'), false);

  const emptyVideo = validateSourceSubmission({
    title: 'شرح الدرس الأول',
    type: 'video_link',
    content: '   ',
  });
  assert.equal(emptyVideo.ok, false);
  if (!emptyVideo.ok) {
    assert.equal(emptyVideo.field, 'content');
    assert.ok(emptyVideo.message.includes('يرجى إدخال رابط فيديو صحيح'));
  }

  const invalidVideo = validateSourceSubmission({
    title: 'شرح الدرس الأول',
    type: 'video_link',
    content: 'مجرد نص غير صالح كرابط',
  });
  assert.equal(invalidVideo.ok, false);
  if (!invalidVideo.ok) {
    assert.equal(invalidVideo.field, 'content');
  }

  const validVideo = validateSourceSubmission({
    title: 'شرح الجبر',
    type: 'video_link',
    content: '  https://youtu.be/abc123xyz  ',
  });
  assert.deepEqual(validVideo, {
    ok: true,
    cleanTitle: 'شرح الجبر',
    cleanContent: 'https://youtu.be/abc123xyz',
  });

  // Existing non-URL source types remain unchanged
  const validBook = validateSourceSubmission({
    title: 'كتاب الوزارة',
    type: 'ministry_book',
    content: 'نص الدرس الأول',
  });
  assert.equal(validBook.ok, true);

  // Backup / localStorage persistence preserves video_link
  const state = createInitialState();
  state.sources.push({
    id: 'src_vid_1',
    subjectId: 'math',
    title: 'فيديو شرح الأعداد المركبة',
    type: 'video_link',
    level: 'O-Level',
    content: 'https://www.youtube.com/watch?v=abc123',
    charCount: 39,
    active: true,
    createdAt: '2026-11-30T07:45:00Z',
  });
  const restored = validateAndParseBackup(JSON.stringify(state));
  assert.equal(restored.sources[0].type, 'video_link');
  assert.equal(restored.sources[0].content, 'https://www.youtube.com/watch?v=abc123');
});

test('detectLinkSourceKind distinguishes YouTube vs external web_article URLs and persists web_article', () => {
  assert.equal(SOURCE_TYPE_LABELS.web_article, 'مقال / موقع خارجي');
  assert.equal(isYouTubeUrl('https://www.youtube.com/watch?v=xyz'), true);
  assert.equal(isYouTubeUrl('https://moe.gov.eg/ar/curriculum'), false);

  assert.equal(detectLinkSourceKind('https://youtu.be/abc123'), 'youtube');
  assert.equal(detectLinkSourceKind('https://moe.gov.eg/ar/physics'), 'web_article');
  assert.equal(detectLinkSourceKind('not-a-url'), 'invalid');

  const validArticle = validateSourceSubmission({
    title: 'بوابة التعليم الإلكتروني',
    type: 'web_article',
    content: 'شرح الدرس الأول من موقع الوزارة الرسمي',
  });
  assert.equal(validArticle.ok, true);

  const state = createInitialState();
  state.sources.push({
    id: 'src_web_1',
    subjectId: 'science',
    title: 'مقال وزارة التربية والتعليم',
    type: 'web_article',
    level: 'O-Level',
    content: 'محتوى مستخرج من صفحة الوزارة',
    sourceUrl: 'https://moe.gov.eg/ar/science',
    charCount: 31,
    active: true,
    createdAt: '2026-12-04T00:00:00Z',
  });
  const restored = validateAndParseBackup(JSON.stringify(state));
  assert.equal(restored.sources[0].type, 'web_article');
  assert.equal(restored.sources[0].sourceUrl, 'https://moe.gov.eg/ar/science');
});

test('sanitizeStrictArabicOutput strips Latin words, parenthetical glosses, and converts foreign era abbreviations', () => {
  const dirty =
    'نشأت الفلسفة (Philosophy) في بلاد اليونان عام 600 B.C. وتطورت في القرن الرابع BCE والعصر الميلادي 100 A.D. وفق المنهج Rationalism [العقلانية Logic].';
  const cleaned = sanitizeStrictArabicOutput(dirty);

  assert.equal(/[A-Za-z]/.test(cleaned), false, `Expected zero Latin letters, got: ${cleaned}`);
  assert.ok(cleaned.includes('قبل الميلاد'));
  assert.ok(cleaned.includes('ميلادية'));
  assert.ok(cleaned.includes('نشأت الفلسفة'));
  assert.ok(cleaned.includes('600'));
  assert.ok(cleaned.includes('100'));
});

test('strict Arabic humanities subjects emit ZERO Latin characters across all 9 modes, quizzes, and Teacher Chat prompts', () => {
  const arabicSubjects = [
    { id: 'philosophy' as const, name: 'الفلسفة والمنطق' },
    { id: 'arabic' as const, name: 'اللغة العربية' },
    { id: 'history' as const, name: 'التاريخ' },
    { id: 'religion' as const, name: 'التربية الدينية' },
  ];

  for (const subject of arabicSubjects) {
    const sampleSources = [
      {
        id: `src_${subject.id}`,
        subjectId: subject.id,
        title: 'مقال موقع الوزارة',
        type: 'web_article' as const,
        level: 'A-Level' as const,
        sourceUrl: 'https://moe.gov.eg/ar/lesson-1',
        content: 'محتوى الدرس الأول في المنهج المصري باللغة العربية الفصحى.',
        charCount: 55,
        active: true,
        createdAt: '2026-12-04T00:00:00Z',
      },
    ];

    for (const mode of STUDY_MODES) {
      const modePrompt = buildModeSystemPrompt({
        modeId: mode.id,
        basePersona: DEFAULT_SYSTEM_INSTRUCTION,
        subjectNameAr: subject.name,
        subjectId: subject.id,
        branchTitle: 'الوحدة الأولى',
        lessonTitle: 'الدرس الأول',
        specificPart: mode.id === 'specific' ? 'الجزئية الأولى' : undefined,
        activeSources: sampleSources,
      });

      assert.equal(
        /[A-Za-z]/.test(modePrompt),
        false,
        `Found Latin characters in buildModeSystemPrompt(${subject.name}, ${mode.id})`
      );
    }

    const [qb1, qb2] = buildQuestionBankBatchPrompts('الدرس الأول', true);
    assert.equal(/[A-Za-z]/.test(qb1), false, `Found Latin characters in qb1 for ${subject.name}`);
    assert.equal(/[A-Za-z]/.test(qb2), false, `Found Latin characters in qb2 for ${subject.name}`);

    const verificationPrompt = buildLessonVerificationSystemPrompt({
      subjectId: subject.id,
      subjectNameAr: subject.name,
      branchTitle: 'الوحدة الأولى',
      lessonTitle: 'الدرس الأول',
      activeSources: sampleSources,
      excerptsText: 'محتوى الدرس الأول في المنهج المصري باللغة العربية الفصحى.',
    });
    assert.equal(
      /[A-Za-z]/.test(verificationPrompt),
      false,
      `Found Latin characters in buildLessonVerificationSystemPrompt for ${subject.name}`
    );

    const chatPrompt = buildTeacherChatSystemPrompt({
      basePersona: DEFAULT_SYSTEM_INSTRUCTION,
      subjectId: subject.id,
      subjectNameAr: subject.name,
      branchTitle: 'الوحدة الأولى',
      lessonTitle: 'الدرس الأول',
      latestUserQuery: 'اشرح الفكرة الأولى',
      activeSources: sampleSources,
    });
    assert.equal(
      /[A-Za-z]/.test(chatPrompt),
      false,
      `Found Latin characters in buildTeacherChatSystemPrompt for ${subject.name}`
    );
  }
});

test('sanitizeForeignTokenizerGlitches strips CJK and Cyrillic characters while preserving Arabic, English, and digits', () => {
  const dirty = 'الدرس الأول يشرح المعادلة 的 والمنهج في الفيزياء Привет يعني سرعة 10 m/s';
  const cleaned = sanitizeForeignTokenizerGlitches(dirty);
  assert.equal(cleaned.includes('的'), false);
  assert.equal(cleaned.includes('Привет'), false);
  assert.ok(cleaned.includes('الدرس الأول يشرح المعادلة'));
  assert.ok(cleaned.includes('10 m/s'));
});

test('SourceItem.images persist safely through validateAndParseBackup and attach visual grounding instructions in prompts', () => {
  const safeImg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD=';
  const state = createInitialState();
  state.sources.push({
    id: 'src_with_imgs',
    subjectId: 'science',
    title: 'ملزمة العلوم المصورة',
    type: 'summary_sheet',
    level: 'O-Level',
    content: 'محتوى الدرس الأول في التفاعلات الكيميائية.',
    images: [
      { id: 'img_sci_1', label: 'صفحة 1', dataUrl: safeImg, pageNumber: 1 },
      { id: 'img_sci_unsafe', label: 'unsafe', dataUrl: 'http://127.0.0.1/evil.png', pageNumber: 2 },
    ],
    charCount: 44,
    active: true,
    createdAt: '2026-12-05T00:00:00Z',
  });

  const restored = validateAndParseBackup(JSON.stringify(state));
  assert.equal(restored.sources[0].images?.length, 1);
  assert.equal(restored.sources[0].images?.[0].dataUrl, safeImg);

  const studyPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectNameAr: 'Integrated Science',
    subjectId: 'science',
    lessonTitle: 'التفاعلات الكيميائية',
    activeSources: restored.sources,
  });
  assert.ok(studyPrompt.includes('1 صورة من صفحات المصادر'));
  assert.ok(studyPrompt.includes('1 صور'));

  const chatPrompt = buildTeacherChatSystemPrompt({
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'science',
    subjectNameAr: 'Integrated Science',
    lessonTitle: 'التفاعلات الكيميائية',
    activeSources: restored.sources,
  });
  assert.ok(chatPrompt.includes('1 صورة من المصادر'));

  const quizPrompt = buildLessonVerificationSystemPrompt({
    subjectId: 'science',
    subjectNameAr: 'Integrated Science',
    branchTitle: 'Unit 1',
    lessonTitle: 'التفاعلات الكيميائية',
    activeSources: restored.sources,
    excerptsText: 'محتوى الدرس الأول',
    matchedImagesCount: 1,
  });
  assert.ok(quizPrompt.includes('1 صورة من المصادر'));
});

test('fetchYouTubeTranscriptFromApi extracts full transcript and surfaces Egyptian warning when captions disabled', async () => {
  const successFetch = (async () =>
    new Response(
      JSON.stringify({
        ok: true,
        title: 'شرح التفاضل',
        content: 'عنوان الفيديو: شرح التفاضل\n\nالنص الكامل لمحتوى الفيديو (العربية):\nالمشتقة الأولى للدالة تعبر عن ميل المماس.',
        url: 'https://www.youtube.com/watch?v=EduVid12345',
        source: 'youtube-captions',
        sourceType: 'youtube',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  const okRes = await fetchYouTubeTranscriptFromApi(
    'https://www.youtube.com/watch?v=EduVid12345',
    successFetch
  );
  assert.equal(okRes.sourceType, 'youtube');
  assert.equal(okRes.source, 'youtube-captions');
  assert.equal(okRes.title, 'شرح التفاضل');
  assert.ok(okRes.content.includes('ميل المماس'));

  const abortFetch = (async () => {
    const abortErr = new Error('The operation was aborted.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }) as typeof fetch;

  await assert.rejects(
    () =>
      fetchYouTubeTranscriptFromApi(
        'https://www.youtube.com/watch?v=SlowVid1234',
        abortFetch
      ),
    (err: unknown) =>
      err instanceof Error &&
      err.message.includes('انتهت مهلة استخراج شرح الفيديو (1200 ثانية)')
  );

  const disabledFetch = (async () =>
    new Response(
      JSON.stringify({
        ok: false,
        captionsDisabled: true,
        error: YOUTUBE_NO_CAPTIONS_WARNING,
      }),
      { status: 422, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  await assert.rejects(
    () =>
      fetchYouTubeTranscriptFromApi(
        'https://www.youtube.com/watch?v=NoCap123456',
        disabledFetch
      ),
    (err: unknown) =>
      err instanceof Error && err.message === YOUTUBE_NO_CAPTIONS_WARNING
  );
});

test('sourceLookup skips bare URL-only video sources to prevent hallucination and uses full YouTube transcript content', () => {
  assert.equal(isBareUrlOnlySourceContent('https://www.youtube.com/watch?v=abc123'), true);
  assert.equal(isBareUrlOnlySourceContent('عنوان الفيديو: شرح الجبر\nالنص الكامل...'), false);

  const bareVideoOnly = extractRelevantSourceExcerpts({
    activeSources: [
      {
        id: 'yt_bare',
        subjectId: 'math',
        title: 'فيديو الأعداد المركبة',
        type: 'video_link',
        level: 'O-Level',
        content: 'https://www.youtube.com/watch?v=abc123',
        sourceUrl: 'https://www.youtube.com/watch?v=abc123',
        charCount: 39,
        active: true,
        createdAt: '2026-12-05T00:00:00Z',
      },
    ],
    lessonTitle: 'الأعداد المركبة',
  });
  assert.equal(bareVideoOnly.excerptsText, '');

  const transcriptVideo = extractRelevantSourceExcerpts({
    activeSources: [
      {
        id: 'yt_full',
        subjectId: 'math',
        title: 'فيديو الأعداد المركبة',
        type: 'video_link',
        level: 'O-Level',
        content:
          'عنوان الفيديو: فيديو الأعداد المركبة\n\nالنص الكامل لمحتوى الفيديو (العربية):\nالعدد التخيلي ت هو الجذر التربيعي للعدد سالب واحد وتُستخدم الأعداد المركبة لحل المعادلات.',
        sourceUrl: 'https://www.youtube.com/watch?v=EduVid12345',
        charCount: 160,
        active: true,
        createdAt: '2026-12-05T00:00:00Z',
      },
    ],
    lessonTitle: 'الأعداد المركبة',
  });
  assert.ok(transcriptVideo.excerptsText.includes('العدد التخيلي ت هو الجذر التربيعي'));
  assert.equal(transcriptVideo.matchedCount, 1);

  const validTranscriptSubmit = validateSourceSubmission({
    title: 'فيديو الأعداد المركبة',
    type: 'video_link',
    content: 'عنوان الفيديو: فيديو الأعداد المركبة\nالعدد التخيلي ت',
    sourceUrl: 'https://www.youtube.com/watch?v=EduVid12345',
  });
  assert.equal(validTranscriptSubmit.ok, true);
});

test('sanitizeStrictArabicOutput preserves [[SOURCE_PAGE]] tags and SVG diagrams while keeping descriptions and diagram text Arabic-only', () => {
  const input = [
    'الفلسفة Philosophy بتعلمنا نفكر صح.',
    '',
    '[[SOURCE_PAGE: src_1700_abcd | 12 | جدول Logical Thinking مقارنة التفكير]]',
    '',
    '```svg',
    '<svg viewBox="0 0 800 450" direction="rtl"><rect x="20" y="20" width="200" height="80" fill="#1e293b" /><text x="120" y="60" fill="#f8fafc">مراحل التفكير Logic</text></svg>',
    '```',
  ].join('\n');

  const sanitized = sanitizeStrictArabicOutput(input);

  assert.ok(sanitized.includes('[[SOURCE_PAGE: src_1700_abcd | 12 | جدول مقارنة التفكير]]'));
  assert.ok(sanitized.includes('viewBox="0 0 800 450"'));
  assert.ok(sanitized.includes('fill="#1e293b"'));
  assert.ok(sanitized.includes('مراحل التفكير'));
  assert.equal(/Philosophy|Logical Thinking|Logic/i.test(sanitized), false);
});

test('validateAndParseBackup preserves hasPdfBlob metadata flag on sources', () => {
  const state = createInitialState();
  state.sources.push({
    id: 'src_pdf_1',
    subjectId: 'science',
    title: 'كتاب العلوم المتكاملة',
    type: 'ministry_book',
    level: 'O-Level',
    content: '--- [صفحة 1] ---\nالنظام البيئي',
    charCount: 30,
    pageCount: 40,
    hasPdfBlob: true,
    active: true,
    createdAt: '2026-12-06T00:00:00Z',
  });

  const restored = validateAndParseBackup(JSON.stringify(state));
  assert.equal(restored.sources[0]?.hasPdfBlob, true);
});

test('sanitizeStrictArabicOutput preserves ```mermaid flowchart TD, <br/> line breaks, and legacy structure while stripping stray English words', () => {
  const input = [
    'الفلسفة Philosophy بتخلينا نفكر.',
    '',
    '```mermaid',
    'flowchart TD',
    '  A["العصر اليوناني<br/>سقراط: مبدأ اعرف نفسك Philosophy"] --> B["العصر الوسيط<br/>التوفيق بين الفلسفة والدين Logic"]',
    '  A --> C["تحديات الموقف الفلسفي Challenges"]',
    '```',
  ].join('\n');

  const sanitized = sanitizeStrictArabicOutput(input);
  assert.ok(sanitized.includes('```mermaid\nflowchart TD'));
  assert.ok(
    sanitized.includes(
      'A["العصر اليوناني<br/>سقراط: مبدأ اعرف نفسك"] --> B["العصر الوسيط<br/>التوفيق بين الفلسفة والدين"]'
    )
  );
  assert.ok(sanitized.includes('A --> C["تحديات الموقف الفلسفي"]'));
  assert.equal(/Philosophy|Logic|Challenges/i.test(sanitized), false);
});

test('isVisualExplanationMode includes explanation/study modes and excludes exam, quiz, Q&A, and script modes', () => {
  assert.equal(isVisualExplanationMode('detailed'), true);
  assert.equal(isVisualExplanationMode('specific'), true);
  assert.equal(isVisualExplanationMode('quick_review'), true);
  assert.equal(isVisualExplanationMode('comprehensive_review'), true);

  assert.equal(isVisualExplanationMode('exam'), false);
  assert.equal(isVisualExplanationMode('comprehensive_exam'), false);
  assert.equal(isVisualExplanationMode('question_bank'), false);
  assert.equal(isVisualExplanationMode('qa'), false);
  assert.equal(isVisualExplanationMode('script'), false);
});

test('sanitizeStrictArabicOutput preserves internal [[WEB_IMAGE]] English query while keeping visible caption purely Arabic', () => {
  const input = [
    'المماليك History حاربوا في معركة تاريخية كبيرة.',
    '',
    '[[WEB_IMAGE: Averroes | ابن رشد الفيلسوف Medieval الأندلسي]]',
  ].join('\n');

  const sanitized = sanitizeStrictArabicOutput(input);
  assert.ok(
    sanitized.includes('[[WEB_IMAGE: Averroes | ابن رشد الفيلسوف الأندلسي]]')
  );
  assert.equal(sanitized.includes('History'), false);
  assert.equal(sanitized.includes('Medieval'), false);
});

test('playlist source type detection and client API wrappers validate URLs and normalize search/playlist items', async () => {
  assert.equal(SOURCE_TYPE_LABELS.playlist, 'قائمة تشغيل');
  assert.equal(hasYouTubePlaylistParam('https://www.youtube.com/playlist?list=PL12345'), true);
  assert.equal(
    hasYouTubePlaylistParam('https://www.youtube.com/watch?v=EduVid12345&list=PL67890'),
    true
  );
  assert.equal(hasYouTubePlaylistParam('https://www.youtube.com/watch?v=EduVid12345'), false);
  assert.equal(hasYouTubePlaylistParam('https://evil.com/?list=PL12345'), false);

  const searchFetch = (async () =>
    new Response(
      JSON.stringify({
        ok: true,
        videos: [
          {
            videoId: 'SearchVid01',
            title: 'شرح الفلسفة للصف الأول الثانوي',
            channelName: 'قناة التعليم',
            duration: '15:30',
            thumbnail: 'https://i.ytimg.com/vi/SearchVid01/hqdefault.jpg',
            url: 'https://www.youtube.com/watch?v=SearchVid01',
          },
          {
            videoId: 'BadId',
            title: 'invalid id ignored',
            channelName: 'bad',
            duration: '',
            thumbnail: '',
            url: '',
          },
        ],
      }),
      { status: 200 }
    )) as typeof fetch;

  const searchResults = await searchYouTubeVideosFromApi('الفلسفة', searchFetch);
  assert.equal(searchResults.length, 1);
  assert.equal(searchResults[0].videoId, 'SearchVid01');

  const playlistFetch = (async () =>
    new Response(
      JSON.stringify({
        ok: true,
        playlistId: 'PLhist2026',
        playlistTitle: 'دروس التاريخ كاملة',
        videos: [
          {
            videoId: 'HistVid0001',
            title: 'الدرس الأول: الحضارة والتاريخ',
            channelName: 'قناة التاريخ',
            duration: '22:10',
            thumbnail: 'http://127.0.0.1/unsafe.jpg',
            url: 'https://www.youtube.com/watch?v=HistVid0001',
          },
        ],
      }),
      { status: 200 }
    )) as typeof fetch;

  const playlistRes = await fetchYouTubePlaylistFromApi(
    'https://www.youtube.com/playlist?list=PLhist2026',
    playlistFetch
  );
  assert.equal(playlistRes.playlistTitle, 'دروس التاريخ كاملة');
  assert.equal(playlistRes.videos.length, 1);
  assert.equal(playlistRes.videos[0].thumbnail, 'https://i.ytimg.com/vi/HistVid0001/hqdefault.jpg');
});

test('extractSourcePageTextExcerpt & buildPdfTitleKey handle --- [صفحة N] --- markers and Arabic title keys cleanly', () => {
  const samplePdfText = [
    '--- [صفحة 13] ---',
    'مقدمة الدرس الثالث عشر في البلاغة.',
    '',
    '--- [صفحة 14] ---',
    'المجاز المرسل هو اللفظ المستعمل في غير معناه الأصلي لعلاقة غير المشابهة.',
    'مثال العلاقة الجزئية: أرسل القائد عينه (أي الجاسوس).',
    '',
    '--- [صفحة 15] ---',
    'الاستعارة تشبيه بليغ حذف أحد طرفيه.',
  ].join('\n');

  const page14 = extractSourcePageTextExcerpt(samplePdfText, 14);
  assert.ok(page14.includes('المجاز المرسل هو اللفظ المستعمل'));
  assert.ok(page14.includes('أرسل القائد عينه'));
  assert.equal(page14.includes('الاستعارة تشبيه بليغ'), false);
  assert.equal(page14.includes('مقدمة الدرس الثالث عشر'), false);

  const arabicDigitPdf = '--- [صفحة ١٤] ---\nمحتوى صفحة أربعة عشر بالأرقام الهندية.';
  assert.equal(
    extractSourcePageTextExcerpt(arabicDigitPdf, 14),
    'محتوى صفحة أربعة عشر بالأرقام الهندية.'
  );

  assert.equal(extractSourcePageTextExcerpt(samplePdfText, 99), '');
  assert.equal(
    buildPdfTitleKey('  كتاب   الأضواء — البلاغة  '),
    'title::كتاب الأضواء — البلاغة'
  );
});

test('[[WEB_IMAGE]] is strictly banned in Arabic, Philosophy & Logic, and Religion while enabled in History, Science, and Teacher Chat', () => {
  assert.equal(isWebImageForbiddenSubject('اللغة العربية', 'arabic'), true);
  assert.equal(isWebImageForbiddenSubject('الفلسفة والمنطق', 'philosophy'), true);
  assert.equal(isWebImageForbiddenSubject('التربية الدينية', 'religion'), true);
  assert.equal(isWebImageForbiddenSubject('البلاغة والنحو', 'general'), true);

  assert.equal(isWebImageForbiddenSubject('التاريخ', 'history'), false);
  assert.equal(isWebImageForbiddenSubject('تاريخ صلاح الدين الأيوبي', 'general'), false);
  assert.equal(isWebImageForbiddenSubject('الديناميكا', 'general'), false);
  assert.equal(isWebImageForbiddenSubject('المدينة المنورة', 'general'), false);
  assert.equal(isWebImageForbiddenSubject('العلوم المتكاملة', 'science'), false);

  const arabicPrompt = buildVisualAndCitationInstructions({
    strictArabic: true,
    subjectId: 'arabic',
    subjectNameAr: 'اللغة العربية',
    includeDiagrams: true,
    includeWebImages: true,
  });
  assert.ok(arabicPrompt.includes('```diagram'));
  assert.ok(arabicPrompt.includes('1–2 مخطط تفصيلي'));
  assert.ok(arabicPrompt.includes('"parentId": null'));
  assert.ok(arabicPrompt.includes('علاقات المجاز المرسل وأمثلتها'));
  assert.ok(arabicPrompt.includes('الفرق بين المجاز المرسل والاستعارة'));
  assert.equal(arabicPrompt.includes('```mermaid'), false);
  assert.equal(arabicPrompt.includes('Caridea'), false);
  assert.equal(arabicPrompt.includes('Averroes'), false);

  const historyPrompt = buildVisualAndCitationInstructions({
    strictArabic: true,
    subjectId: 'history',
    subjectNameAr: 'التاريخ',
    includeDiagrams: true,
    includeWebImages: true,
    isTeacherChat: true,
  });
  assert.ok(historyPrompt.includes('1–2 مخطط تفصيلي'));
  assert.ok(historyPrompt.includes('[[WEB_IMAGE: Muhammad Ali of Egypt | محمد علي باشا]]'));
  assert.ok(historyPrompt.includes('[[WEB_IMAGE: Battle of Ain Jalut | معركة عين جالوت]]'));
  assert.ok(historyPrompt.includes('[[WEB_IMAGE: Rosetta Stone | حجر رشيد]]'));
  assert.ok(historyPrompt.includes('[[WEB_IMAGE: Suez Canal | قناة السويس]]'));

  const philosophyChatPrompt = buildVisualAndCitationInstructions({
    strictArabic: true,
    subjectId: 'philosophy',
    subjectNameAr: 'الفلسفة والمنطق',
    includeDiagrams: true,
    includeWebImages: true,
    isTeacherChat: true,
  });
  assert.ok(philosophyChatPrompt.includes('1–2 مخطط تفصيلي'));
  assert.ok(philosophyChatPrompt.includes('حظر تام على الصور الخارجية'));
  assert.equal(philosophyChatPrompt.includes('Muhammad Ali of Egypt'), false);

  const stripped = stripWebImageDirectives(
    'شرح المجاز المرسل:\n[[WEB_IMAGE: Eye | العين]]\nأرسل القائد عينه.\n[[SOURCE_PAGE: src_1 | 14 | جدول العلاقات]]'
  );
  assert.equal(stripped.includes('[[WEB_IMAGE'), false);
  assert.ok(stripped.includes('أرسل القائد عينه.'));
  assert.ok(stripped.includes('[[SOURCE_PAGE: src_1 | 14 | جدول العلاقات]]'));
});

test('Arabic grammar accuracy rule and visual source extraction work accurately', () => {
  assert.equal(isArabicSubjectContext('اللغة العربية', 'arabic'), true);
  assert.equal(isArabicSubjectContext('النحو', 'general', 'إعمال اسم المفعول'), true);
  assert.equal(isArabicSubjectContext('التاريخ', 'history'), false);

  assert.ok(ARABIC_GRAMMAR_ACCURACY_RULE.includes('اسم الفاعل'));
  assert.ok(ARABIC_GRAMMAR_ACCURACY_RULE.includes('اسم المفعول'));
  assert.ok(ARABIC_GRAMMAR_ACCURACY_RULE.includes('المبني للمجهول'));
  assert.ok(ARABIC_GRAMMAR_ACCURACY_RULE.includes('نائب فاعل مرفوع'));
  assert.ok(ARABIC_GRAMMAR_ACCURACY_RULE.includes('شروط الإعمال'));

  const ids = extractReferencedSourceIdsFromMarkdown(
    'راجع صفحة الكتاب:\n[[SOURCE_PAGE: src_ar_1 | 5 | جدول المشتقات]]\n[[WEB_IMAGE: Averroes | ابن رشد]]'
  );
  assert.deepEqual(ids, ['src_ar_1']);
});

test('parseVisualDiagramSpec parses ```diagram JSON blocks and falls back cleanly on legacy arrow syntax', () => {
  const jsonDiagram = parseVisualDiagramSpec(`{
    "title": "أنواع المشتقات العاملة",
    "type": "comparison",
    "nodes": [
      { "id": "1", "parentId": null, "title": "المشتقات العاملة", "subtitle": "تعمل عمل فعلها" },
      { "id": "2", "parentId": "1", "title": "اسم الفاعل", "subtitle": "يرفع فاعلاً", "badge": "مبني للمعلوم" },
      { "id": "3", "parentId": "1", "title": "اسم المفعول", "subtitle": "يرفع نائب فاعل", "badge": "مبني للمجهول" }
    ]
  }`);
  assert.ok(jsonDiagram);
  assert.equal(jsonDiagram.title, 'أنواع المشتقات العاملة');
  assert.equal(jsonDiagram.type, 'comparison');
  assert.equal(jsonDiagram.nodes.length, 3);
  assert.equal(jsonDiagram.nodes[1].parentId, '1');
  assert.equal(jsonDiagram.nodes[2].badge, 'مبني للمجهول');

  const legacyArrow = parseVisualDiagramSpec([
    'flowchart TD',
    '  A["اسم المفعول<br/>المُتقَن عملُه"] -->|معموله| B["عملُه<br/>نائب فاعل مرفوع"]',
    '  A --> C["شروط الإعمال<br/>مقترن بـ ال أو مجرد معتمد"]',
  ].join('\n'));
  assert.ok(legacyArrow);
  assert.equal(legacyArrow.title, 'اسم المفعول');
  assert.equal(legacyArrow.nodes.length, 3);
  assert.equal(legacyArrow.nodes[0].subtitle, 'المُتقَن عملُه');
  assert.equal(legacyArrow.nodes[1].parentId, 'A');
  assert.equal(legacyArrow.nodes[1].badge, 'معموله');
  assert.equal(legacyArrow.nodes[2].title, 'شروط الإعمال');
});

test('sanitizeStrictArabicOutput protects ```diagram JSON structure while stripping English words from visible Arabic fields', () => {
  const dirty = [
    'شرح المشتقات Grammar في النحو.',
    '',
    '```diagram',
    '{',
    '  "title": "المشتقات Arabic Grammar",',
    '  "type": "hierarchy",',
    '  "nodes": [',
    '    { "id": "1", "parentId": null, "title": "اسم المفعول Passive", "subtitle": "يرفع نائب فاعل مرفوع Subject", "badge": "قاعدة Rule" }',
    '  ]',
    '}',
    '```',
  ].join('\n');

  const cleaned = sanitizeStrictArabicOutput(dirty);
  assert.ok(cleaned.includes('```diagram'));
  assert.equal(/Grammar|Passive|Subject|Rule/i.test(cleaned), false);

  const match = cleaned.match(/```diagram\s*\n([\s\S]*?)```/);
  assert.ok(match);
  const parsedAfterClean = parseVisualDiagramSpec(match[1]);
  assert.ok(parsedAfterClean);
  assert.equal(parsedAfterClean.title, 'المشتقات');
  assert.equal(parsedAfterClean.nodes[0].title, 'اسم المفعول');
  assert.equal(parsedAfterClean.nodes[0].subtitle, 'يرفع نائب فاعل مرفوع');
  assert.equal(parsedAfterClean.nodes[0].badge, 'قاعدة');
});

test('parseDiagramBlock handles separate flowchart node+edge declarations, numeric IDs, multiline labels, and line fallbacks', () => {
  const separateDeclarations = parseDiagramBlock([
    'flowchart TD',
    '  n1["الجذر الرئيسي<br/>مفهوم أول<br/>تفصيل إضافي"]',
    '  n2["الفرع الأول<br/>شرح فرعي"]',
    '  n3["الفرع الثاني<br/>مثال عملي"]',
    '  n1 --> n2',
    '  n1 --> n3',
  ].join('\n'));
  assert.ok(separateDeclarations);
  assert.equal(separateDeclarations.title, 'الجذر الرئيسي');
  assert.equal(separateDeclarations.nodes.length, 3);
  assert.equal(separateDeclarations.nodes[0].parentId, null);
  assert.equal(separateDeclarations.nodes[0].subtitle, 'مفهوم أول\nتفصيل إضافي');
  assert.equal(separateDeclarations.nodes[1].parentId, 'n1');
  assert.equal(separateDeclarations.nodes[2].parentId, 'n1');

  const bulletFallback = parseDiagramBlock([
    'flowchart TD',
    '- الفكرة الأساسية للدرس',
    '- النقطة الفرعية الأولى',
    '- النقطة الفرعية الثانية',
  ].join('\n'));
  assert.ok(bulletFallback);
  assert.equal(bulletFallback.nodes.length, 3);
  assert.equal(bulletFallback.title, 'الفكرة الأساسية للدرس');
});

test('Rule A vs Rule B subject language & visual diagram rules generalize cleanly across all subjects and verify :free models', () => {
  assert.deepEqual([...STRICT_ARABIC_ONLY_SUBJECTS], [
    'اللغة العربية',
    'الفلسفة والمنطق',
    'التاريخ',
    'التربية الدينية',
  ]);

  // All OpenRouter backend models MUST end with :free or equal openrouter/free
  assert.ok(OPENROUTER_BACKEND_MODELS.length >= 4);
  for (const m of OPENROUTER_BACKEND_MODELS) {
    assert.ok(
      m.id === 'openrouter/free' || m.id.endsWith(':free'),
      `Expected verified :free OpenRouter slug, got ${m.id}`
    );
  }

  // Non-strict STEM/coding/language subjects preserve original terms/code in Rule B even with languageSchoolMode=false
  const sciencePrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'science',
    subjectNameAr: 'العلوم المتكاملة',
    languageSchoolMode: false,
    lessonTitle: 'الغلاف الجوي',
    activeSources: [],
  });
  assert.ok(sciencePrompt.includes('Atmospheric Pressure'));
  assert.ok(sciencePrompt.includes('Solar Radiation'));

  const codingChatPrompt = buildTeacherChatSystemPrompt({
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'programming',
    subjectNameAr: 'البرمجة والذكاء الاصطناعي',
    languageSchoolMode: false,
    latestUserQuery: 'اشرحلي الحلقات والمصفوفات',
    activeSources: [],
  });
  assert.ok(codingChatPrompt.includes('for loop'));
  assert.ok(codingChatPrompt.includes('Array'));
  assert.ok(codingChatPrompt.includes('async/await'));

  const englishPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'english',
    subjectNameAr: 'اللغة الإنجليزية',
    lessonTitle: 'Present Perfect',
    activeSources: [],
  });
  assert.ok(englishPrompt.includes('المفردات'));
  assert.ok(englishPrompt.includes('باللغة الإنجليزية الأصلية'));

  const germanPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'german',
    subjectNameAr: 'اللغة الألمانية',
    lessonTitle: 'Personalpronomen',
    activeSources: [],
  });
  assert.ok(germanPrompt.includes('باللغة الألمانية الأصلية'));
  assert.ok(germanPrompt.includes('القواعد النحوية'));

  // Non-strict diagram rules instruct bilingual cards
  const nonStrictDiagrams = buildVisualAndCitationInstructions({
    strictArabic: false,
    subjectId: 'science',
    subjectNameAr: 'العلوم المتكاملة',
    includeDiagrams: true,
    includeWebImages: true,
  });
  assert.ok(nonStrictDiagrams.includes('Atmospheric Pressure'));
  assert.ok(nonStrictDiagrams.includes('Solar Radiation'));
  assert.ok(nonStrictDiagrams.includes('async/await'));

  // Paid / legacy OpenRouter slugs migrate automatically to verified :free defaults
  const state = createInitialState();
  state.settings.modelId = 'google/gemini-2.5-flash';
  const restored = validateAndParseBackup(JSON.stringify(state));
  assert.equal(restored.settings.modelId, 'openrouter/free');
  assert.equal(resolveEffectiveModel(restored.settings), 'openrouter/free');

  assert.equal(
    resolveEffectiveModel({ ...restored.settings, modelId: 'anthropic/claude-3.5-sonnet' }),
    'openrouter/free'
  );
  assert.equal(
    resolveEffectiveModel({ ...restored.settings, modelId: 'google/gemma-3-27b-it' }),
    'google/gemma-3-27b-it:free'
  );
  assert.equal(
    resolveEffectiveModel({ ...restored.settings, customModelId: 'anthropic/claude-3.5-sonnet' }),
    'openrouter/free'
  );
});

test('Source page summary prompts strictly enforce actual page content grounding and Arabic/English spacing', async () => {
  const { systemInstruction, userPrompt } = buildSourcePageSummaryPrompts({
    pageNumber: 12,
    pageText: 'Flowcharts use symbols like oval for Start/End and diamond for Decision.',
    hasPageImage: false,
    strictArabic: false,
  });

  assert.ok(systemInstruction.includes(STRICT_SOURCE_PAGE_SUMMARY_PROMPT));
  assert.ok(userPrompt.includes(STRICT_SOURCE_PAGE_SUMMARY_PROMPT));
  assert.ok(userPrompt.includes('Flowcharts use symbols like oval'));
  assert.ok(userPrompt.includes('صفحة 12'));
  assert.equal(userPrompt.includes('grade-10-programming'), false);

  // Citation instructions also embed the strict page-grounding rule when PDF sources exist
  const citationInstructions = buildVisualAndCitationInstructions({
    activeSources: [
      {
        id: 'src_prog_pdf',
        subjectId: 'programming',
        title: 'grade-10-programming-and-ai-student-book-term-1.pdf',
        type: 'ministry_book',
        content: '--- [صفحة 12] ---\nFlowchart symbols overview.',
        charCount: 45,
        pageCount: 120,
        active: true,
        createdAt: new Date().toISOString(),
      },
    ],
    strictArabic: false,
    subjectId: 'programming',
    subjectNameAr: 'Programming & AI',
  });
  assert.ok(citationInstructions.includes(STRICT_SOURCE_PAGE_SUMMARY_PROMPT));
  assert.ok(citationInstructions.includes('Algorithm و Python Functions'));

  // summarizeSourcePageContent must return empty string without calling any provider when no actual page text or image exists
  const emptySummary = await summarizeSourcePageContent({
    settings: createInitialState().settings,
    pageNumber: 12,
    pageText: '[صفحة مصوّرة أو تحتوي على رسومات وأشكال توضيحية]',
    pageImageDataUrl: null,
  });
  assert.equal(emptySummary, '');
});

test('detailed ("بالتفصيل") mode enforces anti-summary 5-part deep teaching structure, full lesson context, and strict language rules', () => {
  const longLessonContent =
    'Unit 2 Lesson 3: Atmospheric Pressure & Humidity\n' +
    'شرح مفصل للضغط الجوي Atmospheric Pressure وقياسه بالبارومتر.\n'.repeat(180) +
    '\nختام الدرس الثالث: العلاقة بين الرطوبة النسبية Humidity والتكثيف Condensation والرياح.\n' +
    'أسئلة علل وماذا يحدث إذا الختامية للدرس الثالث.\n'.repeat(180);

  const scienceDetailedPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectNameAr: 'Integrated Science',
    subjectId: 'science',
    languageSchoolMode: true,
    branchTitle: 'Unit 2: The Atmosphere',
    lessonTitle: 'Lesson 3: Atmospheric Pressure & Humidity',
    activeSources: [
      {
        id: 'src_sci_l3',
        subjectId: 'science',
        title: 'Unit 2 Lesson 3 Full OCR',
        type: 'ministry_book',
        content: longLessonContent,
        charCount: longLessonContent.length,
        active: true,
        createdAt: '2026-12-14T00:00:00Z',
      },
    ],
  });

  assert.ok(
    scienceDetailedPrompt.includes(
      'ممنوع التلخيص السطحي أو اختصار الفقرات في سطر واحد! اشرح كل عنصر وكل فقرة في الدرس بالتفصيل الممل والعميق كأنك مدرس أول يشرح الدرس كاملاً من الألف للياء'
    )
  );
  assert.ok(scienceDetailedPrompt.includes('الشرح الفيزيائي / العلمي العميق'));
  assert.ok(scienceDetailedPrompt.includes('العوامل المؤثرة والعلاقات الطردية والعكسية'));
  assert.ok(scienceDetailedPrompt.includes('مقارنات وجداول منظمة'));
  assert.ok(scienceDetailedPrompt.includes('علل / ماذا يحدث إذا'));
  assert.ok(scienceDetailedPrompt.includes('رسم توضيحي ASCII / Mermaid بسيط'));
  assert.ok(scienceDetailedPrompt.includes('Humidity'));
  assert.ok(scienceDetailedPrompt.includes('Atmospheric Pressure'));
  assert.ok(scienceDetailedPrompt.includes('Condensation'));
  assert.ok(scienceDetailedPrompt.includes('$ ... $'));
  assert.equal(scienceDetailedPrompt.includes('Key Takeaways'), false);
  // Full lesson content (>= 18,000 chars) must be embedded without truncating end-of-lesson topics
  assert.ok(scienceDetailedPrompt.length >= 18000);
  assert.ok(scienceDetailedPrompt.includes('أسئلة علل وماذا يحدث إذا الختامية للدرس الثالث'));

  // Visual instructions in detailed STEM mode allow ASCII / Mermaid alongside ```diagram without contradiction
  const detailedStemVisuals = buildVisualAndCitationInstructions({
    strictArabic: false,
    subjectId: 'science',
    subjectNameAr: 'Integrated Science',
    includeDiagrams: true,
    includeWebImages: true,
    allowAsciiOrMermaid: true,
  });
  assert.ok(detailedStemVisuals.includes('ASCII أو ```mermaid'));
  assert.equal(detailedStemVisuals.includes('يُمنع تماماً** استخدام صيغة `mermaid`'), false);

  // Strict Arabic humanities detailed mode preserves deep 5-part structure with ZERO Latin characters
  for (const subject of [
    { id: 'philosophy' as const, name: 'الفلسفة والمنطق' },
    { id: 'arabic' as const, name: 'اللغة العربية' },
    { id: 'history' as const, name: 'التاريخ' },
    { id: 'religion' as const, name: 'التربية الدينية' },
  ]) {
    const strictDetailed = buildModeSystemPrompt({
      modeId: 'detailed',
      basePersona: DEFAULT_SYSTEM_INSTRUCTION,
      subjectNameAr: subject.name,
      subjectId: subject.id,
      branchTitle: 'الوحدة الثانية',
      lessonTitle: 'الدرس الثالث',
      activeSources: [],
    });
    assert.ok(
      strictDetailed.includes('ممنوع التلخيص السطحي أو اختصار الفقرات في سطر واحد!')
    );
    assert.ok(strictDetailed.includes('مقارنات وجداول منظمة'));
    assert.ok(strictDetailed.includes('علل / ماذا يحدث إذا'));
    assert.equal(
      /[A-Za-z]/.test(strictDetailed),
      false,
      `Expected ZERO Latin characters in detailed prompt for ${subject.name}`
    );
  }
});

test('buildModeSystemPrompt and buildTeacherChatSystemPrompt embed verified Gemini researchBrief instead of raw noisy OCR while preserving strict-Arabic zero-Latin vs STEM rules', () => {
  const noisyRawSource: SourceItem = {
    id: 'src_noisy_ocr',
    subjectId: 'history',
    title: 'كتاب الوزارة التاريخ',
    type: 'ministry_book',
    content: 'RAW_NOISY_OCR_MARKER_THAT_SHOULD_BE_REPLACED_BY_BRIEF سنفرو 40 سفينة.',
    charCount: 120,
    active: true,
    createdAt: '2026-12-14T00:00:00Z',
  };

  const historyModePrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectNameAr: 'التاريخ',
    subjectId: 'history',
    branchTitle: 'الوحدة الأولى',
    lessonTitle: 'عصر الدولة القديمة',
    activeSources: [noisyRawSource],
    researchBrief:
      '## ملخص الحقائق المنهجية الموثقة\n- كتاب الوزارة (صفحة 26): أرسل الملك سنفرو 40 سفينة إلى فينيقيا.\n- فيديو المراجعة: التمييز بين أول ظهور وأول معركة.',
  });

  assert.ok(historyModePrompt.includes('ملخص الحقائق المنهجية الموثقة'));
  assert.ok(historyModePrompt.includes('صفحة 26'));
  assert.equal(historyModePrompt.includes('RAW_NOISY_OCR_MARKER'), false);
  assert.equal(/[A-Za-z]/.test(historyModePrompt), false);

  const historyChatPrompt = buildTeacherChatSystemPrompt({
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectId: 'history',
    subjectNameAr: 'التاريخ',
    activeSources: [noisyRawSource],
    latestUserQuery: 'امتى ظهر الأسطول البحري لأول مرة؟',
    researchBrief: '## ملخص الحقائق المنهجية الموثقة\n- سنفرو أرسل 40 سفينة في عصر بناة الأهرام.',
  });

  assert.ok(historyChatPrompt.includes('ملخص الحقائق المنهجية الموثقة'));
  assert.equal(historyChatPrompt.includes('RAW_NOISY_OCR_MARKER'), false);
  assert.equal(/[A-Za-z]/.test(historyChatPrompt), false);

  const stemModePrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectNameAr: 'Integrated Science',
    subjectId: 'science',
    languageSchoolMode: true,
    activeSources: [{ ...noisyRawSource, subjectId: 'science' }],
    researchBrief:
      '## ملخص الحقائق المنهجية الموثقة\n- كتاب الوزارة (صفحة 44): Atmospheric Pressure $P = \\rho g h$.',
  });
  assert.ok(stemModePrompt.includes('Atmospheric Pressure'));
  assert.ok(stemModePrompt.includes('mermaid'));
  assert.equal(stemModePrompt.includes('RAW_NOISY_OCR_MARKER'), false);
});

test('detectUncoveredOutlineSections and buildPart2ContinuationPrompt trigger seamless Part 2 continuation when >= 4 sections or later sections are skipped', async () => {
  const { detectUncoveredOutlineSections, buildPart2ContinuationPrompt } = await import(
    './studyLogic.ts'
  );

  const outline = [
    'مفهوم الضغط الجوي وقياسه',
    'العوامل المؤثرة في الضغط الجوي',
    'الرطوبة النسبية والندى والتكثيف',
    'أنواع الرياح وتطبيقات الطقس',
  ];

  // Part 1 only covered the first 2 sections -> must trigger Part 2 for sections 3 & 4
  const partialCheck = detectUncoveredOutlineSections({
    generatedText:
      '## مفهوم الضغط الجوي وقياسه\nشرح مفصل بالبارومتر...\n## العوامل المؤثرة في الضغط الجوي\nالارتفاع والحرارة...',
    outlineSections: outline,
    finishReason: 'stop',
    truncated: false,
    requireExceptionsClosing: true,
  });
  assert.equal(partialCheck.needsPart2, true);
  assert.equal(partialCheck.uncoveredSections.length, 2);
  assert.ok(partialCheck.uncoveredSections[0].includes('الرطوبة'));
  assert.ok(partialCheck.uncoveredSections[1].includes('الرياح'));

  // Complete Part 1 covering all 4 sections + mandatory الحالات الشاذة -> no Part 2 needed
  const completeCheck = detectUncoveredOutlineSections({
    generatedText: [
      '## مفهوم الضغط الجوي وقياسه',
      '## العوامل المؤثرة في الضغط الجوي',
      '## الرطوبة النسبية والندى والتكثيف',
      '## أنواع الرياح وتطبيقات الطقس',
      '## الحالات الشاذة والاستثناءات الخاصة بالقاعدة',
    ].join('\n'),
    outlineSections: outline,
    finishReason: 'stop',
    truncated: false,
    requireExceptionsClosing: true,
  });
  assert.equal(completeCheck.needsPart2, false);

  // Strict Arabic humanities Part 2 continuation prompt must contain ZERO Latin letters
  const strictPart2 = buildPart2ContinuationPrompt({
    lessonTitle: 'عصر الدولة القديمة',
    uncoveredSections: ['الأسطول البحري في عهد سنفرو', 'سقوط الدولة القديمة'],
    allOutlineSections: outline,
    strictArabic: true,
    modeId: 'detailed',
  });
  assert.equal(/[A-Za-z]/.test(strictPart2), false);
  assert.ok(strictPart2.includes('الأسطول البحري في عهد سنفرو'));
  assert.ok(strictPart2.includes('الحالات الشاذة والاستثناءات'));
});

test('shouldRespondInEnglish keeps non-humanities detailed prompts in clear Arabic with English technical terms and rhythmic 5-10 word Arabic كلمة السر', async () => {
  const {
    ENGLISH_LESSON_MODE_MARKER,
    shouldRespondInEnglish,
  } = await import('./studyLogic.ts');
  const { buildStudentNamePersonalizationRule } = await import('./authLogic.ts');

  // Policy: main explanation & UI headings stay in clear Arabic even for English-titled STEM lessons
  assert.equal(
    shouldRespondInEnglish({
      subjectId: 'math',
      subjectNameAr: 'Mathematics',
      branchTitle: 'Unit 3: Similarity',
      lessonTitle: 'Interior Angle Bisector',
      activeSources: [],
    }),
    false
  );

  // Strict Arabic-only subjects -> ALWAYS false
  for (const strictSub of [
    { id: 'philosophy' as const, name: 'الفلسفة والمنطق' },
    { id: 'arabic' as const, name: 'اللغة العربية' },
    { id: 'history' as const, name: 'التاريخ' },
    { id: 'religion' as const, name: 'التربية الدينية' },
  ]) {
    assert.equal(
      shouldRespondInEnglish({
        subjectId: strictSub.id,
        subjectNameAr: strictSub.name,
        lessonTitle: 'Interior Angle Bisector',
        activeSources: [],
      }),
      false
    );
  }

  // buildModeSystemPrompt in detailed mode for Mathematics -> Arabic explanation + English core terms + rhythmic 5-10 word Arabic كلمة السر
  const mathDetailedPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectNameAr: 'Mathematics',
    subjectId: 'math',
    languageSchoolMode: true,
    branchTitle: 'Unit 3: Geometry',
    lessonTitle: 'Interior Angle Bisector',
    activeSources: [],
    studentName: 'Omar Khaled',
  });
  assert.equal(mathDetailedPrompt.includes(ENGLISH_LESSON_MODE_MARKER), false);
  assert.ok(mathDetailedPrompt.includes('## كلمة السر'));
  assert.ok(mathDetailedPrompt.includes('## فك الشفرة'));
  assert.ok(mathDetailedPrompt.includes('## مقدمة'));
  assert.match(mathDetailedPrompt, /6 إلى 9 كلمات/);
  assert.match(mathDetailedPrompt, /التكرار المقصود/);
  assert.ok(mathDetailedPrompt.includes('exterior angle bisector'));
  assert.ok(mathDetailedPrompt.includes('troposphere'));
  assert.ok(mathDetailedPrompt.includes('mesosphere'));
  assert.ok(mathDetailedPrompt.includes('carbon dioxide'));
  assert.ok(mathDetailedPrompt.includes('data analysis'));
  assert.ok(mathDetailedPrompt.includes('تقل'));
  assert.ok(mathDetailedPrompt.includes('تفرش'));
  assert.ok(mathDetailedPrompt.includes('تكش'));
  assert.ok(mathDetailedPrompt.includes('تنخفض'));
  assert.ok(mathDetailedPrompt.includes('تمدد'));
  assert.ok(mathDetailedPrompt.includes('opposite side'));
  assert.ok(mathDetailedPrompt.includes('adjacent sides'));
  assert.ok(mathDetailedPrompt.includes('base'));
  assert.ok(mathDetailedPrompt.includes('الضلع المقابل'));
  assert.ok(mathDetailedPrompt.includes('وقار'));
  assert.ok(mathDetailedPrompt.includes('angle bisector'));
  assert.ok(mathDetailedPrompt.includes('vertex'));
  assert.ok(mathDetailedPrompt.includes('segment'));
  assert.ok(mathDetailedPrompt.includes('ratio'));
  assert.ok(mathDetailedPrompt.includes('ممنوع تحويل الشرح كله للغة الإنجليزية'));
  assert.ok(mathDetailedPrompt.includes('Omar'));

  // Programming / Data detailed prompt keeps technical terms in English with everyday Arabic phrasing
  const progDetailedPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectNameAr: 'البرمجة والذكاء الاصطناعي',
    subjectId: 'programming',
    lessonTitle: 'Data Analysis',
    activeSources: [],
  });
  assert.ok(progDetailedPrompt.includes('data analysis'));
  assert.ok(progDetailedPrompt.includes('تقل'));
  assert.ok(progDetailedPrompt.includes('تفرش'));
  assert.ok(progDetailedPrompt.includes('تكش'));
  assert.ok(progDetailedPrompt.includes('## كلمة السر'));
  assert.ok(progDetailedPrompt.includes('## فك الشفرة'));

  // English personalization rule helper still handles guest vs signed-in cleanly
  assert.equal(buildStudentNamePersonalizationRule('', false, true), '');
  const engPersonal = buildStudentNamePersonalizationRule('Omar Khaled', false, true);
  assert.ok(engPersonal.includes('Omar'));
  assert.equal(/[\u0600-\u06FF]/.test(engPersonal), false);

  // Strict Arabic-only detailed prompt enforces rhythmic 5-10 word everyday Arabic hook with ZERO Latin letters
  const strictHistoryDetailed = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectNameAr: 'التاريخ',
    subjectId: 'history',
    lessonTitle: 'عصر الدولة القديمة',
    activeSources: [],
  });
  assert.ok(strictHistoryDetailed.includes('## كلمة السر'));
  assert.ok(strictHistoryDetailed.includes('## فك الشفرة'));
  assert.ok(strictHistoryDetailed.includes('## مقدمة'));
  assert.ok(strictHistoryDetailed.includes('تقل'));
  assert.ok(strictHistoryDetailed.includes('تفرش'));
  assert.ok(strictHistoryDetailed.includes('تكش'));
  assert.match(strictHistoryDetailed, /6 إلى 9 كلمات/);
  assert.match(strictHistoryDetailed, /التكرار المقصود/);
  assert.ok(strictHistoryDetailed.includes('وقار'));
  assert.equal(/[A-Za-z]/.test(strictHistoryDetailed), false);
});

test('Arabic examples preserve normal spacing with diacritics and علل/ماذا يحدث إذا prompts enforce verbatim example matching with zero Latin', async () => {
  const { ARABIC_GRAMMAR_ACCURACY_RULE } = await import('./aiClient.ts');
  const { ARABIC_NAHW_ACCURACY_SYSTEM_RULE } = await import('../../server/openrouter.ts');
  const { preserveArabicExampleSpacing, cleanLeakedInlineSourceTags, cleanLeakedPromptInstructions } =
    await import('./visualMarkers.ts');

  const rawExample =
    'علل رفع كلمة «الطالبُ» في المثال «الممنوح الطالبُ جائزةً» و«أمميّز الكتابُ محتواه».';
  const afterSanitizers = sanitizeStrictArabicOutput(
    preserveArabicExampleSpacing(
      cleanLeakedPromptInstructions(cleanLeakedInlineSourceTags(rawExample))
    )
  );
  assert.ok(afterSanitizers.includes('«الممنوح الطالبُ جائزةً»'));
  assert.ok(afterSanitizers.includes('«أمميّز الكتابُ محتواه»'));
  assert.equal(afterSanitizers.includes('الممنوحالطالبُجائزةً'), false);

  const arabicDetailedPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectNameAr: 'اللغة العربية',
    subjectId: 'arabic',
    lessonTitle: 'إعمال اسم المفعول',
    activeSources: [],
  });
  assert.ok(arabicDetailedPrompt.includes('الممنوح الطالبُ جائزةً'));
  assert.ok(arabicDetailedPrompt.includes('أمميّز الكتابُ محتواه'));
  assert.ok(arabicDetailedPrompt.includes('أثره'));
  assert.equal(/[A-Za-z]/.test(arabicDetailedPrompt), false);

  assert.ok(ARABIC_GRAMMAR_ACCURACY_RULE.includes('الممنوح الطالبُ جائزةً'));
  assert.ok(ARABIC_GRAMMAR_ACCURACY_RULE.includes('أمميّز الكتابُ محتواه'));
  assert.ok(ARABIC_GRAMMAR_ACCURACY_RULE.includes('أثره'));
  assert.equal(/[A-Za-z]/.test(ARABIC_GRAMMAR_ACCURACY_RULE), false);

  assert.ok(ARABIC_NAHW_ACCURACY_SYSTEM_RULE.includes('الممنوح الطالبُ جائزةً'));
  assert.ok(ARABIC_NAHW_ACCURACY_SYSTEM_RULE.includes('أمميّز الكتابُ محتواه'));
  assert.ok(ARABIC_NAHW_ACCURACY_SYSTEM_RULE.includes('أثره'));
  assert.equal(/[A-Za-z]/.test(ARABIC_NAHW_ACCURACY_SYSTEM_RULE), false);
});

test('Math lesson with Arabic OCR wrappers stays Arabic-led with English technical terms while supporting optional English helper modes', async () => {
  const {
    shouldRespondInEnglish,
    buildModeSystemPrompt,
    detectUncoveredOutlineSections,
    buildPart2ContinuationPrompt,
  } = await import('./studyLogic.ts');
  const {
    buildVisualAndCitationInstructions,
  } = await import('./aiClient.ts');

  const wrappedEnglishSource: SourceItem = {
    id: 'src_geo_en',
    subjectId: 'math',
    title: 'Geometry Book',
    type: 'ministry_book',
    content:
      '--- [صفحة 52] ---\n[مصدر كتاب مصور OCR: المعاصر - صفحة 52]\nInterior Angle Bisector Theorem: in triangle ABC, the angle bisector AD divides the opposite side BC into segments BD and DC proportional to the adjacent sides AB and AC.',
    charCount: 220,
    active: true,
    createdAt: '2026-12-20T00:00:00Z',
  };

  assert.equal(
    shouldRespondInEnglish({
      subjectId: 'math',
      subjectNameAr: 'Mathematics',
      branchTitle: 'Unit 3: Similarity',
      lessonTitle: 'Angle Bisectors (interior)',
      activeSources: [wrappedEnglishSource],
    }),
    false
  );

  const mathPromptWithSources = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectNameAr: 'Mathematics',
    subjectId: 'math',
    languageSchoolMode: true,
    branchTitle: 'Unit 3: Similarity',
    lessonTitle: 'Angle Bisectors (interior)',
    specificPart: 'Interior Angle Bisector',
    activeSources: [wrappedEnglishSource],
  });
  assert.ok(mathPromptWithSources.includes('المصادر النشطة والموثوقة للمادة'));
  assert.ok(mathPromptWithSources.includes('angle bisector'));
  assert.ok(mathPromptWithSources.includes('بالعامية المصرية'));

  const mathSpecificPrompt = buildModeSystemPrompt({
    modeId: 'specific',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectNameAr: 'Mathematics',
    subjectId: 'math',
    languageSchoolMode: true,
    branchTitle: 'Unit 3: Similarity',
    lessonTitle: 'Angle Bisectors (interior)',
    specificPart: 'Interior Angle Bisector',
    activeSources: [wrappedEnglishSource],
  });
  assert.ok(mathSpecificPrompt.includes('الجزء المراد شرحه حصرياً'));

  const engVisuals = buildVisualAndCitationInstructions({
    activeSources: [wrappedEnglishSource],
    strictArabic: false,
    subjectId: 'math',
    subjectNameAr: 'Mathematics',
    includeDiagrams: true,
    includeWebImages: false,
    englishMode: true,
  });
  assert.ok(engVisuals.includes('Visual Figures & Smart Diagram Cards'));

  const engCoverage = detectUncoveredOutlineSections({
    generatedText: [
      '## Definition of Interior Angle Bisector',
      '## Side Ratio Formula',
      '## Worked Examples',
      '## Edge Cases & Exceptions',
    ].join('\n'),
    outlineSections: [
      'Definition of Interior Angle Bisector',
      'Side Ratio Formula',
      'Worked Examples',
      'Proof Intuition',
    ],
    finishReason: 'stop',
    truncated: false,
    requireExceptionsClosing: true,
  });
  assert.equal(engCoverage.needsPart2, true);
  assert.deepEqual(engCoverage.uncoveredSections, ['Proof Intuition']);

  const engPart2 = buildPart2ContinuationPrompt({
    lessonTitle: 'Angle Bisectors (interior)',
    uncoveredSections: ['Proof Intuition'],
    allOutlineSections: ['Definition', 'Formula', 'Examples', 'Proof Intuition'],
    strictArabic: false,
    modeId: 'detailed',
    englishMode: true,
  });
  assert.ok(engPart2.includes('Part 2 (Seamless Automatic Continuation)'));
});

test('strictLessonScopeBlock hard-locks Secret Keyword and decoding sections and verifyOutputMatchesLesson detects sibling lesson drift', async () => {
  const {
    verifyOutputMatchesLesson,
    buildLessonDriftCorrectionPrompt,
  } = await import('./studyLogic.ts');

  const philoPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectNameAr: 'الفلسفة والمنطق',
    subjectId: 'philosophy',
    isStrictArabicFlag: true,
    branchTitle: 'الفلسفة',
    lessonTitle: 'مهارات التفكير الفلسفي',
    activeSources: [],
  });
  assert.ok(philoPrompt.includes('مهارات التفكير الفلسفي'));
  assert.ok(philoPrompt.includes('كلمة السر'));
  assert.ok(philoPrompt.includes('فك الشفرة'));
  // Zero Latin characters in strict Arabic scope block
  const scopeMatch = philoPrompt.match(/### نطاق الدرس الصارم[\s\S]*?(?=\n\nوضع الشرح)/);
  assert.ok(scopeMatch);
  assert.equal(/[A-Za-z]/.test(scopeMatch[0]), false);

  const siblings = ['تعريف التفكير وأهميته', 'أساليب التفكير'];

  // Rejects output drifted into "أساليب التفكير"
  const driftedOutput = [
    '## كلمة السر',
    'أساليب التفكير أربعة: خرافي وديني وفلسفي وعلمي!',
    '',
    '## فك الشفرة',
    'دي أساليب التفكير الأساسية اللي بنفرق بيها بين كل أسلوب والتاني.',
    '',
    '## الأسلوب الخرافي',
    'الأسلوب الخرافي بيعتمد على أسباب ساذجة، وأساليب التفكير بتتطور.',
  ].join('\n');

  const driftedCheck = verifyOutputMatchesLesson({
    content: driftedOutput,
    lessonTitle: 'مهارات التفكير الفلسفي',
    branchTitle: 'الفلسفة',
    subjectNameAr: 'الفلسفة والمنطق',
    siblingLessonTitles: siblings,
  });
  assert.equal(driftedCheck.matches, false);
  assert.equal(driftedCheck.conflictingLesson, 'أساليب التفكير');

  // Accepts on-topic output even with a brief prerequisite mention of a sibling lesson
  const onTopicOutput = [
    '## كلمة السر',
    'شك ونقد، حوار وتسامح، تحليل وتركيب وتعميم!',
    '',
    '## فك الشفرة',
    'كلمة السر بتلخص مهارات التفكير الفلسفي الأساسية اللي بيمارسها الفيلسوف.',
    '',
    '## أولاً: مهارة الشك الفلسفي',
    'على عكس أساليب التفكير البدائية، مهارات التفكير الفلسفي تبدأ بالشك المنهجي والنقد.',
    '',
    '## ثانياً: مهارة النقد والحوار والتسامح الفكري',
    'تساعد مهارات التفكير الفلسفي على التحليل والتركيب والتعميم والتجريد.',
  ].join('\n');

  const onTopicCheck = verifyOutputMatchesLesson({
    content: onTopicOutput,
    lessonTitle: 'مهارات التفكير الفلسفي',
    branchTitle: 'الفلسفة',
    subjectNameAr: 'الفلسفة والمنطق',
    siblingLessonTitles: siblings,
  });
  assert.equal(onTopicCheck.matches, true);

  const retryPrompt = buildLessonDriftCorrectionPrompt({
    lessonTitle: 'مهارات التفكير الفلسفي',
    branchTitle: 'الفلسفة',
    subjectNameAr: 'الفلسفة والمنطق',
    conflictingLesson: 'أساليب التفكير',
    strictArabic: true,
  });
  assert.ok(retryPrompt.includes('مهارات التفكير الفلسفي'));
  assert.ok(retryPrompt.includes('أساليب التفكير'));
  assert.equal(/[A-Za-z]/.test(retryPrompt), false);
});

test('script mode enforces exact Arabic curriculum terminology, scannable beat structure, dense-wall splitting, and clean TTS chunking', async () => {
  const {
    HUMANITIES_TERM_ACCURACY_RULE,
    isScriptBeatLabel,
    normalizeArabicCurriculumTypos,
    splitScriptIntoSpeechChunks,
  } = await import('./studyLogic.ts');

  const philoScriptPrompt = buildModeSystemPrompt({
    modeId: 'script',
    basePersona: DEFAULT_SYSTEM_INSTRUCTION,
    subjectNameAr: 'الفلسفة والمنطق',
    subjectId: 'philosophy',
    isStrictArabicFlag: true,
    branchTitle: 'الفلسفة',
    lessonTitle: 'عوامل الوقوع في خطأ التفكير',
    activeSources: [],
  });

  assert.ok(philoScriptPrompt.includes('وضع الشرح: "اسكريبت"'));
  assert.ok(philoScriptPrompt.includes('القابلية للاستهواء'));
  assert.ok(philoScriptPrompt.includes('التعصب والتطرف'));
  assert.ok(philoScriptPrompt.includes('بداية الحلقة والخُطّاف:'));
  assert.ok(philoScriptPrompt.includes('وقفة سريعة لتثبيت الحفظ:'));
  assert.ok(philoScriptPrompt.includes('الحالات الشاذة والاستثناءات:'));
  assert.ok(philoScriptPrompt.includes('قفلة الحلقة:'));
  assert.equal(/[A-Za-z]/.test(HUMANITIES_TERM_ACCURACY_RULE), false);

  // Exact typo corrections in philosophy context
  const rawTypo =
    'من العوامل الذاتية القابلية للاستواء السريع وكذلك تطرف المعرفة الذي يبعد الإنسان عن الحقيقة.';
  assert.equal(
    normalizeArabicCurriculumTypos(rawTypo, {
      subjectId: 'philosophy',
      subjectNameAr: 'الفلسفة والمنطق',
    }),
    'من العوامل الذاتية القابلية للاستهواء السريع وكذلك التعصب والتطرف الذي يبعد الإنسان عن الحقيقة.'
  );

  // Non-philosophy subjects do not rewrite "تطرف المعرفة"
  assert.equal(
    normalizeArabicCurriculumTypos('حديث عن تطرف المعرفة في سياق عام', {
      subjectId: 'science',
      subjectNameAr: 'العلوم المتكاملة',
    }),
    'حديث عن تطرف المعرفة في سياق عام'
  );

  // Beat label detection
  assert.equal(isScriptBeatLabel('أولاً، العوامل الذاتية (اللي جواك):'), true);
  assert.equal(isScriptBeatLabel('وقفة سريعة لتثبيت الحفظ:'), true);
  assert.equal(isScriptBeatLabel('هل ده معناه إن العاطفة دايماً غلط؟'), false);
  assert.equal(isScriptBeatLabel('دي جملة طويلة عادية جداً بدون نقطتين في الآخر.'), false);

  // Wall-of-text auto-segmentation + beat formatting + typo fix with zero disallowed markdown
  const wallOfText = [
    '# بداية الحلقة والخُطّاف:',
    'أهلاً بيك يا بطل النهاردة هنتكلم عن عوامل الوقوع في خطأ التفكير بطريقة سهلة وممتعة جداً. خلينا نبدأ بسؤال سريع هل عمرك صدقت إشاعة على طول من غير ما تتأكد منها؟ في الفلسفة ده بنسميه القابلية للاستواء وهي من أخطر العوامل الذاتية اللي بتخلينا نقع في الغلط. وكمان لما الواحد يتمسك برأيه وبس ده اسمه تطرف المعرفة وبيقفل باب الحوار والوصول للحقيقة. في الآخر لازم نراجع الدليل ونفكر بهدوء قبل ما نحكم على أي حاجة حوالينا.',
    'وقفة سريعة لتثبيت الحفظ:',
    '[وقفة قصيرة] افتكرها دايماً: اللي جواك ذاتية، واللي حواليك موضوعية!',
  ].join('\n');

  const cleanedScript = sanitizeSpokenScript(wallOfText, {
    subjectId: 'philosophy',
    subjectNameAr: 'الفلسفة والمنطق',
  });

  assert.equal(hasDisallowedScriptFormatting(cleanedScript), false);
  assert.ok(cleanedScript.includes('القابلية للاستهواء'));
  assert.ok(cleanedScript.includes('التعصب والتطرف'));
  assert.equal(cleanedScript.includes('القابلية للاستواء'), false);
  assert.equal(cleanedScript.includes('تطرف المعرفة'), false);

  const paragraphs = cleanedScript.split(/\n\s*\n/).filter(Boolean);
  assert.ok(paragraphs.length >= 4);
  assert.equal(paragraphs[0], 'بداية الحلقة والخُطّاف:');
  assert.equal(isScriptBeatLabel(paragraphs[0]), true);

  // Speech chunks strip bracketed stage cues and trailing colons cleanly
  const chunks = splitScriptIntoSpeechChunks(cleanedScript);
  assert.ok(chunks.length >= 4);
  assert.equal(chunks[0], 'بداية الحلقة والخُطّاف');
  assert.equal(chunks.some((c) => c.includes('[وقفة')), false);
  assert.ok(chunks.some((c) => c.includes('افتكرها دايماً')));
});

