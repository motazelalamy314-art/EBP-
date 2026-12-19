import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOfficialCurriculumDiscoveryMessages,
  discoverOfficialCurriculumSubjects,
  isLikelyStrictArabicSubjectName,
  parseDiscoveredSubjectsJson,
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
  assert.equal(result.subjects.length, 1);
  assert.equal(result.subjects[0].nameAr, 'الرياضيات');
});

test('discoverOfficialCurriculumSubjects gracefully falls back on HTTP error, invalid JSON, missing key, and timeout', async () => {
  const missingKey = await discoverOfficialCurriculumSubjects({
    apiKey: '',
    studySystem: 'IB',
    yearOfStudy: 'Grade 11',
  });
  assert.equal(missingKey.ok, false);
  assert.equal(missingKey.fallbackUsed, true);
  assert.equal(missingKey.reason, 'missing_api_key');

  const httpFail = await discoverOfficialCurriculumSubjects({
    apiKey: 'k',
    studySystem: 'IB',
    yearOfStudy: 'Grade 11',
    fetchFn: async () => new Response('upstream error', { status: 502 }),
  });
  assert.equal(httpFail.ok, false);
  assert.equal(httpFail.fallbackUsed, true);
  assert.equal(httpFail.reason, 'http_502');

  const invalidJson = await discoverOfficialCurriculumSubjects({
    apiKey: 'k',
    studySystem: 'IB',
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
    studySystem: 'IB',
    yearOfStudy: 'Grade 11',
    timeoutMs: 15,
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
