import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import {
  BookOpen,
  CheckCircle2,
  FolderUp,
  Layers,
  Loader2,
  RotateCcw,
  Shuffle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AppState, PageId, SubjectId } from '../types/study';
import { getSubjectDisplayName, isStrictArabicSubject } from '../utils/studyLogic';
import { generateFlashcardsDeck } from '../utils/aiClient';
import { recordUserEvent } from '../utils/eventTracker';
import {
  FLASHCARDS_MAX_SOURCE_CHARS,
  applyFlashcardRating,
  buildFlashcardsSystemPromptOverride,
  buildStudyQueueIds,
  getDeckStats,
  getLocalDateKey,
  loadSavedDecksFromStorage,
  normalizeFlashcardMathMarkdown,
  saveDecksToStorage,
  type FlashcardCountOption,
  type FlashcardDeck,
  type FlashcardItem,
  type FlashcardRating,
  type FlashcardSessionMode,
} from '../utils/flashcardsLogic';
import { STUDY_PAUSED_EVENT, usePomodoro } from '../context/PomodoroContext';

interface FlashcardsPageProps {
  state: AppState;
  onNavigate: (page: PageId) => void;
}

const COUNT_OPTIONS: FlashcardCountOption[] = [10, 15, 20];

const MASTERY_LABELS_AR: Record<FlashcardItem['mastery'], string> = {
  new: 'جديدة',
  hard: 'صعبة',
  medium: 'متوسطة',
  mastered: 'تم حفظها',
};

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

interface FlashcardMathTextProps {
  text: string;
  variant: 'front' | 'back';
  dir: 'rtl' | 'auto';
}

const FlashcardMathText: React.FC<FlashcardMathTextProps> = ({ text, variant, dir }) => {
  const normalizedMarkdown = useMemo(() => normalizeFlashcardMathMarkdown(text), [text]);

  const markdownComponents = useMemo(
    () => ({
      p: ({ children }: { children?: React.ReactNode }) => (
        <p className="mb-2.5 last:mb-0 leading-relaxed">{children}</p>
      ),
      ul: ({ children }: { children?: React.ReactNode }) => (
        <ul className="list-disc list-inside space-y-1.5 my-2 text-right">{children}</ul>
      ),
      ol: ({ children }: { children?: React.ReactNode }) => (
        <ol className="list-decimal list-inside space-y-1.5 my-2 text-right">{children}</ol>
      ),
      li: ({ children }: { children?: React.ReactNode }) => (
        <li className="leading-relaxed">{children}</li>
      ),
      strong: ({ children }: { children?: React.ReactNode }) => (
        <strong className="font-extrabold text-slate-950 dark:text-white">{children}</strong>
      ),
      pre: ({ children }: { children?: React.ReactNode }) => (
        <pre
          dir="ltr"
          className="my-2.5 p-3 rounded-xl bg-slate-900 text-slate-100 border border-slate-700 overflow-x-auto text-xs sm:text-sm font-mono text-left leading-relaxed"
        >
          {children}
        </pre>
      ),
      code: ({
        className: codeClass,
        children,
        ...props
      }: React.ComponentPropsWithoutRef<'code'>) => {
        const isBlock = Boolean(codeClass && codeClass.includes('language-'));
        if (isBlock) {
          return (
            <code className={codeClass} {...props}>
              {children}
            </code>
          );
        }
        return (
          <code
            dir="ltr"
            style={{ unicodeBidi: 'isolate' }}
            className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 font-mono text-xs sm:text-sm"
            {...props}
          >
            {children}
          </code>
        );
      },
      span: ({
        className: spanClass,
        style,
        children,
        ...props
      }: React.ComponentPropsWithoutRef<'span'>) => {
        const tokens = typeof spanClass === 'string' ? spanClass.split(/\s+/) : [];
        const isKatex = tokens.includes('katex') || tokens.includes('katex-display');
        if (isKatex) {
          return (
            <span
              {...props}
              dir="ltr"
              className={spanClass}
              style={{ ...style, direction: 'ltr', unicodeBidi: 'isolate' }}
            >
              {children}
            </span>
          );
        }
        return (
          <span className={spanClass} style={style} {...props}>
            {children}
          </span>
        );
      },
      div: ({
        className: divClass,
        style,
        children,
        ...props
      }: React.ComponentPropsWithoutRef<'div'>) => {
        const tokens = typeof divClass === 'string' ? divClass.split(/\s+/) : [];
        const isKatex = tokens.includes('katex') || tokens.includes('katex-display');
        if (isKatex) {
          return (
            <div
              {...props}
              dir="ltr"
              className={divClass}
              style={{ ...style, direction: 'ltr', unicodeBidi: 'isolate' }}
            >
              {children}
            </div>
          );
        }
        return (
          <div className={divClass} style={style} {...props}>
            {children}
          </div>
        );
      },
    }),
    []
  );

  return (
    <div
      dir={dir}
      className={
        variant === 'front'
          ? 'flashcard-math-content my-6 text-center text-lg sm:text-2xl font-extrabold leading-relaxed text-slate-900 dark:text-white'
          : 'flashcard-math-content my-5 text-center text-base sm:text-xl font-semibold leading-relaxed text-slate-900 dark:text-slate-100'
      }
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={markdownComponents}
      >
        {normalizedMarkdown}
      </ReactMarkdown>
    </div>
  );
};

