import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Camera,
  Check,
  ClipboardPaste,
  Copy,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AppState, PageId, SubjectId } from '../types/study';
import { getSubjectDisplayName, isStrictArabicSubject } from '../utils/studyLogic';
import { solveHomeworkMultimodal } from '../utils/aiClient';
import {
  SNAP_SOLVE_MODE_META,
  canSubmitSnapSolve,
  normalizeQuestionImageFile,
  stripMarkdownForSpeech,
  type SnapSolveMessage,
  type SnapSolveMode,
} from '../utils/snapSolveLogic';
import { recordUserEvent } from '../utils/eventTracker';
import { MarkdownRenderer } from '../components/MarkdownRenderer';

interface SnapSolvePageProps {
  state: AppState;
  onNavigate?: (page: PageId) => void;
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

export const SnapSolvePage: React.FC<SnapSolvePageProps> = ({ state, onNavigate }) => {
  const languageSchoolMode = state.settings.languageSchoolMode ?? true;

  const [selectedSubjectId, setSelectedSubjectId] = useState<SubjectId>(
    state.subjects[3]?.id || state.subjects[0]?.id || 'math'
  );
  const [solveMode, setSolveMode] = useState<SnapSolveMode>('detailed');

  const [imageDataUrl, setImageDataUrl] = useState<string>('');
  const [imageName, setImageName] = useState<string>('');
  const [questionText, setQuestionText] = useState<string>('');
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isProcessingImage, setIsProcessingImage] = useState<boolean>(false);

  const [conversation, setConversation] = useState<SnapSolveMessage[]>([]);
  const [followUpDraft, setFollowUpDraft] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [statusNotice, setStatusNotice] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [listeningTarget, setListeningTarget] = useState<'main' | 'followup' | null>(null);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const boardEndRef = useRef<HTMLDivElement | null>(null);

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
          isStrictArabicSubject(selectedSubjectName, selectedSubject.id)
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
    if (conversation.length > 0) {
      boardEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [conversation.length, isLoading]);

  const processImageBlob = useCallback(async (blob: Blob, label?: string) => {
    setErrorMsg('');
    setStatusNotice('');
    setIsProcessingImage(true);
    try {
      const normalizedUrl = await normalizeQuestionImageFile(blob);
      setImageDataUrl(normalizedUrl);
      setImageName(label || 'لقطة مسألة');
      setStatusNotice('تم تجهيز صورة المسألة بنجاح! تقدر تبدأ الحل دلوقتي.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر قراءة الصورة. جرّب صورة أخرى.'
      );
    } finally {
      setIsProcessingImage(false);
    }
  }, []);

