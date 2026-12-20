import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Menu, MessagesSquare, RefreshCw, X } from 'lucide-react';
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
  createInitialState,
  findBranchAndLessonById,
  getSubjectDisplayName,
  getTodayDateString,
  mergeExtractedCurriculum,
  toggleLessonCompletionInTree,
  validateAndParseBackup,
} from './utils/studyLogic';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AuthEntryPage } from './pages/AuthEntryPage';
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
import {
  PomodoroBreakModal,
  PomodoroFloatingMiniTimer,
} from './components/PomodoroBreakModal';
import {
  PomodoroProvider,
  isStudyLockedPage,
  usePomodoro,
} from './context/PomodoroContext';
import { isWebsiteCommandBlockedDuringBreak } from './utils/pomodoroLock';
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
import {
  getSecretKeywordStorageKey,
  loadSecretKeywordEntries,
  saveSecretKeywordEntries,
  upsertSecretKeywordEntry,
  type SecretKeywordEntry,
} from './utils/secretKeyword';

function loadPersistedState(storageKey: string): AppState {
  if (typeof window === 'undefined') {
    return createInitialState();
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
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
  return (
    <AuthProvider>
      <AppAuthGate />
    </AuthProvider>
  );
}

function AppAuthGate() {
  const auth = useAuth();
  if (!auth.session) {
    return <AuthEntryPage />;
  }
  return <AuthenticatedWorkspace key={auth.activeStateStorageKey} />;
}

function AuthenticatedWorkspace() {
  const auth = useAuth();
  const [state, setState] = useState<AppState>(() =>
    loadPersistedState(auth.activeStateStorageKey)
  );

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

  return (
    <PomodoroProvider
      focusMinutes={state.settings.pomodoroFocusMinutes}
      breakMinutes={state.settings.pomodoroBreakMinutes}
      onLogPomodoroMinutes={handleLogPomodoroMinutes}
    >
      <AppShell
        state={state}
        setState={setState}
        storageKey={auth.activeStateStorageKey}
        onLogPomodoroMinutes={handleLogPomodoroMinutes}
      />
    </PomodoroProvider>
  );
}

interface AppShellProps {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  storageKey: string;
  onLogPomodoroMinutes: (minutes: number) => void;
}

function AppShell({ state, setState, storageKey, onLogPomodoroMinutes }: AppShellProps) {
  const auth = useAuth();
  const pomodoro = usePomodoro();
  const secretKeywordStorageKey = getSecretKeywordStorageKey(storageKey);
  const [secretKeywords, setSecretKeywords] = useState<SecretKeywordEntry[]>(() =>
    loadSecretKeywordEntries(secretKeywordStorageKey)
  );
  useEffect(() => {
    setSecretKeywords(loadSecretKeywordEntries(secretKeywordStorageKey));
  }, [secretKeywordStorageKey]);
  const handleAutoSaveSecretKeyword = useCallback(
    (entry: {
      subjectId: SubjectId;
      subjectNameAr: string;
      branchTitle: string;
      lessonTitle: string;
      phrase: string;
      isStrictArabic?: boolean;
    }) => {
      setSecretKeywords((prev) => {
        const { nextEntries } = upsertSecretKeywordEntry(prev, entry);
        saveSecretKeywordEntries(secretKeywordStorageKey, nextEntries);
        return nextEntries;
      });
    },
    [secretKeywordStorageKey]
  );
  const handleDeleteSecretKeyword = useCallback(
    (entryId: string) => {
      setSecretKeywords((prev) => {
        const nextEntries = prev.filter((item) => item.id !== entryId);
        saveSecretKeywordEntries(secretKeywordStorageKey, nextEntries);
        return nextEntries;
      });
    },
    [secretKeywordStorageKey]
  );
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

  // Immediately close any open verification quiz modal when Pomodoro enters break mode
  useEffect(() => {
    if (pomodoro.isStudyLocked) {
      setVerificationTarget(null);
      setAiControlToast(null);
    }
  }, [pomodoro.isStudyLocked]);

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

  // Persist all state updates to the active isolated localStorage key
  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [state, storageKey]);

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

  const handleNavigate = useCallback(
    (targetPage: PageId) => {
      if (pomodoro.isStudyLocked && isStudyLockedPage(targetPage)) {
        setMobileMenuOpen(false);
        pomodoro.notifyBreakStudyBlocked();
        return;
      }
      setActivePage(targetPage);
    },
    [pomodoro]
  );

  const handleToggleLesson = useCallback(
    (subjectId: SubjectId, branchId: string, lessonId: string) => {
      if (pomodoro.isStudyLocked) {
        pomodoro.notifyBreakStudyBlocked();
        return;
      }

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
    [pomodoro, state.subjects]
  );

  const handleChangeEnglishTrack = useCallback((track: EnglishTrack) => {
    setState((prev) => ({
      ...prev,
      englishTrack: track,
    }));
  }, []);

  const handleLogPomodoroMinutes = onLogPomodoroMinutes;

  const handleLaunchStudyRoom = useCallback(
    (prefill: StudyContextPrefill) => {
      if (pomodoro.isStudyLocked) {
        pomodoro.notifyBreakStudyBlocked();
        return;
      }
      const lessonLabel = prefill.lessonTitle || prefill.branchTitle || prefill.subjectId;
      recordUserEvent({
        type: 'lesson_open',
        label: lessonLabel,
        detail: `المادة: ${prefill.subjectId}`,
        page: 'study-room',
      });
      setStudyPrefill(prefill);
      setActivePage('study-room');
    },
    [pomodoro]
  );

  const handleClearPrefill = useCallback(() => {
    setStudyPrefill(null);
  }, []);

  const handleExecuteWebsiteControl = useCallback(
    (commands: WebsiteControlCommand[], replyText: string) => {
      if (!commands || commands.length === 0) return;
      let lastOpenedPage: PageId = activePage;
      let blockedByBreak = false;
      let breakLockCurrentlyActive = pomodoro.isStudyLocked;

      for (const cmd of commands) {
        recordUserEvent({
          type: 'ai_action',
          label: `${cmd.action}: ${cmd.target}`,
          detail: cmd.value,
          page: activePage,
        });

        if (cmd.action === 'switch_pomodoro_mode') {
          const hint = `${cmd.value || ''} ${cmd.target || ''}`.toLowerCase();
          const nextMode =
            hint.includes('break') || hint.includes('راحة') || hint.includes('استراحة')
              ? 'break'
              : 'focus';
          if (nextMode === 'break') {
            pomodoro.switchMode('break', { autoStart: true, enforceOverlay: true });
            breakLockCurrentlyActive = true;
          } else {
            pomodoro.endBreakAndResumeFocus();
            breakLockCurrentlyActive = false;
          }
          continue;
        }

        if (breakLockCurrentlyActive && isWebsiteCommandBlockedDuringBreak(cmd)) {
          blockedByBreak = true;
          pomodoro.notifyBreakStudyBlocked();
          continue;
        }

        if (cmd.action === 'start_pomodoro') {
          pomodoro.startTimer();
          continue;
        }

        if (cmd.action === 'pause_pomodoro') {
          pomodoro.pauseTimer();
          continue;
        }

        if (cmd.action === 'reset_pomodoro') {
          pomodoro.resetTimer();
          continue;
        }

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

      if (blockedByBreak || lastOpenedPage === 'teacher-chat') {
        setAiControlToast(null);
      } else {
        setAiControlToast({
          message: replyText.trim() || describeWebsiteCommandEgyptian(commands[0]),
          openedPage: lastOpenedPage,
        });
      }
    },
    [activePage, pomodoro, setState, teacherChatSubjectId]
  );

  // Expose DOM-level control_website bridge for Pomodoro and navigation hooks
  useEffect(() => {
    const win = window as unknown as {
      __meridianControlWebsite?: (command: WebsiteControlCommand) => void;
    };
    const dispatchSingle = (command: WebsiteControlCommand) => {
      handleExecuteWebsiteControl([command], '');
    };
    win.__meridianControlWebsite = dispatchSingle;

    const handleCustomControl = (event: Event) => {
      const detail = (event as CustomEvent<WebsiteControlCommand | WebsiteControlCommand[]>).detail;
      if (!detail) return;
      const list = Array.isArray(detail) ? detail : [detail];
      handleExecuteWebsiteControl(list, '');
    };

    window.addEventListener('meridian:control-website', handleCustomControl);
    return () => {
      delete win.__meridianControlWebsite;
      window.removeEventListener('meridian:control-website', handleCustomControl);
    };
  }, [handleExecuteWebsiteControl]);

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
      window.localStorage.setItem(storageKey, JSON.stringify(freshWithTheme));
    } catch {
      // Ignore
    }
    void clearAllPdfBlobs().catch(() => undefined);
  }, [storageKey]);

  const handleRetrySubjectsWithModel = useCallback(async () => {
    const candidateModel =
      state.settings.provider === 'openrouter_backend' ||
      (state.settings.provider === 'openai_compatible' &&
        state.settings.openAiPreset === 'openrouter')
        ? state.settings.customModelId.trim() || state.settings.modelId
        : undefined;
    return auth.retryDiscoverSubjects({ preferredModel: candidateModel });
  }, [auth, state.settings.customModelId, state.settings.modelId, state.settings.openAiPreset, state.settings.provider]);

  const activeSourcesCount = state.sources.filter((s) => s.active).length;

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col md:flex-row"
    >
      {/* Persistent Right-Aligned Sidebar */}
      <Sidebar
        activePage={activePage}
        onNavigate={handleNavigate}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        activeSourcesCount={activeSourcesCount}
        notesCount={state.notes.length}
        isBreakLocked={pomodoro.isStudyLocked}
        subjectsCount={state.subjects.length}
        userProfile={
          auth.currentUser
            ? {
                name: auth.currentUser.name,
                studySystemLabel: auth.currentUser.studySystemLabel,
                yearOfStudyLabel: auth.currentUser.yearOfStudyLabel,
              }
            : null
        }
        isGuest={auth.isGuest}
        onLogout={auth.logout}
      />

      {/* Mobile Header Bar */}
      <header className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800">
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
            {auth.currentUser
              ? `MERIDIAN · ${auth.currentUser.studySystemLabel}`
              : auth.isGuest
                ? 'MERIDIAN · وضع الضيف'
                : 'MERIDIAN'}
          </span>
        </div>
        <div className="flex items-center justify-end min-w-[36px] shrink-0">
          <PomodoroFloatingMiniTimer
            activePage={activePage}
            onNavigate={handleNavigate}
            variant="mobile"
          />
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <div className="max-w-7xl mx-auto">
          <PomodoroFloatingMiniTimer
            activePage={activePage}
            onNavigate={handleNavigate}
            variant="desktop"
          />
          {auth.discoveryNotice &&
            !(
              auth.discoveryNoticeVariant === 'warning' &&
              activePage === 'dashboard' &&
              auth.needsSubjectRetry
            ) && (
            <div
              role={auth.discoveryNoticeVariant === 'warning' ? 'alert' : 'status'}
              data-testid="discovery-notice-toast"
              className={`mb-5 p-3.5 rounded-2xl border text-xs sm:text-sm flex flex-wrap items-center justify-between gap-3 ${
                auth.discoveryNoticeVariant === 'warning'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-900 dark:text-amber-200'
                  : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-900 dark:text-emerald-200'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {auth.discoveryNoticeVariant === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                )}
                <span className="font-medium leading-relaxed">{auth.discoveryNotice}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {auth.discoveryNoticeVariant === 'warning' && auth.currentUser && (
                  <button
                    type="button"
                    disabled={auth.isDiscoveringSubjects}
                    onClick={async () => {
                      const res = await handleRetrySubjectsWithModel();
                      if (res.ok && res.subjects && res.subjects.length > 0) {
                        setState((prev) => ({ ...prev, subjects: res.subjects! }));
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-600 text-white hover:bg-amber-500 disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${auth.isDiscoveringSubjects ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {auth.isDiscoveringSubjects
                        ? 'جاري إعادة جلب المواد...'
                        : 'إعادة جلب المواد'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={auth.clearDiscoveryNotice}
                  aria-label="إغلاق إشعار تجهيز المواد"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
          {pomodoro.breakCompletedNotice && (
            <div
              role="status"
              data-testid="pomodoro-break-completed-notice"
              className="mb-5 p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-xs sm:text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span className="font-semibold leading-relaxed">
                  {pomodoro.breakCompletedNotice}
                </span>
              </div>
              <button
                type="button"
                onClick={pomodoro.clearBreakCompletedNotice}
                aria-label="إغلاق إشعار انتهاء الاستراحة"
                className="p-1.5 rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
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
                    handleNavigate('teacher-chat');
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
              onNavigate={handleNavigate}
              onStudyLesson={handleLaunchStudyRoom}
              userProfile={
                auth.currentUser
                  ? {
                      name: auth.currentUser.name,
                      studySystemLabel: auth.currentUser.studySystemLabel,
                      yearOfStudyLabel: auth.currentUser.yearOfStudyLabel,
                    }
                  : null
              }
              needsSubjectRetry={auth.needsSubjectRetry}
              onRetryDiscoverSubjects={handleRetrySubjectsWithModel}
              onReplaceSubjects={(subjects) => {
                setState((prev) => ({
                  ...prev,
                  subjects,
                }));
              }}
            />
          )}

          {activePage === 'study-room' && (
            <StudyRoomPage
              state={state}
              prefill={studyPrefill}
              onClearPrefill={handleClearPrefill}
              onChangeEnglishTrack={handleChangeEnglishTrack}
              onSaveNote={handleSaveNote}
              onAutoSaveSecretKeyword={handleAutoSaveSecretKeyword}
              onRecordQuizAttempt={handleRecordQuizAttempt}
              studentName={auth.personalizedStudentName}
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
              studentName={auth.personalizedStudentName}
            />
          )}

          {activePage === 'snap-solve' && (
            <SnapSolvePage
              state={state}
              onNavigate={handleNavigate}
              studentName={auth.personalizedStudentName}
            />
          )}

          {activePage === 'flashcards' && (
            <FlashcardsPage state={state} onNavigate={handleNavigate} />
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
              secretKeywords={secretKeywords}
              onDeleteSecretKeyword={handleDeleteSecretKeyword}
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
              onNavigate={handleNavigate}
            />
          )}

          {activePage === 'settings' && (
            <SettingsPage
              state={state}
              onUpdateSettings={handleUpdateSettings}
              onChangeEnglishTrack={handleChangeEnglishTrack}
              onImportBackup={handleImportBackup}
              onResetAllData={handleResetAllData}
              userProfile={
                auth.currentUser
                  ? {
                      name: auth.currentUser.name,
                      yearOfBirth: auth.currentUser.yearOfBirth,
                      studySystemLabel: auth.currentUser.studySystemLabel,
                      yearOfStudyLabel: auth.currentUser.yearOfStudyLabel,
                    }
                  : null
              }
              isGuest={auth.isGuest}
              onLogout={auth.logout}
              onRetryDiscoverSubjects={handleRetrySubjectsWithModel}
              onReplaceSubjects={(subjects) => {
                setState((prev) => ({
                  ...prev,
                  subjects,
                }));
              }}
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

      {/* Full-Screen Non-Dismissible Pomodoro Break Lock Overlay */}
      <PomodoroBreakModal activePage={activePage} />
    </div>
  );
}
