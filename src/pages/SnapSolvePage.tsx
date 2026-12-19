import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  FileText,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AppState, PageId, SubjectId } from '../types/study';
import { getSubjectDisplayName, isStrictArabicSubject } from '../utils/studyLogic';
import {
  extractSnapSolveImagesWithGemini,
  formatExtractedQuestionsForOpenRouter,
  researchCurriculumSourcesWithGemini,
  solveHomeworkMultimodal,
} from '../utils/aiClient';
import {
  SINGLE_QUESTION_CONFLICT_WARNING,
  SNAP_QUESTION_SCOPE_META,
  SNAP_SOLVE_MODE_META,
  SNAP_SOLVE_MODE_ORDER,
  canSubmitSnapSolve,
  detectSnapFileKind,
  formatSnapFileSize,
  hasSingleQuestionConflict,
  normalizeQuestionImageFile,
  stripMarkdownForSpeech,
  type ExtractedSnapQuestionsResult,
  type SnapDocumentKind,
  type SnapQuestionScope,
  type SnapSolveMessage,
  type SnapSolveMode,
  type UploadedSnapDocument,
  type UploadedSnapImage,
} from '../utils/snapSolveLogic';
import { extractSnapDocumentFile } from '../utils/snapDocumentExtractor';
import { recordUserEvent } from '../utils/eventTracker';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { STUDY_PAUSED_EVENT, usePomodoro } from '../context/PomodoroContext';

interface SnapSolvePageProps {
  state: AppState;
  onNavigate?: (page: PageId) => void;
  studentName?: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function getSpeechSynthesisApi(): SpeechSynthesis | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  return window.speechSynthesis;
}

