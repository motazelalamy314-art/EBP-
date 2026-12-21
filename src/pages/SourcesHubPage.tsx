import React, { useMemo, useRef, useState } from 'react';
import {
  FileUp,
  FileText,
  Sparkles,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ToggleLeft,
  ToggleRight,
  AlertCircle,
  ScanText,
  Square,
  Image as ImageIcon,
  BookOpen,
  Plus,
  Pencil,
  Check,
  X,
  ListPlus,
  FolderTree,
  Video,
  ExternalLink,
  Globe,
  Link2,
  Search,
  ListVideo,
} from 'lucide-react';
import type {
  AppState,
  BranchItem,
  SourceAnalysisReport,
  SourceImageAttachment,
  SourceItem,
  SourceLevel,
  SourceType,
  StudyContextPrefill,
  SubjectId,
} from '../types/study';
import {
  SOURCE_TYPE_LABELS,
  STRICT_ARABIC_SYSTEM_INSTRUCTION,
  addLessonToBranchInTree,
  addSubBranchToTree,
  buildModeSystemPrompt,
  deleteBranchFromTree,
  deleteLessonFromBranchTree,
  detectLinkSourceKind,
  getBranchStats,
  getSourceLevel,
  getSubjectDisplayName,
  hasYouTubePlaylistParam,
  isEnglishStemSubject,
  isStrictArabicSubject,
  isValidHttpUrl,
  isYouTubeUrl,
  mergeManualCurriculum,
  renameBranchInTree,
  renameLessonInBranchTree,
  validateSourceSubmission,
} from '../utils/studyLogic';
import {
  DEFAULT_YOUTUBE_TRANSCRIPT_TIMEOUT_MS,
  YOUTUBE_EXTRACTION_ERROR,
  buildYouTubeSearchSelectionDraft,
  fetchFullYouTubeTranscriptWithChunkProgress,
  fetchYouTubePlaylistFromApi,
  isBareUrlOnlySourceContent,
  parseManualCurriculumOutline,
  parseYouTubeDurationLabel,
  searchYouTubeVideosFromApi,
  type YouTubeChunkProgressInfo,
  type YouTubePlaylistLookupResult,
  type YouTubeVideoListItem,
} from '../utils/sourceLookup';
import {
  compressOcrImageForStorage,
  extractTextFromPdfFile,
  fileToOcrImage,
  parsePageNumberFromLabel,
  renderPdfPageRangeToImages,
  savePdfBlobForSource,
  type PdfExtractionProgress,
} from '../utils/pdfExtractor';
import {
  extractCurriculumFromSources,
  generateStudyContent,
  performOcrOnImages,
  scrapeExternalSourceUrl,
} from '../utils/aiClient';
import { mergeBranchExtractions } from '../utils/sourceAnalysis';
import { MarkdownRenderer } from '../components/MarkdownRenderer';

interface SourcesHubPageProps {
  state: AppState;
  onAddSource: (source: Omit<SourceItem, 'id' | 'createdAt'> & { id?: string }) => SourceItem | void;
  onToggleSourceActive: (sourceId: string) => void;
  onDeleteSource: (sourceId: string) => void;
  onUpdateSubjectCurriculum: (
    subjectId: SubjectId,
    extractedBranches: Array<{ title: string; lessons: string[] }>
  ) => void;
  onSetSubjectBranches: (subjectId: SubjectId, branches: BranchItem[]) => void;
  onToggleAutoSync: (enabled: boolean) => void;
  onLaunchStudyRoom?: (prefill: StudyContextPrefill) => void;
}

