import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server.ts';
import {
  RESEARCH_SOURCES_PRIMARY_MODEL,
  buildCurriculumResearchPrompts,
  researchSourcesWithGemini,
} from './researchSources.ts';
import {
  buildOpenRouterPayload,
  callOpenRouterChat,
} from './openrouter.ts';

test('researchSourcesWithGemini calls Gemini 3.5 Flash-Lite at temperature 0.1 and cross-examines OCRed books and YouTube transcripts', async () => {
  const capturedCalls: Array<{
    model: string;
    systemInstruction: string;
    userPrompt: string;
    temperature: number;
    maxOutputTokens: number;
  }> = [];

  const result = await researchSourcesWithGemini({
    geminiApiKey: 'test-gemini-key',
    input: {
      subject: 'التاريخ',
      lessonTitle: 'عصر الدولة القديمة',
      queryOrExtractedQuestions:
        'عرفت مصر الفرعونية الأساطيل البحرية لأول مرة في عصر: (أ) الوحدة التاريخية (ب) بناة الأهرام (ج) الرخاء الاقتصادي (د) المجد الحربي',
      sourcesText: [
        '[مصدر كتاب مصور OCR: كتاب الوزارة التاريخ - صفحة 26]\nأرسل الملك سنفرو في عصر بناة الأهرام 40 سفينة إلى فينيقيا لجلب خشب الأرز.',
        '[مصدر فيديو يوتيوب: شرح درس الدولة القديمة | الرابط/المعرف: dQw4w9WgXcQ]\n[04:15] تريكة الامتحان: فرق بين أول ظهور للأسطول في عصر بناة الأهرام (سنفرو) وبين أول معركة بحرية في المجد الحربي (رمسيس الثالث).',
      ].join('\n\n'),
      mode: 'fast',
    },
    generateFn: async (params) => {
      capturedCalls.push(params);
      return '## ملخص الحقائق المنهجية الموثقة\n- كتاب الوزارة التاريخ (صفحة 26): سنفرو أرسل 40 سفينة في عصر بناة الأهرام.\n- فيديو شرح درس الدولة القديمة [04:15]: تريكة التمييز بين أول ظهور وأول معركة.\n- الاختيار الصحيح الموثق: (ب) بناة الأهرام.';
    },
  });

  assert.equal(result.ok, true);
  assert.equal(result.fallbackUsed, false);
  assert.equal(result.model, RESEARCH_SOURCES_PRIMARY_MODEL);
  assert.ok(result.researchBrief.includes('سنفرو'));
  assert.ok(result.researchBrief.includes('صفحة 26'));
  assert.ok(result.researchBrief.includes('[04:15]'));

  assert.equal(capturedCalls.length, 1);
  const capturedParams = capturedCalls[0];
  assert.equal(capturedParams.model, 'gemini-3.5-flash-lite');
  assert.equal(capturedParams.temperature, 0.1);
  assert.ok(capturedParams.systemInstruction.includes('الكتب المصورة'));
  assert.ok(capturedParams.systemInstruction.includes('فيديوهات اليوتيوب'));
  assert.ok(capturedParams.systemInstruction.includes('التحقق الدقيق من الاختيارات'));
  assert.ok(capturedParams.userPrompt.includes('[مصدر فيديو يوتيوب:'));
  assert.ok(capturedParams.userPrompt.includes('[مصدر كتاب مصور OCR:'));
});

