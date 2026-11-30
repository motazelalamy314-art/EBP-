import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SYSTEM_INSTRUCTION,
  OFFICIAL_SUBJECTS,
  STRICT_ARABIC_SYSTEM_INSTRUCTION,
  STUDY_MODES,
  buildLessonVerificationSystemPrompt,
  buildModeSystemPrompt,
  buildQuestionBankBatchPrompts,
  calculateDailyStreak,
  calculateDashboardKPIs,
  createInitialState,
  evaluateVerificationQuiz,
  LESSON_QUIZ_PASS_PERCENT,
  formatSecondsToClock,
  getSubjectDisplayDescription,
  getSubjectDisplayName,
  hasDisallowedScriptFormatting,
  isEnglishStemSubject,
  isLessonRequiredForMode,
  isStrictArabicSubject,
  mergeExtractedCurriculum,
  mergeManualCurriculum,
  sanitizeSpokenScript,
  validateAndParseBackup,
  validateStudyRoomInput,
} from './studyLogic';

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

test('all 7 study modes exist and prompt builder injects active sources, English track, and Language School STEM rules', () => {
  assert.equal(STUDY_MODES.length, 7);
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

  const stemPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: 'معلم مصري',
    subjectNameAr: 'Mathematics',
    subjectId: 'math',
    languageSchoolMode: true,
    activeSources: [],
  });
  assert.ok(stemPrompt.includes('مدارس اللغات'));
  assert.ok(stemPrompt.includes('باللغة الإنجليزية'));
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
      "Locate the exact section covering the lesson 'Complex Numbers' under branch 'Algebra' within the provided source excerpts, and base your explanation/questions strictly on the content found in the source."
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

test('evaluateVerificationQuiz passes at >=70% and blocks completion below 70% with wrong-answer corrections', () => {
  const questions = Array.from({ length: 10 }, (_, idx) => ({
    id: idx + 1,
    question: `Question ${idx + 1}`,
    options: ['A', 'B', 'C', 'D'],
    correctIndex: 1,
    difficulty: 'medium' as const,
    explanation: `Correction explanation ${idx + 1}`,
  }));

  const passingAnswers: Record<number, number> = {};
  questions.forEach((q, idx) => {
    passingAnswers[q.id] = idx < 7 ? 1 : 0; // 7/10 = 70%
  });

  const passedEval = evaluateVerificationQuiz(
    questions,
    passingAnswers,
    LESSON_QUIZ_PASS_PERCENT
  );
  assert.equal(passedEval.correct, 7);
  assert.equal(passedEval.total, 10);
  assert.equal(passedEval.percent, 70);
  assert.equal(passedEval.passed, true);
  assert.equal(passedEval.wrongItems.length, 3);
  assert.equal(passedEval.wrongItems[0].correctText, 'B');
  assert.equal(passedEval.wrongItems[0].chosenText, 'A');
  assert.ok(passedEval.wrongItems[0].explanation.includes('Correction explanation'));

  const failingAnswers: Record<number, number> = {};
  questions.forEach((q, idx) => {
    failingAnswers[q.id] = idx < 6 ? 1 : 2; // 6/10 = 60%
  });

  const failedEval = evaluateVerificationQuiz(
    questions,
    failingAnswers,
    LESSON_QUIZ_PASS_PERCENT
  );
  assert.equal(failedEval.correct, 6);
  assert.equal(failedEval.percent, 60);
  assert.equal(failedEval.passed, false);
  assert.equal(failedEval.wrongItems.length, 4);
});

test('validateStudyRoomInput requires a specific lesson for detailed, qa, and specific modes while keeping specificPart and qa checks', () => {
  for (const modeId of ['detailed', 'qa', 'specific'] as const) {
    assert.equal(isLessonRequiredForMode(modeId), true);
    const missingLesson = validateStudyRoomInput({
      modeId,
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
      lessonTitle: 'الكل',
      specificPart: 'أنواع خبر كان',
      userQuestion: 'سؤال',
    });
    assert.equal(allOptionLesson.ok, false);
    if (!allOptionLesson.ok) {
      assert.equal(allOptionLesson.field, 'lessonTitle');
    }
  }

  for (const modeId of [
    'script',
    'quick_review',
    'comprehensive_review',
    'question_bank',
  ] as const) {
    assert.equal(isLessonRequiredForMode(modeId), false);
    assert.deepEqual(
      validateStudyRoomInput({
        modeId,
        lessonTitle: '',
        specificPart: '',
        userQuestion: '',
      }),
      { ok: true }
    );
  }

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

test('buildModeSystemPrompt enforces strict Standard Arabic with zero Latin directives for Arabic-only subjects across all 7 modes', () => {
  const arabicSubjects = [
    { id: 'philosophy' as const, name: 'الفلسفة و المنطق' },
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

test('Quiz generators enforce strict Standard Arabic for Arabic-only subjects and preserve bilingual rules for other subjects', () => {
  const [batch1Arabic, batch2Arabic] = buildQuestionBankBatchPrompts('اختبار فلسفة', true);
  assert.ok(batch1Arabic.includes('باللغة العربية الفصحى الواضحة فقط دون أي كلمات أجنبية'));
  assert.ok(batch2Arabic.includes('باللغة العربية الفصحى الواضحة فقط دون أي كلمات أجنبية'));
  assert.equal(batch1Arabic.includes('بالعامية المصرية'), false);

  const [batch1Bilingual] = buildQuestionBankBatchPrompts('اختبار علوم', false);
  assert.ok(batch1Bilingual.includes('بالعامية المصرية'));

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
  assert.equal(verificationArabic.includes('10 questions EXACTLY'), false);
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
});


