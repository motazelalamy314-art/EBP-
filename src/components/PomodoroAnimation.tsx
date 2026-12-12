import React, { useEffect, useId, useRef, useState } from 'react';

export type PomodoroAnimationType =
  | 'none'
  | 'coffee'
  | 'cat'
  | 'workout'
  | 'motorcycle'
  | 'cabin_fireplace'
  | 'family_picnic';

export const POMODORO_ANIMATION_STORAGE_KEY = 'meridian_pomodoro_animation';
export const POMODORO_ANIMATION_EVENT = 'meridian:pomodoro-animation-change';

export interface PomodoroAnimationOptionMeta {
  id: PomodoroAnimationType;
  labelAr: string;
  subtitleEn: string;
  descriptionAr: string;
  /** Most expressive default mode for live preview cards in ThemesPage */
  previewDefaultMode: 'focus' | 'break';
}

export const POMODORO_ANIMATION_OPTIONS: PomodoroAnimationOptionMeta[] = [
  {
    id: 'none',
    labelAr: 'بدون حركة (افتراضي)',
    subtitleEn: 'Minimal Timer',
    descriptionAr: 'مؤقت هادئ وبسيط بدون أي رسوم متحركة للحفاظ على أقل تشتيت ممكن.',
    previewDefaultMode: 'focus',
  },
  {
    id: 'coffee',
    labelAr: 'كوب القهوة (Coffee Cup)',
    subtitleEn: 'Coffee Cup',
    descriptionAr: 'كوب قهوة دافئ بسطح متموج وبخار متصاعد يتناقص مستواه بدقة مع مرور وقت الجلسة.',
    previewDefaultMode: 'focus',
  },
  {
    id: 'cat',
    labelAr: 'قطة تلعب بالكرة (Playful Cat)',
    subtitleEn: 'Playful Cat',
    descriptionAr: 'قطة لطيفة بمفاصل سلسة تداعب كرة الخيط أثناء التركيز وتغفو بهدوء عند الإيقاف أو الراحة.',
    previewDefaultMode: 'focus',
  },
  {
    id: 'workout',
    labelAr: 'تمرين رياضي (Workout / Training)',
    subtitleEn: 'Workout',
    descriptionAr: 'رياضي يؤدي تمارين إيقاعية متناسقة أثناء التركيز ويستريح بهدوء خلال فترة الاستراحة.',
    previewDefaultMode: 'focus',
  },
  {
    id: 'motorcycle',
    labelAr: 'رحلة الدراجة النارية (Motorcycle Ride)',
    subtitleEn: 'Motorcycle Ride',
    descriptionAr: 'في الراحة ينطلق الراكب بدراجته وسط طريق طبيعي، وعند التركيز يعود للمنزل ويدخل بهدوء لتذاكر بلا تشتيت.',
    previewDefaultMode: 'break',
  },
  {
    id: 'cabin_fireplace',
    labelAr: 'كوخ المدفأة والحياكة (Cozy Cabin & Knitting)',
    subtitleEn: 'Cozy Cabin & Knitting',
    descriptionAr: 'غرفة دافئة وهادئة فارغة أثناء التركيز، وفي الراحة تشتعل المدفأة وتجلس شخصية تحيك وشاحاً بهدوء.',
    previewDefaultMode: 'break',
  },
  {
    id: 'family_picnic',
    labelAr: 'نزهة العائلة في الحديقة (Family Garden Picnic)',
    subtitleEn: 'Family Garden Picnic',
    descriptionAr: 'حديقة مشمسة وهادئة فارغة وقت التركيز، ومع بدء الراحة تجتمع عائلة من 5 أفراد للاستمتاع بنزهة مبهجة.',
    previewDefaultMode: 'break',
  },
];

export function isValidPomodoroAnimation(value: unknown): value is PomodoroAnimationType {
  return (
    value === 'none' ||
    value === 'coffee' ||
    value === 'cat' ||
    value === 'workout' ||
    value === 'motorcycle' ||
    value === 'cabin_fireplace' ||
    value === 'family_picnic'
  );
}

export function readPomodoroAnimationPreference(): PomodoroAnimationType {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'none';
    const raw = window.localStorage.getItem(POMODORO_ANIMATION_STORAGE_KEY);
    return isValidPomodoroAnimation(raw) ? raw : 'none';
  } catch {
    return 'none';
  }
}

export function savePomodoroAnimationPreference(next: PomodoroAnimationType): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(POMODORO_ANIMATION_STORAGE_KEY, next);
    window.dispatchEvent(
      new CustomEvent<PomodoroAnimationType>(POMODORO_ANIMATION_EVENT, { detail: next })
    );
  } catch {
    // Ignore storage write errors in restricted browsing modes
  }
}

export interface PomodoroAnimationProps {
  type: PomodoroAnimationType;
  /** Remaining time fraction in [0, 1] (remainingSeconds / totalSeconds). */
  progress: number;
  isRunning: boolean;
  mode: 'focus' | 'break';
  size?: 'default' | 'preview';
}

