import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  LogIn,
  Search,
  ShieldCheck,
  Sparkles,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  STAGE_GROUP_LABELS_AR,
  STUDY_SYSTEM_CATEGORY_LABELS,
  STUDY_SYSTEM_CATEGORY_ORDER,
  STUDY_SYSTEM_OPTIONS,
  YEAR_OF_STUDY_OPTIONS,
  filterStudySystemOptions,
  getStudySystemOption,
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
  const [studySystem, setStudySystem] = useState('eg_baccalaureate');
  const [customStudySystem, setCustomStudySystem] = useState('');
  const [systemDropdownOpen, setSystemDropdownOpen] = useState(false);
  const [systemSearchQuery, setSystemSearchQuery] = useState('');
  const systemDropdownRef = useRef<HTMLDivElement | null>(null);
  const systemSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [yearOfStudy, setYearOfStudy] = useState('grade_10');
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);

  // Login state
  const [loginName, setLoginName] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!systemDropdownOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        systemDropdownRef.current &&
        !systemDropdownRef.current.contains(event.target as Node)
      ) {
        setSystemDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSystemDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    const focusTimer = window.setTimeout(() => {
      systemSearchInputRef.current?.focus();
    }, 20);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [systemDropdownOpen]);

  const selectedStudySystemOption = useMemo(
    () => getStudySystemOption(studySystem) || STUDY_SYSTEM_OPTIONS[0],
    [studySystem]
  );

  const groupedStudySystems = useMemo(() => {
    const filtered = filterStudySystemOptions(systemSearchQuery);
    return STUDY_SYSTEM_CATEGORY_ORDER.map((category) => ({
      category,
      labelAr: STUDY_SYSTEM_CATEGORY_LABELS[category].labelAr,
      labelEn: STUDY_SYSTEM_CATEGORY_LABELS[category].labelEn,
      items: filtered.filter((item) => item.category === category),
    })).filter((section) => section.items.length > 0);
  }, [systemSearchQuery]);

  const matchingSystemsCount = useMemo(() => {
    const all = groupedStudySystems.reduce((sum, sec) => sum + sec.items.length, 0);
    if (!systemSearchQuery.trim()) return all;
    return groupedStudySystems
      .filter((sec) => sec.category !== 'other')
      .reduce((sum, sec) => sum + sec.items.length, 0);
  }, [groupedStudySystems, systemSearchQuery]);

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

                  <div ref={systemDropdownRef} className="relative">
                    <label
                      htmlFor="signup-study-system"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      النظام الدراسي (اختر من الأنظمة العالمية أو ابحث)
                    </label>
                    <button
                      id="signup-study-system"
                      type="button"
                      data-testid="study-system-trigger"
                      aria-haspopup="listbox"
                      aria-expanded={systemDropdownOpen}
                      onClick={() => setSystemDropdownOpen((prev) => !prev)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-right flex items-center justify-between gap-3 hover:border-indigo-400 dark:hover:border-indigo-500/70 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                            {selectedStudySystemOption.labelAr}
                          </span>
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                            {selectedStudySystemOption.countryHint}
                          </span>
                        </div>
                        <p
                          dir="ltr"
                          className="text-[11px] text-slate-500 dark:text-slate-400 truncate text-right mt-0.5"
                        >
                          {selectedStudySystemOption.labelEn}
                        </p>
                      </div>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 transition-transform ${
                          systemDropdownOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {systemDropdownOpen && (
                      <div className="absolute z-40 mt-2 w-full rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden">
                        {/* Search Input */}
                        <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90">
                          <div className="relative flex items-center">
                            <Search className="w-4 h-4 text-slate-400 absolute right-3 pointer-events-none" />
                            <input
                              ref={systemSearchInputRef}
                              type="text"
                              data-testid="study-system-search"
                              value={systemSearchQuery}
                              onChange={(e) => setSystemSearchQuery(e.target.value)}
                              placeholder="ابحث باسم الدولة أو النظام... (مثال: IB, مصر، توجيهي، France, Gaokao)"
                              className="w-full pr-9 pl-8 py-2 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            {systemSearchQuery && (
                              <button
                                type="button"
                                aria-label="مسح البحث"
                                onClick={() => {
                                  setSystemSearchQuery('');
                                  systemSearchInputRef.current?.focus();
                                }}
                                className="absolute left-2 p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          {systemSearchQuery.trim() && (
                            <p className="mt-1.5 px-1 text-[11px] text-slate-500 dark:text-slate-400">
                              {matchingSystemsCount > 0
                                ? `تم العثور على ${matchingSystemsCount} نتيجة مطابقة`
                                : 'لا توجد نتيجة مطابقة تماماً — يمكنك اختيار «أخرى / Other» بالأسفل وكتابة نظامك يدوياً.'}
                            </p>
                          )}
                        </div>

                        {/* Scrollable Region-Grouped List */}
                        <div
                          role="listbox"
                          aria-label="قائمة الأنظمة الدراسية العالمية"
                          className="max-h-72 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800/70"
                        >
                          {groupedStudySystems.map((section) => (
                            <div key={section.category}>
                              <div className="sticky top-0 z-10 px-3.5 py-2 bg-slate-100/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-400">
                                  {section.labelAr}
                                </span>
                                <span
                                  dir="ltr"
                                  className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider"
                                >
                                  {section.labelEn}
                                </span>
                              </div>
                              <div className="py-1">
                                {section.items.map((opt) => {
                                  const isSelected = opt.id === studySystem;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      role="option"
                                      aria-selected={isSelected}
                                      data-testid={`study-system-option-${opt.id}`}
                                      onClick={() => {
                                        setStudySystem(opt.id);
                                        setSystemDropdownOpen(false);
                                        setSystemSearchQuery('');
                                      }}
                                      className={`w-full px-3.5 py-2.5 text-right flex items-center justify-between gap-3 transition-colors ${
                                        isSelected
                                          ? 'bg-indigo-600/10 text-indigo-700 dark:text-indigo-300'
                                          : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                                      }`}
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2">
                                          <span className="text-sm font-medium truncate">
                                            {opt.labelAr}
                                          </span>
                                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                                            {opt.countryHint}
                                          </span>
                                        </div>
                                        <p
                                          dir="ltr"
                                          className="text-[11px] text-slate-500 dark:text-slate-400 truncate text-right mt-0.5"
                                        >
                                          {opt.labelEn}
                                        </p>
                                      </div>
                                      {isSelected && (
                                        <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {studySystem === 'other' && (
                    <div>
                      <label
                        htmlFor="signup-custom-system"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        اكتب اسم الدولة أو النظام الدراسي يدوياً
                      </label>
                      <input
                        id="signup-custom-system"
                        type="text"
                        required
                        value={customStudySystem}
                        onChange={(e) => setCustomStudySystem(e.target.value)}
                        placeholder="مثال: البكالوريا الموريتانية أو المنهج الكندي - أونتاريو"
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