export const SnapSolvePage: React.FC<SnapSolvePageProps> = ({
  state,
  onNavigate,
  studentName,
}) => {
  const languageSchoolMode = state.settings.languageSchoolMode ?? true;

  const [selectedSubjectId, setSelectedSubjectId] = useState<SubjectId>(
    state.subjects[3]?.id || state.subjects[0]?.id || 'math'
  );
  const [solveMode, setSolveMode] = useState<SnapSolveMode>('steps');
  const [questionScope, setQuestionScope] = useState<SnapQuestionScope>('single');
  const [settingsCollapsed, setSettingsCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('meridian_snapsolve_settings_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(
        'meridian_snapsolve_settings_collapsed',
        String(settingsCollapsed)
      );
    } catch {
      // Ignore storage write failures in private mode
    }
  }, [settingsCollapsed]);

  const [uploadedImages, setUploadedImages] = useState<UploadedSnapImage[]>([]);
  const [uploadedDocument, setUploadedDocument] = useState<UploadedSnapDocument | null>(null);
  const [detectedQuestionCount, setDetectedQuestionCount] = useState<number | null>(null);
  const [cachedExtraction, setCachedExtraction] = useState<{
    signature: string;
    result: ExtractedSnapQuestionsResult;
  } | null>(null);
  const [questionText, setQuestionText] = useState<string>('');
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isProcessingImage, setIsProcessingImage] = useState<boolean>(false);
  const [processingLabel, setProcessingLabel] = useState<string>('');

  const [conversation, setConversation] = useState<SnapSolveMessage[]>([]);
  const [followUpDraft, setFollowUpDraft] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadingStage, setLoadingStage] = useState<'idle' | 'extracting' | 'researching' | 'solving'>('idle');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [statusNotice, setStatusNotice] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [listeningTarget, setListeningTarget] = useState<'main' | 'followup' | null>(null);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const boardEndRef = useRef<HTMLDivElement | null>(null);
  const solveSessionRef = useRef<number>(0);
  const { isStudyLocked, notifyBreakStudyBlocked } = usePomodoro();

  const selectedSubject = useMemo(
    () =>
      state.subjects.find((s) => s.id === selectedSubjectId) ||
      state.subjects[0] ||
      null,
    [state.subjects, selectedSubjectId]
  );

  const selectedSubjectName = selectedSubject
    ? getSubjectDisplayName(selectedSubject, languageSchoolMode)
    : 'المادة الدراسية';

  const isStrictArabic = useMemo(
    () =>
      Boolean(
        selectedSubject &&
          isStrictArabicSubject(
            selectedSubjectName,
            selectedSubject.id,
            selectedSubject.isStrictArabic
          )
      ),
    [selectedSubject, selectedSubjectName]
  );

  const subjectActiveSources = useMemo(
    () => state.sources.filter((s) => s.subjectId === selectedSubjectId && s.active),
    [state.sources, selectedSubjectId]
  );

  const latestModelMessage = useMemo(() => {
    for (let i = conversation.length - 1; i >= 0; i -= 1) {
      if (conversation[i].role === 'model' && conversation[i].content.trim()) {
        return conversation[i];
      }
    }
    return null;
  }, [conversation]);

  const stopSpeech = useCallback(() => {
    const synth = getSpeechSynthesisApi();
    if (synth) {
      try {
        synth.cancel();
      } catch {
        // Ignore browser cancel quirk
      }
    }
    setIsSpeaking(false);
  }, []);

  const stopVoiceInput = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    setListeningTarget(null);
  }, []);

  useEffect(() => {
    return () => {
      stopSpeech();
      stopVoiceInput();
    };
  }, [stopSpeech, stopVoiceInput]);

  useEffect(() => {
    const handleStudyPaused = () => {
      solveSessionRef.current += 1;
      setIsLoading(false);
      setLoadingStage('idle');
      stopSpeech();
      stopVoiceInput();
    };
    window.addEventListener(STUDY_PAUSED_EVENT, handleStudyPaused);
    return () => window.removeEventListener(STUDY_PAUSED_EVENT, handleStudyPaused);
  }, [stopSpeech, stopVoiceInput]);

  useEffect(() => {
    if (isStudyLocked) {
      solveSessionRef.current += 1;
      setIsLoading(false);
      setLoadingStage('idle');
      stopSpeech();
      stopVoiceInput();
    }
  }, [isStudyLocked, stopSpeech, stopVoiceInput]);

  useEffect(() => {
    if (conversation.length > 0) {
      boardEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [conversation.length, isLoading]);

  const effectiveImageUrls = useMemo(() => {
    if (
      uploadedDocument?.isScannedPdf &&
      Array.isArray(uploadedDocument.renderedImageDataUrls) &&
      uploadedDocument.renderedImageDataUrls.length > 0
    ) {
      return uploadedDocument.renderedImageDataUrls;
    }
    return uploadedImages.map((img) => img.dataUrl);
  }, [uploadedDocument, uploadedImages]);

  const imagesSignature = useMemo(
    () => effectiveImageUrls.join('||'),
    [effectiveImageUrls]
  );

  const isSingleQuestionConflict = useMemo(
    () =>
      hasSingleQuestionConflict({
        questionScope,
        imageCount: effectiveImageUrls.length,
        detectedQuestionCount,
      }),
    [questionScope, effectiveImageUrls.length, detectedQuestionCount]
  );

  const processImageBlobs = useCallback(
    async (
      blobs: Array<{ blob: Blob; label?: string }>,
      options: { append?: boolean } = {}
    ) => {
      if (blobs.length === 0) return;
      setErrorMsg('');
      setStatusNotice('');
      setProcessingLabel('جاري تجهيز الصور...');
      setIsProcessingImage(true);
      try {
        const capped = blobs.slice(0, 8);
        const processed: UploadedSnapImage[] = [];
        for (let i = 0; i < capped.length; i += 1) {
          const item = capped[i];
          const normalizedUrl = await normalizeQuestionImageFile(item.blob);
          processed.push({
            id: `snap_img_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
            dataUrl: normalizedUrl,
            label: item.label || `صورة ${i + 1}`,
          });
        }

        setUploadedDocument(null);
        setDetectedQuestionCount(null);
        setCachedExtraction(null);

        setUploadedImages((prev) => {
          const shouldAppend = options.append ?? questionScope === 'multi';
          const next = shouldAppend ? [...prev, ...processed].slice(0, 8) : processed;
          if (questionScope === 'single' && next.length > 1) {
            setStatusNotice('');
          } else {
            setStatusNotice(
              next.length === 1
                ? 'تم تجهيز صورة المسألة بنجاح! تقدر تبدأ الحل دلوقتي.'
                : `تم تجهيز ${next.length} صور بنجاح! تقدر تبدأ الحل دلوقتي.`
            );
          }
          return next;
        });
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'تعذر قراءة الصورة. جرّب صورة أخرى.'
        );
      } finally {
        setIsProcessingImage(false);
        setProcessingLabel('');
      }
    },
    [questionScope]
  );

  const processDocumentFile = useCallback(
    async (file: File) => {
      setErrorMsg('');
      setStatusNotice('');
      setProcessingLabel('جاري قراءة الملف واستخراج محتواه...');
      setIsProcessingImage(true);
      try {
        const extractedDoc = await extractSnapDocumentFile(file, (label) => {
          setProcessingLabel(label);
        });
        setUploadedImages([]);
        setUploadedDocument(extractedDoc);
        setDetectedQuestionCount(null);
        setCachedExtraction(null);

        if (extractedDoc.isScannedPdf) {
          const pagesCount = extractedDoc.renderedImageDataUrls?.length || extractedDoc.pageCount || 1;
          if (questionScope === 'single' && pagesCount > 1) {
            setStatusNotice('');
          } else {
            setStatusNotice(
              `تم تجهيز ${pagesCount} ${pagesCount === 1 ? 'صفحة مصوّرة' : 'صفحات مصوّرة'} من ملف PDF للتحليل والحل!`
            );
          }
        } else {
          setStatusNotice(
            extractedDoc.kind === 'pdf' && extractedDoc.pageCount
              ? `تم استخراج نص الملف بنجاح (${extractedDoc.pageCount} ${extractedDoc.pageCount === 1 ? 'صفحة' : 'صفحات'})! تقدر تبدأ الحل دلوقتي.`
              : 'تم استخراج نص الملف بنجاح! تقدر تبدأ الحل دلوقتي.'
          );
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'تعذر قراءة الملف المختار. تأكد من سلامة الملف وحاول مرة أخرى.'
        );
      } finally {
        setIsProcessingImage(false);
        setProcessingLabel('');
      }
    },
    [questionScope]
  );

  const processSelectedFiles = useCallback(
    (
      rawFiles: File[],
      fallbackLabel: string,
      appendOverride?: boolean
    ) => {
      if (rawFiles.length === 0) return;

      const imageFiles: File[] = [];
      const docFiles: File[] = [];
      const unsupportedFiles: File[] = [];

      for (const file of rawFiles) {
        const kind = detectSnapFileKind(file.name, file.type);
        if (kind === 'image') {
          imageFiles.push(file);
        } else if (kind === 'pdf' || kind === 'docx' || kind === 'txt') {
          docFiles.push(file);
        } else {
          unsupportedFiles.push(file);
        }
      }

      if (docFiles.length > 0) {
        void processDocumentFile(docFiles[0]);
        return;
      }

      if (imageFiles.length > 0) {
        void processImageBlobs(
          imageFiles.map((file, idx) => ({
            blob: file,
            label: file.name || `${fallbackLabel} ${idx + 1}`,
          })),
          {
            append:
              appendOverride !== undefined
                ? appendOverride
                : questionScope === 'multi' && uploadedImages.length > 0,
          }
        );
        return;
      }

      const firstUnsupported = unsupportedFiles[0];
      if (firstUnsupported?.name?.toLowerCase().endsWith('.doc')) {
        setErrorMsg(
          'صيغة Word القديمة (.doc) غير مدعومة مباشرة. يرجى حفظ الملف بصيغة (.docx) أو PDF ثم إعادة رفعه.'
        );
      } else {
        setErrorMsg(
          'صيغة الملف غير مدعومة. الصيغ المدعومة هي الصور (PNG, JPG, WebP) وملفات PDF و Word (.docx) و TXT.'
        );
      }
    },
    [processDocumentFile, processImageBlobs, questionScope, uploadedImages.length]
  );

  const handlePasteEvent = useCallback(
    (clipboardData: DataTransfer | null) => {
      if (!clipboardData) return false;
      const items = Array.from(clipboardData.items || []);
      const imageItems = items.filter((item) => item.type.startsWith('image/'));
      if (imageItems.length > 0) {
        const blobs: Array<{ blob: Blob; label?: string }> = [];
        for (let i = 0; i < imageItems.length; i += 1) {
          const file = imageItems[i].getAsFile();
          if (file) {
            blobs.push({
              blob: file,
              label: file.name || `لقطة من الحافظة ${i + 1}`,
            });
          }
        }
        if (blobs.length > 0) {
          void processImageBlobs(blobs, {
            append: questionScope === 'multi',
          });
          return true;
        }
      }
      const files = Array.from(clipboardData.files || []).filter(
        (f) => detectSnapFileKind(f.name, f.type) !== 'unsupported'
      );
      if (files.length > 0) {
        processSelectedFiles(files, 'لقطة من الحافظة', questionScope === 'multi');
        return true;
      }
      return false;
    },
    [processImageBlobs, processSelectedFiles, questionScope]
  );

  // Global Ctrl+V paste support anywhere on this page
  useEffect(() => {
    const onWindowPaste = (e: ClipboardEvent) => {
      const handled = handlePasteEvent(e.clipboardData);
      if (handled) {
        e.preventDefault();
      }
    };
    window.addEventListener('paste', onWindowPaste);
    return () => {
      window.removeEventListener('paste', onWindowPaste);
    };
  }, [handlePasteEvent]);

  const handleFileChange = (
    e: React.ChangeEvent<HTMLInputElement>,
    fallbackLabel: string,
    appendOverride?: boolean
  ) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      processSelectedFiles(files, fallbackLabel, appendOverride);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      processSelectedFiles(files, 'ملف مرفق');
      return;
    }
    setErrorMsg(
      'يرجى إفلات صورة أو ملف صالح (PNG, JPG, WebP, PDF, DOCX, TXT).'
    );
  };

  const handleRemoveImage = (imageId: string) => {
    setUploadedImages((prev) => prev.filter((img) => img.id !== imageId));
    setDetectedQuestionCount(null);
    setCachedExtraction(null);
    setStatusNotice('');
  };

  const handleClearAttachments = () => {
    setUploadedImages([]);
    setUploadedDocument(null);
    setDetectedQuestionCount(null);
    setCachedExtraction(null);
    setStatusNotice('');
  };

  const handleToggleVoice = (target: 'main' | 'followup') => {
    if (isStudyLocked) {
      notifyBreakStudyBlocked();
      return;
    }
    if (listeningTarget === target) {
      stopVoiceInput();
      return;
    }
    stopVoiceInput();
    setErrorMsg('');

    const Recognition = getSpeechRecognitionCtor();
    if (!Recognition) {
      setErrorMsg(
        'المتصفح الحالي لا يدعم الإدخال الصوتي المباشر؛ يمكنك استخدام Chrome أو Edge أو كتابة سؤالك نصياً.'
      );
      return;
    }

    try {
      const recognition = new Recognition();
      recognition.lang = 'ar-EG';
      recognition.interimResults = false;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        const chunks: string[] = [];
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const item = event.results[i];
          if (item && item[0] && item[0].transcript) {
            chunks.push(item[0].transcript.trim());
          }
        }
        const spoken = chunks.join(' ').trim();
        if (!spoken) return;
        if (target === 'main') {
          setQuestionText((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
        } else {
          setFollowUpDraft((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
        }
      };

      recognition.onerror = (event: { error?: string }) => {
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          setErrorMsg('تم رفض إذن الميكروفون. اسمح للمتصفح بالوصول للمايك وحاول مرة أخرى.');
        } else if (event?.error && event.error !== 'no-speech' && event.error !== 'aborted') {
          setErrorMsg('تعذر التقاط الصوت بوضوح. حاول مرة أخرى أو اكتب سؤالك.');
        }
        setListeningTarget(null);
        recognitionRef.current = null;
      };

      recognition.onend = () => {
        setListeningTarget(null);
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      setListeningTarget(target);
      recognition.start();
    } catch {
      setListeningTarget(null);
      recognitionRef.current = null;
      setErrorMsg('تعذر تشغيل الميكروفون في هذا المتصفح.');
    }
  };

  const handleToggleSpeech = () => {
    if (isStudyLocked) {
      stopSpeech();
      notifyBreakStudyBlocked();
      return;
    }
    if (isSpeaking) {
      stopSpeech();
      return;
    }
    if (!latestModelMessage) return;

    const synth = getSpeechSynthesisApi();
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
      setErrorMsg('ميزة قراءة الشرح بالصوت غير مدعومة في هذا المتصفح.');
      return;
    }

    const spokenText = stripMarkdownForSpeech(latestModelMessage.content);
    if (!spokenText) return;

    setErrorMsg('');
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.lang = 'ar-EG';
    utterance.rate = 0.98;
    const voices = synth.getVoices ? synth.getVoices() : [];
    const preferredVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith('ar-eg')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('ar'));
    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }

    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);

    setIsSpeaking(true);
    synth.speak(utterance);
  };

  const runSolveTurn = async (
    historyToSend: SnapSolveMessage[],
    resolvedQuestionCount?: number,
    activeSessionId?: number
  ) => {
    if (isStudyLocked) {
      notifyBreakStudyBlocked();
      return;
    }
    const sessionId = activeSessionId ?? solveSessionRef.current + 1;
    solveSessionRef.current = sessionId;
    stopSpeech();
    setErrorMsg('');
    setIsLoading(true);
    try {
      let researchBrief = '';
      if (subjectActiveSources.length > 0) {
        setLoadingStage('researching');
        const queryForResearch = historyToSend
          .filter((m) => m.role === 'user')
          .map((m) => [m.content.trim(), m.extractedContext?.trim() || ''].filter(Boolean).join('\n'))
          .filter(Boolean)
          .join('\n\n');
        const researchResult = await researchCurriculumSourcesWithGemini({
          subject: selectedSubjectName,
          queryOrExtractedQuestions: queryForResearch,
          activeSources: subjectActiveSources,
          mode: solveMode,
        });
        if (solveSessionRef.current !== sessionId) {
          return;
        }
        researchBrief = researchResult.researchBrief;
      }

      setLoadingStage('solving');
      const result = await solveHomeworkMultimodal({
        settings: state.settings,
        subjectId: selectedSubjectId,
        subjectNameAr: selectedSubjectName,
        languageSchoolMode,
        solveMode,
        questionScope,
        detectedQuestionCount: resolvedQuestionCount ?? detectedQuestionCount ?? undefined,
        activeSources: subjectActiveSources,
        messages: historyToSend,
        researchBrief: researchBrief || undefined,
        studentName,
        isStrictArabicFlag: selectedSubject?.isStrictArabic,
      });

      if (solveSessionRef.current !== sessionId) {
        return;
      }

      const modelMsg: SnapSolveMessage = {
        id: `snap_m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'model',
        content: result.text,
        solveMode,
        questionScope,
        isIncomplete: result.isIncomplete,
        missingQuestionNumbers: result.missingQuestionNumbers,
        createdAt: new Date().toISOString(),
      };
      setConversation([...historyToSend, modelMsg]);

      recordUserEvent({
        type: 'ai_action',
        label: `حل مسألة (${selectedSubjectName})`,
        detail: `${SNAP_SOLVE_MODE_META[solveMode].label} · ${SNAP_QUESTION_SCOPE_META[questionScope].label}`,
        page: 'snap-solve',
      });
    } catch (err) {
      if (solveSessionRef.current !== sessionId) {
        return;
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'حدث خطأ أثناء تحليل المسألة. تأكد من الاتصال وحاول مرة أخرى.'
      );
    } finally {
      if (solveSessionRef.current === sessionId) {
        setIsLoading(false);
        setLoadingStage('idle');
      }
    }
  };

  const handleSolve = async (e?: React.FormEvent) => {
    e?.preventDefault();

    if (isStudyLocked) {
      notifyBreakStudyBlocked();
      setErrorMsg(
        'المذاكرة وحل المسائل متوقفة مؤقتاً أثناء وقت الراحة (بومودورو). استرخِ قليلاً أو أنهِ الاستراحة للمتابعة.'
      );
      return;
    }

    if (isLoading || isProcessingImage) {
      return;
    }

    if (isSingleQuestionConflict) {
      setErrorMsg(SINGLE_QUESTION_CONFLICT_WARNING);
      return;
    }

    const hasInput =
      uploadedImages.length > 0 ||
      Boolean(uploadedDocument) ||
      questionText.trim().length > 0;

    if (!hasInput) {
      setErrorMsg(
        'من فضلك أرفق صورة أو ملف أسئلة (PDF / Word / TXT) أو اكتب سؤالك أولاً.'
      );
      return;
    }

    // Immediately show loading feedback & clear any previous error before any async work
    const activeSessionId = solveSessionRef.current + 1;
    solveSessionRef.current = activeSessionId;
    setIsLoading(true);
    setErrorMsg('');
    setStatusNotice('');
    setLoadingStage(effectiveImageUrls.length > 0 ? 'extracting' : 'solving');
    stopSpeech();

    try {
      const imageUrls = uploadedImages.map((img) => img.dataUrl);
      let extractedContext = '';
      let resolvedQuestionCount: number | undefined = detectedQuestionCount ?? undefined;

      // Step A: Image extraction & question counting via Gemini Direct (for uploaded images OR scanned PDF pages)
      if (effectiveImageUrls.length > 0) {
        let extraction: ExtractedSnapQuestionsResult;
        if (cachedExtraction && cachedExtraction.signature === imagesSignature) {
          extraction = cachedExtraction.result;
        } else {
          extraction = await extractSnapSolveImagesWithGemini({
            images: effectiveImageUrls,
            subjectNameAr: selectedSubjectName,
            strictArabic: isStrictArabic,
          });
          if (solveSessionRef.current !== activeSessionId) {
            return;
          }
          setCachedExtraction({ signature: imagesSignature, result: extraction });
        }

        setDetectedQuestionCount(extraction.questionCount);
        resolvedQuestionCount = extraction.questionCount;

        // Halt BEFORE calling solver if single-question mode detects > 1 question, and surface warning visibly
        if (questionScope === 'single' && extraction.questionCount > 1) {
          setErrorMsg(SINGLE_QUESTION_CONFLICT_WARNING);
          return;
        }

        extractedContext = formatExtractedQuestionsForOpenRouter(extraction);
      } else if (uploadedDocument && uploadedDocument.extractedText.trim()) {
        // Text-based PDF / DOCX / TXT: feed extracted text directly into Step B
        extractedContext = uploadedDocument.extractedText.trim();
      }

      const cleanQuestion = questionText.trim();
      const isDocumentSubmission = Boolean(uploadedDocument);
      const defaultUserPrompt = isDocumentSubmission
        ? solveMode === 'fast'
          ? questionScope === 'multi'
            ? 'تحقق بصمت من جميع الاختيارات والترتيب الزمني وفق منهج وزارة التربية والتعليم، ثم أعطني الإجابات النهائية المختصرة فقط مع تعليل موجز لجميع الأسئلة الموجودة في الملف المرفق'
            : 'تحقق بصمت من جميع الاختيارات والترتيب الزمني وفق منهج وزارة التربية والتعليم، ثم أعطني الإجابة النهائية المختصرة مباشرة مع تعليل موجز للسؤال الموجود في الملف المرفق'
          : solveMode === 'model_answer'
            ? questionScope === 'multi'
              ? 'اكتب إجابة نموذجية كاملة وشاملة بجميع القوانين والتفاصيل لكل الأسئلة الموجودة في الملف المرفق'
              : 'اكتب إجابة نموذجية كاملة وشاملة بجميع القوانين والتفاصيل للسؤال الموجود في الملف المرفق'
            : questionScope === 'multi'
              ? 'حل جميع الأسئلة الموجودة في الملف المرفق خطوة بخطوة بشكل واضح ومرتب'
              : 'حل المسألة الموجودة في الملف المرفق خطوة بخطوة حتى الوصول للنتيجة النهائية'
        : solveMode === 'fast'
          ? questionScope === 'multi'
            ? 'تحقق بصمت من جميع الاختيارات والترتيب الزمني وفق منهج وزارة التربية والتعليم، ثم أعطني الإجابات النهائية المختصرة فقط مع تعليل موجز لكل الأسئلة اللي في الصور'
            : 'تحقق بصمت من جميع الاختيارات والترتيب الزمني وفق منهج وزارة التربية والتعليم، ثم أعطني الإجابة النهائية المختصرة مباشرة مع تعليل موجز للمسألة اللي في الصورة'
          : solveMode === 'model_answer'
            ? questionScope === 'multi'
              ? 'اكتب إجابة نموذجية كاملة وشاملة بجميع القوانين والتفاصيل لكل الأسئلة اللي في الصور'
              : 'اكتب إجابة نموذجية كاملة وشاملة بجميع القوانين والتفاصيل للمسألة اللي في الصورة'
            : questionScope === 'multi'
              ? 'حل جميع الأسئلة اللي في الصور خطوة بخطوة بشكل واضح ومرتب'
              : 'حل المسألة اللي في الصورة خطوة بخطوة حتى الوصول للنتيجة النهائية';

      const userMsg: SnapSolveMessage = {
        id: `snap_u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        content: cleanQuestion || defaultUserPrompt,
        ...(uploadedImages.length > 0
          ? {
              imageDataUrl: uploadedImages[0].dataUrl,
              imageLabel: uploadedImages[0].label || 'صورة المسألة',
              imageDataUrls: imageUrls,
              imageLabels: uploadedImages.map((img) => img.label),
            }
          : {}),
        ...(uploadedDocument
          ? {
              attachmentSummary: {
                fileName: uploadedDocument.fileName,
                kind: uploadedDocument.kind,
                fileSizeBytes: uploadedDocument.fileSizeBytes,
                pageCount: uploadedDocument.pageCount,
                isScannedPdf: uploadedDocument.isScannedPdf,
              },
            }
          : {}),
        ...(extractedContext ? { extractedContext } : {}),
        questionScope,
        createdAt: new Date().toISOString(),
      };

      if (solveSessionRef.current !== activeSessionId) {
        return;
      }

      const nextHistory = [userMsg];
      setConversation(nextHistory);

      // Stage 1: Gemini 3.5 Flash-Lite scans ALL active curriculum sources (YouTube transcripts, OCRed books, files)
      let researchBrief = '';
      if (subjectActiveSources.length > 0) {
        setLoadingStage('researching');
        const researchQuery = [cleanQuestion, extractedContext].filter(Boolean).join('\n\n');
        const researchResult = await researchCurriculumSourcesWithGemini({
          subject: selectedSubjectName,
          queryOrExtractedQuestions: researchQuery,
          activeSources: subjectActiveSources,
          mode: solveMode,
        });
        if (solveSessionRef.current !== activeSessionId) {
          return;
        }
        researchBrief = researchResult.researchBrief;
      }

      setLoadingStage('solving');

      // Stage 2: OpenRouter generates the final explanation strictly grounded in Gemini's verified researchBrief
      const result = await solveHomeworkMultimodal({
        settings: state.settings,
        subjectId: selectedSubjectId,
        subjectNameAr: selectedSubjectName,
        languageSchoolMode,
        solveMode,
        questionScope,
        detectedQuestionCount: resolvedQuestionCount ?? detectedQuestionCount ?? undefined,
        activeSources: subjectActiveSources,
        messages: nextHistory,
        researchBrief: researchBrief || undefined,
        studentName,
        isStrictArabicFlag: selectedSubject?.isStrictArabic,
      });

      if (solveSessionRef.current !== activeSessionId) {
        return;
      }

      const modelMsg: SnapSolveMessage = {
        id: `snap_m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'model',
        content: result.text,
        solveMode,
        questionScope,
        isIncomplete: result.isIncomplete,
        missingQuestionNumbers: result.missingQuestionNumbers,
        createdAt: new Date().toISOString(),
      };
      setConversation([...nextHistory, modelMsg]);

      recordUserEvent({
        type: 'ai_action',
        label: `حل مسألة (${selectedSubjectName})`,
        detail: `${SNAP_SOLVE_MODE_META[solveMode].label} · ${SNAP_QUESTION_SCOPE_META[questionScope].label}`,
        page: 'snap-solve',
      });
    } catch (err: unknown) {
      if (solveSessionRef.current !== activeSessionId) {
        return;
      }
      const message =
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : 'حدث خطأ أثناء إرسال المسألة، حاول مرة أخرى.';
      setErrorMsg(message);
    } finally {
      if (solveSessionRef.current === activeSessionId) {
        setIsLoading(false);
        setLoadingStage('idle');
      }
    }
  };

  const handleSendFollowUp = async (presetText?: string) => {
    if (isStudyLocked) {
      notifyBreakStudyBlocked();
      setErrorMsg(
        'المذاكرة وحل المسائل متوقفة مؤقتاً أثناء وقت الراحة (بومودورو). استرخِ قليلاً أو أنهِ الاستراحة للمتابعة.'
      );
      return;
    }
    const clean = (presetText ?? followUpDraft).trim();
    if (!clean || isLoading || conversation.length === 0) return;

    if (presetText === undefined) {
      setFollowUpDraft('');
    }
    const followUpMsg: SnapSolveMessage = {
      id: `snap_u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      content: clean,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...conversation, followUpMsg];
    setConversation(nextHistory);
    await runSolveTurn(nextHistory);
  };

  const handleResetAll = () => {
    if (isLoading) return;
    stopSpeech();
    stopVoiceInput();
    setUploadedImages([]);
    setUploadedDocument(null);
    setDetectedQuestionCount(null);
    setCachedExtraction(null);
    setQuestionText('');
    setConversation([]);
    setFollowUpDraft('');
    setErrorMsg('');
    setStatusNotice('');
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

  const quickFollowUps =
    solveMode === 'fast'
      ? ['اشرحلي خطوات الحل بالتفصيل', 'ليه اخترنا الإجابة دي؟', 'اديني مثال شبهها']
      : solveMode === 'model_answer'
        ? ['لخصلي الإجابة النموذجية في نقاط سريعة', 'إيه الأخطاء الشائعة في السؤال ده؟', 'اديني سؤال امتحان شبهه']
        : ['ليه عملنا الخطوة دي؟', 'اتأكدلي من الناتج بطريقة تانية', 'اديني مثال شبهها'];

  const hasAnySubmittableInput =
    uploadedImages.length > 0 ||
    Boolean(uploadedDocument) ||
    questionText.trim().length > 0;

  // Keep button clickable when Pomodoro break lock is active so clicking surfaces the in-app break warning instead of failing silently
  const canSubmit =
    !isLoading &&
    !isProcessingImage &&
    !isSingleQuestionConflict &&
    (hasAnySubmittableInput ||
      canSubmitSnapSolve({
        images: uploadedImages.map((img) => img.dataUrl),
        document: uploadedDocument,
        questionText,
        isLoading: false,
        questionScope,
        detectedQuestionCount,
      }));

  const getDocumentBadgeStyle = (kind: SnapDocumentKind) => {
    if (kind === 'pdf') {
      return {
        label: 'PDF',
        badgeClass:
          'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
        iconWrapClass: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
      };
    }
    if (kind === 'docx') {
      return {
        label: 'DOCX',
        badgeClass:
          'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
        iconWrapClass: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
      };
    }
    return {
      label: 'TXT',
      badgeClass:
        'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      iconWrapClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    };
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            حل المسائل بالصورة والصوت
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            ارفع صورة الواجب أو ملف أسئلة (<span dir="ltr" className="font-mono font-semibold">PDF, DOCX, TXT</span>) أو الصق لقطة شاشة بـ <span dir="ltr" className="font-mono font-semibold">Ctrl+V</span> أو اسأل بصوتك، واختار بين الحل بالخطوات أو الحل السريع أو الحل النموذجي الكامل.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
          <span>
            المصادر النشطة للمادة:{' '}
            <strong className="text-slate-900 dark:text-slate-100 tabular-nums">
              {subjectActiveSources.length}
            </strong>
          </span>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('sources')}
              className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold whitespace-nowrap"
            >
              إدارة مصادر المنهج
            </button>
          )}
        </div>
      </header>

      {/* Global Feedback Banner */}
      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-200 text-xs sm:text-sm flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
          <span className="leading-relaxed">{errorMsg}</span>
        </div>
      )}

      {/* Split-Screen Interactive Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left/Top Panel: Question Input Deck */}
        <section
          aria-label="إدخال المسألة"
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-4"
        >
          <form noValidate onSubmit={handleSolve} className="flex flex-col gap-4 flex-1">
            {/* Collapsible Settings Container (Subject, Solve Mode, Question Scope) */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 px-3.5 py-2.5 transition-colors">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 shrink-0">
                    إعدادات الحل
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setSettingsCollapsed((prev) => !prev)}
                  aria-expanded={!settingsCollapsed}
                  aria-controls="snap-solve-settings-panel"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500/60 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors shrink-0"
                >
                  <span>{settingsCollapsed ? 'إظهار إعدادات الحل' : 'طي الإعدادات'}</span>
                  {settingsCollapsed ? (
                    <ChevronDown className="w-3.5 h-3.5 text-indigo-500" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 text-indigo-500" />
                  )}
                </button>
              </div>

              {settingsCollapsed && (
                <button
                  type="button"
                  onClick={() => setSettingsCollapsed(false)}
                  title="اضغط لتعديل إعدادات الحل"
                  className="mt-2 w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 hover:border-indigo-400/70 dark:hover:border-indigo-500/50 text-xs text-slate-700 dark:text-slate-200 transition-colors text-right truncate"
                >
                  <span className="truncate font-semibold">
                    <bdi dir="auto">{selectedSubjectName}</bdi>
                    {' · '}
                    {SNAP_SOLVE_MODE_META[solveMode].label}
                    {' · '}
                    {SNAP_QUESTION_SCOPE_META[questionScope].label}
                  </span>
                </button>
              )}

              <div
                id="snap-solve-settings-panel"
                className={`grid transition-all duration-300 ease-in-out ${
                  settingsCollapsed
                    ? 'grid-rows-[0fr] opacity-0'
                    : 'grid-rows-[1fr] opacity-100 mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-800/80'
                }`}
              >
                <div className="overflow-hidden">
                  <div className="flex flex-col gap-4">
                    {/* Subject Selector */}
                    <div>
                      <label
                        htmlFor="snap-subject-select"
                        className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        المادة الدراسية
                      </label>
                      <select
                        id="snap-subject-select"
                        value={selectedSubjectId}
                        onChange={(e) => {
                          setSelectedSubjectId(e.target.value as SubjectId);
                          setErrorMsg('');
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm font-medium text-right text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        {state.subjects.map((sub) => (
                          <option key={sub.id} value={sub.id}>
                            {getSubjectDisplayName(sub, languageSchoolMode)}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {isStrictArabic
                          ? 'التزام كامل باللغة العربية الخالصة بدون أي كلمات إنجليزية أو حروف أجنبية.'
                          : subjectActiveSources.length > 0
                            ? `يتم ربط الحل تلقائياً بـ ${subjectActiveSources.length} مصدر نشط من مصادر المنهج والـ OCR الذكي.`
                            : 'يمكنك إضافة كتب أو ملازم في مصادر المنهج لربط الحل بمنهجك تلقائياً.'}
                      </p>
                    </div>

                    {/* Solve Mode Toggle */}
                    <div>
                      <span className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        أسلوب الحل
                      </span>
                      <div
                        role="radiogroup"
                        aria-label="أسلوب الحل"
                        className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/70"
                      >
                        {SNAP_SOLVE_MODE_ORDER.map((modeKey) => {
                          const active = solveMode === modeKey;
                          return (
                            <button
                              key={modeKey}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => setSolveMode(modeKey)}
                              className={`px-2 py-2.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap text-center ${
                                active
                                  ? 'bg-indigo-600 text-white shadow-xs'
                                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700/60'
                              }`}
                            >
                              {SNAP_SOLVE_MODE_META[modeKey].label}
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {SNAP_SOLVE_MODE_META[solveMode].shortDesc}
                      </p>
                    </div>

                    {/* Question Scope Selector: Single Question vs Multiple Questions / Page */}
                    <div>
                      <span className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        نطاق الصورة / الأسئلة
                      </span>
                      <div
                        role="radiogroup"
                        aria-label="نطاق الصورة أو الأسئلة"
                        className="grid grid-cols-2 gap-2"
                      >
                        {(['single', 'multi'] as SnapQuestionScope[]).map((scopeKey) => {
                          const active = questionScope === scopeKey;
                          return (
                            <label
                              key={scopeKey}
                              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border cursor-pointer transition-colors select-none ${
                                active
                                  ? 'bg-indigo-600/10 dark:bg-indigo-500/15 border-indigo-500 text-indigo-700 dark:text-indigo-200'
                                  : 'bg-white dark:bg-slate-950/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                              }`}
                            >
                              <input
                                type="radio"
                                name="snap-question-scope"
                                value={scopeKey}
                                checked={active}
                                onChange={() => {
                                  setQuestionScope(scopeKey);
                                  setErrorMsg('');
                                }}
                                className="w-4 h-4 accent-indigo-600 shrink-0"
                              />
                              <span className="text-xs font-bold whitespace-nowrap">
                                {SNAP_QUESTION_SCOPE_META[scopeKey].label}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {SNAP_QUESTION_SCOPE_META[questionScope].shortDesc}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Image / Document Dropzone / Clipboard Paste / Camera Capture */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {uploadedDocument
                    ? 'ملف الأسئلة المرفق'
                    : questionScope === 'multi'
                      ? 'صور أو ملف الأسئلة (PDF / Word / TXT)'
                      : 'صورة أو ملف السؤال (PDF / Word / TXT)'}
                  {uploadedImages.length > 0 && (
                    <span className="mr-1.5 text-slate-500 dark:text-slate-400 font-medium tabular-nums">
                      ({uploadedImages.length})
                    </span>
                  )}
                </span>
                {(uploadedImages.length > 0 || uploadedDocument) && (
                  <button
                    type="button"
                    onClick={handleClearAttachments}
                    aria-label={uploadedDocument ? 'إزالة الملف' : 'إزالة الصور'}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {uploadedDocument
                        ? 'إزالة الملف'
                        : uploadedImages.length > 1
                          ? 'إزالة كل الصور'
                          : 'إزالة الصورة'}
                    </span>
                  </button>
                )}
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onPaste={(e) => {
                  if (handlePasteEvent(e.clipboardData)) {
                    e.preventDefault();
                    e.stopPropagation();
                  }
                }}
                className={`relative rounded-2xl border-2 border-dashed transition-colors p-4 text-center ${
                  isSingleQuestionConflict
                    ? 'border-amber-500/70 bg-amber-500/5'
                    : isDragging
                      ? 'border-indigo-500 bg-indigo-500/10'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.pdf,.docx,.txt"
                  multiple
                  aria-label="رفع صورة المسألة أو ملف أسئلة"
                  onChange={(e) => handleFileChange(e, 'ملف مرفوع')}
                  className="hidden"
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  aria-label="التقاط صورة بالكاميرا"
                  onChange={(e) => handleFileChange(e, 'لقطة كاميرا')}
                  className="hidden"
                />

                {isProcessingImage ? (
                  <div className="py-8 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
                    <span className="text-xs font-medium">
                      {processingLabel || 'جاري تجهيز الملف...'}
                    </span>
                  </div>
                ) : uploadedDocument ? (
                  (() => {
                    const style = getDocumentBadgeStyle(uploadedDocument.kind);
                    return (
                      <div className="space-y-3 text-right">
                        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
                          <div className="flex items-start gap-3">
                            <div
                              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${style.iconWrapClass}`}
                            >
                              <FileText className="w-5 h-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p
                                  dir="auto"
                                  title={uploadedDocument.fileName}
                                  className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate max-w-full"
                                >
                                  {uploadedDocument.fileName}
                                </p>
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[11px] font-extrabold tracking-wide uppercase ${style.badgeClass}`}
                                >
                                  {style.label}
                                </span>
                                {uploadedDocument.isScannedPdf && (
                                  <span className="px-2 py-0.5 rounded-md border bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 text-[11px] font-bold">
                                    مسح ضوئي
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                <span dir="ltr">
                                  {formatSnapFileSize(uploadedDocument.fileSizeBytes)}
                                </span>
                                {typeof uploadedDocument.pageCount === 'number' &&
                                  uploadedDocument.pageCount > 0 && (
                                    <>
                                      <span>·</span>
                                      <span>
                                        {uploadedDocument.pageCount === 1
                                          ? 'صفحة واحدة'
                                          : `${uploadedDocument.pageCount} صفحات`}
                                      </span>
                                    </>
                                  )}
                                {!uploadedDocument.isScannedPdf &&
                                  uploadedDocument.extractedText.length > 0 && (
                                    <>
                                      <span>·</span>
                                      <span>
                                        {uploadedDocument.extractedText.length.toLocaleString(
                                          'ar-EG'
                                        )}{' '}
                                        حرف مستخرج
                                      </span>
                                    </>
                                  )}
                              </div>
                            </div>
                          </div>

                          {uploadedDocument.isScannedPdf ? (
                            <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 rounded-lg px-3 py-2 leading-relaxed">
                              تم تحويل{' '}
                              <strong className="tabular-nums">
                                {uploadedDocument.renderedImageDataUrls?.length ||
                                  uploadedDocument.pageCount ||
                                  1}
                              </strong>{' '}
                              {(uploadedDocument.renderedImageDataUrls?.length ||
                                uploadedDocument.pageCount ||
                                1) === 1
                                ? 'صفحة مصوّرة'
                                : 'صفحات مصوّرة'}{' '}
                              للقراءة الضوئية واستخراج المعادلات عبر الذكاء الاصطناعي.
                            </p>
                          ) : uploadedDocument.snippet ? (
                            <p
                              dir="auto"
                              className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 rounded-lg px-3 py-2 leading-relaxed line-clamp-3"
                            >
                              {uploadedDocument.snippet}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>تغيير الملف</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => cameraInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>تصوير بالكاميرا</span>
                          </button>
                        </div>
                      </div>
                    );
                  })()
                ) : uploadedImages.length === 1 ? (
                  <div className="space-y-3">
                    <img
                      src={uploadedImages[0].dataUrl}
                      alt={uploadedImages[0].label || 'معاينة صورة المسألة'}
                      className="max-h-60 w-full object-contain rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 mx-auto"
                    />
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        <span>
                          {questionScope === 'multi' ? 'إضافة صور أو ملف' : 'تغيير الصورة / الملف'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>تصوير جديد</span>
                      </button>
                    </div>
                  </div>
                ) : uploadedImages.length > 1 ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {uploadedImages.map((img, idx) => (
                        <div
                          key={img.id}
                          className="relative group rounded-xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1"
                        >
                          <img
                            src={img.dataUrl}
                            alt={img.label || `صورة ${idx + 1}`}
                            className="h-24 w-full object-cover rounded-lg"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveImage(img.id)}
                            aria-label={`إزالة الصورة ${idx + 1}`}
                            className="absolute top-2 left-2 w-6 h-6 rounded-full bg-slate-900/80 hover:bg-rose-600 text-white flex items-center justify-center transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                          <span className="block mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate px-1">
                            {idx + 1}. {img.label}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploadedImages.length >= 8}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        <span>إضافة صور أخرى</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        disabled={uploadedImages.length >= 8}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>تصوير إضافي</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="py-4 space-y-3">
                    <div className="w-11 h-11 rounded-xl bg-indigo-600/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
                      <ClipboardPaste className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200">
                        اسحب {questionScope === 'multi' ? 'الصور أو ملف الأسئلة' : 'الصورة أو ملف السؤال'} هنا أو اضغط{' '}
                        <span dir="ltr" className="font-mono">
                          Ctrl+V
                        </span>{' '}
                        للصق لقطة شاشة
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {SNAP_QUESTION_SCOPE_META[questionScope].uploadHint}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                      >
                        <ImagePlus className="w-4 h-4 text-indigo-500" />
                        <span>
                          {questionScope === 'multi'
                            ? 'اختيار صور أو ملف'
                            : 'اختيار صورة أو ملف'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-600/10 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600/20 transition-colors whitespace-nowrap"
                      >
                        <Camera className="w-4 h-4" />
                        <span>تصوير بالكاميرا</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {isSingleQuestionConflict && (
                <div
                  role="alert"
                  className="mt-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-800 dark:text-amber-200 text-xs leading-relaxed space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <span className="font-semibold">{SINGLE_QUESTION_CONFLICT_WARNING}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pr-6">
                    <button
                      type="button"
                      onClick={() => {
                        setQuestionScope('multi');
                        setErrorMsg('');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs transition-colors"
                    >
                      التبديل إلى (اسئلة / صفحة)
                    </button>
                  </div>
                </div>
              )}

              {statusNotice && !isSingleQuestionConflict && (
                <p className="mt-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                  {statusNotice}
                </p>
              )}
            </div>

            {/* Optional Text / Voice Question Box */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="snap-question-input"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  سؤالك أو نص المسألة (بالكتابة أو الصوت)
                </label>
                <button
                  type="button"
                  onClick={() => handleToggleVoice('main')}
                  aria-label={
                    listeningTarget === 'main'
                      ? 'إيقاف الإملاء الصوتي'
                      : 'إملاء السؤال بالصوت'
                  }
                  aria-pressed={listeningTarget === 'main'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                    listeningTarget === 'main'
                      ? 'bg-rose-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {listeningTarget === 'main' ? (
                    <>
                      <MicOff className="w-3.5 h-3.5" />
                      <span>جاري الاستماع...</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5 text-indigo-500" />
                      <span>إملاء صوتي</span>
                    </>
                  )}
                </button>
              </div>
              <textarea
                id="snap-question-input"
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
                rows={3}
                placeholder="اكتب نص المسألة أو السؤال هنا، أو وضّح الجزء اللي عايز تفهمه مع الصورة..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
              />
            </div>

            {/* Submit & Reset Actions */}
            <div className="flex flex-wrap items-center gap-2.5 mt-auto pt-1">
              <button
                type="submit"
                disabled={!canSubmit}
                className="flex-1 min-w-[180px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-200 dark:disabled:bg-slate-800/80 disabled:text-slate-500 dark:disabled:text-slate-400 disabled:cursor-not-allowed text-white text-sm font-bold transition-colors whitespace-nowrap"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {loadingStage === 'extracting'
                        ? 'جاري استخراج وحل المسائل...'
                        : loadingStage === 'researching'
                          ? 'جاري البحث في مصادرك والتحقق من الحقائق...'
                          : 'جاري التحليل والحل...'}
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>{SNAP_SOLVE_MODE_META[solveMode].ctaLabel}</span>
                  </>
                )}
              </button>

              {(conversation.length > 0 ||
                uploadedImages.length > 0 ||
                Boolean(uploadedDocument) ||
                questionText.trim()) && (
                <button
                  type="button"
                  onClick={handleResetAll}
                  disabled={isLoading}
                  aria-label="مسح وبدء مسألة جديدة"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>مسألة جديدة</span>
                </button>
              )}
            </div>
          </form>
        </section>

        {/* Right/Bottom Panel: Interactive Solution Board */}
        <section
          aria-label="لوحة الحل التفاعلي"
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col min-h-[480px] overflow-hidden"
        >
          {/* Solution Header Toolbar */}
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/90">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                لوحة الحل التفاعلي
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {selectedSubjectName} · {SNAP_SOLVE_MODE_META[solveMode].label}
              </p>
            </div>

            <button
              type="button"
              onClick={handleToggleSpeech}
              disabled={!latestModelMessage}
              aria-pressed={isSpeaking}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
                isSpeaking
                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : 'bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:bg-slate-100/70 dark:disabled:bg-slate-800/50 disabled:text-slate-400 dark:disabled:text-slate-400 disabled:border-slate-200/60 dark:disabled:border-slate-800 disabled:cursor-not-allowed'
              }`}
            >
              {isSpeaking ? (
                <>
                  <VolumeX className="w-4 h-4" />
                  <span>إيقاف الصوت</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4 text-indigo-500" />
                  <span>اسمع الشرح</span>
                </>
              )}
            </button>
          </div>

          {/* Solution Transcript / Empty Focal Area */}
          <div className="flex-1 p-4 sm:p-5 overflow-y-auto space-y-4 max-h-[530px]">
            {errorMsg && (
              <div
                role="alert"
                className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/35 text-rose-700 dark:text-rose-200 text-xs sm:text-sm flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                <span className="leading-relaxed font-medium">{errorMsg}</span>
              </div>
            )}

            {conversation.length === 0 && !isLoading ? (
              <div className="h-full min-h-[340px] flex flex-col items-center justify-center text-center max-w-md mx-auto py-8">
                <div className="w-14 h-14 rounded-2xl bg-indigo-600/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-4">
                  <BookOpen className="w-7 h-7" />
                </div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  جاهز نساعدك في أي مسألة
                </h3>
                <p className="mt-2 text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  أرفق صورة المسألة من الكتاب أو الكراسة أو اسأل بصوتك، وهنطلعلك الحل بالعامية المصرية مع المعادلات والخطوات المرتبطة بمناهجك.
                </p>

                <div className="mt-5 w-full grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSubjectId('math');
                      setQuestionText('أوجد مجموعة حل المعادلة: س² - 5س + 6 = 0');
                    }}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 hover:border-indigo-500/50 text-xs text-slate-700 dark:text-slate-300 transition-colors text-right"
                  >
                    <span className="block font-bold text-slate-900 dark:text-white mb-0.5">
                      مثال جبر
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      حل المعادلة التربيعية خطوة بخطوة
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSubjectId('philosophy');
                      setSolveMode('model_answer');
                      setQuestionText('فرّق لي بين التفكير الفلسفي والتفكير العلمي بمثال واضح');
                    }}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 hover:border-indigo-500/50 text-xs text-slate-700 dark:text-slate-300 transition-colors text-right"
                  >
                    <span className="block font-bold text-slate-900 dark:text-white mb-0.5">
                      مثال فلسفة (حل نموذجي)
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      التفكير الفلسفي والعلمي بدون إنجليزي
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {conversation.map((msg) => {
                  if (msg.role === 'user') {
                    const msgImages =
                      Array.isArray(msg.imageDataUrls) && msg.imageDataUrls.length > 0
                        ? msg.imageDataUrls
                        : msg.imageDataUrl
                          ? [msg.imageDataUrl]
                          : [];
                    return (
                      <div key={msg.id} className="flex justify-start">
                        <div className="max-w-[90%] rounded-2xl bg-indigo-600/10 dark:bg-indigo-500/15 border border-indigo-500/25 px-4 py-3 text-slate-900 dark:text-slate-100 space-y-2">
                          {msg.attachmentSummary &&
                            (() => {
                              const style = getDocumentBadgeStyle(
                                msg.attachmentSummary.kind
                              );
                              return (
                                <div className="flex items-center gap-2.5 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 px-3 py-2">
                                  <div
                                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${style.iconWrapClass}`}
                                  >
                                    <FileText className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p
                                      dir="auto"
                                      className="text-xs font-bold text-slate-900 dark:text-white truncate"
                                    >
                                      {msg.attachmentSummary.fileName}
                                    </p>
                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                      <span className="font-bold uppercase">
                                        {style.label}
                                      </span>
                                      <span>·</span>
                                      <span dir="ltr">
                                        {formatSnapFileSize(
                                          msg.attachmentSummary.fileSizeBytes
                                        )}
                                      </span>
                                      {typeof msg.attachmentSummary.pageCount ===
                                        'number' &&
                                        msg.attachmentSummary.pageCount > 0 && (
                                          <>
                                            <span>·</span>
                                            <span>
                                              {msg.attachmentSummary.pageCount === 1
                                                ? 'صفحة واحدة'
                                                : `${msg.attachmentSummary.pageCount} صفحات`}
                                            </span>
                                          </>
                                        )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })()}
                          {msgImages.length === 1 && (
                            <img
                              src={msgImages[0]}
                              alt={msg.imageLabel || 'صورة المسألة المرسلة'}
                              className="max-h-44 rounded-xl border border-slate-200 dark:border-slate-700 object-contain bg-white dark:bg-slate-950"
                            />
                          )}
                          {msgImages.length > 1 && (
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                              {msgImages.map((imgSrc, idx) => (
                                <img
                                  key={`${msg.id}_img_${idx}`}
                                  src={imgSrc}
                                  alt={msg.imageLabels?.[idx] || `صورة ${idx + 1}`}
                                  className="h-24 w-full rounded-xl border border-slate-200 dark:border-slate-700 object-cover bg-white dark:bg-slate-950"
                                />
                              ))}
                            </div>
                          )}
                          <p className="text-xs sm:text-sm font-medium leading-relaxed whitespace-pre-wrap">
                            {msg.content}
                          </p>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <article
                      key={msg.id}
                      className="rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-slate-800">
                        <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                          {SNAP_SOLVE_MODE_META[msg.solveMode ?? solveMode]?.badgeLabel ?? 'حل بالخطوات'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg.id, msg.content)}
                          aria-label="نسخ الحل"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                              <span>تم النسخ</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>نسخ</span>
                            </>
                          )}
                        </button>
                      </div>
                      <MarkdownRenderer
                        content={msg.content}
                        sources={subjectActiveSources}
                      />
                      {msg.isIncomplete && (
                        <div className="pt-2 border-t border-amber-500/25 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            {Array.isArray(msg.missingQuestionNumbers) &&
                            msg.missingQuestionNumbers.length > 0
                              ? `قد تكون بعض الأسئلة لم تكتمل بعد (${msg.missingQuestionNumbers.join('، ')}).`
                              : 'يبدو أن الإجابة لم تكتمل بالكامل.'}
                          </span>
                          <button
                            type="button"
                            disabled={isLoading || isStudyLocked}
                            onClick={() =>
                              handleSendFollowUp(
                                Array.isArray(msg.missingQuestionNumbers) &&
                                  msg.missingQuestionNumbers.length > 0
                                  ? `أكمل حل الأسئلة المتبقية (${msg.missingQuestionNumbers.join('، ')}) بدون تكرار الأسئلة المحلولة.`
                                  : 'أكمل باقي الحل من حيث توقفت حتى الإجابة النهائية.'
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-900 dark:text-amber-100 font-bold transition-colors whitespace-nowrap disabled:opacity-50"
                          >
                            أكمل باقي الحل
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}

                {isLoading && (
                  <div className="flex items-center gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-500 shrink-0" />
                    <span>
                      {loadingStage === 'extracting'
                        ? 'جاري استخراج وحل المسائل من الصورة...'
                        : loadingStage === 'researching'
                          ? 'جاري البحث في كتبك وفيديوهات اليوتيوب المرفوعة للتحقق من الحقائق...'
                          : solveMode === 'fast'
                            ? 'جاري استخراج الإجابة النهائية المختصرة...'
                            : solveMode === 'model_answer'
                              ? 'جاري إعداد الإجابة النموذجية الكاملة بجميع القوانين والتفاصيل...'
                              : 'جاري تحليل المسألة وترتيب خطوات الحل...'}
                    </span>
                  </div>
                )}
                <div ref={boardEndRef} />
              </>
            )}
          </div>

          {/* Follow-up Mini-Chat Bar */}
          {conversation.length > 0 && (
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/95 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {quickFollowUps.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={isLoading || isStudyLocked}
                    onClick={() => void handleSendFollowUp(chip)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-500/50 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendFollowUp();
                }}
                className="flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={() => handleToggleVoice('followup')}
                  aria-label={
                    listeningTarget === 'followup'
                      ? 'إيقاف صوت المتابعة'
                      : 'اسأل المتابعة بالصوت'
                  }
                  aria-pressed={listeningTarget === 'followup'}
                  className={`p-2.5 rounded-xl border transition-colors shrink-0 ${
                    listeningTarget === 'followup'
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {listeningTarget === 'followup' ? (
                    <MicOff className="w-4 h-4" />
                  ) : (
                    <Mic className="w-4 h-4" />
                  )}
                </button>

                <input
                  type="text"
                  value={followUpDraft}
                  onChange={(e) => setFollowUpDraft(e.target.value)}
                  aria-label="سؤال متابعة على الحل"
                  placeholder="اسأل سؤال متابعة زي: ليه عملنا الخطوة دي؟"
                  className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />

                <button
                  type="submit"
                  disabled={!followUpDraft.trim() || isLoading}
                  aria-label="إرسال سؤال المتابعة"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold transition-colors shrink-0 whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  <span>إرسال</span>
                </button>
              </form>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
