import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  POMODORO_ANIMATION_EVENT,
  POMODORO_ANIMATION_STORAGE_KEY,
  readPomodoroAnimationPreference,
  type PomodoroAnimationType,
} from '../components/PomodoroAnimation';
import {
  BREAK_BLOCKED_STUDY_MESSAGE,
  BREAK_FINISHED_NOTICE,
  POMODORO_STATE_STORAGE_KEY,
  STUDY_LOCKED_PAGES,
  computePomodoroRemainingSeconds,
  isStudyLockedPage,
} from '../utils/pomodoroLock';

export type PomodoroMode = 'focus' | 'break';

export {
  BREAK_BLOCKED_STUDY_MESSAGE,
  BREAK_FINISHED_NOTICE,
  POMODORO_STATE_STORAGE_KEY,
  STUDY_LOCKED_PAGES,
  isStudyLockedPage,
};

export const STUDY_PAUSED_EVENT = 'meridian:study-paused';
export const STUDY_RESUMED_EVENT = 'meridian:study-resumed';

export interface PersistedPomodoroState {
  mode: PomodoroMode;
  isRunning: boolean;
  endTimestamp: number | null;
  pausedRemainingSeconds: number;
  totalSeconds: number;
  isBreakEnforcedOverlayOpen: boolean;
}

export interface PomodoroContextValue {
  mode: PomodoroMode;
  isRunning: boolean;
  endTimestamp: number | null;
  pausedRemainingSeconds: number;
  remainingSeconds: number;
  totalSeconds: number;
  remainingFraction: number;
  progressPercent: number;
  focusMinutes: number;
  breakMinutes: number;
  isBreakEnforcedOverlayOpen: boolean;
  isBreakActive: boolean;
  isStudyLocked: boolean;
  sessionNotice: string;
  breakBlockedNotice: string;
  breakCompletedNotice: string;
  pomodoroAnimation: PomodoroAnimationType;
  startTimer: () => void;
  pauseTimer: () => void;
  toggleTimer: () => void;
  resetTimer: () => void;
  switchMode: (
    nextMode: PomodoroMode,
    options?: { autoStart?: boolean; enforceOverlay?: boolean }
  ) => void;
  completeFocusNow: () => void;
  notifyBreakStudyBlocked: () => void;
  clearBreakBlockedNotice: () => void;
  clearBreakCompletedNotice: () => void;
  endBreakAndResumeFocus: () => void;
  skipBreakAndResumeFocus: () => void;
  clearSessionNotice: () => void;
}

const PomodoroContext = createContext<PomodoroContextValue | null>(null);

export function playGentlePomodoroChime(kind: 'break_start' | 'break_end' = 'break_start'): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes =
      kind === 'break_start'
        ? [523.25, 659.25, 783.99] // C5 -> E5 -> G5 warm chime
        : [659.25, 783.99, 1046.5]; // Gentle uplifting break-complete chime

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);

      const start = now + idx * 0.16;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.11, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.72);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.75);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 1600);
  } catch {
    // Web Audio API may be blocked until user interaction; fail silently
  }
}

function readInitialPomodoroState(
  focusSeconds: number,
  breakSeconds: number
): PersistedPomodoroState {
  const fallback: PersistedPomodoroState = {
    mode: 'focus',
    isRunning: false,
    endTimestamp: null,
    pausedRemainingSeconds: focusSeconds,
    totalSeconds: focusSeconds,
    isBreakEnforcedOverlayOpen: false,
  };

  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }

  try {
    const raw = window.localStorage.getItem(POMODORO_STATE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedPomodoroState>;
    const mode: PomodoroMode = parsed.mode === 'break' ? 'break' : 'focus';
    const defaultTotal = mode === 'focus' ? focusSeconds : breakSeconds;
    const totalSeconds =
      typeof parsed.totalSeconds === 'number' && parsed.totalSeconds > 0
        ? Math.round(parsed.totalSeconds)
        : defaultTotal;
    const isRunning = Boolean(parsed.isRunning);
    const endTimestamp =
      typeof parsed.endTimestamp === 'number' && Number.isFinite(parsed.endTimestamp)
        ? parsed.endTimestamp
        : null;
    const pausedRemainingSeconds =
      typeof parsed.pausedRemainingSeconds === 'number' && parsed.pausedRemainingSeconds >= 0
        ? Math.min(totalSeconds, Math.round(parsed.pausedRemainingSeconds))
        : totalSeconds;

    const activeRunning = isRunning && endTimestamp !== null;
    return {
      mode,
      isRunning: activeRunning,
      endTimestamp: activeRunning ? endTimestamp : null,
      pausedRemainingSeconds,
      totalSeconds,
      isBreakEnforcedOverlayOpen:
        mode === 'break' && (activeRunning || Boolean(parsed.isBreakEnforcedOverlayOpen)),
    };
  } catch {
    return fallback;
  }
}

