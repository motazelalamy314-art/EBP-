import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  BookOpenCheck,
  MessagesSquare,
  Camera,
  Layers,
  Calculator,
  FolderUp,
  CalendarClock,
  BookmarkCheck,
  FileOutput,
  Lock,
  LogOut,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  Settings,
  X,
} from 'lucide-react';
import type { PageId } from '../types/study';
import { isStudyLockedPage } from '../utils/pomodoroLock';

interface SidebarProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  activeSourcesCount: number;
  notesCount: number;
  isBreakLocked?: boolean;
  subjectsCount?: number;
  userProfile?: {
    name: string;
    studySystemLabel: string;
    yearOfStudyLabel: string;
  } | null;
  isGuest?: boolean;
  onLogout?: () => void;
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'meridian_sidebar_collapsed';

const NAV_ITEMS: Array<{
  id: PageId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'لوحة التحكم', icon: LayoutDashboard },
  { id: 'study-room', label: 'غرفة المذاكرة بالـ 9 أوضاع', icon: BookOpenCheck },
  { id: 'teacher-chat', label: 'اتكلم مع المدرس', icon: MessagesSquare },
  { id: 'snap-solve', label: 'حل المسائل بالصورة', icon: Camera },
  { id: 'flashcards', label: 'البطاقات التعليمية', icon: Layers },
  { id: 'calculator', label: 'حاسبة المذاكرة', icon: Calculator },
  { id: 'sources', label: 'مصادر المنهج', icon: FolderUp },
  { id: 'scheduler', label: 'الجدول الذكي', icon: CalendarClock },
  { id: 'notes', label: 'مكتبة الملخصات', icon: BookmarkCheck },
  { id: 'themes', label: 'المظاهر', icon: Palette },
  { id: 'export-backup', label: 'تصدير والنسخ الاحتياطي', icon: FileOutput },
  { id: 'settings', label: 'الإعدادات', icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activePage,
  onNavigate,
  mobileOpen,
  onCloseMobile,
  activeSourcesCount,
  notesCount,
  isBreakLocked = false,
  subjectsCount = 9,
  userProfile = null,
  isGuest = false,
  onLogout,
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(collapsed));
    } catch {
      // Ignore storage quota/access errors gracefully
    }
  }, [collapsed]);

  const handleSelect = (id: PageId) => {
    onNavigate(id);
    onCloseMobile();
  };

  const renderNavContent = (isCompactRail: boolean) => (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 overflow-hidden">
      {/* Brand Header */}
      <div
        className={`flex items-center border-b border-slate-200 dark:border-slate-800 transition-all duration-300 ${
          isCompactRail
            ? 'flex-col justify-center gap-2 px-2 py-3.5'
            : 'justify-between gap-2 px-4 py-4'
        }`}
      >
        <div
          className={`flex items-center min-w-0 ${
            isCompactRail ? 'justify-center' : 'gap-2.5'
          }`}
        >
          <div
            title={
              userProfile
                ? `MERIDIAN · ${userProfile.studySystemLabel} · ${userProfile.yearOfStudyLabel}`
                : isGuest
                  ? 'MERIDIAN · وضع الضيف'
                  : 'MERIDIAN · منصة المذاكرة الذكية'
            }
            className={`rounded-xl bg-[#070b19] overflow-hidden flex items-center justify-center shrink-0 transition-all duration-300 ${
              isCompactRail ? 'w-10 h-9' : 'w-11 h-10'
            }`}
          >
            <img
              src="/assets/aistudio/logo11_67fd04e8.png"
              alt="شعار MERIDIAN"
              className="w-full h-full object-contain scale-[1.65]"
            />
          </div>
          {!isCompactRail && (
            <div className="min-w-0">
              <div
                dir="ltr"
                className="text-base font-extrabold tracking-wide text-slate-900 dark:text-white truncate text-right"
              >
                MERIDIAN
              </div>
              <div
                data-testid="sidebar-brand-subtitle"
                className="text-xs text-slate-500 dark:text-slate-400 truncate"
              >
                {userProfile
                  ? `${userProfile.studySystemLabel} · ${userProfile.yearOfStudyLabel}`
                  : isGuest
                    ? 'وضع الضيف'
                    : 'منصة المذاكرة الذكية'}
              </div>
            </div>
          )}
        </div>

        {/* Desktop Collapse/Expand Rail Toggle */}
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          aria-label={isCompactRail ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
          title={isCompactRail ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
          className="hidden md:inline-flex items-center justify-center p-2 rounded-lg text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
        >
          {isCompactRail ? (
            <PanelRightOpen className="w-4 h-4" />
          ) : (
            <PanelRightClose className="w-4 h-4" />
          )}
        </button>

        {/* Mobile Drawer Close Button */}
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="إغلاق القائمة الجانبية"
          className="md:hidden p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav
        aria-label="التنقل الرئيسي"
        className={`flex-1 py-3.5 space-y-1 overflow-y-auto transition-all duration-300 ${
          isCompactRail ? 'px-2' : 'px-3'
        }`}
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          const isLockedByBreak = isBreakLocked && isStudyLockedPage(item.id);
          const metaCount =
            item.id === 'sources' && activeSourcesCount > 0
              ? activeSourcesCount
              : item.id === 'notes' && notesCount > 0
                ? notesCount
                : null;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              aria-current={isActive ? 'page' : undefined}
              aria-label={item.label}
              title={
                isLockedByBreak
                  ? `${item.label} — مقفل مؤقتاً خلال وقت الاستراحة`
                  : metaCount !== null
                    ? `${item.label} (${metaCount})`
                    : item.label
              }
              className={`relative w-full flex items-center rounded-xl text-sm font-semibold transition-all whitespace-nowrap ${
                isCompactRail
                  ? 'justify-center px-2 py-3'
                  : 'justify-between px-3.5 py-3'
              } ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : isLockedByBreak
                    ? 'text-slate-400 dark:text-slate-500 hover:bg-slate-100/70 dark:hover:bg-slate-800/50'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span
                className={`flex items-center min-w-0 ${
                  isCompactRail ? 'justify-center' : 'gap-3'
                }`}
              >
                <Icon className={isCompactRail ? 'w-5 h-5 shrink-0' : 'w-4 h-4 shrink-0'} />
                {!isCompactRail && <span className="truncate">{item.label}</span>}
              </span>

              {!isCompactRail && isLockedByBreak && (
                <Lock className="w-3.5 h-3.5 shrink-0 text-amber-500" aria-hidden="true" />
              )}

              {!isCompactRail && !isLockedByBreak && metaCount !== null && (
                <span
                  className={`text-xs font-mono tabular-nums ${
                    isActive ? 'text-indigo-100' : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {metaCount}
                </span>
              )}

              {isCompactRail && isLockedByBreak && (
                <Lock
                  aria-hidden="true"
                  className="absolute top-1.5 left-1.5 w-3 h-3 text-amber-500"
                />
              )}

              {isCompactRail && !isLockedByBreak && metaCount !== null && (
                <span
                  aria-hidden="true"
                  className={`absolute top-1.5 left-1.5 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-mono font-bold tabular-nums flex items-center justify-center ${
                    isActive
                      ? 'bg-white text-indigo-700'
                      : 'bg-indigo-600 text-white'
                  }`}
                >
                  {metaCount > 99 ? '99+' : metaCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer Info & Account Switch */}
      <div
        className={`border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 ${
          isCompactRail ? 'px-2 py-3 flex flex-col items-center gap-2' : 'px-4 py-3.5 space-y-2.5'
        }`}
      >
        {!isCompactRail && (
          <div className="min-w-0">
            <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">
              {userProfile ? userProfile.name : isGuest ? 'وضع الضيف' : 'نظام البكالوريا المصرية'}
            </p>
            <p className="mt-0.5 truncate">
              {userProfile
                ? `${userProfile.studySystemLabel} · ${userProfile.yearOfStudyLabel}`
                : 'منصة المذاكرة الذكية'}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
              {subjectsCount} مادة دراسية
            </p>
          </div>
        )}
        {onLogout && (
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onLogout();
            }}
            data-testid="sidebar-logout-button"
            aria-label={isGuest ? 'تبديل الحساب أو تسجيل الدخول' : 'تسجيل الخروج'}
            title={isGuest ? 'تبديل الحساب أو تسجيل الدخول' : 'تسجيل الخروج'}
            className={`w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-xs font-semibold ${
              isCompactRail ? 'p-2.5' : 'px-3 py-2'
            }`}
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {!isCompactRail && (
              <span className="truncate">
                {isGuest ? 'تسجيل الدخول / حساب' : 'تسجيل الخروج'}
              </span>
            )}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent right-aligned sidebar (md: and up) */}
      <aside
        className={`hidden md:block shrink-0 sticky top-0 h-screen transition-[width] duration-300 ease-in-out ${
          collapsed ? 'w-20' : 'w-64'
        }`}
      >
        {renderNavContent(collapsed)}
      </aside>

      {/* Mobile slide-over drawer (below md) */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10 shadow-2xl">
            {renderNavContent(false)}
          </aside>
        </div>
      )}
    </>
  );
};

