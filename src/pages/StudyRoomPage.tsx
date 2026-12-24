import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpenCheck,
  Copy,
  Check,
  Volume2,
  Square,
  BookmarkPlus,
  Loader2,
  AlertCircle,
  Sparkles,
  CheckCircle2,
  XCircle,
  Pin,
  PinOff,
  Type,
  EyeOff,
  KeyRound,
} from 'lucide-react';
import type {
  AppState,
  EnglishTrack,
  QuizAttempt,
  QuizQuestion,
  SavedNote,
  StudyContextPrefill,
  StudyModeId,
  SubjectId,
} from '../types/study';
import {
  STUDY_MODES,
  buildLessonDriftCorrectionPrompt,
  buildModeSystemPrompt,
  flattenBranchesWithPaths,
  flattenLessonsWithPaths,
  formatQuizBankToMarkdown,
  getSubjectDisplayName,
  isBranchRequiredForMode,
  isEnglishStemSubject,
  isLessonLockedForMode,
  isLessonRequiredForMode,
  isScriptBeatLabel,
  isStrictArabicSubject,
  shouldRespondInEnglish,
  splitScriptIntoSpeechChunks,
  validateStudyRoomInput,
  verifyOutputMatchesLesson,
} from '../utils/studyLogic';
import {
  DEFAULT_STUDY_SOURCE_MAX_CHARS,
  DETAILED_LESSON_MIN_SOURCE_CHARS,
  FULL_BOOK_SAMPLING_NOTE,
  extractRelevantSourceExcerpts,
  filterSourcesForExactUnitAndLesson,
} from '../utils/sourceLookup';
import {
  generateStudyContent,
  researchCurriculumSourcesWithGemini,
} from '../utils/aiClient';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { STUDY_PAUSED_EVENT, usePomodoro } from '../context/PomodoroContext';
import { extractSecretKeyword } from '../utils/secretKeyword';
import {
  readCachedLessonVerification,
  verifySourcesForLessonClient,
} from '../utils/sourceLessonVerifier';

interface StudyRoomPageProps {
  state: AppState;
  prefill: StudyContextPrefill | null;
  onClearPrefill: () => void;
  onChangeEnglishTrack: (track: EnglishTrack) => void;
  onSaveNote: (note: Omit<SavedNote, 'id' | 'createdAt'>) => void;
  onAutoSaveSecretKeyword?: (entry: {
    subjectId: SubjectId;
    subjectNameAr: string;
    branchTitle: string;
    lessonTitle: string;
    phrase: string;
    isStrictArabic?: boolean;
  }) => void;
  onRecordQuizAttempt: (attempt: Omit<QuizAttempt, 'id' | 'createdAt'>) => void;
  studentName?: string;
}

