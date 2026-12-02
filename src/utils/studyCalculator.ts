export interface StudyCalcInputs {
  B: number | null;
  T: number | null;
  F: number | null;
  Q: number | null;
  R: number | null;
  D: number | null;
  K: number | null;
  L: number | null;
  A0: number | null;
  t: number | null;
  S_override: number | null;
  Sless_override: number | null;
  At_override: number | null;
}

export type CalcSeverity = 'good' | 'warn' | 'bad';

export interface CalcRecommendation {
  id: string;
  severity: CalcSeverity;
  titleEn: string;
  detailEn: string;
  titleAr: string;
  detailAr: string;
}

export interface TrajectoryPoint {
  day: number;
  accumulation: number;
}

export interface LeverInsight {
  variable: 'D' | 'F' | 'Q' | 'R';
  currentVal: number;
  targetVal: number;
  projectedS: number;
  projectedSless: number;
  gainInLessons: number;
  labelEn: string;
  labelAr: string;
}

export interface StudyCalcResult {
  B: number;
  T: number;
  F: number;
  Q: number;
  R: number;
  D: number;
  K: number;
  L: number;
  A0: number;
  t: number;
  focusF: number;
  qualityF: number;
  revF: number;
  distF: number;
  effHours: number;
  gain: number;
  S_calc: number;
  S: number;
  usedSOverride: boolean;
  Sless_calc: number;
  Sless: number;
  usedSlessOverride: boolean;
  At_calc: number;
  At: number;
  usedAtOverride: boolean;
  dailyNet: number;
  efficiency: number;
  neededS: number;
  neededT: number;
  daysToZeroBacklog: number | null;
  score: number;
  gradeLetter: 'A' | 'B' | 'C' | 'D' | 'F';
  gradeLabelEn: string;
  gradeLabelAr: string;
  gradeSeverity: CalcSeverity;
  verdictSeverity: CalcSeverity;
  verdictEn: string;
  verdictAr: string;
  recommendations: CalcRecommendation[];
  trajectory: TrajectoryPoint[];
  biggestLever: LeverInsight | null;
}

export interface DailyStudyLogEntry {
  id: string;
  date: string;
  subj: string;
  B: number | '';
  T: number | '';
  F: number | '';
  Q: number | '';
  R: number | '';
  D: number | '';
  K: number | '';
  L: number | '';
  S?: number;
  Sless?: number;
}

export const STUDY_DAYS_STORAGE_KEY = 'studyDays';

