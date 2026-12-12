import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BREAK_BLOCKED_STUDY_MESSAGE,
  BREAK_FINISHED_NOTICE,
  STUDY_LOCKED_PAGES,
  computePomodoroRemainingSeconds,
  isPomodoroBreakLockedState,
  isStudyLockedPage,
  isWebsiteCommandBlockedDuringBreak,
} from './pomodoroLock.ts';

test('STUDY_LOCKED_PAGES covers all 7 required study routes and excludes non-study pages', () => {
  const lockedRoutes = [
    'study-room',
    'teacher-chat',
    'snap-solve',
    'flashcards',
    'calculator',
    'sources',
    'notes',
  ] as const;

  for (const page of lockedRoutes) {
    assert.equal(isStudyLockedPage(page), true, `Expected ${page} to be locked during break`);
    assert.equal(STUDY_LOCKED_PAGES.has(page), true);
  }

  assert.equal(isStudyLockedPage('dashboard'), false);
  assert.equal(isStudyLockedPage('themes'), false);
  assert.equal(isStudyLockedPage('settings'), false);
  assert.equal(isStudyLockedPage('export-backup'), false);
});

test('isPomodoroBreakLockedState enforces strict lock whenever mode is break and remainingSeconds > 0', () => {
  const now = 1_700_000_000_000;

  assert.equal(
    isPomodoroBreakLockedState(
      {
        mode: 'break',
        isRunning: true,
        endTimestamp: now + 120_000,
        pausedRemainingSeconds: 300,
      },
      now
    ),
    true
  );

  // Even if paused with remaining seconds > 0 in break mode, study remains locked
  assert.equal(
    isPomodoroBreakLockedState(
      {
        mode: 'break',
        isRunning: false,
        endTimestamp: null,
        pausedRemainingSeconds: 180,
      },
      now
    ),
    true
  );

  // Once break timer reaches 0, lock releases
  assert.equal(
    computePomodoroRemainingSeconds(
      {
        mode: 'break',
        isRunning: true,
        endTimestamp: now - 500,
        pausedRemainingSeconds: 300,
      },
      now
    ),
    0
  );
  assert.equal(
    isPomodoroBreakLockedState(
      {
        mode: 'break',
        isRunning: true,
        endTimestamp: now - 500,
        pausedRemainingSeconds: 300,
      },
      now
    ),
    false
  );

  // Focus mode is never break-locked
  assert.equal(
    isPomodoroBreakLockedState(
      {
        mode: 'focus',
        isRunning: true,
        endTimestamp: now + 1_500_000,
        pausedRemainingSeconds: 1500,
      },
      now
    ),
    false
  );
});

test('isWebsiteCommandBlockedDuringBreak intercepts all study routes, subject launches, create_task, and pause_pomodoro', () => {
  assert.equal(
    isWebsiteCommandBlockedDuringBreak({ action: 'navigate', target: 'study-room' }),
    true
  );
  assert.equal(
    isWebsiteCommandBlockedDuringBreak({ action: 'open_tool', target: 'اتكلم مع المدرس' }),
    true
  );
  assert.equal(
    isWebsiteCommandBlockedDuringBreak({ action: 'navigate', target: 'snap-solve' }),
    true
  );
  assert.equal(
    isWebsiteCommandBlockedDuringBreak({ action: 'navigate', target: 'البطاقات التعليمية' }),
    true
  );
  assert.equal(
    isWebsiteCommandBlockedDuringBreak({ action: 'open_tool', target: 'حاسبة المذاكرة' }),
    true
  );
  assert.equal(
    isWebsiteCommandBlockedDuringBreak({ action: 'navigate', target: 'مصادر المنهج' }),
    true
  );
  assert.equal(
    isWebsiteCommandBlockedDuringBreak({ action: 'navigate', target: 'مكتبة الملخصات' }),
    true
  );
  assert.equal(
    isWebsiteCommandBlockedDuringBreak({ action: 'open_tool', target: 'رياضيات' }),
    true
  );
  assert.equal(
    isWebsiteCommandBlockedDuringBreak({ action: 'create_task', target: 'math', value: 'حل معادلات' }),
    true
  );
  assert.equal(
    isWebsiteCommandBlockedDuringBreak({ action: 'pause_pomodoro', target: 'pomodoro' }),
    true
  );

  // Switching back to focus or navigating to dashboard/themes is allowed
  assert.equal(
    isWebsiteCommandBlockedDuringBreak({ action: 'switch_pomodoro_mode', target: 'pomodoro', value: 'focus' }),
    false
  );
  assert.equal(
    isWebsiteCommandBlockedDuringBreak({ action: 'navigate', target: 'dashboard' }),
    false
  );
  assert.equal(
    isWebsiteCommandBlockedDuringBreak({ action: 'navigate', target: 'themes' }),
    false
  );

  // Verify exact user-facing Arabic messages
  assert.equal(
    BREAK_BLOCKED_STUDY_MESSAGE,
    '⛔ وقت الاستراحة الآن! لا يمكن فتح أدوات المذاكرة حتى ينتهي المؤقت أو تقوم بإنهاء الاستراحة.'
  );
  assert.equal(
    BREAK_FINISHED_NOTICE,
    '✅ انتهت الاستراحة! يمكنك الآن متابعة المذاكرة.'
  );
});
