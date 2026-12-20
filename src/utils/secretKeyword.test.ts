import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SECRET_KEYWORDS_STORAGE_PREFIX,
  extractSecretKeyword,
  getSecretKeywordStorageKey,
  upsertSecretKeywordEntry,
  type SecretKeywordEntry,
} from './secretKeyword.ts';
import { STORAGE_KEY, buildModeSystemPrompt } from './studyLogic.ts';

test('getSecretKeywordStorageKey isolates per-user and guest storage from legacy STORAGE_KEY', () => {
  const guestKey = getSecretKeywordStorageKey('bacc_ai_study_hub_state_v1');
  const userKey = getSecretKeywordStorageKey('meridian_user_state_v1_u123');
  assert.ok(guestKey.startsWith(SECRET_KEYWORDS_STORAGE_PREFIX));
  assert.ok(userKey.startsWith(SECRET_KEYWORDS_STORAGE_PREFIX));
  assert.notEqual(guestKey, userKey);
  assert.notEqual(guestKey, STORAGE_KEY);
  assert.notEqual(userKey, STORAGE_KEY);
});

test('extractSecretKeyword pulls ONLY the catchy phrase from heading, blockquote, or inline formats', () => {
  const headingDoc = `
## كلمة السر
> **الضغط العالي يطرد الهوا للواطي زي الزحليقة، والرطوبة بتزيد لما الدفا يعلى!**

## 1. الشرح الفيزيائي العميق
هنا باقي شرح الدرس الطويل جداً الذي لا يجب حفظه تلقائياً...
`;
  assert.equal(
    extractSecretKeyword(headingDoc),
    'الضغط العالي يطرد الهوا للواطي زي الزحليقة، والرطوبة بتزيد لما الدفا يعلى!'
  );

  const inlineDoc = `أهلاً بيك!
**كلمة السر:** الفاعل مرفوع دايماً، والمفعول منصوب على طول.
---
باقي الشرح هنا...`;
  assert.equal(
    extractSecretKeyword(inlineDoc),
    'الفاعل مرفوع دايماً، والمفعول منصوب على طول.'
  );

  const strictCleaned = extractSecretKeyword(
    '## كلمة السر\nالحضارة المصرية (Civilization) هي هبة النيل والعمل.',
    { strictArabic: true }
  );
  assert.equal(strictCleaned, 'الحضارة المصرية هي هبة النيل والعمل');
  assert.doesNotMatch(strictCleaned || '', /[A-Za-z]/);

  assert.equal(extractSecretKeyword('## الشرح\nدرس بدون أي قسم خاص.'), null);
});

test('upsertSecretKeywordEntry deduplicates by subject, branch, and lesson and updates existing phrase', () => {
  const initial: SecretKeywordEntry[] = [];
  const first = upsertSecretKeywordEntry(initial, {
    subjectId: 'science',
    subjectNameAr: 'العلوم المتكاملة',
    branchTitle: 'Unit 2',
    lessonTitle: 'Lesson 3: Weather & Climate',
    phrase: 'الضغط يمشي من العالي للواطي',
    nowIso: '2026-12-20T10:00:00.000Z',
  });
  assert.equal(first.updated, false);
  assert.equal(first.nextEntries.length, 1);

  const second = upsertSecretKeywordEntry(first.nextEntries, {
    subjectId: 'science',
    subjectNameAr: 'العلوم المتكاملة',
    branchTitle: 'Unit 2',
    lessonTitle: 'Lesson 3: Weather & Climate',
    phrase: 'الهوا بيجري من الضغط العالي للمنخفض، والدفا بيشيل بخار أكتر',
    nowIso: '2026-12-20T11:00:00.000Z',
  });
  assert.equal(second.updated, true);
  assert.equal(second.nextEntries.length, 1);
  assert.equal(
    second.nextEntries[0].phrase,
    'الهوا بيجري من الضغط العالي للمنخفض، والدفا بيشيل بخار أكتر'
  );
  assert.equal(second.nextEntries[0].createdAt, '2026-12-20T10:00:00.000Z');
  assert.equal(second.nextEntries[0].updatedAt, '2026-12-20T11:00:00.000Z');
});

test('buildModeSystemPrompt for "بالتفصيل" requires "كلمة السر" and preserves strict Arabic-only + student name rules', () => {
  const strictPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: 'معلم ودود',
    subjectNameAr: 'التاريخ',
    subjectId: 'history',
    englishTrack: 'O-Level',
    activeSources: [],
    lessonTitle: 'حضارة مصر القديمة',
    studentName: 'عمر خالد',
  });
  assert.match(strictPrompt, /## كلمة السر/);
  assert.match(strictPrompt, /عمر/);
  assert.match(strictPrompt, /بدون أي كلمات إنجليزية/);

  const stemPrompt = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: 'معلم ودود',
    subjectNameAr: 'Integrated Science',
    subjectId: 'science',
    englishTrack: 'O-Level',
    activeSources: [],
    lessonTitle: 'Atmospheric Pressure',
  });
  assert.match(stemPrompt, /## كلمة السر/);
  assert.doesNotMatch(stemPrompt, /ملاحظة تواصل شخصي دافئ/);
});