export const PomodoroAnimation: React.FC<PomodoroAnimationProps> = ({
  type,
  progress,
  isRunning,
  mode,
  size = 'default',
}) => {
  const uid = useId().replace(/:/g, '');
  const clampedProgress = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;

  // Track Focus <-> Break transitions for one-shot story choreography (e.g., motorcycle parking & walking inside)
  const prevModeRef = useRef<'focus' | 'break'>(mode);
  const [motoArriving, setMotoArriving] = useState<boolean>(false);
  const [cabinEntering, setCabinEntering] = useState<boolean>(false);

  useEffect(() => {
    const prevMode = prevModeRef.current;
    prevModeRef.current = mode;

    let timer: number | undefined;
    if (type === 'motorcycle' && prevMode === 'break' && mode === 'focus') {
      setMotoArriving(true);
      timer = window.setTimeout(() => setMotoArriving(false), 3250);
    } else if (mode === 'break') {
      setMotoArriving(false);
    }

    let cabinTimer: number | undefined;
    if (type === 'cabin_fireplace' && prevMode === 'focus' && mode === 'break') {
      setCabinEntering(true);
      cabinTimer = window.setTimeout(() => setCabinEntering(false), 1250);
    } else if (mode === 'focus') {
      setCabinEntering(false);
    }

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      if (cabinTimer !== undefined) window.clearTimeout(cabinTimer);
    };
  }, [mode, type]);

  if (type === 'none') {
    return null;
  }

  const sizeClass =
    size === 'preview' ? 'w-full h-24 max-w-[230px]' : 'w-full h-32 sm:h-36 max-w-[320px]';
  const accentColor = mode === 'break' ? '#10b981' : 'var(--color-accent)';
  const pauseRootClass = isRunning ? 'pomo-running' : 'pomo-is-paused';

  /* ============================================================================
     1. COFFEE CUP — Articulated wave surface, real-time draining, curling steam
     ============================================================================ */
  if (type === 'coffee') {
    const maxFillHeight = 56;
    const fillHeight = maxFillHeight * clampedProgress;
    const liquidTopY = 114 - fillHeight;
    const showSteam = clampedProgress > 0.04;
    const clipId = `pomo-cup-clip-${uid}`;
    const coffeeGradId = `pomo-coffee-grad-${uid}`;
    const teaGradId = `pomo-tea-grad-${uid}`;

    return (
      <div
        className={`flex items-center justify-center w-full h-full select-none ${pauseRootClass}`}
        aria-hidden="true"
        data-testid="pomodoro-animation-coffee"
        data-running={String(isRunning)}
        data-mode={mode}
      >
        <svg
          viewBox="0 0 320 145"
          className={`${sizeClass} overflow-visible`}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <clipPath id={clipId}>
              <path d="M122 52 H194 V92 C194 106 182 114 168 114 H148 C134 114 122 106 122 92 Z" />
            </clipPath>
            <linearGradient id={coffeeGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#c87f41" stopOpacity="0.96" />
              <stop offset="52%" stopColor="#7c3f18" stopOpacity="0.98" />
              <stop offset="100%" stopColor="#431904" stopOpacity="1" />
            </linearGradient>
            <linearGradient id={teaGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#34d399" stopOpacity="0.94" />
              <stop offset="100%" stopColor="#047857" stopOpacity="0.98" />
            </linearGradient>
          </defs>

          {/* Minimal desk horizon & ambient glow */}
          <line
            x1="58"
            y1="125"
            x2="262"
            y2="125"
            stroke="var(--color-border)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <ellipse
            cx="158"
            cy="124"
            rx="56"
            ry="6.5"
            fill={accentColor}
            fillOpacity="0.16"
            className="pomo-mode-transition"
          />

          {/* Curling multi-strand steam wisps */}
          <g
            className="pomo-mode-transition"
            style={{ opacity: showSteam ? 1 : 0 }}
          >
            <path
              d="M140 42 C134 34, 145 26, 139 16"
              stroke={accentColor}
              strokeWidth="2.4"
              strokeLinecap="round"
              data-pomo-anim="true"
              className="pomo-steam-1 pomo-mode-transition"
            />
            <path
              d="M158 39 C152 30, 164 21, 157 10"
              stroke={accentColor}
              strokeWidth="2.8"
              strokeLinecap="round"
              data-pomo-anim="true"
              className="pomo-steam-2 pomo-mode-transition"
            />
            <path
              d="M176 42 C170 34, 181 26, 175 16"
              stroke={accentColor}
              strokeWidth="2.4"
              strokeLinecap="round"
              data-pomo-anim="true"
              className="pomo-steam-3 pomo-mode-transition"
            />
          </g>

          {/* Curved mug handle */}
          <path
            d="M196 63 H207 C217 63 223 70 223 80 C223 90 217 97 207 97 H196"
            stroke="var(--color-text-primary)"
            strokeOpacity="0.85"
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Ceramic mug interior */}
          <path
            d="M120 50 H196 V92 C196 108 183 116 168 116 H148 C133 116 120 108 120 92 Z"
            fill="var(--color-bg-surface)"
          />

          {/* Clipped liquid surface with dual animated wave layers */}
          <g clipPath={`url(#${clipId})`}>
            <g
              className="pomo-mode-transition"
              style={{
                transform: `translate3d(0px, ${liquidTopY}px, 0)`,
              }}
            >
              {/* Coffee layer (Focus) */}
              <g
                className="pomo-mode-transition"
                style={{ opacity: mode === 'focus' ? 1 : 0 }}
              >
                <rect x="116" y="1" width="84" height="72" fill={`url(#${coffeeGradId})`} />
                <path
                  d="M116 2 Q124 -3 132 2 T148 2 T164 2 T180 2 T196 2 T212 2 T228 2 L228 10 L116 10 Z"
                  fill="#f3c99b"
                  fillOpacity="0.58"
                  data-pomo-anim="true"
                  className="pomo-wave-a"
                />
                <path
                  d="M116 3 Q124 7 132 3 T148 3 T164 3 T180 3 T196 3 T212 3 T228 3 L228 10 L116 10 Z"
                  fill="#a45c27"
                  fillOpacity="0.55"
                  data-pomo-anim="true"
                  className="pomo-wave-b"
                />
              </g>

              {/* Herbal tea layer (Break) */}
              <g
                className="pomo-mode-transition"
                style={{ opacity: mode === 'break' ? 1 : 0 }}
              >
                <rect x="116" y="1" width="84" height="72" fill={`url(#${teaGradId})`} />
                <path
                  d="M116 2 Q124 -3 132 2 T148 2 T164 2 T180 2 T196 2 T212 2 T228 2 L228 10 L116 10 Z"
                  fill="#a7f3d0"
                  fillOpacity="0.65"
                  data-pomo-anim="true"
                  className="pomo-wave-a"
                />
              </g>
            </g>
          </g>

          {/* Mug outer outline */}
          <path
            d="M120 50 H196 V92 C196 108 183 116 168 116 H148 C133 116 120 108 120 92 Z"
            stroke="var(--color-text-primary)"
            strokeOpacity="0.86"
            strokeWidth="3.2"
            strokeLinejoin="round"
          />

          {/* Theme-reactive rim band */}
          <line
            x1="120"
            y1="50"
            x2="196"
            y2="50"
            stroke={accentColor}
            strokeWidth="3.8"
            strokeLinecap="round"
            className="pomo-mode-transition"
          />

          {/* Soft vertical glass highlight */}
          <path
            d="M130 62 V91 C130 97 134 102 140 106"
            stroke="#ffffff"
            strokeOpacity="0.24"
            strokeWidth="2.5"
            strokeLinecap="round"
          />

          {/* Minimalist saucer */}
          <path
            d="M104 122 H212"
            stroke={accentColor}
            strokeWidth="3.4"
            strokeLinecap="round"
            className="pomo-mode-transition"
          />
          <path
            d="M122 128 H194"
            stroke="var(--color-text-secondary)"
            strokeOpacity="0.45"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>
    );
  }

  /* ============================================================================
     2. PLAYFUL CAT — Articulated tail, ear twitch, batting paw & rolling yarn
     ============================================================================ */
  if (type === 'cat') {
    const isPlayMode = mode === 'focus';

    return (
      <div
        className={`flex items-center justify-center w-full h-full select-none ${pauseRootClass}`}
        aria-hidden="true"
        data-testid="pomodoro-animation-cat"
        data-running={String(isRunning)}
        data-mode={mode}
      >
        <svg
          viewBox="0 0 320 145"
          className={`${sizeClass} overflow-visible`}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Ground line & subtle shadow */}
          <line
            x1="44"
            y1="124"
            x2="276"
            y2="124"
            stroke="var(--color-border)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <ellipse
            cx="126"
            cy="124"
            rx="42"
            ry="4.8"
            fill={accentColor}
            fillOpacity="0.16"
            className="pomo-mode-transition"
          />

          {/* Articulated wagging tail */}
          <path
            d="M98 106 C76 105, 68 85, 79 70 C84 63, 90 64, 91 69"
            stroke="var(--color-text-primary)"
            strokeOpacity="0.88"
            strokeWidth="6"
            strokeLinecap="round"
            data-pomo-anim="true"
            className={isPlayMode ? 'pomo-cat-tail' : ''}
          />

          {/* Cat torso & head */}
          <g data-pomo-anim="true" className={!isPlayMode ? 'pomo-gentle-breathe' : ''}>
            {/* Seated body */}
            <path
              d="M96 121 C94 94, 104 77, 124 77 C144 77, 154 91, 153 121 Z"
              fill="var(--color-bg-surface)"
              stroke="var(--color-text-primary)"
              strokeOpacity="0.88"
              strokeWidth="3.1"
              strokeLinejoin="round"
            />

            {/* Theme collar + bell */}
            <path
              d="M108 80 Q126 87 142 80"
              stroke={accentColor}
              strokeWidth="3.5"
              strokeLinecap="round"
              className="pomo-mode-transition"
            />
            <circle cx="126" cy="86" r="3" fill={accentColor} className="pomo-mode-transition" />

            {/* Articulated head group */}
            <g data-pomo-anim="true" className={isPlayMode ? 'pomo-cat-head' : ''}>
              {/* Left ear */}
              <path
                d="M106 55 L101 35 L118 47 Z"
                fill="var(--color-bg-surface)"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.88"
                strokeWidth="2.8"
                strokeLinejoin="round"
              />
              <path d="M107 50 L104 41 L114 47 Z" fill={accentColor} fillOpacity="0.68" />

              {/* Twitching right ear */}
              <g data-pomo-anim="true" className={isPlayMode ? 'pomo-cat-ear' : ''}>
                <path
                  d="M132 47 L149 35 L145 55 Z"
                  fill="var(--color-bg-surface)"
                  stroke="var(--color-text-primary)"
                  strokeOpacity="0.88"
                  strokeWidth="2.8"
                  strokeLinejoin="round"
                />
                <path d="M136 47 L145 41 L143 50 Z" fill={accentColor} fillOpacity="0.68" />
              </g>

              {/* Head */}
              <ellipse
                cx="126"
                cy="61"
                rx="22"
                ry="18.5"
                fill="var(--color-bg-surface)"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.88"
                strokeWidth="3.1"
              />

              {/* Alert eyes (Focus) cross-fading smoothly with closed peaceful eyes (Break) */}
              <g className="pomo-mode-transition" style={{ opacity: isPlayMode ? 1 : 0 }}>
                <circle cx="118" cy="59" r="2.8" fill="var(--color-text-primary)" />
                <circle cx="135" cy="59" r="2.8" fill="var(--color-text-primary)" />
                <circle cx="119" cy="58" r="0.9" fill="var(--color-bg-surface)" />
                <circle cx="136" cy="58" r="0.9" fill="var(--color-bg-surface)" />
              </g>
              <g className="pomo-mode-transition" style={{ opacity: isPlayMode ? 0 : 1 }}>
                <path
                  d="M113 60 Q118 64 123 60"
                  stroke="var(--color-text-primary)"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                />
                <path
                  d="M130 60 Q135 64 140 60"
                  stroke="var(--color-text-primary)"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                />
              </g>

              {/* Nose & whiskers */}
              <path d="M124 65 H129 L126.5 68 Z" fill={accentColor} />
              <path
                d="M122.5 69.5 Q126.5 72.5 130.5 69.5"
                stroke="var(--color-text-secondary)"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
              <g stroke="var(--color-text-secondary)" strokeOpacity="0.72" strokeWidth="1.5" strokeLinecap="round">
                <line x1="97" y1="61" x2="108" y2="62" />
                <line x1="98" y1="66" x2="108" y2="65.5" />
                <line x1="144" y1="62" x2="155" y2="61" />
                <line x1="144" y1="65.5" x2="154" y2="66" />
              </g>
            </g>

            {/* Front planted paw */}
            <ellipse
              cx="113"
              cy="120"
              rx="8.5"
              ry="4.5"
              fill="var(--color-bg-surface)"
              stroke="var(--color-text-primary)"
              strokeOpacity="0.88"
              strokeWidth="2.6"
            />

            {/* Batting paw (smoothly tucks down in Break mode) */}
            <g
              className="pomo-mode-transition"
              style={{
                transform: isPlayMode
                  ? 'translate3d(0px, 0px, 0)'
                  : 'translate3d(-8px, 10px, 0) rotate(22deg)',
                transformOrigin: '144px 100px',
              }}
            >
              <g data-pomo-anim="true" className={isPlayMode ? 'pomo-cat-paw' : ''}>
                <path
                  d="M142 98 Q154 101 163 106"
                  stroke="var(--color-text-primary)"
                  strokeOpacity="0.88"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                <circle
                  cx="164"
                  cy="106"
                  r="4.5"
                  fill="var(--color-bg-surface)"
                  stroke="var(--color-text-primary)"
                  strokeOpacity="0.88"
                  strokeWidth="2.5"
                />
              </g>
            </g>
          </g>

          {/* Calm floating Zzz during Break */}
          <g
            fill={accentColor}
            fontFamily="IBM Plex Mono, monospace"
            fontWeight="700"
            className="pomo-mode-transition"
            style={{ opacity: isPlayMode ? 0 : 1 }}
          >
            <text x="150" y="42" fontSize="12" data-pomo-anim="true" className="pomo-zzz-1">
              z
            </text>
            <text x="162" y="31" fontSize="14" data-pomo-anim="true" className="pomo-zzz-2">
              Z
            </text>
          </g>

          {/* Trailing yarn ribbon */}
          <path
            d="M164 122 Q180 116 196 121 T228 119 T256 122"
            stroke={accentColor}
            strokeOpacity="0.52"
            strokeWidth="2.2"
            strokeLinecap="round"
            className="pomo-mode-transition"
          />

          {/* Articulated rolling & spinning yarn ball */}
          <g
            data-pomo-anim="true"
            className={isPlayMode ? 'pomo-yarn-travel' : 'pomo-mode-transition'}
          >
            <g data-pomo-anim="true" className={isPlayMode ? 'pomo-yarn-spin' : ''}>
              <circle
                cx="192"
                cy="109"
                r="13"
                fill={accentColor}
                stroke="var(--color-text-primary)"
                strokeOpacity="0.25"
                strokeWidth="1.6"
                className="pomo-mode-transition"
              />
              <path
                d="M183 102 C190 105, 197 111, 202 116"
                stroke="var(--color-accent-contrast)"
                strokeOpacity="0.76"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <path
                d="M181 112 C188 108, 196 103, 202 103"
                stroke="var(--color-accent-contrast)"
                strokeOpacity="0.76"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <path
                d="M187 120 C191 114, 195 105, 193 97"
                stroke="var(--color-accent-contrast)"
                strokeOpacity="0.58"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </g>
          </g>
        </svg>
      </div>
    );
  }

  /* ============================================================================
     3. WORKOUT — Joint-pivoted arms, legs, breathing torso & cool-down stretch
     ============================================================================ */
  if (type === 'workout') {
    const isTraining = mode === 'focus';

    return (
      <div
        className={`flex items-center justify-center w-full h-full select-none ${pauseRootClass}`}
        aria-hidden="true"
        data-testid="pomodoro-animation-workout"
        data-running={String(isRunning)}
        data-mode={mode}
      >
        <svg
          viewBox="0 0 320 145"
          className={`${sizeClass} overflow-visible`}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Training mat & floor */}
          <line
            x1="56"
            y1="126"
            x2="264"
            y2="126"
            stroke="var(--color-border)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <rect
            x="92"
            y="122"
            width="136"
            height="5"
            rx="2.5"
            fill={accentColor}
            fillOpacity="0.22"
            className="pomo-mode-transition"
          />

          {/* Dynamic shadow */}
          <ellipse
            cx="160"
            cy="124"
            rx="32"
            ry="4.5"
            fill={accentColor}
            fillOpacity="0.24"
            data-pomo-anim="true"
            className={isTraining ? 'pomo-workout-shadow' : 'pomo-mode-transition'}
          />

          {/* Energy sparks at lift peak (Focus) */}
          <g
            stroke={accentColor}
            strokeWidth="2.6"
            strokeLinecap="round"
            className="pomo-mode-transition"
            style={{ opacity: isTraining ? 1 : 0 }}
          >
            <g data-pomo-anim="true" className={isTraining ? 'pomo-workout-spark' : ''}>
              <line x1="160" y1="12" x2="160" y2="20" />
              <line x1="136" y1="18" x2="141" y2="25" />
              <line x1="184" y1="18" x2="179" y2="25" />
            </g>
          </g>

          {/* Resting dumbbells on mat during Break */}
          <g
            className="pomo-mode-transition"
            style={{
              opacity: isTraining ? 0 : 1,
              transform: isTraining ? 'translate3d(0px, 6px, 0)' : 'translate3d(0px, 0px, 0)',
            }}
          >
            <rect x="102" y="116" width="16" height="3.4" rx="1.7" fill="var(--color-text-secondary)" />
            <rect x="98.5" y="112.5" width="4.6" height="10.4" rx="1.8" fill={accentColor} />
            <rect x="117" y="112.5" width="4.6" height="10.4" rx="1.8" fill={accentColor} />

            <rect x="202" y="116" width="16" height="3.4" rx="1.7" fill="var(--color-text-secondary)" />
            <rect x="198.5" y="112.5" width="4.6" height="10.4" rx="1.8" fill={accentColor} />
            <rect x="217" y="112.5" width="4.6" height="10.4" rx="1.8" fill={accentColor} />
          </g>

          {/* Articulated Athlete */}
          <g
            data-pomo-anim="true"
            className={isTraining ? 'pomo-athlete-jump' : 'pomo-gentle-breathe'}
          >
            {/* Left Leg (joint pivoted at hip) */}
            <g data-pomo-anim="true" className={isTraining ? 'pomo-leg-left-jack' : 'pomo-mode-transition'}>
              <path
                d="M153 96 L147 122"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.88"
                strokeWidth="5.6"
                strokeLinecap="round"
              />
              <path
                d="M141 122 H150"
                stroke={accentColor}
                strokeWidth="3.8"
                strokeLinecap="round"
                className="pomo-mode-transition"
              />
            </g>

            {/* Right Leg (joint pivoted at hip) */}
            <g data-pomo-anim="true" className={isTraining ? 'pomo-leg-right-jack' : 'pomo-mode-transition'}>
              <path
                d="M167 96 L173 122"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.88"
                strokeWidth="5.6"
                strokeLinecap="round"
              />
              <path
                d="M170 122 H179"
                stroke={accentColor}
                strokeWidth="3.8"
                strokeLinecap="round"
                className="pomo-mode-transition"
              />
            </g>

            {/* Athletic Torso */}
            <rect
              x="146"
              y="60"
              width="28"
              height="38"
              rx="11"
              fill={accentColor}
              fillOpacity="0.2"
              stroke="var(--color-text-primary)"
              strokeOpacity="0.88"
              strokeWidth="3.1"
              className="pomo-mode-transition"
            />
            <line
              x1="152"
              y1="75"
              x2="168"
              y2="75"
              stroke={accentColor}
              strokeWidth="3.6"
              strokeLinecap="round"
              className="pomo-mode-transition"
            />

            {/* Head & Headband */}
            <circle
              cx="160"
              cy="42"
              r="12.5"
              fill="var(--color-bg-surface)"
              stroke="var(--color-text-primary)"
              strokeOpacity="0.88"
              strokeWidth="3.1"
            />
            <path
              d="M148 39 Q160 35.5 172 39"
              stroke={accentColor}
              strokeWidth="3.5"
              strokeLinecap="round"
              className="pomo-mode-transition"
            />
            <path
              d={isTraining ? 'M155.5 46 Q160 49.5 164.5 46' : 'M156.5 46.5 Q160 47.5 163.5 46.5'}
              stroke="var(--color-text-primary)"
              strokeOpacity="0.82"
              strokeWidth="1.9"
              strokeLinecap="round"
            />

            {/* Articulated Left Arm + Dumbbell (Focus) */}
            <g className="pomo-mode-transition" style={{ opacity: isTraining ? 1 : 0 }}>
              <g data-pomo-anim="true" className={isTraining ? 'pomo-arm-left-lift' : ''}>
                <path
                  d="M147 66 L128 55 L122 39"
                  stroke="var(--color-text-primary)"
                  strokeOpacity="0.88"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <g transform="translate(122, 36) rotate(-14)">
                  <rect x="-11" y="-2" width="22" height="4" rx="2" fill="var(--color-text-primary)" />
                  <rect x="-13" y="-6" width="5" height="12" rx="2" fill={accentColor} />
                  <rect x="8" y="-6" width="5" height="12" rx="2" fill={accentColor} />
                </g>
              </g>
            </g>

            {/* Articulated Right Arm + Dumbbell (Focus) */}
            <g className="pomo-mode-transition" style={{ opacity: isTraining ? 1 : 0 }}>
              <g data-pomo-anim="true" className={isTraining ? 'pomo-arm-right-lift' : ''}>
                <path
                  d="M173 66 L192 55 L198 39"
                  stroke="var(--color-text-primary)"
                  strokeOpacity="0.88"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <g transform="translate(198, 36) rotate(14)">
                  <rect x="-11" y="-2" width="22" height="4" rx="2" fill="var(--color-text-primary)" />
                  <rect x="-13" y="-6" width="5" height="12" rx="2" fill={accentColor} />
                  <rect x="8" y="-6" width="5" height="12" rx="2" fill={accentColor} />
                </g>
              </g>
            </g>

            {/* Calm resting / stretching arms (Break) */}
            <g className="pomo-mode-transition" style={{ opacity: isTraining ? 0 : 1 }}>
              <path
                d="M147 66 Q135 79 138 94"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.85"
                strokeWidth="5"
                strokeLinecap="round"
              />
              <path
                d="M173 66 Q185 79 182 94"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.85"
                strokeWidth="5"
                strokeLinecap="round"
              />
            </g>
          </g>
        </svg>
      </div>
    );
  }

  /* ============================================================================
     4. MOTORCYCLE RIDE — Break: Scenic Cruise | Focus: Park, Walk Inside & Quiet House
     ============================================================================ */
  if (type === 'motorcycle') {
    const isBreak = mode === 'break';
    const sceneClipId = `pomo-moto-clip-${uid}`;
    const skyGradId = `pomo-moto-sky-${uid}`;
    const showCruising = isBreak;
    const showSettledFocus = !isBreak && !motoArriving;

    return (
      <div
        className={`flex items-center justify-center w-full h-full select-none ${pauseRootClass}`}
        aria-hidden="true"
        data-testid="pomodoro-animation-motorcycle"
        data-running={String(isRunning)}
        data-mode={mode}
      >
        <svg
          viewBox="0 0 320 145"
          className={`${sizeClass} overflow-hidden rounded-xl`}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <clipPath id={sceneClipId}>
              <rect x="0" y="0" width="320" height="145" rx="12" />
            </clipPath>
            <linearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accentColor} stopOpacity="0.16" />
              <stop offset="100%" stopColor={accentColor} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          <g clipPath={`url(#${sceneClipId})`}>
            {/* Soft scenic sky backdrop */}
            <rect x="0" y="0" width="320" height="145" fill={`url(#${skyGradId})`} />

            {/* Parallax clouds */}
            <g
              data-pomo-anim="true"
              className={showCruising ? 'pomo-cloud-drift' : 'pomo-mode-transition'}
              fill="var(--color-text-secondary)"
              fillOpacity="0.22"
            >
              <g transform="translate(30, 18)">
                <ellipse cx="22" cy="11" rx="18" ry="7" />
                <circle cx="15" cy="8" r="7" />
                <circle cx="27" cy="7" r="6" />
              </g>
              <g transform="translate(150, 14)">
                <ellipse cx="20" cy="10" rx="16" ry="6" />
                <circle cx="14" cy="7" r="6" />
                <circle cx="25" cy="7" r="5" />
              </g>
              <g transform="translate(270, 20)">
                <ellipse cx="22" cy="11" rx="18" ry="7" />
                <circle cx="15" cy="8" r="7" />
                <circle cx="27" cy="7" r="6" />
              </g>
              <g transform="translate(390, 14)">
                <ellipse cx="20" cy="10" rx="16" ry="6" />
                <circle cx="14" cy="7" r="6" />
              </g>
            </g>

            {/* Distant scenic hills */}
            <path
              d="M0 112 Q55 82 120 104 T250 96 T320 108 L320 116 L0 116 Z"
              fill={accentColor}
              fillOpacity="0.11"
            />

            {/* Parallax trees (scroll smoothly during Break, stay still in Focus) */}
            <g
              data-pomo-anim="true"
              className={showCruising ? 'pomo-trees-parallax' : 'pomo-mode-transition'}
            >
              {[24, 88, 148, 184, 248, 308, 344, 408].map((tx, idx) => (
                <g key={tx} transform={`translate(${tx}, ${idx % 2 === 0 ? 84 : 88})`}>
                  <rect
                    x="-2"
                    y="15"
                    width="4"
                    height="14"
                    rx="1.5"
                    fill="var(--color-text-secondary)"
                    fillOpacity="0.45"
                  />
                  <circle
                    cx="0"
                    cy="11"
                    r={idx % 2 === 0 ? 11 : 9}
                    fill={accentColor}
                    fillOpacity={idx % 2 === 0 ? 0.28 : 0.2}
                  />
                </g>
              ))}
            </g>

            {/* Cozy House on the right */}
            <g className="pomo-mode-transition">
              {/* Chimney */}
              <rect
                x="284"
                y="42"
                width="10"
                height="24"
                rx="2"
                fill="var(--color-bg-surface)"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.82"
                strokeWidth="2.2"
              />

              {/* Gentle chimney smoke (visible in quiet Focus mode) */}
              <g
                className="pomo-mode-transition"
                style={{ opacity: !isBreak ? 1 : 0 }}
                fill="var(--color-text-secondary)"
                fillOpacity="0.48"
              >
                <circle cx="289" cy="36" r="4" data-pomo-anim="true" className="pomo-chimney-smoke-1" />
                <circle cx="291" cy="34" r="5" data-pomo-anim="true" className="pomo-chimney-smoke-2" />
                <circle cx="288" cy="35" r="3.5" data-pomo-anim="true" className="pomo-chimney-smoke-3" />
              </g>

              {/* House main wall */}
              <rect
                x="228"
                y="68"
                width="74"
                height="48"
                rx="3"
                fill="var(--color-bg-surface)"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.85"
                strokeWidth="2.6"
              />

              {/* Pitched roof */}
              <path
                d="M220 71 L265 40 L310 71 Z"
                fill={accentColor}
                fillOpacity="0.85"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.8"
                strokeWidth="2.4"
                strokeLinejoin="round"
                className="pomo-mode-transition"
              />

              {/* Warm interior doorway glow (revealed when door swings open) */}
              <rect x="256" y="84" width="18" height="32" rx="2" fill="#f59e0b" fillOpacity="0.85" />

              {/* Front Door (swings open and closes during arrival choreography) */}
              <g className={motoArriving ? 'pomo-door-swing' : ''}>
                <rect
                  x="256"
                  y="84"
                  width="18"
                  height="32"
                  rx="2"
                  fill="var(--color-bg-card)"
                  stroke="var(--color-text-primary)"
                  strokeOpacity="0.82"
                  strokeWidth="2"
                />
                <circle cx="270" cy="100" r="1.6" fill={accentColor} />
              </g>

              {/* House Windows (warm golden glow while studying in Focus mode) */}
              <g>
                <rect
                  x="235"
                  y="80"
                  width="14"
                  height="14"
                  rx="2.5"
                  fill={!isBreak ? '#fbbf24' : 'var(--color-bg-card)'}
                  fillOpacity={!isBreak ? 0.88 : 0.7}
                  stroke="var(--color-text-primary)"
                  strokeOpacity="0.78"
                  strokeWidth="1.8"
                  className="pomo-mode-transition"
                />
                <line x1="242" y1="80" x2="242" y2="94" stroke="var(--color-text-primary)" strokeOpacity="0.55" strokeWidth="1.2" />
                <line x1="235" y1="87" x2="249" y2="87" stroke="var(--color-text-primary)" strokeOpacity="0.55" strokeWidth="1.2" />

                <rect
                  x="281"
                  y="80"
                  width="14"
                  height="14"
                  rx="2.5"
                  fill={!isBreak ? '#fbbf24' : 'var(--color-bg-card)'}
                  fillOpacity={!isBreak ? 0.88 : 0.7}
                  stroke="var(--color-text-primary)"
                  strokeOpacity="0.78"
                  strokeWidth="1.8"
                  className="pomo-mode-transition"
                />
                <line x1="288" y1="80" x2="288" y2="94" stroke="var(--color-text-primary)" strokeOpacity="0.55" strokeWidth="1.2" />
                <line x1="281" y1="87" x2="295" y2="87" stroke="var(--color-text-primary)" strokeOpacity="0.55" strokeWidth="1.2" />
              </g>
            </g>

            {/* Road Surface */}
            <rect x="0" y="114" width="320" height="31" fill="var(--color-bg-card)" />
            <line
              x1="0"
              y1="114"
              x2="320"
              y2="114"
              stroke="var(--color-border)"
              strokeWidth="2.4"
            />

            {/* Scrolling Road Dashes (animate in Break, quiet in Focus) */}
            <g
              className="pomo-mode-transition"
              style={{ opacity: showCruising ? 0.78 : 0.25 }}
            >
              <g
                data-pomo-anim="true"
                className={showCruising ? 'pomo-road-scroll' : ''}
                stroke="var(--color-text-secondary)"
                strokeWidth="2.5"
                strokeLinecap="round"
              >
                {[8, 52, 96, 140, 184, 228, 272, 316, 360].map((dx) => (
                  <line key={dx} x1={dx} y1="129" x2={dx + 22} y2="129" />
                ))}
              </g>
            </g>

            {/* Motorcycle + Rider Layer */}
            <g
              className={motoArriving ? 'pomo-moto-arrive' : 'pomo-mode-transition'}
              style={
                !motoArriving
                  ? {
                      transform: showSettledFocus
                        ? 'translate3d(108px, 0px, 0)'
                        : 'translate3d(0px, 0px, 0)',
                    }
                  : undefined
              }
            >
              {/* Wind speed lines & exhaust puffs (only while cruising) */}
              <g
                className="pomo-mode-transition"
                style={{ opacity: showCruising ? 1 : 0 }}
              >
                <line
                  x1="34"
                  y1="76"
                  x2="58"
                  y2="76"
                  stroke={accentColor}
                  strokeWidth="2"
                  strokeLinecap="round"
                  data-pomo-anim="true"
                  className="pomo-wind-1"
                />
                <line
                  x1="24"
                  y1="91"
                  x2="50"
                  y2="91"
                  stroke="var(--color-text-secondary)"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  data-pomo-anim="true"
                  className="pomo-wind-2"
                />
                <circle
                  cx="66"
                  cy="108"
                  r="4"
                  fill="var(--color-text-secondary)"
                  fillOpacity="0.45"
                  data-pomo-anim="true"
                  className="pomo-exhaust-1"
                />
                <circle
                  cx="64"
                  cy="106"
                  r="3.2"
                  fill="var(--color-text-secondary)"
                  fillOpacity="0.35"
                  data-pomo-anim="true"
                  className="pomo-exhaust-2"
                />
              </g>

              {/* Rear Spoked Wheel */}
              <g data-pomo-anim="true" className={showCruising ? 'pomo-wheel-spin' : ''}>
                <circle
                  cx="82"
                  cy="112"
                  r="11.5"
                  fill="var(--color-bg-surface)"
                  stroke="var(--color-text-primary)"
                  strokeWidth="3.4"
                />
                <line x1="82" y1="102" x2="82" y2="122" stroke="var(--color-text-secondary)" strokeWidth="1.4" />
                <line x1="72" y1="112" x2="92" y2="112" stroke="var(--color-text-secondary)" strokeWidth="1.4" />
                <line x1="75" y1="105" x2="89" y2="119" stroke="var(--color-text-secondary)" strokeWidth="1.2" />
                <circle cx="82" cy="112" r="2.4" fill={accentColor} />
              </g>

              {/* Front Spoked Wheel */}
              <g data-pomo-anim="true" className={showCruising ? 'pomo-wheel-spin' : ''}>
                <circle
                  cx="132"
                  cy="112"
                  r="11.5"
                  fill="var(--color-bg-surface)"
                  stroke="var(--color-text-primary)"
                  strokeWidth="3.4"
                />
                <line x1="132" y1="102" x2="132" y2="122" stroke="var(--color-text-secondary)" strokeWidth="1.4" />
                <line x1="122" y1="112" x2="142" y2="112" stroke="var(--color-text-secondary)" strokeWidth="1.4" />
                <line x1="125" y1="105" x2="139" y2="119" stroke="var(--color-text-secondary)" strokeWidth="1.2" />
                <circle cx="132" cy="112" r="2.4" fill={accentColor} />
              </g>

              {/* Motorcycle Frame & Suspension */}
              <g data-pomo-anim="true" className={showCruising ? 'pomo-moto-suspension' : ''}>
                {/* Exhaust pipe */}
                <path d="M68 109 L92 108" stroke="var(--color-text-secondary)" strokeWidth="3.2" strokeLinecap="round" />
                {/* Chassis + Fuel Tank */}
                <path
                  d="M82 110 L98 96 H119 L132 110"
                  stroke="var(--color-text-primary)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M95 96 C102 88, 117 88, 123 95 L117 104 H98 Z"
                  fill={accentColor}
                  stroke="var(--color-text-primary)"
                  strokeOpacity="0.82"
                  strokeWidth="2.2"
                  className="pomo-mode-transition"
                />
                {/* Fork & Handlebars */}
                <path
                  d="M132 110 L122 84 L115 82"
                  stroke="var(--color-text-primary)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Headlight & soft cone */}
                <circle cx="127" cy="89" r="3" fill="#fbbf24" />
                <path
                  d="M130 89 L154 83 L154 97 Z"
                  fill="#fbbf24"
                  fillOpacity={showCruising ? 0.24 : 0}
                  className="pomo-mode-transition"
                />

                {/* Seated Rider (visible while cruising; dismounts when parked in Focus) */}
                <g
                  className="pomo-mode-transition"
                  style={{ opacity: showCruising ? 1 : 0 }}
                >
                  {/* Fluttering Scarf */}
                  <path
                    d="M96 83 Q82 79 72 85"
                    stroke={accentColor}
                    strokeWidth="4"
                    strokeLinecap="round"
                    data-pomo-anim="true"
                    className={showCruising ? 'pomo-scarf-flutter' : ''}
                  />
                  {/* Rider Leg */}
                  <path
                    d="M97 96 L106 105 L103 113"
                    stroke="var(--color-text-primary)"
                    strokeWidth="4.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* Rider Jacket Torso */}
                  <path
                    d="M94 94 L103 78 L114 84"
                    stroke="var(--color-text-primary)"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* Helmet + Visor */}
                  <circle
                    cx="105"
                    cy="70"
                    r="8.5"
                    fill="var(--color-bg-surface)"
                    stroke="var(--color-text-primary)"
                    strokeWidth="2.6"
                  />
                  <path
                    d="M107 67 H113.5 C113.5 71 111 72.5 107 72 Z"
                    fill={accentColor}
                  />
                </g>
              </g>
            </g>

            {/* Walking Rider entering the front door during Focus transition */}
            {motoArriving && (
              <g className="pomo-rider-enter">
                <circle
                  cx="216"
                  cy="92"
                  r="5.2"
                  fill="var(--color-bg-surface)"
                  stroke="var(--color-text-primary)"
                  strokeWidth="2.2"
                />
                <path
                  d="M216 98 V109 M216 109 L212 117 M216 109 L220 117 M216 101 L222 105"
                  stroke="var(--color-text-primary)"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            )}
          </g>
        </svg>
      </div>
    );
  }

  /* ============================================================================
     5. COZY CABIN & KNITTING — Focus: Quiet Empty Room | Break: Fire + Knitting
     ============================================================================ */
  if (type === 'cabin_fireplace') {
    const isBreak = mode === 'break';
    const cabinClipId = `pomo-cabin-clip-${uid}`;
    const fireGlowId = `pomo-fire-glow-${uid}`;

    return (
      <div
        className={`flex items-center justify-center w-full h-full select-none ${pauseRootClass}`}
        aria-hidden="true"
        data-testid="pomodoro-animation-cabin"
        data-running={String(isRunning)}
        data-mode={mode}
      >
        <svg
          viewBox="0 0 320 145"
          className={`${sizeClass} overflow-hidden rounded-xl`}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <clipPath id={cabinClipId}>
              <rect x="0" y="0" width="320" height="145" rx="12" />
            </clipPath>
            <radialGradient id={fireGlowId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fb923c" stopOpacity="0.65" />
              <stop offset="60%" stopColor="#f59e0b" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
            </radialGradient>
          </defs>

          <g clipPath={`url(#${cabinClipId})`}>
            {/* Cabin Interior Wall & Timber Planks */}
            <rect x="0" y="0" width="320" height="122" fill="var(--color-bg-surface)" />
            <g stroke="var(--color-border)" strokeOpacity="0.55" strokeWidth="1.2">
              <line x1="0" y1="24" x2="320" y2="24" />
              <line x1="0" y1="48" x2="320" y2="48" />
              <line x1="0" y1="72" x2="320" y2="72" />
              <line x1="0" y1="96" x2="320" y2="96" />
            </g>

            {/* Wooden Floor */}
            <rect x="0" y="120" width="320" height="25" fill="var(--color-bg-card)" />
            <line x1="0" y1="120" x2="320" y2="120" stroke="var(--color-border)" strokeWidth="2.4" />

            {/* Cozy Wooden Entrance Door (Left) */}
            <rect
              x="22"
              y="46"
              width="34"
              height="74"
              rx="3"
              fill="var(--color-bg-card)"
              stroke="var(--color-text-primary)"
              strokeOpacity="0.72"
              strokeWidth="2.2"
            />
            <rect
              x="27"
              y="53"
              width="24"
              height="24"
              rx="2"
              stroke="var(--color-border)"
              strokeWidth="1.4"
            />
            <circle cx="50" cy="86" r="2.2" fill={accentColor} />

            {/* Framed Window */}
            <g>
              <rect
                x="72"
                y="26"
                width="46"
                height="40"
                rx="4"
                fill={accentColor}
                fillOpacity="0.16"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.76"
                strokeWidth="2.4"
              />
              {/* Tiny calm crescent moon & stars */}
              <circle cx="85" cy="39" r="3.5" fill="#fde68a" fillOpacity="0.8" />
              <circle cx="104" cy="37" r="1.2" fill="var(--color-text-primary)" fillOpacity="0.6" />
              <circle cx="109" cy="46" r="1" fill="var(--color-text-primary)" fillOpacity="0.45" />
              <line x1="95" y1="26" x2="95" y2="66" stroke="var(--color-text-primary)" strokeOpacity="0.72" strokeWidth="1.8" />
              <line x1="72" y1="46" x2="118" y2="46" stroke="var(--color-text-primary)" strokeOpacity="0.72" strokeWidth="1.8" />
              <line x1="68" y1="68" x2="122" y2="68" stroke="var(--color-text-primary)" strokeOpacity="0.76" strokeWidth="2.6" strokeLinecap="round" />
            </g>

            {/* Warm Ambient Hearth Firelight Glow (expands smoothly in Break mode) */}
            <ellipse
              cx="236"
              cy="104"
              rx="88"
              ry="48"
              fill={`url(#${fireGlowId})`}
              data-pomo-anim="true"
              className={`pomo-mode-transition ${isBreak ? 'pomo-fire-glow' : ''}`}
              style={{ opacity: isBreak ? 1 : 0 }}
            />

            {/* Stone Fireplace / Hearth (Right) */}
            <g>
              {/* Chimney breast */}
              <rect
                x="234"
                y="0"
                width="54"
                height="48"
                fill="var(--color-bg-card)"
                stroke="var(--color-border)"
                strokeWidth="2"
              />
              {/* Main fireplace surround */}
              <rect
                x="222"
                y="48"
                width="78"
                height="72"
                rx="4"
                fill="var(--color-bg-card)"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.78"
                strokeWidth="2.4"
              />
              {/* Mantel shelf */}
              <rect
                x="216"
                y="44"
                width="90"
                height="7"
                rx="3"
                fill={accentColor}
                fillOpacity="0.75"
                className="pomo-mode-transition"
              />
              {/* Dark firebox arch */}
              <path
                d="M236 120 V82 C236 69 246 62 261 62 C276 62 286 69 286 82 V120 Z"
                fill="#0f172a"
                stroke="var(--color-border)"
                strokeWidth="2"
              />
              {/* Firewood logs */}
              <line x1="246" y1="115" x2="276" y2="108" stroke="#78350f" strokeWidth="4.8" strokeLinecap="round" />
              <line x1="246" y1="108" x2="276" y2="115" stroke="#92400e" strokeWidth="4.8" strokeLinecap="round" />

              {/* Low faint ember glow during Focus */}
              <ellipse
                cx="261"
                cy="112"
                rx="11"
                ry="3.5"
                fill="#ea580c"
                className="pomo-mode-transition"
                style={{ opacity: isBreak ? 0 : 0.25 }}
              />

              {/* Multi-layered flickering flames & rising embers (Break) */}
              <g
                className="pomo-mode-transition"
                style={{ opacity: isBreak ? 1 : 0 }}
              >
                <path
                  d="M247 112 C244 97, 255 86, 261 74 C268 86, 278 96, 275 112 Z"
                  fill="#f97316"
                  data-pomo-anim="true"
                  className="pomo-flame-outer"
                />
                <path
                  d="M251 112 C250 100, 257 92, 261 82 C266 92, 272 100, 271 112 Z"
                  fill="#fbbf24"
                  data-pomo-anim="true"
                  className="pomo-flame-mid"
                />
                <path
                  d="M256 112 C256 104, 259 99, 261 93 C264 99, 267 104, 266 112 Z"
                  fill="#fef08a"
                  data-pomo-anim="true"
                  className="pomo-flame-core"
                />
                {/* Rising glowing embers */}
                <circle cx="255" cy="88" r="1.8" fill="#fde047" data-pomo-anim="true" className="pomo-ember-1" />
                <circle cx="264" cy="84" r="1.6" fill="#fb923c" data-pomo-anim="true" className="pomo-ember-2" />
                <circle cx="268" cy="91" r="1.4" fill="#fef08a" data-pomo-anim="true" className="pomo-ember-3" />
              </g>
            </g>

            {/* Yarn Basket beside Armchair */}
            <g>
              <path
                d="M98 104 H122 L118 120 H102 Z"
                fill="var(--color-bg-card)"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.75"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <circle cx="106" cy="102" r="5" fill={accentColor} className="pomo-mode-transition" />
              <circle cx="115" cy="102" r="4.5" fill="#f59e0b" fillOpacity="0.85" />
            </g>

            {/* Cozy Armchair Backrest */}
            <g>
              <path
                d="M132 74 C132 62, 144 58, 152 58 H164 C172 58, 176 66, 176 76 V112 H132 Z"
                fill="var(--color-bg-card)"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.82"
                strokeWidth="2.6"
                strokeLinejoin="round"
              />
              {/* Armchair seat cushion */}
              <rect
                x="136"
                y="96"
                width="54"
                height="16"
                rx="6"
                fill={accentColor}
                fillOpacity="0.22"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.82"
                strokeWidth="2.4"
                className="pomo-mode-transition"
              />
              {/* Chair legs */}
              <line x1="140" y1="112" x2="138" y2="122" stroke="var(--color-text-primary)" strokeWidth="3" strokeLinecap="round" />
              <line x1="184" y1="112" x2="186" y2="122" stroke="var(--color-text-primary)" strokeWidth="3" strokeLinecap="round" />
            </g>

            {/* Seated Knitting Character (Empty room in Focus -> Enters & Knits in Break) */}
            <g
              className={cabinEntering ? 'pomo-cabin-enter' : 'pomo-mode-transition'}
              style={
                !cabinEntering
                  ? {
                      opacity: isBreak ? 1 : 0,
                      transform: isBreak
                        ? 'translate3d(0px, 0px, 0)'
                        : 'translate3d(-34px, 0px, 0)',
                    }
                  : undefined
              }
            >
              {/* Relaxed Legs */}
              <path
                d="M168 96 L186 102 L192 120"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.88"
                strokeWidth="5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* Cozy Sweater Torso */}
              <path
                d="M148 96 C146 80, 154 70, 164 70 C172 70, 176 80, 174 96 Z"
                fill={accentColor}
                fillOpacity="0.82"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.8"
                strokeWidth="2.2"
                className="pomo-mode-transition"
              />
              {/* Head */}
              <circle
                cx="162"
                cy="58"
                r="9.5"
                fill="var(--color-bg-surface)"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.88"
                strokeWidth="2.6"
              />
              {/* Peaceful smile looking toward hearth */}
              <path
                d="M165 60 Q168 62 170 59.5"
                stroke="var(--color-text-primary)"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              {/* Arms holding knitting needles */}
              <path
                d="M162 77 L174 86"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.88"
                strokeWidth="4.2"
                strokeLinecap="round"
              />

              {/* Yarn thread trailing from basket */}
              <path
                d="M111 102 Q144 114 178 90"
                stroke={accentColor}
                strokeWidth="1.6"
                strokeDasharray="3 2"
                strokeOpacity="0.7"
              />

              {/* Growing knitted scarf draping down */}
              <path
                d="M174 88 H188 L191 109 Q182 112 175 109 Z"
                fill={accentColor}
                stroke="var(--color-accent-contrast)"
                strokeOpacity="0.45"
                strokeWidth="1.2"
                data-pomo-anim="true"
                className="pomo-scarf-grow pomo-mode-transition"
              />

              {/* Moving Knitting Needles */}
              <g data-pomo-anim="true" className="pomo-needle-l">
                <line
                  x1="168"
                  y1="82"
                  x2="192"
                  y2="92"
                  stroke="var(--color-text-primary)"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <circle cx="168" cy="82" r="2.2" fill={accentColor} />
              </g>
              <g data-pomo-anim="true" className="pomo-needle-r">
                <line
                  x1="194"
                  y1="81"
                  x2="170"
                  y2="92"
                  stroke="var(--color-text-primary)"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <circle cx="194" cy="81" r="2.2" fill="#fbbf24" />
              </g>
            </g>

            {/* Armchair Foreground Armrest */}
            <rect
              x="130"
              y="88"
              width="32"
              height="10"
              rx="5"
              fill="var(--color-bg-card)"
              stroke="var(--color-text-primary)"
              strokeOpacity="0.82"
              strokeWidth="2.2"
            />
          </g>
        </svg>
      </div>
    );
  }

  /* ============================================================================
     6. FAMILY GARDEN PICNIC — Focus: Quiet Empty Garden | Break: 5-Person Family
     ============================================================================ */
  const isBreak = mode === 'break';
  const gardenClipId = `pomo-garden-clip-${uid}`;
  const gardenSkyId = `pomo-garden-sky-${uid}`;

  return (
    <div
      className={`flex items-center justify-center w-full h-full select-none ${pauseRootClass}`}
      aria-hidden="true"
      data-testid="pomodoro-animation-family-picnic"
      data-running={String(isRunning)}
      data-mode={mode}
    >
      <svg
        viewBox="0 0 320 145"
        className={`${sizeClass} overflow-hidden rounded-xl`}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <clipPath id={gardenClipId}>
            <rect x="0" y="0" width="320" height="145" rx="12" />
          </clipPath>
          <linearGradient id={gardenSkyId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0.06" />
          </linearGradient>
        </defs>

        <g clipPath={`url(#${gardenClipId})`}>
          {/* Sunlit Sky */}
          <rect x="0" y="0" width="320" height="145" fill={`url(#${gardenSkyId})`} />

          {/* Warm Sun */}
          <circle cx="282" cy="24" r="12" fill="#fbbf24" fillOpacity="0.82" />
          <circle cx="282" cy="24" r="19" fill="#fbbf24" fillOpacity="0.18" />

          {/* Rolling Sunlit Meadow */}
          <path
            d="M0 98 Q82 78 164 92 T320 88 L320 145 L0 145 Z"
            fill="#10b981"
            fillOpacity="0.18"
          />
          <path
            d="M0 108 Q110 96 220 106 T320 102 L320 145 L0 145 Z"
            fill="#10b981"
            fillOpacity="0.24"
          />

          {/* Gently Swaying Left Tree */}
          <g data-pomo-anim="true" className="pomo-tree-sway">
            <rect x="24" y="68" width="7" height="36" rx="3" fill="#92400e" fillOpacity="0.72" />
            <circle cx="27" cy="54" r="18" fill="#10b981" fillOpacity="0.55" />
            <circle cx="17" cy="60" r="12" fill="#059669" fillOpacity="0.5" />
            <circle cx="38" cy="60" r="12" fill="#34d399" fillOpacity="0.48" />
          </g>

          {/* Gently Swaying Right Tree */}
          <g data-pomo-anim="true" className="pomo-tree-sway">
            <rect x="288" y="72" width="6" height="34" rx="3" fill="#92400e" fillOpacity="0.72" />
            <circle cx="291" cy="59" r="15" fill="#10b981" fillOpacity="0.5" />
            <circle cx="281" cy="64" r="10" fill="#34d399" fillOpacity="0.45" />
          </g>

          {/* Swaying Grass Tufts */}
          {[48, 66, 266, 280, 304].map((gx) => (
            <path
              key={gx}
              d={`M${gx} 122 Q${gx - 3} 113 ${gx - 5} 109 M${gx} 122 Q${gx + 2} 113 ${gx + 4} 110`}
              stroke="#10b981"
              strokeOpacity="0.7"
              strokeWidth="1.8"
              strokeLinecap="round"
              data-pomo-anim="true"
              className="pomo-grass-sway"
            />
          ))}

          {/* Fluttering Butterflies */}
          <g data-pomo-anim="true" className="pomo-butterfly-1">
            <path d="M98 44 Q94 38 99 39 Q104 38 100 44 Z" fill={accentColor} />
          </g>
          <g data-pomo-anim="true" className="pomo-butterfly-2">
            <path d="M214 38 Q210 33 215 34 Q220 33 216 38 Z" fill="#f59e0b" />
          </g>

          {/* Laid-Out Checkered Picnic Blanket (Always present; empty in Focus, populated in Break) */}
          <g>
            <path
              d="M66 106 L256 106 L272 134 L50 134 Z"
              fill={accentColor}
              fillOpacity="0.22"
              stroke={accentColor}
              strokeOpacity="0.65"
              strokeWidth="2"
              strokeLinejoin="round"
              className="pomo-mode-transition"
            />
            {/* Checkered accent stripes */}
            <line x1="94" y1="106" x2="86" y2="134" stroke={accentColor} strokeOpacity="0.25" strokeWidth="6" />
            <line x1="140" y1="106" x2="138" y2="134" stroke={accentColor} strokeOpacity="0.25" strokeWidth="6" />
            <line x1="186" y1="106" x2="188" y2="134" stroke={accentColor} strokeOpacity="0.25" strokeWidth="6" />
            <line x1="230" y1="106" x2="238" y2="134" stroke={accentColor} strokeOpacity="0.25" strokeWidth="6" />
            <line x1="58" y1="120" x2="264" y2="120" stroke={accentColor} strokeOpacity="0.2" strokeWidth="5" />
          </g>

          {/* Wicker Picnic Basket on Blanket */}
          <g>
            <path
              d="M94 114 Q102 104 110 114"
              stroke="#b45309"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <rect
              x="92"
              y="114"
              width="20"
              height="12"
              rx="2.5"
              fill="#d97706"
              stroke="var(--color-text-primary)"
              strokeOpacity="0.65"
              strokeWidth="1.6"
            />
            <line x1="92" y1="119" x2="112" y2="119" stroke="#fef3c7" strokeOpacity="0.55" strokeWidth="1.2" />
          </g>

          {/* ====================================================================
              5-PERSON FAMILY LAYER (Smoothly arrives in Break, empty in Focus)
              ==================================================================== */}
          <g
            className="pomo-mode-transition"
            style={{
              opacity: isBreak ? 1 : 0,
              transform: isBreak ? 'translate3d(0px, 0px, 0)' : 'translate3d(0px, 16px, 0)',
            }}
          >
            {/* PERSON 1 (Far Left, x~78): Happily eating a sandwich/fruit */}
            <g>
              {/* Seated legs & torso */}
              <path
                d="M72 117 Q79 122 86 117"
                stroke="var(--color-text-primary)"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <rect
                x="71"
                y="94"
                width="14"
                height="20"
                rx="6"
                fill={accentColor}
                stroke="var(--color-text-primary)"
                strokeOpacity="0.7"
                strokeWidth="1.8"
              />
              {/* Head (chewing subtly) */}
              <g data-pomo-anim="true" className="pomo-picnic-chew">
                <circle
                  cx="78"
                  cy="84"
                  r="7.2"
                  fill="var(--color-bg-surface)"
                  stroke="var(--color-text-primary)"
                  strokeWidth="2"
                />
                <path d="M76 86 Q78.5 88 81 86" stroke="var(--color-text-primary)" strokeWidth="1.4" strokeLinecap="round" />
              </g>
              {/* Raising arm holding sandwich/apple */}
              <g data-pomo-anim="true" className="pomo-picnic-eat-arm">
                <path
                  d="M84 98 L93 99"
                  stroke="var(--color-text-primary)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
                {/* Sandwich triangle / apple */}
                <path d="M92 95 L98 98 L93 102 Z" fill="#fbbf24" stroke="#b45309" strokeWidth="1.2" />
              </g>
            </g>

            {/* PERSON 2 (Left-Center, x~126): Playful child tossing/bouncing a ball */}
            <g>
              {/* Child legs & lively shirt */}
              <path
                d="M123 102 L120 116 M129 102 L132 116"
                stroke="var(--color-text-primary)"
                strokeWidth="3.4"
                strokeLinecap="round"
              />
              <rect
                x="120"
                y="84"
                width="12"
                height="18"
                rx="5"
                fill="#f59e0b"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.7"
                strokeWidth="1.8"
              />
              <circle
                cx="126"
                cy="75"
                r="6.2"
                fill="var(--color-bg-surface)"
                stroke="var(--color-text-primary)"
                strokeWidth="2"
              />
              {/* Child arms tossing upward */}
              <g data-pomo-anim="true" className="pomo-picnic-child-arms">
                <path
                  d="M121 88 L115 79 M131 88 L137 79"
                  stroke="var(--color-text-primary)"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              </g>
              {/* Bouncing/tossed playful ball */}
              <g data-pomo-anim="true" className="pomo-picnic-ball">
                <circle
                  cx="126"
                  cy="63"
                  r="5"
                  fill={accentColor}
                  stroke="var(--color-accent-contrast)"
                  strokeWidth="1.4"
                />
                <path d="M122 63 Q126 60 130 63" stroke="var(--color-accent-contrast)" strokeWidth="1.2" />
              </g>
            </g>

            {/* PERSONS 3 & 4 (Center-Right, x~168 & x~206): Two family members talking together */}
            <g>
              {/* Person 3 (Left speaker) */}
              <path
                d="M160 117 Q168 122 176 117"
                stroke="var(--color-text-primary)"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <rect
                x="161"
                y="93"
                width="14"
                height="21"
                rx="6"
                fill="#0ea5e9"
                fillOpacity="0.82"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.7"
                strokeWidth="1.8"
              />
              <g data-pomo-anim="true" className="pomo-picnic-nod-a">
                <circle
                  cx="168"
                  cy="82"
                  r="7.2"
                  fill="var(--color-bg-surface)"
                  stroke="var(--color-text-primary)"
                  strokeWidth="2"
                />
              </g>
              <g data-pomo-anim="true" className="pomo-picnic-talk-a">
                <path
                  d="M174 98 L183 94"
                  stroke="var(--color-text-primary)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
              </g>

              {/* Soft animated conversation arcs between Persons 3 & 4 */}
              <g stroke={accentColor} strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.75">
                <path d="M184 79 Q187 76 190 79" />
                <path d="M186 83 Q188.5 81 191 83" />
              </g>

              {/* Person 4 (Right speaker) */}
              <path
                d="M198 117 Q206 122 214 117"
                stroke="var(--color-text-primary)"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <rect
                x="199"
                y="93"
                width="14"
                height="21"
                rx="6"
                fill="#ec4899"
                fillOpacity="0.78"
                stroke="var(--color-text-primary)"
                strokeOpacity="0.7"
                strokeWidth="1.8"
              />
              <g data-pomo-anim="true" className="pomo-picnic-nod-b">
                <circle
                  cx="206"
                  cy="82"
                  r="7.2"
                  fill="var(--color-bg-surface)"
                  stroke="var(--color-text-primary)"
                  strokeWidth="2"
                />
              </g>
              <g data-pomo-anim="true" className="pomo-picnic-talk-b">
                <path
                  d="M200 98 L191 94"
                  stroke="var(--color-text-primary)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
              </g>
            </g>

            {/* PERSON 5 (Far Right, x~246): Lounging relaxedly looking at smartphone with subtle glow */}
            <g>
              {/* Lounging legs stretched along blanket */}
              <path
                d="M225 123 L244 117"
                stroke="var(--color-text-primary)"
                strokeWidth="4.4"
                strokeLinecap="round"
              />
              {/* Reclining torso leaning on elbow */}
              <path
                d="M242 117 L254 103"
                stroke="#8b5cf6"
                strokeWidth="10"
                strokeLinecap="round"
              />
              {/* Supporting back elbow */}
              <path
                d="M255 104 L262 116 L252 121"
                stroke="var(--color-text-primary)"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* Head looking down at phone */}
              <circle
                cx="256"
                cy="93"
                r="6.8"
                fill="var(--color-bg-surface)"
                stroke="var(--color-text-primary)"
                strokeWidth="2"
              />
              {/* Hand holding smartphone + subtle thumb scroll */}
              <path
                d="M248 106 L239 102"
                stroke="var(--color-text-primary)"
                strokeWidth="3"
                strokeLinecap="round"
              />
              {/* Subtle glowing smartphone screen cone */}
              <polygon
                points="238,101 251,90 253,100"
                fill="#38bdf8"
                data-pomo-anim="true"
                className="pomo-phone-glow"
              />
              {/* Smartphone body */}
              <rect
                x="234"
                y="97"
                width="5"
                height="9"
                rx="1.2"
                transform="rotate(-18 236 101)"
                fill="#0f172a"
                stroke="#38bdf8"
                strokeWidth="1.2"
              />
              <circle
                cx="239"
                cy="102"
                r="1.4"
                fill="var(--color-text-primary)"
                data-pomo-anim="true"
                className="pomo-phone-thumb"
              />
            </g>
          </g>
        </g>
      </svg>
    </div>
  );
};