test('researchSourcesWithGemini gracefully falls back without blocking on empty sources, missing API key, or upstream error/timeout', async () => {
  const emptyResult = await researchSourcesWithGemini({
    geminiApiKey: 'test-gemini-key',
    input: {
      subject: 'Integrated Science',
      sourcesText: '   ',
    },
  });
  assert.equal(emptyResult.ok, true);
  assert.equal(emptyResult.researchBrief, '');
  assert.equal(emptyResult.fallbackUsed, true);
  assert.equal(emptyResult.reason, 'no_sources');

  const noKeyResult = await researchSourcesWithGemini({
    geminiApiKey: '',
    input: {
      subject: 'Integrated Science',
      sourcesText: '[مصدر كتاب مصور OCR: Science - صفحة 10]\nAtmospheric pressure decreases with altitude.',
    },
  });
  assert.equal(noKeyResult.ok, true);
  assert.equal(noKeyResult.researchBrief, '');
  assert.equal(noKeyResult.fallbackUsed, true);
  assert.equal(noKeyResult.reason, 'missing_api_key');

  const errorResult = await researchSourcesWithGemini({
    geminiApiKey: 'test-gemini-key',
    input: {
      subject: 'Integrated Science',
      sourcesText: '[مصدر ملف/ملخص: ملخص]\nقانون الضغط الجوي.',
    },
    generateFn: async () => {
      throw new Error('Upstream 503 unavailable');
    },
  });
  assert.equal(errorResult.ok, true);
  assert.equal(errorResult.researchBrief, '');
  assert.equal(errorResult.fallbackUsed, true);

  const timeoutResult = await researchSourcesWithGemini({
    geminiApiKey: 'test-gemini-key',
    timeoutMs: 25,
    input: {
      subject: 'Integrated Science',
      sourcesText: '[مصدر ملف/ملخص: ملخص]\nقانون الضغط الجوي.',
    },
    generateFn: async () =>
      new Promise<string>((resolve) => {
        setTimeout(() => resolve('too late'), 200);
      }),
  });
  assert.equal(timeoutResult.ok, true);
  assert.equal(timeoutResult.researchBrief, '');
  assert.equal(timeoutResult.fallbackUsed, true);
});

test('buildCurriculumResearchPrompts differentiates strict Arabic humanities vs STEM subjects', () => {
  const historyPrompt = buildCurriculumResearchPrompts({
    subject: 'التاريخ',
    lessonTitle: 'الدولة القديمة',
    queryOrExtractedQuestions: 'سؤال',
    sourcesText: '[مصدر كتاب مصور OCR: التاريخ - صفحة 12]\nنص',
    mode: 'detailed',
  });
  assert.equal(historyPrompt.strictArabic, true);
  assert.ok(historyPrompt.systemInstruction.includes('بدون أي كلمات إنجليزية أو حروف لاتينية'));

  const sciencePrompt = buildCurriculumResearchPrompts({
    subject: 'Integrated Science',
    lessonTitle: 'Atmospheric Pressure',
    queryOrExtractedQuestions: 'Explain humidity',
    sourcesText: '[مصدر كتاب مصور OCR: Science - صفحة 12]\nHumidity',
    mode: 'detailed',
  });
  assert.equal(sciencePrompt.strictArabic, false);
  assert.ok(sciencePrompt.systemInstruction.includes('LaTeX'));
});

