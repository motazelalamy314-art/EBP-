import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Timer,
} from 'lucide-react';
import {
  POMODORO_ANIMATION_OPTIONS,
  PomodoroAnimation,
  readPomodoroAnimationPreference,
  savePomodoroAnimationPreference,
  type PomodoroAnimationType,
} from '../components/PomodoroAnimation';
import {
  CURATED_THEME_PRESETS,
  createDefaultThemeConfig,
  createThemeConfigFromPreset,
  deriveBorderColor,
  deriveCustomAccentHover,
  deriveSecondaryTextColor,
  deriveSurfaceColor,
  getContrastTextColor,
  isLightColor,
  isValidHexColor,
  type ThemeColors,
  type ThemeConfig,
  type ThemePresetDefinition,
} from '../utils/themeManager';

interface ThemesPageProps {
  themeConfig: ThemeConfig;
  onChangeThemeConfig: (nextConfig: ThemeConfig) => void;
  onResetTheme: () => void;
}

type EditableColorKey = 'accent' | 'bgMain' | 'bgCard' | 'textPrimary';

interface CustomColorControlMeta {
  key: EditableColorKey;
  labelAr: string;
  hintAr: string;
  cssVarName: string;
}

const CUSTOM_COLOR_CONTROLS: CustomColorControlMeta[] = [
  {
    key: 'accent',
    labelAr: 'اللون الأساسي (Primary Accent)',
    hintAr: 'لون الأزرار الرئيسية، التبويبات النشطة، وأشرطة التقدم.',
    cssVarName: '--color-accent',
  },
  {
    key: 'bgMain',
    labelAr: 'خلفية الصفحة (Background)',
    hintAr: 'الخلفية العامة لمنصة المذاكرة مع ضبط السطوع التلقائي.',
    cssVarName: '--color-bg-main',
  },
  {
    key: 'bgCard',
    labelAr: 'خلفية البطاقات (Card Surface)',
    hintAr: 'خلفية بطاقات الدروس ولوحات التحكم والنماذج.',
    cssVarName: '--color-bg-card',
  },
  {
    key: 'textPrimary',
    labelAr: 'لون النصوص (Text Color)',
    hintAr: 'لون العناوين والنصوص الأساسية لضمان راحة القراءة.',
    cssVarName: '--color-text-primary',
  },
];

