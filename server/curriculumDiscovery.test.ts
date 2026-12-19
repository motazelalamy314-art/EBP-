import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRICULUM_DISCOVERY_TIMEOUT_MS,
  CURRICULUM_DIRECT_FALLBACK_TIMEOUT_MS,
  buildOfficialCurriculumDiscoveryMessages,
  discoverOfficialCurriculumSubjects,
  getBuiltInOfficialCurriculumPreset,
  isLikelyStrictArabicSubjectName,
  parseDiscoveredSubjectsJson,
  validateDiscoveredSubjectsMatchSystem,
} from './curriculumDiscovery.ts';

test('parseDiscoveredSubjectsJson parses raw and fenced JSON arrays with strictArabic detection', () => {
  const fenced = [
    '```json',
    JSON.stringify([
      {
        displayName: 'اللغة العربية',
        nameAr: 'اللغة العربية',
        nameEn: 'Arabic Language',
        description: 'النحو والبلاغة والأدب',
        branches: ['النحو', 'البلاغة'],
        isStrictArabic: true,
      },
      {
        displayName: 'Physics',
        nameAr: 'الفيزياء',
        nameEn: 'Physics',
        description: 'Mechanics, waves, and electricity',
        branches: ['Mechanics', 'Waves'],
        isStrictArabic: false,
      },
    ]),
    '```',
  ].join('\n');

  const parsed = parseDiscoveredSubjectsJson(fenced);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].nameAr, 'اللغة العربية');
  assert.equal(parsed[0].isStrictArabic, true);
  assert.deepEqual(parsed[0].branches, ['النحو', 'البلاغة']);
  assert.equal(parsed[1].nameEn, 'Physics');
  assert.equal(parsed[1].isStrictArabic, false);
});

test('isLikelyStrictArabicSubjectName keeps pure Arabic humanities strict and foreign/STEM non-strict', () => {
  assert.equal(isLikelyStrictArabicSubjectName('اللغة العربية'), true);
  assert.equal(isLikelyStrictArabicSubjectName('التاريخ'), true);
  assert.equal(isLikelyStrictArabicSubjectName('الفلسفة والمنطق'), true);
  assert.equal(isLikelyStrictArabicSubjectName('التربية الدينية'), true);
  assert.equal(isLikelyStrictArabicSubjectName('English Language'), false);
  assert.equal(isLikelyStrictArabicSubjectName('Computer Science'), false);
  assert.equal(isLikelyStrictArabicSubjectName('Mathematics'), false);
});

test('buildOfficialCurriculumDiscoveryMessages instructs searching official ministry/exam board websites only', () => {
  const messages = buildOfficialCurriculumDiscoveryMessages({
    studySystem: 'Cambridge IGCSE',
    yearOfStudy: 'Grade 10',
  });
  assert.equal(messages.length, 2);
  assert.match(messages[0].content, /openrouter:web_search/);
  assert.match(messages[0].content, /official/i);
  assert.match(messages[1].content, /Cambridge IGCSE/);
  assert.match(messages[1].content, /Grade 10/);
});

