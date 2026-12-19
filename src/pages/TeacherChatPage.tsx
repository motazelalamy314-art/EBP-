import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  GraduationCap,
  Loader2,
  MessagesSquare,
  Send,
  Trash2,
  User,
  Wand2,
} from 'lucide-react';
import type { AppState, SubjectId, TeacherChatMessage } from '../types/study';
import {
  buildTeacherChatSystemPrompt,
  flattenBranchesWithPaths,
  flattenLessonsWithPaths,
  getSubjectDisplayName,
  isEnglishStemSubject,
  isStrictArabicSubject,
  sanitizeStrictArabicOutput,
} from '../utils/studyLogic';
import {
  researchCurriculumSourcesWithGemini,
  sendTeacherChatTurn,
} from '../utils/aiClient';
import { recordUserEvent } from '../utils/eventTracker';
import {
  dedupeWebsiteCommands,
  describeWebsiteCommandEgyptian,
  describeWebsiteCommandStrictEgyptian,
  extractWebsiteCommandsFromText,
  parseRawToolCallsArray,
  type WebsiteControlCommand,
} from '../utils/websiteControl';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { STUDY_PAUSED_EVENT, usePomodoro } from '../context/PomodoroContext';

interface TeacherChatPageProps {
  state: AppState;
  messages: TeacherChatMessage[];
  onChangeMessages: React.Dispatch<React.SetStateAction<TeacherChatMessage[]>>;
  selectedSubjectId: SubjectId | 'general';
  onChangeSubjectId: (id: SubjectId | 'general') => void;
  selectedBranchTitle: string;
  onChangeBranchTitle: (branchTitle: string) => void;
  selectedLessonKey: string;
  onChangeLessonKey: (lessonKey: string) => void;
  selectedLessonTitle: string;
  onChangeLessonTitle: (lessonTitle: string) => void;
  onExecuteWebsiteControl?: (commands: WebsiteControlCommand[], replyText: string) => void;
  studentName?: string;
}

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const TeacherChatPage: React.FC<TeacherChatPageProps> = ({
  state,
  messages,
  onChangeMessages,
  selectedSubjectId,
  onChangeSubjectId,
  selectedBranchTitle,
  onChangeBranchTitle,
  selectedLessonKey,
  onChangeLessonKey,
  selectedLessonTitle,
  onChangeLessonTitle,
  onExecuteWebsiteControl,
  studentName,
}) => {
  const [draft, setDraft] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [headerCollapsed, setHeaderCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('meridian_teacher_header_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(
        'meridian_teacher_header_collapsed',
        String(headerCollapsed)
      );
    } catch {
      // Ignore storage quota/access errors gracefully
    }
  }, [headerCollapsed]);

  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const chatSessionRef = useRef<number>(0);
  const { isStudyLocked, notifyBreakStudyBlocked } = usePomodoro();

  useEffect(() => {
    const handleStudyPaused = () => {
      chatSessionRef.current += 1;
      setIsLoading(false);
      inputRef.current?.blur();
    };
    window.addEventListener(STUDY_PAUSED_EVENT, handleStudyPaused);
    return () => window.removeEventListener(STUDY_PAUSED_EVENT, handleStudyPaused);
  }, []);

  useEffect(() => {
    if (isStudyLocked) {
      chatSessionRef.current += 1;
      setIsLoading(false);
      inputRef.current?.blur();
    }
  }, [isStudyLocked]);

  const languageSchoolMode = state.settings.languageSchoolMode ?? true;

  const selectedSubject = useMemo(
    () =>
      selectedSubjectId === 'general'
        ? null
        : state.subjects.find((s) => s.id === selectedSubjectId) || null,
    [state.subjects, selectedSubjectId]
  );

  const selectedSubjectDisplay = selectedSubject
    ? getSubjectDisplayName(selectedSubject, languageSchoolMode)
    : 'محادثة حرة عامة';

  const isCurrentEngStem = Boolean(
    selectedSubject && isEnglishStemSubject(selectedSubject.id, languageSchoolMode)
  );
  const isStrictArabic = Boolean(
    selectedSubject &&
      isStrictArabicSubject(
        selectedSubjectDisplay,
        selectedSubject.id,
        selectedSubject.isStrictArabic
      )
  );

  const availableBranches = useMemo(
    () => (selectedSubject ? flattenBranchesWithPaths(selectedSubject.branches) : []),
    [selectedSubject]
  );

  const currentBranchNode = useMemo(
    () =>
      availableBranches.find(
        (b) => b.fullPath === selectedBranchTitle || b.title === selectedBranchTitle
      ),
    [availableBranches, selectedBranchTitle]
  );

  const availableLessons = useMemo(() => {
    if (!selectedSubject) return [];
    return currentBranchNode
      ? flattenLessonsWithPaths(
          [currentBranchNode.branch],
          currentBranchNode.path.slice(0, -1)
        )
      : flattenLessonsWithPaths(selectedSubject.branches);
  }, [selectedSubject, currentBranchNode]);

  const relevantActiveSources = useMemo(() => {
    if (selectedSubjectId === 'general') {
      return state.sources.filter((s) => s.active);
    }
    return state.sources.filter((s) => s.subjectId === selectedSubjectId && s.active);
  }, [state.sources, selectedSubjectId]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isLoading]);

  const handleSubjectSelect = (value: string) => {
    const nextId = value === 'general' ? 'general' : (value as SubjectId);
    onChangeSubjectId(nextId);
    onChangeBranchTitle('');
    onChangeLessonKey('');
    onChangeLessonTitle('');
    setErrorMsg('');
  };

  const handleBranchSelect = (branchPath: string) => {
    onChangeBranchTitle(branchPath);
    onChangeLessonKey('');
    onChangeLessonTitle('');
    setErrorMsg('');
  };

  const handleLessonSelect = (key: string) => {
    onChangeLessonKey(key);
    if (!key) {
      onChangeLessonTitle('');
      return;
    }
    const found = availableLessons.find(
      (entry) => `${entry.branchId}::${entry.lesson.id}` === key
    );
    if (found) {
      onChangeLessonTitle(found.lesson.title);
      if (!selectedBranchTitle) {
        onChangeBranchTitle(found.branchPath);
      }
      recordUserEvent({
        type: 'lesson_open',
        label: found.lesson.title,
        detail: selectedSubjectDisplay,
        page: 'teacher-chat',
      });
    }
  };

  const handleClearChat = () => {
    if (isLoading) return;
    onChangeMessages([]);
    setErrorMsg('');
    inputRef.current?.focus();
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // Clipboard unavailable silently
    }
  };

  const sendMessage = async (rawText?: string) => {
    if (isStudyLocked) {
      notifyBreakStudyBlocked();
      return;
    }
    const cleanText = (rawText ?? draft).trim();
    if (!cleanText || isLoading) return;

    setErrorMsg('');
    if (rawText === undefined) {
      setDraft('');
    }

    const activeChatSession = chatSessionRef.current + 1;
    chatSessionRef.current = activeChatSession;

    const userMessage: TeacherChatMessage = {
      id: `msg_u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      content: cleanText,
      createdAt: new Date().toISOString(),
      subjectId: selectedSubjectId,
      subjectLabel: selectedSubjectDisplay,
      lessonLabel: selectedLessonTitle || selectedBranchTitle || undefined,
    };

    const nextHistory = [...messages, userMessage];
    onChangeMessages(nextHistory);
    setIsLoading(true);

    try {
      // Stage 1: Gemini 3.5 Flash-Lite scans ALL active curriculum sources (YouTube transcripts, OCRed books, files)
      let researchBrief = '';
      if (relevantActiveSources.length > 0) {
        const researchResult = await researchCurriculumSourcesWithGemini({
          subject: selectedSubjectDisplay || 'محادثة عامة في المنهج',
          lessonTitle: selectedLessonTitle || undefined,
          branchTitle: selectedBranchTitle || undefined,
          queryOrExtractedQuestions: cleanText,
          activeSources: relevantActiveSources,
          mode: 'teacher_chat',
        });
        if (chatSessionRef.current !== activeChatSession) {
          return;
        }
        researchBrief = researchResult.researchBrief;
      }

      const systemInstruction = buildTeacherChatSystemPrompt({
        basePersona: state.settings.systemInstruction,
        subjectId: selectedSubjectId,
        subjectNameAr: selectedSubjectDisplay,
        englishTrack: state.englishTrack,
        languageSchoolMode,
        branchTitle: selectedBranchTitle || undefined,
        lessonTitle: selectedLessonTitle || undefined,
        activeSources: relevantActiveSources,
        latestUserQuery: cleanText,
        researchBrief: researchBrief || undefined,
        isStrictArabicFlag: selectedSubject?.isStrictArabic,
        studentName,
      });

      // Stage 2: OpenRouter generates interactive tutoring reply grounded in Gemini's verified researchBrief
      const turnResult = await sendTeacherChatTurn({
        settings: state.settings,
        systemInstruction,
        messages: nextHistory.map((m) => ({
          role: m.role,
          content: m.content,
        })),
        activeSources: relevantActiveSources,
        subjectId: selectedSubjectId === 'general' ? undefined : selectedSubjectId,
        subjectNameAr: selectedSubjectDisplay || undefined,
        branchTitle: selectedBranchTitle || undefined,
        lessonTitle: selectedLessonTitle || undefined,
        researchBrief: researchBrief || undefined,
      });

      const structuredTools = dedupeWebsiteCommands([
        ...parseRawToolCallsArray(turnResult.toolCalls),
        ...parseRawToolCallsArray(turnResult.tool_calls),
      ]);
      const parsedFallback = extractWebsiteCommandsFromText(turnResult.text);
      const executedTools = dedupeWebsiteCommands([
        ...structuredTools,
        ...parsedFallback.commands,
      ]);

      const rawReplyText =
        parsedFallback.cleanText.trim() ||
        (executedTools.length > 0
          ? isStrictArabic
            ? describeWebsiteCommandStrictEgyptian(executedTools[0])
            : describeWebsiteCommandEgyptian(executedTools[0])
          : '');
      const replyText = isStrictArabic
        ? sanitizeStrictArabicOutput(rawReplyText) ||
          (executedTools.length > 0
            ? describeWebsiteCommandStrictEgyptian(executedTools[0])
            : rawReplyText)
        : rawReplyText;

      const teacherMessage: TeacherChatMessage = {
        id: `msg_m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'model',
        content: replyText,
        createdAt: new Date().toISOString(),
        subjectId: selectedSubjectId,
        subjectLabel: selectedSubjectDisplay,
        lessonLabel: selectedLessonTitle || selectedBranchTitle || undefined,
        executedTools: executedTools.length > 0 ? executedTools : undefined,
      };

      if (chatSessionRef.current !== activeChatSession) {
        return;
      }

      onChangeMessages((prev) => [...prev, teacherMessage]);

      if (executedTools.length > 0 && onExecuteWebsiteControl) {
        onExecuteWebsiteControl(executedTools, replyText);
      }
    } catch (err) {
      if (chatSessionRef.current !== activeChatSession) {
        return;
      }
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر الاتصال بالمعلم الذكي الآن. حاول مرة أخرى.'
      );
      if (rawText === undefined) {
        setDraft(cleanText);
      }
      onChangeMessages((prev) => prev.filter((m) => m.id !== userMessage.id));
    } finally {
      if (chatSessionRef.current === activeChatSession) {
        setIsLoading(false);
      }
    }
  };

  const quickPrompts = useMemo(() => {
    if (selectedLessonTitle) {
      return isStrictArabic
        ? [
            `اشرحلي درس "${selectedLessonTitle}" خطوة بخطوة وبعدها اسألني سؤال أتأكد إني فهمت.`,
            `ارسملي مخطط ومقارنة واضحة لدرس "${selectedLessonTitle}" عشان يثبت في دماغي.`,
            `إيه أكتر الحالات اللي ممكن تلخبطني في درس "${selectedLessonTitle}"؟`,
            `اسألني سؤال تطبيقي في درس "${selectedLessonTitle}" وصححلي إجابتي خطوة بخطوة.`,
          ]
        : [
            `اشرحلي درس "${selectedLessonTitle}" خطوة بخطوة وبعدها اسألني سؤال أتأكد إني فهمت.`,
            `ارسملي مخطط أو خريطة ذهنية لدرس "${selectedLessonTitle}" عشان يثبت في دماغي.`,
            `إيه أكتر التريكات أو الحالات الشاذة في درس "${selectedLessonTitle}"؟`,
            `اسألني سؤال متدرج في "${selectedLessonTitle}" وصححلي إجابتي خطوة بخطوة.`,
          ];
    }

    if (selectedSubject) {
      return isStrictArabic
        ? [
            `عايز أفهم فكرة أساسية في مادة ${selectedSubjectDisplay} خطوة بخطوة بالعامية المصرية.`,
            `ارسملي خريطة ذهنية لأهم أفكار مادة ${selectedSubjectDisplay}.`,
            `هكتبلك سؤال في ${selectedSubjectDisplay} عشان تراجع معايا خطوات الحل.`,
            `اسألني سؤال متابعة في منهج ${selectedSubjectDisplay} وناقشني في الإجابة.`,
          ]
        : [
            `ممكن تشرحلي قاعدة أساسية في ${selectedSubjectDisplay} خطوة بخطوة؟`,
            `ارسملي خريطة ذهنية ومقارنة سريعة في ${selectedSubjectDisplay}.`,
            `عندي سؤال في ${selectedSubjectDisplay} عاوز أفهم طريقة حله مش مجرد الإجابة.`,
            `ابدأ معايا مراجعة تفاعلية سؤال وجواب في ${selectedSubjectDisplay}.`,
          ];
    }

    return [
      'عندي مفهوم صعب ومحتاج تشرحه لي خطوة بخطوة وبهدوء.',
      'ارسملي خريطة ذهنية أو مخطط مقارنة لموضوع في المنهج.',
      'ممكن نبدأ جلسة سؤال وجواب تفاعلية تختبر فيها فهمي؟',
      'ساعدني أرتب طريقة مذاكرة مادة صعبة قبل الامتحان.',
    ];
  }, [selectedLessonTitle, selectedSubject, selectedSubjectDisplay, isStrictArabic]);

  return (
    <div className="flex flex-col h-[calc(100vh-7.5rem)] lg:h-[calc(100vh-4rem)] max-h-[960px] min-h-[560px] gap-4">
      {/* Page Header & Context Toolbar */}
      <div
        className={`rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shrink-0 transition-all duration-300 ease-in-out ${
          headerCollapsed ? 'px-4 py-2.5' : 'p-4 sm:p-5'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
            <h1
              className={`font-bold text-slate-900 dark:text-white flex items-center gap-2 shrink-0 transition-all ${
                headerCollapsed ? 'text-base sm:text-lg' : 'text-xl sm:text-2xl'
              }`}
            >
              <MessagesSquare
                className={`text-indigo-500 shrink-0 ${
                  headerCollapsed ? 'w-5 h-5' : 'w-6 h-6'
                }`}
              />
              <span>اتكلم مع المدرس</span>
            </h1>

            {headerCollapsed && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70 text-xs text-slate-600 dark:text-slate-300 min-w-0 max-w-full">
                <BookOpen className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span className="font-medium truncate">
                  <bdi dir={isCurrentEngStem ? 'ltr' : 'rtl'}>{selectedSubjectDisplay}</bdi>
                  {selectedLessonTitle ? ` · ${selectedLessonTitle}` : ''}
                </span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="tabular-nums shrink-0 text-slate-500 dark:text-slate-400">
                  {relevantActiveSources.length} مصدر OCR
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setHeaderCollapsed((prev) => !prev)}
              aria-expanded={!headerCollapsed}
              aria-controls="teacher-chat-filters"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 sm:py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:border-indigo-500/40 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors whitespace-nowrap"
            >
              <span>{headerCollapsed ? 'إظهار الإعدادات' : 'طي الإعدادات'}</span>
              {headerCollapsed ? (
                <ChevronDown className="w-4 h-4 shrink-0" />
              ) : (
                <ChevronUp className="w-4 h-4 shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={handleClearChat}
              disabled={messages.length === 0 || isLoading}
              className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:border-red-500/40 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-45 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span>مسح المحادثة</span>
            </button>
          </div>
        </div>

        {/* Smoothly Collapsible Subtitle, Dropdown Selectors & Context Line */}
        <div
          id="teacher-chat-filters"
          aria-hidden={headerCollapsed}
          className={`grid transition-all duration-300 ease-in-out ${
            headerCollapsed
              ? 'grid-rows-[0fr] opacity-0 mt-0 pointer-events-none'
              : 'grid-rows-[1fr] opacity-100 mt-1.5'
          }`}
        >
          <div className="overflow-hidden">
            <div className="space-y-4">
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                حوار تعليمي متواصل مع معلمك الذكي خطوة بخطوة، مرتبط اختيارياً بمصادرك المرفوعة
              </p>

              {/* Optional Context Selectors */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="teacher-chat-subject"
                    className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1"
                  >
                    المادة الدراسية (اختياري)
                  </label>
                  <select
                    id="teacher-chat-subject"
                    value={selectedSubjectId}
                    onChange={(e) => handleSubjectSelect(e.target.value)}
                    tabIndex={headerCollapsed ? -1 : 0}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="general">محادثة حرة عامة (كل المواد)</option>
                    {state.subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {getSubjectDisplayName(s, languageSchoolMode)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="teacher-chat-branch"
                    className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1"
                  >
                    الفرع / الوحدة (اختياري)
                  </label>
                  <select
                    id="teacher-chat-branch"
                    value={selectedBranchTitle}
                    onChange={(e) => handleBranchSelect(e.target.value)}
                    disabled={!selectedSubject || availableBranches.length === 0}
                    tabIndex={headerCollapsed ? -1 : 0}
                    dir={isCurrentEngStem ? 'ltr' : 'rtl'}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-medium text-slate-900 dark:text-white disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">
                      {!selectedSubject
                        ? 'اختر مادة أولاً لتحديد الفرع'
                        : availableBranches.length === 0
                          ? 'لا توجد فروع مستخرجة لهذه المادة'
                          : 'كل الفروع'}
                    </option>
                    {availableBranches.map((b) => (
                      <option key={b.id} value={b.fullPath}>
                        {b.fullPath} ({b.totalLessons})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="teacher-chat-lesson"
                    className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1"
                  >
                    الدرس المحدد (اختياري)
                  </label>
                  <select
                    id="teacher-chat-lesson"
                    value={selectedLessonKey}
                    onChange={(e) => handleLessonSelect(e.target.value)}
                    disabled={!selectedSubject || availableLessons.length === 0}
                    tabIndex={headerCollapsed ? -1 : 0}
                    dir={isCurrentEngStem ? 'ltr' : 'rtl'}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-medium text-slate-900 dark:text-white disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">
                      {!selectedSubject
                        ? 'اختر مادة أولاً لتحديد الدرس'
                        : availableLessons.length === 0
                          ? 'لا توجد دروس مضافة بعد'
                          : 'كل الدروس / سؤال عام في المادة'}
                    </option>
                    {availableLessons.map((entry) => {
                      const optionKey = `${entry.branchId}::${entry.lesson.id}`;
                      return (
                        <option key={optionKey} value={optionKey}>
                          {entry.fullLabel}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              {/* Clean Unboxed Context Metadata Line */}
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-medium">
                  <BookOpen className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  <bdi dir={isCurrentEngStem ? 'ltr' : 'rtl'}>{selectedSubjectDisplay}</bdi>
                </span>
                {selectedLessonTitle && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate max-w-xs sm:max-w-md">
                      {selectedBranchTitle ? `${selectedBranchTitle} > ${selectedLessonTitle}` : selectedLessonTitle}
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {relevantActiveSources.length > 0
                    ? `مرتبط بـ ${relevantActiveSources.length} مصدر OCR مفعّل`
                    : 'بدون مصادر مرفوعة نشطة حالياً (شرح من المنهج الرسمي)'}
                </span>
                {isStrictArabic && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                      التزام بالعامية المصرية بدون أي كلمات إنجليزية
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Conversational Transcript & Composer */}
      <div className="flex-1 min-h-0 flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Scrollable Chat History */}
        <div
          role="log"
          aria-live="polite"
          aria-label="سجل المحادثة مع المعلم"
          className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5"
        >
          {messages.length === 0 ? (
            <div className="max-w-2xl mx-auto py-6 sm:py-10 text-center space-y-5">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <GraduationCap className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                  أهلاً بك في جلسة المذاكرة التفاعلية
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  اسألني أي سؤال أو اكتب النقطة التي لم تفهمها؛ سأشرحها لك خطوة بخطوة، وأتابع معك بأسئلة قصيرة للتأكد من فهمك الكامل قبل الانتقال للخطوة التالية.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 text-right pt-2">
                {quickPrompts.map((promptText, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void sendMessage(promptText)}
                    className="w-full text-right px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 hover:border-indigo-500/60 hover:bg-indigo-50/40 dark:hover:bg-indigo-500/5 text-xs sm:text-sm text-slate-700 dark:text-slate-200 transition-colors flex items-center justify-between gap-3"
                  >
                    <span>{promptText}</span>
                    <Send className="w-4 h-4 text-indigo-500 shrink-0 -scale-x-100" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-start' : 'items-end'}`}
                >
                  <div
                    className={`w-full max-w-3xl rounded-2xl p-4 sm:p-5 ${
                      isUser
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    <div
                      className={`flex items-center justify-between gap-3 pb-2 mb-2 border-b text-xs ${
                        isUser
                          ? 'border-indigo-500/50 text-indigo-100'
                          : 'border-slate-200/80 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {isUser ? (
                          <User className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <GraduationCap className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        )}
                        <span className="font-bold">
                          {isUser ? 'أنت' : 'المدرس الذكي'}
                        </span>
                        {msg.subjectLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{msg.subjectLabel}</span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono tabular-nums">
                          {formatMessageTime(msg.createdAt)}
                        </span>
                        {!isUser && (
                          <button
                            type="button"
                            onClick={() => void handleCopyMessage(msg.id, msg.content)}
                            aria-label="نسخ رد المعلم"
                            className="p-1 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition-colors"
                          >
                            {copiedId === msg.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {isUser ? (
                      <div className="text-sm sm:text-base leading-7 whitespace-pre-wrap break-words">
                        {msg.content}
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {msg.executedTools && msg.executedTools.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {msg.executedTools.map((tool, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30"
                              >
                                <Wand2 className="w-3 h-3 shrink-0" />
                                <span>
                                  {tool.action === 'create_task'
                                    ? `تمت إضافة مهمة: ${tool.value || tool.target}`
                                    : `تم فتح: ${tool.target}`}
                                </span>
                              </span>
                            ))}
                          </div>
                        )}
                        <MarkdownRenderer
                          content={msg.content}
                          sources={state.sources}
                          subjectId={
                            msg.subjectId ?? (msg.subjectLabel ? undefined : selectedSubjectId)
                          }
                          subjectNameAr={msg.subjectLabel || selectedSubjectDisplay}
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {/* Typing / Loading Indicator */}
          {isLoading && (
            <div className="flex flex-col items-end">
              <div className="max-w-md rounded-2xl px-4 py-3.5 bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 flex items-center gap-3 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                <Loader2 className="w-4 h-4 text-indigo-500 animate-spin shrink-0" />
                <span>
                  {isStrictArabic
                    ? 'المدرس بيجهزلك الشرح بالعامية المصرية بدون كلمات أجنبية...'
                    : 'المدرس بيفكر وبيجهزلك الشرح خطوة بخطوة...'}
                </span>
              </div>
            </div>
          )}

          <div ref={transcriptEndRef} />
        </div>

        {/* Inline Error Notice */}
        {errorMsg && (
          <div
            role="alert"
            className="mx-4 sm:mx-6 mb-3 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs sm:text-sm text-red-600 dark:text-red-400 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Composer Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50"
        >
          <div className="flex items-end gap-2.5">
            <label htmlFor="teacher-chat-input" className="sr-only">
              اكتب رسالتك أو سؤالك للمعلم
            </label>
            <textarea
              ref={inputRef}
              id="teacher-chat-input"
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              disabled={isLoading || isStudyLocked}
              placeholder={
                isStudyLocked
                  ? 'المحادثة متوقفة مؤقتاً أثناء فترة استراحة البومودورو...'
                  : isStrictArabic
                    ? 'اكتب سؤالك أو إجابتك للمدرس بالعامية المصرية بدون كلمات أجنبية هنا... (Enter للإرسال، Shift+Enter لسطر جديد)'
                    : 'اكتب سؤالك أو جاوب على سؤال المدرس هنا... (Enter للإرسال، Shift+Enter لسطر جديد)'
              }
              className="flex-1 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none min-h-[48px] max-h-36 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!draft.trim() || isLoading || isStudyLocked}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:pointer-events-none text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[48px]"
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Send className="w-4 h-4 shrink-0 -scale-x-100" />
              )}
              <span>إرسال</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
