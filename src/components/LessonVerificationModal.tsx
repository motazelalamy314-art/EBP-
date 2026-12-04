import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookCheck,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AppSettings,
  QuizQuestion,
  SourceItem,
  SubjectId,
} from '../types/study';
import {
  LESSON_QUIZ_PASS_PERCENT,
  LESSON_QUIZ_TOTAL_QUESTIONS,
  evaluateVerificationQuiz,
  isEnglishStemSubject,
  type VerificationQuizEvaluation,
} from '../utils/studyLogic';
import { generateLessonVerificationQuiz } from '../utils/aiClient';

interface LessonVerificationModalProps {
  settings: AppSettings;
  subjectId: SubjectId;
  subjectName: string;
  branchTitle: string;
  lessonTitle: string;
  activeSources: SourceItem[];
  onClose: () => void;
  onPassed: (evaluation: VerificationQuizEvaluation) => void;
}

export const LessonVerificationModal: React.FC<LessonVerificationModalProps> = ({
  settings,
  subjectId,
  subjectName,
  branchTitle,
  lessonTitle,
  activeSources,
  onClose,
  onPassed,
}) => {
  const languageSchoolMode = settings.languageSchoolMode ?? true;
  const isEngStem = isEnglishStemSubject(subjectId, languageSchoolMode);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [sourceInfo, setSourceInfo] = useState<{
    usedSourcesCount: number;
    matchedExcerptsCount: number;
  }>({ usedSourcesCount: 0, matchedExcerptsCount: 0 });
  const [userAnswers, setUserAnswers] = useState<Record<number, number>>({});
  const [evaluation, setEvaluation] = useState<VerificationQuizEvaluation | null>(null);

  const requestSeqRef = useRef<number>(0);

  const loadQuiz = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setIsLoading(true);
    setErrorMsg('');
    setQuestions([]);
    setUserAnswers({});
    setEvaluation(null);

    try {
      const res = await generateLessonVerificationQuiz({
        settings,
        subjectId,
        subjectNameAr: subjectName,
        branchTitle,
        lessonTitle,
        activeSources,
        languageSchoolMode,
      });
      if (requestSeqRef.current !== seq) return;
      setQuestions(res.questions);
      setSourceInfo({
        usedSourcesCount: res.usedSourcesCount,
        matchedExcerptsCount: res.matchedExcerptsCount,
      });
    } catch (err) {
      if (requestSeqRef.current !== seq) return;
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'تعذر توليد اختبار إتمام الدرس. تحقق من إعدادات Gemini API.'
      );
    } finally {
      if (requestSeqRef.current === seq) {
        setIsLoading(false);
      }
    }
  }, [
    settings,
    subjectId,
    subjectName,
    branchTitle,
    lessonTitle,
    activeSources,
    languageSchoolMode,
  ]);

  useEffect(() => {
    loadQuiz();
    return () => {
      requestSeqRef.current += 1;
    };
  }, [loadQuiz]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (questions.length === 0) return;

    const result = evaluateVerificationQuiz(
      questions,
      userAnswers,
      LESSON_QUIZ_PASS_PERCENT
    );
    setEvaluation(result);

    if (result.passed) {
      onPassed(result);
      return;
    }
  };

  const answeredCount = Object.keys(userAnswers).length;
  const totalDisplayQuestions =
    questions.length > 0 ? questions.length : LESSON_QUIZ_TOTAL_QUESTIONS;
  const requiredCorrectCount = Math.ceil(
    (totalDisplayQuestions * LESSON_QUIZ_PASS_PERCENT) / 100
  );
  const answerProgressPercent =
    questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;
  const allAnswered = questions.length > 0 && answeredCount === questions.length;

  const diffLabels: Record<QuizQuestion['difficulty'], string> = {
    easy: 'سهل (تذكر وفهم)',
    medium: 'متوسط (تطبيق وتحليل)',
    hard: 'صعب (تفكير نقدي)',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verification-quiz-title"
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <header className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <BookCheck className="w-5 h-5 text-indigo-500 shrink-0" />
              <h2
                id="verification-quiz-title"
                className="text-base sm:text-lg font-bold text-slate-900 dark:text-white"
              >
                اختبار إتمام الدرس ({totalDisplayQuestions} سؤالاً)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              <bdi dir={isEngStem ? 'ltr' : 'rtl'}>{subjectName}</bdi> ·{' '}
              <bdi dir={isEngStem ? 'ltr' : 'rtl'}>
                {branchTitle} &gt;{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {lessonTitle}
                </strong>
              </bdi>
            </p>
            {!isLoading && !errorMsg && (
              <div className="mt-2 space-y-1.5">
                <p className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium">
                  {sourceInfo.usedSourcesCount > 0
                    ? sourceInfo.matchedExcerptsCount > 0
                      ? `مبني على ${sourceInfo.matchedExcerptsCount} مقتطفات مطابقة للدرس من مصادرك المفعّلة · 10 سهل · 6 متوسط · 4 صعب · درجة النجاح: ${LESSON_QUIZ_PASS_PERCENT}% (${requiredCorrectCount} من ${totalDisplayQuestions})`
                      : `مبني على مصادرك المفعّلة للمادة · 10 سهل · 6 متوسط · 4 صعب · درجة النجاح المطلوبة: ${LESSON_QUIZ_PASS_PERCENT}% (${requiredCorrectCount} من ${totalDisplayQuestions})`
                    : `مبني على منهج البكالوريا الرسمي للدرس · 10 سهل · 6 متوسط · 4 صعب · درجة النجاح المطلوبة: ${LESSON_QUIZ_PASS_PERCENT}% (${requiredCorrectCount} من ${totalDisplayQuestions})`}
                </p>

                {questions.length > 0 && (
                  <div className="flex items-center gap-3">
                    <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-indigo-500 transition-all duration-200"
                        style={{ width: `${answerProgressPercent}%` }}
                      />
                    </div>
                    <span
                      data-testid="verification-quiz-progress"
                      className="text-[11px] font-mono tabular-nums font-bold text-slate-600 dark:text-slate-300 shrink-0"
                    >
                      {answeredCount} / {questions.length}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة اختبار إتمام الدرس"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {isLoading && (
            <div className="py-12 flex flex-col items-center justify-center text-center space-y-3">
              <Loader2 className="w-8 h-8 text-indigo-500 animate-spin" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                جاري توليد {LESSON_QUIZ_TOTAL_QUESTIONS} سؤال تحقق مخصصة لدرس «
                <bdi dir={isEngStem ? 'ltr' : 'rtl'}>{lessonTitle}</bdi>»...
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                10 أسئلة سهلة · 6 متوسطة · 4 صعبة — يجب اجتياز الاختبار بنسبة{' '}
                {LESSON_QUIZ_PASS_PERCENT}% على الأقل لتعليم الدرس كمكتمل نهائياً.
              </p>
            </div>
          )}

          {!isLoading && errorMsg && (
            <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 space-y-3">
              <div className="flex items-start gap-2.5 text-sm text-red-600 dark:text-red-400">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={loadQuiz}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-500 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إعادة المحاولة</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  إغلاق
                </button>
              </div>
            </div>
          )}

          {!isLoading && !errorMsg && questions.length > 0 && (
            <form id="lesson-verification-form" onSubmit={handleSubmit} className="space-y-4">
              {/* Result Banner after submission */}
              {evaluation && (
                <div
                  role="status"
                  className={`p-4 rounded-xl border space-y-2 ${
                    evaluation.passed
                      ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                      : 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      {evaluation.passed ? (
                        <CheckCircle2 className="w-6 h-6 text-emerald-500 shrink-0" />
                      ) : (
                        <XCircle className="w-6 h-6 text-red-500 shrink-0" />
                      )}
                      <div>
                        <div className="text-sm sm:text-base font-bold">
                          {evaluation.passed
                            ? `أحسنت! اجتزت الاختبار بنجاح (${evaluation.correct} من ${evaluation.total} · ${evaluation.percent}%)`
                            : `لم تجتز الاختبار بعد (${evaluation.correct} من ${evaluation.total} · ${evaluation.percent}%)`}
                        </div>
                        <p className="text-xs opacity-90 mt-0.5">
                          {evaluation.passed
                            ? 'تم اعتماد إتمام الدرس وتسجيله في تقدمك بنجاح.'
                            : `المطلوب ${LESSON_QUIZ_PASS_PERCENT}% على الأقل لإتمام الدرس. راجع تصحيح الأخطاء بالأسفل ثم أعد المحاولة باختبار جديد.`}
                        </p>
                      </div>
                    </div>

                    {!evaluation.passed && (
                      <button
                        type="button"
                        onClick={loadQuiz}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-500 transition-colors shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>إعادة باختبار جديد</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Questions List */}
              <div className="space-y-3.5">
                {questions.map((q) => {
                  const chosen = userAnswers[q.id];
                  const isSubmitted = Boolean(evaluation);
                  const answeredCorrectly = isSubmitted && chosen === q.correctIndex;

                  return (
                    <div
                      key={q.id}
                      className={`p-4 rounded-xl border space-y-3 ${
                        isSubmitted
                          ? answeredCorrectly
                            ? 'bg-emerald-500/5 border-emerald-500/30'
                            : 'bg-red-500/5 border-red-500/30'
                          : 'bg-slate-50 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono tabular-nums font-bold">
                          سؤال {q.id} / {questions.length}
                        </span>
                        <span>المستوى: {diffLabels[q.difficulty]}</span>
                      </div>

                      <p
                        dir={isEngStem ? 'ltr' : 'rtl'}
                        className={`text-sm font-semibold text-slate-900 dark:text-white leading-relaxed ${
                          isEngStem ? 'text-left' : 'text-right'
                        }`}
                      >
                        {q.question}
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {q.options.map((opt, optIdx) => {
                          const isSelected = chosen === optIdx;
                          const isCorrectOption = q.correctIndex === optIdx;

                          let btnStyle =
                            'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-indigo-500/50';
                          if (isSubmitted) {
                            if (isCorrectOption) {
                              btnStyle =
                                'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-semibold';
                            } else if (isSelected && !isCorrectOption) {
                              btnStyle =
                                'bg-red-500/15 border-red-500 text-red-700 dark:text-red-300';
                            }
                          } else if (isSelected) {
                            btnStyle = 'bg-indigo-600 border-indigo-500 text-white';
                          }

                          return (
                            <button
                              key={optIdx}
                              type="button"
                              disabled={isSubmitted}
                              dir={isEngStem ? 'ltr' : 'rtl'}
                              onClick={() =>
                                setUserAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: optIdx,
                                }))
                              }
                              className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs sm:text-sm transition-colors ${
                                isEngStem ? 'text-left' : 'text-right'
                              } ${btnStyle}`}
                            >
                              <span className="flex-1">{opt}</span>
                              {isSubmitted && isCorrectOption && (
                                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                              )}
                              {isSubmitted && isSelected && !isCorrectOption && (
                                <XCircle className="w-4 h-4 text-red-500 shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {isSubmitted && !answeredCorrectly && (
                        <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 space-y-1">
                          <div>
                            <strong className="text-emerald-600 dark:text-emerald-400">
                              الإجابة الصحيحة:{' '}
                            </strong>
                            <bdi dir={isEngStem ? 'ltr' : 'rtl'}>
                              {q.options[q.correctIndex]}
                            </bdi>
                          </div>
                          {q.explanation && (
                            <div>
                              <strong className="text-slate-900 dark:text-white">
                                التصحيح والتوضيح:{' '}
                              </strong>
                              <span>{q.explanation}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </form>
          )}
        </div>

        {/* Footer */}
        {!isLoading && !errorMsg && questions.length > 0 && (
          <footer className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 shrink-0">
            <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {evaluation
                ? `النتيجة النهائية: ${evaluation.correct} / ${evaluation.total} (${evaluation.percent}%)`
                : `تمت الإجابة على ${answeredCount} / ${questions.length} سؤالاً`}
            </span>

            <div className="flex items-center gap-2">
              {!evaluation ? (
                <button
                  type="submit"
                  form="lesson-verification-form"
                  disabled={!allAnswered}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {allAnswered
                      ? 'تصحيح الاختبار والتحقق من الإتمام'
                      : `أجب عن باقي الأسئلة (${questions.length - answeredCount})`}
                  </span>
                </button>
              ) : evaluation.passed ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-500 transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>إغلاق والمتابعة</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                  >
                    إغلاق والمذاكرة أولاً
                  </button>
                  <button
                    type="button"
                    onClick={loadQuiz}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-500 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>اختبار جديد ({LESSON_QUIZ_TOTAL_QUESTIONS} سؤالاً)</span>
                  </button>
                </>
              )}
            </div>
          </footer>
        )}
      </div>
    </div>
  );
};
