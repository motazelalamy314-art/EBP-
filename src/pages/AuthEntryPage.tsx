import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  LogIn,
  ShieldCheck,
  Sparkles,
  UserPlus,
  UserRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  STAGE_GROUP_LABELS_AR,
  STUDY_SYSTEM_OPTIONS,
  YEAR_OF_STUDY_OPTIONS,
  type YearOfStudyOption,
} from '../utils/authLogic';

type AuthTab = 'signup' | 'login' | 'guest';

const STAGE_ORDER: YearOfStudyOption['stageGroup'][] = [
  'primary',
  'preparatory',
  'secondary',
];

export const AuthEntryPage: React.FC = () => {
  const { signUp, login, enterGuestMode, isDiscoveringSubjects } = useAuth();

  const [activeTab, setActiveTab] = useState<AuthTab>('signup');

  // Sign Up state
  const [signupName, setSignupName] = useState('');
  const [yearOfBirth, setYearOfBirth] = useState('2010');
  const [studySystem, setStudySystem] = useState(STUDY_SYSTEM_OPTIONS[0].id);
  const [customStudySystem, setCustomStudySystem] = useState('');
  const [yearOfStudy, setYearOfStudy] = useState('grade_10');
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);

  // Login state
  const [loginName, setLoginName] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const groupedYears = useMemo(
    () =>
      STAGE_ORDER.map((group) => ({
        group,
        label: STAGE_GROUP_LABELS_AR[group],
        items: YEAR_OF_STUDY_OPTIONS.filter((y) => y.stageGroup === group),
      })),
    []
  );

  const handleTabChange = (next: AuthTab) => {
    setActiveTab(next);
    setErrorMsg('');
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isDiscoveringSubjects) return;
    setErrorMsg('');
    setIsSubmitting(true);
    try {
      const res = await signUp({
        name: signupName,
        yearOfBirth,
        studySystem,
        customStudySystem: studySystem === 'other' ? customStudySystem : undefined,
        yearOfStudy,
        password: signupPassword,
      });
      if (!res.ok) {
        setErrorMsg(res.error || 'تعذر إنشاء الحساب. راجع البيانات وحاول مرة أخرى.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    setIsSubmitting(true);
    try {
      const res = await login(loginName, loginPassword);
      if (!res.ok) {
        setErrorMsg(res.error || 'الاسم أو كلمة المرور غير صحيحة.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGuestEnter = () => {
    setErrorMsg('');
    enterGuestMode();
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center px-4 py-8 sm:px-6 lg:px-10"
    >
      <div className="w-full max-w-5xl">
        {isDiscoveringSubjects ? (
          <div
            role="status"
            aria-live="polite"
            data-testid="discovering-subjects-loader"
            className="mx-auto max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 sm:p-10 text-center space-y-5 shadow-sm"
          >
            <div className="mx-auto w-14 h-14 rounded-2xl bg-indigo-600/10 flex items-center justify-center">
              <Loader2 className="w-7 h-7 text-indigo-600 dark:text-indigo-400 animate-spin" />
            </div>
            <div className="space-y-2">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                جاري جلب المواد الرسمية لنظامك الدراسي...
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                نبحث الآن في المواقع الرسمية لوزارات التعليم والهيئات المعتمدة لتجهيز قائمة موادك الدراسية تلقائياً لمرة واحدة فقط.
              </p>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-500">
              يستغرق ذلك بضع ثوانٍ فقط، ولن يتكرر عند تسجيل دخولك في المرات القادمة.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
            {/* Editorial Brand Panel */}
            <section className="lg:col-span-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 flex flex-col justify-between gap-8">
              <div className="space-y-6">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-11 rounded-xl bg-[#070b19] overflow-hidden flex items-center justify-center shrink-0">
                    <img
                      src="/assets/aistudio/logo11_67fd04e8.png"
                      alt="شعار MERIDIAN"
                      className="w-full h-full object-contain scale-[1.65]"
                    />
                  </div>
                  <div>
                    <div
                      dir="ltr"
                      className="text-xl font-extrabold tracking-wide text-slate-900 dark:text-white text-right"
                    >
                      MERIDIAN
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      منصة المذاكرة الذكية متعددة الأنظمة
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  <h1 className="text-2xl sm:text-3xl font-bold leading-snug text-slate-900 dark:text-white">
                    مذاكرة منظمة على مقاس منهجك الرسمي
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    سجّل حسابك ليتم تجهيز مواد نظامك الدراسي تلقائياً من المصادر الرسمية، مع حفظ كامل لملفاتك وتقدمك بشكل منفصل وآمن على جهازك.
                  </p>
                </div>

                <ul className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <li className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-indigo-600/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
                      <Globe className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        دعم أنظمة التعليم حول العالم
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                        البكالوريا المصرية، الثانوية العامة، IG/GCSE، الدبلومة الأمريكية، IB، ومناهج الخليج والأردن.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-indigo-600/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
                      <BookOpenCheck className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        شرح شخصي مبني على مصادرك
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                        غرفة المذاكرة بالـ 9 أوضاع، المدرس التفاعلي، وحل المسائل بالصورة مع مخاطبة ودودة باسمك.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-indigo-600/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        مساحة معزولة لكل حساب
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                        كل طالب يحتفظ بمواده ومصادره وملخصاته مستقلة تماماً دون مسح أي بيانات سابقة.
                      </p>
                    </div>
                  </li>
                </ul>
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                تستطيع التبديل في أي وقت بين حسابك ووضع الضيف دون فقدان أي تقدم أو مصدر مرفوع.
              </div>
            </section>

            {/* 3-Option Auth Entry Card */}
            <section className="lg:col-span-7 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 flex flex-col">
              {/* 3-Option Segmented Selector */}
              <div
                role="tablist"
                aria-label="خيارات الدخول إلى المنصة"
                className="grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 mb-6"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'signup'}
                  data-testid="auth-tab-signup"
                  onClick={() => handleTabChange('signup')}
                  className={`flex items-center justify-center gap-1.5 px-2 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
                    activeTab === 'signup'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <UserPlus className="w-4 h-4 shrink-0" />
                  <span>إنشاء حساب</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'login'}
                  data-testid="auth-tab-login"
                  onClick={() => handleTabChange('login')}
                  className={`flex items-center justify-center gap-1.5 px-2 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
                    activeTab === 'login'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <LogIn className="w-4 h-4 shrink-0" />
                  <span>تسجيل الدخول</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'guest'}
                  data-testid="auth-tab-guest"
                  onClick={() => handleTabChange('guest')}
                  className={`flex items-center justify-center gap-1.5 px-2 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
                    activeTab === 'guest'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <UserRound className="w-4 h-4 shrink-0" />
                  <span>وضع الضيف</span>
                </button>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="mb-5 p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs sm:text-sm text-red-700 dark:text-red-300 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{errorMsg}</span>
                </div>
              )}

              {/* Option 1: Sign Up */}
              {activeTab === 'signup' && (
                <form onSubmit={handleSignUpSubmit} className="space-y-4 flex-1 flex flex-col">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                      إنشاء حساب طالب جديد
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      أدخل بياناتك الدراسية ليتم جلب المواد الرسمية المناسبة تلقائياً في أول مرة فقط.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="signup-name"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        الاسم
                      </label>
                      <input
                        id="signup-name"
                        type="text"
                        required
                        autoComplete="name"
                        value={signupName}
                        onChange={(e) => setSignupName(e.target.value)}
                        placeholder="مثال: أحمد محمد"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="signup-birth-year"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        سنة الميلاد
                      </label>
                      <input
                        id="signup-birth-year"
                        type="number"
                        required
                        min={1980}
                        max={2022}
                        value={yearOfBirth}
                        onChange={(e) => setYearOfBirth(e.target.value)}
                        placeholder="2010"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="signup-study-system"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      النظام الدراسي
                    </label>
                    <select
                      id="signup-study-system"
                      value={studySystem}
                      onChange={(e) => setStudySystem(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {STUDY_SYSTEM_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.labelAr} ({opt.countryHint})
                        </option>
                      ))}
                    </select>
                  </div>

                  {studySystem === 'other' && (
                    <div>
                      <label
                        htmlFor="signup-custom-system"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        اكتب اسم الدولة أو النظام الدراسي
                      </label>
                      <input
                        id="signup-custom-system"
                        type="text"
                        required
                        value={customStudySystem}
                        onChange={(e) => setCustomStudySystem(e.target.value)}
                        placeholder="مثال: البكالوريا المغربية أو المنهج التونسي"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="signup-year-of-study"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      السنة الدراسية
                    </label>
                    <select
                      id="signup-year-of-study"
                      value={yearOfStudy}
                      onChange={(e) => setYearOfStudy(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {groupedYears.map((section) => (
                        <optgroup key={section.group} label={section.label}>
                          {section.items.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.labelAr}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="signup-password"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      كلمة المرور
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="signup-password"
                        type={showSignupPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={signupPassword}
                        onChange={(e) => setSignupPassword(e.target.value)}
                        placeholder="6 أحرف أو أرقام على الأقل"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSignupPassword((prev) => !prev)}
                        aria-label={showSignupPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                        className="absolute left-2.5 p-1 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                      >
                        {showSignupPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 mt-auto">
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      data-testid="auth-signup-submit"
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-bold bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-60 transition-colors"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>جاري تجهيز الحساب...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4" />
                          <span>إنشاء الحساب وجلب المواد الرسمية</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}

              {/* Option 2: Login */}
              {activeTab === 'login' && (
                <form onSubmit={handleLoginSubmit} className="space-y-4 flex-1 flex flex-col">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                      تسجيل الدخول لحسابك
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      ادخل باسمك وكلمة المرور لاستكمال مذاكرتك ومصادرك المحفوظة مباشرة دون إعادة البحث عن المواد.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="login-name"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      الاسم
                    </label>
                    <input
                      id="login-name"
                      type="text"
                      required
                      autoComplete="username"
                      value={loginName}
                      onChange={(e) => setLoginName(e.target.value)}
                      placeholder="الاسم المستخدم عند إنشاء الحساب"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      كلمة المرور
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="login-password"
                        type={showLoginPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="أدخل كلمة المرور"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((prev) => !prev)}
                        aria-label={showLoginPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                        className="absolute left-2.5 p-1 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                      >
                        {showLoginPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 mt-auto">
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      data-testid="auth-login-submit"
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-bold bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-60 transition-colors"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>جاري التحقق...</span>
                        </>
                      ) : (
                        <>
                          <LogIn className="w-4 h-4" />
                          <span>تسجيل الدخول</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}

              {/* Option 3: Guest Mode */}
              {activeTab === 'guest' && (
                <div className="space-y-5 flex-1 flex flex-col">
                  <div className="space-y-1.5">
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                      المتابعة في وضع الضيف
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      يمكنك استخدام جميع أدوات المنصة فوراً دون إنشاء حساب، مع الاحتفاظ بجميع بياناتك ومصادرك الحالية كما هي تماماً دون أي تغيير.
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    <p>في وضع الضيف:</p>
                    <ul className="list-disc pr-5 space-y-1">
                      <li>تُفتح مساحة المذاكرة المحلية الحالية مباشرة بكل مصادرها وملخصاتها.</li>
                      <li>لا يتم جلب مواد جديدة عبر البحث التلقائي على الإنترنت.</li>
                      <li>لا يستخدم المدرس الذكي مخاطبة شخصية بالاسم أثناء الشرح.</li>
                    </ul>
                  </div>

                  <div className="pt-2 mt-auto">
                    <button
                      type="button"
                      data-testid="auth-guest-submit"
                      onClick={handleGuestEnter}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-bold bg-indigo-600 text-white hover:bg-indigo-500 transition-colors"
                    >
                      <UserRound className="w-4 h-4" />
                      <span>الدخول كضيف</span>
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