export const StudyRoomPage: React.FC<StudyRoomPageProps> = ({
  state,
  prefill,
  onClearPrefill,
  onChangeEnglishTrack,
  onSaveNote,
  onAutoSaveSecretKeyword,
  onRecordQuizAttempt,
  studentName,
}) => {
  const [selectedSubjectId, setSelectedSubjectId] = useState<SubjectId>(
    prefill?.subjectId || state.subjects[0]?.id || 'arabic'
  );
  const [selectedBranchTitle, setSelectedBranchTitle] = useState<string>(
    prefill?.branchTitle || ''
  );
  const [selectedLessonTitle, setSelectedLessonTitle] = useState<string>(
    prefill?.lessonTitle || ''
  );
  const [selectedLessonKey, setSelectedLessonKey] = useState<string>('');
  const [customTopic, setCustomTopic] = useState<string>('');
  const [selectedMode, setSelectedMode] = useState<StudyModeId>(
    prefill?.modeId || 'detailed'
  );
  const [userQuestion, setUserQuestion] = useState<string>('');

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [generationStage, setGenerationStage] = useState<
    'idle' | 'verifying' | 'researching' | 'part1' | 'part2'
  >('idle');
  const [lessonVerificationSnapshot, setLessonVerificationSnapshot] = useState<{
    contextKey: string;
    verifiedSourceIds: string[];
    allowedSourcePages: Record<string, number[]>;
    excludedCount: number;
    excludedTitles: string[];
    fallbackUsed: boolean;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [branchWarning, setBranchWarning] = useState<string>('');
  const [lessonWarning, setLessonWarning] = useState<string>('');
  const [specificPartWarning, setSpecificPartWarning] = useState<string>('');
  const [responseText, setResponseText] = useState<string>('');
  const [responseSubject, setResponseSubject] = useState<{
    id: SubjectId;
    nameAr: string;
  } | null>(null);
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>([]);
  const branchSelectRef = useRef<HTMLSelectElement | null>(null);
  const lessonSelectRef = useRef<HTMLSelectElement | null>(null);
  const specificInputRef = useRef<HTMLInputElement | null>(null);

  // Quiz interactive state
  const [quizView, setQuizView] = useState<'interactive' | 'answer_key'>('interactive');
  const [difficultyFilter, setDifficultyFilter] = useState<'all' | 'easy' | 'medium' | 'hard'>('all');
  const [userAnswers, setUserAnswers] = useState<Record<number, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState<boolean>(false);
  const [lastQuizScore, setLastQuizScore] = useState<{
    correct: number;
    total: number;
    percent: number;
  } | null>(null);

  // Script copy & TTS state
  const [copiedScript, setCopiedScript] = useState<boolean>(false);
  const [savedNotice, setSavedNotice] = useState<boolean>(false);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [ttsNotice, setTtsNotice] = useState<string>('');
  const [lessonScale, setLessonScale] = useState<100 | 115 | 130>(100);
  const [zoomBarPinned, setZoomBarPinned] = useState<boolean>(false);
  const [zoomBarHidden, setZoomBarHidden] = useState<boolean>(false);
  const [currentSecretKeyword, setCurrentSecretKeyword] = useState<string>('');
  const [secretKeywordAutoSaved, setSecretKeywordAutoSaved] = useState<boolean>(false);
  const [copiedSecretKeyword, setCopiedSecretKeyword] = useState<boolean>(false);
  const { isStudyLocked, notifyBreakStudyBlocked } = usePomodoro();
  const generationSessionRef = useRef<number>(0);

  // Automatically pause active study actions when Pomodoro break triggers
  useEffect(() => {
    const handleStudyPaused = () => {
      generationSessionRef.current += 1;
      setIsLoading(false);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setIsSpeaking(false);
    };
    window.addEventListener(STUDY_PAUSED_EVENT, handleStudyPaused);
    return () => window.removeEventListener(STUDY_PAUSED_EVENT, handleStudyPaused);
  }, []);

  useEffect(() => {
    if (isStudyLocked) {
      generationSessionRef.current += 1;
      setIsLoading(false);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setIsSpeaking(false);
    }
  }, [isStudyLocked]);

  useEffect(() => {
    if (prefill) {
      setSelectedSubjectId(prefill.subjectId);
      const sub = state.subjects.find((s) => s.id === prefill.subjectId);
      const allBranches = sub ? flattenBranchesWithPaths(sub.branches) : [];
      const allLessons = sub ? flattenLessonsWithPaths(sub.branches) : [];

      const matchedBranch = allBranches.find(
        (b) => b.fullPath === prefill.branchTitle || b.title === prefill.branchTitle
      );
      const matchedLesson = allLessons.find(
        (entry) =>
          entry.lesson.title === prefill.lessonTitle &&
          (!prefill.branchTitle ||
            entry.branchPath === prefill.branchTitle ||
            entry.branchTitle === prefill.branchTitle)
      ) || allLessons.find((entry) => entry.lesson.title === prefill.lessonTitle);

      setSelectedBranchTitle(
        matchedLesson
          ? matchedLesson.branchPath
          : matchedBranch
            ? matchedBranch.fullPath
            : prefill.branchTitle || ''
      );
      const nextModeId = prefill.modeId || selectedMode;
      if (isLessonLockedForMode(nextModeId)) {
        setSelectedLessonTitle('');
        setSelectedLessonKey('');
        setCustomTopic('');
      } else if (matchedLesson) {
        setSelectedLessonTitle(matchedLesson.lesson.title);
        setSelectedLessonKey(`${matchedLesson.branchId}::${matchedLesson.lesson.id}`);
        setCustomTopic('');
      } else {
        setSelectedLessonTitle('');
        setSelectedLessonKey('');
        setCustomTopic(prefill.lessonTitle || '');
      }
      if (prefill.modeId) {
        setSelectedMode(prefill.modeId);
      }
      setBranchWarning('');
      setLessonWarning('');
      setSpecificPartWarning('');
      onClearPrefill();
    }
  }, [prefill, onClearPrefill, state.subjects, selectedMode]);

  const speechCancelledRef = useRef(false);

  useEffect(() => {
    return () => {
      speechCancelledRef.current = true;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const languageSchoolMode = state.settings.languageSchoolMode ?? true;

  const currentSubject = useMemo(
    () => state.subjects.find((s) => s.id === selectedSubjectId) || state.subjects[0],
    [state.subjects, selectedSubjectId]
  );

  const currentSubjectDisplay = getSubjectDisplayName(currentSubject, languageSchoolMode);
  const isCurrentEngStem = isEnglishStemSubject(currentSubject.id, languageSchoolMode);

  const activeSources = useMemo(
    () => state.sources.filter((s) => s.subjectId === selectedSubjectId && s.active),
    [state.sources, selectedSubjectId]
  );

  const availableBranches = useMemo(
    () => flattenBranchesWithPaths(currentSubject.branches),
    [currentSubject.branches]
  );
  const currentBranchNode = useMemo(
    () =>
      availableBranches.find(
        (b) => b.fullPath === selectedBranchTitle || b.title === selectedBranchTitle
      ),
    [availableBranches, selectedBranchTitle]
  );
  const availableLessonEntries = useMemo(
    () =>
      currentBranchNode
        ? flattenLessonsWithPaths(
            [currentBranchNode.branch],
            currentBranchNode.path.slice(0, -1)
          )
        : flattenLessonsWithPaths(currentSubject.branches),
    [currentBranchNode, currentSubject.branches]
  );

  const isSpecificMode = selectedMode === 'specific';
  const isBranchRequired = isBranchRequiredForMode(selectedMode);
  const isLessonLocked = isLessonLockedForMode(selectedMode);
  const isLessonRequired = isLessonRequiredForMode(selectedMode);
  const activeLessonTarget = isLessonLocked
    ? ''
    : selectedLessonTitle || customTopic.trim();

  const isFullBookReviewMode =
    (selectedMode === 'comprehensive_review' || selectedMode === 'comprehensive_exam') &&
    (!selectedBranchTitle || selectedBranchTitle.trim() === 'الكل') &&
    !activeLessonTarget;

  const scopedActiveSources = useMemo(() => {
    const cleanBranch =
      selectedBranchTitle && selectedBranchTitle.trim() !== 'الكل'
        ? selectedBranchTitle.trim()
        : '';
    const cleanLesson = activeLessonTarget.trim();
    if (isFullBookReviewMode || (!cleanBranch && !cleanLesson)) {
      return activeSources;
    }
    return filterSourcesForExactUnitAndLesson({
      activeSources,
      branchTitle: cleanBranch,
      lessonTitle: cleanLesson,
    });
  }, [activeSources, selectedBranchTitle, activeLessonTarget, isFullBookReviewMode]);

  const verificationContextKey = useMemo(() => {
    const cleanBranch =
      selectedBranchTitle && selectedBranchTitle.trim() !== 'الكل'
        ? selectedBranchTitle.trim()
        : '';
    return [
      selectedSubjectId,
      cleanBranch,
      activeLessonTarget.trim(),
      isSpecificMode ? customTopic.trim() : '',
    ].join('::');
  }, [selectedSubjectId, selectedBranchTitle, activeLessonTarget, isSpecificMode, customTopic]);

  const activeVerificationInfo = useMemo(() => {
    const cleanBranch =
      selectedBranchTitle && selectedBranchTitle.trim() !== 'الكل'
        ? selectedBranchTitle.trim()
        : '';
    const cleanLesson = activeLessonTarget.trim();
    if (isFullBookReviewMode || !cleanLesson || scopedActiveSources.length === 0) {
      return null;
    }
    if (
      lessonVerificationSnapshot &&
      lessonVerificationSnapshot.contextKey === verificationContextKey
    ) {
      const idSet = new Set(lessonVerificationSnapshot.verifiedSourceIds);
      const cached = readCachedLessonVerification({
        subject: currentSubjectDisplay,
        branchTitle: cleanBranch,
        lessonTitle: cleanLesson,
        specificPart: isSpecificMode ? customTopic.trim() : '',
        sources: scopedActiveSources,
      });
      const allowedSourcePages: Record<string, number[]> = {};
      if (cached.hasAllCached) {
        for (const src of cached.verifiedSources) {
          allowedSourcePages[src.id] = cached.verificationMap[src.id]?.matchedPages ?? [];
        }
      } else {
        for (const [sourceId, pages] of Object.entries(
          lessonVerificationSnapshot.allowedSourcePages || {}
        )) {
          allowedSourcePages[sourceId] = pages;
        }
      }
      return {
        verifiedSources: cached.hasAllCached
          ? cached.verifiedSources
          : scopedActiveSources.filter((s) => idSet.has(s.id)),
        allowedSourcePages,
        excludedCount: lessonVerificationSnapshot.excludedCount,
        excludedTitles: lessonVerificationSnapshot.excludedTitles,
        fallbackUsed: lessonVerificationSnapshot.fallbackUsed,
      };
    }
    const cached = readCachedLessonVerification({
      subject: currentSubjectDisplay,
      branchTitle: cleanBranch,
      lessonTitle: cleanLesson,
      specificPart: isSpecificMode ? customTopic.trim() : '',
      sources: scopedActiveSources,
    });
    if (cached.hasAllCached) {
      const allowedSourcePages: Record<string, number[]> = {};
      for (const src of cached.verifiedSources) {
        allowedSourcePages[src.id] = cached.verificationMap[src.id]?.matchedPages ?? [];
      }
      return {
        verifiedSources: cached.verifiedSources,
        allowedSourcePages,
        excludedCount: cached.excludedSources.length,
        excludedTitles: cached.excludedSources.map((e) => e.source.title),
        fallbackUsed: false,
      };
    }
    return null;
  }, [
    isFullBookReviewMode,
    activeLessonTarget,
    selectedBranchTitle,
    scopedActiveSources,
    lessonVerificationSnapshot,
    verificationContextKey,
    currentSubjectDisplay,
    isSpecificMode,
    customTopic,
  ]);

  const previewSources = activeVerificationInfo
    ? activeVerificationInfo.verifiedSources
    : scopedActiveSources;
  const strictPageAllowlistActive = Boolean(
    activeVerificationInfo && !activeVerificationInfo.fallbackUsed
  );
  const strictAllowedSourcePages = strictPageAllowlistActive
    ? activeVerificationInfo?.allowedSourcePages ?? {}
    : null;
  const hasNoVerifiedSourcePagesForLesson = Boolean(
    strictPageAllowlistActive &&
      activeVerificationInfo &&
      activeVerificationInfo.verifiedSources.length === 0
  );

  const sourceLookupPreview = useMemo(() => {
    const trimmedQuery = userQuestion.trim();
    if (
      previewSources.length === 0 ||
      (!activeLessonTarget &&
        !selectedBranchTitle &&
        !trimmedQuery &&
        !isFullBookReviewMode)
    ) {
      return null;
    }
    const combinedQuery = [
      isSpecificMode ? customTopic.trim() : '',
      trimmedQuery,
    ]
      .filter(Boolean)
      .join(' ');
    const isDetailedMode = selectedMode === 'detailed';
    const hasExactLesson = Boolean(activeLessonTarget && !isFullBookReviewMode);
    return extractRelevantSourceExcerpts({
      activeSources: previewSources,
      lessonTitle: activeLessonTarget,
      branchTitle: selectedBranchTitle === 'الكل' ? '' : selectedBranchTitle,
      userQuery: combinedQuery,
      maxTotalChars:
        isDetailedMode || hasExactLesson
          ? Math.max(DEFAULT_STUDY_SOURCE_MAX_CHARS, DETAILED_LESSON_MIN_SOURCE_CHARS)
          : DEFAULT_STUDY_SOURCE_MAX_CHARS,
      isFullBookReview: isFullBookReviewMode,
      expandFullLesson: isDetailedMode || hasExactLesson,
    });
  }, [
    previewSources,
    activeLessonTarget,
    selectedBranchTitle,
    selectedMode,
    isSpecificMode,
    customTopic,
    userQuestion,
    isFullBookReviewMode,
  ]);

  const currentModeMeta =
    STUDY_MODES.find((m) => m.id === selectedMode) || STUDY_MODES[0];

  const handleSubjectChange = (newId: SubjectId) => {
    setSelectedSubjectId(newId);
    setSelectedBranchTitle('');
    setSelectedLessonTitle('');
    setSelectedLessonKey('');
    setBranchWarning('');
    setLessonWarning('');
  };

  const handleBranchChange = (branchTitle: string) => {
    setSelectedBranchTitle(branchTitle);
    setSelectedLessonTitle('');
    setSelectedLessonKey('');
    if (branchTitle.trim() && branchTitle.trim() !== 'الكل') {
      setBranchWarning('');
    }
    setLessonWarning('');
  };

  const handleGenerate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isStudyLocked) {
      notifyBreakStudyBlocked();
      return;
    }
    setErrorMsg('');
    setBranchWarning('');
    setLessonWarning('');
    setSpecificPartWarning('');
    setSavedNotice(false);

    const specificPartText = customTopic.trim();
    const effectiveLessonTitle = isLessonLocked ? '' : selectedLessonTitle;
    const validation = validateStudyRoomInput({
      modeId: selectedMode,
      branchTitle: selectedBranchTitle,
      lessonTitle: effectiveLessonTitle,
      specificPart: specificPartText,
      userQuestion,
    });

    if (!validation.ok) {
      if (validation.field === 'branchTitle') {
        setBranchWarning(validation.message);
        branchSelectRef.current?.focus();
      } else if (validation.field === 'lessonTitle') {
        setLessonWarning(validation.message);
        lessonSelectRef.current?.focus();
      } else if (validation.field === 'specificPart') {
        setSpecificPartWarning(validation.message);
        specificInputRef.current?.focus();
      } else {
        setErrorMsg(validation.message);
      }
      return;
    }

    const topicDisplay =
      (isSpecificMode ? specificPartText : '') ||
      effectiveLessonTitle ||
      (isBranchRequired ? selectedBranchTitle : '') ||
      specificPartText ||
      selectedBranchTitle ||
      currentSubjectDisplay;

    if (isStudyLocked) {
      return;
    }

    const activeGenId = generationSessionRef.current + 1;
    generationSessionRef.current = activeGenId;
    setIsLoading(true);
    setResponseText('');
    setResponseSubject(null);
    setCurrentSecretKeyword('');
    setSecretKeywordAutoSaved(false);
    setCopiedSecretKeyword(false);
    setQuizQuestions([]);
    setUserAnswers({});
    setQuizSubmitted(false);
    setLastQuizScore(null);

    try {
      const combinedQuery = [
        isSpecificMode ? specificPartText : '',
        userQuestion.trim(),
      ]
        .filter(Boolean)
        .join(' ');

      const cleanBranchForRequest =
        selectedBranchTitle && selectedBranchTitle.trim() !== 'الكل'
          ? selectedBranchTitle.trim()
          : '';
      const targetLessonForRequest = effectiveLessonTitle || activeLessonTarget || '';
      const requestScopedSources =
        isFullBookReviewMode || (!cleanBranchForRequest && !targetLessonForRequest)
          ? activeSources
          : filterSourcesForExactUnitAndLesson({
              activeSources,
              branchTitle: cleanBranchForRequest,
              lessonTitle: targetLessonForRequest,
            });

      const siblingLessonTitles = availableLessonEntries
        .map((entry) => entry.lesson.title.trim())
        .filter(
          (title) =>
            title &&
            title !== targetLessonForRequest.trim() &&
            title !== (activeLessonTarget || '').trim()
        );

      // Stage 0: Verify each candidate source directly with Gemini API (cached per source fingerprint + lesson)
      // so unrelated review files/pages never leak into the explanation prompt or citations.
      let verifiedSourcesForGeneration = requestScopedSources;
      if (
        targetLessonForRequest &&
        !isFullBookReviewMode &&
        requestScopedSources.length > 0
      ) {
        setGenerationStage('verifying');
        const verifyResult = await verifySourcesForLessonClient({
          subject: currentSubjectDisplay,
          branchTitle: cleanBranchForRequest || undefined,
          lessonTitle: targetLessonForRequest,
          specificPart: isSpecificMode ? specificPartText : undefined,
          siblingLessons: siblingLessonTitles,
          sources: requestScopedSources,
        });
        if (generationSessionRef.current !== activeGenId) {
          return;
        }
        verifiedSourcesForGeneration = verifyResult.verifiedSources;
        const allowedPagesMap: Record<string, number[]> = {};
        for (const src of verifyResult.verifiedSources) {
          allowedPagesMap[src.id] =
            verifyResult.verificationMap[src.id]?.matchedPages ?? [];
        }
        setLessonVerificationSnapshot({
          contextKey: verificationContextKey,
          verifiedSourceIds: verifyResult.verifiedSources.map((s) => s.id),
          allowedSourcePages: allowedPagesMap,
          excludedCount: verifyResult.excludedSources.length,
          excludedTitles: verifyResult.excludedSources.map((e) => e.source.title),
          fallbackUsed: verifyResult.fallbackUsed,
        });
      }

      // Stage 1: Gemini 3.5 Flash-Lite scans 100% of ONLY the verified matching sources
      // and outputs a complete sequential Table of Contents + Verified Fact Outline.
      let researchBrief = '';
      let outlineSections: string[] = [];
      if (verifiedSourcesForGeneration.length > 0) {
        setGenerationStage('researching');
        const researchResult = await researchCurriculumSourcesWithGemini({
          subject: currentSubjectDisplay,
          lessonTitle: targetLessonForRequest || undefined,
          branchTitle: cleanBranchForRequest || undefined,
          specificPart: isSpecificMode ? specificPartText : undefined,
          queryOrExtractedQuestions: combinedQuery || topicDisplay,
          activeSources: verifiedSourcesForGeneration,
          mode: selectedMode,
          exactLessonScoped: Boolean(targetLessonForRequest && !isFullBookReviewMode),
        });
        if (generationSessionRef.current !== activeGenId) {
          return;
        }
        researchBrief = researchResult.researchBrief;
        outlineSections = researchResult.outlineSections || [];
      }

      const systemInstruction = buildModeSystemPrompt({
        modeId: selectedMode,
        basePersona: state.settings.systemInstruction,
        subjectNameAr: currentSubjectDisplay,
        subjectId: currentSubject.id,
        englishTrack: state.englishTrack,
        isEnglish: currentSubject.id === 'english',
        languageSchoolMode,
        activeSources: verifiedSourcesForGeneration,
        branchTitle: cleanBranchForRequest || undefined,
        lessonTitle: activeLessonTarget || undefined,
        specificPart: isSpecificMode ? specificPartText : undefined,
        userQuery: userQuestion.trim() || undefined,
        researchBrief: researchBrief || undefined,
        isStrictArabicFlag: currentSubject.isStrictArabic,
        studentName,
      });

      const isExamMode =
        selectedMode === 'exam' || selectedMode === 'comprehensive_exam';
      const isDetailedMode = selectedMode === 'detailed';
      const isStrictArabic = isStrictArabicSubject(
        currentSubjectDisplay,
        currentSubject.id,
        currentSubject.isStrictArabic
      );
      const isEnglishLesson =
        !isStrictArabic &&
        shouldRespondInEnglish({
          subjectNameAr: currentSubjectDisplay,
          subjectId: currentSubject.id,
          isStrictArabicFlag: currentSubject.isStrictArabic,
          languageSchoolMode,
          branchTitle: cleanBranchForRequest || undefined,
          lessonTitle: activeLessonTarget || undefined,
          specificPart: isSpecificMode ? specificPartText : undefined,
          userQuery: userQuestion.trim() || undefined,
          activeSources: verifiedSourcesForGeneration,
          researchBrief: researchBrief || undefined,
        });
      const detailedDefaultInstruction = isStrictArabic
        ? `ابدأ الشرح مباشرة بقسم بعنوان \`## كلمة السر\` يحتوي جملة عربية يومية شعبية وإيقاعية قصيرة (من 6 إلى 9 كلمات تقريباً) فيها إيقاع واضح وتكرار مقصود أو توازٍ/قافية خفيفة على شطرين سريعين بكلمات يومية خفيفة (مثل: «تقل»، «تفرش»، «تكش» بدل الكلمات الرسمية زي «تنخفض» أو «تمدد»، مثال: «سبب ورا سبب، ونتيجة ورا نتيجة — دي الخلاصة!») تفكّر الطالب بفكرة الدرس كلها في ثانية واحدة — ممنوع الكلمات المتكلفة أو الدرامية زي «وقار»، وممنوع الجمل الطويلة أو التعريف المدرسي الجاف (عربي مصري خالص 100% بدون أي كلمات إنجليزية أو حروف لاتينية). وبعدها مباشرةً **استبدل قسم «مقدمة» بقسم بعنوان \`## فك الشفرة\`** تشرح فيه بإيجاز ووضوح ليه اخترنا «كلمة السر» دي تحديداً وإزاي إيقاعها وتكرارها والصورة الذهنية فيها بتربط بالقاعدة الأساسية للدرس (ممنوع عنوان «## مقدمة»). وبعدها اشرح كل عنصر وكل محور وكل فقرة في درس "${topicDisplay}" من أول صفحة حتى آخر صفحة بالتفصيل العميق الكامل من الألف للياء بناءً على كامل نصوص المصادر المرفقة بأسلوب مصري يومي شعبي وسلس (زي «تقل»، «تفرش»، «تكش» بدل «تنخفض» أو «تمدد») ومسترسل بدون حشو وسوم مصادر خام أو معرفات فيديوهات أو أي ملاحظات تنسيق/برومبت (اجمع الإشارات المقروءة للمصادر فقط في نهاية الأقسام أو في قسم «## المصادر المستخدمة في الشرح» بأسفل الدرس)، مع تغطية الشرح المنهجي العميق، والعوامل المؤثرة والعلاقات السببية، وجداول المقارنة المنظمة، والأمثلة التطبيقية وأسئلة «علل / ماذا يحدث إذا» (مع الحفاظ على مسافة طبيعية واضحة وعلامات ترقيم سليمة في كل جملة مثال عربية خاصةً مع التشكيل مثل «الممنوح الطالبُ جائزةً» و«أمميّز الكتابُ محتواه» دون إلصاق الكلمات أو إحاطتها بعلامات المعادلات، والتأكد حرفياً أن كل كلمة مستهدفة في السؤال موجودة فعلياً بنصّها داخل جملة المثال المرفقة دون الإشارة لكلمة مفقودة مثل «أثره»)، ورسم توضيحي تخطيطي عربي، وقسم الحالات الشاذة والاستثناءات.`
        : isEnglishLesson
          ? `Start immediately with \`## Secret Keyword\` followed by ONE short, punchy, rhythmic, catchy, easy-to-pronounce memory hook (strictly 5–12 words in natural English—NOT a dry textbook definition or long sentence; style example: "Split the angle, match the sides, slice the base!"). Then explain every section, heading, intro, worked example, and concept of "${topicDisplay}" deeply and thoroughly in pure, natural English using standard English subject terminology (e.g., angle bisector, side, vertex, segment, ratio). Do NOT write in Egyptian Arabic, do NOT use Egyptian filler phrases or translated Arabic headings, and NEVER echo formatting notes or prompt instructions. Use clean LaTeX equations ($...$ or $$...$$) with accurate = signs (double-escape \\\\frac, \\\\sqrt, \\\\times inside \`\`\`diagram JSON), crisp Markdown comparison tables, step-by-step worked examples and "Why / What If" exam questions, a high-contrast \`\`\`svg figure (#0b1528 background, bright #38bdf8/#34d399/#fbbf24 strokes, white #f8fafc labels) matching exact vertex labels and values when geometric, and end with \`## Edge Cases & Exceptions\`.`
          : `ابدأ الشرح مباشرة بقسم بعنوان \`## كلمة السر\` يحتوي هوك حفظ عربي يومي شعبي قصير وإيقاعي (من 6 إلى 9 كلمات تقريباً) فيها إيقاع واضح وتكرار مقصود (تكرار كلمة قصيرة أو تركيب متوازي أو قافية خفيفة على شطرين سريعين) بكلمات وأفعال يومية سهلة (مثل: «تقل»، «تفرش»، «تكش» بدلاً من «تنخفض»، «تمدد») مع دمج المصطلح العلمي أو التقني **بالإنجليزية دون ترجمة أو تعريب** مثل \`troposphere\` أو \`mesosphere\` أو \`carbon dioxide\` أو \`data analysis\` أو \`angle bisector\` أو \`exterior angle bisector\` وبمسافة نظيفة بعد «الـ» (مثال: «الـ angle bisector: جنب على جنب، جزء على جزء!» — ممنوع «الـangle»). **ممنوع تماماً** الكلمات المتكلفة أو الدرامية زي «وقار»، أو الجمل الطويلة متعددة الفقرات، أو شعار إنجليزي فقط مثل "Split the angle, match the sides, slice the base!" أو تعريف مدرسي جاف مثل "المنصف الداخلي بيقسم الضلع المقابل لجزأين...". وبعدها مباشرةً **استبدل قسم «مقدمة» بقسم بعنوان \`## فك الشفرة\`** تشرح فيه بإيجاز ووضوح ليه اخترنا «كلمة السر» دي تحديداً وإزاي إيقاعها وتكرارها والصورة الذهنية فيها متصلة بالقاعدة أو الآلية الأساسية للدرس (ممنوع فتح قسم «## مقدمة»). وبعدها اشرح كل عنصر وكل محور وكل فقرة في درس "${topicDisplay}" من أول صفحة حتى آخر صفحة بالتفصيل العميق الكامل بأسلوب عربي مصري يومي شعبي وسهل (مثل: «تقل»، «تفرش»، «تكش» بدلاً من الكلمات الرسمية الثقيلة مثل: «تنخفض»، «تمدد») والعناوين العربية **مع كتابة جميع المصطلحات العلمية والتقنية بالإنجليزية مباشرةً دون ترجمة أو تعريب حرفي** (مثل: \`troposphere\`, \`mesosphere\`, \`carbon dioxide\`, \`data analysis\`, \`exterior angle bisector\`, \`angle bisector\`, \`side\`, \`opposite side\`, \`adjacent sides\`, \`base\`, \`segment\`, \`vertex\`, \`ratio\`) **بدلاً من بدائل عربية زي «الضلع المقابل»، «الضلعين المجاورين»، «امتداد»، أو «بره»** عند الإشارة لنفس المفاهيم، **وممنوع إلصاق «الـ» مباشرةً بالكلمة الإنجليزية** (اكتب دائماً \`الـ exterior angle bisector\` أو \`الـ troposphere\` أو \`مفهوم data analysis\`)، ودون تحويل الشرح كله للإنجليزية، وبأسلوب سلس بدون حشو وسوم مصادر خام أو معرفات يوتيوب أو تسريب أي ملاحظات تنسيق/برومبت (ضع المراجع المقروءة مثل «المعاصر - ص 283» أو «فيديو الشرح - دقيقة 02:15» فقط في نهاية الأقسام أو في قسم ختامي «## المصادر المستخدمة في الشرح»)، مع تضمين الشرح العميق لكل عنصر فرعي، والعوامل والعلاقات مع كتابة كل معادلة بصيغة LaTeX سليمة بعلامة التساوي (=) الصحيحة مثل $V = f \\cdot \\lambda$ و $t_F = (1.8 \\times t_C) + 32$ دون استبدال (=) بعلامة (-)، وجداول مقارنة Markdown منظمة، وأمثلة تطبيقية وأسئلة "علل / ماذا يحدث إذا" (مع الحفاظ على مسافة طبيعية واضحة وعلامات ترقيم سليمة في كل مثال عربي خاصةً مع التشكيل والتأكد حرفياً أن كل كلمة مستهدفة في السؤال موجودة بنصّها داخل المثال المرفق)، ورسم توضيحي دقيق عالي التباين يطابق المثال المشروح حرفياً (إذا كان الدرس أو المثال هندسياً أو رياضياً أو مكانياً مثل مثلث أو angle bisector أو توازي أو دائرة فارسمه بصيغة \`\`\`svg بوضوح وتباين عالٍ على خلفية \`#0b1528\` مع خطوط مشرقة \`#38bdf8\` و\`#34d399\` و\`#fbbf24\` وكتابة نفس أسماء الرؤوس وأطوال الأضلاع والقياسات من المثال بدلاً من صناديق مخطط انسيابي رأسية داكنة؛ أما للمقارنات أو التسلسل المفاهيمي فاستخدم بطاقات \`\`\`diagram واضحة بمضاعفة الشرطة المائلة \\\\frac داخل JSON)، وقسم الحالات الشاذة والاستثناءات.`;
      const isScriptMode = selectedMode === 'script';
      const scriptDefaultInstruction = isStrictArabic
        ? `اكتب اسكريبت صوتي واضح ومنظم لدرس "${topicDisplay}" بالعامية المصرية البسيطة فقط (ممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف لاتينية نهائياً). التزم بدقة تامة بمصطلحات المنهج حرفياً كما وردت في المصادر (مثلاً في الفلسفة: «القابلية للاستهواء» وليس «القابلية للاستواء»، و«التعصب والتطرف» وليس «تطرف المعرفة»). قسّم الاسكريبت لأجزاء مريحة للعين والأذن بينها أسطر فارغة وبسطر تمهيدي قصير ينتهي بنقطتين (:) بدون أي علامات ماركداون أو نقاط أو أرقام أو جداول: بداية الحلقة والخُطّاف، ثم محاور الدرس الأساسية بفقرات قصيرة من جملتين إلى أربع جمل لكل فقرة مع وقفات وترقيم طبيعي للقراءة الصوتية، ثم وقفة سريعة لتثبيت الحفظ، ثم الحالات الشاذة والاستثناءات، ثم قفلة الحلقة.`
        : `اكتب اسكريبت صوتي واضح ومنظم لدرس "${topicDisplay}" بالعامية المصرية الطبيعية مع الحفاظ على المصطلحات العلمية والتقنية بالإنجليزية ودون تحريف أو اختراع مصطلحات. قسّم الاسكريبت لأجزاء مريحة للعين والأذن بينها أسطر فارغة وبسطر تمهيدي قصير ينتهي بنقطتين (:) بدون أي علامات ماركداون أو نقاط أو أرقام أو جداول: بداية الحلقة والخُطّاف، ثم محاور الدرس الأساسية بفقرات قصيرة من جملتين إلى أربع جمل مع وقفات وترقيم طبيعي للقراءة الصوتية، ثم وقفة سريعة لتثبيت الحفظ، ثم الحالات الشاذة والاستثناءات، ثم قفلة الحلقة.`;
      const promptParts = isEnglishLesson
        ? [
            `Subject: ${currentSubjectDisplay}`,
            cleanBranchForRequest ? `Unit / Branch: ${cleanBranchForRequest}` : '',
            effectiveLessonTitle ? `Lesson: ${effectiveLessonTitle}` : '',
            specificPartText ? `Specific Sub-part: ${specificPartText}` : '',
            `Mode: Detailed Explanation`,
            isSpecificMode
              ? `Explain ONLY this specific part from the verified sources: "${specificPartText}"${
                  userQuestion.trim() ? `\nExtra note from student:\n${userQuestion.trim()}` : ''
                }`
              : userQuestion.trim()
                ? isDetailedMode
                  ? `${detailedDefaultInstruction}\nAdditional student request:\n${userQuestion.trim()}`
                  : `Student question:\n${userQuestion.trim()}`
                : isExamMode
                  ? `Create an official "${currentModeMeta.label}" on "${topicDisplay}".`
                  : isDetailedMode
                    ? detailedDefaultInstruction
                    : `Explain "${topicDisplay}" clearly in natural English.`,
          ].filter(Boolean)
        : [
            `المادة: ${currentSubjectDisplay}`,
            cleanBranchForRequest ? `الوحدة / الفرع: ${cleanBranchForRequest}` : '',
            effectiveLessonTitle ? `الدرس: ${effectiveLessonTitle}` : '',
            specificPartText ? `الجزء المراد شرحه: ${specificPartText}` : '',
            `الوضع المطلوب: ${currentModeMeta.label}`,
            isSpecificMode
              ? `اشرح حصرياً وبشكل مركز الجزء التالي فقط من المصادر المرفقة: "${specificPartText}"${
                  userQuestion.trim() ? `\nتوجيه إضافي من الطالب:\n${userQuestion.trim()}` : ''
                }`
              : userQuestion.trim()
                ? isDetailedMode
                  ? `${detailedDefaultInstruction}\nطلب / توجيه إضافي من الطالب:\n${userQuestion.trim()}`
                  : isScriptMode
                    ? `${scriptDefaultInstruction}\nطلب / توجيه إضافي من الطالب:\n${userQuestion.trim()}`
                    : `طلب / سؤال الطالب:\n${userQuestion.trim()}`
                : isExamMode
                  ? `أنشئ "${currentModeMeta.label}" على "${topicDisplay}" وفقاً لمواصفات الورقة الامتحانية والنماذج الاسترشادية الرسمية للوزارة.`
                  : isDetailedMode
                    ? detailedDefaultInstruction
                    : isScriptMode
                      ? scriptDefaultInstruction
                      : `اشرح موضوع "${topicDisplay}" وفقاً لقواعد الوضع المحدد بدقة.`,
          ].filter(Boolean);

      const verifiedLookupForImages =
        verifiedSourcesForGeneration.length > 0
          ? extractRelevantSourceExcerpts({
              activeSources: verifiedSourcesForGeneration,
              lessonTitle: targetLessonForRequest || undefined,
              branchTitle: cleanBranchForRequest || undefined,
              userQuery: combinedQuery || undefined,
              maxTotalChars:
                isDetailedMode || Boolean(targetLessonForRequest && !isFullBookReviewMode)
                  ? Math.max(DEFAULT_STUDY_SOURCE_MAX_CHARS, DETAILED_LESSON_MIN_SOURCE_CHARS)
                  : DEFAULT_STUDY_SOURCE_MAX_CHARS,
              isFullBookReview: isFullBookReviewMode,
              expandFullLesson:
                isDetailedMode || Boolean(targetLessonForRequest && !isFullBookReviewMode),
            })
          : null;

      // Stage 2: OpenRouter generates the final pedagogical output grounded in ONLY verified sources & outline,
      // automatically triggering Part 2 continuation seamlessly whenever >= 4 sections or uncovered topics remain.
      setGenerationStage('part1');
      let result = await generateStudyContent({
        settings: state.settings,
        modeId: selectedMode,
        systemInstruction,
        userPrompt: promptParts.join('\n'),
        subjectId: currentSubject.id,
        subjectNameAr: currentSubjectDisplay,
        activeSources: verifiedSourcesForGeneration,
        branchTitle: cleanBranchForRequest || undefined,
        lessonTitle: activeLessonTarget || undefined,
        userQuery: combinedQuery || undefined,
        attachedImages: verifiedLookupForImages?.matchedImages,
        researchBrief: researchBrief || undefined,
        outlineSections,
        onProgressStage: (stage) => {
          if (generationSessionRef.current === activeGenId) {
            setGenerationStage(stage);
          }
        },
      });

      if (generationSessionRef.current !== activeGenId) {
        return;
      }

      if (selectedMode === 'question_bank') {
        const qs = result.questions || [];
        if (qs.length === 0) {
          throw new Error('لم يتم استلام أسئلة من الذكاء الاصطناعي. حاول مرة أخرى.');
        }
        setQuizQuestions(qs);
        setResponseSubject({ id: selectedSubjectId, nameAr: currentSubjectDisplay });
        setResponseText(formatQuizBankToMarkdown(currentSubjectDisplay, topicDisplay, qs));
      } else {
        // Post-generation lesson-lock verification for Detailed mode:
        // If output (especially "كلمة السر" / "فك الشفرة" or headings) drifted into another lesson,
        // retry ONCE with a corrective lock prompt; if still off-topic, reject cleanly without saving "كلمة السر".
        if (isDetailedMode && targetLessonForRequest && !isFullBookReviewMode) {
          let matchCheck = verifyOutputMatchesLesson({
            content: result.text,
            lessonTitle: targetLessonForRequest,
            branchTitle: cleanBranchForRequest || undefined,
            subjectNameAr: currentSubjectDisplay,
            siblingLessonTitles,
          });

          if (!matchCheck.matches) {
            const correction = buildLessonDriftCorrectionPrompt({
              lessonTitle: targetLessonForRequest,
              branchTitle: cleanBranchForRequest || undefined,
              subjectNameAr: currentSubjectDisplay,
              conflictingLesson: matchCheck.conflictingLesson,
              strictArabic: isStrictArabic,
            });
            setGenerationStage('part1');
            result = await generateStudyContent({
              settings: state.settings,
              modeId: selectedMode,
              systemInstruction: `${systemInstruction}\n\n${correction}`,
              userPrompt: `${promptParts.join('\n')}\n\n${correction}`,
              subjectId: currentSubject.id,
              subjectNameAr: currentSubjectDisplay,
              activeSources: verifiedSourcesForGeneration,
              branchTitle: cleanBranchForRequest || undefined,
              lessonTitle: activeLessonTarget || undefined,
              userQuery: combinedQuery || undefined,
              attachedImages: verifiedLookupForImages?.matchedImages,
              researchBrief: researchBrief || undefined,
              outlineSections,
              onProgressStage: (stage) => {
                if (generationSessionRef.current === activeGenId) {
                  setGenerationStage(stage);
                }
              },
            });

            if (generationSessionRef.current !== activeGenId) {
              return;
            }

            matchCheck = verifyOutputMatchesLesson({
              content: result.text,
              lessonTitle: targetLessonForRequest,
              branchTitle: cleanBranchForRequest || undefined,
              subjectNameAr: currentSubjectDisplay,
              siblingLessonTitles,
            });

            if (!matchCheck.matches) {
              throw new Error(
                matchCheck.reason ||
                  `خرج الشرح المولّد عن درس «${targetLessonForRequest}». تم إيقاف العرض وحفظ «كلمة السر» حفاظاً على دقة المذاكرة — حاول إعادة التوليد.`
              );
            }
          }
        }

        setResponseSubject({ id: selectedSubjectId, nameAr: currentSubjectDisplay });
        setResponseText(result.text);
        if (isDetailedMode) {
          const extracted = extractSecretKeyword(result.text, {
            strictArabic: isStrictArabic,
          });
          if (extracted) {
            setCurrentSecretKeyword(extracted);
            if (onAutoSaveSecretKeyword) {
              onAutoSaveSecretKeyword({
                subjectId: selectedSubjectId,
                subjectNameAr: currentSubjectDisplay,
                branchTitle: cleanBranchForRequest || 'عام',
                lessonTitle: topicDisplay,
                phrase: extracted,
                isStrictArabic,
              });
              setSecretKeywordAutoSaved(true);
            }
          }
        }
      }
    } catch (err) {
      if (generationSessionRef.current === activeGenId) {
        setErrorMsg(
          err instanceof Error ? err.message : 'حدث خطأ أثناء الاتصال بالذكاء الاصطناعي.'
        );
      }
    } finally {
      if (generationSessionRef.current === activeGenId) {
        setIsLoading(false);
        setGenerationStage('idle');
      }
    }
  };

  const handleCopyText = async (textToCopy: string) => {
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedScript(true);
      window.setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      setErrorMsg('تعذر النسخ التلقائي. يمكنك تحديد النص ونسخه يدوياً.');
    }
  };

  const handleSpeakScript = () => {
    if (isStudyLocked) {
      speechCancelledRef.current = true;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setIsSpeaking(false);
      notifyBreakStudyBlocked();
      return;
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setTtsNotice('متصفحك لا يدعم القراءة الصوتية التلقائية (Web Speech API).');
      return;
    }

    if (isSpeaking) {
      speechCancelledRef.current = true;
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }

    setTtsNotice('');
    window.speechSynthesis.cancel();
    speechCancelledRef.current = false;

    const chunks = splitScriptIntoSpeechChunks(responseText);
    if (chunks.length === 0) return;

    const voices = window.speechSynthesis.getVoices();
    const respLatin = (responseText.slice(0, 2000).match(/[A-Za-z]/g) || []).length;
    const respArabic = (responseText.slice(0, 2000).match(/[\u0600-\u06FF]/g) || []).length;
    const isEnglishResponse = respLatin >= 40 && respArabic <= respLatin * 0.2;
    const selectedVoice = isEnglishResponse
      ? voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en'))
      : voices.find((v) => v.lang.toLowerCase().startsWith('ar-eg')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('ar'));

    setIsSpeaking(true);

    const speakChunkAt = (index: number) => {
      if (speechCancelledRef.current || index >= chunks.length) {
        setIsSpeaking(false);
        return;
      }

      const utterance = new SpeechSynthesisUtterance(chunks[index]);
      if (selectedVoice) {
        utterance.voice = selectedVoice;
      }
      utterance.lang = isEnglishResponse ? 'en-US' : 'ar-EG';
      utterance.rate = 0.98;
      utterance.onend = () => {
        if (speechCancelledRef.current) {
          setIsSpeaking(false);
          return;
        }
        if (index + 1 < chunks.length) {
          window.setTimeout(() => {
            if (!speechCancelledRef.current) {
              speakChunkAt(index + 1);
            }
          }, 220);
        } else {
          setIsSpeaking(false);
        }
      };
      utterance.onerror = () => {
        if (speechCancelledRef.current) {
          setIsSpeaking(false);
          return;
        }
        setIsSpeaking(false);
        setTtsNotice(
          isEnglishResponse
            ? 'Unable to start English speech synthesis on this device.'
            : 'تعذر تشغيل الصوت العربي على هذا الجهاز.'
        );
      };

      window.speechSynthesis.speak(utterance);
    };

    speakChunkAt(0);
  };

  const handleSaveToLibrary = () => {
    const topicDisplay =
      selectedLessonTitle ||
      customTopic.trim() ||
      selectedBranchTitle ||
      currentSubjectDisplay;

    onSaveNote({
      subjectId: selectedSubjectId,
      branchTitle: selectedBranchTitle || 'عام',
      lessonTitle: topicDisplay,
      modeId: selectedMode,
      title: `${currentModeMeta.label}: ${topicDisplay}`,
      content: responseText,
      questions: selectedMode === 'question_bank' ? quizQuestions : undefined,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  };

  const handleSubmitQuiz = () => {
    if (quizQuestions.length === 0) return;
    let correct = 0;
    for (const q of quizQuestions) {
      if (userAnswers[q.id] === q.correctIndex) {
        correct += 1;
      }
    }
    const percent = Math.round((correct / quizQuestions.length) * 100);
    setQuizSubmitted(true);
    setLastQuizScore({
      correct,
      total: quizQuestions.length,
      percent,
    });

    onRecordQuizAttempt({
      subjectId: selectedSubjectId,
      branchTitle: selectedBranchTitle || 'عام',
      lessonTitle: selectedLessonTitle || customTopic.trim() || currentSubjectDisplay,
      totalQuestions: quizQuestions.length,
      correctAnswers: correct,
      scorePercent: percent,
    });
  };

  const filteredQuestions = useMemo(() => {
    if (difficultyFilter === 'all') return quizQuestions;
    return quizQuestions.filter((q) => q.difficulty === difficultyFilter);
  }, [quizQuestions, difficultyFilter]);

  const diffLabels: Record<'easy' | 'medium' | 'hard', string> = {
    easy: 'سهل',
    medium: 'متوسط',
    hard: 'مستويات عليا',
  };

  return (
    <div className="space-y-6">
      {/* Header + Live Active Sources Status */}
      <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            غرفة المذاكرة بالـ 9 أوضاع
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            اختر المادة والدرس ثم حدد وضع المذاكرة المناسب لاحتياجك الآن
          </p>
        </div>

        <div
          data-testid="active-sources-badge"
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-semibold shrink-0 ${
            activeSources.length > 0
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
              : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
          }`}
        >
          {activeSources.length > 0 ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          ) : (
            <BookOpenCheck className="w-4 h-4 text-slate-400 shrink-0" />
          )}
          <span>
            {activeSources.length > 0
              ? `مصادر مفعّلة للمادة (${currentSubjectDisplay}): ${activeSources.length}`
              : `لا توجد مصادر مفعّلة لمادة ${currentSubjectDisplay} بعد`}
          </span>
        </div>
      </header>

      {/* Cascading Selectors & 9 Mode Controls */}
      <form
        onSubmit={handleGenerate}
        className="interactive-card p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-6"
      >
        {/* Cascading Subject -> Branch -> Lesson */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          <div>
            <label
              htmlFor="study-subject"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
            >
              المادة الدراسية
            </label>
            <select
              id="study-subject"
              value={selectedSubjectId}
              onChange={(e) => handleSubjectChange(e.target.value as SubjectId)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {state.subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {getSubjectDisplayName(sub, languageSchoolMode)}
                </option>
              ))}
            </select>

            {selectedSubjectId === 'english' && (
              <div className="mt-2 flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(['O-Level', 'A-Level'] as EnglishTrack[]).map((track) => (
                  <button
                    key={track}
                    type="button"
                    onClick={() => onChangeEnglishTrack(track)}
                    className={`flex-1 py-1 rounded-md text-xs font-semibold transition-colors ${
                      state.englishTrack === track
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {track}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="study-branch"
                className={`block text-xs font-semibold ${
                  isBranchRequired
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                الوحدة / الفرع المستخرج
              </label>
              {isBranchRequired && (
                <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                  (مطلوب لهذا الوضع)
                </span>
              )}
            </div>
            <select
              ref={branchSelectRef}
              id="study-branch"
              value={selectedBranchTitle}
              aria-required={isBranchRequired}
              aria-invalid={Boolean(branchWarning)}
              onChange={(e) => handleBranchChange(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 transition-colors ${
                branchWarning
                  ? 'border-2 border-red-500 focus:ring-red-500'
                  : isBranchRequired
                    ? 'border-2 border-amber-500/80 ring-2 ring-amber-500/20 focus:ring-amber-500'
                    : 'border border-slate-200 dark:border-slate-800 focus:ring-indigo-500'
              }`}
            >
              <option value="">
                {availableBranches.length > 0
                  ? 'كل الفروع / اختيار حر'
                  : 'لا توجد فروع مستخرجة بعد'}
              </option>
              {availableBranches.map((b) => (
                <option key={b.id} value={b.fullPath}>
                  {b.fullPath} ({b.totalLessons})
                </option>
              ))}
            </select>
            {branchWarning ? (
              <p
                role="alert"
                className="mt-1.5 text-xs font-semibold text-red-600 dark:text-red-400 flex items-center gap-1.5"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{branchWarning}</span>
              </p>
            ) : isBranchRequired ? (
              <p className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                اختر وحدة أو فرعاً محدداً من القائمة أعلاه لتفعيل هذا الوضع.
              </p>
            ) : null}
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="study-lesson"
                className={`block text-xs font-semibold ${
                  isLessonLocked
                    ? 'text-slate-400 dark:text-slate-500'
                    : isLessonRequired
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                الدرس المستخرج
              </label>
              {isLessonLocked ? (
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  (مغلق — للوحدة كاملة)
                </span>
              ) : isLessonRequired ? (
                <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                  (مطلوب لهذا الوضع)
                </span>
              ) : null}
            </div>
            <select
              ref={lessonSelectRef}
              id="study-lesson"
              value={isLessonLocked ? '' : selectedLessonKey}
              disabled={isLessonLocked}
              aria-required={isLessonRequired}
              aria-invalid={Boolean(lessonWarning)}
              onChange={(e) => {
                const key = e.target.value;
                setSelectedLessonKey(key);
                const matched = availableLessonEntries.find(
                  (entry) => `${entry.branchId}::${entry.lesson.id}` === key
                );
                if (matched) {
                  setSelectedLessonTitle(matched.lesson.title);
                  setSelectedBranchTitle(matched.branchPath);
                  if (branchWarning) {
                    setBranchWarning('');
                  }
                  if (lessonWarning) {
                    setLessonWarning('');
                  }
                } else {
                  setSelectedLessonTitle('');
                }
              }}
              className={`w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 transition-colors disabled:opacity-55 disabled:cursor-not-allowed ${
                isLessonLocked
                  ? 'border border-slate-200 dark:border-slate-800'
                  : lessonWarning
                    ? 'border-2 border-red-500 focus:ring-red-500'
                    : isLessonRequired
                      ? 'border-2 border-amber-500/80 ring-2 ring-amber-500/20 focus:ring-amber-500'
                      : 'border border-slate-200 dark:border-slate-800 focus:ring-indigo-500'
              }`}
            >
              <option value="">
                {isLessonLocked
                  ? 'مغلق تلقائياً (الامتحان يشمل الوحدة كاملة)'
                  : availableLessonEntries.length > 0
                    ? 'اختر الدرس...'
                    : 'اختر موضوعاً مخصصاً'}
              </option>
              {availableLessonEntries.map((entry) => {
                const optionKey = `${entry.branchId}::${entry.lesson.id}`;
                return (
                  <option key={optionKey} value={optionKey}>
                    {entry.fullLabel}
                  </option>
                );
              })}
            </select>
            {isLessonLocked ? (
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                وضع «امتحان شامل» مخصص للوحدة أو الفرع بالكامل ولا يُسمح بتحديد درس منفرد.
              </p>
            ) : lessonWarning ? (
              <p
                role="alert"
                className="mt-1.5 text-xs font-semibold text-red-600 dark:text-red-400 flex items-center gap-1.5"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{lessonWarning}</span>
              </p>
            ) : isLessonRequired ? (
              <p className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                اختر درساً محدداً من القائمة أعلاه لتفعيل هذا الوضع.
              </p>
            ) : null}
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="study-custom-topic"
                className={`block text-xs font-semibold ${
                  isSpecificMode
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                اكتب الجزء المراد شرحه
              </label>
              {isSpecificMode && (
                <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                  (مطلوب لهذا الوضع)
                </span>
              )}
            </div>
            <input
              ref={specificInputRef}
              id="study-custom-topic"
              type="text"
              value={customTopic}
              aria-required={isSpecificMode}
              aria-invalid={Boolean(specificPartWarning)}
              onChange={(e) => {
                setCustomTopic(e.target.value);
                if (specificPartWarning && e.target.value.trim()) {
                  setSpecificPartWarning('');
                }
              }}
              dir={isCurrentEngStem ? 'ltr' : 'rtl'}
              placeholder={
                isCurrentEngStem
                  ? 'اكتب الجزء المراد شرحه (e.g., Discriminant / Imaginary Unit i / For Loops)'
                  : 'اكتب الجزء المراد شرحه (مثال: أنواع خبر كان / التشبيه البليغ)'
              }
              className={`w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 transition-colors ${
                specificPartWarning
                  ? 'border-2 border-red-500 focus:ring-red-500'
                  : isSpecificMode
                    ? 'border-2 border-amber-500/80 ring-2 ring-amber-500/20 focus:ring-amber-500'
                    : 'border border-slate-200 dark:border-slate-800 focus:ring-indigo-500'
              }`}
            />
            {specificPartWarning ? (
              <p
                role="alert"
                className="mt-1.5 text-xs font-semibold text-red-600 dark:text-red-400 flex items-center gap-1.5"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{specificPartWarning}</span>
              </p>
            ) : isSpecificMode ? (
              <p className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                حدّد هنا الجزء أو القاعدة المطلوب شرحها فقط للتركيز عليها من المصدر.
              </p>
            ) : null}
          </div>
        </div>

        {/* Live Smart Source Lookup Status */}
        {(sourceLookupPreview || (activeVerificationInfo && activeVerificationInfo.excludedCount > 0)) && (
          <div className="px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap items-center justify-between gap-2">
            <span
              className={
                sourceLookupPreview && sourceLookupPreview.matchedCount > 0
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : 'text-amber-600 dark:text-amber-400 font-semibold'
              }
            >
              {!sourceLookupPreview || sourceLookupPreview.matchedCount === 0
                ? hasNoVerifiedSourcePagesForLesson
                  ? 'لم يتم العثور على صفحة مطابقة لهذا الدرس في المصادر الحالية — تم استبعاد صفحات الغلاف والفهرس والصفحات غير المرتبطة.'
                  : `تم استبعاد ${activeVerificationInfo?.excludedCount || 0} مصدر غير مطابق لدرس "${
                      activeLessonTarget || selectedBranchTitle || userQuestion.trim()
                    }" — الشرح يركز على الدرس المحدد فقط`
                : sourceLookupPreview.excerptsText.includes(FULL_BOOK_SAMPLING_NOTE)
                  ? `البحث الذكي في المصادر: تم تجهيز تغطية متوازنة لجميع فصول الكتاب (${sourceLookupPreview.matchedCount} صفحات/مقتطفات)`
                  : `مصادر موثّقة ومطابقة: تم استخراج ${sourceLookupPreview.matchedCount} صفحات/مقتطفات من "${
                      activeLessonTarget || selectedBranchTitle || userQuestion.trim()
                    }"${
                      activeVerificationInfo && activeVerificationInfo.excludedCount > 0
                        ? ` (تم استبعاد ${activeVerificationInfo.excludedCount} مصدر غير مرتبط)`
                        : ''
                    }`}
            </span>
            {sourceLookupPreview && sourceLookupPreview.matchedSources.length > 0 && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {sourceLookupPreview.matchedSources
                  .map((m) =>
                    m.pages.length > 0 ? `${m.title} (${m.pages.join('، ')})` : m.title
                  )
                  .join(' · ')}
              </span>
            )}
          </div>
        )}

        {/* 9 Dedicated Mode Buttons */}
        <div>
          <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2.5">
            أوضاع المذاكرة التسعة
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {STUDY_MODES.map((mode) => {
              const active = selectedMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => {
                    setSelectedMode(mode.id);
                    if (!isLessonRequiredForMode(mode.id)) {
                      setLessonWarning('');
                    }
                    if (!isBranchRequiredForMode(mode.id)) {
                      setBranchWarning('');
                    }
                    if (isLessonLockedForMode(mode.id)) {
                      setSelectedLessonKey('');
                      setSelectedLessonTitle('');
                      setLessonWarning('');
                    }
                    if (mode.id !== 'specific') {
                      setSpecificPartWarning('');
                    }
                  }}
                  className={`px-3 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors border whitespace-nowrap ${
                    active
                      ? 'bg-indigo-600 border-indigo-500 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-indigo-500/50 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {currentModeMeta.shortDesc}
          </p>
        </div>

        {/* Prompt / Question Input */}
        <div className="space-y-3">
          <label
            htmlFor="study-user-prompt"
            className="block text-xs font-semibold text-slate-600 dark:text-slate-300"
          >
            {currentModeMeta.requiresQuestionInput
              ? 'السؤال أو الجزئية المطلوبة (مطلوب)'
              : 'توجيه إضافي للمعلم الذكي (اختياري)'}
          </label>
          <textarea
            id="study-user-prompt"
            rows={3}
            value={userQuestion}
            onChange={(e) => setUserQuestion(e.target.value)}
            placeholder={currentModeMeta.placeholder}
            className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {isCurrentEngStem
                ? 'نظام مدارس اللغات: الشرح بالعامية المصرية مع ذكر المصطلحات العلمية والرياضية بالإنجليزية والحالات الشاذة في النهاية'
                : 'الشرح بالعامية المصرية مع الحفاظ على المصطلحات الأكاديمية وذكر الحالات الشاذة والاستثناءات في النهاية'}
            </span>
            <button
              type="submit"
              disabled={isLoading || isStudyLocked}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {selectedMode === 'question_bank'
                      ? 'جاري تجهيز بنك الـ 100 سؤال...'
                      : generationStage === 'verifying'
                        ? 'جاري التحقق من مطابقة المصادر للدرس...'
                        : generationStage === 'researching'
                          ? 'جاري فحص كامل صفحات الدرس الموثّقة...'
                          : generationStage === 'part2'
                            ? 'جاري استكمال باقي محاور الدرس...'
                            : 'جاري تحضير الشرح...'}
                  </span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {selectedMode === 'question_bank'
                      ? 'توليد بنك 100 سؤال'
                      : `تشغيل وضع: ${currentModeMeta.label}`}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      {/* Error Message */}
      {errorMsg && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-600 dark:text-red-400 flex items-start gap-3"
        >
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* AI Output Area */}
      {(responseText || quizQuestions.length > 0) && (
        <section
          aria-label="نتيجة المذاكرة"
          data-reading-surface="true"
          className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5"
        >
          {/* Output Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {currentModeMeta.label} ·{' '}
                <bdi dir={isCurrentEngStem ? 'ltr' : 'rtl'}>
                  {selectedLessonTitle || selectedBranchTitle || customTopic || currentSubjectDisplay}
                </bdi>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                <bdi dir={isCurrentEngStem ? 'ltr' : 'rtl'}>{currentSubjectDisplay}</bdi>
                {selectedBranchTitle ? (
                  <>
                    {' · '}
                    <bdi dir={isCurrentEngStem ? 'ltr' : 'rtl'}>{selectedBranchTitle}</bdi>
                  </>
                ) : (
                  ''
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Spoken Script specific controls */}
              {selectedMode === 'script' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleCopyText(responseText)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                  >
                    {copiedScript ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedScript ? 'تم النسخ' : 'نسخ الاسكريبت'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSpeakScript}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                      isSpeaking
                        ? 'bg-red-600 text-white hover:bg-red-500'
                        : 'bg-emerald-600 text-white hover:bg-emerald-500'
                    }`}
                  >
                    {isSpeaking ? (
                      <>
                        <Square className="w-3.5 h-3.5" />
                        <span>إيقاف القراءة</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-4 h-4" />
                        <span>قراءة صوتية</span>
                      </>
                    )}
                  </button>
                </>
              )}

              {selectedMode !== 'script' && (
                <button
                  type="button"
                  onClick={() => handleCopyText(responseText)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                >
                  {copiedScript ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedScript ? 'تم النسخ' : 'نسخ المحتوى'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleSaveToLibrary}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-500 transition-colors whitespace-nowrap"
              >
                {savedNotice ? <Check className="w-4 h-4" /> : <BookmarkPlus className="w-4 h-4" />}
                <span>{savedNotice ? 'تم الحفظ في المكتبة' : 'حفظ في المكتبة'}</span>
              </button>

              {zoomBarHidden && (
                <button
                  type="button"
                  data-testid="zoom-bar-show"
                  onClick={() => setZoomBarHidden(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-indigo-500/50 transition-colors whitespace-nowrap"
                >
                  <Type className="w-3.5 h-3.5 shrink-0" />
                  <span>حجم القراءة ({lessonScale}%)</span>
                </button>
              )}
            </div>
          </div>

          {/* Deliberate Lesson Reading Scale Toolbar (Zero Hover Zoom) */}
          {!zoomBarHidden && (
            <div
              role="toolbar"
              aria-label="شريط التحكم في حجم خط الدرس"
              data-testid="lesson-zoom-toolbar"
              className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-slate-50/95 dark:bg-slate-950/95 border border-slate-200 dark:border-slate-800 backdrop-blur-sm transition-colors ${
                zoomBarPinned ? 'sticky top-16 z-20 shadow-md border-indigo-500/40' : ''
              }`}
            >
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <Type className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span className="font-semibold whitespace-nowrap">حجم القراءة</span>
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  {([100, 115, 130] as const).map((scale) => {
                    const active = lessonScale === scale;
                    return (
                      <button
                        key={scale}
                        type="button"
                        aria-pressed={active}
                        data-testid={`lesson-scale-${scale}`}
                        onClick={() => setLessonScale(scale)}
                        className={`px-2.5 py-1 rounded-md text-xs font-mono tabular-nums font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
                        }`}
                      >
                        {scale}%
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="zoom-bar-pin"
                  aria-pressed={zoomBarPinned}
                  onClick={() => setZoomBarPinned((prev) => !prev)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                    zoomBarPinned
                      ? 'bg-indigo-600/15 border-indigo-500/50 text-indigo-700 dark:text-indigo-300'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-500/40'
                  }`}
                >
                  {zoomBarPinned ? (
                    <PinOff className="w-3 h-3 shrink-0" />
                  ) : (
                    <Pin className="w-3 h-3 shrink-0" />
                  )}
                  <span>{zoomBarPinned ? 'إلغاء التثبيت' : 'تثبيت الشريط'}</span>
                </button>
                <button
                  type="button"
                  data-testid="zoom-bar-hide"
                  onClick={() => {
                    setZoomBarPinned(false);
                    setZoomBarHidden(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600 transition-colors whitespace-nowrap"
                >
                  <EyeOff className="w-3 h-3 shrink-0" />
                  <span>إخفاء</span>
                </button>
              </div>
            </div>
          )}

          {ttsNotice && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-600 dark:text-amber-400">
              {ttsNotice}
            </div>
          )}

          {/* Mode 2: Spoken Script structured into scannable spoken beats and short paragraphs */}
          {selectedMode === 'script' && (
            <div
              data-lesson-scale={lessonScale}
              data-testid="spoken-script-view"
              className="space-y-4 text-base leading-8 text-slate-800 dark:text-slate-200"
            >
              {responseText
                .split(/\n\s*\n/)
                .flatMap((block) => {
                  const trimmed = block.trim();
                  if (!trimmed) return [];
                  const lines = trimmed
                    .split(/\r?\n/)
                    .map((l) => l.trim())
                    .filter(Boolean);
                  if (lines.length > 1 && lines.some((l) => isScriptBeatLabel(l))) {
                    return lines;
                  }
                  return [trimmed];
                })
                .map((paragraph, idx) =>
                  isScriptBeatLabel(paragraph) ? (
                    <h4
                      key={idx}
                      data-testid="script-beat-label"
                      className="text-sm sm:text-base font-bold text-indigo-700 dark:text-indigo-400 pt-3 first:pt-0 pb-1.5 border-b border-slate-200/80 dark:border-slate-800"
                    >
                      {paragraph.trim()}
                    </h4>
                  ) : (
                    <p key={idx} className="leading-8">
                      {paragraph.trim()}
                    </p>
                  )
                )}
            </div>
          )}

          {/* Highlighted "كلمة السر" / "Secret Keyword" Card for "بالتفصيل" Mode */}
          {selectedMode === 'detailed' && currentSecretKeyword && (() => {
            const kwLatin = (currentSecretKeyword.match(/[A-Za-z]/g) || []).length;
            const kwArabic = (currentSecretKeyword.match(/[\u0600-\u06FF]/g) || []).length;
            const isEnglishKeyword = kwLatin >= 4 && kwArabic === 0;
            return (
              <div
                data-testid="secret-keyword-card"
                dir={isEnglishKeyword ? 'ltr' : 'rtl'}
                className="p-4 sm:p-5 rounded-2xl bg-amber-500/10 border border-amber-500/40 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                    <span className="w-8 h-8 rounded-xl bg-amber-500/20 flex items-center justify-center shrink-0">
                      <KeyRound className="w-4 h-4" />
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold">
                        {isEnglishKeyword ? 'Secret Keyword' : 'كلمة السر'}
                      </span>
                      {secretKeywordAutoSaved && (
                        <span
                          data-testid="secret-keyword-autosaved-badge"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                        >
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          <span>
                            {isEnglishKeyword
                              ? 'Auto-saved to Notes Library'
                              : 'اتحفظت تلقائياً في مكتبة الملخصات'}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(currentSecretKeyword);
                        setCopiedSecretKeyword(true);
                        window.setTimeout(() => setCopiedSecretKeyword(false), 2000);
                      } catch {
                        // Ignore clipboard errors gracefully
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-amber-500/30 text-slate-800 dark:text-slate-100 hover:border-amber-500/60 transition-colors whitespace-nowrap"
                  >
                    {copiedSecretKeyword ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isEnglishKeyword
                        ? copiedSecretKeyword
                          ? 'Copied'
                          : 'Copy Hook'
                        : copiedSecretKeyword
                          ? 'تم النسخ'
                          : 'نسخ كلمة السر'}
                    </span>
                  </button>
                </div>

                <p
                  dir="auto"
                  data-lesson-scale={lessonScale}
                  className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-relaxed"
                >
                  {currentSecretKeyword}
                </p>
              </div>
            );
          })()}

          {/* Clear notice when uploaded sources have no verified page covering this lesson */}
          {hasNoVerifiedSourcePagesForLesson && (
            <div
              data-testid="no-matching-source-page-notice"
              className="mb-4 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs sm:text-sm font-semibold text-amber-800 dark:text-amber-300 leading-relaxed"
            >
              لم يتم العثور على صفحة مطابقة لهذا الدرس في المصادر الحالية — تم استبعاد صفحات الغلاف والفهرس والصفحات غير المرتبطة.
            </div>
          )}

          {/* Modes 1, 3, 4, 5, 6, 8, 9: Rich Markdown + KaTeX */}
          {selectedMode !== 'script' && selectedMode !== 'question_bank' && (
            <MarkdownRenderer
              content={responseText}
              sources={previewSources}
              subjectId={responseSubject?.id ?? selectedSubjectId}
              subjectNameAr={responseSubject?.nameAr ?? currentSubjectDisplay}
              fontScale={lessonScale}
              allowedSourcePages={strictAllowedSourcePages}
              strictPageAllowlist={strictPageAllowlistActive}
            />
          )}

          {/* Mode 7: 100-Question Bank (Interactive Quiz Mode + Readable Answer Key) */}
          {selectedMode === 'question_bank' && quizQuestions.length > 0 && (
            <div className="space-y-5">
              {/* Mode & Difficulty Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setQuizView('interactive')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      quizView === 'interactive'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    وضع الاختبار التفاعلي ({quizQuestions.length} سؤال)
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuizView('answer_key')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      quizView === 'answer_key'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    نموذج الإجابة المقروء
                  </button>
                </div>

                {quizView === 'interactive' && (
                  <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                    {(['all', 'easy', 'medium', 'hard'] as const).map((level) => (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setDifficultyFilter(level)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                          difficultyFilter === level
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {level === 'all' ? 'الكل' : diffLabels[level]}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {quizView === 'answer_key' ? (
                <MarkdownRenderer
                  content={responseText}
                  sources={state.sources}
                  subjectId={responseSubject?.id ?? selectedSubjectId}
                  subjectNameAr={responseSubject?.nameAr ?? currentSubjectDisplay}
                  fontScale={lessonScale}
                />
              ) : (
                <div className="space-y-4">
                  {/* Quiz Score Banner */}
                  {quizSubmitted && lastQuizScore && (
                    <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <CheckCircle2 className="w-6 h-6 text-emerald-500" />
                        <div>
                          <div className="text-sm font-bold text-slate-900 dark:text-white">
                            نتيجتك: {lastQuizScore.correct} من {lastQuizScore.total} ({lastQuizScore.percent}%)
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-300">
                            تم تسجيل الدرجة تلقائياً في مؤشرات لوحة التحكم الرئيسية.
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setQuizSubmitted(false);
                          setUserAnswers({});
                          setLastQuizScore(null);
                        }}
                        className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-800"
                      >
                        إعادة المحاولة
                      </button>
                    </div>
                  )}

                  {/* Interactive Question List */}
                  <div className="space-y-4">
                    {filteredQuestions.map((q) => {
                      const chosen = userAnswers[q.id];
                      return (
                        <div
                          key={q.id}
                          className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-mono tabular-nums font-semibold">
                              سؤال {q.id}
                            </span>
                            <span>المستوى: {diffLabels[q.difficulty]}</span>
                          </div>

                          <p className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white leading-relaxed">
                            {q.question}
                          </p>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {q.options.map((opt, optIdx) => {
                              const isSelected = chosen === optIdx;
                              const isCorrect = q.correctIndex === optIdx;

                              let btnStyle =
                                'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-indigo-500/50';
                              if (quizSubmitted) {
                                if (isCorrect) {
                                  btnStyle =
                                    'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300';
                                } else if (isSelected && !isCorrect) {
                                  btnStyle =
                                    'bg-red-500/15 border-red-500 text-red-700 dark:text-red-300';
                                }
                              } else if (isSelected) {
                                btnStyle =
                                  'bg-indigo-600 border-indigo-500 text-white';
                              }

                              return (
                                <button
                                  key={optIdx}
                                  type="button"
                                  disabled={quizSubmitted}
                                  onClick={() =>
                                    setUserAnswers((prev) => ({
                                      ...prev,
                                      [q.id]: optIdx,
                                    }))
                                  }
                                  className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm text-right transition-colors ${btnStyle}`}
                                >
                                  <span>{opt}</span>
                                  {quizSubmitted && isCorrect && (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                                  )}
                                  {quizSubmitted && isSelected && !isCorrect && (
                                    <XCircle className="w-4 h-4 text-red-500 shrink-0" />
                                  )}
                                </button>
                              );
                            })}
                          </div>

                          {quizSubmitted && q.explanation && (
                            <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-300">
                              <strong className="text-slate-900 dark:text-white">التفسير: </strong>
                              {q.explanation}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {!quizSubmitted && (
                    <div className="sticky bottom-4 flex justify-end">
                      <button
                        type="button"
                        onClick={handleSubmitQuiz}
                        className="px-6 py-3 rounded-xl text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-500 shadow-lg transition-colors"
                      >
                        تصحيح الاختبار وتسجيل الدرجة ({Object.keys(userAnswers).length}/{quizQuestions.length} مجاب)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Initial Empty State before generating */}
      {!isLoading && !responseText && quizQuestions.length === 0 && !errorMsg && (
        <div className="interactive-card p-8 rounded-2xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-800 text-center space-y-2">
          <BookOpenCheck className="w-9 h-9 text-indigo-500 mx-auto" />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            غرفة المذاكرة جاهزة لبدء جلستك
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
            اختر المادة والدرس، ثم اضغط على أي وضع من الأوضاع التسعة واضغط تشغيل لتبدأ المذاكرة التفاعلية بالعامية المصرية.
          </p>
        </div>
      )}
    </div>
  );
};