export const SourcesHubPage: React.FC<SourcesHubPageProps> = ({
  state,
  onAddSource,
  onToggleSourceActive,
  onDeleteSource,
  onUpdateSubjectCurriculum,
  onSetSubjectBranches,
  onToggleAutoSync,
  onLaunchStudyRoom,
}) => {
  const [selectedSubjectId, setSelectedSubjectId] = useState<SubjectId>(
    state.subjects[0]?.id || 'arabic'
  );
  const [sourceType, setSourceType] = useState<SourceType>('ministry_book');
  const [sourceLevel, setSourceLevel] = useState<SourceLevel>('O-Level');
  const [levelFilter, setLevelFilter] = useState<'all' | SourceLevel>('all');
  const [title, setTitle] = useState<string>('');
  const [rawText, setRawText] = useState<string>('');
  const [externalUrlInput, setExternalUrlInput] = useState<string>('');
  const [scrapedSourceUrl, setScrapedSourceUrl] = useState<string>('');
  const [isScrapingUrl, setIsScrapingUrl] = useState<boolean>(false);
  const [youtubeChunkProgress, setYoutubeChunkProgress] = useState<YouTubeChunkProgressInfo | null>(null);
  const [sourceContentError, setSourceContentError] = useState<string>('');
  const [pageCount, setPageCount] = useState<number | undefined>(undefined);
  const [attachedImages, setAttachedImages] = useState<SourceImageAttachment[]>([]);

  // YouTube Playlist & Collapsible YouTube Search state
  const [playlistData, setPlaylistData] = useState<YouTubePlaylistLookupResult | null>(null);
  const [selectedPlaylistIds, setSelectedPlaylistIds] = useState<string[]>([]);
  const [isExtractingPlaylist, setIsExtractingPlaylist] = useState<boolean>(false);
  const [playlistProgress, setPlaylistProgress] = useState<{
    current: number;
    total: number;
    currentTitle: string;
    succeeded: number;
    failed: number;
  } | null>(null);
  const [playlistFailedNotes, setPlaylistFailedNotes] = useState<string[]>([]);
  const [showYoutubeSearch, setShowYoutubeSearch] = useState<boolean>(false);
  const [youtubeSearchQuery, setYoutubeSearchQuery] = useState<string>('');
  const [isSearchingYoutube, setIsSearchingYoutube] = useState<boolean>(false);
  const [youtubeSearchResults, setYoutubeSearchResults] = useState<YouTubeVideoListItem[]>([]);
  const [hasSearchedYoutube, setHasSearchedYoutube] = useState<boolean>(false);
  const [extractingSearchVideoId, setExtractingSearchVideoId] = useState<string | null>(null);
  const [extractedSearchVideoIds, setExtractedSearchVideoIds] = useState<string[]>([]);
  const [isSearchVideoDraft, setIsSearchVideoDraft] = useState<boolean>(false);

  // PDF progress & warnings
  const [pdfProgress, setPdfProgress] = useState<PdfExtractionProgress | null>(null);
  const [isExtractingPdf, setIsExtractingPdf] = useState<boolean>(false);
  const [scannedWarning, setScannedWarning] = useState<boolean>(false);
  const [lastPdfFile, setLastPdfFile] = useState<File | null>(null);
  const [lastPdfArrayBuffer, setLastPdfArrayBuffer] = useState<ArrayBuffer | null>(null);
  const [ocrStartPage, setOcrStartPage] = useState<number>(1);
  const [ocrEndPage, setOcrEndPage] = useState<number>(10);

  // OCR state
  const [isRunningOcr, setIsRunningOcr] = useState<boolean>(false);
  const [ocrProgress, setOcrProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const ocrCancelRef = useRef<boolean>(false);

  // Curriculum AI extraction & Egyptian study notes state
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const activeAnalysisIdRef = useRef<number>(0);
  const [isGeneratingNotes, setIsGeneratingNotes] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [analysisSummary, setAnalysisSummary] = useState<string>('');
  const [analysisReport, setAnalysisReport] = useState<SourceAnalysisReport | null>(null);
  const [analysisProgress, setAnalysisProgress] = useState<{
    currentSource: number;
    totalSources: number;
    sourceTitle: string;
    detail: string;
    percent: number;
  } | null>(null);
  const [analysisWarning, setAnalysisWarning] = useState<string>('');
  const [failedAnalysisSources, setFailedAnalysisSources] = useState<SourceItem[]>([]);
  const [egyptianStudyNotes, setEgyptianStudyNotes] = useState<{
    sourceTitle: string;
    content: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Manual Branch & Lesson Editor state
  const [newBranchTitle, setNewBranchTitle] = useState<string>('');
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [editingBranchTitle, setEditingBranchTitle] = useState<string>('');
  const [newLessonDrafts, setNewLessonDrafts] = useState<Record<string, string>>({});
  const [openSubBranchInputs, setOpenSubBranchInputs] = useState<Record<string, boolean>>({});
  const [newSubBranchDrafts, setNewSubBranchDrafts] = useState<Record<string, string>>({});
  const [editingLessonTarget, setEditingLessonTarget] = useState<{
    branchId: string;
    lessonId: string;
    title: string;
  } | null>(null);
  const [showOutlineImporter, setShowOutlineImporter] = useState<boolean>(false);
  const [outlineText, setOutlineText] = useState<string>('');
  const [manualNotice, setManualNotice] = useState<string>('');
  const [manualError, setManualError] = useState<string>('');

  const languageSchoolMode = state.settings.languageSchoolMode ?? true;

  const currentSubject = useMemo(
    () => state.subjects.find((s) => s.id === selectedSubjectId) || state.subjects[0],
    [state.subjects, selectedSubjectId]
  );

  const currentSubjectDisplay = getSubjectDisplayName(currentSubject, languageSchoolMode);
  const isCurrentEngStem = isEnglishStemSubject(currentSubject.id, languageSchoolMode);

  const subjectSources = useMemo(
    () => state.sources.filter((s) => s.subjectId === selectedSubjectId),
    [state.sources, selectedSubjectId]
  );

  const oLevelSourcesCount = useMemo(
    () => subjectSources.filter((s) => getSourceLevel(s) === 'O-Level').length,
    [subjectSources]
  );

  const aLevelSourcesCount = useMemo(
    () => subjectSources.filter((s) => getSourceLevel(s) === 'A-Level').length,
    [subjectSources]
  );

  const filteredSubjectSources = useMemo(() => {
    if (levelFilter === 'all') return subjectSources;
    return subjectSources.filter((s) => getSourceLevel(s) === levelFilter);
  }, [subjectSources, levelFilter]);

  const activeSubjectSources = useMemo(
    () => subjectSources.filter((s) => s.active),
    [subjectSources]
  );

  const formatCurriculumErrorMessage = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err || '');
    const upper = raw.toUpperCase();
    if (
      upper.includes('FUNCTION_INVOCATION_TIMEOUT') ||
      upper.includes('GATEWAY_TIMEOUT') ||
      upper.includes('504') ||
      upper.includes('TIMEOUT') ||
      upper.includes('TIMED OUT') ||
      upper.includes('انتهت مهلة')
    ) {
      return 'انتهت مهلة استجابة الخادم أثناء تحليل أحد المصادر (504). تم ضغط النصوص تلقائياً، ويمكنك إعادة المحاولة أو تجربة تحليل مصدر واحد في كل مرة.';
    }
    if (upper.includes('502') || upper.includes('503') || upper.includes('غير متاحة مؤقتاً')) {
      return 'خدمة الذكاء الاصطناعي مشغولة مؤقتاً. انتظر ثوانٍ قليلة ثم اضغط إعادة المحاولة.';
    }
    return raw.trim() || 'حدث خطأ أثناء تحليل المصادر بالذكاء الاصطناعي. يرجى المحاولة مرة أخرى.';
  };

  const runCurriculumAnalysis = async (sourcesToUse: SourceItem[]) => {
    if (sourcesToUse.length === 0) {
      setErrorMsg('يرجى إضافة وتفعيل مصدر واحد على الأقل لهذه المادة قبل التحليل.');
      return;
    }

    const runId = ++activeAnalysisIdRef.current;
    const targetSubjectId = selectedSubjectId;
    const targetSubjectDisplay = currentSubjectDisplay;

    setErrorMsg('');
    setAnalysisWarning('');
    setFailedAnalysisSources([]);
    setStatusMessage('');
    setAnalysisSummary('');
    setAnalysisReport(null);
    setIsAnalyzing(true);
    setAnalysisProgress({
      currentSource: 1,
      totalSources: sourcesToUse.length,
      sourceTitle: sourcesToUse[0].title,
      detail: 'تجهيز الفهرس والعناوين الأساسية...',
      percent: 5,
    });

    try {
      const branchBatches: Array<Array<{ title: string; lessons: string[] }>> = [];
      const summaries: string[] = [];
      const keyConceptsAll: string[] = [];
      const recommendationsAll: string[] = [];
      let totalChunksAnalyzed = 0;
      const failedSources: SourceItem[] = [];
      const partialWarnings: string[] = [];
      let lastErrorMessage = '';

      for (let idx = 0; idx < sourcesToUse.length; idx += 1) {
        if (activeAnalysisIdRef.current !== runId) return;

        const source = sourcesToUse[idx];
        const sourceText = `=== ${source.title} (${SOURCE_TYPE_LABELS[source.type]}) ===\n${source.content}`;
        const basePercent = Math.round((idx / sourcesToUse.length) * 100);
        const stepSpan = Math.round(100 / sourcesToUse.length);

        setAnalysisProgress({
          currentSource: idx + 1,
          totalSources: sourcesToUse.length,
          sourceTitle: source.title,
          detail: `تحليل المصدر ${idx + 1} من ${sourcesToUse.length}...`,
          percent: Math.min(95, Math.max(8, basePercent + 5)),
        });

        let sourceResult:
          | Awaited<ReturnType<typeof extractCurriculumFromSources>>
          | null = null;

        try {
          sourceResult = await extractCurriculumFromSources({
            settings: state.settings,
            subjectId: targetSubjectId,
            subjectNameAr: targetSubjectDisplay,
            languageSchoolMode,
            sourcesText: sourceText,
            compactDigestMaxChars: 7000,
            maxChunks: 2,
            onProgress: ({ currentChunk, totalChunks, label }) => {
              if (activeAnalysisIdRef.current !== runId) return;
              const innerRatio = totalChunks > 0 ? (currentChunk - 0.5) / totalChunks : 0.5;
              setAnalysisProgress({
                currentSource: idx + 1,
                totalSources: sourcesToUse.length,
                sourceTitle: source.title,
                detail: label,
                percent: Math.min(95, Math.round(basePercent + stepSpan * innerRatio)),
              });
            },
          });
        } catch (firstErr) {
          const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr || '');
          const isRetryableTimeout =
            /504|502|503|timeout|timed out|FUNCTION_INVOCATION_TIMEOUT|انتهت مهلة|غير متاحة مؤقتاً/i.test(
              firstMsg
            );

          if (isRetryableTimeout && activeAnalysisIdRef.current === runId) {
            setAnalysisProgress({
              currentSource: idx + 1,
              totalSources: sourcesToUse.length,
              sourceTitle: source.title,
              detail: 'إعادة المحاولة السريعة بملخص فهرس مكثّف...',
              percent: Math.min(95, Math.round(basePercent + stepSpan * 0.55)),
            });
            try {
              sourceResult = await extractCurriculumFromSources({
                settings: state.settings,
                subjectId: targetSubjectId,
                subjectNameAr: targetSubjectDisplay,
                languageSchoolMode,
                sourcesText: sourceText,
                compactDigestMaxChars: 4200,
                maxChunks: 1,
              });
            } catch (retryErr) {
              lastErrorMessage = formatCurriculumErrorMessage(retryErr);
              failedSources.push(source);
            }
          } else {
            lastErrorMessage = formatCurriculumErrorMessage(firstErr);
            failedSources.push(source);
          }
        }

        if (activeAnalysisIdRef.current !== runId) return;

        if (sourceResult) {
          if (sourceResult.branches.length > 0) {
            branchBatches.push(sourceResult.branches);
          }
          if (sourceResult.analysisSummary) {
            summaries.push(sourceResult.analysisSummary);
          }
          if (sourceResult.analysisReport) {
            keyConceptsAll.push(...(sourceResult.analysisReport.keyConcepts || []));
            recommendationsAll.push(...(sourceResult.analysisReport.studyRecommendations || []));
            totalChunksAnalyzed += sourceResult.analysisReport.chunksAnalyzed || 1;
          } else {
            totalChunksAnalyzed += 1;
          }
          if (sourceResult.partialWarning) {
            partialWarnings.push(`${source.title}: ${sourceResult.partialWarning}`);
          }
        }
      }

      if (activeAnalysisIdRef.current !== runId) return;

      const mergedBranches = mergeBranchExtractions(branchBatches);
      setFailedAnalysisSources(failedSources);

      if (mergedBranches.length === 0) {
        if (failedSources.length > 0) {
          setErrorMsg(
            lastErrorMessage ||
              'تعذر تحليل المصادر بسبب انتهاء المهلة أو ضغط الخدمة. اضغط إعادة المحاولة.'
          );
        } else {
          setErrorMsg('لم يتم العثور على فروع أو دروس واضحة داخل المصادر النشطة.');
        }
        return;
      }

      onUpdateSubjectCurriculum(targetSubjectId, mergedBranches);
      const totalLessons = mergedBranches.reduce((sum, b) => sum + b.lessons.length, 0);
      const dedupe = (list: string[], max: number) =>
        Array.from(new Set(list.map((x) => x.trim()).filter(Boolean))).slice(0, max);
      const combinedOverview = dedupe(summaries, 4).join(' ');
      const succeededCount = sourcesToUse.length - failedSources.length;

      setStatusMessage(
        `تم تحليل ${succeededCount} من ${sourcesToUse.length} مصدر بنجاح: استخراج ${mergedBranches.length} فروع و ${totalLessons} درس لمادة ${targetSubjectDisplay}.`
      );
      if (combinedOverview) {
        setAnalysisSummary(combinedOverview);
      }
      setAnalysisReport({
        overview: combinedOverview,
        coverageAssessment: `تم فحص ${succeededCount} من ${sourcesToUse.length} مصادر واستخراج ${mergedBranches.length} فروع و ${totalLessons} درس.`,
        keyConcepts: dedupe(keyConceptsAll, 10),
        studyRecommendations: dedupe(recommendationsAll, 4),
        branchesCount: mergedBranches.length,
        lessonsCount: totalLessons,
        chunksAnalyzed: totalChunksAnalyzed,
      });

      if (failedSources.length > 0) {
        const names = failedSources.map((s) => `«${s.title}»`).join('، ');
        setAnalysisWarning(
          `تعذر استكمال تحليل المصدر: ${names}. يمكنك الضغط على إعادة محاولة المصادر المتبقية.`
        );
      } else if (partialWarnings.length > 0) {
        setAnalysisWarning(partialWarnings.join(' · '));
      }
    } catch (err) {
      if (activeAnalysisIdRef.current !== runId) {
        return;
      }
      setFailedAnalysisSources(sourcesToUse);
      setErrorMsg(formatCurriculumErrorMessage(err));
    } finally {
      if (activeAnalysisIdRef.current === runId) {
        setIsAnalyzing(false);
        setAnalysisProgress(null);
      }
    }
  };

  const runEgyptianStudyNotesForSource = async (targetSource: SourceItem) => {
    if (!targetSource.content.trim()) return;
    setIsGeneratingNotes(true);
    setEgyptianStudyNotes(null);
    try {
      const systemInstruction = buildModeSystemPrompt({
        modeId: 'quick_review',
        basePersona: state.settings.systemInstruction,
        subjectNameAr: currentSubjectDisplay,
        subjectId: selectedSubjectId,
        englishTrack: state.englishTrack,
        isEnglish: selectedSubjectId === 'english',
        languageSchoolMode,
        activeSources: [targetSource],
        lessonTitle: targetSource.title,
      });

      const strictArabicNotes = isStrictArabicSubject(currentSubjectDisplay, selectedSubjectId);
      const userPrompt = strictArabicNotes
        ? `لخّص واشرح محتوى المصدر التالي («${targetSource.title}») لمادة ${currentSubjectDisplay} في مذكرة مذاكرة منظمة بالعامية المصرية الواضحة فقط (ممنوع الفصحى وممنوع أي كلمات إنجليزية أو حروف أجنبية)، مع إبراز أهم الأفكار والنقاط والقواعد وأشهر أسئلة الامتحان المتوقعة. ${STRICT_ARABIC_SYSTEM_INSTRUCTION}`
        : `لخّص واشرح محتوى المصدر التالي ("${targetSource.title}") لمادة ${currentSubjectDisplay} في مذكرة مذاكرة عملية بالعامية المصرية الواضحة مع إبراز أهم الأفكار والنقاط والقوانين وأشهر أسئلة الامتحان المتوقعة.`;

      const res = await generateStudyContent({
        settings: state.settings,
        modeId: 'quick_review',
        systemInstruction,
        userPrompt,
        subjectId: selectedSubjectId,
        subjectNameAr: currentSubjectDisplay,
        activeSources: [targetSource],
        lessonTitle: targetSource.title,
      });

      if (res.text.trim()) {
        setEgyptianStudyNotes({
          sourceTitle: targetSource.title,
          content: res.text.trim(),
        });
      }
    } catch (err) {
      setErrorMsg((prev) =>
        prev
          ? prev
          : err instanceof Error
            ? `تم حفظ المصدر، لكن تعذر توليد مذكرة العامية المصرية: ${err.message}`
            : 'تم حفظ المصدر، لكن تعذر توليد مذكرة المذاكرة.'
      );
    } finally {
      setIsGeneratingNotes(false);
    }
  };

  const isPlaylistMode =
    sourceType === 'playlist' || hasYouTubePlaylistParam(externalUrlInput);

  const handleScrapeUrlPreview = async (urlToFetch: string) => {
    const cleanUrl = urlToFetch.trim();
    if (!isValidHttpUrl(cleanUrl)) {
      setSourceContentError(
        'يرجى إدخال رابط صحيح يبدأ بـ http:// أو https:// (رابط يوتيوب أو قائمة تشغيل أو مقال/موقع خارجي).'
      );
      return;
    }

    if (sourceType === 'playlist' || hasYouTubePlaylistParam(cleanUrl)) {
      setErrorMsg('');
      setSourceContentError('');
      setStatusMessage('');
      setPlaylistFailedNotes([]);
      setPlaylistProgress(null);
      setIsScrapingUrl(true);
      try {
        const res = await fetchYouTubePlaylistFromApi(cleanUrl);
        setSourceType('playlist');
        setPlaylistData(res);
        setSelectedPlaylistIds(res.videos.map((v) => v.videoId));
        if (!title.trim() && res.playlistTitle) {
          setTitle(res.playlistTitle);
        }
        setStatusMessage(
          `تم جلب قائمة التشغيل ("${res.playlistTitle}") بنجاح (${res.videos.length} فيديو). حدد الفيديوهات واضغط "تفريغ وحفظ الفيديوهات المحددة".`
        );
      } catch (err) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'تعذر جلب فيديوهات قائمة التشغيل من يوتيوب.';
        setErrorMsg(msg);
        setSourceContentError(msg);
        setPlaylistData(null);
        setSelectedPlaylistIds([]);
      } finally {
        setIsScrapingUrl(false);
      }
      return;
    }

    if (isYouTubeUrl(cleanUrl)) {
      setErrorMsg('');
      setSourceContentError('');
      setStatusMessage('');
      setYoutubeChunkProgress(null);
      setIsScrapingUrl(true);
      try {
        const yt = await fetchFullYouTubeTranscriptWithChunkProgress(cleanUrl, fetch, {
          timeoutMs: DEFAULT_YOUTUBE_TRANSCRIPT_TIMEOUT_MS,
          onProgress: setYoutubeChunkProgress,
        });
        setSourceType('video_link');
        if (!title.trim()) {
          setTitle(yt.title);
        }
        setRawText(yt.content);
        setScrapedSourceUrl(yt.url);
        const chunksInfo =
          yt.chunksCount && yt.chunksCount > 1
            ? ` (على ${yt.chunksCount} أجزاء زمنية)`
            : '';
        setStatusMessage(
          `تم تفريغ محتوى فيديو اليوتيوب ("${yt.title}")${chunksInfo} بنجاح بعدد ${yt.content.length.toLocaleString('en-US')} حرف. اضغط "حفظ المصدر وتفعيله" لحفظه وشرحه بالعامية المصرية.`
        );
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : typeof err === 'string' && err.trim()
            ? err.trim()
            : YOUTUBE_EXTRACTION_ERROR;
        setErrorMsg(msg);
        setSourceContentError(msg);
        setScrapedSourceUrl('');
      } finally {
        setIsScrapingUrl(false);
        setYoutubeChunkProgress(null);
      }
      return;
    }

    setErrorMsg('');
    setSourceContentError('');
    setStatusMessage('');
    setIsScrapingUrl(true);
    try {
      const scraped = await scrapeExternalSourceUrl(cleanUrl);
      setSourceType('web_article');
      if (!title.trim()) {
        setTitle(scraped.title);
      }
      setRawText(scraped.content);
      setScrapedSourceUrl(scraped.url);
      setStatusMessage(
        `تم جلب نص المقال بنجاح من (${new URL(scraped.url).hostname}) بعدد ${scraped.content.length.toLocaleString('en-US')} حرف. يمكنك مراجعته أو الضغط على "حفظ المصدر وتفعيله".`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'تعذر جلب النص من الرابط الخارجي.';
      setErrorMsg(msg);
      setSourceContentError(msg);
    } finally {
      setIsScrapingUrl(false);
    }
  };

  const handleToggleSelectAllPlaylist = () => {
    if (!playlistData) return;
    if (selectedPlaylistIds.length === playlistData.videos.length) {
      setSelectedPlaylistIds([]);
    } else {
      setSelectedPlaylistIds(playlistData.videos.map((v) => v.videoId));
    }
  };

  const handleTogglePlaylistVideo = (videoId: string) => {
    setSelectedPlaylistIds((prev) =>
      prev.includes(videoId) ? prev.filter((id) => id !== videoId) : [...prev, videoId]
    );
  };

  const handleExtractSelectedPlaylistVideos = async () => {
    if (!playlistData || selectedPlaylistIds.length === 0 || isExtractingPlaylist) {
      return;
    }

    const selectedVideos = playlistData.videos.filter((v) =>
      selectedPlaylistIds.includes(v.videoId)
    );
    if (selectedVideos.length === 0) return;

    setErrorMsg('');
    setSourceContentError('');
    setStatusMessage('');
    setPlaylistFailedNotes([]);
    setIsExtractingPlaylist(true);

    let succeeded = 0;
    let failed = 0;
    const failures: string[] = [];

    try {
      for (let idx = 0; idx < selectedVideos.length; idx += 1) {
        const video = selectedVideos[idx];
        setPlaylistProgress({
          current: idx + 1,
          total: selectedVideos.length,
          currentTitle: video.title,
          succeeded,
          failed,
        });

        try {
          const yt = await fetchFullYouTubeTranscriptWithChunkProgress(video.url, fetch, {
            timeoutMs: DEFAULT_YOUTUBE_TRANSCRIPT_TIMEOUT_MS,
            durationSeconds: parseYouTubeDurationLabel(video.duration),
            onProgress: setYoutubeChunkProgress,
          });
          const nextId = `src_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const finalTitle = (yt.title || '').trim() || video.title;
          const draft: Omit<SourceItem, 'id' | 'createdAt'> & { id?: string } = {
            id: nextId,
            subjectId: selectedSubjectId,
            title: finalTitle,
            type: 'video_link',
            level: sourceLevel,
            content: yt.content,
            sourceUrl: yt.url || video.url,
            charCount: yt.content.length,
            active: true,
          };
          onAddSource(draft);
          succeeded += 1;
        } catch (err) {
          failed += 1;
          const reason =
            err instanceof Error && err.message.trim()
              ? err.message.trim()
              : typeof err === 'string' && err.trim()
              ? err.trim()
              : YOUTUBE_EXTRACTION_ERROR;
          failures.push(`${video.title}: ${reason}`);
        }

        setPlaylistProgress({
          current: idx + 1,
          total: selectedVideos.length,
          currentTitle: video.title,
          succeeded,
          failed,
        });
      }

      setPlaylistFailedNotes(failures);
      if (succeeded > 0) {
        setStatusMessage(
          `تم تفريغ وحفظ ${succeeded} من أصل ${selectedVideos.length} فيديو في مادة ${currentSubjectDisplay} كمصادر نصية مفرغة.${
            failed > 0 ? ` تعذر تفريغ ${failed} فيديو.` : ''
          }`
        );
      } else if (failures.length > 0) {
        setErrorMsg(failures[0]);
      }
    } finally {
      setIsExtractingPlaylist(false);
      setYoutubeChunkProgress(null);
    }
  };

  const handleSearchYouTube = async () => {
    const query = youtubeSearchQuery.trim();
    if (!query || isSearchingYoutube) return;

    setErrorMsg('');
    setSourceContentError('');
    setIsSearchingYoutube(true);
    setHasSearchedYoutube(true);
    try {
      const results = await searchYouTubeVideosFromApi(query);
      setYoutubeSearchResults(results);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : 'تعذر البحث على يوتيوب حالياً.'
      );
      setYoutubeSearchResults([]);
    } finally {
      setIsSearchingYoutube(false);
    }
  };

  const handleExtractSearchVideo = async (video: YouTubeVideoListItem) => {
    if (extractingSearchVideoId) return;

    const initialDraft = buildYouTubeSearchSelectionDraft(video);
    setErrorMsg('');
    setSourceContentError('');
    setStatusMessage('');
    setSourceType(initialDraft.sourceType);
    setExternalUrlInput(initialDraft.externalUrlInput);
    setTitle(initialDraft.title);
    setScrapedSourceUrl('');
    setIsSearchVideoDraft(true);
    setYoutubeChunkProgress(null);
    setExtractingSearchVideoId(video.videoId);
    try {
      const yt = await fetchFullYouTubeTranscriptWithChunkProgress(video.url, fetch, {
        timeoutMs: DEFAULT_YOUTUBE_TRANSCRIPT_TIMEOUT_MS,
        durationSeconds: parseYouTubeDurationLabel(video.duration),
        onProgress: setYoutubeChunkProgress,
      });
      const populatedDraft = buildYouTubeSearchSelectionDraft(video, yt);
      setSourceType(populatedDraft.sourceType);
      setExternalUrlInput(populatedDraft.externalUrlInput);
      setTitle(populatedDraft.title);
      setRawText(populatedDraft.rawText);
      setScrapedSourceUrl(populatedDraft.scrapedSourceUrl);
      setIsSearchVideoDraft(true);
      setExtractedSearchVideoIds((prev) =>
        prev.includes(video.videoId) ? prev : [...prev, video.videoId]
      );
      const chunksInfo =
        yt.chunksCount && yt.chunksCount > 1
          ? ` (على ${yt.chunksCount} أجزاء زمنية)`
          : '';
      setStatusMessage(
        `تم تفريغ النص الحرفي لفيديو "${populatedDraft.title}"${chunksInfo} (${populatedDraft.rawText.length.toLocaleString('en-US')} حرف) داخل خانة محتوى المصدر. راجعه أو عدّله واختر المادة/الدرس ثم اضغط "حفظ المصدر وتفعيله".`
      );
    } catch (err) {
      const msg =
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : typeof err === 'string' && err.trim()
          ? err.trim()
          : YOUTUBE_EXTRACTION_ERROR;
      setErrorMsg(msg);
      setSourceContentError(msg);
    } finally {
      setExtractingSearchVideoId(null);
      setYoutubeChunkProgress(null);
    }
  };

  const runImageFilesOcr = async (imageFiles: File[]) => {
    setErrorMsg('');
    setIsRunningOcr(true);
    ocrCancelRef.current = false;
    setOcrProgress({ current: 0, total: imageFiles.length, label: 'جاري تجهيز الصور للـ OCR...' });

    const extractedParts: string[] = [];
    try {
      // Process 2 images per batch for speed and accuracy
      const batchSize = 2;
      for (let i = 0; i < imageFiles.length; i += batchSize) {
        if (ocrCancelRef.current) break;
        const batchFiles = imageFiles.slice(i, i + batchSize);
        const payloads = await Promise.all(batchFiles.map((f) => fileToOcrImage(f)));

        const storedAttachments: SourceImageAttachment[] = await Promise.all(
          payloads.map(async (p, idx) => ({
            id: `img_${Date.now()}_${i + idx}_${Math.random().toString(36).slice(2, 6)}`,
            label: p.label,
            dataUrl: await compressOcrImageForStorage(p, 960, 0.68),
            pageNumber: parsePageNumberFromLabel(p.label),
          }))
        );
        setAttachedImages((prev) => [...prev, ...storedAttachments].slice(0, 6));

        setOcrProgress({
          current: Math.min(i + batchFiles.length, imageFiles.length),
          total: imageFiles.length,
          label: `جاري استخراج النص بالـ OCR (${batchFiles.map((f) => f.name).join('، ')})`,
        });

        const text = await performOcrOnImages({
          settings: state.settings,
          subjectId: selectedSubjectId,
          subjectNameAr: currentSubjectDisplay,
          images: payloads,
        });

        if (text) {
          extractedParts.push(text);
          setRawText((prev) => (prev.trim() ? `${prev.trim()}\n\n${text}` : text));
        }
      }

      if (extractedParts.length > 0) {
        setStatusMessage(
          `تم استخراج النص بنجاح عبر OCR من ${imageFiles.length} ${
            imageFiles.length === 1 ? 'صورة' : 'صور'
          } وإرفاق الصور للربط البصري مع الشرح. يمكنك مراجعته أو حفظه كمصدر.`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'حدث خطأ أثناء تشغيل خاصية OCR على الصور.'
      );
    } finally {
      setIsRunningOcr(false);
      setOcrProgress(null);
    }
  };

  const handleRunScannedPdfOcr = async () => {
    if (!lastPdfFile) return;

    const total = pageCount || 1;
    const safeStart = Math.max(1, Math.min(total, ocrStartPage));
    const safeEnd = Math.max(safeStart, Math.min(total, ocrEndPage));
    const rangeCount = safeEnd - safeStart + 1;

    setErrorMsg('');
    setStatusMessage('');
    setIsRunningOcr(true);
    ocrCancelRef.current = false;

    const extractedPages: string[] = [];
    const batchSize = 2;

    try {
      for (let page = safeStart; page <= safeEnd; page += batchSize) {
        if (ocrCancelRef.current) break;
        const batchEnd = Math.min(safeEnd, page + batchSize - 1);

        setOcrProgress({
          current: batchEnd - safeStart + 1,
          total: rangeCount,
          label: `جاري تحويل وقراءة OCR للصفحات ${page} إلى ${batchEnd} من أصل ${safeEnd}...`,
        });

        const pageImages = await renderPdfPageRangeToImages(lastPdfFile, {
          startPage: page,
          endPage: batchEnd,
          scale: 1.6,
        });

        if (ocrCancelRef.current) break;

        const storedAttachments: SourceImageAttachment[] = await Promise.all(
          pageImages.map(async (p, idx) => ({
            id: `pdfimg_${Date.now()}_${page + idx}_${Math.random().toString(36).slice(2, 6)}`,
            label: p.label,
            dataUrl: await compressOcrImageForStorage(p, 960, 0.68),
            pageNumber: parsePageNumberFromLabel(p.label) ?? page + idx,
          }))
        );
        setAttachedImages((prev) => [...prev, ...storedAttachments].slice(0, 6));

        const text = await performOcrOnImages({
          settings: state.settings,
          subjectId: selectedSubjectId,
          subjectNameAr: currentSubjectDisplay,
          images: pageImages,
        });

        if (text) {
          extractedPages.push(text);
          setRawText((prev) => (prev.trim() ? `${prev.trim()}\n\n${text}` : text));
        }
      }

      if (extractedPages.length > 0) {
        setScannedWarning(false);
        setStatusMessage(
          `اكتمل استخراج النص بالـ OCR للصفحات (${safeStart}–${safeEnd}). اضغط "حفظ المصدر وتفعيله" ثم "تحليل المصادر".`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر إكمال OCR لملف PDF المصوّر.'
      );
    } finally {
      setIsRunningOcr(false);
      setOcrProgress(null);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setErrorMsg('');
    setStatusMessage('');
    setScannedWarning(false);
    setPageCount(undefined);
    setLastPdfFile(null);
    setLastPdfArrayBuffer(null);
    setIsSearchVideoDraft(false);

    const imageExts = ['png', 'jpg', 'jpeg', 'webp'];
    const allImages = files.every((f) => {
      const ext = f.name.split('.').pop()?.toLowerCase() || '';
      return imageExts.includes(ext);
    });

    if (allImages) {
      if (!title.trim()) {
        setTitle(
          files.length === 1
            ? files[0].name.replace(/\.[^/.]+$/, '')
            : `صور منهج ${currentSubjectDisplay} (${files.length})`
        );
      }
      await runImageFilesOcr(files);
      e.target.value = '';
      return;
    }

    const file = files[0];
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^/.]+$/, ''));
    }

    if (ext === 'pdf') {
      setIsExtractingPdf(true);
      setPdfProgress({ currentPage: 0, totalPages: 0, charCount: 0 });
      try {
        const rawPdfBytes = await file.slice().arrayBuffer();
        const result = await extractTextFromPdfFile(file, (progress) => {
          setPdfProgress(progress);
        });
        setRawText(result.text);
        setPageCount(result.pageCount);
        setLastPdfFile(file);
        setLastPdfArrayBuffer(rawPdfBytes);
        setOcrStartPage(1);
        setOcrEndPage(Math.min(result.pageCount, 15));
        if (result.isLikelyScanned) {
          setScannedWarning(true);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? `تعذر قراءة ملف PDF: ${err.message}`
            : 'حدث خطأ أثناء استخراج النص من ملف PDF.'
        );
      } finally {
        setIsExtractingPdf(false);
      }
    } else if (['txt', 'md', 'csv', 'json'].includes(ext)) {
      try {
        const text = await file.text();
        setRawText(text);
      } catch {
        setErrorMsg('تعذر قراءة الملف النصي.');
      }
    } else {
      setErrorMsg(
        'صيغة الملف غير مدعومة. الصيغ المدعومة: PDF, PNG, JPG, JPEG, WEBP, TXT, MD, CSV, JSON.'
      );
    }

    e.target.value = '';
  };

  const handleSaveSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    setIsSaving(true);
    setErrorMsg('');
    setSourceContentError('');
    setStatusMessage('');

    try {
      if (sourceType === 'playlist' || hasYouTubePlaylistParam(externalUrlInput)) {
        if (playlistData && selectedPlaylistIds.length > 0) {
          await handleExtractSelectedPlaylistVideos();
        } else {
          await handleScrapeUrlPreview(externalUrlInput || rawText);
        }
        return;
      }

      const trimmedInput = rawText.trim() || externalUrlInput.trim();
      const isLinkType =
        sourceType === 'video_link' ||
        sourceType === 'video_article' ||
        sourceType === 'web_article';

      let effectiveType: SourceType = sourceType;
      let effectiveTitle = title.trim();
      let effectiveContent = rawText.trim();
      let effectiveSourceUrl = scrapedSourceUrl.trim() || undefined;
      let shouldAutoRunWebPipeline = false;

      if (isLinkType || isValidHttpUrl(trimmedInput)) {
        if (!trimmedInput) {
          const msg =
            sourceType === 'video_link'
              ? 'يرجى إدخال رابط فيديو أو مقال/موقع خارجي صحيح في خانة محتوى المصدر (يبدأ بـ http:// أو https://)'
              : 'يرجى إدخال رابط الموقع/المقال أو نصه المستخرج في خانة محتوى المصدر.';
          setSourceContentError(msg);
          setErrorMsg(msg);
          return;
        }

        if (isValidHttpUrl(trimmedInput)) {
          const linkKind = detectLinkSourceKind(trimmedInput);
          if (linkKind === 'youtube') {
            setStatusMessage('');
            setYoutubeChunkProgress(null);
            setIsScrapingUrl(true);
            try {
              const yt = await fetchFullYouTubeTranscriptWithChunkProgress(trimmedInput, fetch, {
                timeoutMs: DEFAULT_YOUTUBE_TRANSCRIPT_TIMEOUT_MS,
                onProgress: setYoutubeChunkProgress,
              });
              effectiveType = 'video_link';
              effectiveTitle = effectiveTitle || yt.title;
              effectiveContent = yt.content;
              effectiveSourceUrl = yt.url;
              shouldAutoRunWebPipeline = true;
            } catch (err) {
              const msg =
                err instanceof Error && err.message.trim()
                  ? err.message.trim()
                  : typeof err === 'string' && err.trim()
                  ? err.trim()
                  : YOUTUBE_EXTRACTION_ERROR;
              setSourceContentError(msg);
              setErrorMsg(msg);
              return;
            } finally {
              setIsScrapingUrl(false);
              setYoutubeChunkProgress(null);
            }
          } else if (linkKind === 'web_article') {
            setIsScrapingUrl(true);
            try {
              const scraped = await scrapeExternalSourceUrl(trimmedInput);
              effectiveType = 'web_article';
              effectiveTitle = effectiveTitle || scraped.title;
              effectiveContent = scraped.content;
              effectiveSourceUrl = scraped.url;
              shouldAutoRunWebPipeline = true;
            } catch (err) {
              const msg =
                err instanceof Error ? err.message : 'تعذر استخراج النص من الرابط الخارجي.';
              setSourceContentError(msg);
              setErrorMsg(msg);
              return;
            } finally {
              setIsScrapingUrl(false);
            }
          }
        } else if (
          effectiveType === 'video_link' &&
          effectiveSourceUrl &&
          isYouTubeUrl(effectiveSourceUrl) &&
          effectiveContent &&
          !isBareUrlOnlySourceContent(effectiveContent)
        ) {
          shouldAutoRunWebPipeline = !isSearchVideoDraft;
        } else if (sourceType === 'video_link') {
          const msg =
            'يرجى إدخال رابط فيديو صحيح أو رابط مقال خارجي في خانة محتوى المصدر (يبدأ بـ http:// أو https://)';
          setSourceContentError(msg);
          setErrorMsg(msg);
          return;
        } else if (effectiveType === 'web_article' && effectiveSourceUrl) {
          shouldAutoRunWebPipeline = true;
        }
      }

      const validation = validateSourceSubmission({
        title: effectiveTitle,
        type: effectiveType,
        content: effectiveContent,
        sourceUrl: effectiveSourceUrl,
        hasImages: attachedImages.length > 0,
      });
      if (!validation.ok) {
        if (validation.field === 'content') {
          setSourceContentError(validation.message);
        }
        setErrorMsg(validation.message);
        return;
      }

      const { cleanTitle, cleanContent } = validation;
      const pdfPayloadToPersist: Blob | ArrayBuffer | null =
        lastPdfFile || lastPdfArrayBuffer;
      const nextSourceId = `src_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      let savedPdfBlob = false;
      if (pdfPayloadToPersist) {
        try {
          await savePdfBlobForSource(nextSourceId, pdfPayloadToPersist, cleanTitle);
          savedPdfBlob = true;
        } catch {
          savedPdfBlob = false;
        }
      }

      const newSourceDraft: Omit<SourceItem, 'id' | 'createdAt'> & { id?: string } = {
        id: nextSourceId,
        subjectId: selectedSubjectId,
        title: cleanTitle,
        type: effectiveType,
        level: sourceLevel,
        content: cleanContent || `[صور مرفقة: ${attachedImages.map((img) => img.label).join('، ')}]`,
        sourceUrl: effectiveSourceUrl,
        images: attachedImages.length > 0 ? attachedImages : undefined,
        charCount: cleanContent.length,
        pageCount,
        hasPdfBlob: savedPdfBlob || undefined,
        active: true,
      };

      const createdSource = onAddSource(newSourceDraft);
      const finalSourceId = createdSource?.id || nextSourceId;
      if (pdfPayloadToPersist && (!savedPdfBlob || finalSourceId !== nextSourceId)) {
        try {
          await savePdfBlobForSource(finalSourceId, pdfPayloadToPersist, cleanTitle);
          savedPdfBlob = true;
        } catch {
          // Initial save under nextSourceId / cleanTitle already preserved if available
        }
      }

      setTitle('');
      setRawText('');
      setExternalUrlInput('');
      setScrapedSourceUrl('');
      setSourceContentError('');
      setPageCount(undefined);
      setAttachedImages([]);
      setPdfProgress(null);
      setScannedWarning(false);
      setLastPdfFile(null);
      setLastPdfArrayBuffer(null);
      setIsSearchVideoDraft(false);
      setStatusMessage(
        savedPdfBlob
          ? `تمت إضافة "${cleanTitle}" (${sourceLevel}) وحفظ صفحات الـ PDF لعرضها تفاعلياً مع الشرح لمادة ${currentSubjectDisplay}.`
          : `تمت إضافة "${cleanTitle}" (${sourceLevel}) وتفعيله كمصدر لمادة ${currentSubjectDisplay}.`
      );
      setIsSaving(false);

      const syntheticNewSource: SourceItem = {
        ...newSourceDraft,
        id: finalSourceId,
        createdAt: createdSource?.createdAt || new Date().toISOString(),
      };

      if (shouldAutoRunWebPipeline || state.settings.autoSyncSources) {
        const syntheticList: SourceItem[] = [...activeSubjectSources, syntheticNewSource];
        await runCurriculumAnalysis(syntheticList);
      }

      if (shouldAutoRunWebPipeline) {
        await runEgyptianStudyNotesForSource(syntheticNewSource);
      }
    } finally {
      setIsSaving(false);
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            مصادر المنهج والـ OCR الذكي
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            ارفع كتب الوزارة (PDF نصي أو مصوّر) أو صور الصفحات (OCR) ثم حللها لاستخراج الفروع والدروس بدقة
          </p>
        </div>

        {/* Auto-sync toggle */}
        <button
          type="button"
          onClick={() => onToggleAutoSync(!state.settings.autoSyncSources)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-500/50 transition-colors shrink-0"
        >
          {state.settings.autoSyncSources ? (
            <ToggleRight className="w-5 h-5 text-emerald-500" />
          ) : (
            <ToggleLeft className="w-5 h-5 text-slate-400" />
          )}
          <span>مزامنة تلقائية للفروع عند الإضافة</span>
        </button>
      </header>

      {/* Subject Filter Bar */}
      <section aria-label="اختيار المادة" className="flex flex-wrap gap-2">
        {state.subjects.map((sub) => {
          const count = state.sources.filter((s) => s.subjectId === sub.id).length;
          const active = selectedSubjectId === sub.id;
          const displayName = getSubjectDisplayName(sub, languageSchoolMode);
          const isEngStem = isEnglishStemSubject(sub.id, languageSchoolMode);
          return (
            <button
              key={sub.id}
              type="button"
              onClick={() => {
                activeAnalysisIdRef.current += 1;
                setIsAnalyzing(false);
                setSelectedSubjectId(sub.id);
                setLevelFilter('all');
                setErrorMsg('');
                setSourceContentError('');
                setStatusMessage('');
                setAttachedImages([]);
                setAnalysisSummary('');
                setAnalysisReport(null);
                setEgyptianStudyNotes(null);
                setManualNotice('');
                setManualError('');
                setEditingBranchId(null);
                setEditingLessonTarget(null);
                setPlaylistData(null);
                setSelectedPlaylistIds([]);
                setPlaylistProgress(null);
                setPlaylistFailedNotes([]);
                setYoutubeSearchResults([]);
                setHasSearchedYoutube(false);
                setExtractedSearchVideoIds([]);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap ${
                active
                  ? 'bg-indigo-600 border-indigo-500 text-white'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-indigo-500/50'
              }`}
            >
              <bdi dir={isEngStem ? 'ltr' : 'rtl'}>{displayName}</bdi>{' '}
              <span className="font-mono tabular-nums opacity-75">({count})</span>
            </button>
          );
        })}
      </section>

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs sm:text-sm text-red-600 dark:text-red-400 flex flex-wrap items-center justify-between gap-2.5"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          {failedAnalysisSources.length > 0 && !isAnalyzing && (
            <button
              type="button"
              onClick={() => runCurriculumAnalysis(failedAnalysisSources)}
              className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-500 transition-colors whitespace-nowrap"
            >
              إعادة المحاولة
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Add Source Form + OCR Ingestion */}
        <form
          onSubmit={handleSaveSource}
          className="interactive-card lg:col-span-6 p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              إضافة مصدر لمادة:{' '}
              <bdi dir={isCurrentEngStem ? 'ltr' : 'rtl'}>{currentSubjectDisplay}</bdi>
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="source-title"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                عنوان المصدر
              </label>
              <input
                id="source-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: كتاب الوزارة - الترم الأول"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label
                htmlFor="source-type"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                نوع المصدر
              </label>
              <select
                id="source-type"
                value={sourceType}
                onChange={(e) => {
                  const nextType = e.target.value as SourceType;
                  setSourceType(nextType);
                  setSourceContentError('');
                  setErrorMsg('');
                  if (nextType !== 'playlist') {
                    setPlaylistData(null);
                    setSelectedPlaylistIds([]);
                    setPlaylistProgress(null);
                    setPlaylistFailedNotes([]);
                  }
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="ministry_book">كتاب الوزارة</option>
                <option value="summary_sheet">ملزمة / تلخيص</option>
                <option value="video_article">رابط فيديو / مقال</option>
                <option value="video_link">لينك فيديو</option>
                <option value="playlist">قائمة تشغيل</option>
                <option value="web_article">مقال / موقع خارجي</option>
              </select>
            </div>
          </div>

          {/* Source Level Selector (O-Level vs A-Level) */}
          <div>
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              مستوى المصدر الدراسي
            </span>
            <div
              role="group"
              aria-label="مستوى المصدر الدراسي"
              className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            >
              {(
                [
                  { id: 'O-Level', label: 'O-Level (مستوى عادي)' },
                  { id: 'A-Level', label: 'A-Level (مستوى رفيع / متقدم)' },
                ] as const
              ).map((opt) => {
                const active = sourceLevel === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSourceLevel(opt.id)}
                    className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? opt.id === 'A-Level'
                          ? 'bg-amber-600 text-white'
                          : 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Multi-format File & Image OCR Upload */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col items-center justify-center p-4 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 hover:border-indigo-500 cursor-pointer transition-colors text-center">
              <FileUp className="w-6 h-6 text-indigo-500 mb-1.5" />
              <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200">
                رفع PDF أو ملف نصي
              </span>
              <span className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                PDF, TXT, MD, CSV, JSON
              </span>
              <input
                type="file"
                accept=".pdf,.txt,.md,.csv,.json"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>

            <label className="flex flex-col items-center justify-center p-4 rounded-xl border-2 border-dashed border-indigo-400/50 dark:border-indigo-500/40 bg-indigo-50/50 dark:bg-indigo-950/20 hover:border-indigo-500 cursor-pointer transition-colors text-center">
              <ImageIcon className="w-6 h-6 text-indigo-500 mb-1.5" />
              <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200">
                رفع صور لاستخراج OCR
              </span>
              <span className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                PNG, JPG, WEBP (صور متعددة)
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp"
                multiple
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
          </div>

          {/* Quick URL Importer (YouTube Video + Playlist + YouTube Search + Any External Website / Article) */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="source-url-input"
                className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5 text-indigo-500" />
                <span>استيراد من رابط ويب (يوتيوب أو قائمة تشغيل أو مقال تعليمي)</span>
              </label>

              {isValidHttpUrl(externalUrlInput) && (
                hasYouTubePlaylistParam(externalUrlInput) ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30">
                    <ListVideo className="w-3 h-3" />
                    <span>قائمة تشغيل يوتيوب</span>
                  </span>
                ) : isYouTubeUrl(externalUrlInput) ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30">
                    <Video className="w-3 h-3" />
                    <span>فيديو يوتيوب</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30">
                    <Globe className="w-3 h-3" />
                    <span>مقال / موقع خارجي</span>
                  </span>
                )
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                id="source-url-input"
                type="url"
                dir="ltr"
                value={externalUrlInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setExternalUrlInput(val);
                  setScrapedSourceUrl('');
                  setIsSearchVideoDraft(false);
                  if (sourceContentError) setSourceContentError('');
                  if (isValidHttpUrl(val)) {
                    if (hasYouTubePlaylistParam(val)) {
                      setSourceType('playlist');
                    } else {
                      setSourceType(isYouTubeUrl(val) ? 'video_link' : 'web_article');
                    }
                    setRawText(val);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    if (isValidHttpUrl(externalUrlInput)) {
                      void handleScrapeUrlPreview(externalUrlInput);
                    }
                  }
                }}
                placeholder={
                  isPlaylistMode
                    ? 'https://www.youtube.com/playlist?list=...'
                    : 'https://moe.gov.eg/... أو https://www.youtube.com/watch?v=...'
                }
                className="min-w-[200px] flex-1 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                disabled={isScrapingUrl || isExtractingPlaylist || !isValidHttpUrl(externalUrlInput)}
                onClick={() => handleScrapeUrlPreview(externalUrlInput)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors shrink-0"
              >
                {isScrapingUrl ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>
                      {isPlaylistMode
                        ? 'جاري جلب القائمة...'
                        : 'جاري الجلب...'}
                    </span>
                  </>
                ) : (
                  <>
                    {isPlaylistMode ? (
                      <ListVideo className="w-3.5 h-3.5" />
                    ) : (
                      <Globe className="w-3.5 h-3.5" />
                    )}
                    <span>{isPlaylistMode ? 'جلب فيديوهات القائمة' : 'جلب النص من الرابط'}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                aria-expanded={showYoutubeSearch}
                onClick={() => setShowYoutubeSearch((prev) => !prev)}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border transition-colors shrink-0 ${
                  showYoutubeSearch
                    ? 'bg-rose-600 text-white border-rose-500'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-rose-500/60'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span>البحث على اليوتيوب</span>
              </button>
            </div>

            {/* Collapsible YouTube Lesson Search Panel */}
            {showYoutubeSearch && (
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="youtube-lesson-search-input"
                    type="text"
                    value={youtubeSearchQuery}
                    onChange={(e) => setYoutubeSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        void handleSearchYouTube();
                      }
                    }}
                    placeholder="ادخل الدرس المراد البحث عنه"
                    className="flex-1 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                  <button
                    type="button"
                    disabled={isSearchingYoutube || !youtubeSearchQuery.trim()}
                    onClick={handleSearchYouTube}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-rose-600 text-white hover:bg-rose-500 disabled:opacity-50 transition-colors shrink-0"
                  >
                    {isSearchingYoutube ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>جاري البحث...</span>
                      </>
                    ) : (
                      <>
                        <Search className="w-3.5 h-3.5" />
                        <span>بحث</span>
                      </>
                    )}
                  </button>
                </div>

                {isSearchingYoutube && (
                  <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-rose-500" />
                    <span>جاري البحث عن دروس الفيديو على يوتيوب...</span>
                  </div>
                )}

                {!isSearchingYoutube && hasSearchedYoutube && youtubeSearchResults.length === 0 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-2">
                    لم يتم العثور على نتائج مطابقة. جرّب صياغة اسم الدرس بشكل أوضح.
                  </p>
                )}

                {!isSearchingYoutube && youtubeSearchResults.length > 0 && (
                  <div className="max-h-80 overflow-y-auto space-y-2 pr-0.5">
                    {youtubeSearchResults.map((video) => {
                      const isExtractingThis = extractingSearchVideoId === video.videoId;
                      const isExtracted = extractedSearchVideoIds.includes(video.videoId);
                      return (
                        <div
                          key={video.videoId}
                          className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center gap-3"
                        >
                          <img
                            src={video.thumbnail}
                            alt={video.title}
                            loading="lazy"
                            className="w-28 h-16 rounded-md object-cover bg-slate-200 dark:bg-slate-800 shrink-0"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-xs font-bold text-slate-900 dark:text-white line-clamp-2">
                              {video.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>{video.channelName}</span>
                              {video.duration && (
                                <span
                                  dir="ltr"
                                  className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 font-mono tabular-nums"
                                >
                                  {video.duration}
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={Boolean(extractingSearchVideoId)}
                            onClick={() => handleExtractSearchVideo(video)}
                            className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors shrink-0 ${
                              isExtracted
                                ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 hover:bg-emerald-600/25'
                                : 'bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50'
                            }`}
                          >
                            {isExtractingThis ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>جاري جلب النص المفرغ من الفيديو...</span>
                              </>
                            ) : isExtracted ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>تم التفريغ للمراجعة</span>
                              </>
                            ) : (
                              <>
                                <FileText className="w-3.5 h-3.5" />
                                <span>تفريغ النص للمراجعة</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Playlist Videos Checklist + Sequential Extraction */}
            {playlistData && (
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-indigo-500/30 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {playlistData.playlistTitle}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      تم تحديد {selectedPlaylistIds.length} من {playlistData.videos.length} فيديو
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={
                        playlistData.videos.length > 0 &&
                        selectedPlaylistIds.length === playlistData.videos.length
                      }
                      onChange={handleToggleSelectAllPlaylist}
                      disabled={isExtractingPlaylist}
                      className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>تحديد الكل</span>
                  </label>
                </div>

                <div className="max-h-64 overflow-y-auto space-y-1.5 pr-0.5">
                  {playlistData.videos.map((video, idx) => {
                    const checked = selectedPlaylistIds.includes(video.videoId);
                    return (
                      <label
                        key={video.videoId}
                        className={`flex items-start gap-2.5 p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'bg-indigo-500/5 border-indigo-500/30 text-slate-900 dark:text-white'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleTogglePlaylistVideo(video.videoId)}
                          disabled={isExtractingPlaylist}
                          className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold line-clamp-1">
                            {idx + 1}. {video.title}
                          </p>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>{video.channelName}</span>
                            {video.duration && (
                              <span dir="ltr" className="font-mono tabular-nums">
                                {video.duration}
                              </span>
                            )}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>

                {playlistProgress && (
                  <div className="p-2.5 rounded-lg bg-indigo-500/10 border border-indigo-500/30 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2 font-semibold text-indigo-700 dark:text-indigo-300">
                      <span className="flex items-center gap-1.5 min-w-0">
                        {isExtractingPlaylist ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        )}
                        <span className="truncate">
                          {isExtractingPlaylist
                            ? `جاري تفريغ الفيديو ${playlistProgress.current} من ${playlistProgress.total}...`
                            : `اكتمل: ${playlistProgress.succeeded} نجاح${
                                playlistProgress.failed > 0
                                  ? ` · ${playlistProgress.failed} تعذر`
                                  : ''
                              }`}
                        </span>
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        {playlistProgress.current}/{playlistProgress.total}
                      </span>
                    </div>
                    {isExtractingPlaylist && playlistProgress.currentTitle && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                        {playlistProgress.currentTitle}
                      </p>
                    )}
                    <div className="w-full h-1.5 rounded-full bg-indigo-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-indigo-600 transition-all duration-200"
                        style={{
                          width: `${
                            playlistProgress.total > 0
                              ? Math.round((playlistProgress.current / playlistProgress.total) * 100)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {playlistFailedNotes.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200 space-y-1">
                    <p className="font-bold">فيديوهات تعذر تفريغها:</p>
                    <ul className="list-disc list-inside space-y-0.5">
                      {playlistFailedNotes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <button
                  type="button"
                  disabled={
                    selectedPlaylistIds.length === 0 || isExtractingPlaylist || isScrapingUrl
                  }
                  onClick={handleExtractSelectedPlaylistVideos}
                  className="w-full inline-flex items-center justify-center gap-2 py-2 px-3.5 rounded-lg text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors"
                >
                  {isExtractingPlaylist ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>
                        {playlistProgress
                          ? `جاري تفريغ الفيديو ${playlistProgress.current} من ${playlistProgress.total}...`
                          : 'جاري تفريغ الفيديوهات...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <ListVideo className="w-3.5 h-3.5" />
                      <span>تفريغ وحفظ الفيديوهات المحددة</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {((isScrapingUrl && (isYouTubeUrl(externalUrlInput) || isYouTubeUrl(rawText)) && !isPlaylistMode) ||
              Boolean(extractingSearchVideoId) ||
              Boolean(youtubeChunkProgress)) && (
              <div
                role="status"
                aria-live="polite"
                className="p-2.5 rounded-lg bg-indigo-500/10 border border-indigo-500/30 text-xs font-semibold text-indigo-700 dark:text-indigo-300 flex items-start gap-2"
              >
                <Loader2 className="w-4 h-4 animate-spin shrink-0 mt-0.5" />
                <div>
                  <p>{youtubeChunkProgress?.statusText || 'جاري جلب النص المفرغ من الفيديو...'}</p>
                  <p className="text-[11px] font-normal opacity-85 mt-0.5">
                    للمراجعات الطويلة (أكثر من 25 دقيقة بدون ترجمة)، يتم تفريغ كل جزء من 25 دقيقة بالتتابع مع انتظار 65 ثانية بين الأجزاء لتجنب حد المجاني.
                  </p>
                </div>
              </div>
            )}

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              يدعم روابط يوتيوب وقوائم التشغيل ومواقع الوزارة والمقالات التعليمية الخارجية مثل{' '}
              <span dir="ltr" className="font-mono">https://moe.gov.eg/</span>
            </p>
          </div>

          {/* Live PDF Progress Bar */}
          {pdfProgress && (isExtractingPdf || pdfProgress.totalPages > 0) && (
            <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-slate-700 dark:text-slate-200">
                  {isExtractingPdf ? 'جاري قراءة صفحات الـ PDF...' : 'اكتمل فحص ملف الـ PDF'}
                </span>
                <span className="font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                  صفحة {pdfProgress.currentPage} من {pdfProgress.totalPages} ·{' '}
                  {pdfProgress.charCount.toLocaleString('en-US')} حرف
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 transition-all duration-150"
                  style={{
                    width: `${
                      pdfProgress.totalPages > 0
                        ? Math.round((pdfProgress.currentPage / pdfProgress.totalPages) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Scanned / Image-Only PDF Alert + Built-in Smart OCR Launcher */}
          {(scannedWarning || (lastPdfFile && !isExtractingPdf)) && (
            <div
              role={scannedWarning ? 'alert' : undefined}
              className={`p-4 rounded-xl border text-xs sm:text-sm space-y-3 ${
                scannedWarning
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-800 dark:text-amber-200'
                  : 'bg-slate-100 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {scannedWarning ? (
                  <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                ) : (
                  <ScanText className="w-5 h-5 text-indigo-500 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-bold">
                    {scannedWarning
                      ? 'تنبيه: ملف PDF مصوّر (Scanned / Image-Only)'
                      : 'قراءة صفحات الـ PDF عبر OCR الذكي (اختياري للجداول والصور)'}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed opacity-90">
                    {scannedWarning
                      ? 'الملف لا يحتوي على نص قابل للتحديد مباشرة. يمكنك استخدام محرك الـ OCR الذكي لقراءة الصفحات واستخراج النصوص والمعادلات بدقة.'
                      : 'إذا كانت هناك صفحات تحتوي على معادلات أو صور لم تُقرأ جيداً، يمكنك تشغيل OCR على نطاق صفحات محدد.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-3 pt-1">
                <div>
                  <label
                    htmlFor="ocr-start-page"
                    className="block text-xs font-semibold mb-1"
                  >
                    من صفحة
                  </label>
                  <input
                    id="ocr-start-page"
                    type="number"
                    min={1}
                    max={pageCount || 999}
                    value={ocrStartPage}
                    onChange={(e) => setOcrStartPage(Math.max(1, Number(e.target.value) || 1))}
                    className="w-20 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono tabular-nums text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ocr-end-page"
                    className="block text-xs font-semibold mb-1"
                  >
                    إلى صفحة
                  </label>
                  <input
                    id="ocr-end-page"
                    type="number"
                    min={ocrStartPage}
                    max={pageCount || 999}
                    value={ocrEndPage}
                    onChange={(e) =>
                      setOcrEndPage(Math.max(ocrStartPage, Number(e.target.value) || ocrStartPage))
                    }
                    className="w-20 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono tabular-nums text-slate-900 dark:text-white"
                  />
                </div>
                <button
                  type="button"
                  disabled={isRunningOcr}
                  onClick={handleRunScannedPdfOcr}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-60 transition-colors"
                >
                  <ScanText className="w-4 h-4" />
                  <span>تشغيل OCR على الـ PDF</span>
                </button>
              </div>
            </div>
          )}

          {/* Live OCR Progress Indicator */}
          {isRunningOcr && ocrProgress && (
            <div className="p-4 rounded-xl bg-indigo-600/10 border border-indigo-500/30 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>{ocrProgress.label}</span>
                </span>
                <span className="font-mono tabular-nums shrink-0">
                  {ocrProgress.current}/{ocrProgress.total}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-indigo-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 transition-all duration-200"
                  style={{
                    width: `${
                      ocrProgress.total > 0
                        ? Math.round((ocrProgress.current / ocrProgress.total) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  ocrCancelRef.current = true;
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-500"
              >
                <Square className="w-3 h-3" />
                <span>إيقاف OCR والاحتفاظ بما تم استخراجه</span>
              </button>
            </div>
          )}

          {/* Raw Text / Link Input */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <label
                  htmlFor="source-content"
                  className="text-xs font-semibold text-slate-600 dark:text-slate-300"
                >
                  محتوى المصدر (نص مستخرج بالـ OCR أو PDF أو رابط ويب أو لصق يدوي)
                  {(sourceType === 'video_link' || sourceType === 'web_article') && (
                    <span className="mr-1.5 text-rose-500 font-bold">· مطلوب *</span>
                  )}
                </label>

                {isValidHttpUrl(rawText) && (
                  isYouTubeUrl(rawText) ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30">
                      <Video className="w-3 h-3" />
                      <span>فيديو يوتيوب</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30">
                      <Globe className="w-3 h-3" />
                      <span>مقال / موقع خارجي</span>
                    </span>
                  )
                )}
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {rawText.trim().length.toLocaleString('en-US')} حرف
              </span>
            </div>
            <textarea
              id="source-content"
              rows={
                (sourceType === 'video_link' || sourceType === 'web_article') &&
                (!rawText.trim() || isValidHttpUrl(rawText))
                  ? 3
                  : 7
              }
              value={rawText}
              onChange={(e) => {
                const nextVal = e.target.value;
                setRawText(nextVal);
                if (sourceContentError) setSourceContentError('');
                if (isValidHttpUrl(nextVal)) {
                  setExternalUrlInput(nextVal.trim());
                }
              }}
              dir={isValidHttpUrl(rawText) ? 'ltr' : 'rtl'}
              placeholder={
                sourceType === 'video_link' ||
                sourceType === 'web_article' ||
                sourceType === 'video_article'
                  ? 'أدخل رابط يوتيوب أو رابط أي مقال/موقع تعليمي (مثل https://moe.gov.eg/... أو https://www.youtube.com/watch?v=...)...'
                  : 'ارفع صوراً أو PDF ليتم تفريغها هنا تلقائياً، أو الصق رابط موقع/مقال أو فهرس الكتاب ونص الدروس...'
              }
              aria-invalid={Boolean(sourceContentError)}
              className={`w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
                sourceContentError
                  ? 'border-red-500 focus:ring-red-500'
                  : sourceType === 'video_link' || sourceType === 'web_article'
                    ? 'border-indigo-400/70 dark:border-indigo-500/50 focus:ring-indigo-500'
                    : 'border-slate-200 dark:border-slate-800 focus:ring-indigo-500'
              }`}
            />
            {isSearchVideoDraft && rawText.trim() && !isValidHttpUrl(rawText) && !sourceContentError && (
              <p className="mt-1.5 text-xs text-emerald-700 dark:text-emerald-300">
                النص المفرّغ جاهز للمراجعة والتعديل اليدوي. اختر المادة المناسبة بالأعلى ثم اضغط «حفظ المصدر وتفعيله» دون تقسيم تلقائي للفروع أو الدروس.
              </p>
            )}
            {!isSearchVideoDraft &&
              (sourceType === 'video_link' ||
                sourceType === 'web_article' ||
                isValidHttpUrl(rawText)) &&
              !sourceContentError && (
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  عند إدخال رابط يبدأ بـ <span dir="ltr" className="font-mono">http://</span> أو{' '}
                  <span dir="ltr" className="font-mono">https://</span> سيتم التعرف تلقائياً على كونه فيديو يوتيوب أو مقال/موقع خارجي وجلب نصه وتحليله بالذكاء الاصطناعي.
                </p>
              )}
            {sourceContentError && (
              <p
                role="alert"
                className="mt-1.5 text-xs font-semibold text-red-600 dark:text-red-400 flex items-center gap-1.5"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{sourceContentError}</span>
              </p>
            )}
          </div>

          {attachedImages.length > 0 && (
            <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-between gap-2 text-xs text-indigo-700 dark:text-indigo-300">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <ImageIcon className="w-4 h-4 shrink-0" />
                <span>
                  صور مرفقة للربط البصري مع المعلم والشرح ({attachedImages.length})
                </span>
              </span>
              <button
                type="button"
                onClick={() => setAttachedImages([])}
                className="px-2 py-1 rounded-lg hover:bg-indigo-500/20 text-[11px] font-bold"
              >
                مسح الصور
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={
              isSaving ||
              (!rawText.trim() && !externalUrlInput.trim() && attachedImages.length === 0)
            }
            className="w-full py-2.5 px-4 rounded-xl text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2"
          >
            {isSaving || isScrapingUrl || isExtractingPlaylist ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>
                  {youtubeChunkProgress?.statusText
                    ? youtubeChunkProgress.statusText
                    : isScrapingUrl && (isYouTubeUrl(externalUrlInput) || isYouTubeUrl(rawText)) && !isPlaylistMode
                    ? 'جاري جلب النص المفرغ من الفيديو...'
                    : isScrapingUrl || isExtractingPlaylist
                    ? 'جاري تحليل واستخراج المحتوى وحفظه...'
                    : 'جاري حفظ المصدر وتفعيله...'}
                </span>
              </>
            ) : (
              <span>حفظ المصدر وتفعيله</span>
            )}
          </button>
        </form>

        {/* Active Sources List + Deep AI Curriculum Extraction */}
        <div className="lg:col-span-6 space-y-5">
          {/* Primary AI Extraction Action Card */}
          <div className="interactive-card p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  التحليل العميق للمصادر وتحديث المنهج
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {activeSubjectSources.length} مصادر مفعّلة للمادة · {currentSubject.branches.length} فروع حالية
                </p>
              </div>
              <button
                type="button"
                disabled={isAnalyzing || activeSubjectSources.length === 0}
                onClick={() => runCurriculumAnalysis(activeSubjectSources)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جاري التحليل العميق...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>تحليل المصادر وتحديث الفروع والدروس</span>
                  </>
                )}
              </button>
            </div>

            {isCurrentEngStem && (
              <p className="text-xs text-indigo-600 dark:text-indigo-400">
                نظام مدارس اللغات مفعّل: سيتم استخراج جميع الفروع والدروس لهذه المادة باللغة الإنجليزية الأكاديمية.
              </p>
            )}

            {isAnalyzing && analysisProgress && (
              <div
                data-testid="curriculum-analysis-progress"
                className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                  <span className="truncate">
                    المصدر {analysisProgress.currentSource} من {analysisProgress.totalSources}:{' '}
                    {analysisProgress.sourceTitle}
                  </span>
                  <span className="font-mono tabular-nums shrink-0">
                    {analysisProgress.percent}%
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-indigo-500/20 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-indigo-500 transition-all duration-300"
                    style={{ width: `${analysisProgress.percent}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {analysisProgress.detail}
                </p>
              </div>
            )}

            {statusMessage && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{statusMessage}</span>
              </div>
            )}

            {analysisWarning && (
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{analysisWarning}</span>
                </div>
                {failedAnalysisSources.length > 0 && !isAnalyzing && (
                  <button
                    type="button"
                    onClick={() => runCurriculumAnalysis(failedAnalysisSources)}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-500 transition-colors whitespace-nowrap"
                  >
                    إعادة تحليل المتبقي
                  </button>
                )}
              </div>
            )}

            {(analysisReport || analysisSummary) && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                    تقرير التحليل العميق للمصادر
                  </span>
                  {analysisReport && (
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {analysisReport.branchesCount} فروع · {analysisReport.lessonsCount} درس · {analysisReport.chunksAnalyzed} أجزاء محللة
                    </span>
                  )}
                </div>

                {analysisReport?.coverageAssessment && (
                  <p className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                    نطاق التغطية: {analysisReport.coverageAssessment}
                  </p>
                )}

                {(analysisReport?.overview || analysisSummary) && (
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    {analysisReport?.overview || analysisSummary}
                  </p>
                )}

                {analysisReport && analysisReport.keyConcepts.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      أهم المفاهيم والمحاور المستخرجة
                    </div>
                    <p
                      dir={isCurrentEngStem ? 'ltr' : 'rtl'}
                      className={`text-xs text-slate-600 dark:text-slate-400 leading-relaxed ${
                        isCurrentEngStem ? 'text-right' : ''
                      }`}
                    >
                      {analysisReport.keyConcepts.join(' · ')}
                    </p>
                  </div>
                )}

                {analysisReport && analysisReport.studyRecommendations.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      توصيات ذكية لمذاكرة هذا المصدر
                    </div>
                    <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc pr-4">
                      {analysisReport.studyRecommendations.map((rec, idx) => (
                        <li key={idx}>{rec}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {(isGeneratingNotes || egyptianStudyNotes) && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    مذكرات وملخص المذاكرة بالعامية المصرية
                    {egyptianStudyNotes ? ` — ${egyptianStudyNotes.sourceTitle}` : ''}
                  </span>
                  {isGeneratingNotes && (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>جاري التلخيص...</span>
                    </span>
                  )}
                </div>
                {egyptianStudyNotes && (
                  <div className="max-h-96 overflow-y-auto p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm">
                    <MarkdownRenderer
                      content={egyptianStudyNotes.content}
                      sources={state.sources}
                      subjectId={selectedSubjectId}
                      subjectNameAr={currentSubjectDisplay}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Instant Preview of Extracted Branches & Lessons */}
            {currentSubject.branches.length > 0 && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  الهيكل المستخرج ({currentSubject.branches.length} فروع)
                </div>
                <div className="max-h-56 overflow-y-auto space-y-2.5 pl-1">
                  {currentSubject.branches.map((branch) => (
                    <div
                      key={branch.id}
                      className="pb-2 border-b border-slate-100 dark:border-slate-800/70 last:border-b-0 space-y-1"
                    >
                      <div
                        dir={isCurrentEngStem ? 'ltr' : 'rtl'}
                        className={`text-xs font-bold text-indigo-600 dark:text-indigo-400 ${
                          isCurrentEngStem ? 'text-right' : ''
                        }`}
                      >
                        {branch.title} ({branch.lessons.length})
                      </div>
                      <ul className="space-y-1">
                        {branch.lessons.map((lesson) => (
                          <li
                            key={lesson.id}
                            className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300"
                          >
                            <span
                              dir={isCurrentEngStem ? 'ltr' : 'rtl'}
                              className={`truncate ${isCurrentEngStem ? 'text-right' : ''}`}
                            >
                              {lesson.title}
                            </span>
                            {onLaunchStudyRoom && (
                              <button
                                type="button"
                                onClick={() =>
                                  onLaunchStudyRoom({
                                    subjectId: currentSubject.id,
                                    branchTitle: branch.title,
                                    lessonTitle: lesson.title,
                                    modeId: 'detailed',
                                  })
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
                              >
                                <BookOpen className="w-3 h-3" />
                                <span>ذاكر</span>
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Sources List */}
          <div className="interactive-card p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                مصادر <bdi dir={isCurrentEngStem ? 'ltr' : 'rtl'}>{currentSubjectDisplay}</bdi> ({subjectSources.length})
              </h3>

              {/* O-Level / A-Level Filter Tabs */}
              <div
                role="tablist"
                aria-label="تصفية المصادر حسب المستوى"
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 self-start sm:self-auto"
              >
                {(
                  [
                    { id: 'all', label: 'الكل', count: subjectSources.length },
                    { id: 'O-Level', label: 'O-Level', count: oLevelSourcesCount },
                    { id: 'A-Level', label: 'A-Level', count: aLevelSourcesCount },
                  ] as const
                ).map((tab) => {
                  const isActive = levelFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setLevelFilter(tab.id)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        isActive
                          ? tab.id === 'A-Level'
                            ? 'bg-amber-600 text-white'
                            : 'bg-indigo-600 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {tab.label}{' '}
                      <span className="font-mono tabular-nums opacity-80">({tab.count})</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {subjectSources.length === 0 ? (
              <div className="py-8 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                <FileText className="w-8 h-8 mx-auto mb-2 text-slate-400" />
                <p>
                  لا توجد مصادر مرفوعة لمادة{' '}
                  <bdi dir={isCurrentEngStem ? 'ltr' : 'rtl'}>{currentSubjectDisplay}</bdi> حتى الآن.
                </p>
              </div>
            ) : filteredSubjectSources.length === 0 ? (
              <div className="py-6 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                لا توجد مصادر مصنفة ضمن مستوى <span dir="ltr">{levelFilter}</span> لهذه المادة حالياً.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredSubjectSources.map((src) => {
                  const level = getSourceLevel(src);
                  const isALevel = level === 'A-Level';
                  const isVideoLink =
                    src.type === 'video_link' ||
                    (Boolean(src.sourceUrl) && isYouTubeUrl(src.sourceUrl || ''));
                  const isWebArticle =
                    src.type === 'web_article' ||
                    (!isVideoLink &&
                      Boolean(src.sourceUrl) &&
                      isValidHttpUrl(src.sourceUrl || ''));
                  const linkTarget =
                    src.sourceUrl && isValidHttpUrl(src.sourceUrl)
                      ? src.sourceUrl
                      : isValidHttpUrl(src.content)
                        ? src.content
                        : '';
                  return (
                    <div
                      key={src.id}
                      className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {src.title}
                            </h4>
                            <span
                              dir="ltr"
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border shrink-0 ${
                                isALevel
                                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                                  : 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30'
                              }`}
                            >
                              {isALevel ? 'A-Level · رفيع' : 'O-Level · عادي'}
                            </span>
                            {isVideoLink && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30 shrink-0">
                                <Video className="w-3 h-3" />
                                <span>فيديو يوتيوب</span>
                              </span>
                            )}
                            {isWebArticle && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30 shrink-0">
                                <Globe className="w-3 h-3" />
                                <span>مقال / موقع خارجي</span>
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {SOURCE_TYPE_LABELS[src.type]} · {src.charCount.toLocaleString('en-US')} حرف
                            {src.pageCount ? ` · ${src.pageCount} صفحة` : ''}
                            {src.hasPdfBlob ? ' · صفحات مصورة تفاعلية' : ''}
                            {src.images && src.images.length > 0 ? ` · ${src.images.length} صور مرفقة` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {!isBareUrlOnlySourceContent(src.content) && src.content.trim().length > 40 && (
                            <button
                              type="button"
                              disabled={isGeneratingNotes}
                              onClick={() => runEgyptianStudyNotesForSource(src)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30 hover:bg-indigo-500/25 disabled:opacity-50 transition-colors whitespace-nowrap"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>ملخص بالعامية</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onToggleSourceActive(src.id)}
                            aria-pressed={src.active}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                              src.active
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {src.active ? 'مفعّل كمرجع للـ AI' : 'غير مفعّل'}
                          </button>

                          <button
                            type="button"
                            onClick={() => onDeleteSource(src.id)}
                            aria-label={`حذف المصدر ${src.title}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {linkTarget && (
                        <a
                          href={linkTarget}
                          target="_blank"
                          rel="noopener noreferrer"
                          dir="ltr"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline break-all"
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          <span>{linkTarget}</span>
                        </a>
                      )}

                      {(!linkTarget || src.content.trim() !== linkTarget) && (
                        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                          {src.content}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Manual Curriculum Manager (إدارة الفروع والدروس يدوياً) */}
      <section
        aria-label="إدارة الفروع والدروس يدوياً"
        className="interactive-card p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FolderTree className="w-5 h-5 text-indigo-500 shrink-0" />
              <span>
                إدارة الفروع والدروس يدوياً —{' '}
                <bdi dir={isCurrentEngStem ? 'ltr' : 'rtl'}>{currentSubjectDisplay}</bdi>
              </span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              أضف أو عدّل فروع المادة ودروسها يدوياً أو الصق قائمة سريعة؛ تُحفظ تلقائياً وتظهر فوراً في غرفة المذاكرة والجدول الذكي
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowOutlineImporter((v) => !v);
              setManualError('');
              setManualNotice('');
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-500/50 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <ListPlus className="w-4 h-4 text-indigo-500" />
            <span>{showOutlineImporter ? 'إغلاق الاستيراد السريع' : 'لصق قائمة فروع ودروس سريعة'}</span>
          </button>
        </div>

        {manualError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{manualError}</span>
          </div>
        )}

        {manualNotice && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{manualNotice}</span>
          </div>
        )}

        {/* Quick Outline Paste Importer */}
        {showOutlineImporter && (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="manual-outline-paste"
                className="text-xs font-bold text-slate-800 dark:text-slate-200"
              >
                الصق مخطط الفروع والدروس (مثال: # الفرع ثم - الدرس، أو الفرع: درس 1، درس 2)
              </label>
            </div>
            <textarea
              id="manual-outline-paste"
              rows={5}
              value={outlineText}
              onChange={(e) => setOutlineText(e.target.value)}
              dir={isCurrentEngStem ? 'ltr' : 'rtl'}
              placeholder={
                isCurrentEngStem
                  ? '# Algebra\n- Complex Numbers\n- Quadratic Equations\n# Trigonometry\n- Directed Angle'
                  : '# الجبر\n- الأعداد المركبة\n- تحديد نوع جذري المعادلة التربيعية\n# حساب المثلثات\n- الزاوية الموجهة'
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setManualError('');
                  setManualNotice('');
                  const parsed = parseManualCurriculumOutline(outlineText);
                  if (parsed.length === 0) {
                    setManualError('لم يتم التعرف على فروع أو دروس في النص الملصوق. تأكد من تنسيق الأسطر.');
                    return;
                  }
                  const updated = mergeManualCurriculum(currentSubject.branches, parsed);
                  onSetSubjectBranches(selectedSubjectId, updated);
                  const addedLessons = parsed.reduce((sum, b) => sum + b.lessons.length, 0);
                  setOutlineText('');
                  setShowOutlineImporter(false);
                  setManualNotice(
                    `تم استيراد ${parsed.length} فروع و ${addedLessons} درس ودمجها مع منهج ${currentSubjectDisplay}.`
                  );
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-500 transition-colors"
              >
                <ListPlus className="w-4 h-4" />
                <span>استيراد وإضافة للمنهج</span>
              </button>
            </div>
          </div>
        )}

        {/* Add New Branch Row */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <input
            type="text"
            aria-label="اسم الفرع الجديد"
            value={newBranchTitle}
            onChange={(e) => setNewBranchTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                const clean = newBranchTitle.trim();
                if (!clean) {
                  setManualError('أدخل اسم الفرع أولاً.');
                  return;
                }
                setManualError('');
                const updated = mergeManualCurriculum(currentSubject.branches, [
                  { title: clean, lessons: [] },
                ]);
                onSetSubjectBranches(selectedSubjectId, updated);
                setNewBranchTitle('');
                setManualNotice(`تمت إضافة فرع "${clean}" بنجاح.`);
              }
            }}
            dir={isCurrentEngStem ? 'ltr' : 'rtl'}
            placeholder={
              isCurrentEngStem
                ? 'Add new branch (e.g., Algebra, Geometry, Trigonometry)...'
                : 'أضف فرعاً جديداً (مثال: الجبر، الهندسة، حساب المثلثات)...'
            }
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="button"
            onClick={() => {
              const clean = newBranchTitle.trim();
              if (!clean) {
                setManualError('أدخل اسم الفرع أولاً.');
                return;
              }
              setManualError('');
              const updated = mergeManualCurriculum(currentSubject.branches, [
                { title: clean, lessons: [] },
              ]);
              onSetSubjectBranches(selectedSubjectId, updated);
              setNewBranchTitle('');
              setManualNotice(`تمت إضافة فرع "${clean}" بنجاح.`);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة فرع</span>
          </button>
        </div>

        {/* Manual Branches & Lessons Tree (Unlimited Nested Sub-Branches) */}
        {currentSubject.branches.length === 0 ? (
          <div className="py-6 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            لا توجد فروع مضافة لمادة{' '}
            <bdi dir={isCurrentEngStem ? 'ltr' : 'rtl'}>{currentSubjectDisplay}</bdi> حتى الآن.
            أضف أول فرع بالأعلى أو استخدم «لصق قائمة فروع ودروس سريعة».
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {currentSubject.branches.map((branch) => (
              <ManualBranchTreeNode
                key={branch.id}
                branch={branch}
                depth={0}
                parentPath={[]}
                subjectId={currentSubject.id}
                isCurrentEngStem={isCurrentEngStem}
                editingBranchId={editingBranchId}
                editingBranchTitle={editingBranchTitle}
                setEditingBranchId={setEditingBranchId}
                setEditingBranchTitle={setEditingBranchTitle}
                editingLessonTarget={editingLessonTarget}
                setEditingLessonTarget={setEditingLessonTarget}
                newLessonDrafts={newLessonDrafts}
                setNewLessonDrafts={setNewLessonDrafts}
                openSubBranchInputs={openSubBranchInputs}
                setOpenSubBranchInputs={setOpenSubBranchInputs}
                newSubBranchDrafts={newSubBranchDrafts}
                setNewSubBranchDrafts={setNewSubBranchDrafts}
                onRenameBranch={(branchId, cleanTitle) => {
                  onSetSubjectBranches(
                    selectedSubjectId,
                    renameBranchInTree(currentSubject.branches, branchId, cleanTitle)
                  );
                  setEditingBranchId(null);
                  setManualNotice(`تم تعديل اسم الفرع إلى "${cleanTitle}".`);
                }}
                onDeleteBranch={(branchId, titleToRemove) => {
                  onSetSubjectBranches(
                    selectedSubjectId,
                    deleteBranchFromTree(currentSubject.branches, branchId)
                  );
                  setManualNotice(`تم حذف فرع "${titleToRemove}".`);
                }}
                onAddSubBranch={(parentBranchId, cleanSubTitle) => {
                  onSetSubjectBranches(
                    selectedSubjectId,
                    addSubBranchToTree(currentSubject.branches, parentBranchId, cleanSubTitle)
                  );
                  setNewSubBranchDrafts((prev) => ({ ...prev, [parentBranchId]: '' }));
                  setOpenSubBranchInputs((prev) => ({ ...prev, [parentBranchId]: false }));
                  setManualNotice(`تمت إضافة الفرع الفرعي "${cleanSubTitle}" بنجاح.`);
                }}
                onAddLesson={(branchId, cleanLessonTitle) => {
                  onSetSubjectBranches(
                    selectedSubjectId,
                    addLessonToBranchInTree(currentSubject.branches, branchId, cleanLessonTitle)
                  );
                  setNewLessonDrafts((prev) => ({ ...prev, [branchId]: '' }));
                }}
                onRenameLesson={(branchId, lessonId, cleanLessonTitle) => {
                  onSetSubjectBranches(
                    selectedSubjectId,
                    renameLessonInBranchTree(
                      currentSubject.branches,
                      branchId,
                      lessonId,
                      cleanLessonTitle
                    )
                  );
                  setEditingLessonTarget(null);
                }}
                onDeleteLesson={(branchId, lessonId) => {
                  onSetSubjectBranches(
                    selectedSubjectId,
                    deleteLessonFromBranchTree(currentSubject.branches, branchId, lessonId)
                  );
                }}
                onLaunchStudyRoom={onLaunchStudyRoom}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

interface ManualBranchTreeNodeProps {
  branch: BranchItem;
  depth: number;
  parentPath: string[];
  subjectId: SubjectId;
  isCurrentEngStem: boolean;
  editingBranchId: string | null;
  editingBranchTitle: string;
  setEditingBranchId: (id: string | null) => void;
  setEditingBranchTitle: (title: string) => void;
  editingLessonTarget: {
    branchId: string;
    lessonId: string;
    title: string;
  } | null;
  setEditingLessonTarget: (
    target: { branchId: string; lessonId: string; title: string } | null
  ) => void;
  newLessonDrafts: Record<string, string>;
  setNewLessonDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  openSubBranchInputs: Record<string, boolean>;
  setOpenSubBranchInputs: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  newSubBranchDrafts: Record<string, string>;
  setNewSubBranchDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onRenameBranch: (branchId: string, cleanTitle: string) => void;
  onDeleteBranch: (branchId: string, branchTitle: string) => void;
  onAddSubBranch: (parentBranchId: string, cleanSubTitle: string) => void;
  onAddLesson: (branchId: string, cleanLessonTitle: string) => void;
  onRenameLesson: (branchId: string, lessonId: string, cleanLessonTitle: string) => void;
  onDeleteLesson: (branchId: string, lessonId: string) => void;
  onLaunchStudyRoom?: (prefill: StudyContextPrefill) => void;
}

const ManualBranchTreeNode: React.FC<ManualBranchTreeNodeProps> = ({
  branch,
  depth,
  parentPath,
  subjectId,
  isCurrentEngStem,
  editingBranchId,
  editingBranchTitle,
  setEditingBranchId,
  setEditingBranchTitle,
  editingLessonTarget,
  setEditingLessonTarget,
  newLessonDrafts,
  setNewLessonDrafts,
  openSubBranchInputs,
  setOpenSubBranchInputs,
  newSubBranchDrafts,
  setNewSubBranchDrafts,
  onRenameBranch,
  onDeleteBranch,
  onAddSubBranch,
  onAddLesson,
  onRenameLesson,
  onDeleteLesson,
  onLaunchStudyRoom,
}) => {
  const isEditingThisBranch = editingBranchId === branch.id;
  const lessonDraft = newLessonDrafts[branch.id] || '';
  const subBranchDraft = newSubBranchDrafts[branch.id] || '';
  const isSubBranchInputOpen = Boolean(openSubBranchInputs[branch.id]);
  const childBranches = branch.subBranches || [];
  const currentPath = [...parentPath, branch.title];
  const fullBranchPath = currentPath.join(' > ');
  const branchStats = getBranchStats(branch);

  return (
    <div
      className={`p-3.5 sm:p-4 rounded-xl space-y-3 ${
        depth === 0
          ? 'bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800'
          : 'bg-white/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800/80'
      }`}
    >
      {/* Branch Header + Edit/Delete */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
        {isEditingThisBranch ? (
          <div className="flex items-center gap-1.5 flex-1 min-w-0">
            <input
              type="text"
              value={editingBranchTitle}
              onChange={(e) => setEditingBranchTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const clean = editingBranchTitle.trim();
                  if (clean) onRenameBranch(branch.id, clean);
                }
              }}
              dir={isCurrentEngStem ? 'ltr' : 'rtl'}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-500 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:outline-none"
            />
            <button
              type="button"
              aria-label="حفظ اسم الفرع"
              onClick={() => {
                const clean = editingBranchTitle.trim();
                if (clean) onRenameBranch(branch.id, clean);
              }}
              className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-500"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="إلغاء تعديل الفرع"
              onClick={() => setEditingBranchId(null)}
              className="p-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <>
            <div className="min-w-0 flex flex-wrap items-center gap-2">
              {depth > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 shrink-0">
                  فرعي
                </span>
              )}
              <h3
                dir={isCurrentEngStem ? 'ltr' : 'rtl'}
                className="text-sm font-bold text-indigo-600 dark:text-indigo-400 truncate"
              >
                {branch.title}
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                ({branchStats.lessonCount} درس
                {childBranches.length > 0 ? ` · ${childBranches.length} فرعي` : ''})
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-label={`تعديل الفرع ${branch.title}`}
                onClick={() => {
                  setEditingBranchId(branch.id);
                  setEditingBranchTitle(branch.title);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-500 hover:bg-indigo-500/10 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label={`حذف الفرع ${branch.title}`}
                onClick={() => onDeleteBranch(branch.id, branch.title)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        )}
      </div>

      {/* Lessons directly inside this branch */}
      {branch.lessons.length > 0 && (
        <ul className="space-y-1.5">
          {branch.lessons.map((lesson) => {
            const isEditingThisLesson =
              editingLessonTarget?.branchId === branch.id &&
              editingLessonTarget?.lessonId === lesson.id;

            return (
              <li
                key={lesson.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs"
              >
                {isEditingThisLesson ? (
                  <div className="flex items-center gap-1.5 flex-1 min-w-0">
                    <input
                      type="text"
                      value={editingLessonTarget.title}
                      onChange={(e) =>
                        setEditingLessonTarget({
                          ...editingLessonTarget,
                          title: e.target.value,
                        })
                      }
                      dir={isCurrentEngStem ? 'ltr' : 'rtl'}
                      className="flex-1 min-w-0 px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-indigo-500 text-xs text-slate-900 dark:text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label="حفظ عنوان الدرس"
                      onClick={() => {
                        const clean = editingLessonTarget.title.trim();
                        if (clean) onRenameLesson(branch.id, lesson.id, clean);
                      }}
                      className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-500"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      aria-label="إلغاء تعديل الدرس"
                      onClick={() => setEditingLessonTarget(null)}
                      className="p-1 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <>
                    <span
                      dir={isCurrentEngStem ? 'ltr' : 'rtl'}
                      className={`truncate flex-1 ${isCurrentEngStem ? 'text-right' : ''} ${
                        lesson.completed
                          ? 'line-through text-slate-400 dark:text-slate-500'
                          : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {lesson.title}
                    </span>

                    <div className="flex items-center gap-1 shrink-0">
                      {lesson.completed && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          <span>مكتمل</span>
                        </span>
                      )}
                      {onLaunchStudyRoom && (
                        <button
                          type="button"
                          onClick={() =>
                            onLaunchStudyRoom({
                              subjectId,
                              branchTitle: fullBranchPath,
                              lessonTitle: lesson.title,
                              modeId: 'detailed',
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10"
                        >
                          <BookOpen className="w-3 h-3" />
                          <span>ذاكر</span>
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`تعديل الدرس ${lesson.title}`}
                        onClick={() =>
                          setEditingLessonTarget({
                            branchId: branch.id,
                            lessonId: lesson.id,
                            title: lesson.title,
                          })
                        }
                        className="p-1 rounded text-slate-400 hover:text-indigo-500 hover:bg-indigo-500/10"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`حذف الدرس ${lesson.title}`}
                        onClick={() => onDeleteLesson(branch.id, lesson.id)}
                        className="p-1 rounded text-slate-400 hover:text-red-500 hover:bg-red-500/10"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Recursive Nested Sub-Branches */}
      {childBranches.length > 0 && (
        <div className="pr-3 mr-1 border-r-2 border-indigo-500/30 space-y-2.5">
          {childBranches.map((child) => (
            <ManualBranchTreeNode
              key={child.id}
              branch={child}
              depth={depth + 1}
              parentPath={currentPath}
              subjectId={subjectId}
              isCurrentEngStem={isCurrentEngStem}
              editingBranchId={editingBranchId}
              editingBranchTitle={editingBranchTitle}
              setEditingBranchId={setEditingBranchId}
              setEditingBranchTitle={setEditingBranchTitle}
              editingLessonTarget={editingLessonTarget}
              setEditingLessonTarget={setEditingLessonTarget}
              newLessonDrafts={newLessonDrafts}
              setNewLessonDrafts={setNewLessonDrafts}
              openSubBranchInputs={openSubBranchInputs}
              setOpenSubBranchInputs={setOpenSubBranchInputs}
              newSubBranchDrafts={newSubBranchDrafts}
              setNewSubBranchDrafts={setNewSubBranchDrafts}
              onRenameBranch={onRenameBranch}
              onDeleteBranch={onDeleteBranch}
              onAddSubBranch={onAddSubBranch}
              onAddLesson={onAddLesson}
              onRenameLesson={onRenameLesson}
              onDeleteLesson={onDeleteLesson}
              onLaunchStudyRoom={onLaunchStudyRoom}
            />
          ))}
        </div>
      )}

      {/* Add Lesson + Add Sub-Branch Controls on Every Node */}
      <div className="space-y-2 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            aria-label={`أضف درساً إلى ${branch.title}`}
            value={lessonDraft}
            onChange={(e) =>
              setNewLessonDrafts((prev) => ({
                ...prev,
                [branch.id]: e.target.value,
              }))
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                const clean = lessonDraft.trim();
                if (clean) onAddLesson(branch.id, clean);
              }
            }}
            dir={isCurrentEngStem ? 'ltr' : 'rtl'}
            placeholder={
              isCurrentEngStem
                ? 'Add lesson to this branch...'
                : 'أضف درساً جديداً تحت هذا الفرع...'
            }
            className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="button"
            onClick={() => {
              const clean = lessonDraft.trim();
              if (clean) onAddLesson(branch.id, clean);
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>+ إضافة درس</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setOpenSubBranchInputs((prev) => ({
                ...prev,
                [branch.id]: !prev[branch.id],
              }))
            }
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600/25 border border-indigo-500/30 transition-colors whitespace-nowrap shrink-0"
          >
            <FolderTree className="w-3.5 h-3.5" />
            <span>+ إضافة فرع فرعي</span>
          </button>
        </div>

        {isSubBranchInputOpen && (
          <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg bg-indigo-500/5 border border-indigo-500/25">
            <input
              type="text"
              autoFocus
              aria-label={`اسم الفرع الفرعي داخل ${branch.title}`}
              value={subBranchDraft}
              onChange={(e) =>
                setNewSubBranchDrafts((prev) => ({
                  ...prev,
                  [branch.id]: e.target.value,
                }))
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const clean = subBranchDraft.trim();
                  if (clean) onAddSubBranch(branch.id, clean);
                } else if (e.key === 'Escape') {
                  setOpenSubBranchInputs((prev) => ({ ...prev, [branch.id]: false }));
                }
              }}
              dir={isCurrentEngStem ? 'ltr' : 'rtl'}
              placeholder={
                isCurrentEngStem
                  ? `Sub-branch name inside ${branch.title}...`
                  : `اسم الفرع الفرعي الجديد داخل "${branch.title}"...`
              }
              className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-500/60 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="button"
              onClick={() => {
                const clean = subBranchDraft.trim();
                if (clean) onAddSubBranch(branch.id, clean);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
              <span>حفظ الفرع الفرعي</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setOpenSubBranchInputs((prev) => ({ ...prev, [branch.id]: false }))
              }
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              إلغاء
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