test('validateDiscoveredSubjectsMatchSystem rejects tiny lists and mismatched Egyptian defaults for international systems', () => {
  const tiny = validateDiscoveredSubjectsMatchSystem(
    [
      {
        id: 'math',
        nameAr: 'Mathematics',
        nameEn: 'Mathematics',
        description: 'Core math',
        branches: [],
        isStrictArabic: false,
      },
    ],
    'Cambridge IGCSE'
  );
  assert.equal(tiny.ok, false);
  assert.equal(tiny.reason, 'too_few_subjects');

  const mismatched = validateDiscoveredSubjectsMatchSystem(
    [
      {
        id: 'arabic',
        nameAr: 'اللغة العربية',
        nameEn: 'اللغة العربية',
        description: 'منهج البكالوريا المصرية',
        branches: [],
        isStrictArabic: true,
      },
      {
        id: 'religion',
        nameAr: 'التربية الدينية',
        nameEn: 'التربية الدينية',
        description: 'التربية الدينية الإسلامية',
        branches: [],
        isStrictArabic: true,
      },
      {
        id: 'history',
        nameAr: 'التاريخ',
        nameEn: 'التاريخ',
        description: 'منهج البكالوريا المصرية',
        branches: [],
        isStrictArabic: true,
      },
      {
        id: 'science',
        nameAr: 'العلوم المتكاملة',
        nameEn: 'العلوم المتكاملة',
        description: 'العلوم المتكاملة',
        branches: [],
        isStrictArabic: false,
      },
    ],
    'Cambridge IGCSE / Pearson Edexcel GCSE'
  );
  assert.equal(mismatched.ok, false);
  assert.equal(mismatched.reason, 'system_mismatch');

  const validIgcse = validateDiscoveredSubjectsMatchSystem(
    [
      {
        id: 'math',
        nameAr: 'Mathematics',
        nameEn: 'Mathematics',
        description: 'IGCSE Extended Mathematics',
        branches: ['Algebra'],
        isStrictArabic: false,
      },
      {
        id: 'physics',
        nameAr: 'Physics',
        nameEn: 'Physics',
        description: 'Cambridge IGCSE Physics',
        branches: ['Mechanics'],
        isStrictArabic: false,
      },
      {
        id: 'english',
        nameAr: 'English as a Second Language',
        nameEn: 'English as a Second Language',
        description: 'Reading and writing',
        branches: [],
        isStrictArabic: false,
      },
    ],
    'Cambridge IGCSE'
  );
  assert.equal(validIgcse.ok, true);
});