export const FlashcardsPage: React.FC<FlashcardsPageProps> = ({ state, onNavigate }) => {
  const languageSchoolMode = state.settings.languageSchoolMode ?? true;
  const [selectedSubjectId, setSelectedSubjectId] = useState<SubjectId>(
    state.subjects[0]?.id ?? 'arabic'
  );
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [topicName, setTopicName] = useState<string>('');
  const [cardCount, setCardCount] = useState<FlashcardCountOption>(10);

  const [decks, setDecks] = useState<FlashcardDeck[]>(() => loadSavedDecksFromStorage());
  const [activeDeckId, setActiveDeckId] = useState<string | null>(null);
  const [sessionQueueIds, setSessionQueueIds] = useState<string[]>([]);
  const [sessionCursor, setSessionCursor] = useState<number>(0);
  const [sessionMode, setSessionMode] = useState<FlashcardSessionMode>('all');
  const [isFlipped, setIsFlipped] = useState<boolean>(false);

  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const { isStudyLocked, notifyBreakStudyBlocked } = usePomodoro();
  const generationSessionRef = React.useRef<number>(0);

  useEffect(() => {
    const handleStudyPaused = () => {
      generationSessionRef.current += 1;
      setIsGenerating(false);
    };
    window.addEventListener(STUDY_PAUSED_EVENT, handleStudyPaused);
    return () => window.removeEventListener(STUDY_PAUSED_EVENT, handleStudyPaused);
  }, []);

  useEffect(() => {
    if (isStudyLocked) {
      generationSessionRef.current += 1;
      setIsGenerating(false);
    }
  }, [isStudyLocked]);

  // Keep decks synced with localStorage
  useEffect(() => {
    saveDecksToStorage(decks);
  }, [decks]);

  const currentSubject = useMemo(
    () => state.subjects.find((s) => s.id === selectedSubjectId) || state.subjects[0],
    [state.subjects, selectedSubjectId]
  );

  const currentSubjectName = useMemo(
    () => (currentSubject ? getSubjectDisplayName(currentSubject, languageSchoolMode) : ''),
    [currentSubject, languageSchoolMode]
  );

  const strictArabicSelected = isStrictArabicSubject(currentSubjectName, selectedSubjectId);

  const subjectSources = useMemo(
    () => state.sources.filter((src) => src.subjectId === selectedSubjectId),
    [state.sources, selectedSubjectId]
  );

  // Auto-select active sources when subject changes
  useEffect(() => {
    const defaults = subjectSources.filter((s) => s.active).map((s) => s.id);
    if (defaults.length > 0) {
      setSelectedSourceIds(defaults);
    } else if (subjectSources.length > 0) {
      setSelectedSourceIds([subjectSources[0].id]);
    } else {
      setSelectedSourceIds([]);
    }
    setErrorMsg(null);
  }, [selectedSubjectId, subjectSources]);

  const chosenSources = useMemo(
    () => subjectSources.filter((s) => selectedSourceIds.includes(s.id)),
    [subjectSources, selectedSourceIds]
  );

  const activeDeck = useMemo(
    () => decks.find((d) => d.id === activeDeckId) || null,
    [decks, activeDeckId]
  );

  const todayKey = getLocalDateKey();

  const startStudySession = useCallback(
    (deck: FlashcardDeck, mode: FlashcardSessionMode, resumeSaved = false) => {
      if (isStudyLocked) {
        notifyBreakStudyBlocked();
        return;
      }
      let queue: string[];
      let cursor = 0;

      if (
        resumeSaved &&
        deck.sessionQueueIds &&
        deck.sessionQueueIds.length > 0 &&
        typeof deck.sessionCursor === 'number' &&
        deck.sessionCursor < deck.sessionQueueIds.length
      ) {
        queue = deck.sessionQueueIds;
        cursor = deck.sessionCursor;
        mode = deck.sessionMode ?? 'all';
      } else {
        queue = buildStudyQueueIds(deck, mode, getLocalDateKey());
      }

      if (queue.length === 0) {
        setErrorMsg(
          mode === 'hard_only'
            ? 'لا توجد بطاقات صعبة في هذه المجموعة حالياً.'
            : 'كل بطاقات هذه المجموعة متقنة أو مجدولة لاحقاً.'
        );
        return;
      }

      setErrorMsg(null);
      setStatusNote(null);
      setActiveDeckId(deck.id);
      setSessionQueueIds(queue);
      setSessionCursor(cursor);
      setSessionMode(mode);
      setIsFlipped(false);

      recordUserEvent({
        type: 'button_click',
        label: `بدء مراجعة بطاقات: ${deck.title}`,
        detail: `الوضع: ${mode}`,
        page: 'flashcards',
      });
    },
    [isStudyLocked, notifyBreakStudyBlocked]
  );

  const handleToggleSource = (sourceId: string) => {
    setSelectedSourceIds((prev) =>
      prev.includes(sourceId) ? prev.filter((id) => id !== sourceId) : [...prev, sourceId]
    );
  };

  const handleSelectDropdownSource = (value: string) => {
    if (value === '__all_active__') {
      const actives = subjectSources.filter((s) => s.active).map((s) => s.id);
      setSelectedSourceIds(actives.length > 0 ? actives : subjectSources.map((s) => s.id));
    } else if (value === '__none__') {
      setSelectedSourceIds([]);
    } else {
      setSelectedSourceIds([value]);
    }
  };

  const handleGenerateDeck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isStudyLocked) {
      notifyBreakStudyBlocked();
      return;
    }
    setErrorMsg(null);
    setStatusNote(null);

    const cleanTopic = topicName.trim();
    if (chosenSources.length === 0 && !cleanTopic) {
      setErrorMsg('اختر مصدراً واحداً على الأقل من مصادر المنهج أو اكتب اسم الدرس/الموضوع أولاً.');
      return;
    }

    const activeGenId = generationSessionRef.current + 1;
    generationSessionRef.current = activeGenId;
    setIsGenerating(true);
    try {
      const flashcardsSystemPrompt = buildFlashcardsSystemPromptOverride({
        subjectId: selectedSubjectId,
        subjectNameAr: currentSubjectName,
      });

      const result = await generateFlashcardsDeck({
        settings: state.settings,
        subjectId: selectedSubjectId,
        subjectNameAr: currentSubjectName,
        selectedSources: chosenSources,
        topicName: cleanTopic,
        cardCount,
        systemPromptOverride: flashcardsSystemPrompt,
        sourceCharLimit: FLASHCARDS_MAX_SOURCE_CHARS,
      });

      const nowIso = new Date().toISOString();
      const sourceTitleSummary =
        chosenSources.length === 1
          ? chosenSources[0].title
          : chosenSources.length > 1
            ? `${chosenSources[0].title} (+${chosenSources.length - 1})`
            : '';

      const deckTitle =
        cleanTopic ||
        sourceTitleSummary ||
        `مراجعة ${currentSubjectName}`;

      const newDeck: FlashcardDeck = {
        id: `deck_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: deckTitle,
        subjectId: selectedSubjectId,
        subjectName: currentSubjectName,
        topicName: cleanTopic || undefined,
        sourceIds: chosenSources.map((s) => s.id),
        sourceTitles: chosenSources.map((s) => s.title),
        cards: result.cards,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (generationSessionRef.current !== activeGenId) {
        return;
      }

      setDecks((prev) => [newDeck, ...prev]);

      recordUserEvent({
        type: 'ai_action',
        label: `إنشاء مجموعة بطاقات: ${deckTitle}`,
        detail: `${result.cards.length} بطاقة · ${currentSubjectName}`,
        page: 'flashcards',
      });

      setStatusNote(
        chosenSources.length > 0
          ? `تم إنشاء ${result.cards.length} بطاقة مرتبطة بمصادر المنهج المختارة.`
          : `تم إنشاء ${result.cards.length} بطاقة في موضوع «${cleanTopic}».`
      );
      startStudySession(newDeck, 'all', false);
    } catch (err) {
      if (generationSessionRef.current !== activeGenId) {
        return;
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'حدث خطأ غير متوقع أثناء إنشاء البطاقات التعليمية.'
      );
    } finally {
      if (generationSessionRef.current === activeGenId) {
        setIsGenerating(false);
      }
    }
  };

  const handleToggleFlip = useCallback(() => {
    if (isStudyLocked) {
      notifyBreakStudyBlocked();
      return;
    }
    setIsFlipped((prev) => !prev);
  }, [isStudyLocked, notifyBreakStudyBlocked]);

  const handleRateCard = useCallback(
    (rating: FlashcardRating) => {
      if (isStudyLocked) {
        notifyBreakStudyBlocked();
        return;
      }
      if (!activeDeck) return;
      const result = applyFlashcardRating({
        deck: activeDeck,
        queueIds: sessionQueueIds,
        cursor: sessionCursor,
        rating,
        sessionMode,
      });

      setDecks((prev) =>
        prev.map((d) => (d.id === result.updatedDeck.id ? result.updatedDeck : d))
      );
      setSessionQueueIds(result.nextQueueIds);
      setSessionCursor(result.nextCursor);
      setIsFlipped(false);
    },
    [activeDeck, isStudyLocked, notifyBreakStudyBlocked, sessionQueueIds, sessionCursor, sessionMode]
  );

  const handleShuffleRemaining = () => {
    if (isStudyLocked) {
      notifyBreakStudyBlocked();
      return;
    }
    if (!activeDeck || sessionCursor >= sessionQueueIds.length) return;
    const past = sessionQueueIds.slice(0, sessionCursor);
    const remaining = shuffleArray(sessionQueueIds.slice(sessionCursor));
    setSessionQueueIds([...past, ...remaining]);
    setIsFlipped(false);
  };

  const handleDeleteDeck = (deckId: string) => {
    setDecks((prev) => prev.filter((d) => d.id !== deckId));
    if (activeDeckId === deckId) {
      setActiveDeckId(null);
      setSessionQueueIds([]);
      setSessionCursor(0);
      setIsFlipped(false);
    }
  };

  const isSessionComplete = Boolean(
    activeDeck && sessionQueueIds.length > 0 && sessionCursor >= sessionQueueIds.length
  );

  const currentCard = useMemo(() => {
    if (!activeDeck || isSessionComplete) return null;
    const targetId = sessionQueueIds[sessionCursor];
    return activeDeck.cards.find((c) => c.id === targetId) || null;
  }, [activeDeck, isSessionComplete, sessionQueueIds, sessionCursor]);

  const activeDeckStats = useMemo(
    () => (activeDeck ? getDeckStats(activeDeck, todayKey) : null),
    [activeDeck, todayKey]
  );

  // Keyboard shortcuts: Space to flip, 1/2/3 to rate when flipped
  useEffect(() => {
    if (!activeDeck || isSessionComplete || !currentCard || isStudyLocked) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        return;
      }

      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        handleToggleFlip();
        return;
      }

      if (!isFlipped) return;
      if (e.key === '1') {
        e.preventDefault();
        handleRateCard('hard');
      } else if (e.key === '2') {
        e.preventDefault();
        handleRateCard('medium');
      } else if (e.key === '3') {
        e.preventDefault();
        handleRateCard('easy');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeDeck, isSessionComplete, currentCard, isFlipped, isStudyLocked, handleToggleFlip, handleRateCard]);

  const totalDueAcrossDecks = useMemo(
    () => decks.reduce((sum, d) => sum + getDeckStats(d, todayKey).dueCount, 0),
    [decks, todayKey]
  );

  const dropdownSelectValue = useMemo(() => {
    if (selectedSourceIds.length === 0) return '__none__';
    if (selectedSourceIds.length === 1) return selectedSourceIds[0];
    return '__all_active__';
  }, [selectedSourceIds]);

  const activeDeckIsForeignLanguage = activeDeck
    ? activeDeck.subjectId === 'english' ||
      activeDeck.subjectId === 'german' ||
      /إنجليز|ألمان|فرنس|english|german|french/i.test(activeDeck.subjectName)
    : false;
  const activeDeckDir: 'rtl' | 'auto' = activeDeckIsForeignLanguage ? 'auto' : 'rtl';

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <Layers className="w-6 h-6 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              البطاقات التعليمية والمراجعة الذكية
            </h1>
          </div>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            حوّل مصادر المنهج لبطاقات مراجعة تفاعلية بنظام التكرار المتباعد وتابع مستواك في كل درس.
          </p>
        </div>

        <div className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-medium tabular-nums">
          <span>{decks.length} مجموعة محفوظة</span>
          <span className="mx-2">·</span>
          <span>{totalDueAcrossDecks} بطاقة مستحقة للمراجعة اليوم</span>
        </div>
      </header>

      {/* Top Deck Generator Setup Bar */}
      <section
        aria-label="إعداد وإنشاء مجموعة بطاقات"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs"
      >
        <form onSubmit={handleGenerateDeck} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            {/* Subject Selector */}
            <div className="md:col-span-4 space-y-1.5">
              <label
                htmlFor="flashcards-subject-select"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                المادة الدراسية
              </label>
              <select
                id="flashcards-subject-select"
                value={selectedSubjectId}
                onChange={(e) => setSelectedSubjectId(e.target.value as SubjectId)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {state.subjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {getSubjectDisplayName(sub, languageSchoolMode)}
                  </option>
                ))}
              </select>
              {strictArabicSelected && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  التزام صارم بالعامية المصرية فقط بدون أي كلمات أو حروف أجنبية.
                </p>
              )}
            </div>

            {/* Source Dropdown */}
            <div className="md:col-span-4 space-y-1.5">
              <label
                htmlFor="flashcards-source-select"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                مصدر المنهج المحفوظ
              </label>
              <select
                id="flashcards-source-select"
                value={dropdownSelectValue}
                onChange={(e) => handleSelectDropdownSource(e.target.value)}
                disabled={subjectSources.length === 0}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
              >
                {subjectSources.length === 0 ? (
                  <option value="__none__">لا توجد مصادر محفوظة لهذه المادة بعد</option>
                ) : (
                  <>
                    <option value="__all_active__">
                      كل المصادر المحددة ({selectedSourceIds.length} من {subjectSources.length})
                    </option>
                    {subjectSources.map((src) => (
                      <option key={src.id} value={src.id}>
                        {src.title}
                      </option>
                    ))}
                    <option value="__none__">بدون ربط بمصدر (حسب اسم الموضوع فقط)</option>
                  </>
                )}
              </select>
            </div>

            {/* Specific Topic / Lesson Name */}
            <div className="md:col-span-4 space-y-1.5">
              <label
                htmlFor="flashcards-topic-input"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                اسم الدرس أو الفصل (اختياري مع المصادر)
              </label>
              <input
                id="flashcards-topic-input"
                type="text"
                value={topicName}
                onChange={(e) => setTopicName(e.target.value)}
                placeholder="مثال: الموقف الفلسفي أو الباب الأول..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Multi-source selection checklist when subject has saved sources */}
          {subjectSources.length > 0 ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                <span className="font-semibold">
                  اختيار مصدر أو أكثر من «مصادر المنهج والقراءة الضوئية الذكية»:
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedSourceIds(
                      selectedSourceIds.length === subjectSources.length
                        ? []
                        : subjectSources.map((s) => s.id)
                    )
                  }
                  className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold whitespace-nowrap"
                >
                  {selectedSourceIds.length === subjectSources.length ? 'إلغاء تحديد الكل' : 'تحديد كل المصادر'}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {subjectSources.map((src) => {
                  const checked = selectedSourceIds.includes(src.id);
                  return (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => handleToggleSource(src.id)}
                      aria-pressed={checked}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                        checked
                          ? 'bg-indigo-600/12 border-indigo-500 text-indigo-700 dark:text-indigo-300'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate max-w-[240px]">{src.title}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
              <span>
                لا توجد مصادر محفوظة لمادة {currentSubjectName} بعد. يمكنك كتابة اسم الدرس أعلاه أو إضافة كتاب أو فيديو أولاً.
              </span>
              <button
                type="button"
                onClick={() => onNavigate('sources')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
              >
                <FolderUp className="w-3.5 h-3.5" />
                <span>إضافة مصادر المنهج</span>
              </button>
            </div>
          )}

          {/* Card Count Selector + Generate Button */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800/80">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300 ml-1">
                عدد البطاقات:
              </span>
              {COUNT_OPTIONS.map((count) => {
                const active = cardCount === count;
                return (
                  <button
                    key={count}
                    type="button"
                    onClick={() => setCardCount(count)}
                    aria-pressed={active}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap tabular-nums ${
                      active
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {count === 10 ? '10 بطاقات' : `${count} بطاقة`}
                  </button>
                );
              })}
            </div>

            <button
              type="submit"
              disabled={isGenerating || isStudyLocked}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-sm font-bold transition-colors whitespace-nowrap shrink-0"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري تجهيز البطاقات...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>إنشاء مجموعة بطاقات ذكية</span>
                </>
              )}
            </button>
          </div>
        </form>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs sm:text-sm text-rose-700 dark:text-rose-300"
          >
            {errorMsg}
          </div>
        )}

        {statusNote && !errorMsg && (
          <div
            role="status"
            className="mt-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs sm:text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>{statusNote}</span>
          </div>
        )}
      </section>

      {/* Active 3D Flip-Card Study Mode */}
      {activeDeck && (
        <section
          aria-label="جلسة مراجعة البطاقات"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-7 shadow-sm space-y-5"
        >
          {/* Study Stage Top Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                {activeDeck.subjectName}
                <span className="mx-1.5">·</span>
                <span>
                  {sessionMode === 'hard_only'
                    ? 'مراجعة البطاقات الصعبة فقط'
                    : sessionMode === 'due'
                      ? 'المراجعة المستحقة اليوم'
                      : 'مراجعة المجموعة كاملة'}
                </span>
              </div>
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white truncate">
                {activeDeck.title}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isSessionComplete && sessionQueueIds.length - sessionCursor > 1 && (
                <button
                  type="button"
                  onClick={handleShuffleRemaining}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>خلط المتبقي</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setActiveDeckId(null);
                  setIsFlipped(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <span>إغلاق الجلسة</span>
              </button>
            </div>
          </div>

          {/* Progress Counter + Bar */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              <span className="font-bold text-slate-900 dark:text-white" data-testid="flashcards-progress-label">
                {isSessionComplete
                  ? `تمت مراجعة ${sessionQueueIds.length} من ${sessionQueueIds.length} بطاقة`
                  : `بطاقة ${sessionCursor + 1} من ${sessionQueueIds.length}`}
              </span>
              {activeDeckStats && (
                <span>
                  صعب: {activeDeckStats.hardCount} · متوسط: {activeDeckStats.mediumCount} · تم حفظه:{' '}
                  {activeDeckStats.masteredCount}
                </span>
              )}
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-indigo-600 dark:bg-indigo-500 transition-[width] duration-300"
                style={{
                  width: `${
                    sessionQueueIds.length > 0
                      ? Math.min(
                          100,
                          Math.round(
                            ((isSessionComplete ? sessionQueueIds.length : sessionCursor) /
                              sessionQueueIds.length) *
                              100
                          )
                        )
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>

          {/* Interactive 3D Card or Session Summary */}
          {isSessionComplete || !currentCard ? (
            <div className="py-10 px-4 text-center space-y-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
              <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
              <div className="space-y-1.5">
                <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  أحسنت! خلصت جلسة المراجعة بنجاح
                </h3>
                {activeDeckStats && (
                  <p className="text-sm text-slate-600 dark:text-slate-400 tabular-nums">
                    تم حفظ {activeDeckStats.masteredCount} بطاقة · {activeDeckStats.mediumCount} متوسطة لمراجعة بكرة ·{' '}
                    {activeDeckStats.hardCount} صعبة للمراجعة القريبة
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {activeDeckStats && activeDeckStats.hardCount > 0 && (
                  <button
                    type="button"
                    onClick={() => startStudySession(activeDeck, 'hard_only', false)}
                    className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-bold whitespace-nowrap"
                  >
                    مراجعة البطاقات الصعبة فقط ({activeDeckStats.hardCount})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => startStudySession(activeDeck, 'all', false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-bold whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>إعادة مراجعة المجموعة كاملة</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* 3D Flip Card Stage */}
              <div className="flashcard-perspective max-w-3xl mx-auto">
                <div
                  role="button"
                  tabIndex={0}
                  data-testid="flashcard-flip-button"
                  onClick={handleToggleFlip}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleToggleFlip();
                    }
                  }}
                  aria-pressed={isFlipped}
                  aria-label={isFlipped ? 'العودة لوجه السؤال' : 'اقلب البطاقة لعرض الإجابة'}
                  className="w-full min-h-[270px] sm:min-h-[310px] text-right cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-2xl block"
                >
                  <div className={`flashcard-inner min-h-[270px] sm:min-h-[310px] ${isFlipped ? 'is-flipped' : ''}`}>
                    {/* Front Face */}
                    <div className="flashcard-face rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-6 sm:p-8 flex flex-col justify-between shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-bold text-indigo-600 dark:text-indigo-400">
                          الوجه الأمامي · {currentCard.tag}
                        </span>
                        <span>{MASTERY_LABELS_AR[currentCard.mastery]}</span>
                      </div>

                      <FlashcardMathText
                        text={currentCard.front}
                        variant="front"
                        dir={activeDeckDir}
                      />

                      <div className="text-center text-xs text-slate-500 dark:text-slate-400">
                        اضغط على البطاقة أو زر المسافة لعرض الإجابة
                      </div>
                    </div>

                    {/* Back Face */}
                    <div className="flashcard-face flashcard-face-back rounded-2xl border border-indigo-500/45 bg-indigo-50/70 dark:bg-slate-900 p-6 sm:p-8 flex flex-col justify-between shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          الإجابة والشرح · {currentCard.tag}
                        </span>
                        <span>{MASTERY_LABELS_AR[currentCard.mastery]}</span>
                      </div>

                      <FlashcardMathText
                        text={currentCard.back}
                        variant="back"
                        dir={activeDeckDir}
                      />

                      <div className="text-center text-xs text-slate-500 dark:text-slate-400">
                        قيّم حفظك من الأزرار بالأسفل (1 صعب · 2 متوسط · 3 سهل)
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Flip Helper + 3 Mastery Rating Buttons */}
              <div className="max-w-3xl mx-auto space-y-3">
                <div className="min-h-[40px] flex items-center justify-center">
                  {!isFlipped ? (
                    <button
                      type="button"
                      disabled={isStudyLocked}
                      onClick={handleToggleFlip}
                      className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs sm:text-sm font-bold hover:opacity-90 disabled:opacity-50 transition-opacity"
                    >
                      عرض الإجابة (مسافة)
                    </button>
                  ) : (
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      اختر مستوى تقييمك للبطاقة أو اضغط 1 أو 2 أو 3 من لوحة المفاتيح
                    </p>
                  )}
                </div>

                <div
                  role="group"
                  aria-label="تقييم مستوى الحفظ للبطاقة"
                  className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                >
                  <button
                    type="button"
                    disabled={!isFlipped}
                    onClick={() => handleRateCard('hard')}
                    className="px-4 py-3 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-45 disabled:cursor-not-allowed text-rose-700 dark:text-rose-300 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
                  >
                    1 · صعب (أعدها قريباً)
                  </button>
                  <button
                    type="button"
                    disabled={!isFlipped}
                    onClick={() => handleRateCard('medium')}
                    className="px-4 py-3 rounded-xl border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-45 disabled:cursor-not-allowed text-amber-800 dark:text-amber-300 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
                  >
                    2 · متوسط
                  </button>
                  <button
                    type="button"
                    disabled={!isFlipped}
                    onClick={() => handleRateCard('easy')}
                    className="px-4 py-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-45 disabled:cursor-not-allowed text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
                  >
                    3 · سهل (تم الحفظ)
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Saved Decks List */}
      <section aria-label="المجموعات المحفوظة" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
            مجموعات البطاقات المحفوظة
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            يتم حفظ تقدمك وجدول المراجعة تلقائياً على جهازك
          </span>
        </div>

        {decks.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-2">
            <Layers className="w-9 h-9 text-slate-400 mx-auto" />
            <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
              مفيش مجموعات بطاقات محفوظة لسه
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              اختار المادة والمصدر أو اكتب اسم الدرس فوق واضغط «إنشاء مجموعة بطاقات ذكية» عشان تبدأ فوراً.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {decks.map((deck) => {
              const stats = getDeckStats(deck, todayKey);
              const hasResume = Boolean(
                deck.sessionQueueIds &&
                  deck.sessionQueueIds.length > 0 &&
                  typeof deck.sessionCursor === 'number' &&
                  deck.sessionCursor < deck.sessionQueueIds.length
              );
              const isCurrentlyActive = activeDeckId === deck.id;

              return (
                <article
                  key={deck.id}
                  className={`bg-white dark:bg-slate-900 border rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                    isCurrentlyActive
                      ? 'border-indigo-500 ring-1 ring-indigo-500/30'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                          {deck.subjectName}
                        </div>
                        <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                          {deck.title}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteDeck(deck.id)}
                        aria-label={`حذف مجموعة ${deck.title}`}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {deck.sourceTitles.length > 0 && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        المصدر: {deck.sourceTitles.join('، ')}
                      </p>
                    )}

                    <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                      {stats.total} بطاقة · {stats.dueCount} مستحقة للمراجعة · {stats.hardCount} صعب ·{' '}
                      {stats.mediumCount} متوسط · {stats.masteredCount} تم حفظه
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {hasResume && (
                      <button
                        type="button"
                        onClick={() => startStudySession(deck, deck.sessionMode ?? 'all', true)}
                        className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold whitespace-nowrap"
                      >
                        استكمال المذاكرة
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => startStudySession(deck, 'all', false)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap ${
                        hasResume
                          ? 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                          : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                      }`}
                    >
                      بدء المراجعة
                    </button>

                    <button
                      type="button"
                      disabled={stats.hardCount === 0}
                      onClick={() => startStudySession(deck, 'hard_only', false)}
                      className="px-3.5 py-2 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-45 disabled:cursor-not-allowed text-rose-700 dark:text-rose-300 text-xs font-bold whitespace-nowrap tabular-nums"
                    >
                      مراجعة البطاقات الصعبة فقط ({stats.hardCount})
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
