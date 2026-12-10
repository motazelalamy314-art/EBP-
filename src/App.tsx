import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Menu, MessagesSquare, X } from 'lucide-react';
import type {
  AppSettings,
  AppState,
  BranchItem,
  EnglishTrack,
  PageId,
  QuizAttempt,
  SavedNote,
  SourceItem,
  StudyContextPrefill,
  StudySchedule,
  StudyTask,
  SubjectId,
  TeacherChatMessage,
} from './types/study';
import {
  STORAGE_KEY,
  createInitialState,
  findBranchAndLessonById,
  getSubjectDisplayName,
  getTodayDateString,
  mergeExtractedCurriculum,
  toggleLessonCompletionInTree,
  validateAndParseBackup,
} from './utils/studyLogic';
import { recordUserEvent } from './utils/eventTracker';
import {
  PAGE_LABELS_AR,
  describeWebsiteCommandEgyptian,
  resolvePageFromTarget,
  resolveStudyModeFromText,
  resolveSubjectFromText,
  type WebsiteControlCommand,
} from './utils/websiteControl';
import { Sidebar } from './components/Sidebar';
import { LessonVerificationModal } from './components/LessonVerificationModal';
import { DashboardPage } from './pages/DashboardPage';
import { StudyRoomPage } from './pages/StudyRoomPage';
import { TeacherChatPage } from './pages/TeacherChatPage';
import { SnapSolvePage } from './pages/SnapSolvePage';
import { FlashcardsPage } from './pages/FlashcardsPage';
import { CalculatorPage } from './pages/CalculatorPage';
import { SourcesHubPage } from './pages/SourcesHubPage';
import { SchedulerPage } from './pages/SchedulerPage';
import { NotesLibraryPage } from './pages/NotesLibraryPage';
import { ExportBackupPage } from './pages/ExportBackupPage';
import { SettingsPage } from './pages/SettingsPage';
import { ThemesPage } from './pages/ThemesPage';
import { attachInteractiveCards } from './utils/cardInteractivity.js';
import {
  clearAllPdfBlobs,
  deletePdfBlobForSource,
} from './utils/pdfExtractor';
import {
  applyThemeConfigToDocument,
  createThemeConfigFromPreset,
  isLightColor,
  loadThemeConfigFromStorage,
  resetThemeConfigToDefault,
  saveThemeConfigToStorage,
  type ThemeConfig,
} from './utils/themeManager';

function loadPersistedState(): AppState {
  if (typeof window === 'undefined') {
    return createInitialState();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createInitialState();
      const storedTheme = loadThemeConfigFromStorage(initial.settings.theme);
      return {
        ...initial,
        themeConfig: storedTheme,
        settings: {
          ...initial.settings,
          theme: isLightColor(storedTheme.colors.bgMain) ? 'light' : 'dark',
        },
      };
    }
    const parsed = validateAndParseBackup(raw);
    const hasDedicatedTheme = Boolean(window.localStorage.getItem('meridian_theme_config'));
    if (hasDedicatedTheme) {
      const storedTheme = loadThemeConfigFromStorage(parsed.settings.theme);
      return {
        ...parsed,
        themeConfig: storedTheme,
        settings: {
          ...parsed.settings,
          theme: isLightColor(storedTheme.colors.bgMain) ? 'light' : 'dark',
        },
      };
    }
    return parsed;
  } catch {
    return createInitialState();
  }
}

