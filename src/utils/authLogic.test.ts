import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTH_SESSION_STORAGE_KEY,
  AUTH_USERS_STORAGE_KEY,
  USER_STATE_STORAGE_PREFIX,
  buildStudentNamePersonalizationRule,
  generatePasswordSalt,
  getUserStateStorageKey,
  hashPasswordWithSalt,
  mapDiscoveredSubjectsToSubjectData,
  validateSignUpInput,
  verifyPasswordWithSalt,
} from './authLogic.ts';
import {
  STORAGE_KEY,
  buildModeSystemPrompt,
  buildTeacherChatSystemPrompt,
} from './studyLogic.ts';
import { buildSnapSolveSystemPrompt } from './snapSolveLogic.ts';

test('auth and per-user storage keys stay completely isolated from legacy STORAGE_KEY', () => {
  assert.notEqual(AUTH_USERS_STORAGE_KEY, STORAGE_KEY);
  assert.notEqual(AUTH_SESSION_STORAGE_KEY, STORAGE_KEY);
  const userKey = getUserStateStorageKey('user_abc-123');
  assert.equal(userKey, `${USER_STATE_STORAGE_PREFIX}user_abc-123`);
  assert.notEqual(userKey, STORAGE_KEY);
  assert.equal(getUserStateStorageKey('../weird/id!'), `${USER_STATE_STORAGE_PREFIX}weirdid`);
});

test('password hashing uses salt and verifies accurately without plaintext comparison', async () => {
  const saltA = generatePasswordSalt();
  const saltB = generatePasswordSalt();
  assert.notEqual(saltA, saltB);

  const hashA = await hashPasswordWithSalt('secret123', saltA);
  const hashB = await hashPasswordWithSalt('secret123', saltB);
  assert.notEqual(hashA, 'secret123');
  assert.notEqual(hashA, hashB);
  assert.equal(await verifyPasswordWithSalt('secret123', saltA, hashA), true);
  assert.equal(await verifyPasswordWithSalt('wrong123', saltA, hashA), false);
});

test('validateSignUpInput enforces required fields and custom study system when other is selected', () => {
  const okRes = validateSignUpInput({
    name: 'يوسف أحمد',
    yearOfBirth: '2010',
    studySystem: 'eg_baccalaureate',
    yearOfStudy: 'grade_10',
    password: 'password123',
  });
  assert.equal(okRes.ok, true);

  const missingCustom = validateSignUpInput({
    name: 'يوسف أحمد',
    yearOfBirth: '2010',
    studySystem: 'other',
    customStudySystem: '   ',
    yearOfStudy: 'grade_10',
    password: 'password123',
  });
  assert.equal(missingCustom.ok, false);

  const shortPass = validateSignUpInput({
    name: 'يوسف أحمد',
    yearOfBirth: '2010',
    studySystem: 'ig_gcse',
    yearOfStudy: 'grade_10',
    password: '123',
  });
  assert.equal(shortPass.ok, false);
});

test('buildStudentNamePersonalizationRule returns empty for guest and strips Latin in strict Arabic mode', () => {
  assert.equal(buildStudentNamePersonalizationRule(undefined, false), '');
  assert.equal(buildStudentNamePersonalizationRule('', true), '');

  const normalRule = buildStudentNamePersonalizationRule('أحمد علي', false);
  assert.match(normalRule, /أحمد/);
  assert.match(normalRule, /من حين لآخر/);

  const strictRuleMixed = buildStudentNamePersonalizationRule('Ahmedعلي', true);
  assert.match(strictRuleMixed, /علي/);
  assert.doesNotMatch(strictRuleMixed, /[A-Za-z]/);

  const strictRuleLatinOnly = buildStudentNamePersonalizationRule('Omar', true);
  assert.equal(strictRuleLatinOnly, '');
});

test('Study Room, Teacher Chat, and SnapSolve prompts include studentName only when authenticated', () => {
  const studyWithUser = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: 'معلم ودود',
    subjectNameAr: 'العلوم المتكاملة',
    subjectId: 'science',
    englishTrack: 'O-Level',
    activeSources: [],
    studentName: 'سارة محمد',
  });
  assert.match(studyWithUser, /سارة/);

  const studyGuest = buildModeSystemPrompt({
    modeId: 'detailed',
    basePersona: 'معلم ودود',
    subjectNameAr: 'العلوم المتكاملة',
    subjectId: 'science',
    englishTrack: 'O-Level',
    activeSources: [],
  });
  assert.doesNotMatch(studyGuest, /ملاحظة تواصل شخصي دافئ/);

  const teacherWithUser = buildTeacherChatSystemPrompt({
    basePersona: 'معلم ودود',
    subjectId: 'arabic',
    subjectNameAr: 'اللغة العربية',
    englishTrack: 'O-Level',
    activeSources: [],
    studentName: 'كريم حسن',
  });
  assert.match(teacherWithUser, /كريم/);
  assert.match(teacherWithUser, /بدون أي كلمات إنجليزية/);

  const snapWithUser = buildSnapSolveSystemPrompt({
    basePersona: 'معلم ودود',
    subjectId: 'math',
    subjectNameAr: 'Mathematics',
    languageSchoolMode: true,
    solveMode: 'steps',
    questionScope: 'single',
    activeSources: [],
    userQuestion: '2x + 4 = 10',
    studentName: 'منى خالد',
  });
  assert.match(snapWithUser.systemInstruction, /منى/);

  const snapGuest = buildSnapSolveSystemPrompt({
    basePersona: 'معلم ودود',
    subjectId: 'math',
    subjectNameAr: 'Mathematics',
    languageSchoolMode: true,
    solveMode: 'steps',
    questionScope: 'single',
    activeSources: [],
    userQuestion: '2x + 4 = 10',
  });
  assert.doesNotMatch(snapGuest.systemInstruction, /ملاحظة تواصل شخصي دافئ/);
});

test('mapDiscoveredSubjectsToSubjectData preserves branches and isStrictArabic flag', () => {
  const mapped = mapDiscoveredSubjectsToSubjectData([
    {
      id: 'arabic',
      nameAr: 'اللغة العربية',
      nameEn: 'Arabic',
      description: 'النحو والبلاغة',
      branches: ['النحو', 'الأدب'],
      isStrictArabic: true,
    },
  ]);
  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].id, 'arabic');
  assert.equal(mapped[0].isStrictArabic, true);
  assert.equal(mapped[0].branches.length, 2);
});
