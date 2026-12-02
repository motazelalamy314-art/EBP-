import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  Copy,
  Flame,
  History,
  Info,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
} from 'lucide-react';
import type { AppState } from '../types/study';
import {
  computeStudySystem,
  loadDailyStudyLogs,
  parseOptionalNum,
  persistDailyStudyLogs,
  type CalcSeverity,
  type DailyStudyLogEntry,
  type StudyCalcInputs,
} from '../utils/studyCalculator';
import { getSubjectDisplayName, getTodayDateString } from '../utils/studyLogic';

interface CalculatorPageProps {
  state: AppState;
}

type CalcLang = 'en' | 'ar';

interface BaseFormValues {
  B: string;
  T: string;
  F: string;
  Q: string;
  R: string;
  D: string;
  K: string;
  L: string;
  A0: string;
  t: string;
}

interface OverrideState {
  S: { active: boolean; text: string };
  Sless: { active: boolean; text: string };
  At: { active: boolean; text: string };
}

interface TrackerFormValues {
  date: string;
  subj: string;
  B: string;
  T: string;
  F: string;
  Q: string;
  R: string;
  D: string;
  K: string;
  L: string;
}

const DEFAULT_BASE_VALUES: BaseFormValues = {
  B: '4',
  T: '2',
  F: '7',
  Q: '8',
  R: '1',
  D: '2',
  K: '10',
  L: '3',
  A0: '5',
  t: '7',
};

function severityBadgeClasses(severity: CalcSeverity): string {
  if (severity === 'good') {
    return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
  }
  if (severity === 'warn') {
    return 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30';
  }
  return 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30';
}

function severityTextClass(severity: CalcSeverity): string {
  if (severity === 'good') return 'text-emerald-600 dark:text-emerald-400';
  if (severity === 'warn') return 'text-amber-600 dark:text-amber-400';
  return 'text-rose-600 dark:text-rose-400';
}

function severityLabel(severity: CalcSeverity, lang: CalcLang): string {
  if (severity === 'good') return lang === 'ar' ? 'جيد' : 'GOOD';
  if (severity === 'warn') return lang === 'ar' ? 'تحذير' : 'WARN';
  return lang === 'ar' ? 'حرج' : 'FIX';
}

