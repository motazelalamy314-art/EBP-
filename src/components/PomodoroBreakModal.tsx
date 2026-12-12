import React, { useEffect } from 'react';
import { Coffee, Lock, Pause, Play, SkipForward, Timer } from 'lucide-react';
import type { PageId } from '../types/study';
import { formatSecondsToClock } from '../utils/studyLogic';
import { isStudyLockedPage, usePomodoro } from '../context/PomodoroContext';
import { PomodoroAnimation } from './PomodoroAnimation';

interface PomodoroBreakModalProps {
  activePage: PageId;
}

export const PomodoroBreakModal: React.FC<PomodoroBreakModalProps> = ({ activePage }) => {
  const {
    mode,
    isRunning,
    remainingSeconds,
    remainingFraction,
    progressPercent,
    isBreakEnforcedOverlayOpen,
    breakBlockedNotice,
    pomodoroAnimation,
    startTimer,
    endBreakAndResumeFocus,
  } = usePomodoro();

  const isOnLockedStudyRoute = isStudyLockedPage(activePage);
  const shouldShowBreakLock =
    mode === 'break' &&
    remainingSeconds > 0 &&
    (isBreakEnforcedOverlayOpen || isRunning || isOnLockedStudyRoute);

  // If the student lands on or reloads a study route while in break mode with a paused timer,
  // auto-resume the countdown so the break timer ticks down naturally toward 00:00.
  useEffect(() => {
    if (shouldShowBreakLock && !isRunning) {
      startTimer();
    }
  }, [shouldShowBreakLock, isRunning, startTimer]);

  // Lock background scroll & block Escape/Space/Enter shortcuts behind the overlay
  useEffect(() => {
    if (!shouldShowBreakLock) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // Allow activating the single explicit "إنهاء الاستراحة والعودة للمذاكرة" button when focused
      const activeEl = document.activeElement as HTMLElement | null;
      const insideModal = Boolean(activeEl?.closest?.('[data-testid="pomodoro-break-modal"]'));
      if (!insideModal) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [shouldShowBreakLock]);

  if (!shouldShowBreakLock) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pomodoro-break-modal-title"
      data-testid="pomodoro-break-modal"
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 animate-fade-in"
    >
      <div className="relative w-full max-w-lg rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-700/70 shadow-2xl p-6 sm:p-8 text-center space-y-5">
        {/* Quiet top kicker (zero-pill discipline) */}
        <div className="flex items-center justify-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>وقت الاستراحة الذكية</span>
          <span aria-hidden="true">·</span>
          <span>تم قفل أدوات المذاكرة حتى انتهاء الاستراحة</span>
        </div>

        <div className="space-y-1.5">
          <h2
            id="pomodoro-break-modal-title"
            className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight text-balance"
          >
            حان وقت الاستراحة والاسترخاء
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-md mx-auto">
            أرح عينيك وذهنك الآن بعيداً عن المذاكرة. ستفتح جميع أقسام الموقع تلقائياً فور انتهاء المؤقت.
          </p>
        </div>

        {/* In-App Blocked Study Navigation / Action Banner */}
        {breakBlockedNotice && (
          <div
            role="alert"
            data-testid="pomodoro-break-blocked-toast"
            className="px-4 py-3 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-xs sm:text-sm font-bold text-amber-800 dark:text-amber-200 leading-relaxed"
          >
            {breakBlockedNotice}
          </div>
        )}

        {/* Live Break Countdown + Progress */}
        <div className="space-y-3">
          <div
            dir="ltr"
            data-testid="pomodoro-break-modal-clock"
            className="text-5xl sm:text-6xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white"
          >
            {formatSecondsToClock(remainingSeconds)}
          </div>
          <div className="w-full max-w-xs mx-auto h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* Selected Pomodoro Animation in Break/Relax Mode */}
        {pomodoroAnimation !== 'none' && (
          <div className="my-2 flex items-center justify-center w-full h-36 rounded-2xl bg-slate-50/90 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 px-3 overflow-hidden">
            <PomodoroAnimation
              type={pomodoroAnimation}
              progress={remainingFraction}
              isRunning={isRunning}
              mode="break"
            />
          </div>
        )}

        {/* Single Explicit Action Button (No Minimize Option) */}
        <div className="pt-1">
          <button
            type="button"
            onClick={endBreakAndResumeFocus}
            data-testid="pomodoro-end-break-btn"
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-bold bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 whitespace-nowrap"
          >
            <SkipForward className="w-4 h-4 shrink-0" />
            <span>إنهاء الاستراحة والعودة للمذاكرة</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface PomodoroFloatingMiniTimerProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  variant: 'desktop' | 'mobile';
}

export const PomodoroFloatingMiniTimer: React.FC<PomodoroFloatingMiniTimerProps> = ({
  activePage,
  onNavigate,
  variant,
}) => {
  const {
    mode,
    isRunning,
    remainingSeconds,
    totalSeconds,
    isBreakEnforcedOverlayOpen,
    toggleTimer,
  } = usePomodoro();

  const isBreakLockedHere =
    mode === 'break' &&
    remainingSeconds > 0 &&
    (isBreakEnforcedOverlayOpen || isRunning || isStudyLockedPage(activePage));

  const isTimerActive = isRunning || remainingSeconds < totalSeconds || mode === 'break';
  if (activePage === 'dashboard' || !isTimerActive || isBreakLockedHere) {
    return null;
  }

  const isBreak = mode === 'break';

  if (variant === 'mobile') {
    return (
      <div
        data-testid="pomodoro-mini-timer-mobile"
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold shrink-0 ${
          isBreak
            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
            : 'bg-indigo-600/10 border-indigo-500/35 text-indigo-600 dark:text-indigo-400'
        }`}
      >
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="inline-flex items-center gap-1 whitespace-nowrap"
          title="الذهاب لمؤقت البومودورو في لوحة التحكم"
        >
          {isBreak ? <Coffee className="w-3.5 h-3.5" /> : <Timer className="w-3.5 h-3.5" />}
          <span dir="ltr" className="font-mono tabular-nums">
            {formatSecondsToClock(remainingSeconds)}
          </span>
        </button>
        <button
          type="button"
          onClick={toggleTimer}
          aria-label={isRunning ? 'إيقاف مؤقت للبومودورو' : 'استكمال البومودورو'}
          className="p-0.5 rounded-md hover:bg-black/10 dark:hover:bg-white/10"
        >
          {isRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="pomodoro-mini-timer-desktop"
      className="hidden md:flex sticky top-3 z-30 justify-end pointer-events-none -mb-10"
    >
      <div
        className={`pointer-events-auto inline-flex items-center gap-2.5 px-3.5 py-2 rounded-2xl backdrop-blur-md shadow-lg border transition-colors ${
          isBreak
            ? 'bg-white/92 dark:bg-slate-900/92 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
            : 'bg-white/92 dark:bg-slate-900/92 border-indigo-500/40 text-slate-900 dark:text-white'
        }`}
      >
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          title="العودة لبطاقة مؤقت البومودورو في لوحة التحكم"
          className="inline-flex items-center gap-2 text-xs font-bold whitespace-nowrap hover:opacity-85 transition-opacity"
        >
          {isBreak ? (
            <Coffee className="w-4 h-4 text-emerald-500 shrink-0" />
          ) : (
            <Timer className="w-4 h-4 text-indigo-500 shrink-0" />
          )}
          <span className="text-slate-600 dark:text-slate-300 font-semibold">
            {isBreak ? 'استراحة' : 'تركيز'}
          </span>
          <span
            dir="ltr"
            className="font-mono tabular-nums text-sm font-extrabold text-slate-900 dark:text-white"
          >
            {formatSecondsToClock(remainingSeconds)}
          </span>
        </button>

        <span className="w-px h-4 bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

        <button
          type="button"
          onClick={toggleTimer}
          aria-label={isRunning ? 'إيقاف مؤقت للبومودورو' : 'استكمال البومودورو'}
          className={`p-1.5 rounded-lg transition-colors ${
            isBreak
              ? 'bg-emerald-600 text-white hover:bg-emerald-500'
              : 'bg-indigo-600 text-white hover:bg-indigo-500'
          }`}
        >
          {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
};