export default function App() {
  const [state, setState] = useState<AppState>(() => loadPersistedState());
  const [activePage, setActivePage] = useState<PageId>(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase();
      const hash = window.location.hash.toLowerCase();
      if (path.includes('calculator') || hash === '#calculator') {
        return 'calculator';
      }
      if (path.includes('flashcards') || hash === '#flashcards') {
        return 'flashcards';
      }
      if (path.includes('export-backup') || hash === '#export-backup') {
        return 'export-backup';
      }
      if (path.includes('themes') || hash === '#themes') {
        return 'themes';
      }
    }
    return 'dashboard';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [studyPrefill, setStudyPrefill] = useState<StudyContextPrefill | null>(null);
  const [exportPrefillNoteId, setExportPrefillNoteId] = useState<string | null>(null);
  const [verificationTarget, setVerificationTarget] = useState<{
    subjectId: SubjectId;
    branchId: string;
    lessonId: string;
  } | null>(null);
  const [teacherChatMessages, setTeacherChatMessages] = useState<TeacherChatMessage[]>([]);
  const [teacherChatSubjectId, setTeacherChatSubjectId] = useState<SubjectId | 'general'>('general');
  const [teacherChatBranchTitle, setTeacherChatBranchTitle] = useState<string>('');
  const [teacherChatLessonKey, setTeacherChatLessonKey] = useState<string>('');
  const [teacherChatLessonTitle, setTeacherChatLessonTitle] = useState<string>('');
  const [aiControlToast, setAiControlToast] = useState<{
    message: string;
    openedPage: PageId;
  } | null>(null);
  const [lessonPassToast, setLessonPassToast] = useState<string | null>(null);

  useEffect(() => {
    if (!lessonPassToast) return;
    const timer = window.setTimeout(() => setLessonPassToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [lessonPassToast]);

  // Attach dedicated JavaScript interactive card border & hover controller
  useEffect(() => {
    return attachInteractiveCards(document.body, '.interactive-card');
  }, []);

  // Track page switches in sessionStorage ("bacc_user_events")
  useEffect(() => {
    recordUserEvent({
      type: 'page_view',
      label: PAGE_LABELS_AR[activePage] || activePage,
      page: activePage,
    });
  }, [activePage]);

  // Lightweight delegated button click tracker into sessionStorage ("bacc_user_events")
  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const btn = targetEl?.closest?.('button') as HTMLButtonElement | null;
      if (!btn) return;
      // Skip nav bar clicks since activePage effect records exact page_view
      if (btn.closest('nav')) return;

      const label = (
        btn.getAttribute('aria-label') ||
        btn.innerText ||
        btn.textContent ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 70);

      if (!label) return;
      recordUserEvent({
        type: 'button_click',
        label,
        page: activePage,
      });
    };

    document.addEventListener('click', handleDocumentClick, true);
    return () => document.removeEventListener('click', handleDocumentClick, true);
  }, [activePage]);

  // Persist all state updates to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [state]);

  // Sync active theme variables & dark/light class on <html>
  const activeThemeConfig =
    state.themeConfig ??
    createThemeConfigFromPreset(
      state.settings.theme === 'light' ? 'clean-light' : 'meridian-dark'
    );

  useEffect(() => {
    applyThemeConfigToDocument(activeThemeConfig);
    saveThemeConfigToStorage(activeThemeConfig);
  }, [activeThemeConfig]);

  const setLessonCompletionState = useCallback(
    (subjectId: SubjectId, branchId: string, lessonId: string, completed: boolean) => {
      setState((prev) => ({
        ...prev,
        subjects: prev.subjects.map((sub) =>
          sub.id !== subjectId
            ? sub
            : {
                ...sub,
                branches: toggleLessonCompletionInTree(
                  sub.branches,
                  branchId,
                  lessonId,
                  completed
                ),
              }
        ),
      }));
    },
    []
  );

  const handleToggleLesson = useCallback(
    (subjectId: SubjectId, branchId: string, lessonId: string) => {
      const subject = state.subjects.find((s) => s.id === subjectId);
      const found = subject
        ? findBranchAndLessonById(subject.branches, branchId, lessonId)
        : null;
      if (!found) return;

      // One-time pass rule: once passed/completed, never allow unchecking or retaking
      if (found.lesson.completed) {
        return;
      }

      setVerificationTarget({ subjectId, branchId, lessonId });
    },
    [state.subjects]
  );

  const handleChangeEnglishTrack = useCallback((track: EnglishTrack) => {
    setState((prev) => ({
      ...prev,
      englishTrack: track,
    }));
  }, []);

  const handleLogPomodoroMinutes = useCallback((minutes: number) => {
    const today = getTodayDateString();
    setState((prev) => {
      const hasToday = prev.studyDates.includes(today);
      return {
        ...prev,
        studyMinutes: prev.studyMinutes + Math.max(1, minutes),
        studyDates: hasToday ? prev.studyDates : [...prev.studyDates, today],
      };
    });
  }, []);

  const handleLaunchStudyRoom = useCallback((prefill: StudyContextPrefill) => {
    const lessonLabel = prefill.lessonTitle || prefill.branchTitle || prefill.subjectId;
    recordUserEvent({
      type: 'lesson_open',
      label: lessonLabel,
      detail: `المادة: ${prefill.subjectId}`,
      page: 'study-room',
    });
    setStudyPrefill(prefill);
    setActivePage('study-room');
  }, []);

  const handleClearPrefill = useCallback(() => {
    setStudyPrefill(null);
  }, []);

  const handleExecuteWebsiteControl = useCallback(
    (commands: WebsiteControlCommand[], replyText: string) => {
      if (!commands || commands.length === 0) return;
      let lastOpenedPage: PageId = activePage;

      for (const cmd of commands) {
        recordUserEvent({
          type: 'ai_action',
          label: `${cmd.action}: ${cmd.target}`,
          detail: cmd.value,
          page: activePage,
        });

        if (cmd.action === 'navigate' || cmd.action === 'open_tool') {
          const targetPage = resolvePageFromTarget(cmd.target);
          if (targetPage) {
            if (targetPage === 'study-room' && cmd.value) {
              const resolvedSub =
                resolveSubjectFromText(cmd.value) ||
                (teacherChatSubjectId !== 'general' ? teacherChatSubjectId : 'arabic');
              setStudyPrefill({
                subjectId: resolvedSub,
                lessonTitle: cmd.value,
                modeId: resolveStudyModeFromText(cmd.value),
              });
            }
            setActivePage(targetPage);
            lastOpenedPage = targetPage;
            continue;
          }

          const fallbackSubject = resolveSubjectFromText(cmd.target);
          if (fallbackSubject) {
            setStudyPrefill({
              subjectId: fallbackSubject,
              lessonTitle: cmd.value || undefined,
              modeId: resolveStudyModeFromText(cmd.value),
            });
            setActivePage('study-room');
            lastOpenedPage = 'study-room';
          }
          continue;
        }

        if (cmd.action === 'create_task') {
          const subjectId =
            resolveSubjectFromText(cmd.target) ||
            resolveSubjectFromText(cmd.value || '') ||
            (teacherChatSubjectId !== 'general' ? teacherChatSubjectId : 'math');
          const taskTitle = (cmd.value || cmd.target || 'مهمة مذاكرة جديدة').trim();
          const modeId = resolveStudyModeFromText(cmd.value);

          setStudyPrefill({
            subjectId,
            lessonTitle: taskTitle,
            modeId,
          });

          const newTask: StudyTask = {
            id: `task_ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            subjectId,
            branchTitle: 'مهمة من المدرس الذكي',
            lessonTitle: taskTitle,
            modeId,
            durationMinutes: 45,
            completed: false,
            notes: 'تم تجهيزها تلقائياً عبر المدرس الذكي',
          };

          setState((prev) => {
            if (!prev.schedule || !Array.isArray(prev.schedule.days) || prev.schedule.days.length === 0) {
              const examDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
              return {
                ...prev,
                schedule: {
                  id: `schedule_ai_${Date.now()}`,
                  examDate,
                  dailyHours: 4,
                  selectedSubjects: [subjectId],
                  days: [
                    {
                      dayIndex: 1,
                      dateLabel: 'اليوم',
                      focusTheme: 'مهام المدرس الذكي',
                      tasks: [newTask],
                    },
                  ],
                  createdAt: new Date().toISOString(),
                },
              };
            }

            return {
              ...prev,
              schedule: {
                ...prev.schedule,
                days: prev.schedule.days.map((d, idx) =>
                  idx === 0 ? { ...d, tasks: [newTask, ...d.tasks] } : d
                ),
              },
            };
          });

          const requestedPage = resolvePageFromTarget(cmd.target);
          const destPage: PageId = requestedPage === 'study-room' ? 'study-room' : 'scheduler';
          setActivePage(destPage);
          lastOpenedPage = destPage;
        }
      }

      if (lastOpenedPage === 'teacher-chat') {
        setAiControlToast(null);
      } else {
        setAiControlToast({
          message: replyText.trim() || describeWebsiteCommandEgyptian(commands[0]),
          openedPage: lastOpenedPage,
        });
      }
    },
    [activePage, teacherChatSubjectId]
  );

  const handleAddSource = useCallback(
    (source: Omit<SourceItem, 'id' | 'createdAt'> & { id?: string }) => {
      const created: SourceItem = {
        ...source,
        id:
          source.id?.trim() ||
          `src_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        sources: [created, ...prev.sources],
      }));
      return created;
    },
    []
  );

  const handleToggleSourceActive = useCallback((sourceId: string) => {
    setState((prev) => ({
      ...prev,
      sources: prev.sources.map((s) =>
        s.id === sourceId ? { ...s, active: !s.active } : s
      ),
    }));
  }, []);

  const handleDeleteSource = useCallback((sourceId: string) => {
    setState((prev) => ({
      ...prev,
      sources: prev.sources.filter((s) => s.id !== sourceId),
    }));
    void deletePdfBlobForSource(sourceId).catch(() => undefined);
  }, []);

  const handleUpdateSubjectCurriculum = useCallback(
    (subjectId: SubjectId, extractedBranches: Array<{ title: string; lessons: string[] }>) => {
      setState((prev) => ({
        ...prev,
        subjects: prev.subjects.map((sub) =>
          sub.id !== subjectId
            ? sub
            : {
                ...sub,
                branches: mergeExtractedCurriculum(sub.branches, extractedBranches),
              }
        ),
      }));
    },
    []
  );

  const handleSetSubjectBranches = useCallback(
    (subjectId: SubjectId, branches: BranchItem[]) => {
      setState((prev) => ({
        ...prev,
        subjects: prev.subjects.map((sub) =>
          sub.id !== subjectId ? sub : { ...sub, branches }
        ),
      }));
    },
    []
  );

  const handleSaveNote = useCallback((note: Omit<SavedNote, 'id' | 'createdAt'>) => {
    const created: SavedNote = {
      ...note,
      id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      notes: [created, ...prev.notes],
    }));
  }, []);

  const handleDeleteNote = useCallback((noteId: string) => {
    setState((prev) => ({
      ...prev,
      notes: prev.notes.filter((n) => n.id !== noteId),
    }));
  }, []);

  const handleRecordQuizAttempt = useCallback(
    (attempt: Omit<QuizAttempt, 'id' | 'createdAt'>) => {
      const created: QuizAttempt = {
        ...attempt,
        id: `quiz_${Date.now()}`,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        quizAttempts: [created, ...prev.quizAttempts],
      }));
    },
    []
  );

  const handleSaveSchedule = useCallback((schedule: StudySchedule | null) => {
    setState((prev) => ({
      ...prev,
      schedule,
    }));
  }, []);

  const handleToggleScheduleTask = useCallback((dayIndex: number, taskId: string) => {
    setState((prev) => {
      if (!prev.schedule) return prev;
      return {
        ...prev,
        schedule: {
          ...prev.schedule,
          days: prev.schedule.days.map((day) =>
            day.dayIndex !== dayIndex
              ? day
              : {
                  ...day,
                  tasks: day.tasks.map((task) =>
                    task.id !== taskId ? task : { ...task, completed: !task.completed }
                  ),
                }
          ),
        },
      };
    });
  }, []);

  const handleUpdateSettings = useCallback((partial: Partial<AppSettings>) => {
    setState((prev) => {
      const nextSettings: AppSettings = {
        ...prev.settings,
        ...partial,
      };
      let nextThemeConfig = prev.themeConfig;
      if (partial.theme && partial.theme !== prev.settings.theme) {
        nextThemeConfig = createThemeConfigFromPreset(
          partial.theme === 'light' ? 'clean-light' : 'meridian-dark'
        );
      }
      return {
        ...prev,
        settings: nextSettings,
        themeConfig: nextThemeConfig,
      };
    });
  }, []);

  const handleChangeThemeConfig = useCallback((nextConfig: ThemeConfig) => {
    saveThemeConfigToStorage(nextConfig);
    applyThemeConfigToDocument(nextConfig);
    const derivedMode = isLightColor(nextConfig.colors.bgMain) ? 'light' : 'dark';
    setState((prev) => ({
      ...prev,
      themeConfig: nextConfig,
      settings: {
        ...prev.settings,
        theme: derivedMode,
      },
    }));
  }, []);

  const handleResetTheme = useCallback(() => {
    const def = resetThemeConfigToDefault();
    setState((prev) => ({
      ...prev,
      themeConfig: def,
      settings: {
        ...prev.settings,
        theme: 'dark',
      },
    }));
  }, []);

  const handleImportBackup = useCallback((restored: AppState) => {
    const nextTheme =
      restored.themeConfig ??
      createThemeConfigFromPreset(
        restored.settings.theme === 'light' ? 'clean-light' : 'meridian-dark'
      );
    saveThemeConfigToStorage(nextTheme);
    applyThemeConfigToDocument(nextTheme);
    setState({
      ...restored,
      themeConfig: nextTheme,
    });
  }, []);

  const handleResetAllData = useCallback(() => {
    const fresh = createInitialState();
    const defTheme = resetThemeConfigToDefault();
    const freshWithTheme: AppState = {
      ...fresh,
      themeConfig: defTheme,
    };
    setState(freshWithTheme);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(freshWithTheme));
    } catch {
      // Ignore
    }
    void clearAllPdfBlobs().catch(() => undefined);
  }, []);

  const activeSourcesCount = state.sources.filter((s) => s.active).length;

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row"
    >
      {/* Persistent Right-Aligned Sidebar */}
      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        activeSourcesCount={activeSourcesCount}
        notesCount={state.notes.length}
      />

      {/* Mobile Header Bar */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="فتح القائمة"
          className="p-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-9 h-8 rounded-lg bg-[#070b19] overflow-hidden flex items-center justify-center shrink-0">
            <img
              src="/assets/aistudio/logo11_67fd04e8.png"
              alt="شعار MERIDIAN"
              className="w-full h-full object-contain scale-[1.65]"
            />
          </div>
          <span className="text-sm font-bold text-slate-900 dark:text-white whitespace-nowrap truncate">
            MERIDIAN · منصة البكالوريا الذكية
          </span>
        </div>
        <div className="w-9" />
      </header>

      {/* Main Content Viewport */}
      <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <div className="max-w-7xl mx-auto">
          {lessonPassToast && (
            <div
              role="status"
              data-testid="lesson-pass-toast"
              className="mb-5 p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-xs sm:text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span className="font-medium leading-relaxed">{lessonPassToast}</span>
              </div>
              <button
                type="button"
                onClick={() => setLessonPassToast(null)}
                aria-label="إغلاق إشعار اجتياز الدرس"
                className="p-1.5 rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {aiControlToast && (
            <div
              role="status"
              className="mb-5 p-3.5 rounded-2xl bg-indigo-600/10 border border-indigo-500/35 text-xs sm:text-sm text-slate-800 dark:text-slate-100 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-indigo-500 shrink-0" />
                <span className="leading-relaxed">{aiControlToast.message}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActivePage('teacher-chat');
                    setAiControlToast(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-500 transition-colors"
                >
                  <MessagesSquare className="w-3.5 h-3.5" />
                  <span>الرجوع للمدرس</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAiControlToast(null)}
                  aria-label="إغلاق الإشعار"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {activePage === 'dashboard' && (
            <DashboardPage
              state={state}
              onToggleLesson={handleToggleLesson}
              onChangeEnglishTrack={handleChangeEnglishTrack}
              onLogPomodoroMinutes={handleLogPomodoroMinutes}
              onNavigate={setActivePage}
              onStudyLesson={handleLaunchStudyRoom}
            />
          )}

          {activePage === 'study-room' && (
            <StudyRoomPage
              state={state}
              prefill={studyPrefill}
              onClearPrefill={handleClearPrefill}
              onChangeEnglishTrack={handleChangeEnglishTrack}
              onSaveNote={handleSaveNote}
              onRecordQuizAttempt={handleRecordQuizAttempt}
            />
          )}

          {activePage === 'teacher-chat' && (
            <TeacherChatPage
              state={state}
              messages={teacherChatMessages}
              onChangeMessages={setTeacherChatMessages}
              selectedSubjectId={teacherChatSubjectId}
              onChangeSubjectId={setTeacherChatSubjectId}
              selectedBranchTitle={teacherChatBranchTitle}
              onChangeBranchTitle={setTeacherChatBranchTitle}
              selectedLessonKey={teacherChatLessonKey}
              onChangeLessonKey={setTeacherChatLessonKey}
              selectedLessonTitle={teacherChatLessonTitle}
              onChangeLessonTitle={setTeacherChatLessonTitle}
              onExecuteWebsiteControl={handleExecuteWebsiteControl}
            />
          )}

          {activePage === 'snap-solve' && (
            <SnapSolvePage state={state} onNavigate={setActivePage} />
          )}

          {activePage === 'flashcards' && (
            <FlashcardsPage state={state} onNavigate={setActivePage} />
          )}

          {activePage === 'calculator' && <CalculatorPage state={state} />}

          {activePage === 'sources' && (
            <SourcesHubPage
              state={state}
              onAddSource={handleAddSource}
              onToggleSourceActive={handleToggleSourceActive}
              onDeleteSource={handleDeleteSource}
              onUpdateSubjectCurriculum={handleUpdateSubjectCurriculum}
              onSetSubjectBranches={handleSetSubjectBranches}
              onToggleAutoSync={(enabled) => handleUpdateSettings({ autoSyncSources: enabled })}
              onLaunchStudyRoom={handleLaunchStudyRoom}
            />
          )}

          {activePage === 'scheduler' && (
            <SchedulerPage
              state={state}
              onSaveSchedule={handleSaveSchedule}
              onToggleTask={handleToggleScheduleTask}
              onLaunchStudyTask={handleLaunchStudyRoom}
            />
          )}

          {activePage === 'notes' && (
            <NotesLibraryPage
              state={state}
              onDeleteNote={handleDeleteNote}
              onExportNote={(noteId) => {
                setExportPrefillNoteId(noteId);
                setActivePage('export-backup');
              }}
            />
          )}

          {activePage === 'themes' && (
            <ThemesPage
              themeConfig={activeThemeConfig}
              onChangeThemeConfig={handleChangeThemeConfig}
              onResetTheme={handleResetTheme}
            />
          )}

          {activePage === 'export-backup' && (
            <ExportBackupPage
              state={state}
              prefillNoteId={exportPrefillNoteId}
              onClearPrefillNote={() => setExportPrefillNoteId(null)}
              onImportBackup={handleImportBackup}
              onNavigate={setActivePage}
            />
          )}

          {activePage === 'settings' && (
            <SettingsPage
              state={state}
              onUpdateSettings={handleUpdateSettings}
              onChangeEnglishTrack={handleChangeEnglishTrack}
              onImportBackup={handleImportBackup}
              onResetAllData={handleResetAllData}
            />
          )}
        </div>
      </main>

      {(() => {
        if (!verificationTarget) return null;
        const targetSubject = state.subjects.find(
          (s) => s.id === verificationTarget.subjectId
        );
        if (!targetSubject) return null;
        const found = findBranchAndLessonById(
          targetSubject.branches,
          verificationTarget.branchId,
          verificationTarget.lessonId
        );
        if (!found || found.lesson.completed) return null;

        const languageSchoolMode = state.settings.languageSchoolMode ?? true;
        const subjectName = getSubjectDisplayName(targetSubject, languageSchoolMode);
        const subjectActiveSources = state.sources.filter(
          (s) => s.subjectId === targetSubject.id && s.active
        );

        return (
          <LessonVerificationModal
            settings={state.settings}
            subjectId={targetSubject.id}
            subjectName={subjectName}
            branchTitle={found.branchPath}
            lessonTitle={found.lesson.title}
            activeSources={subjectActiveSources}
            onClose={() => setVerificationTarget(null)}
            onPassed={(evaluation) => {
              setLessonCompletionState(
                verificationTarget.subjectId,
                verificationTarget.branchId,
                verificationTarget.lessonId,
                true
              );
              setLessonPassToast(
                `أحسنت! اجتزت اختبار إتمام درس «${found.lesson.title}» بنجاح (${evaluation.correct} من ${evaluation.total} · ${evaluation.percent}%) وتم تسجيله كمكتمل.`
              );
              setVerificationTarget(null);
            }}
          />
        );
      })()}
    </div>
  );
}