function dispatchStudyPausedEvent(detail: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(STUDY_PAUSED_EVENT, { detail }));
}

function dispatchStudyResumedEvent(detail: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(STUDY_RESUMED_EVENT, { detail }));
}

interface PomodoroProviderProps {
  focusMinutes: number;
  breakMinutes: number;
  onLogPomodoroMinutes: (minutes: number) => void;
  children: React.ReactNode;
}

export const PomodoroProvider: React.FC<PomodoroProviderProps> = ({
  focusMinutes,
  breakMinutes,
  onLogPomodoroMinutes,
  children,
}) => {
  const safeFocusMinutes = Math.max(1, Math.round(focusMinutes || 25));
  const safeBreakMinutes = Math.max(1, Math.round(breakMinutes || 5));
  const focusSeconds = safeFocusMinutes * 60;
  const breakSeconds = safeBreakMinutes * 60;

  const [pomoState, setPomoState] = useState<PersistedPomodoroState>(() =>
    readInitialPomodoroState(focusSeconds, breakSeconds)
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [sessionNotice, setSessionNotice] = useState<string>('');
  const [breakBlockedNotice, setBreakBlockedNotice] = useState<string>('');
  const [breakCompletedNotice, setBreakCompletedNotice] = useState<string>('');
  const [pomodoroAnimation, setPomodoroAnimation] = useState<PomodoroAnimationType>(() =>
    readPomodoroAnimationPreference()
  );

  // Guard against double-firing completion for the same endTimestamp
  const handledExpiryTimestampRef = useRef<number | null>(null);
  const blockedNoticeTimerRef = useRef<number | null>(null);
  const completedNoticeTimerRef = useRef<number | null>(null);
  const onLogRef = useRef(onLogPomodoroMinutes);
  onLogRef.current = onLogPomodoroMinutes;

  useEffect(() => {
    return () => {
      if (blockedNoticeTimerRef.current !== null) {
        window.clearTimeout(blockedNoticeTimerRef.current);
      }
      if (completedNoticeTimerRef.current !== null) {
        window.clearTimeout(completedNoticeTimerRef.current);
      }
    };
  }, []);

  // Keep animation preference synced across ThemesPage & tabs
  useEffect(() => {
    const syncAnim = () => setPomodoroAnimation(readPomodoroAnimationPreference());
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === POMODORO_ANIMATION_STORAGE_KEY) {
        syncAnim();
      }
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener(POMODORO_ANIMATION_EVENT, syncAnim);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(POMODORO_ANIMATION_EVENT, syncAnim);
    };
  }, []);

  // Persist timestamp-based Pomodoro state to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(POMODORO_STATE_STORAGE_KEY, JSON.stringify(pomoState));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [pomoState]);

  // Sync configured durations when user changes settings while idle at full duration
  const prevDurationsRef = useRef({ focusSeconds, breakSeconds });
  useEffect(() => {
    const prev = prevDurationsRef.current;
    if (prev.focusSeconds !== focusSeconds || prev.breakSeconds !== breakSeconds) {
      prevDurationsRef.current = { focusSeconds, breakSeconds };
      setPomoState((curr) => {
        if (curr.isRunning) return curr;
        const nextTotal = curr.mode === 'focus' ? focusSeconds : breakSeconds;
        return {
          ...curr,
          totalSeconds: nextTotal,
          pausedRemainingSeconds: nextTotal,
        };
      });
    }
  }, [focusSeconds, breakSeconds]);

  const showBreakCompletedNotice = useCallback(() => {
    setBreakCompletedNotice(BREAK_FINISHED_NOTICE);
    if (completedNoticeTimerRef.current !== null) {
      window.clearTimeout(completedNoticeTimerRef.current);
    }
    completedNoticeTimerRef.current = window.setTimeout(() => {
      setBreakCompletedNotice('');
      completedNoticeTimerRef.current = null;
    }, 7000);
  }, []);

  // Trigger transition when a running countdown reaches 00:00
  const triggerPhaseCompletion = useCallback(
    (completedState: PersistedPomodoroState) => {
      const stamp = completedState.endTimestamp ?? Date.now();
      if (handledExpiryTimestampRef.current === stamp) return;
      handledExpiryTimestampRef.current = stamp;

      if (completedState.mode === 'focus') {
        const loggedMins = Math.max(1, Math.round(completedState.totalSeconds / 60));
        onLogRef.current(loggedMins);
        playGentlePomodoroChime('break_start');

        const nextEnd = Date.now() + breakSeconds * 1000;
        setBreakCompletedNotice('');
        setBreakBlockedNotice('');
        setPomoState({
          mode: 'break',
          isRunning: true,
          endTimestamp: nextEnd,
          pausedRemainingSeconds: breakSeconds,
          totalSeconds: breakSeconds,
          isBreakEnforcedOverlayOpen: true,
        });
        setNowMs(Date.now());
        setSessionNotice(
          `أحسنت! انتهت جلسة التركيز (${loggedMins} دقيقة) وتم تسجيلها، وبدأت الاستراحة (${safeBreakMinutes} دقائق) تلقائياً.`
        );

        dispatchStudyPausedEvent({
          reason: 'pomodoro_focus_ended',
          loggedMinutes: loggedMins,
          breakMinutes: safeBreakMinutes,
        });
      } else {
        playGentlePomodoroChime('break_end');
        setBreakBlockedNotice('');
        setPomoState({
          mode: 'focus',
          isRunning: false,
          endTimestamp: null,
          pausedRemainingSeconds: focusSeconds,
          totalSeconds: focusSeconds,
          isBreakEnforcedOverlayOpen: false,
        });
        setNowMs(Date.now());
        setSessionNotice(BREAK_FINISHED_NOTICE);
        showBreakCompletedNotice();

        dispatchStudyResumedEvent({ reason: 'pomodoro_break_ended' });
      }
    },
    [breakSeconds, focusSeconds, safeBreakMinutes, showBreakCompletedNotice]
  );

  // High-accuracy timestamp tick (resilient against browser tab throttling & page switches)
  useEffect(() => {
    if (!pomoState.isRunning || pomoState.endTimestamp === null) {
      return;
    }

    const checkTick = () => {
      const currentNow = Date.now();
      setNowMs(currentNow);
      if (pomoState.endTimestamp !== null && currentNow >= pomoState.endTimestamp) {
        triggerPhaseCompletion(pomoState);
      }
    };

    checkTick();
    const intervalId = window.setInterval(checkTick, 250);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkTick();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [pomoState, triggerPhaseCompletion]);

  const startTimer = useCallback(() => {
    setSessionNotice('');
    setBreakCompletedNotice('');
    let startedBreak = false;
    setPomoState((curr) => {
      if (curr.isRunning && curr.endTimestamp !== null) {
        if (curr.mode === 'break' && !curr.isBreakEnforcedOverlayOpen) {
          startedBreak = true;
          return { ...curr, isBreakEnforcedOverlayOpen: true };
        }
        return curr;
      }
      const baseRemaining =
        curr.pausedRemainingSeconds > 0
          ? curr.pausedRemainingSeconds
          : curr.mode === 'focus'
            ? focusSeconds
            : breakSeconds;
      const nextEnd = Date.now() + baseRemaining * 1000;
      handledExpiryTimestampRef.current = null;
      if (curr.mode === 'break') {
        startedBreak = true;
      }
      return {
        ...curr,
        isRunning: true,
        endTimestamp: nextEnd,
        pausedRemainingSeconds: baseRemaining,
        isBreakEnforcedOverlayOpen:
          curr.mode === 'break' ? true : curr.isBreakEnforcedOverlayOpen,
      };
    });
    setNowMs(Date.now());
    if (startedBreak) {
      dispatchStudyPausedEvent({ reason: 'pomodoro_break_started' });
    }
  }, [breakSeconds, focusSeconds]);

  const pauseTimer = useCallback(() => {
    const currentNow = Date.now();
    setPomoState((curr) => {
      // Never pause an enforced break lock countdown; user must wait or explicitly end break
      if (curr.mode === 'break' && curr.isBreakEnforcedOverlayOpen) {
        return curr;
      }
      if (!curr.isRunning) return curr;
      const rem = computePomodoroRemainingSeconds(curr, currentNow);
      return {
        ...curr,
        isRunning: false,
        endTimestamp: null,
        pausedRemainingSeconds: rem,
      };
    });
    setNowMs(currentNow);
  }, []);

  const toggleTimer = useCallback(() => {
    if (pomoState.isRunning) {
      pauseTimer();
    } else {
      startTimer();
    }
  }, [pomoState.isRunning, pauseTimer, startTimer]);

  const resetTimer = useCallback(() => {
    setPomoState((curr) => {
      const nextTotal = curr.mode === 'focus' ? focusSeconds : breakSeconds;
      if (curr.mode === 'break' && curr.isBreakEnforcedOverlayOpen) {
        const nextEnd = Date.now() + nextTotal * 1000;
        handledExpiryTimestampRef.current = null;
        return {
          ...curr,
          isRunning: true,
          endTimestamp: nextEnd,
          pausedRemainingSeconds: nextTotal,
          totalSeconds: nextTotal,
          isBreakEnforcedOverlayOpen: true,
        };
      }
      return {
        ...curr,
        isRunning: false,
        endTimestamp: null,
        pausedRemainingSeconds: nextTotal,
        totalSeconds: nextTotal,
        isBreakEnforcedOverlayOpen: false,
      };
    });
    setNowMs(Date.now());
  }, [breakSeconds, focusSeconds]);

  const switchMode = useCallback(
    (
      nextMode: PomodoroMode,
      options?: { autoStart?: boolean; enforceOverlay?: boolean }
    ) => {
      const nextTotal = nextMode === 'focus' ? focusSeconds : breakSeconds;
      const shouldStart = Boolean(options?.autoStart);
      const shouldLockOverlay =
        nextMode === 'break' && (shouldStart || Boolean(options?.enforceOverlay));
      const nextEnd = shouldStart ? Date.now() + nextTotal * 1000 : null;
      handledExpiryTimestampRef.current = null;

      if (nextMode === 'focus') {
        setBreakBlockedNotice('');
      } else {
        setBreakCompletedNotice('');
      }

      setPomoState({
        mode: nextMode,
        isRunning: shouldStart,
        endTimestamp: nextEnd,
        pausedRemainingSeconds: nextTotal,
        totalSeconds: nextTotal,
        isBreakEnforcedOverlayOpen: shouldLockOverlay,
      });
      setNowMs(Date.now());

      if (nextMode === 'break') {
        dispatchStudyPausedEvent({ reason: 'switched_to_break' });
      } else {
        dispatchStudyResumedEvent({ reason: 'switched_to_focus' });
      }
    },
    [breakSeconds, focusSeconds]
  );

  const completeFocusNow = useCallback(() => {
    const currentNow = Date.now();
    const currentRemaining = computePomodoroRemainingSeconds(pomoState, currentNow);
    const elapsedSeconds = Math.max(0, pomoState.totalSeconds - currentRemaining);
    const loggedMinutes =
      elapsedSeconds >= 60 ? Math.round(elapsedSeconds / 60) : safeFocusMinutes;

    onLogRef.current(loggedMinutes);
    playGentlePomodoroChime('break_start');

    const nextEnd = currentNow + breakSeconds * 1000;
    handledExpiryTimestampRef.current = null;
    setBreakCompletedNotice('');
    setBreakBlockedNotice('');
    setPomoState({
      mode: 'break',
      isRunning: true,
      endTimestamp: nextEnd,
      pausedRemainingSeconds: breakSeconds,
      totalSeconds: breakSeconds,
      isBreakEnforcedOverlayOpen: true,
    });
    setNowMs(currentNow);
    setSessionNotice(
      `تم حفظ جلسة تركيز (${loggedMinutes} دقيقة) في إحصائياتك، وبدأت الاستراحة الآن.`
    );

    dispatchStudyPausedEvent({
      reason: 'pomodoro_focus_ended',
      loggedMinutes,
      breakMinutes: safeBreakMinutes,
    });
  }, [breakSeconds, pomoState, safeBreakMinutes, safeFocusMinutes]);

  const notifyBreakStudyBlocked = useCallback(() => {
    setBreakBlockedNotice(BREAK_BLOCKED_STUDY_MESSAGE);
    if (blockedNoticeTimerRef.current !== null) {
      window.clearTimeout(blockedNoticeTimerRef.current);
    }
    blockedNoticeTimerRef.current = window.setTimeout(() => {
      setBreakBlockedNotice('');
      blockedNoticeTimerRef.current = null;
    }, 6000);

    // Ensure full-screen break lock screen is open and counting down while in break mode
    setPomoState((curr) => {
      if (curr.mode !== 'break') return curr;
      const baseRemaining =
        curr.isRunning && curr.endTimestamp !== null
          ? computePomodoroRemainingSeconds(curr, Date.now())
          : curr.pausedRemainingSeconds > 0
            ? curr.pausedRemainingSeconds
            : breakSeconds;
      if (baseRemaining <= 0) return curr;
      const nextEnd =
        curr.isRunning && curr.endTimestamp !== null
          ? curr.endTimestamp
          : Date.now() + baseRemaining * 1000;
      return {
        ...curr,
        isRunning: true,
        endTimestamp: nextEnd,
        pausedRemainingSeconds: baseRemaining,
        isBreakEnforcedOverlayOpen: true,
      };
    });
    setNowMs(Date.now());
  }, [breakSeconds]);

  const clearBreakBlockedNotice = useCallback(() => {
    setBreakBlockedNotice('');
    if (blockedNoticeTimerRef.current !== null) {
      window.clearTimeout(blockedNoticeTimerRef.current);
      blockedNoticeTimerRef.current = null;
    }
  }, []);

  const clearBreakCompletedNotice = useCallback(() => {
    setBreakCompletedNotice('');
    if (completedNoticeTimerRef.current !== null) {
      window.clearTimeout(completedNoticeTimerRef.current);
      completedNoticeTimerRef.current = null;
    }
  }, []);

  const endBreakAndResumeFocus = useCallback(() => {
    handledExpiryTimestampRef.current = null;
    setBreakBlockedNotice('');
    setBreakCompletedNotice('');
    if (blockedNoticeTimerRef.current !== null) {
      window.clearTimeout(blockedNoticeTimerRef.current);
      blockedNoticeTimerRef.current = null;
    }
    setPomoState({
      mode: 'focus',
      isRunning: false,
      endTimestamp: null,
      pausedRemainingSeconds: focusSeconds,
      totalSeconds: focusSeconds,
      isBreakEnforcedOverlayOpen: false,
    });
    setNowMs(Date.now());
    setSessionNotice('تم إنهاء الاستراحة وإعادة ضبط مؤقت التركيز. يمكنك استكمال المذاكرة الآن!');

    dispatchStudyResumedEvent({ reason: 'pomodoro_break_ended_early' });
  }, [focusSeconds]);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice('');
  }, []);

  const remainingSeconds = computePomodoroRemainingSeconds(pomoState, nowMs);
  const safeTotal = Math.max(1, pomoState.totalSeconds);
  const remainingFraction = Math.max(0, Math.min(1, remainingSeconds / safeTotal));
  const progressPercent = Math.round(((safeTotal - remainingSeconds) / safeTotal) * 100);
  const isBreakActive = pomoState.mode === 'break' && remainingSeconds > 0;
  const isStudyLocked = isBreakActive;

  const value = useMemo<PomodoroContextValue>(
    () => ({
      mode: pomoState.mode,
      isRunning: pomoState.isRunning,
      endTimestamp: pomoState.endTimestamp,
      pausedRemainingSeconds: pomoState.pausedRemainingSeconds,
      remainingSeconds,
      totalSeconds: safeTotal,
      remainingFraction,
      progressPercent,
      focusMinutes: safeFocusMinutes,
      breakMinutes: safeBreakMinutes,
      isBreakEnforcedOverlayOpen: pomoState.isBreakEnforcedOverlayOpen,
      isBreakActive,
      isStudyLocked,
      sessionNotice,
      breakBlockedNotice,
      breakCompletedNotice,
      pomodoroAnimation,
      startTimer,
      pauseTimer,
      toggleTimer,
      resetTimer,
      switchMode,
      completeFocusNow,
      notifyBreakStudyBlocked,
      clearBreakBlockedNotice,
      clearBreakCompletedNotice,
      endBreakAndResumeFocus,
      skipBreakAndResumeFocus: endBreakAndResumeFocus,
      clearSessionNotice,
    }),
    [
      pomoState.mode,
      pomoState.isRunning,
      pomoState.endTimestamp,
      pomoState.pausedRemainingSeconds,
      pomoState.isBreakEnforcedOverlayOpen,
      remainingSeconds,
      safeTotal,
      remainingFraction,
      progressPercent,
      safeFocusMinutes,
      safeBreakMinutes,
      isBreakActive,
      isStudyLocked,
      sessionNotice,
      breakBlockedNotice,
      breakCompletedNotice,
      pomodoroAnimation,
      startTimer,
      pauseTimer,
      toggleTimer,
      resetTimer,
      switchMode,
      completeFocusNow,
      notifyBreakStudyBlocked,
      clearBreakBlockedNotice,
      clearBreakCompletedNotice,
      endBreakAndResumeFocus,
      clearSessionNotice,
    ]
  );

  return <PomodoroContext.Provider value={value}>{children}</PomodoroContext.Provider>;
};

export function usePomodoro(): PomodoroContextValue {
  const ctx = useContext(PomodoroContext);
  if (!ctx) {
    throw new Error('usePomodoro must be used within a PomodoroProvider');
  }
  return ctx;
}