export const ThemesPage: React.FC<ThemesPageProps> = ({
  themeConfig,
  onChangeThemeConfig,
  onResetTheme,
}) => {
  const [hexDrafts, setHexDrafts] = useState<Record<EditableColorKey, string>>({
    accent: themeConfig.colors.accent,
    bgMain: themeConfig.colors.bgMain,
    bgCard: themeConfig.colors.bgCard,
    textPrimary: themeConfig.colors.textPrimary,
  });
  const [previewSampleDone, setPreviewSampleDone] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string>('');
  const [pomodoroAnimation, setPomodoroAnimation] = useState<PomodoroAnimationType>(() =>
    readPomodoroAnimationPreference()
  );
  const [animationPreviewMode, setAnimationPreviewMode] = useState<'auto' | 'focus' | 'break'>('auto');

  useEffect(() => {
    setHexDrafts({
      accent: themeConfig.colors.accent,
      bgMain: themeConfig.colors.bgMain,
      bgCard: themeConfig.colors.bgCard,
      textPrimary: themeConfig.colors.textPrimary,
    });
  }, [themeConfig.colors]);

  const handleApplyPreset = (preset: ThemePresetDefinition) => {
    const next = createThemeConfigFromPreset(preset.id);
    onChangeThemeConfig(next);
    setStatusNotice(`تم تطبيق مظهر «${preset.nameAr}» وحفظه في المتصفح.`);
  };

  const handleSelectPomodoroAnimation = (nextType: PomodoroAnimationType) => {
    setPomodoroAnimation(nextType);
    savePomodoroAnimationPreference(nextType);
    const chosen = POMODORO_ANIMATION_OPTIONS.find((opt) => opt.id === nextType);
    setStatusNotice(
      `تم حفظ حركة مؤقت التركيز: «${chosen?.labelAr || nextType}». ستظهر داخل بطاقة البومودورو في لوحة التحكم.`
    );
  };

  const applyCustomField = (key: EditableColorKey, hexValue: string) => {
    const cleanHex = hexValue.trim().toLowerCase();
    if (!isValidHexColor(cleanHex)) return;

    const prevColors = themeConfig.colors;
    const updatedColors: ThemeColors = {
      ...prevColors,
      [key]: cleanHex,
    };

    if (key === 'accent') {
      updatedColors.accentHover = deriveCustomAccentHover(cleanHex);
    }
    if (key === 'bgMain' || key === 'bgCard') {
      updatedColors.bgSurface = deriveSurfaceColor(
        updatedColors.bgMain,
        updatedColors.bgCard
      );
      updatedColors.border = deriveBorderColor(
        updatedColors.bgCard,
        updatedColors.textPrimary
      );
      updatedColors.textSecondary = deriveSecondaryTextColor(
        updatedColors.bgMain,
        updatedColors.textPrimary
      );
    }
    if (key === 'textPrimary') {
      updatedColors.textSecondary = deriveSecondaryTextColor(
        updatedColors.bgMain,
        cleanHex
      );
      updatedColors.border = deriveBorderColor(updatedColors.bgCard, cleanHex);
    }

    onChangeThemeConfig({
      presetId: 'custom',
      colors: updatedColors,
      updatedAt: new Date().toISOString(),
    });
    setStatusNotice('تم تحديث الألوان المخصصة فوراً.');
  };

  const handleHexTextChange = (key: EditableColorKey, rawValue: string) => {
    const normalizedInput = rawValue.startsWith('#') ? rawValue : `#${rawValue}`;
    setHexDrafts((prev) => ({ ...prev, [key]: normalizedInput }));
    if (isValidHexColor(normalizedInput)) {
      applyCustomField(key, normalizedInput);
    }
  };

  const handleReset = () => {
    onResetTheme();
    const def = createDefaultThemeConfig();
    setHexDrafts({
      accent: def.colors.accent,
      bgMain: def.colors.bgMain,
      bgCard: def.colors.bgCard,
      textPrimary: def.colors.textPrimary,
    });
    setStatusNotice('تمت استعادة الوضع الليلي الافتراضي بنجاح.');
  };

  const isLightActive = isLightColor(themeConfig.colors.bgMain);
  const accentContrast = getContrastTextColor(themeConfig.colors.accent);
  const activePresetLabel =
    CURATED_THEME_PRESETS.find((p) => p.id === themeConfig.presetId)?.nameAr ||
    'مظهر مخصص يدوياً';

  return (
    <div className="space-y-8 max-w-6xl">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <Palette className="w-6 h-6 text-indigo-500 shrink-0" />
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              المظاهر والألوان
            </h1>
          </div>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            خصّص ألوان المنصة بالكامل من القوالب الجاهزة أو اصنع طابعك اللوني الخاص مع معاينة فورية.
          </p>
          <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
            المظهر النشط الآن: <span className="text-indigo-500">{activePresetLabel}</span>
            <span className="mx-2">·</span>
            <span>{isLightActive ? 'نمط نهاري' : 'نمط ليلي'}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          data-testid="reset-theme-button"
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors shrink-0 whitespace-nowrap"
        >
          <RotateCcw className="w-4 h-4" />
          <span>استعادة الوضع الافتراضي</span>
        </button>
      </header>

      {statusNotice && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl border border-indigo-500/40 bg-indigo-600/10 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2"
        >
          <Sparkles className="w-4 h-4 text-indigo-500 shrink-0" />
          <span>{statusNotice}</span>
        </div>
      )}

      {/* Curated Presets Grid */}
      <section aria-labelledby="presets-heading" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2
              id="presets-heading"
              className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white"
            >
              قوالب المظاهر الجاهزة
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              اختر مظهراً بضغطة واحدة لتطبيقه على جميع صفحات المنصة مع الحفاظ على ورقة الطباعة البيضاء.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {CURATED_THEME_PRESETS.map((preset) => {
            const isSelected = themeConfig.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyPreset(preset)}
                data-testid={`theme-preset-${preset.id}`}
                aria-pressed={isSelected}
                className={`interactive-card text-right rounded-2xl p-4 sm:p-5 bg-white dark:bg-slate-900 border transition-all flex flex-col justify-between gap-4 ${
                  isSelected
                    ? 'border-indigo-500 ring-2 ring-indigo-500/35'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                {/* Live Mini Preview Strip inside Preset Card */}
                <div
                  data-theme-swatch="true"
                  style={{
                    backgroundColor: preset.colors.bgMain,
                    borderColor: preset.colors.border,
                  }}
                  className="w-full rounded-xl border p-3 flex items-center justify-between gap-3"
                >
                  <div
                    data-theme-swatch="true"
                    style={{
                      backgroundColor: preset.colors.bgCard,
                      borderColor: preset.colors.border,
                    }}
                    className="flex-1 rounded-lg border px-3 py-2 flex items-center justify-between gap-2 min-w-0"
                  >
                    <div className="min-w-0">
                      <div
                        data-theme-preview-ignore="true"
                        style={{ color: preset.colors.textPrimary }}
                        className="text-xs font-bold truncate"
                      >
                        مرجع الدرس
                      </div>
                      <div
                        data-theme-preview-ignore="true"
                        style={{ color: preset.colors.textSecondary }}
                        className="text-[11px] truncate"
                      >
                        {preset.nameEn}
                      </div>
                    </div>
                    <span
                      data-theme-swatch="true"
                      style={{
                        backgroundColor: preset.colors.accent,
                        color: getContrastTextColor(preset.colors.accent),
                      }}
                      className="px-2.5 py-1 rounded-md text-[10px] font-bold shrink-0"
                    >
                      ابدأ
                    </span>
                  </div>

                  {/* 4 Color Swatch Dots */}
                  <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
                    {[
                      preset.colors.bgMain,
                      preset.colors.bgCard,
                      preset.colors.accent,
                      preset.colors.textPrimary,
                    ].map((hex, i) => (
                      <span
                        key={`${preset.id}-sw-${i}`}
                        data-theme-swatch="true"
                        style={{
                          backgroundColor: hex,
                          borderColor: preset.colors.border,
                        }}
                        className="w-4 h-4 rounded-full border"
                      />
                    ))}
                  </div>
                </div>

                {/* Metadata & Name */}
                <div className="w-full space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug">
                      {preset.nameAr}
                    </h3>
                    {isSelected && (
                      <span
                        data-theme-swatch="true"
                        style={{
                          backgroundColor: preset.colors.accent,
                          color: getContrastTextColor(preset.colors.accent),
                        }}
                        className="w-6 h-6 rounded-full inline-flex items-center justify-center shrink-0"
                        aria-label="المظهر النشط"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {preset.description}
                  </p>
                  <div className="pt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-2">
                    <span>{preset.mode === 'light' ? 'إضاءة نهارية' : 'إضاءة ليلية'}</span>
                    <span>·</span>
                    <span dir="ltr" className="font-mono">
                      {preset.colors.accent}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Pomodoro Focus Animation Selector */}
      <section aria-labelledby="pomodoro-animation-heading" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Timer className="w-5 h-5 text-indigo-500 shrink-0 mt-0.5" />
            <div>
              <h2
                id="pomodoro-animation-heading"
                className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white"
              >
                حركة مؤقت التركيز (بومودورو)
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                اختر حركة سلسة مرسومة بـ SVG/CSS تظهر داخل بطاقة البومودورو في لوحة التحكم وتتحول بسلاسة بين وقت التركيز والاستراحة.
              </p>
            </div>
          </div>

          {/* Interactive Focus / Break Preview Switcher */}
          <div
            role="group"
            aria-label="وضع معاينة حركات البومودورو"
            className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 self-start sm:self-center shrink-0"
          >
            {(
              [
                { id: 'auto', label: 'معاينة تلقائية' },
                { id: 'focus', label: 'وضع التركيز' },
                { id: 'break', label: 'وضع الراحة' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAnimationPreviewMode(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                  animationPreviewMode === tab.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {POMODORO_ANIMATION_OPTIONS.map((option) => {
            const isSelected = pomodoroAnimation === option.id;
            const resolvedPreviewMode: 'focus' | 'break' =
              animationPreviewMode === 'auto' ? option.previewDefaultMode : animationPreviewMode;

            return (
              <button
                key={option.id}
                type="button"
                onClick={() => handleSelectPomodoroAnimation(option.id)}
                data-testid={`pomodoro-animation-option-${option.id}`}
                aria-pressed={isSelected}
                className={`interactive-card text-right rounded-2xl p-4 bg-white dark:bg-slate-900 border transition-all flex flex-col justify-between gap-3.5 cursor-pointer ${
                  isSelected
                    ? 'border-indigo-500 ring-2 ring-indigo-500/35'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                {/* Live Pure SVG/CSS Preview Stage */}
                <div className="w-full h-32 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-center p-2 overflow-hidden">
                  {option.id === 'none' ? (
                    <div className="flex flex-col items-center justify-center gap-2 w-full max-w-[136px]">
                      <span
                        dir="ltr"
                        className="text-xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white"
                      >
                        25:00
                      </span>
                      <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div className="w-2/3 h-full rounded-full bg-indigo-600" />
                      </div>
                      <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        تصميم هادئ بدون حركة
                      </span>
                    </div>
                  ) : (
                    <PomodoroAnimation
                      type={option.id}
                      progress={0.68}
                      isRunning={true}
                      mode={resolvedPreviewMode}
                      size="preview"
                    />
                  )}
                </div>

                {/* Option Title & Description */}
                <div className="w-full space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                      {option.labelAr}
                    </h3>
                    {isSelected && (
                      <span
                        data-theme-swatch="true"
                        style={{
                          backgroundColor: themeConfig.colors.accent,
                          color: accentContrast,
                        }}
                        className="w-5 h-5 rounded-full inline-flex items-center justify-center shrink-0 mt-0.5"
                        aria-label="الاختيار النشط"
                      >
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {option.descriptionAr}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Bottom Split: Custom Color Studio + Live Interactive Preview Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Custom Color Studio */}
        <section
          aria-labelledby="custom-studio-heading"
          className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <SlidersHorizontal className="w-5 h-5 text-indigo-500 shrink-0" />
              <div>
                <h2
                  id="custom-studio-heading"
                  className="text-lg font-bold text-slate-900 dark:text-white"
                >
                  تخصيص الألوان يدوياً
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  عدّل كل لون بدقة عبر منتقي الألوان أو كتابة كود Hex مباشرة.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {CUSTOM_COLOR_CONTROLS.map((ctrl) => {
              const currentHex = themeConfig.colors[ctrl.key];
              const draft = hexDrafts[ctrl.key] ?? currentHex;
              const isValidDraft = isValidHexColor(draft);

              return (
                <div
                  key={ctrl.key}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`theme-hex-${ctrl.key}`}
                      className="text-xs font-bold text-slate-900 dark:text-white"
                    >
                      {ctrl.labelAr}
                    </label>
                    <span
                      dir="ltr"
                      className="text-[10px] font-mono text-slate-500 dark:text-slate-400"
                    >
                      {ctrl.cssVarName}
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {ctrl.hintAr}
                  </p>

                  <div className="flex items-center gap-2.5 pt-1">
                    <input
                      type="color"
                      aria-label={`منتقي ${ctrl.labelAr}`}
                      data-testid={`color-picker-${ctrl.key}`}
                      value={currentHex}
                      onChange={(e) => applyCustomField(ctrl.key, e.target.value)}
                      className="w-11 h-10 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer bg-transparent p-0.5 shrink-0"
                    />
                    <input
                      id={`theme-hex-${ctrl.key}`}
                      type="text"
                      dir="ltr"
                      spellCheck={false}
                      maxLength={7}
                      data-testid={`color-hex-${ctrl.key}`}
                      value={draft}
                      onChange={(e) => handleHexTextChange(ctrl.key, e.target.value)}
                      placeholder="#4f46e5"
                      className={`flex-1 min-w-0 px-3 py-2 rounded-lg border bg-white dark:bg-slate-900 text-xs sm:text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
                        isValidDraft
                          ? 'border-slate-300 dark:border-slate-700 focus:ring-indigo-500'
                          : 'border-red-500 focus:ring-red-500'
                      }`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Live Interactive Preview Card */}
        <section
          aria-labelledby="live-preview-heading"
          data-testid="theme-live-preview"
          className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-indigo-500 shrink-0" />
              <h2
                id="live-preview-heading"
                className="text-lg font-bold text-slate-900 dark:text-white"
              >
                معاينة تفاعلية مباشرة
              </h2>
            </div>
            <span className="text-xs font-semibold text-indigo-500">تحديث لحظي</span>
          </div>

          <div
            data-theme-swatch="true"
            style={{
              backgroundColor: themeConfig.colors.bgMain,
              borderColor: themeConfig.colors.border,
            }}
            className="rounded-xl border p-4 space-y-4"
          >
            <div
              data-theme-swatch="true"
              style={{
                backgroundColor: themeConfig.colors.bgCard,
                borderColor: themeConfig.colors.border,
              }}
              className="rounded-xl border p-4 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div
                    data-theme-preview-ignore="true"
                    style={{ color: themeConfig.colors.textSecondary }}
                    className="text-xs font-medium"
                  >
                    العلوم المتكاملة · الوحدة الأولى · 4 دروس
                  </div>
                  <h3
                    data-theme-preview-ignore="true"
                    style={{ color: themeConfig.colors.textPrimary }}
                    className="text-base font-bold"
                  >
                    النظام البيئي المائي واتزان الغازات
                  </h3>
                </div>
                <span
                  data-theme-swatch="true"
                  style={{
                    backgroundColor: themeConfig.colors.accent,
                    color: accentContrast,
                  }}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0"
                >
                  {previewSampleDone ? 'مكتمل' : 'جاري المذاكرة'}
                </span>
              </div>

              <p
                data-theme-preview-ignore="true"
                style={{ color: themeConfig.colors.textSecondary }}
                className="text-xs leading-relaxed"
              >
                نموذج حي لبطاقة الدرس والأزرار وشريط التقدم لتجربة التباين ووضوح القراءة قبل متابعة المذاكرة.
              </p>

              {/* Live Progress Bar */}
              <div className="space-y-1.5">
                <div
                  data-theme-preview-ignore="true"
                  style={{ color: themeConfig.colors.textSecondary }}
                  className="flex items-center justify-between text-xs font-semibold tabular-nums"
                >
                  <span>نسبة إتقان الوحدة</span>
                  <span style={{ color: themeConfig.colors.accent }}>
                    {previewSampleDone ? '100%' : '72%'}
                  </span>
                </div>
                <div
                  data-theme-swatch="true"
                  style={{ backgroundColor: themeConfig.colors.bgMain }}
                  className="w-full h-2.5 rounded-full overflow-hidden"
                >
                  <div
                    data-theme-swatch="true"
                    style={{
                      width: previewSampleDone ? '100%' : '72%',
                      backgroundColor: themeConfig.colors.accent,
                    }}
                    className="h-full rounded-full transition-all duration-300"
                  />
                </div>
              </div>

              {/* Interactive Action Buttons inside Preview */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setPreviewSampleDone((prev) => !prev)}
                  data-theme-swatch="true"
                  style={{
                    backgroundColor: themeConfig.colors.accent,
                    color: accentContrast,
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold transition-opacity hover:opacity-90"
                >
                  {previewSampleDone ? 'إعادة التجربة' : 'تثبيت التقدم'}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewSampleDone(false)}
                  data-theme-swatch="true"
                  style={{
                    backgroundColor: themeConfig.colors.bgSurface,
                    color: themeConfig.colors.textPrimary,
                    borderColor: themeConfig.colors.border,
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold border transition-opacity hover:opacity-90"
                >
                  عرض الملخص
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
