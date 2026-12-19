import React, { useEffect, useState } from 'react';
import {
  Cpu,
  MessageSquareText,
  Timer,
  Database,
  Palette,
  RotateCcw,
  Download,
  Upload,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Loader2,
  Moon,
  Sun,
  Eye,
  EyeOff,
  LogOut,
  RefreshCw,
  UserRound,
} from 'lucide-react';
import type {
  AiProvider,
  AppSettings,
  AppState,
  EnglishTrack,
  OpenAiPreset,
  SubjectData,
} from '../types/study';
import {
  DEFAULT_SYSTEM_INSTRUCTION,
  GEMINI_MODELS,
  OPENAI_PRESETS,
  OPENROUTER_BACKEND_MODELS,
  validateAndParseBackup,
} from '../utils/studyLogic';
import { testAiConnection } from '../utils/aiClient';

interface SettingsPageProps {
  state: AppState;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onChangeEnglishTrack: (track: EnglishTrack) => void;
  onImportBackup: (restoredState: AppState) => void;
  onResetAllData: () => void;
  userProfile?: {
    name: string;
    yearOfBirth: number;
    studySystemLabel: string;
    yearOfStudyLabel: string;
  } | null;
  isGuest?: boolean;
  onLogout?: () => void;
  onRetryDiscoverSubjects?: () => Promise<{
    ok: boolean;
    subjects?: SubjectData[];
    message: string;
  }>;
  onReplaceSubjects?: (subjects: SubjectData[]) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  state,
  onUpdateSettings,
  onChangeEnglishTrack,
  onImportBackup,
  onResetAllData,
  userProfile = null,
  isGuest = false,
  onLogout,
  onRetryDiscoverSubjects,
  onReplaceSubjects,
}) => {
  const { settings } = state;

  const [isTesting, setIsTesting] = useState<boolean>(false);
  const [showGeminiKey, setShowGeminiKey] = useState<boolean>(false);
  const [showMistralKey, setShowMistralKey] = useState<boolean>(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [backupNotice, setBackupNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState<boolean>(false);
  const [serverAiConfigured, setServerAiConfigured] = useState<boolean | null>(null);
  const [isRediscovering, setIsRediscovering] = useState<boolean>(false);
  const [rediscoverNotice, setRediscoverNotice] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/ai/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { configured?: boolean } | null) => {
        if (active && data && typeof data.configured === 'boolean') {
          setServerAiConfigured(data.configured);
        }
      })
      .catch(() => {
        if (active) setServerAiConfigured(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleProviderChange = (provider: AiProvider) => {
    setTestResult(null);
    if (provider === 'openrouter_backend') {
      onUpdateSettings({
        provider,
        modelId: 'openrouter/free',
        customModelId: '',
      });
    } else if (provider === 'gemini') {
      onUpdateSettings({
        provider,
        modelId: 'gemini-3.8-flash',
      });
    } else if (provider === 'openai_compatible') {
      const safePresetKey: OpenAiPreset =
        settings.openAiPreset === 'groq' ? 'openrouter' : settings.openAiPreset;
      const preset = OPENAI_PRESETS[safePresetKey];
      onUpdateSettings({
        provider,
        openAiPreset: safePresetKey,
        openAiBaseUrl: preset.baseUrl,
        modelId: preset.defaultModel,
      });
    } else {
      onUpdateSettings({
        provider,
        modelId: 'llama3.2',
      });
    }
  };

  const handlePresetChange = (presetKey: OpenAiPreset) => {
    const preset = OPENAI_PRESETS[presetKey];
    onUpdateSettings({
      openAiPreset: presetKey,
      openAiBaseUrl: preset.baseUrl,
      modelId: preset.defaultModel,
    });
    setTestResult(null);
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    const trimmedCustom = (settings.customModelId || '').trim();
    const isDeprecatedLlama =
      trimmedCustom.toLowerCase() === 'meta-llama/llama-3.3-70b-instruct';
    const effectiveSettings = isDeprecatedLlama
      ? { ...settings, customModelId: '' }
      : settings;

    if (isDeprecatedLlama) {
      onUpdateSettings({ customModelId: '' });
    }

    try {
      const res = await testAiConnection(effectiveSettings);
      setTestResult(res);

      const usesServerOpenRouter =
        effectiveSettings.provider === 'openrouter_backend' ||
        (effectiveSettings.provider === 'gemini' &&
          !(effectiveSettings.customGeminiApiKey || '').trim());

      if (usesServerOpenRouter) {
        if (res.ok) {
          setServerAiConfigured(true);
        } else if (res.message.includes('OPENROUTER_API_KEY')) {
          setServerAiConfigured(false);
        }
      }
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'فشل اختبار الاتصال.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleExportBackup = () => {
    const json = JSON.stringify(state, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bacc-ai-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setBackupNotice({ ok: true, message: 'تم تصدير النسخة الاحتياطية بنجاح.' });
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupNotice(null);
    try {
      const text = await file.text();
      const restored = validateAndParseBackup(text);
      onImportBackup(restored);
      setBackupNotice({ ok: true, message: 'تم استيراد النسخة الاحتياطية واستعادة بياناتك بنجاح.' });
    } catch (err) {
      setBackupNotice({
        ok: false,
        message: err instanceof Error ? err.message : 'ملف النسخة الاحتياطية غير صالح.',
      });
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <header>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
          الإعدادات العامة للمنصة
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          تخصيص مزود الذكاء الاصطناعي، شخصية المعلم، مؤقت المذاكرة، المظهر، والنسخ الاحتياطي
        </p>
      </header>

      {/* Card 0: Account & Profile */}
      {(userProfile || isGuest || onLogout) && (
        <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <UserRound className="w-5 h-5 text-indigo-500" />
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                الحساب والنظام الدراسي
              </h2>
            </div>

            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{isGuest ? 'تسجيل الدخول / تبديل الحساب' : 'تسجيل الخروج / تبديل الحساب'}</span>
              </button>
            )}
          </div>

          {userProfile ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">الاسم</div>
                  <div className="mt-1 font-bold text-slate-900 dark:text-white truncate">
                    {userProfile.name}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">سنة الميلاد</div>
                  <div className="mt-1 font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {userProfile.yearOfBirth}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">النظام الدراسي</div>
                  <div className="mt-1 font-bold text-slate-900 dark:text-white truncate">
                    {userProfile.studySystemLabel}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">السنة الدراسية</div>
                  <div className="mt-1 font-bold text-slate-900 dark:text-white truncate">
                    {userProfile.yearOfStudyLabel}
                  </div>
                </div>
              </div>

              {onRetryDiscoverSubjects && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    تم جلب المواد الرسمية عند إنشاء الحساب. يمكنك تحديث قائمة المواد يدوياً إذا أردت.
                  </p>
                  <button
                    type="button"
                    disabled={isRediscovering}
                    data-testid="settings-retry-subjects-button"
                    onClick={async () => {
                      setIsRediscovering(true);
                      setRediscoverNotice(null);
                      try {
                        const res = await onRetryDiscoverSubjects();
                        if (res.ok && res.subjects && res.subjects.length > 0 && onReplaceSubjects) {
                          onReplaceSubjects(res.subjects);
                        }
                        setRediscoverNotice({
                          ok: res.ok,
                          message:
                            res.message ||
                            (res.ok
                              ? 'تم تحديث المواد الرسمية بنجاح.'
                              : 'تعذر إعادة جلب المواد الرسمية. حاول مرة أخرى.'),
                        });
                      } catch (err) {
                        setRediscoverNotice({
                          ok: false,
                          message:
                            err instanceof Error && err.message
                              ? err.message
                              : 'حدث خطأ غير متوقع أثناء إعادة جلب المواد.',
                        });
                      } finally {
                        setIsRediscovering(false);
                      }
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {isRediscovering ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>جاري إعادة جلب المواد...</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>إعادة جلب المواد الرسمية</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {rediscoverNotice && (
                <div
                  role={rediscoverNotice.ok ? 'status' : 'alert'}
                  data-testid="settings-retry-subjects-notice"
                  className={`p-3 rounded-xl border text-xs leading-relaxed ${
                    rediscoverNotice.ok
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : 'bg-red-500/10 border-red-500/35 text-red-700 dark:text-red-300'
                  }`}
                >
                  {rediscoverNotice.message}
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              أنت تستخدم المنصة حالياً في <strong>وضع الضيف</strong>. بياناتك ومصادرك محفوظة محلياً كما هي، ولا يتم استخدام مخاطبة شخصية بالاسم أو جلب مواد تلقائي عبر الإنترنت.
            </p>
          )}
        </section>
      )}

      {/* Card 1: AI Provider & Model Configuration */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-200 dark:border-slate-800">
          <Cpu className="w-5 h-5 text-indigo-500" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            إعدادات الذكاء الاصطناعي والـ API
          </h2>
        </div>

        {/* Provider Switcher */}
        <div>
          <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
            مزود الذكاء الاصطناعي
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {(
              [
                { id: 'openrouter_backend', label: 'OpenRouter Server (الافتراضي)' },
                { id: 'gemini', label: 'Google Gemini API (مفتاح شخصي)' },
                { id: 'openai_compatible', label: 'OpenAI-Compatible (مفتاح شخصي)' },
                { id: 'ollama', label: 'Local Ollama (محلي)' },
              ] as Array<{ id: AiProvider; label: string }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleProviderChange(item.id)}
                className={`px-4 py-3 rounded-xl text-xs sm:text-sm font-semibold border transition-colors text-center ${
                  settings.provider === item.id
                    ? 'bg-indigo-600 border-indigo-500 text-white'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-indigo-500/50'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Provider-specific fields */}
        {settings.provider === 'openrouter_backend' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="openrouter-backend-model"
                  className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
                >
                  النموذج الأساسي عبر OpenRouter
                </label>
                <select
                  id="openrouter-backend-model"
                  value={
                    OPENROUTER_BACKEND_MODELS.some((m) => m.id === settings.modelId)
                      ? settings.modelId
                      : OPENROUTER_BACKEND_MODELS[0].id
                  }
                  onChange={(e) => onUpdateSettings({ modelId: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {OPENROUTER_BACKEND_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col justify-center gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    مسار التحويل التلقائي (Fallbacks)
                  </span>
                  {serverAiConfigured !== null && (
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                        serverAiConfigured
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {serverAiConfigured
                        ? 'مفتاح الخادم مفعّل'
                        : 'بانتظار OPENROUTER_API_KEY على الخادم'}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  OpenRouter Free (openrouter/free → gemma-3-27b-it:free → llama-3.3-70b-instruct:free) → Gemini Direct (gemini-3.5-flash-lite) → Mistral (اختياري)
                </p>
              </div>
            </div>
          </div>
        )}

        {settings.provider === 'gemini' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="gemini-model-select"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                اختر نموذج Gemini
              </label>
              <select
                id="gemini-model-select"
                value={
                  GEMINI_MODELS.some((m) => m.id === settings.modelId)
                    ? settings.modelId
                    : GEMINI_MODELS[0].id
                }
                onChange={(e) => onUpdateSettings({ modelId: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {GEMINI_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="custom-gemini-key"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                مفتاح Gemini API
              </label>
              <div className="relative flex items-center">
                <input
                  id="custom-gemini-key"
                  type={showGeminiKey ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  value={settings.customGeminiApiKey || ''}
                  onChange={(e) => onUpdateSettings({ customGeminiApiKey: e.target.value })}
                  placeholder="AIza... أو AQ...."
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowGeminiKey((prev) => !prev)}
                  aria-label={showGeminiKey ? 'إخفاء مفتاح Gemini API' : 'إظهار مفتاح Gemini API'}
                  className="absolute left-2.5 p-1 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors"
                >
                  {showGeminiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                يُحفظ المفتاح محلياً في متصفحك (localStorage) ويُرسل مباشرة إلى نقطة نهاية Google AI Studio (v1beta).
              </p>
            </div>
          </div>
        )}

        {(settings.provider === 'openrouter_backend' || settings.provider === 'gemini') && (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <label
              htmlFor="custom-mistral-key"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
            >
              مفتاح MISTRAL_API_KEY (اختياري — احتياطي عند تعذر OpenRouter و Gemini Direct)
            </label>
            <div className="relative flex items-center">
              <input
                id="custom-mistral-key"
                type={showMistralKey ? 'text' : 'password'}
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                value={settings.customMistralApiKey || ''}
                onChange={(e) => onUpdateSettings({ customMistralApiKey: e.target.value })}
                placeholder="اختياري — اتركه فارغاً إذا لم تكن تستخدم Mistral"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                onClick={() => setShowMistralKey((prev) => !prev)}
                aria-label={showMistralKey ? 'إخفاء مفتاح Mistral API' : 'إظهار مفتاح Mistral API'}
                className="absolute left-2.5 p-1 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors"
              >
                {showMistralKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              يُحفظ محلياً في متصفحك ويُستخدم فقط في المرحلة الثالثة من التحويل التلقائي (mistral-small-latest) عند توفره.
            </p>
          </div>
        )}

        {settings.provider === 'openai_compatible' && (
          <div className="space-y-4">
            <div>
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                إعداد سريع للمزود (Presets)
              </span>
              <div className="flex flex-wrap gap-2">
                {(['openrouter', 'mistral', 'custom'] as OpenAiPreset[]).map((presetKey) => (
                  <button
                    key={presetKey}
                    type="button"
                    onClick={() => handlePresetChange(presetKey)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      settings.openAiPreset === presetKey
                        ? 'bg-indigo-600 border-indigo-500 text-white'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {OPENAI_PRESETS[presetKey].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="openai-base-url"
                  className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
                >
                  Base URL
                </label>
                <input
                  id="openai-base-url"
                  type="url"
                  dir="ltr"
                  value={settings.openAiBaseUrl}
                  onChange={(e) => onUpdateSettings({ openAiBaseUrl: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label
                  htmlFor="openai-api-key"
                  className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
                >
                  API Key
                </label>
                <input
                  id="openai-api-key"
                  type="password"
                  dir="ltr"
                  value={settings.openAiApiKey}
                  onChange={(e) => onUpdateSettings({ openAiApiKey: e.target.value })}
                  placeholder="sk-..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>
        )}

        {settings.provider === 'ollama' && (
          <div>
            <label
              htmlFor="ollama-url"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
            >
              عنوان خادم Ollama المحلي
            </label>
            <input
              id="ollama-url"
              type="url"
              dir="ltr"
              value={settings.ollamaBaseUrl}
              onChange={(e) => onUpdateSettings({ ollamaBaseUrl: e.target.value })}
              placeholder="http://localhost:11434"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        )}

        {/* Custom Model ID + Test Connection */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-8">
            <label
              htmlFor="custom-model-id"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
            >
              معرف نموذج مخصص (Custom Model ID — يتجاوز القائمة إذا كُتب)
            </label>
            <input
              id="custom-model-id"
              type="text"
              dir="ltr"
              value={settings.customModelId}
              onChange={(e) => onUpdateSettings({ customModelId: e.target.value })}
              placeholder={settings.modelId}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="md:col-span-4">
            <button
              type="button"
              disabled={isTesting}
              onClick={handleTestConnection}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {isTesting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري الاختبار...</span>
                </>
              ) : (
                <span>اختبار الاتصال</span>
              )}
            </button>
          </div>
        </div>

        {testResult && (
          <div
            role="status"
            className={`p-3.5 rounded-xl border text-xs sm:text-sm flex items-start gap-2.5 ${
              testResult.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-5 h-5 shrink-0 mt-0.5" />
            )}
            <span>{testResult.message}</span>
          </div>
        )}
      </section>

      {/* Card 2: Tutor Persona & System Prompt Customization */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <MessageSquareText className="w-5 h-5 text-indigo-500" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              تخصيص شخصية المعلم والـ System Prompt
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onUpdateSettings({ systemInstruction: DEFAULT_SYSTEM_INSTRUCTION })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>استعادة الافتراضي</span>
          </button>
        </div>

        <div>
          <label
            htmlFor="system-prompt-textarea"
            className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
          >
            التعليمات العامة للمعلم الذكي
          </label>
          <textarea
            id="system-prompt-textarea"
            rows={5}
            value={settings.systemInstruction}
            onChange={(e) => onUpdateSettings({ systemInstruction: e.target.value })}
            className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm leading-relaxed text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </section>

      {/* Card 3: Pomodoro & Study Preferences */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-200 dark:border-slate-800">
          <Timer className="w-5 h-5 text-indigo-500" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            إعدادات المذاكرة والمؤقت
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label
              htmlFor="focus-duration"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
            >
              مدة التركيز (بالدقائق)
            </label>
            <input
              id="focus-duration"
              type="number"
              min={5}
              max={120}
              value={settings.pomodoroFocusMinutes}
              onChange={(e) =>
                onUpdateSettings({
                  pomodoroFocusMinutes: Math.max(5, Math.min(120, Number(e.target.value) || 25)),
                })
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label
              htmlFor="break-duration"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
            >
              مدة الراحة (بالدقائق)
            </label>
            <input
              id="break-duration"
              type="number"
              min={1}
              max={60}
              value={settings.pomodoroBreakMinutes}
              onChange={(e) =>
                onUpdateSettings({
                  pomodoroBreakMinutes: Math.max(1, Math.min(60, Number(e.target.value) || 5)),
                })
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              مسار اللغة الإنجليزية الافتراضي
            </span>
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              {(['O-Level', 'A-Level'] as EnglishTrack[]).map((track) => (
                <button
                  key={track}
                  type="button"
                  onClick={() => {
                    onUpdateSettings({ defaultEnglishTrack: track });
                    onChangeEnglishTrack(track);
                  }}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-colors ${
                    state.englishTrack === track
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {track}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              نظام التعليم (STEM)
            </span>
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onUpdateSettings({ languageSchoolMode: true })}
                className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  settings.languageSchoolMode !== false
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                مدارس لغات
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ languageSchoolMode: false })}
                className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  settings.languageSchoolMode === false
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                مدارس عربي
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Card 4: User Interface Theme */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-200 dark:border-slate-800">
          <Palette className="w-5 h-5 text-indigo-500" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            واجهة المستخدم والمظهر (UI)
          </h2>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              مظهر المنصة
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              الوضع الداكن مريح للمذاكرة الليلية مع دعم كامل للوضع الفاتح وتوافق تام مع الجوال.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: 'dark' })}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                settings.theme === 'dark'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>داكن</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: 'light' })}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                settings.theme === 'light'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>فاتح</span>
            </button>
          </div>
        </div>
      </section>

      {/* Card 5: Backup & Data Management + Danger Zone */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-200 dark:border-slate-800">
          <Database className="w-5 h-5 text-indigo-500" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            النسخ الاحتياطي وإدارة البيانات
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-500 transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>تصدير نسخة احتياطية (.json)</span>
          </button>

          <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer transition-colors">
            <Upload className="w-4 h-4" />
            <span>استيراد نسخة احتياطية (.json)</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleImportBackup}
              className="sr-only"
            />
          </label>
        </div>

        {backupNotice && (
          <div
            role="status"
            className={`p-3 rounded-xl border text-xs ${
              backupNotice.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400'
            }`}
          >
            {backupNotice.message}
          </div>
        )}

        {/* Danger Zone */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
          <div className="p-4 rounded-xl bg-red-500/5 border border-red-500/30 space-y-3">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-red-600 dark:text-red-400">
                    منطقة الخطر — تصفير البيانات
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    سيؤدي هذا الإجراء لمسح كافة المصادر والفروع المستخرجة والملخصات والإحصائيات والعودة لنقطة الصفر.
                  </p>
                </div>
              </div>

              {!confirmResetOpen && (
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(true)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 text-white hover:bg-red-500 transition-colors whitespace-nowrap"
                >
                  تصفير جميع البيانات
                </button>
              )}
            </div>

            {confirmResetOpen && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-red-500/20">
                <span className="text-xs font-bold text-red-600 dark:text-red-400">
                  هل أنت متأكد تماماً؟ لا يمكن التراجع عن مسح البيانات.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmResetOpen(false)}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetAllData();
                      setConfirmResetOpen(false);
                      setBackupNotice({
                        ok: true,
                        message: 'تم تصفير جميع البيانات والعودة إلى الحالة الصفرية النظيفة.',
                      });
                    }}
                    className="px-4 py-1.5 rounded-lg text-xs font-bold bg-red-600 text-white hover:bg-red-500"
                  >
                    تأكيد التصفير النهائي
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
