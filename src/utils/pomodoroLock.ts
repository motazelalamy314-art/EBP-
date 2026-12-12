import type { PageId } from '../types/study.ts';
import {
  resolvePageFromTarget,
  resolveSubjectFromText,
  type WebsiteControlCommand,
} from './websiteControl.ts';

export const POMODORO_STATE_STORAGE_KEY = 'meridian_pomodoro_state';

export const STUDY_LOCKED_PAGES: ReadonlySet<PageId> = new Set<PageId>([
  'study-room',
  'teacher-chat',
  'snap-solve',
  'flashcards',
  'calculator',
  'sources',
  'notes',
]);

export const BREAK_BLOCKED_STUDY_MESSAGE =
  '⛔ وقت الاستراحة الآن! لا يمكن فتح أدوات المذاكرة حتى ينتهي المؤقت أو تقوم بإنهاء الاستراحة.';

export const BREAK_FINISHED_NOTICE =
  '✅ انتهت الاستراحة! يمكنك الآن متابعة المذاكرة.';

export interface PomodoroLockStateSnapshot {
  mode?: string;
  isRunning?: boolean;
  endTimestamp?: number | null;
  pausedRemainingSeconds?: number;
}

export function isStudyLockedPage(page: PageId): boolean {
  return STUDY_LOCKED_PAGES.has(page);
}

export function computePomodoroRemainingSeconds(
  snapshot: PomodoroLockStateSnapshot | null | undefined,
  nowMs: number = Date.now()
): number {
  if (!snapshot) return 0;
  if (
    snapshot.isRunning &&
    typeof snapshot.endTimestamp === 'number' &&
    Number.isFinite(snapshot.endTimestamp)
  ) {
    return Math.max(0, Math.ceil((snapshot.endTimestamp - nowMs) / 1000));
  }
  if (
    typeof snapshot.pausedRemainingSeconds === 'number' &&
    Number.isFinite(snapshot.pausedRemainingSeconds)
  ) {
    return Math.max(0, Math.round(snapshot.pausedRemainingSeconds));
  }
  return 0;
}

export function isPomodoroBreakLockedState(
  snapshot: PomodoroLockStateSnapshot | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!snapshot || snapshot.mode !== 'break') return false;
  return computePomodoroRemainingSeconds(snapshot, nowMs) > 0;
}

export function isPomodoroBreakLockedInStorage(nowMs: number = Date.now()): boolean {
  if (typeof window === 'undefined' || !window.localStorage) {
    return false;
  }
  try {
    const raw = window.localStorage.getItem(POMODORO_STATE_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as PomodoroLockStateSnapshot;
    return isPomodoroBreakLockedState(parsed, nowMs);
  } catch {
    return false;
  }
}

export function assertStudyAllowedDuringPomodoro(): void {
  if (isPomodoroBreakLockedInStorage()) {
    throw new Error(BREAK_BLOCKED_STUDY_MESSAGE);
  }
}

export function isWebsiteCommandBlockedDuringBreak(
  cmd: WebsiteControlCommand
): boolean {
  if (!cmd) return false;

  if (cmd.action === 'create_task') {
    return true;
  }

  if (cmd.action === 'pause_pomodoro') {
    return true;
  }

  if (cmd.action === 'navigate' || cmd.action === 'open_tool') {
    const targetPage = resolvePageFromTarget(cmd.target);
    if (targetPage) {
      return isStudyLockedPage(targetPage);
    }
    const fallbackSubject = resolveSubjectFromText(cmd.target);
    return Boolean(fallbackSubject);
  }

  return false;
}