  const handlePasteEvent = useCallback(
    (clipboardData: DataTransfer | null) => {
      if (!clipboardData) return false;
      const items = Array.from(clipboardData.items || []);
      const imageItem = items.find((item) => item.type.startsWith('image/'));
      if (imageItem) {
        const file = imageItem.getAsFile();
        if (file) {
          void processImageBlob(file, 'لقطة من الحافظة');
          return true;
        }
      }
      const files = Array.from(clipboardData.files || []);
      const imageFile = files.find((f) => f.type.startsWith('image/'));
      if (imageFile) {
        void processImageBlob(imageFile, imageFile.name || 'لقطة من الحافظة');
        return true;
      }
      return false;
    },
    [processImageBlob]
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

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>, fallbackLabel: string) => {
    const file = e.target.files?.[0];
    if (file) {
      void processImageBlob(file, file.name || fallbackLabel);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    const imageFile = files.find((f) => f.type.startsWith('image/'));
    if (imageFile) {
      void processImageBlob(imageFile, imageFile.name);
      return;
    }
    setErrorMsg('يرجى إفلات ملف صورة صالح (PNG, JPG, WebP).');
  };

  const handleToggleVoice = (target: 'main' | 'followup') => {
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

  const runSolveTurn = async (historyToSend: SnapSolveMessage[]) => {
    stopSpeech();
    setErrorMsg('');
    setIsLoading(true);
    try {
      const result = await solveHomeworkMultimodal({
        settings: state.settings,
        subjectId: selectedSubjectId,
        subjectNameAr: selectedSubjectName,
        languageSchoolMode,
        solveMode,
        activeSources: subjectActiveSources,
        messages: historyToSend,
      });

      const modelMsg: SnapSolveMessage = {
        id: `snap_m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'model',
        content: result.text,
        solveMode,
        createdAt: new Date().toISOString(),
      };
      setConversation([...historyToSend, modelMsg]);

      recordUserEvent({
        type: 'ai_action',
        label: `حل مسألة (${selectedSubjectName})`,
        detail: SNAP_SOLVE_MODE_META[solveMode].label,
        page: 'snap-solve',
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'حدث خطأ أثناء تحليل المسألة. تأكد من الاتصال وحاول مرة أخرى.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmitInitialSolve = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!canSubmitSnapSolve({ imageDataUrl, questionText, isLoading }) || isProcessingImage) {
      if (!imageDataUrl && !questionText.trim()) {
        setErrorMsg('من فضلك أرفق صورة المسألة أو اكتب سؤالك أولاً.');
      }
      return;
    }

    const cleanQuestion = questionText.trim();
    const userMsg: SnapSolveMessage = {
      id: `snap_u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      content:
        cleanQuestion ||
        (solveMode === 'socratic'
          ? 'ساعدني أحل المسألة اللي في الصورة خطوة بخطوة'
          : 'حل المسألة اللي في الصورة بالتفصيل'),
      ...(imageDataUrl ? { imageDataUrl, imageLabel: imageName || 'صورة المسألة' } : {}),
      createdAt: new Date().toISOString(),
    };

    const nextHistory = [userMsg];
    setConversation(nextHistory);
    setStatusNotice('');
    await runSolveTurn(nextHistory);
  };

  const handleSendFollowUp = async (presetText?: string) => {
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
    setImageDataUrl('');
    setImageName('');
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
    solveMode === 'socratic'
      ? ['وضّحلي التلميح ده أكتر', 'اديني التلميح اللي بعده', 'ليه عملنا الخطوة دي؟']
      : ['ليه عملنا الخطوة دي؟', 'اتأكدلي من الناتج بطريقة تانية', 'اديني مثال شبهها'];

  const canSubmit = canSubmitSnapSolve({
    imageDataUrl,
    questionText,
    isLoading: isLoading || isProcessingImage,
  });

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            حل المسائل بالصورة والصوت
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            ارفع صورة الواجب أو الصق لقطة شاشة بـ <span dir="ltr" className="font-mono font-semibold">Ctrl+V</span> أو اسأل بصوتك، واختار بين الحل المفصل أو التلميح خطوة بخطوة.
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
          <form onSubmit={handleSubmitInitialSolve} className="flex flex-col gap-4 flex-1">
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
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm font-medium text-right text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/70"
              >
                {(['detailed', 'socratic'] as SnapSolveMode[]).map((modeKey) => {
                  const active = solveMode === modeKey;
                  return (
                    <button
                      key={modeKey}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setSolveMode(modeKey)}
                      className={`px-3 py-2.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap text-center ${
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
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                {SNAP_SOLVE_MODE_META[solveMode].shortDesc}
              </p>
            </div>

            {/* Image Dropzone / Clipboard Paste / Camera Capture */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  صورة المسألة أو السؤال
                </span>
                {imageDataUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setImageDataUrl('');
                      setImageName('');
                      setStatusNotice('');
                    }}
                    aria-label="إزالة الصورة"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>إزالة الصورة</span>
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
                  isDragging
                    ? 'border-indigo-500 bg-indigo-500/10'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  aria-label="رفع صورة المسألة"
                  onChange={(e) => handleFileChange(e, 'صورة مرفوعة')}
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
                    <span className="text-xs font-medium">جاري تجهيز الصورة...</span>
                  </div>
                ) : imageDataUrl ? (
                  <div className="space-y-3">
                    <img
                      src={imageDataUrl}
                      alt={imageName || 'معاينة صورة المسألة'}
                      className="max-h-60 w-full object-contain rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 mx-auto"
                    />
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        <span>تغيير الصورة</span>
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
                ) : (
                  <div className="py-4 space-y-3">
                    <div className="w-11 h-11 rounded-xl bg-indigo-600/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
                      <ClipboardPaste className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200">
                        اسحب الصورة هنا أو اضغط <span dir="ltr" className="font-mono">Ctrl+V</span> للصق لقطة شاشة
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        يدعم صور الكتب، السبورة، أو لقطات الامتحان الواضحة
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                      >
                        <ImagePlus className="w-4 h-4 text-indigo-500" />
                        <span>اختيار صورة</span>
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
              {statusNotice && (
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
                    <span>جاري التحليل والحل...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>{SNAP_SOLVE_MODE_META[solveMode].ctaLabel}</span>
                  </>
                )}
              </button>

              {(conversation.length > 0 || imageDataUrl || questionText.trim()) && (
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
            {conversation.length === 0 ? (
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
                      setSolveMode('socratic');
                      setQuestionText('فرّق لي بين التفكير الفلسفي والتفكير العلمي بمثال واضح');
                    }}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 hover:border-indigo-500/50 text-xs text-slate-700 dark:text-slate-300 transition-colors text-right"
                  >
                    <span className="block font-bold text-slate-900 dark:text-white mb-0.5">
                      مثال فلسفة (تلميح)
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
                    return (
                      <div key={msg.id} className="flex justify-start">
                        <div className="max-w-[90%] rounded-2xl bg-indigo-600/10 dark:bg-indigo-500/15 border border-indigo-500/25 px-4 py-3 text-slate-900 dark:text-slate-100 space-y-2">
                          {msg.imageDataUrl && (
                            <img
                              src={msg.imageDataUrl}
                              alt={msg.imageLabel || 'صورة المسألة المرسلة'}
                              className="max-h-44 rounded-xl border border-slate-200 dark:border-slate-700 object-contain bg-white dark:bg-slate-950"
                            />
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
                          {(msg.solveMode ?? solveMode) === 'socratic'
                            ? 'تلميح المدرس'
                            : 'الشرح والحل'}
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
                    </article>
                  );
                })}

                {isLoading && (
                  <div className="flex items-center gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-500 shrink-0" />
                    <span>المدرس بيفحص المسألة وبيجهزلك الشرح...</span>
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
                    disabled={isLoading}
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
