import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_USER_EVENTS,
  USER_EVENTS_STORAGE_KEY,
  clearUserEvents,
  formatUserEventsForPrompt,
  getUserEvents,
  recordUserEvent,
  type StorageLike,
} from './eventTracker.ts';
import {
  describeWebsiteCommandEgyptian,
  extractWebsiteCommandsFromText,
  parseRawToolCallsArray,
  resolvePageFromTarget,
  resolveStudyModeFromText,
  resolveSubjectFromText,
} from './websiteControl.ts';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => (store.has(key) ? store.get(key)! : null),
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

test('eventTracker records up to last 10 events in sessionStorage key bacc_user_events and formats prompt log', () => {
  const storage = createMemoryStorage();

  for (let i = 1; i <= 14; i += 1) {
    recordUserEvent(
      {
        type: i % 3 === 0 ? 'lesson_open' : i % 2 === 0 ? 'button_click' : 'page_view',
        label: `حدث رقم ${i}`,
        page: i % 2 === 0 ? 'study-room' : 'dashboard',
      },
      storage
    );
  }

  const saved = getUserEvents(storage);
  assert.equal(saved.length, MAX_USER_EVENTS);
  assert.equal(saved[0].label, 'حدث رقم 5');
  assert.equal(saved[9].label, 'حدث رقم 14');
  assert.ok(storage.store.has(USER_EVENTS_STORAGE_KEY));

  const promptBlock = formatUserEventsForPrompt(saved);
  assert.ok(promptBlock.includes('سجل آخر تحركات الطالب داخل المنصة'));
  assert.ok(promptBlock.includes('حدث رقم 14'));
  assert.equal(promptBlock.includes('حدث رقم 4'), false);

  clearUserEvents(storage);
  assert.equal(getUserEvents(storage).length, 0);
});

test('websiteControl resolvers map Arabic and English targets cleanly', () => {
  assert.equal(resolvePageFromTarget('calculator'), 'calculator');
  assert.equal(resolvePageFromTarget('حاسبة المذاكرة'), 'calculator');
  assert.equal(resolvePageFromTarget('/scheduler'), 'scheduler');
  assert.equal(resolvePageFromTarget('smart scheduler'), 'scheduler');
  assert.equal(resolvePageFromTarget('الجدول الذكي'), 'scheduler');
  assert.equal(resolvePageFromTarget('study-room'), 'study-room');
  assert.equal(resolvePageFromTarget('study room'), 'study-room');
  assert.equal(resolvePageFromTarget('sources'), 'sources');
  assert.equal(resolvePageFromTarget('sources hub'), 'sources');
  assert.equal(resolvePageFromTarget('notes library'), 'notes');

  assert.equal(resolveSubjectFromText('الرياضيات'), 'math');
  assert.equal(resolveSubjectFromText('Integrated Science'), 'science');
  assert.equal(resolveStudyModeFromText('ملخص سريع'), 'quick_review');
  assert.equal(resolveStudyModeFromText('بنك أسئلة'), 'question_bank');
  assert.equal(resolveStudyModeFromText('امتحان على الدرس'), 'exam');
  assert.equal(resolveStudyModeFromText('امتحان شامل على الوحدة'), 'comprehensive_exam');

  const desc = describeWebsiteCommandEgyptian({
    action: 'open_tool',
    target: 'calculator',
  });
  assert.ok(desc.includes('حاسبة المذاكرة'));
});

test('extractWebsiteCommandsFromText detects and strips bracketed, fenced, XML, and inline JSON tool calls', () => {
  const bracketed = extractWebsiteCommandsFromText(
    'تمام يا بطل! فتحتلك الجدول الذكي دلوقتي.\n[control_website(action="navigate", target="scheduler")]'
  );
  assert.deepEqual(bracketed.commands, [{ action: 'navigate', target: 'scheduler' }]);
  assert.equal(bracketed.cleanText, 'تمام يا بطل! فتحتلك الجدول الذكي دلوقتي.');

  const inlineJson = extractWebsiteCommandsFromText(
    'حاضر، هفتحلك غرفة المذاكرة على النحو {"action":"navigate","target":"study-room","value":"النحو"} عشان نبدأ فوراً.'
  );
  assert.deepEqual(inlineJson.commands, [
    { action: 'navigate', target: 'study-room', value: 'النحو' },
  ]);
  assert.equal(inlineJson.cleanText.includes('{'), false);
  assert.ok(inlineJson.cleanText.includes('عشان نبدأ فوراً.'));

  const fencedJson = extractWebsiteCommandsFromText(
    'أكيد! خلينا نروح لمصادر المنهج.\n```json\n{"action":"navigate","target":"sources"}\n```'
  );
  assert.deepEqual(fencedJson.commands, [{ action: 'navigate', target: 'sources' }]);
  assert.equal(fencedJson.cleanText, 'أكيد! خلينا نروح لمصادر المنهج.');

  const xmlWrapped = extractWebsiteCommandsFromText(
    '<tool_call>{"name":"control_website","arguments":{"action":"open_tool","target":"calculator"}}</tool_call>\nفتحتلك الحاسبة يا بطل!'
  );
  assert.deepEqual(xmlWrapped.commands, [{ action: 'open_tool', target: 'calculator' }]);
  assert.equal(xmlWrapped.cleanText, 'فتحتلك الحاسبة يا بطل!');

  const inlineBackticked = extractWebsiteCommandsFromText(
    'ثانية واحدة `[control_website(action="navigate", target="notes")]` فتحتلك الملخصات.'
  );
  assert.deepEqual(inlineBackticked.commands, [{ action: 'navigate', target: 'notes' }]);
  assert.equal(inlineBackticked.cleanText.includes('`'), false);
  assert.equal(inlineBackticked.cleanText.includes('control_website'), false);
});

test('parseRawToolCallsArray parses OpenAI/OpenRouter message.tool_calls payloads cleanly', () => {
  const parsed = parseRawToolCallsArray([
    {
      id: 'call_123',
      type: 'function',
      function: {
        name: 'control_website',
        arguments: '{"action":"navigate","target":"scheduler"}',
      },
    },
    {
      id: 'call_other',
      type: 'function',
      function: {
        name: 'ignored_tool',
        arguments: '{"action":"navigate","target":"settings"}',
      },
    },
  ]);

  assert.deepEqual(parsed, [{ action: 'navigate', target: 'scheduler' }]);
});

test('formatUserEventsForPrompt with arabicOnly=true emits zero Latin characters', () => {
  const storage = createMemoryStorage();
  recordUserEvent(
    {
      type: 'page_view',
      label: 'فتح صفحة الجدول الذكي (scheduler)',
      detail: 'تخطيط التاريخ',
      page: 'scheduler',
    },
    storage
  );
  recordUserEvent(
    {
      type: 'lesson_open',
      label: 'نشأة الفلسفة',
      detail: 'الفلسفة والمنطق',
      page: 'study-room',
    },
    storage
  );

  const events = getUserEvents(storage);
  const arabicOnlyLog = formatUserEventsForPrompt(events, undefined, true);
  assert.ok(arabicOnlyLog.includes('الجدول الذكي'));
  assert.ok(arabicOnlyLog.includes('غرفة المذاكرة'));
  assert.ok(arabicOnlyLog.includes('نشأة الفلسفة'));
  assert.equal(/[A-Za-z]/.test(arabicOnlyLog), false);
});