test('POST /api/ai/research-sources endpoint returns verified researchBrief and handles empty fallback cleanly', async () => {
  const app = await createApp({
    includeFrontend: false,
    geminiApiKey: 'mock-gem-key',
    openRouterApiKey: '',
    researchGenerateFn: async () =>
      '## ملخص الحقائق المنهجية الموثقة\n- كتاب العلوم (صفحة 44): $P = \\rho g h$.',
  });

  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;

  try {
    const okResp = await fetch(`http://127.0.0.1:${port}/api/ai/research-sources`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: 'Integrated Science',
        lessonTitle: 'Atmospheric Pressure',
        queryOrExtractedQuestions: 'اشرح قانون الضغط',
        sourcesText: '[مصدر كتاب مصور OCR: كتاب العلوم - صفحة 44]\nP = rho g h',
        mode: 'detailed',
      }),
    });
    assert.equal(okResp.status, 200);
    const okJson = (await okResp.json()) as {
      ok: boolean;
      researchBrief: string;
      fallbackUsed: boolean;
      model: string;
    };
    assert.equal(okJson.ok, true);
    assert.equal(okJson.fallbackUsed, false);
    assert.equal(okJson.model, 'gemini-3.5-flash-lite');
    assert.ok(okJson.researchBrief.includes('صفحة 44'));

    const emptyResp = await fetch(`http://127.0.0.1:${port}/api/ai/research-sources`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: 'Integrated Science',
        sourcesText: '',
      }),
    });
    assert.equal(emptyResp.status, 200);
    const emptyJson = (await emptyResp.json()) as {
      ok: boolean;
      researchBrief: string;
      fallbackUsed: boolean;
    };
    assert.equal(emptyJson.ok, true);
    assert.equal(emptyJson.researchBrief, '');
    assert.equal(emptyJson.fallbackUsed, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('OpenRouter Stage 2 forwards frequency_penalty (0.45), presence_penalty (0.25), and honors preferOpenRouterFirst when Stage 1 Gemini research succeeded', async () => {
  const payload = buildOpenRouterPayload({
    messages: [{ role: 'user', content: 'اشرح الدرس' }],
    frequency_penalty: 0.45,
    presence_penalty: 0.25,
  });
  assert.equal(payload.frequency_penalty, 0.45);
  assert.equal(payload.presence_penalty, 0.25);

  const calledUrls: string[] = [];
  let sentBody: Record<string, unknown> | null = null;

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calledUrls.push(url);
    if (init?.body && typeof init.body === 'string') {
      sentBody = JSON.parse(init.body) as Record<string, unknown>;
    }
    return new Response(
      JSON.stringify({
        model: 'meta-llama/llama-3.3-70b-instruct:free',
        choices: [
          {
            finish_reason: 'stop',
            message: { content: 'شرح مفصل مبني على الحقائق الموثقة بالكامل.' },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const chatRes = await callOpenRouterChat({
    apiKey: 'mock-openrouter-key',
    geminiApiKey: 'mock-gemini-key',
    preferHighReasoning: true,
    preferOpenRouterFirst: true,
    frequency_penalty: 0.45,
    presence_penalty: 0.25,
    messages: [
      { role: 'system', content: 'وضع الشرح: "بالتفصيل"\n--- ملخص الحقائق المنهجية الموثقة ---' },
      { role: 'user', content: 'اشرح الدرس الثالث' },
    ],
    fetchFn: mockFetch,
  });

  assert.equal(calledUrls.length, 1);
  assert.ok(calledUrls[0].includes('openrouter.ai/api/v1/chat/completions'));
  assert.ok(sentBody);
  assert.equal(sentBody!['frequency_penalty'], 0.45);
  assert.equal(sentBody!['presence_penalty'], 0.25);
  assert.ok(chatRes.text.includes('شرح مفصل'));
});

test('Stage 1 Gemini research instructs full end-to-end page scanning and returns structured sequential outlineSections', async () => {
  const { extractOutlineSectionsFromBrief } = await import('./researchSources.ts');

  const sampleBrief = [
    '## فهرس المحاور والأقسام الرئيسية للدرس',
    '1. مفهوم الضغط الجوي وقياسه (صفحة 40–42)',
    '2. العوامل المؤثرة في الضغط الجوي (صفحة 43–45)',
    '3. الرطوبة النسبية والندى والتكثيف (صفحة 46–49)',
    '4. أنواع الرياح وتطبيقات الطقس (صفحة 50–54)',
    '',
    '## 1. الحقائق المنهجية الموثقة من الكتب المصورة',
    '### مفهوم الضغط الجوي وقياسه',
    '- $P = \\rho g h$ (صفحة 41).',
  ].join('\n');

  const extracted = extractOutlineSectionsFromBrief(sampleBrief);
  assert.equal(extracted.length, 4);
  assert.equal(extracted[0], 'مفهوم الضغط الجوي وقياسه');
  assert.equal(extracted[3], 'أنواع الرياح وتطبيقات الطقس');

  const result = await researchSourcesWithGemini({
    geminiApiKey: 'test-key',
    input: {
      subject: 'Integrated Science',
      lessonTitle: 'الدرس الثالث: الرطوبة والضغط الجوي',
      sourcesText:
        '[مصدر كتاب مصور OCR: العلوم المتكاملة - صفحة 40]\nالضغط الجوي\n\n[مصدر كتاب مصور OCR: العلوم المتكاملة - صفحة 54]\nأنواع الرياح',
      mode: 'detailed',
    },
    generateFn: async (params) => {
      assert.equal(params.maxOutputTokens, 8192);
      assert.ok(params.systemInstruction.includes('فهرس المحاور والأقسام الرئيسية للدرس'));
      assert.ok(params.systemInstruction.includes('من أول صفحة حتى آخر صفحة'));
      return sampleBrief;
    },
  });

  assert.equal(result.fallbackUsed, false);
  assert.equal(result.outlineSections.length, 4);
  assert.equal(result.outlineSections[3], 'أنواع الرياح وتطبيقات الطقس');
});

test('Gemini research and OpenRouter chat enforce proper equation equals signs (= never -) and clean citation footers without raw OCR tags or YouTube IDs', async () => {
  const { buildCurriculumResearchPrompts } = await import('./researchSources.ts');
  const { callOpenRouterChat } = await import('./openrouter.ts');

  const geminiPrompts = buildCurriculumResearchPrompts({
    subject: 'Integrated Science',
    lessonTitle: 'Lesson 3: Physical Factors in the Atmosphere',
    queryOrExtractedQuestions: 'اشرح بالتفصيل',
    sourcesText: '[مصدر كتاب مصور OCR: المعاصر - صفحة 283]\nt_F = (1.8 * t_C) + 32',
    mode: 'detailed',
  });

  assert.ok(geminiPrompts.systemInstruction.includes('$V = f \\cdot \\lambda$'));
  assert.ok(geminiPrompts.systemInstruction.includes('$t_F = (1.8 \\times t_C) + 32$'));
  assert.ok(geminiPrompts.systemInstruction.includes('المعاصر - ص 283'));
  assert.ok(geminiPrompts.systemInstruction.includes('zaqwp-8MPk'));

  let sentSystemPrompt = '';
  await callOpenRouterChat({
    apiKey: 'or-test-key',
    preferOpenRouterFirst: true,
    messages: [
      { role: 'system', content: 'أنت مدرس علوم متكاملة لطلاب أولى ثانوي.' },
      { role: 'user', content: 'اشرح درس العوامل الفيزيائية في الغلاف الجوي.' },
    ],
    fetchFn: (async (_url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body || '{}')) as {
        messages?: Array<{ role: string; content: string }>;
      };
      sentSystemPrompt = parsed.messages?.[0]?.content || '';
      return new Response(
        JSON.stringify({
          model: 'openrouter/free',
          choices: [{ message: { content: 'شرح سلس.' }, finish_reason: 'stop' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch,
  });

  assert.ok(sentSystemPrompt.includes('المصادر المستخدمة في الشرح'));
  assert.ok(sentSystemPrompt.includes('zaqwp-8MPk'));
  assert.ok(sentSystemPrompt.includes('$V = f \\cdot \\lambda$'));
  assert.ok(sentSystemPrompt.includes('$t_F = (1.8 \\times t_C) + 32$'));
});

test('verifySourcesForLessonWithGemini verifies matching Angle Bisectors pages, excludes unrelated review source, and falls back gracefully without API key', async () => {
  const { verifySourcesForLessonWithGemini } = await import('./researchSources.ts');

  const noKeyRes = await verifySourcesForLessonWithGemini({
    geminiApiKey: '',
    input: {
      subject: 'Mathematics',
      branchTitle: 'Geometry',
      lessonTitle: 'Angle Bisectors',
      sources: [
        { id: 's1', title: 'Book', type: 'pdf', content: 'Angle bisector theorem' },
      ],
    },
  });
  assert.equal(noKeyRes.ok, true);
  assert.equal(noKeyRes.fallbackUsed, true);
  assert.equal(noKeyRes.reason, 'missing_api_key');

  const verifiedRes = await verifySourcesForLessonWithGemini({
    geminiApiKey: 'test-gemini-key',
    input: {
      subject: 'Mathematics',
      branchTitle: 'Geometry',
      lessonTitle: 'Angle Bisectors',
      sources: [
        {
          id: 'geo-book',
          title: 'Geometry Book',
          type: 'pdf',
          content: '--- [صفحة 10] ---\nComplex numbers\n--- [صفحة 52] ---\nInterior angle bisector theorem',
        },
        {
          id: 'algebra-review',
          title: 'Algebra Review',
          type: 'pdf',
          content: 'Complex and imaginary numbers, quadratic discriminants, trig conversions.',
        },
      ],
    },
    generateFn: async ({ userPrompt }) => {
      assert.ok(userPrompt.includes('Angle Bisectors'));
      if (userPrompt.includes('Geometry Book')) {
        return JSON.stringify({
          containsLesson: true,
          confidence: 0.96,
          matchedPages: [52],
          relevantExcerpt: 'Interior angle bisector theorem',
          reason: 'يحتوي على شرح منصف الزاوية في صفحة 52.',
        });
      }
      return JSON.stringify({
        containsLesson: false,
        confidence: 0.98,
        matchedPages: [10],
        relevantExcerpt: 'should be stripped',
        reason: 'يغطي الأعداد المركبة وحساب المثلثات وليس منصف الزاوية.',
      });
    },
  });

  assert.equal(verifiedRes.ok, true);
  assert.equal(verifiedRes.fallbackUsed, false);
  assert.equal(verifiedRes.results.length, 2);

  const geo = verifiedRes.results.find((r) => r.sourceId === 'geo-book');
  const alg = verifiedRes.results.find((r) => r.sourceId === 'algebra-review');
  assert.ok(geo);
  assert.equal(geo!.containsLesson, true);
  assert.deepEqual(geo!.matchedPages, [52]);
  assert.ok(alg);
  assert.equal(alg!.containsLesson, false);
  // Server must strip matchedPages and relevantExcerpt when containsLesson is false
  assert.deepEqual(alg!.matchedPages, []);
  assert.equal(alg!.relevantExcerpt, '');
});

test('POST /api/ai/verify-sources-lesson endpoint returns verified per-source results and rejects non-POST with 405', async () => {
  const app = await createApp({
    includeFrontend: false,
    geminiApiKey: 'mock-gem-key',
    openRouterApiKey: '',
    verifySourcesGenerateFn: async ({ userPrompt }) => {
      if (userPrompt.includes('Angle Bisector Notes')) {
        return '```json\n{"containsLesson": true, "confidence": 0.94, "matchedPages": [7], "relevantExcerpt": "AB/AC = BD/DC", "reason": "مطابق لدرس منصف الزاوية."}\n```';
      }
      return '{"containsLesson": false, "confidence": 0.99, "matchedPages": [], "relevantExcerpt": "", "reason": "درس مختلف (أعداد مركبة)."}';
    },
  });

  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;

  try {
    const getResp = await fetch(`http://127.0.0.1:${port}/api/ai/verify-sources-lesson`);
    assert.equal(getResp.status, 405);

    const postResp = await fetch(`http://127.0.0.1:${port}/api/ai/verify-sources-lesson`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: 'Mathematics',
        branchTitle: 'Geometry',
        lessonTitle: 'Angle Bisectors',
        sources: [
          {
            id: 'notes-1',
            title: 'Angle Bisector Notes',
            type: 'note',
            content: '--- [صفحة 7] ---\nInterior angle bisector ratio theorem: AB/AC = BD/DC',
          },
          {
            id: 'notes-2',
            title: 'Complex Numbers Sheet',
            type: 'note',
            content: 'i^2 = -1',
          },
        ],
      }),
    });

    assert.equal(postResp.status, 200);
    const json = (await postResp.json()) as {
      ok: boolean;
      fallbackUsed: boolean;
      results: Array<{ sourceId: string; containsLesson: boolean; matchedPages: number[] }>;
    };
    assert.equal(json.ok, true);
    assert.equal(json.fallbackUsed, false);
    assert.equal(json.results.length, 2);
    assert.equal(json.results[0].sourceId, 'notes-1');
    assert.equal(json.results[0].containsLesson, true);
    assert.deepEqual(json.results[0].matchedPages, [7]);
    assert.equal(json.results[1].sourceId, 'notes-2');
    assert.equal(json.results[1].containsLesson, false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('shouldResearchInEnglish keeps Math research briefs in Arabic with English technical terms while preserving strict Arabic-only subjects', async () => {
  const {
    buildCurriculumResearchPrompts,
    extractOutlineSectionsFromBrief,
    shouldResearchInEnglish,
  } = await import('./researchSources.ts');

  assert.equal(
    shouldResearchInEnglish({
      subject: 'Mathematics',
      lessonTitle: 'Angle Bisectors (interior)',
      sourcesText: '--- [صفحة 52] ---\nInterior angle bisector theorem: AB/AC = BD/DC',
    }),
    false
  );

  assert.equal(
    shouldResearchInEnglish({
      subject: 'التاريخ',
      lessonTitle: 'Angle Bisectors (interior)',
      sourcesText: 'Interior angle bisector',
    }),
    false
  );

  const mathPrompts = buildCurriculumResearchPrompts({
    subject: 'Mathematics',
    branchTitle: 'Geometry',
    lessonTitle: 'Angle Bisectors (interior)',
    queryOrExtractedQuestions: 'Explain Interior Angle Bisector in detail',
    sourcesText: '[مصدر كتاب مصور OCR: Geometry - صفحة 52]\nInterior angle bisector divides opposite side in ratio of adjacent sides.',
    mode: 'detailed',
  });
  assert.equal(mathPrompts.strictArabic, false);
  assert.ok(mathPrompts.systemInstruction.includes('فهرس المحاور والأقسام الرئيسية للدرس'));
  assert.ok(mathPrompts.systemInstruction.includes('angle bisector'));
  assert.ok(mathPrompts.systemInstruction.includes('vertex'));
  assert.ok(mathPrompts.systemInstruction.includes('ratio'));

  const outline = extractOutlineSectionsFromBrief(
    [
      '## Lesson Outline',
      '1. Interior Angle Bisector Definition (p. 52)',
      '2. Side Ratio Formula (p. 53)',
      '3. Worked Examples (p. 54)',
      '4. Edge Cases & Exceptions (p. 55)',
      '',
      '## 1. Verified Curriculum Facts',
      '- Ratio equals adjacent sides.',
    ].join('\n')
  );
  assert.equal(outline.length, 4);
  assert.equal(outline[0], 'Interior Angle Bisector Definition');
  assert.equal(outline[3], 'Edge Cases & Exceptions');
});

test('isNonSubstantiveBookPage and verifySourcesForLessonWithGemini reject unit dividers, TOCs, and illegible pages', async () => {
  const {
    isNonSubstantiveBookPage,
    buildSourceLessonVerificationPrompt,
    verifySourcesForLessonWithGemini,
  } = await import('./researchSources.ts');

  assert.equal(isNonSubstantiveBookPage('الوحدة الأولى | الفلسفة'), true);
  assert.equal(
    isNonSubstantiveBookPage('الفهرس\nالوحدة الأولى ........ 5\nالقياس ........ 40'),
    true
  );
  assert.equal(isNonSubstantiveBookPage('$$$ ### %%% *** !!!'), true);
  assert.equal(
    isNonSubstantiveBookPage(
      'القياس الأرسطي يتكون من مقدمة كبرى ومقدمة صغرى ونتيجة لازمة عنهما بالضرورة المنطقية.'
    ),
    false
  );

  const prompts = buildSourceLessonVerificationPrompt({
    subject: 'الفلسفة والمنطق',
    branchTitle: 'المنطق',
    lessonTitle: 'القياس',
    specificPart: '',
    sourceTitle: 'كتاب الوزارة',
    sourceType: 'ministry_book',
    sourceContent: '--- [صفحة 1] ---\nالوحدة الأولى | الفلسفة',
    attachedImagePages: [1],
  });
  assert.ok(prompts.systemInstruction.includes('cover'));
  assert.ok(prompts.systemInstruction.includes('table of contents'));
  assert.ok(prompts.systemInstruction.includes('illegible'));
  assert.ok(prompts.userPrompt.includes('pages 1'));

  const result = await verifySourcesForLessonWithGemini({
    geminiApiKey: 'test-gemini-key',
    input: {
      subject: 'الفلسفة والمنطق',
      branchTitle: 'المنطق',
      lessonTitle: 'القياس',
      sources: [
        {
          id: 'logic-mixed',
          title: 'كتاب المنطق',
          type: 'ministry_book',
          content: [
            '--- [صفحة 1] ---',
            'الوحدة الأولى | الفلسفة',
            '--- [صفحة 2] ---',
            'الفهرس\nالقياس ........ 45',
            '--- [صفحة 45] ---',
            'القياس هو قول مؤلف من قضايا متى سلمت لزم عنها لذاتها قول آخر وهو النتيجة.',
          ].join('\n'),
        },
        {
          id: 'logic-cover-only',
          title: 'غلاف فقط',
          type: 'ministry_book',
          content: '--- [صفحة 1] ---\nالوحدة الأولى | الفلسفة',
        },
      ],
    },
    generateFn: async ({ userPrompt }) => {
      if (userPrompt.includes('كتاب المنطق')) {
        return JSON.stringify({
          containsLesson: true,
          confidence: 0.91,
          matchedPages: [1, 2, 45],
          relevantExcerpt: 'القياس هو قول مؤلف من قضايا',
          reason: 'يشرح القياس في صفحة 45.',
        });
      }
      return JSON.stringify({
        containsLesson: true,
        confidence: 0.72,
        matchedPages: [1],
        relevantExcerpt: 'الوحدة الأولى | الفلسفة',
        reason: 'عنوان الوحدة.',
      });
    },
  });

  const mixed = result.results.find((r) => r.sourceId === 'logic-mixed');
  const coverOnly = result.results.find((r) => r.sourceId === 'logic-cover-only');

  assert.ok(mixed);
  assert.equal(mixed!.containsLesson, true);
  assert.deepEqual(mixed!.matchedPages, [45]);
  assert.deepEqual(mixed!.rejectedPages, [1, 2]);

  assert.ok(coverOnly);
  assert.equal(coverOnly!.containsLesson, false);
  assert.deepEqual(coverOnly!.matchedPages, []);
  assert.deepEqual(coverOnly!.rejectedPages, [1]);
  assert.equal(coverOnly!.relevantExcerpt, '');
});

test('isNonSubstantiveBookPage and buildSourceLessonVerificationPrompt reject Azhar-only exercises, corrupted text, and sibling lessons', async () => {
  const {
    isNonSubstantiveBookPage,
    buildSourceLessonVerificationPrompt,
    verifySourcesForLessonWithGemini,
  } = await import('./researchSources.ts');

  assert.equal(
    isNonSubstantiveBookPage(
      'أسئلة خاصة بطلاب الأزهر\nاختر الإجابة الصحيحة:\nعلل أهمية التفكير الإنساني.'
    ),
    true
  );
  assert.equal(isNonSubstantiveBookPage('نص تالف \uFFFD\uFFFD\uFFFD غير مقروء'), true);

  const prompts = buildSourceLessonVerificationPrompt({
    subject: 'الفلسفة والمنطق',
    branchTitle: 'الفلسفة',
    lessonTitle: 'مهارات التفكير الفلسفي',
    specificPart: '',
    sourceTitle: 'كتاب الفلسفة',
    sourceType: 'ministry_book',
    sourceContent: '--- [صفحة 24] ---\nمهارات التفكير الفلسفي: الشك والنقد والحوار.',
    siblingLessons: ['تعريف التفكير وأهميته', 'أساليب التفكير'],
  });
  assert.ok(prompts.systemInstruction.includes('Azhar-only'));
  assert.ok(prompts.systemInstruction.includes('مهارات التفكير الفلسفي'));
  assert.ok(prompts.userPrompt.includes('أساليب التفكير'));
  assert.ok(prompts.userPrompt.includes('تعريف التفكير وأهميته'));

  const res = await verifySourcesForLessonWithGemini({
    geminiApiKey: 'test-key',
    input: {
      subject: 'الفلسفة والمنطق',
      branchTitle: 'الفلسفة',
      lessonTitle: 'مهارات التفكير الفلسفي',
      siblingLessons: ['تعريف التفكير وأهميته', 'أساليب التفكير'],
      sources: [
        {
          id: 'philo-doc',
          title: 'كتاب الفلسفة',
          type: 'ministry_book',
          content: [
            '--- [صفحة 12] ---',
            'أسئلة خاصة بطلاب الأزهر\nالسؤال الأول: اختر الإجابة الصحيحة.',
            '--- [صفحة 24] ---',
            'مهارات التفكير الفلسفي: الشك والنقد والحوار والتسامح الفكري والتحليل والتركيب.',
          ].join('\n'),
        },
      ],
    },
    generateFn: async ({ userPrompt }) => {
      assert.ok(userPrompt.includes('أساليب التفكير'));
      return JSON.stringify({
        containsLesson: true,
        confidence: 0.93,
        matchedPages: [12, 24],
        relevantExcerpt: 'مهارات التفكير الفلسفي: الشك والنقد',
        reason: 'صفحة 24 تشرح مهارات التفكير الفلسفي فعلياً.',
      });
    },
  });

  assert.equal(res.results.length, 1);
  assert.deepEqual(res.results[0].matchedPages, [24]);
  assert.deepEqual(res.results[0].rejectedPages, [12]);
});