test('discoverOfficialCurriculumSubjects sends single request with openrouter:web_search tool', async () => {
  let calls = 0;
  let capturedTools: unknown = undefined;

  const result = await discoverOfficialCurriculumSubjects({
    apiKey: 'test-key-123',
    studySystem: 'Egyptian Baccalaureate System',
    yearOfStudy: 'Grade 10',
    fetchFn: async (_url, init) => {
      calls += 1;
      const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      capturedTools = body.tools;
      return new Response(
        JSON.stringify({
          model: 'openrouter/free',
          choices: [
            {
              message: {
                content: JSON.stringify([
                  {
                    displayName: 'الرياضيات',
                    nameAr: 'الرياضيات',
                    nameEn: 'Mathematics',
                    description: 'الجبر والهندسة',
                    branches: ['الجبر'],
                    isStrictArabic: false,
                  },
                  {
                    displayName: 'اللغة العربية',
                    nameAr: 'اللغة العربية',
                    nameEn: 'Arabic Language',
                    description: 'النحو والبلاغة',
                    branches: ['النحو'],
                    isStrictArabic: true,
                  },
                  {
                    displayName: 'التاريخ',
                    nameAr: 'التاريخ',
                    nameEn: 'History',
                    description: 'تاريخ مصر والحضارات',
                    branches: ['مصر القديمة'],
                    isStrictArabic: true,
                  },
                ]),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  assert.equal(calls, 1);
  assert.deepEqual(capturedTools, [{ type: 'openrouter:web_search' }]);
  assert.equal(result.ok, true);
  assert.equal(result.fallbackUsed, false);
  assert.equal(result.source, 'web_search');
  assert.equal(result.subjects.length, 3);
  assert.equal(result.subjects[0].nameAr, 'الرياضيات');
});

test('CURRICULUM_DISCOVERY_TIMEOUT_MS is raised to 60s with a 25s direct fallback', () => {
  assert.equal(CURRICULUM_DISCOVERY_TIMEOUT_MS, 60_000);
  assert.equal(CURRICULUM_DIRECT_FALLBACK_TIMEOUT_MS, 25_000);
});

test('discoverOfficialCurriculumSubjects falls back immediately to Tier 2 direct call without tools on web search failure', async () => {
  const capturedCalls: Array<{ hasTools: boolean; tools: unknown }> = [];

  const result = await discoverOfficialCurriculumSubjects({
    apiKey: 'test-key-tier2',
    studySystem: 'IB',
    yearOfStudy: 'Grade 11',
    timeoutMs: 15,
    directTimeoutMs: 500,
    fetchFn: async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      capturedCalls.push({ hasTools: 'tools' in body, tools: body.tools });

      if (capturedCalls.length === 1) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }

      return new Response(
        JSON.stringify({
          model: 'openrouter/free',
          choices: [
            {
              message: {
                content: JSON.stringify([
                  { nameEn: 'Mathematics: Analysis & Approaches', nameAr: 'Mathematics: Analysis & Approaches', isStrictArabic: false },
                  { nameEn: 'Physics (Group 4)', nameAr: 'Physics (Group 4)', isStrictArabic: false },
                  { nameEn: 'Theory of Knowledge (TOK)', nameAr: 'Theory of Knowledge (TOK)', isStrictArabic: false },
                ]),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  assert.equal(capturedCalls.length, 2);
  assert.deepEqual(capturedCalls[0].tools, [{ type: 'openrouter:web_search' }]);
  assert.equal(capturedCalls[1].hasTools, false);
  assert.equal(result.ok, true);
  assert.equal(result.fallbackUsed, true);
  assert.equal(result.source, 'direct_ai');
  assert.equal(result.subjects.length, 3);
  assert.match(result.subjects[2].nameEn, /Theory of Knowledge/);
});

test('discoverOfficialCurriculumSubjects serves authentic IB preset when API key is missing or both OpenRouter calls fail', async () => {
  const missingKeyIb = await discoverOfficialCurriculumSubjects({
    apiKey: '',
    studySystem: 'IB',
    yearOfStudy: 'Grade 11',
  });
  assert.equal(missingKeyIb.ok, true);
  assert.equal(missingKeyIb.fallbackUsed, true);
  assert.equal(missingKeyIb.source, 'preset');
  assert.equal(missingKeyIb.reason, 'missing_api_key');
  assert.ok(missingKeyIb.subjects.length >= 6);
  assert.ok(missingKeyIb.subjects.some((s) => /Group 1|TOK|Theory of Knowledge/i.test(s.nameEn)));
  assert.ok(!missingKeyIb.subjects.some((s) => /العلوم المتكاملة|البكالوريا المصرية/i.test(s.nameAr)));

  const bothFailedIb = await discoverOfficialCurriculumSubjects({
    apiKey: 'k',
    studySystem: 'IB',
    yearOfStudy: 'Grade 12',
    fetchFn: async () => new Response('upstream error', { status: 502 }),
  });
  assert.equal(bothFailedIb.ok, true);
  assert.equal(bothFailedIb.fallbackUsed, true);
  assert.equal(bothFailedIb.source, 'preset');
  assert.equal(bothFailedIb.reason, 'http_502');
  assert.ok(bothFailedIb.subjects.some((s) => /Theory of Knowledge/i.test(s.nameEn)));

  const directPresets = [
    getBuiltInOfficialCurriculumPreset('Cambridge IGCSE', 'Grade 10'),
    getBuiltInOfficialCurriculumPreset('American Diploma (SAT/AP)', 'Grade 11'),
    getBuiltInOfficialCurriculumPreset('Saudi National Curriculum', 'Grade 10'),
    getBuiltInOfficialCurriculumPreset('UAE National Curriculum', 'Grade 10'),
    getBuiltInOfficialCurriculumPreset('Jordanian Curriculum', 'Grade 10'),
    getBuiltInOfficialCurriculumPreset('Egyptian Baccalaureate System', 'Grade 10'),
  ];
  for (const preset of directPresets) {
    assert.ok(preset.length >= 6);
  }
});

test('discoverOfficialCurriculumSubjects returns exact failure reasons for unknown custom systems without presets', async () => {
  const missingKey = await discoverOfficialCurriculumSubjects({
    apiKey: '',
    studySystem: 'Custom Martian Curriculum',
    yearOfStudy: 'Grade 11',
  });
  assert.equal(missingKey.ok, false);
  assert.equal(missingKey.fallbackUsed, true);
  assert.equal(missingKey.reason, 'missing_api_key');

  const httpFail = await discoverOfficialCurriculumSubjects({
    apiKey: 'k',
    studySystem: 'Custom Martian Curriculum',
    yearOfStudy: 'Grade 11',
    fetchFn: async () => new Response('upstream error', { status: 502 }),
  });
  assert.equal(httpFail.ok, false);
  assert.equal(httpFail.fallbackUsed, true);
  assert.equal(httpFail.reason, 'http_502');

  const invalidJson = await discoverOfficialCurriculumSubjects({
    apiKey: 'k',
    studySystem: 'Custom Martian Curriculum',
    yearOfStudy: 'Grade 11',
    fetchFn: async () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content: 'Not valid JSON at all' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(invalidJson.ok, false);
  assert.equal(invalidJson.fallbackUsed, true);
  assert.equal(invalidJson.reason, 'invalid_json');

  const timeoutFail = await discoverOfficialCurriculumSubjects({
    apiKey: 'k',
    studySystem: 'Custom Martian Curriculum',
    yearOfStudy: 'Grade 11',
    timeoutMs: 15,
    directTimeoutMs: 15,
    fetchFn: async (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }),
  });
  assert.equal(timeoutFail.ok, false);
  assert.equal(timeoutFail.fallbackUsed, true);
  assert.equal(timeoutFail.reason, 'timeout');
});

test('discoverOfficialCurriculumSubjects forwards preferredModel, extracts wrapped JSON objects, and surfaces error details', async () => {
  let capturedModel: unknown = undefined;
  const wrappedOk = await discoverOfficialCurriculumSubjects({
    apiKey: 'k',
    studySystem: 'Cambridge IGCSE',
    yearOfStudy: 'Grade 10',
    preferredModel: 'google/gemma-3-27b-it:free',
    fetchFn: async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      capturedModel = body.model;
      return new Response(
        JSON.stringify({
          model: 'google/gemma-3-27b-it:free',
          choices: [
            {
              message: {
                content:
                  'Here are the official subjects:\n```json\n' +
                  JSON.stringify({
                    curriculum: [
                      { nameEn: 'Mathematics', nameAr: 'Mathematics', isStrictArabic: false },
                      { nameEn: 'Physics', nameAr: 'Physics', isStrictArabic: false },
                      { nameEn: 'Chemistry', nameAr: 'Chemistry', isStrictArabic: false },
                    ],
                  }) +
                  '\n```\nGood luck!',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  assert.equal(capturedModel, 'google/gemma-3-27b-it:free');
  assert.equal(wrappedOk.ok, true);
  assert.equal(wrappedOk.subjects.length, 3);

  const httpWithDetail = await discoverOfficialCurriculumSubjects({
    apiKey: 'k',
    studySystem: 'Custom Martian Curriculum',
    yearOfStudy: 'Grade 10',
    fetchFn: async () =>
      new Response(
        JSON.stringify({ error: { message: 'Tools are not supported by this endpoint' } }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(httpWithDetail.ok, false);
  assert.equal(httpWithDetail.statusCode, 400);
  assert.match(httpWithDetail.error || '', /HTTP 400/);
  assert.match(httpWithDetail.error || '', /Tools are not supported/);

  const payloadError200 = await discoverOfficialCurriculumSubjects({
    apiKey: 'k',
    studySystem: 'Custom Martian Curriculum',
    yearOfStudy: 'Grade 10',
    fetchFn: async () =>
      new Response(
        JSON.stringify({ error: { message: 'Web search tool quota exceeded' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(payloadError200.ok, false);
  assert.equal(payloadError200.reason, 'openrouter_error');
  assert.match(payloadError200.error || '', /quota exceeded/);
});