export const CalculatorPage: React.FC<CalculatorPageProps> = ({ state }) => {
  const [lang, setLang] = useState<CalcLang>('en');
  const [base, setBase] = useState<BaseFormValues>(DEFAULT_BASE_VALUES);
  const [overrides, setOverrides] = useState<OverrideState>(() => {
    const initial = computeStudySystem({
      B: 4,
      T: 2,
      F: 7,
      Q: 8,
      R: 1,
      D: 2,
      K: 10,
      L: 3,
      A0: 5,
      t: 7,
      S_override: null,
      Sless_override: null,
      At_override: null,
    });
    return {
      S: { active: false, text: initial.S.toFixed(2) },
      Sless: { active: false, text: initial.Sless.toFixed(2) },
      At: { active: false, text: initial.At.toFixed(2) },
    };
  });

  // Quick helper state for Unit Revision rule R = (Touched * Times) / Total
  const [showRevisionHelper, setShowRevisionHelper] = useState<boolean>(false);
  const [revTouched, setRevTouched] = useState<string>('3');
  const [revTimes, setRevTimes] = useState<string>('2');
  const [revTotal, setRevTotal] = useState<string>('6');

  // Snapshot before previewing "Biggest Lever" fix
  const [preLeverSnapshot, setPreLeverSnapshot] = useState<BaseFormValues | null>(null);

  // Daily Tracker state (persisted in localStorage['studyDays'])
  const [tracker, setTracker] = useState<TrackerFormValues>(() => ({
    date: getTodayDateString(),
    subj: '',
    B: '',
    T: '',
    F: '',
    Q: '',
    R: '',
    D: '',
    K: '',
    L: '',
  }));
  const [history, setHistory] = useState<DailyStudyLogEntry[]>(() => loadDailyStudyLogs());
  const [savedNotice, setSavedNotice] = useState<string>('');
  const [calcFeedback, setCalcFeedback] = useState<string>('');

  const languageSchoolMode = state.settings.languageSchoolMode ?? true;
  const subjectSuggestions = useMemo(
    () => state.subjects.map((s) => getSubjectDisplayName(s, languageSchoolMode)),
    [state.subjects, languageSchoolMode]
  );

  const calcInputs: StudyCalcInputs = useMemo(
    () => ({
      B: parseOptionalNum(base.B),
      T: parseOptionalNum(base.T),
      F: parseOptionalNum(base.F),
      Q: parseOptionalNum(base.Q),
      R: parseOptionalNum(base.R),
      D: parseOptionalNum(base.D),
      K: parseOptionalNum(base.K),
      L: parseOptionalNum(base.L),
      A0: parseOptionalNum(base.A0),
      t: parseOptionalNum(base.t),
      S_override: overrides.S.active ? parseOptionalNum(overrides.S.text) : null,
      Sless_override: overrides.Sless.active ? parseOptionalNum(overrides.Sless.text) : null,
      At_override: overrides.At.active ? parseOptionalNum(overrides.At.text) : null,
    }),
    [base, overrides]
  );

  const result = useMemo(() => computeStudySystem(calcInputs), [calcInputs]);

  // Keep non-overridden green output boxes synced to live calculated values
  useEffect(() => {
    setOverrides((prev) => {
      const nextS = prev.S.active ? prev.S.text : result.S.toFixed(2);
      const nextSless = prev.Sless.active ? prev.Sless.text : result.Sless.toFixed(2);
      const nextAt = prev.At.active ? prev.At.text : result.At.toFixed(2);

      if (
        nextS === prev.S.text &&
        nextSless === prev.Sless.text &&
        nextAt === prev.At.text
      ) {
        return prev;
      }

      return {
        S: { ...prev.S, text: nextS },
        Sless: { ...prev.Sless, text: nextSless },
        At: { ...prev.At, text: nextAt },
      };
    });
  }, [
    result.S,
    result.Sless,
    result.At,
    overrides.S.active,
    overrides.Sless.active,
    overrides.At.active,
  ]);

  const updateBaseField = (key: keyof BaseFormValues, value: string) => {
    setPreLeverSnapshot(null);
    setBase((prev) => ({ ...prev, [key]: value }));
  };

  const handleOverrideInput = (key: keyof OverrideState, value: string) => {
    const hasCustomValue = parseOptionalNum(value) !== null;
    setOverrides((prev) => ({
      ...prev,
      [key]: { active: hasCustomValue, text: value },
    }));
  };

  const handleClearOutputsAndRecalc = () => {
    const fresh = computeStudySystem({
      B: parseOptionalNum(base.B),
      T: parseOptionalNum(base.T),
      F: parseOptionalNum(base.F),
      Q: parseOptionalNum(base.Q),
      R: parseOptionalNum(base.R),
      D: parseOptionalNum(base.D),
      K: parseOptionalNum(base.K),
      L: parseOptionalNum(base.L),
      A0: parseOptionalNum(base.A0),
      t: parseOptionalNum(base.t),
      S_override: null,
      Sless_override: null,
      At_override: null,
    });
    setOverrides({
      S: { active: false, text: fresh.S.toFixed(2) },
      Sless: { active: false, text: fresh.Sless.toFixed(2) },
      At: { active: false, text: fresh.At.toFixed(2) },
    });
    setCalcFeedback(
      lang === 'ar'
        ? 'تمت إعادة حساب S و S_lessons و A(t) تلقائياً.'
        : 'Cleared overrides and recalculated S, S_lessons, and A(t).'
    );
  };

  const handleExplicitCalculate = () => {
    setOverrides((prev) => ({
      S: { active: prev.S.active, text: result.S.toFixed(2) },
      Sless: { active: prev.Sless.active, text: result.Sless.toFixed(2) },
      At: { active: prev.At.active, text: result.At.toFixed(2) },
    }));
    setCalcFeedback(
      lang === 'ar'
        ? `تم التحديث: التقييم ${result.score}/100 (${result.gradeLetter})`
        : `Calculated: ${result.gradeLabelEn} (${result.score}/100)`
    );
  };

  const handleLoadExample = (preset: 1 | 2) => {
    setPreLeverSnapshot(null);
    const nextBase: BaseFormValues =
      preset === 1
        ? {
            B: '6',
            T: '2',
            F: '9',
            Q: '9',
            R: '1.5',
            D: '0',
            K: '10',
            L: '2',
            A0: '3',
            t: '7',
          }
        : {
            B: '2',
            T: '3',
            F: '3',
            Q: '2',
            R: '0',
            D: '12',
            K: '12',
            L: '3',
            A0: '5',
            t: '7',
          };

    const fresh = computeStudySystem({
      B: Number(nextBase.B),
      T: Number(nextBase.T),
      F: Number(nextBase.F),
      Q: Number(nextBase.Q),
      R: Number(nextBase.R),
      D: Number(nextBase.D),
      K: Number(nextBase.K),
      L: Number(nextBase.L),
      A0: Number(nextBase.A0),
      t: Number(nextBase.t),
      S_override: null,
      Sless_override: null,
      At_override: null,
    });

    setBase(nextBase);
    setOverrides({
      S: { active: false, text: fresh.S.toFixed(2) },
      Sless: { active: false, text: fresh.Sless.toFixed(2) },
      At: { active: false, text: fresh.At.toFixed(2) },
    });
    setCalcFeedback(
      preset === 1
        ? lang === 'ar'
          ? 'تم تحميل مثال: الطالب المتفوق.'
          : 'Loaded Example: Good Student.'
        : lang === 'ar'
          ? 'تم تحميل مثال: جلسة غير فعالة.'
          : 'Loaded Example: Bad Session.'
    );
  };

  const handlePreviewBiggestLever = () => {
    if (!result.biggestLever) return;
    setPreLeverSnapshot(base);
    const { variable, targetVal } = result.biggestLever;
    setBase((prev) => ({
      ...prev,
      [variable]: String(targetVal),
    }));
  };

  const handleUndoLever = () => {
    if (!preLeverSnapshot) return;
    setBase(preLeverSnapshot);
    setPreLeverSnapshot(null);
  };

  const handleCopyCalculatorToTracker = () => {
    setTracker((prev) => ({
      ...prev,
      date: prev.date || getTodayDateString(),
      B: String(result.B),
      T: String(result.T),
      F: String(result.F),
      Q: String(result.Q),
      R: String(result.R),
      D: String(result.D),
      K: String(result.K),
      L: String(result.L),
    }));
    setSavedNotice(
      lang === 'ar'
        ? 'تم نسخ متغيرات الحاسبة إلى سجل اليومية.'
        : 'Copied calculator variables into Daily Tracker.'
    );
  };

  const handleSaveDay = (e: React.FormEvent) => {
    e.preventDefault();
    const toVal = (s: string): number | '' => {
      const n = parseOptionalNum(s);
      return n === null ? '' : n;
    };

    const entryB = toVal(tracker.B);
    const entryT = toVal(tracker.T);
    const entryF = toVal(tracker.F);
    const entryQ = toVal(tracker.Q);
    const entryR = toVal(tracker.R);
    const entryD = toVal(tracker.D);
    const entryK = toVal(tracker.K);
    const entryL = toVal(tracker.L);

    const previewCalc = computeStudySystem({
      B: typeof entryB === 'number' ? entryB : result.B,
      T: typeof entryT === 'number' ? entryT : result.T,
      F: typeof entryF === 'number' ? entryF : result.F,
      Q: typeof entryQ === 'number' ? entryQ : result.Q,
      R: typeof entryR === 'number' ? entryR : result.R,
      D: typeof entryD === 'number' ? entryD : result.D,
      K: typeof entryK === 'number' ? entryK : result.K,
      L: typeof entryL === 'number' ? entryL : result.L,
      A0: result.A0,
      t: result.t,
      S_override: null,
      Sless_override: null,
      At_override: null,
    });

    const newEntry: DailyStudyLogEntry = {
      id: `day_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      date: tracker.date || getTodayDateString(),
      subj: tracker.subj.trim() || (lang === 'ar' ? 'عام' : 'General'),
      B: entryB,
      T: entryT,
      F: entryF,
      Q: entryQ,
      R: entryR,
      D: entryD,
      K: entryK,
      L: entryL,
      S: Number(previewCalc.S.toFixed(2)),
      Sless: Number(previewCalc.Sless.toFixed(2)),
    };

    const updated = [newEntry, ...history];
    setHistory(updated);
    persistDailyStudyLogs(updated);
    setSavedNotice(
      lang === 'ar'
        ? `تم الحفظ: ${newEntry.date} — ${newEntry.subj}`
        : `Saved! ${newEntry.date} - ${newEntry.subj}`
    );
  };

  const handleLoadHistoryIntoCalc = (entry: DailyStudyLogEntry) => {
    setPreLeverSnapshot(null);
    setBase((prev) => ({
      ...prev,
      B: entry.B !== '' ? String(entry.B) : prev.B,
      T: entry.T !== '' ? String(entry.T) : prev.T,
      F: entry.F !== '' ? String(entry.F) : prev.F,
      Q: entry.Q !== '' ? String(entry.Q) : prev.Q,
      R: entry.R !== '' ? String(entry.R) : prev.R,
      D: entry.D !== '' ? String(entry.D) : prev.D,
      K: entry.K !== '' ? String(entry.K) : prev.K,
      L: entry.L !== '' ? String(entry.L) : prev.L,
    }));
    setOverrides((prev) => ({
      S: { ...prev.S, active: false },
      Sless: { ...prev.Sless, active: false },
      At: { ...prev.At, active: false },
    }));
    setCalcFeedback(
      lang === 'ar'
        ? `تم تحميل جلسة ${entry.subj} (${entry.date}) في الحاسبة.`
        : `Loaded ${entry.subj} (${entry.date}) into calculator.`
    );
  };

  const handleDeleteHistoryEntry = (id: string) => {
    const updated = history.filter((item) => item.id !== id);
    setHistory(updated);
    persistDailyStudyLogs(updated);
  };

  const trackerAverages = useMemo(() => {
    if (history.length === 0) return null;
    const avgOf = (getter: (e: DailyStudyLogEntry) => number | '') => {
      const nums = history.map(getter).filter((v): v is number => typeof v === 'number');
      if (nums.length === 0) return null;
      return nums.reduce((a, b) => a + b, 0) / nums.length;
    };
    return {
      count: history.length,
      avgF: avgOf((e) => e.F),
      avgQ: avgOf((e) => e.Q),
      avgD: avgOf((e) => e.D),
      avgT: avgOf((e) => e.T),
    };
  }, [history]);

  // SVG Trajectory Chart geometry
  const chartData = useMemo(() => {
    const pts = result.trajectory;
    const width = 560;
    const height = 180;
    const padL = 42;
    const padR = 16;
    const padT = 18;
    const padB = 28;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const maxDay = Math.max(1, pts[pts.length - 1]?.day || 1);
    const maxAcc = Math.max(4, ...pts.map((p) => p.accumulation));

    const coords = pts.map((p) => {
      const x = padL + (p.day / maxDay) * plotW;
      const y = padT + plotH - (p.accumulation / maxAcc) * plotH;
      return { ...p, x, y };
    });

    const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const areaPath =
      coords.length > 0
        ? `M ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} ` +
          coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ') +
          ` L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
        : '';

    return { width, height, padL, padR, padT, padB, plotW, plotH, maxDay, maxAcc, coords, polylinePoints, areaPath };
  }, [result.trajectory]);

  const isAr = lang === 'ar';

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="space-y-6 max-w-5xl mx-auto">
      {/* Page Title Header + Language Switch */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <Calculator className="w-7 h-7 text-sky-500 shrink-0" />
            <span>{isAr ? 'حاسبة نظام المذاكرة' : 'My Study System'}</span>
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {isAr
              ? '13 متغيراً = 13 خانة واضحة · لا شيء مخفياً · حساب تراكم الدروس وتقييم الجلسة'
              : 'Study System - Every Variable Has A Box · 13 Variables = 13 Input Boxes · Nothing Hidden'}
          </p>
        </div>

        <div
          role="group"
          aria-label="Calculator Language"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-800 self-start sm:self-auto shrink-0"
        >
          <button
            type="button"
            onClick={() => setLang('en')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              lang === 'en'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => setLang('ar')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              lang === 'ar'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            العربية
          </button>
        </div>
      </header>

      {/* Formulas Overview Card */}
      <section className="interactive-card p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-bold text-sky-600 dark:text-sky-400">
            {isAr ? 'المعادلات الرياضية الحاكمة' : 'Formulas'}
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {isAr
              ? 'الخانات الخضراء = مخرجات محسوبة (ويمكنك تعديلها يدوياً)'
              : 'Green boxes = Calculated outputs (editable to override)'}
          </span>
        </div>

        <div
          dir="ltr"
          className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs sm:text-sm text-slate-800 dark:text-slate-100 space-y-1.5 overflow-x-auto"
        >
          <div>
            <strong>S</strong> = B + [ T × (F / 10) × (Q / 10) × (1 + R) ] / (1 + D)
          </div>
          <div>
            <strong>
              S<sub>lessons</sub>
            </strong>{' '}
            = S / K
          </div>
          <div>
            <strong>A(t)</strong> = A₀ + (L − S<sub>lessons</sub>) × t
          </div>
        </div>
      </section>

      {/* ALL 13 VARIABLES Card */}
      <section className="interactive-card p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-sky-600 dark:text-sky-400">
            {isAr ? 'جميع المتغيرات (13 خانة واضحة)' : 'ALL VARIABLES — Each Has Its Own Box'}
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            13 / 13 {isAr ? 'متغير' : 'boxes'}
          </span>
        </div>

        {/* 1. Function 1 Inputs */}
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-amber-600 dark:text-amber-400">
            {isAr ? '1. مدخلات الدالة الأولى (Function 1 Inputs)' : '1. Function 1 Inputs'}
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* B */}
            <div className="space-y-1.5">
              <label
                htmlFor="calc-B"
                className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'B — المعرفة المسبقة' : 'B - Base Knowledge'}{' '}
                <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? '• نقاط 0-10 • اختبار 5 أسئلة قبل المذاكرة (0/5=0 … 5/5=10)'
                    : '• points, 0-10 • Test 5 Qs before: 0/5=0, 1/5=2, 2/5=4, 3/5=6, 4/5=8, 5/5=10'}
                </span>
              </label>
              <input
                id="calc-B"
                type="number"
                min={0}
                max={10}
                step={0.1}
                value={base.B}
                onChange={(e) => updateBaseField('B', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              {/* Quick 5-Question Pre-Test Helper */}
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isAr ? 'نتيجة 5 أسئلة:' : '5Q check:'}
                </span>
                {[0, 1, 2, 3, 4, 5].map((correct) => {
                  const pts = correct * 2;
                  const isMatch = parseOptionalNum(base.B) === pts;
                  return (
                    <button
                      key={correct}
                      type="button"
                      onClick={() => updateBaseField('B', String(pts))}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono tabular-nums border transition-colors ${
                        isMatch
                          ? 'bg-sky-600 text-white border-sky-500'
                          : 'bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-sky-500/60'
                      }`}
                    >
                      {correct}/5
                    </button>
                  );
                })}
              </div>
            </div>

            {/* T */}
            <div className="space-y-1.5">
              <label
                htmlFor="calc-T"
                className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'T — إجمالي الوقت' : 'T - Total Time'}{' '}
                <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                  {isAr ? '• ساعات • بالمؤقت' : '• hours • Timer'}
                </span>
              </label>
              <input
                id="calc-T"
                type="number"
                min={0}
                step={0.1}
                value={base.T}
                onChange={(e) => updateBaseField('T', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            {/* F */}
            <div className="space-y-1.5">
              <label
                htmlFor="calc-F"
                className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'F — التركيز' : 'F - Focus'}{' '}
                <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                  {isAr ? '• درجة من 10 • 0=مشتت، 10=تركيز عميق' : '• grade /10 • 0=gone, 10=zone'}
                </span>
              </label>
              <input
                id="calc-F"
                type="number"
                min={0}
                max={10}
                step={0.1}
                value={base.F}
                onChange={(e) => updateBaseField('F', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            {/* Q */}
            <div className="space-y-1.5">
              <label
                htmlFor="calc-Q"
                className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'Q — جودة المذاكرة' : 'Q - Quality'}{' '}
                <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? '• /10 • 2=قراءة، 5=ملخص، 6=حل بمساعدة، 8=حل منفرد، 10=شرحته لغيرك'
                    : '• grade /10 • 2=read, 3=highlight, 5=summary, 6=solved with help, 8=solved alone, 10=taught it'}
                </span>
              </label>
              <input
                id="calc-Q"
                type="number"
                min={0}
                max={10}
                step={0.1}
                value={base.Q}
                onChange={(e) => updateBaseField('Q', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            {/* R */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="calc-R"
                  className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
                >
                  {isAr ? 'R — المراجعة' : 'R - Revision'}{' '}
                  <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                    {isAr
                      ? '• مراجعات/درس • (المُراجع × المرات) / الإجمالي'
                      : '• revisions / lesson • Unit rule: (Touched × Times)/Total'}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowRevisionHelper((v) => !v)}
                  className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                >
                  {showRevisionHelper
                    ? isAr
                      ? 'إخفاء الحاسبة'
                      : 'Hide helper'
                    : isAr
                      ? 'احسب قاعدة الوحدة'
                      : 'Unit rule helper'}
                </button>
              </div>
              <input
                id="calc-R"
                type="number"
                min={0}
                step={0.1}
                value={base.R}
                onChange={(e) => updateBaseField('R', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              {showRevisionHelper && (
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 grid grid-cols-4 gap-2 items-end text-xs">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {isAr ? 'دروس مُراجعة' : 'Touched'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={revTouched}
                      onChange={(e) => setRevTouched(e.target.value)}
                      className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {isAr ? 'مرات' : 'Times'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={revTimes}
                      onChange={(e) => setRevTimes(e.target.value)}
                      className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {isAr ? 'إجمالي' : 'Total'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={revTotal}
                      onChange={(e) => setRevTotal(e.target.value)}
                      className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const touched = Math.max(0, Number(revTouched) || 0);
                      const times = Math.max(0, Number(revTimes) || 0);
                      const total = Math.max(1, Number(revTotal) || 1);
                      updateBaseField('R', ((touched * times) / total).toFixed(2));
                    }}
                    className="py-1.5 px-2 rounded-lg bg-sky-600 text-white font-semibold hover:bg-sky-500 whitespace-nowrap"
                  >
                    {isAr ? 'تطبيق R' : 'Apply R'}
                  </button>
                </div>
              )}
            </div>

            {/* D */}
            <div className="space-y-1.5">
              <label
                htmlFor="calc-D"
                className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'D — المشتتات والمقاطعات' : 'D - Distraction'}{' '}
                <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                  {isAr ? '• العدد • فتح الهاتف أو المقاطعات' : '• count • Phone unlocks / interruptions'}
                </span>
              </label>
              <input
                id="calc-D"
                type="number"
                min={0}
                step={1}
                value={base.D}
                onChange={(e) => updateBaseField('D', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>
        </div>

        {/* 2. Function 1 Outputs (also editable) */}
        <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-bold text-amber-600 dark:text-amber-400">
            {isAr
              ? '2. مخرجات الدالة الأولى (قابلة للتعديل اليدوي)'
              : '2. Function 1 Outputs (also editable)'}
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* S */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="calc-S"
                  className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
                >
                  {isAr ? 'S — درجة المذاكرة' : 'S - Study Score'}{' '}
                  <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                    {isAr
                      ? '• نقاط • فارغ = تلقائي'
                      : '• points • Empty = auto. Type = override'}
                  </span>
                </label>
                {overrides.S.active && (
                  <button
                    type="button"
                    onClick={() =>
                      setOverrides((prev) => ({
                        ...prev,
                        S: { active: false, text: '' },
                      }))
                    }
                    className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
                  >
                    {isAr ? 'إرجاع للتلقائي' : 'Reset Auto'}
                  </button>
                )}
              </div>
              <input
                id="calc-S"
                type="number"
                step={0.01}
                value={overrides.S.text}
                placeholder={isAr ? 'تلقائي إذا فُرغ' : 'Auto if empty'}
                onChange={(e) => handleOverrideInput('S', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-emerald-500/10 dark:bg-[#1e3a2f] border border-emerald-500/60 text-sm font-mono font-bold tabular-nums text-emerald-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-400"
              />
            </div>

            {/* K */}
            <div className="space-y-1.5">
              <label
                htmlFor="calc-K"
                className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'K — تكلفة الدرس' : 'K - Cost Per Lesson'}{' '}
                <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? '• نقطة/درس • ابدأ بـ 10'
                    : '• points / lesson • K = S / lessons, avg 3d. Start 10'}
                </span>
              </label>
              <input
                id="calc-K"
                type="number"
                min={0.1}
                step={0.1}
                value={base.K}
                onChange={(e) => updateBaseField('K', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            {/* S_lessons */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="calc-Sless"
                  className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
                >
                  {isAr ? 'S_lessons — الدروس المنجزة' : 'S_lessons - Lessons Finished'}{' '}
                  <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                    {isAr ? '• دروس • فارغ = S/K' : '• lessons • Empty = S/K'}
                  </span>
                </label>
                {overrides.Sless.active && (
                  <button
                    type="button"
                    onClick={() =>
                      setOverrides((prev) => ({
                        ...prev,
                        Sless: { active: false, text: '' },
                      }))
                    }
                    className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
                  >
                    {isAr ? 'إرجاع للتلقائي' : 'Reset Auto'}
                  </button>
                )}
              </div>
              <input
                id="calc-Sless"
                type="number"
                step={0.01}
                value={overrides.Sless.text}
                placeholder={isAr ? 'تلقائي إذا فُرغ' : 'Auto if empty'}
                onChange={(e) => handleOverrideInput('Sless', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-emerald-500/10 dark:bg-[#1e3a2f] border border-emerald-500/60 text-sm font-mono font-bold tabular-nums text-emerald-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-400"
              />
            </div>
          </div>
        </div>

        {/* 3. Function 2 Inputs */}
        <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-bold text-amber-600 dark:text-amber-400">
            {isAr ? '3. مدخلات دالة التراكم (Function 2 Inputs)' : '3. Function 2 Inputs'}
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* L */}
            <div className="space-y-1.5">
              <label
                htmlFor="calc-L"
                className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'L — الدروس الجديدة يومياً' : 'L - New Lessons'}{' '}
                <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                  {isAr ? '• درس/يوم' : '• lessons / day'}
                </span>
              </label>
              <input
                id="calc-L"
                type="number"
                min={0}
                step={0.1}
                value={base.L}
                onChange={(e) => updateBaseField('L', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            {/* A0 */}
            <div className="space-y-1.5">
              <label
                htmlFor="calc-A0"
                className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'A₀ — التراكم القديم' : 'A₀ - Old Accumulation'}{' '}
                <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                  {isAr ? '• دروس متراكمة' : '• already piled up'}
                </span>
              </label>
              <input
                id="calc-A0"
                type="number"
                min={0}
                step={0.1}
                value={base.A0}
                onChange={(e) => updateBaseField('A0', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            {/* t */}
            <div className="space-y-1.5">
              <label
                htmlFor="calc-t"
                className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 't — المدة الزمنية' : 't - Time'}{' '}
                <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                  {isAr ? '• أيام' : '• days'}
                </span>
              </label>
              <input
                id="calc-t"
                type="number"
                min={0}
                step={1}
                value={base.t}
                onChange={(e) => updateBaseField('t', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            {/* A(t) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="calc-At"
                  className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
                >
                  {isAr ? 'A(t) — إجمالي التراكم' : 'A(t) - Total Accumulation'}{' '}
                  <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                    {isAr ? '• دروس' : '• lessons'}
                  </span>
                </label>
                {overrides.At.active && (
                  <button
                    type="button"
                    onClick={() =>
                      setOverrides((prev) => ({
                        ...prev,
                        At: { active: false, text: '' },
                      }))
                    }
                    className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
                  >
                    {isAr ? 'إرجاع للتلقائي' : 'Reset Auto'}
                  </button>
                )}
              </div>
              <input
                id="calc-At"
                type="number"
                step={0.01}
                value={overrides.At.text}
                placeholder={isAr ? 'تلقائي إذا فُرغ' : 'Auto if empty'}
                onChange={(e) => handleOverrideInput('At', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-emerald-500/10 dark:bg-[#1e3a2f] border border-emerald-500/60 text-sm font-mono font-bold tabular-nums text-emerald-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-400"
              />
            </div>
          </div>
        </div>

        {/* Action Buttons Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
          <button
            type="button"
            onClick={handleExplicitCalculate}
            className="px-4 py-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-sm transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Calculator className="w-4 h-4 shrink-0" />
            <span>{isAr ? 'احسب + التوصيات' : 'Calculate + Recommendations'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleLoadExample(1)}
            className="px-4 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm transition-colors whitespace-nowrap"
          >
            {isAr ? 'مثال: طالب متفوق' : 'Example: Good Student'}
          </button>

          <button
            type="button"
            onClick={() => handleLoadExample(2)}
            className="px-4 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm transition-colors whitespace-nowrap"
          >
            {isAr ? 'مثال: جلسة سيئة' : 'Example: Bad Session'}
          </button>

          <button
            type="button"
            onClick={handleClearOutputsAndRecalc}
            className="px-4 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 font-bold text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isAr
                ? 'تصفير S / S_lessons / A(t) وإعادة الحساب'
                : 'Clear S / S_lessons / A(t) → Recalc'}
            </span>
          </button>
        </div>

        {calcFeedback && (
          <p className="text-xs text-sky-600 dark:text-sky-400 font-medium">{calcFeedback}</p>
        )}
      </section>

      {/* Results & Trajectory Two-Column Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Verified Math - Step by Step */}
        <section className="interactive-card lg:col-span-6 p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold text-amber-600 dark:text-amber-400">
                {isAr ? 'الحسابات الموثقة خطوة بخطوة' : 'Verified Math — Step By Step'}
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {result.efficiency.toFixed(0)}% {isAr ? 'كفاءة' : 'eff.'}
              </span>
            </div>

            <div className="space-y-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <div>
                {isAr ? 'الساعات الفعالة:' : 'Effective Hours'} ={' '}
                <span className="font-mono tabular-nums">
                  {result.T} × {result.F}/10 × {result.Q}/10
                </span>{' '}
                ={' '}
                <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                  {result.effHours.toFixed(2)}h
                </strong>{' '}
                / {result.T}h
              </div>

              <div>
                {isAr ? 'مكسب المذاكرة:' : 'Study Gain'} ={' '}
                <span className="font-mono tabular-nums">
                  ({result.effHours.toFixed(2)} × {result.revF.toFixed(1)}) / {result.distF}
                </span>{' '}
                ={' '}
                <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                  {result.gain.toFixed(2)}
                </strong>
              </div>

              <div className="pt-1">
                {result.usedSOverride && (
                  <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold mr-1.5">
                    {isAr ? '(تم استخدام S اليدوية) ' : '(Manual S override) '}
                  </span>
                )}
                S = <span className="font-mono tabular-nums">{result.B} + {result.gain.toFixed(2)}</span> ={' '}
                <span className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                  {result.S.toFixed(2)} {isAr ? 'نقطة' : 'points'}
                </span>
              </div>

              <div>
                S<sub>lessons</sub> ={' '}
                <span className="font-mono tabular-nums">
                  {result.S.toFixed(2)} / {result.K}
                </span>{' '}
                ={' '}
                <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                  {result.Sless.toFixed(2)} {isAr ? 'درس' : 'lessons'}
                </strong>
                {result.usedSlessOverride && (
                  <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold ml-1.5">
                    {isAr ? ' (يدوي)' : ' (override)'}
                  </span>
                )}
              </div>

              <div>
                A({result.t}) ={' '}
                <span className="font-mono tabular-nums">
                  {result.A0} + ({result.L} − {result.Sless.toFixed(2)}) × {result.t}
                </span>{' '}
                ={' '}
                <span className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                  {result.At.toFixed(2)} {isAr ? 'درس' : 'lessons'}
                </span>
              </div>
            </div>

            {/* Efficiency Progress Bar */}
            <div className="space-y-1.5 pt-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300">
                  {isAr
                    ? `الكفاءة: ${result.efficiency.toFixed(0)}% من وقتك تحول لتعلّم حقيقي`
                    : `Efficiency: ${result.efficiency.toFixed(0)}% of your time was real learning`}
                </span>
                <span className="font-mono tabular-nums font-bold text-sky-600 dark:text-sky-400">
                  {result.efficiency.toFixed(0)}%
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all duration-200"
                  style={{ width: `${Math.max(0, Math.min(100, result.efficiency))}%` }}
                />
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-700 dark:text-slate-300 space-y-1">
            <div>
              {isAr ? 'للاستقرار بدون زيادة تراكم تحتاج:' : 'To stay stable, need S ='}{' '}
              <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                {result.neededS.toFixed(1)}
              </strong>{' '}
              {isAr ? '/ يوم' : '/ day'} →{' '}
              <strong className="font-mono tabular-nums text-sky-600 dark:text-sky-400">
                {result.neededT.toFixed(1)}h / {isAr ? 'يوم' : 'day'}
              </strong>{' '}
              {isAr ? 'بنفس الجودة والتركيز الحاليين' : 'with your current F, Q, R, D'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {result.daysToZeroBacklog === 0
                ? isAr
                  ? 'التراكم عند الصفر ومعدل الإنجاز يغطي الجديد.'
                  : 'Zero backlog and current pace covers incoming lessons.'
                : result.daysToZeroBacklog !== null
                  ? isAr
                    ? `بالمعدل الحالي سيُصفّى التراكم القديم خلال ${result.daysToZeroBacklog.toFixed(1)} يوم.`
                    : `At current pace, A₀ backlog reaches 0 in ${result.daysToZeroBacklog.toFixed(1)} days.`
                  : isAr
                    ? `التراكم ينمو بمعدل +${Math.max(0, result.dailyNet).toFixed(2)} درس/يوم.`
                    : `Backlog grows by +${Math.max(0, result.dailyNet).toFixed(2)} lessons/day unless S_lessons > L.`}
            </div>
          </div>
        </section>

        {/* Accumulation Trajectory SVG & Biggest Lever Enhancement */}
        <section className="interactive-card lg:col-span-6 p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                {result.dailyNet <= 0 ? (
                  <TrendingDown className="w-5 h-5 text-emerald-500 shrink-0" />
                ) : (
                  <TrendingUp className="w-5 h-5 text-rose-500 shrink-0" />
                )}
                <span>
                  {isAr ? `منحنى التراكم خلال ${chartData.maxDay} يوم` : `Backlog Trajectory (0 → ${chartData.maxDay} Days)`}
                </span>
              </h2>
              <span className={`text-xs font-mono font-bold tabular-nums ${severityTextClass(result.verdictSeverity)}`}>
                {result.dailyNet > 0 ? '+' : ''}
                {result.dailyNet.toFixed(2)} / {isAr ? 'يوم' : 'day'}
              </span>
            </div>

            <div dir="ltr" className="w-full rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2">
              <svg
                viewBox={`0 0 ${chartData.width} ${chartData.height}`}
                className="w-full h-44"
                role="img"
                aria-label="Lesson accumulation trajectory over time"
              >
                {/* Horizontal grid lines */}
                {[0, 0.5, 1].map((frac) => {
                  const yVal = chartData.padT + chartData.plotH * (1 - frac);
                  const labelVal = (chartData.maxAcc * frac).toFixed(1);
                  return (
                    <g key={frac}>
                      <line
                        x1={chartData.padL}
                        y1={yVal}
                        x2={chartData.width - chartData.padR}
                        y2={yVal}
                        stroke="currentColor"
                        className="text-slate-300 dark:text-slate-800"
                        strokeDasharray={frac === 0 ? undefined : '4 4'}
                      />
                      <text
                        x={chartData.padL - 6}
                        y={yVal + 4}
                        textAnchor="end"
                        className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                      >
                        {labelVal}
                      </text>
                    </g>
                  );
                })}

                {/* Area fill */}
                {chartData.areaPath && (
                  <path
                    d={chartData.areaPath}
                    fill={result.dailyNet <= 0 ? 'rgba(16, 185, 129, 0.14)' : 'rgba(244, 63, 94, 0.14)'}
                  />
                )}

                {/* Trend line */}
                {chartData.polylinePoints && (
                  <polyline
                    fill="none"
                    stroke={result.dailyNet <= 0 ? '#10b981' : '#f43f5e'}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={chartData.polylinePoints}
                  />
                )}

                {/* Start & End markers */}
                {chartData.coords.length > 0 && (
                  <>
                    <circle
                      cx={chartData.coords[0].x}
                      cy={chartData.coords[0].y}
                      r="4"
                      fill="#38bdf8"
                    />
                    <circle
                      cx={chartData.coords[chartData.coords.length - 1].x}
                      cy={chartData.coords[chartData.coords.length - 1].y}
                      r="4.5"
                      fill={result.dailyNet <= 0 ? '#10b981' : '#f43f5e'}
                    />
                    <text
                      x={chartData.coords[0].x}
                      y={chartData.height - 8}
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                    >
                      Day 0 ({result.A0})
                    </text>
                    <text
                      x={chartData.coords[chartData.coords.length - 1].x - 16}
                      y={chartData.height - 8}
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                    >
                      Day {chartData.maxDay} ({result.At_calc.toFixed(1)})
                    </text>
                  </>
                )}
              </svg>
            </div>
          </div>

          {/* Biggest Lever What-If Simulator */}
          {result.biggestLever ? (
            <div className="p-3.5 rounded-xl bg-sky-500/8 border border-sky-500/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>{isAr ? 'أعلى تحسين مؤثر الآن' : 'Biggest Single Lever'}</span>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300">
                  {isAr ? result.biggestLever.labelAr : result.biggestLever.labelEn} →{' '}
                  <strong className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                    +{result.biggestLever.gainInLessons.toFixed(2)}{' '}
                    {isAr ? 'درس/جلسة' : 'lessons/session'}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={handlePreviewBiggestLever}
                className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0"
              >
                {isAr ? 'جرّب التحسين' : 'Apply Fix'}
              </button>
            </div>
          ) : preLeverSnapshot ? (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3">
              <span className="text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                {isAr ? 'تم تطبيق التحسين الأعلى أثراً على المدخلات.' : 'Applied top-impact fix to inputs.'}
              </span>
              <button
                type="button"
                onClick={handleUndoLever}
                className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap"
              >
                {isAr ? 'تراجع' : 'Undo'}
              </button>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {isAr
                  ? 'معاملات التركيز والجودة والمشتتات والمراجعة لديك في النطاق القوي بالفعل.'
                  : 'Focus, Quality, Distractions, and Revision are already in the elite zone.'}
              </span>
            </div>
          )}
        </section>
      </div>

      {/* Grade, Verdict & Factor Recommendations */}
      <section className="interactive-card p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Flame className="w-5 h-5 text-amber-500 shrink-0" />
              <span>
                {isAr ? 'التقييم:' : 'Grade:'}{' '}
                <span className={`font-mono tabular-nums ${severityTextClass(result.gradeSeverity)}`}>
                  {isAr ? result.gradeLabelAr : result.gradeLabelEn} ({result.score}/100)
                </span>
              </span>
            </h2>
            <p className={`text-sm sm:text-base font-bold ${severityTextClass(result.verdictSeverity)}`}>
              {isAr ? result.verdictAr : result.verdictEn}
            </p>
          </div>

          <div className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-mono tabular-nums">
            {isAr
              ? `تُنجز ${result.Sless.toFixed(2)}/يوم · المطلوب ${result.L} · الصافي ${result.dailyNet > 0 ? '+' : ''}${result.dailyNet.toFixed(2)}/يوم`
              : `Finish ${result.Sless.toFixed(2)}/d · New ${result.L}/d · Net ${result.dailyNet > 0 ? '+' : ''}${result.dailyNet.toFixed(2)}/d`}
          </div>
        </div>

        {/* Recommendations Grid (clean hairline borders, explicit state text + icon, zero border-l-4) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {result.recommendations.map((rec) => (
            <div
              key={rec.id}
              className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  {rec.severity === 'good' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : rec.severity === 'warn' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                  )}
                  <span>{isAr ? rec.titleAr : rec.titleEn}</span>
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold border shrink-0 ${severityBadgeClasses(
                    rec.severity
                  )}`}
                >
                  {severityLabel(rec.severity, lang)}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {isAr ? rec.detailAr : rec.detailEn}
              </p>
            </div>
          ))}
        </div>

        {/* Do Tomorrow Plan */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <ArrowRight className={`w-4 h-4 text-sky-500 shrink-0 ${isAr ? '-scale-x-100' : ''}`} />
            <span>{isAr ? 'خطة الغد العملية:' : 'Do Tomorrow:'}</span>
          </h3>
          <ol className="list-decimal list-inside space-y-1 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
            <li>
              {result.D > 3
                ? isAr
                  ? 'عالج D: ضع الهاتف في غرفة أخرى أثناء الجلسة.'
                  : 'Fix D: Phone in another room.'
                : isAr
                  ? 'حافظ على انخفاض المشتتات D.'
                  : 'Keep D low.'}
            </li>
            <li>
              {result.Q < 8
                ? isAr
                  ? 'ارفع Q: حل 3 مسائل بدون النظر إلى الحل.'
                  : 'Fix Q: Solve 3 without looking.'
                : isAr
                  ? 'حافظ على ارتفاع الجودة Q.'
                  : 'Keep Q high.'}
            </li>
            <li>
              {result.R < 1
                ? isAr
                  ? 'عالج R: أضف 10 دقائق مراجعة ليلية للوحدة.'
                  : 'Fix R: 10-min night revision.'
                : isAr
                  ? 'حافظ على استمرار المراجعة R.'
                  : 'Keep R high.'}
            </li>
            <li>
              {isAr ? 'ذاكر ' : 'Study '}
              <strong className="font-mono tabular-nums text-sky-600 dark:text-sky-400">
                {result.neededT.toFixed(1)}h
              </strong>{' '}
              {isAr ? 'بهذه الجودة للحفاظ على استقرار المنهج.' : 'with this quality to stay stable.'}
            </li>
          </ol>
        </div>
      </section>

      {/* Daily Tracker - Same Variables (persisted in localStorage['studyDays']) */}
      <section className="interactive-card p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-sky-600 dark:text-sky-400 flex items-center gap-2">
              <History className="w-5 h-5 shrink-0" />
              <span>{isAr ? 'المتابع اليومي — نفس المتغيرات' : 'Daily Tracker — Same Variables'}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isAr
                ? 'سجّل جلساتك اليومية وارجع لأي جلسة لإعادة تحميلها في الحاسبة'
                : 'Log daily sessions in browser storage and reload any day back into the calculator'}
            </p>
          </div>

          <button
            type="button"
            onClick={handleCopyCalculatorToTracker}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Copy className="w-3.5 h-3.5 text-sky-500 shrink-0" />
            <span>{isAr ? 'نسخ قيم الحاسبة' : 'Copy from Calculator'}</span>
          </button>
        </div>

        <form onSubmit={handleSaveDay} className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="col-span-2 sm:col-span-2">
              <label
                htmlFor="tracker-date"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
              >
                {isAr ? 'التاريخ' : 'Date'}
              </label>
              <input
                id="tracker-date"
                type="date"
                value={tracker.date}
                onChange={(e) => setTracker((prev) => ({ ...prev, date: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div className="col-span-2 sm:col-span-3">
              <label
                htmlFor="tracker-subj"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
              >
                {isAr ? 'المادة' : 'Subject'}
              </label>
              <input
                id="tracker-subj"
                list="meridian-subjects-list"
                value={tracker.subj}
                onChange={(e) => setTracker((prev) => ({ ...prev, subj: e.target.value }))}
                placeholder={isAr ? 'مثال: الرياضيات' : 'Math'}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <datalist id="meridian-subjects-list">
                {subjectSuggestions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>

            {(
              [
                { key: 'B', label: 'B' },
                { key: 'T', label: 'T (h)' },
                { key: 'F', label: 'F' },
                { key: 'Q', label: 'Q' },
                { key: 'R', label: 'R' },
                { key: 'D', label: 'D' },
                { key: 'K', label: 'K' },
                { key: 'L', label: 'L' },
              ] as const
            ).map((field) => (
              <div key={field.key}>
                <label
                  htmlFor={`tracker-${field.key}`}
                  className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
                >
                  {field.label}
                </label>
                <input
                  id={`tracker-${field.key}`}
                  type="number"
                  step="any"
                  value={tracker[field.key]}
                  onChange={(e) =>
                    setTracker((prev) => ({ ...prev, [field.key]: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            ))}
          </div>

          <button
            type="submit"
            className="w-full py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm transition-colors flex items-center justify-center gap-2"
          >
            <Save className="w-4 h-4 shrink-0" />
            <span>{isAr ? 'حفظ جلسة اليوم' : 'Save Today'}</span>
          </button>
        </form>

        {savedNotice && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{savedNotice}</span>
          </div>
        )}

        {/* Rolling Averages Summary */}
        {trackerAverages && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800 font-mono tabular-nums">
            <span className="inline-flex items-center gap-1 font-sans font-semibold text-slate-700 dark:text-slate-300">
              <Info className="w-3.5 h-3.5 text-sky-500" />
              {isAr ? `متوسط ${trackerAverages.count} جلسات:` : `Avg (${trackerAverages.count} days):`}
            </span>
            {trackerAverages.avgT !== null && <span>T={trackerAverages.avgT.toFixed(1)}h</span>}
            {trackerAverages.avgF !== null && <span>· F={trackerAverages.avgF.toFixed(1)}</span>}
            {trackerAverages.avgQ !== null && <span>· Q={trackerAverages.avgQ.toFixed(1)}</span>}
            {trackerAverages.avgD !== null && <span>· D={trackerAverages.avgD.toFixed(1)}</span>}
          </div>
        )}

        {/* History List */}
        {history.length > 0 && (
          <div className="space-y-2.5 pt-2">
            <h3 className="text-sm font-bold text-amber-600 dark:text-amber-400">
              {isAr ? 'السجل المحفوظ' : 'History'}
            </h3>
            <div className="space-y-2">
              {history.slice(0, 12).map((entry) => (
                <div
                  key={entry.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                      <span className="font-mono tabular-nums text-sky-600 dark:text-sky-400">
                        {entry.date}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{entry.subj}</span>
                      {typeof entry.Sless === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                            {entry.Sless} {isAr ? 'درس' : 'lessons'}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-2.5">
                      <span>B={entry.B !== '' ? entry.B : '-'}</span>
                      <span>T={entry.T !== '' ? entry.T : '-'}</span>
                      <span>F={entry.F !== '' ? entry.F : '-'}</span>
                      <span>Q={entry.Q !== '' ? entry.Q : '-'}</span>
                      <span>R={entry.R !== '' ? entry.R : '-'}</span>
                      <span>D={entry.D !== '' ? entry.D : '-'}</span>
                      <span>K={entry.K !== '' ? entry.K : '-'}</span>
                      <span>L={entry.L !== '' ? entry.L : '-'}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleLoadHistoryIntoCalc(entry)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/30 font-semibold hover:bg-sky-500/20 transition-colors whitespace-nowrap"
                    >
                      <Upload className="w-3 h-3" />
                      <span>{isAr ? 'تحميل للحاسبة' : 'Load'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteHistoryEntry(entry.id)}
                      aria-label={`Delete ${entry.subj} ${entry.date}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