export function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function parseOptionalNum(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function computeStudySystem(inputs: StudyCalcInputs): StudyCalcResult {
  const B = clampNumber(inputs.B ?? 0, 0, 10);
  const T = Math.max(0, inputs.T ?? 0);
  const F = clampNumber(inputs.F ?? 0, 0, 10);
  const Q = clampNumber(inputs.Q ?? 0, 0, 10);
  const R = Math.max(0, inputs.R ?? 0);
  const D = Math.max(0, inputs.D ?? 0);
  const K = inputs.K === null || inputs.K <= 0 ? 10 : inputs.K;
  const L = Math.max(0, inputs.L ?? 0);
  const A0 = Math.max(0, inputs.A0 ?? 0);
  const t = Math.max(0, inputs.t ?? 0);

  const focusF = F / 10;
  const qualityF = Q / 10;
  const revF = 1 + R;
  const distF = 1 + D;
  const effHours = T * focusF * qualityF;
  const gain = (effHours * revF) / distF;
  const S_calc = B + gain;

  const usedSOverride = inputs.S_override !== null;
  const S = usedSOverride && inputs.S_override !== null ? inputs.S_override : S_calc;

  const Sless_calc = S / K;
  const usedSlessOverride = inputs.Sless_override !== null;
  const Sless =
    usedSlessOverride && inputs.Sless_override !== null
      ? inputs.Sless_override
      : Sless_calc;

  const rawAtCalc = A0 + (L - Sless) * t;
  const At_calc = rawAtCalc < 0 ? 0 : rawAtCalc;
  const usedAtOverride = inputs.At_override !== null;
  const At =
    usedAtOverride && inputs.At_override !== null ? inputs.At_override : At_calc;

  const dailyNet = L - Sless;
  const efficiency = T > 0 ? (gain / T) * 100 : 0;
  const neededS = L * K;
  const denom = focusF * qualityF * revF;
  const neededT = denom > 0 ? Math.max(0, ((neededS - B) * distF) / denom) : 0;

  let daysToZeroBacklog: number | null = null;
  if (A0 <= 0 && dailyNet <= 0) {
    daysToZeroBacklog = 0;
  } else if (dailyNet < 0) {
    daysToZeroBacklog = A0 / Math.abs(dailyNet);
  }

  let score = 0;
  let verdictSeverity: CalcSeverity = 'good';
  let verdictEn = '';
  let verdictAr = '';

  if (dailyNet <= -0.5) {
    verdictEn = 'EXCELLENT - Beating the system';
    verdictAr = 'ممتاز — أنت تتفوق على تراكم المنهج يومياً';
    verdictSeverity = 'good';
    score += 40;
  } else if (dailyNet <= 0) {
    verdictEn = 'GOOD - Stable, no accumulation';
    verdictAr = 'جيد — وضع مستقر بدون زيادة في التراكم';
    verdictSeverity = 'good';
    score += 32;
  } else if (dailyNet <= 1) {
    verdictEn = 'WARNING - Slow accumulation';
    verdictAr = 'تحذير — هناك تراكم بطيء يتزايد يومياً';
    verdictSeverity = 'warn';
    score += 18;
  } else {
    verdictEn = 'DANGER - Accumulation exploding';
    verdictAr = 'خطر — التراكم يتضاعف بسرعة ويحتاج تدخلاً فورياً';
    verdictSeverity = 'bad';
    score += 5;
  }

  const recommendations: CalcRecommendation[] = [];

  if (F >= 8) {
    recommendations.push({
      id: 'focus',
      severity: 'good',
      titleEn: 'Focus great',
      detailEn: `F=${F}/10. Keep it.`,
      titleAr: 'التركيز ممتاز',
      detailAr: `التركيز ${F}/10. حافظ على هذا المستوى.`,
    });
    score += 15;
  } else if (F >= 5) {
    const lostPct = Math.round((1 - focusF) * 100);
    recommendations.push({
      id: 'focus',
      severity: 'warn',
      titleEn: 'Focus average - fix this',
      detailEn: `F=${F}/10. You lost ${lostPct}% to mind-wandering. Use 25-min timer, phone in another room.`,
      titleAr: 'التركيز متوسط — يحتاج تحسيناً',
      detailAr: `التركيز ${F}/10. فقدت ${lostPct}% بسبب الشرود. استخدم مؤقت 25 دقيقة وأبعد الهاتف.`,
    });
    score += 7;
  } else {
    recommendations.push({
      id: 'focus',
      severity: 'bad',
      titleEn: 'Focus BAD - biggest problem',
      detailEn: `F=${F}/10. You sat ${T}h but only ${effHours.toFixed(2)}h was real. Phone away + 1 task only.`,
      titleAr: 'التركيز ضعيف جداً — المشكلة الأكبر',
      detailAr: `التركيز ${F}/10. جلست ${T} ساعة لكن الفعلي ${effHours.toFixed(2)} ساعة فقط. أغلق المشتتات وركز على مهمة واحدة.`,
    });
    score += 2;
  }

  if (Q >= 8) {
    recommendations.push({
      id: 'quality',
      severity: 'good',
      titleEn: 'Quality excellent',
      detailEn: `Q=${Q}/10. Solving / teaching, not reading.`,
      titleAr: 'جودة المذاكرة ممتازة',
      detailAr: `الجودة ${Q}/10. تعتمد على الحل والشرح وليس القراءة السلبية.`,
    });
    score += 15;
  } else if (Q >= 5) {
    recommendations.push({
      id: 'quality',
      severity: 'warn',
      titleEn: 'Quality okay, upgrade it',
      detailEn: `Q=${Q}/10. Solve 3 problems WITHOUT looking, then teach out loud → Q to 8+.`,
      titleAr: 'الجودة مقبولة — ارفعها للـ 8+',
      detailAr: `الجودة ${Q}/10. حل 3 مسائل بدون النظر للحل ثم اشرح الفكرة بصوت عالٍ.`,
    });
    score += 7;
  } else {
    recommendations.push({
      id: 'quality',
      severity: 'bad',
      titleEn: 'Quality BAD - just reading',
      detailEn: `Q=${Q}/10. Reading feels like learning but gives ~0. Solve 1 problem alone > 1h reading.`,
      titleAr: 'الجودة منخفضة — قراءة سلبية فقط',
      detailAr: `الجودة ${Q}/10. القراءة تعطي وهماً بالفهم. حل مسألة واحدة بمفردك أفضل من ساعة قراءة.`,
    });
    score += 2;
  }

  if (D === 0) {
    recommendations.push({
      id: 'distraction',
      severity: 'good',
      titleEn: 'Zero distractions - perfect',
      detailEn: 'D=0.',
      titleAr: 'انعدام المقاطعات — مثالي',
      detailAr: 'D=0 مقاطعات.',
    });
    score += 10;
  } else if (D <= 3) {
    recommendations.push({
      id: 'distraction',
      severity: 'good',
      titleEn: 'Distractions controlled',
      detailEn: `D=${D}. Keep phone in another room.`,
      titleAr: 'المشتتات تحت السيطرة',
      detailAr: `المقاطعات ${D}. استمر في إبعاد الهاتف.`,
    });
    score += 7;
  } else if (D <= 8) {
    const lostDiv = Math.round((1 - 1 / (1 + D)) * 100);
    recommendations.push({
      id: 'distraction',
      severity: 'warn',
      titleEn: 'Distractions hurting you',
      detailEn: `D=${D} divided your score by ${1 + D}. You lost ~${lostDiv}%. Airplane mode.`,
      titleAr: 'المشتتات تستنزف نتيجتك',
      detailAr: `المقاطعات ${D} قسمت جهدك على ${1 + D} (فقدت ~${lostDiv}%). فعّل وضع الطيران.`,
    });
    score += 3;
  } else {
    recommendations.push({
      id: 'distraction',
      severity: 'bad',
      titleEn: 'Phone destroying study',
      detailEn: `D=${D}! Score divided by ${1 + D}. Fix D BEFORE longer hours.`,
      titleAr: 'الهاتف يدمّر جلسة المذاكرة',
      detailAr: `D=${D}! الجهد قُسم على ${1 + D}. عالج المشتتات قبل زيادة ساعات المذاكرة.`,
    });
  }

  if (R >= 1.5) {
    recommendations.push({
      id: 'revision',
      severity: 'good',
      titleEn: 'Revision strong',
      detailEn: `R=${R}. Good multiplier.`,
      titleAr: 'المراجعة قوية',
      detailAr: `المراجعة ${R}. معامل تضاعف ممتاز.`,
    });
    score += 10;
  } else if (R >= 0.5) {
    recommendations.push({
      id: 'revision',
      severity: 'warn',
      titleEn: 'Revision low',
      detailEn: `R=${R}. Add 10-min night revision of whole unit.`,
      titleAr: 'المراجعة منخفضة نسبياً',
      detailAr: `المراجعة ${R}. أضف 10 دقائق مراجعة ليلية سريعة للوحدة.`,
    });
    score += 5;
  } else {
    recommendations.push({
      id: 'revision',
      severity: 'bad',
      titleEn: 'No revision - will forget 70%',
      detailEn: `R=${R}. Do 1 revision tonight, even 10 mins.`,
      titleAr: 'لا توجد مراجعة — خطر نسيان 70%',
      detailAr: `المراجعة ${R}. راجع الدرس الليلة ولو لمدة 10 دقائق.`,
    });
  }

  if (T === 0) {
    recommendations.push({
      id: 'time',
      severity: 'bad',
      titleEn: 'You studied 0 hours',
      detailEn: 'T=0, S = B only.',
      titleAr: 'لم تذاكر أي ساعات بعد',
      detailAr: 'T=0، لذا الناتج يعتمد على المعرفة المسبقة B فقط.',
    });
  } else if (T > 4 && efficiency < 30) {
    recommendations.push({
      id: 'efficiency',
      severity: 'warn',
      titleEn: 'Long but not smart',
      detailEn: `${T}h at ${efficiency.toFixed(0)}% efficiency. Don't add hours, fix F, Q, D.`,
      titleAr: 'ساعات طويلة بكفاءة منخفضة',
      detailAr: `${T} ساعات بكفاءة ${efficiency.toFixed(0)}%. لا تزد الساعات، بل أصلح التركيز والجودة والمشتتات.`,
    });
  }

  if (B >= 8) {
    recommendations.push({
      id: 'base',
      severity: 'good',
      titleEn: 'You already know this',
      detailEn: `B=${B}. Skip re-study, just test and move on.`,
      titleAr: 'معرفتك المسبقة قوية بالفعل',
      detailAr: `B=${B}. لا تضيّع وقتاً في إعادة الشرح، اختبر نفسك وانتقل للتالي.`,
    });
  }

  const finalScore = clampNumber(Math.round(score), 0, 100);
  let gradeLetter: StudyCalcResult['gradeLetter'] = 'F';
  let gradeLabelEn = 'F - System Failing';
  let gradeLabelAr = 'F — النظام ينهار ويحتاج تعديلاً';
  let gradeSeverity: CalcSeverity = 'bad';

  if (finalScore >= 85) {
    gradeLetter = 'A';
    gradeLabelEn = 'A - Elite';
    gradeLabelAr = 'A — أداء متفوق';
    gradeSeverity = 'good';
  } else if (finalScore >= 70) {
    gradeLetter = 'B';
    gradeLabelEn = 'B - Strong';
    gradeLabelAr = 'B — أداء قوي';
    gradeSeverity = 'good';
  } else if (finalScore >= 50) {
    gradeLetter = 'C';
    gradeLabelEn = 'C - Average, Fixable';
    gradeLabelAr = 'C — متوسط وقابل للتحسين';
    gradeSeverity = 'warn';
  } else if (finalScore >= 30) {
    gradeLetter = 'D';
    gradeLabelEn = 'D - Weak, Needs Change';
    gradeLabelAr = 'D — ضعيف ويحتاج تغييراً';
    gradeSeverity = 'bad';
  }

  const horizonDays = Math.max(1, Math.min(60, Math.round(t) || 7));
  const trajectory: TrajectoryPoint[] = [];
  for (let day = 0; day <= horizonDays; day += 1) {
    trajectory.push({
      day,
      accumulation: Math.max(0, Number((A0 + (L - Sless) * day).toFixed(2))),
    });
  }

  // Sensitivity analysis: identify highest-leverage realistic improvement
  let biggestLever: LeverInsight | null = null;
  if (T > 0 && !usedSOverride && !usedSlessOverride) {
    const candidates: LeverInsight[] = [];
    const sim = (nF: number, nQ: number, nR: number, nD: number) => {
      const sVal = B + (T * (nF / 10) * (nQ / 10) * (1 + nR)) / (1 + nD);
      return { sVal, lessVal: sVal / K };
    };

    if (D > 0) {
      const { sVal, lessVal } = sim(F, Q, R, 0);
      candidates.push({
        variable: 'D',
        currentVal: D,
        targetVal: 0,
        projectedS: sVal,
        projectedSless: lessVal,
        gainInLessons: lessVal - Sless_calc,
        labelEn: `Eliminate distractions (D: ${D} → 0)`,
        labelAr: `إلغاء المقاطعات (D: ${D} ← 0)`,
      });
    }
    if (F < 9) {
      const { sVal, lessVal } = sim(9, Q, R, D);
      candidates.push({
        variable: 'F',
        currentVal: F,
        targetVal: 9,
        projectedS: sVal,
        projectedSless: lessVal,
        gainInLessons: lessVal - Sless_calc,
        labelEn: `Raise Focus to 9/10 (F: ${F} → 9)`,
        labelAr: `رفع التركيز إلى 9/10 (F: ${F} ← 9)`,
      });
    }
    if (Q < 9) {
      const { sVal, lessVal } = sim(F, 9, R, D);
      candidates.push({
        variable: 'Q',
        currentVal: Q,
        targetVal: 9,
        projectedS: sVal,
        projectedSless: lessVal,
        gainInLessons: lessVal - Sless_calc,
        labelEn: `Upgrade Quality via active solving (Q: ${Q} → 9)`,
        labelAr: `رفع الجودة بالحل الفعلي (Q: ${Q} ← 9)`,
      });
    }
    if (R < 1.5) {
      const targetR = 1.5;
      const { sVal, lessVal } = sim(F, Q, targetR, D);
      candidates.push({
        variable: 'R',
        currentVal: R,
        targetVal: targetR,
        projectedS: sVal,
        projectedSless: lessVal,
        gainInLessons: lessVal - Sless_calc,
        labelEn: `Increase Revision multiplier (R: ${R} → ${targetR})`,
        labelAr: `زيادة المراجعة إلى ${targetR} (R: ${R} ← ${targetR})`,
      });
    }

    candidates.sort((a, b) => b.gainInLessons - a.gainInLessons);
    if (candidates[0] && candidates[0].gainInLessons > 0.01) {
      biggestLever = candidates[0];
    }
  }

  return {
    B,
    T,
    F,
    Q,
    R,
    D,
    K,
    L,
    A0,
    t,
    focusF,
    qualityF,
    revF,
    distF,
    effHours,
    gain,
    S_calc,
    S,
    usedSOverride,
    Sless_calc,
    Sless,
    usedSlessOverride,
    At_calc,
    At,
    usedAtOverride,
    dailyNet,
    efficiency,
    neededS,
    neededT,
    daysToZeroBacklog,
    score: finalScore,
    gradeLetter,
    gradeLabelEn,
    gradeLabelAr,
    gradeSeverity,
    verdictSeverity,
    verdictEn,
    verdictAr,
    recommendations,
    trajectory,
    biggestLever,
  };
}

export function loadDailyStudyLogs(): DailyStudyLogEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STUDY_DAYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => ({
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id
            : `day_${idx}_${String(item.date || '')}`,
        date: typeof item.date === 'string' ? item.date : '',
        subj: typeof item.subj === 'string' ? item.subj : '',
        B: typeof item.B === 'number' ? item.B : '',
        T: typeof item.T === 'number' ? item.T : '',
        F: typeof item.F === 'number' ? item.F : '',
        Q: typeof item.Q === 'number' ? item.Q : '',
        R: typeof item.R === 'number' ? item.R : '',
        D: typeof item.D === 'number' ? item.D : '',
        K: typeof item.K === 'number' ? item.K : '',
        L: typeof item.L === 'number' ? item.L : '',
        S: typeof item.S === 'number' ? item.S : undefined,
        Sless: typeof item.Sless === 'number' ? item.Sless : undefined,
      }));
  } catch {
    return [];
  }
}

export function persistDailyStudyLogs(entries: DailyStudyLogEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STUDY_DAYS_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors
  }
}
