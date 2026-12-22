import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import katex from 'katex';
import { toPng } from 'html-to-image';
import {
  BookOpen,
  Download,
  Expand,
  FileImage,
  FileText,
  GitBranch,
  Loader2,
  Sparkles,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AppSettings, SourceItem, SubjectId } from '../types/study';
import {
  extractSourcePageTextExcerpt,
  renderPdfPageAsImage,
  savePdfBlobForSource,
} from '../utils/pdfExtractor';
import {
  cleanLeakedInlineSourceTags,
  cleanLeakedPromptInstructions,
  preserveArabicExampleSpacing,
  separateGluedArabicPrefixFromLatin,
  deduplicatePageImageTags,
  extractReferencedSourceIdsFromMarkdown,
  isWebImageForbiddenSubject,
  normalizeMixedArabicEnglishSpacing,
  normalizeSvgCodeBlocksInMarkdown,
  parseDiagramBlock,
  parseSvgDimensions,
  prepareStrictEnglishMermaidCode,
  sanitizeHallucinatedPageCaption,
  sanitizeLatexEquations,
  sanitizeSvgMarkup,
  splitDiagramTextWithMath,
  splitMarkdownWithVisualMarkers,
  stripWebImageDirectives,
  type SourcePageCitation,
  type VisualDiagramData,
  type VisualDiagramNode,
  type WebImageDirective,
} from '../utils/visualMarkers';
export { parseDiagramBlock };
import { isSafeSourceImageDataUrl, normalizeSearchText } from '../utils/sourceLookup';
import {
  STORAGE_KEY,
  createDefaultSettings,
  isStrictArabicSubject,
} from '../utils/studyLogic';
import { summarizeSourcePageContent } from '../utils/aiClient';
import {
  buildFallbackDiagramSummary,
  buildGeometryFigureFromContext,
  enhanceSvgContrastForDarkUi,
  ensureExplicitSvgPixelSize,
  shouldUpgradeDiagramToGeometryFigure,
  type GeometryFigureResult,
} from '../utils/geometryDiagram';
import { classifyBookPageNoise } from '../utils/sourceLessonVerifier';

interface MarkdownRendererProps {
  content: string;
  className?: string;
  sources?: SourceItem[];
  subjectId?: SubjectId | 'general';
  subjectNameAr?: string;
  fontScale?: 100 | 115 | 130;
  allowedSourcePages?: Record<string, number[]> | null;
  strictPageAllowlist?: boolean;
}

const SVG_ATTR_TO_REACT_PROP: Record<string, string> = {
  'stroke-width': 'strokeWidth',
  'stroke-opacity': 'strokeOpacity',
  'stroke-dasharray': 'strokeDasharray',
  'stroke-dashoffset': 'strokeDashoffset',
  'stroke-linecap': 'strokeLinecap',
  'stroke-linejoin': 'strokeLinejoin',
  'fill-opacity': 'fillOpacity',
  'fill-rule': 'fillRule',
  'marker-end': 'markerEnd',
  'marker-start': 'markerStart',
  'marker-mid': 'markerMid',
  'clip-path': 'clipPath',
  'dominant-baseline': 'dominantBaseline',
  'alignment-baseline': 'alignmentBaseline',
  'text-anchor': 'textAnchor',
  'font-size': 'fontSize',
  'font-weight': 'fontWeight',
  'font-family': 'fontFamily',
  'font-style': 'fontStyle',
  'letter-spacing': 'letterSpacing',
  'stop-color': 'stopColor',
  'stop-opacity': 'stopOpacity',
  'unicode-bidi': 'unicodeBidi',
  'aria-label': 'aria-label',
};

function cssPropToCamel(prop: string): string {
  return prop.replace(/-([a-z])/g, (_m, ch: string) => ch.toUpperCase());
}

function parseSafeStyleObject(styleAttr: string): React.CSSProperties | undefined {
  if (!styleAttr) return undefined;
  const out: Record<string, string> = {};
  for (const decl of styleAttr.split(';')) {
    const colon = decl.indexOf(':');
    if (colon <= 0) continue;
    const rawProp = decl.slice(0, colon).trim().toLowerCase();
    const val = decl.slice(colon + 1).trim();
    if (!rawProp || !val) continue;
    out[cssPropToCamel(rawProp)] = val;
  }
  return Object.keys(out).length > 0 ? (out as React.CSSProperties) : undefined;
}

function renderSvgDomNode(node: ChildNode, key: string): React.ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as Element;
  const tagName = el.tagName;
  const props: Record<string, unknown> = { key };

  for (let i = 0; i < el.attributes.length; i += 1) {
    const attr = el.attributes[i];
    if (attr.name === 'style') {
      const styleObj = parseSafeStyleObject(attr.value);
      if (styleObj) props.style = styleObj;
      continue;
    }
    const propName = SVG_ATTR_TO_REACT_PROP[attr.name] || attr.name;
    props[propName] = attr.value;
  }

  const children = Array.from(el.childNodes)
    .map((child, idx) => renderSvgDomNode(child, `${key}_${idx}`))
    .filter((child) => child !== null && child !== undefined);

  return React.createElement(tagName, props, ...children);
}

function SafeSvgCanvas({ sanitizedSvg }: { sanitizedSvg: string }) {
  const reactSvg = useMemo(() => {
    if (!sanitizedSvg || typeof DOMParser === 'undefined') return null;
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(sanitizedSvg, 'image/svg+xml');
      if (doc.querySelector('parsererror')) {
        return null;
      }
      const root = doc.documentElement;
      if (!root || root.tagName.toLowerCase() !== 'svg') {
        return null;
      }
      return renderSvgDomNode(root, 'svg_root');
    } catch {
      return null;
    }
  }, [sanitizedSvg]);

  if (!reactSvg) {
    return (
      <div className="p-4 text-xs text-amber-300 text-center">
        تعذر عرض الرسم التوضيحي تلقائياً.
      </div>
    );
  }

  return <>{reactSvg}</>;
}

function triggerDataUrlDownload(dataUrl: string, filename: string) {
  const anchor = document.createElement('a');
  anchor.href = dataUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function svgMarkupToPngDataUrl(
  svgString: string,
  width: number,
  height: number
): Promise<string> {
  const scale = 2;
  const exportWidth = Math.max(480, Math.min(2800, Math.round(width * scale)));
  const exportHeight = Math.max(260, Math.min(2200, Math.round(height * scale)));
  const sizedSvg = ensureExplicitSvgPixelSize(svgString, width, height);
  const dataUri = `data:image/svg+xml;base64,${utf8ToBase64(sizedSvg)}`;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('تعذر تحميل بيانات الرسم للتحويل إلى PNG.'));
    image.src = dataUri;
  });

  const canvas = document.createElement('canvas');
  canvas.width = exportWidth;
  canvas.height = exportHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة Canvas لتحميل الصورة.');
  }

  ctx.fillStyle = '#0b1528';
  ctx.fillRect(0, 0, exportWidth, exportHeight);
  ctx.drawImage(img, 0, 0, exportWidth, exportHeight);

  const pngUrl = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return pngUrl;
}

const ImageLightboxModal: React.FC<{
  title: string;
  subtitle?: string;
  imageUrl?: string;
  isDarkStage?: boolean;
  sanitizedSvg?: string;
  visualDiagramData?: VisualDiagramData | null;
  strictArabic?: boolean;
  customContent?: React.ReactNode;
  onDownloadPng?: () => void;
  onClose: () => void;
}> = ({
  title,
  subtitle,
  imageUrl,
  isDarkStage = false,
  sanitizedSvg,
  visualDiagramData,
  strictArabic = false,
  customContent,
  onDownloadPng,
  onClose,
}) => {
  const [zoomPercent, setZoomPercent] = useState<number>(100);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 bg-slate-950/80">
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-white truncate">{title}</h4>
            {subtitle && (
              <p dir="auto" className="bidi-plaintext text-xs text-slate-400 truncate mt-0.5">
                {normalizeMixedArabicEnglishSpacing(subtitle)}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setZoomPercent((z) => Math.max(100, z - 25))}
              disabled={zoomPercent <= 100}
              aria-label="تصغير"
              className="p-2 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="text-xs font-mono tabular-nums text-slate-300 min-w-[3.2rem] text-center">
              {zoomPercent}%
            </span>
            <button
              type="button"
              onClick={() => setZoomPercent((z) => Math.min(225, z + 25))}
              disabled={zoomPercent >= 225}
              aria-label="تكبير"
              className="p-2 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <ZoomIn className="w-4 h-4" />
            </button>

            {onDownloadPng && (
              <button
                type="button"
                onClick={onDownloadPng}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-500 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تحميل PNG</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق العرض المكبر"
              className="p-2 rounded-lg bg-slate-800 text-slate-200 hover:bg-red-500/20 hover:text-red-300 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-4 sm:p-6 flex items-start justify-center bg-slate-950/60">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={title}
              style={{ width: `${zoomPercent}%`, maxWidth: zoomPercent === 100 ? '100%' : 'none' }}
              className={`rounded-xl border border-slate-700 shadow-lg transition-[width] duration-150 ${
                isDarkStage ? 'bg-slate-950' : 'bg-white'
              }`}
            />
          ) : visualDiagramData ? (
            <div
              dir="rtl"
              style={{ width: `${zoomPercent}%`, maxWidth: zoomPercent === 100 ? '100%' : 'none' }}
              className="rounded-xl border border-sky-400/40 bg-[#0d1729] p-4 sm:p-6 transition-[width] duration-150"
            >
              <VisualDiagramCanvas data={visualDiagramData} strictArabic={strictArabic} />
            </div>
          ) : sanitizedSvg ? (
            <div
              dir="rtl"
              style={{ width: `${zoomPercent}%`, maxWidth: zoomPercent === 100 ? '100%' : 'none' }}
              className="rounded-xl border border-sky-400/40 bg-[#0b1528] p-3 sm:p-4 transition-[width] duration-150"
            >
              <SafeSvgCanvas sanitizedSvg={sanitizedSvg} />
            </div>
          ) : customContent ? (
            <div
              dir="rtl"
              data-modal-zoom={zoomPercent}
              style={{ fontSize: `${zoomPercent}%` }}
              className="lightbox-content-stage w-full rounded-xl border border-slate-700 bg-slate-900 p-4 sm:p-6 overflow-x-auto text-slate-100"
            >
              {customContent}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};

const ExpandableTableBlock: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="my-4 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-950/60">
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-100/90 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          جدول منظم
        </span>
        <button
          type="button"
          onClick={() => setIsExpanded(true)}
          data-testid="expand-table-btn"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-indigo-500/60 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors whitespace-nowrap"
        >
          <Expand className="w-3 h-3 shrink-0" />
          <span>تكبير الجدول</span>
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-right border-collapse">{children}</table>
      </div>

      {isExpanded && (
        <ImageLightboxModal
          title="عرض مكبر للجدول"
          customContent={
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse text-slate-100">
                {children}
              </table>
            </div>
          }
          onClose={() => setIsExpanded(false)}
        />
      )}
    </div>
  );
};

const ExpandableMathBlock: React.FC<{
  className?: string;
  children?: React.ReactNode;
}> = ({ className, children }) => {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="my-4 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50/70 dark:bg-slate-950/60">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-100/90 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          معادلة رياضية
        </span>
        <button
          type="button"
          onClick={() => setIsExpanded(true)}
          data-testid="expand-math-btn"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-indigo-500/60 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors whitespace-nowrap"
        >
          <Expand className="w-3 h-3 shrink-0" />
          <span>تكبير المعادلة</span>
        </button>
      </div>
      <div className="overflow-x-auto px-3 py-2">
        <span className={className}>{children}</span>
      </div>

      {isExpanded && (
        <ImageLightboxModal
          title="عرض مكبر للمعادلة"
          customContent={
            <div dir="ltr" className="py-4 px-2 flex justify-center overflow-x-auto">
              <span className={className}>{children}</span>
            </div>
          }
          onClose={() => setIsExpanded(false)}
        />
      )}
    </div>
  );
};

function readSourcesFromLocalStorage(): SourceItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { sources?: unknown };
    return Array.isArray(parsed?.sources)
      ? (parsed.sources.filter(
          (item): item is SourceItem =>
            Boolean(item) && typeof item === 'object' && typeof (item as SourceItem).id === 'string'
        ) as SourceItem[])
      : [];
  } catch {
    return [];
  }
}

const sourcePageSummaryCache = new Map<string, string>();

function readSettingsFromLocalStorage(): AppSettings {
  const defaults = createDefaultSettings();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as { settings?: Partial<AppSettings> };
    if (parsed?.settings && typeof parsed.settings === 'object') {
      return { ...defaults, ...parsed.settings };
    }
    return defaults;
  } catch {
    return defaults;
  }
}

async function downscaleDataUrlForSummary(
  dataUrl: string,
  maxWidth = 1024,
  quality = 0.72
): Promise<string> {
  if (typeof document === 'undefined' || !dataUrl.startsWith('data:image/')) {
    return dataUrl;
  }
  if (dataUrl.length <= 220_000) {
    return dataUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

const SourcePageVisualCard: React.FC<{
  citation: SourcePageCitation;
  sources?: SourceItem[];
  strictArabic?: boolean;
  subjectId?: string;
  disableLocalStorageFallback?: boolean;
}> = ({
  citation,
  sources = [],
  strictArabic = false,
  subjectId,
  disableLocalStorageFallback = false,
}) => {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [textExcerpt, setTextExcerpt] = useState<string>('');
  const [groundedSummary, setGroundedSummary] = useState<string>('');
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [isRelinkingPdf, setIsRelinkingPdf] = useState<boolean>(false);
  const [relinkError, setRelinkError] = useState<string>('');
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  const combinedSources = useMemo(() => {
    if (disableLocalStorageFallback) return sources;
    const stored = readSourcesFromLocalStorage();
    if (stored.length === 0) return sources;
    const seen = new Set(sources.map((s) => s.id));
    return [...sources, ...stored.filter((s) => !seen.has(s.id))];
  }, [sources, disableLocalStorageFallback]);

  const matchedSource = useMemo(() => {
    const exact = combinedSources.find((s) => s.id === citation.sourceId);
    if (exact) return exact;
    if (citation.sourceId === 'active_source') {
      const byPageImg = combinedSources.find(
        (s) =>
          s.active !== false &&
          Array.isArray(s.images) &&
          s.images.some((img) => img.pageNumber === citation.pageNumber)
      );
      if (byPageImg) return byPageImg;
      const byPdfOrBook = combinedSources.find(
        (s) =>
          s.active !== false &&
          (Boolean(s.hasPdfBlob) ||
            s.type === 'ministry_book' ||
            (typeof s.pageCount === 'number' && s.pageCount > 0))
      );
      if (byPdfOrBook) return byPdfOrBook;
    }
    const normTarget = normalizeSearchText(citation.sourceId);
    if (!normTarget) return undefined;
    return combinedSources.find(
      (s) =>
        normalizeSearchText(s.title) === normTarget ||
        normalizeSearchText(s.title).includes(normTarget) ||
        (s.sourceUrl && s.sourceUrl.trim() === citation.sourceId.trim())
    );
  }, [combinedSources, citation.sourceId, citation.pageNumber]);

  const resolvedSourceId = matchedSource?.id || citation.sourceId;

  const generateGroundedSummary = useCallback(
    async (
      actualPageText: string,
      actualPageImageUrl: string | null,
      isCancelled: () => boolean
    ) => {
      const cleanText = actualPageText
        .replace(/\[صفحة مصوّرة أو تحتوي على رسومات وأشكال توضيحية\]/g, '')
        .trim();
      const hasUsableImage = Boolean(
        actualPageImageUrl && isSafeSourceImageDataUrl(actualPageImageUrl)
      );

      if (!cleanText && !hasUsableImage) {
        return;
      }

      const cacheKey = [
        resolvedSourceId,
        citation.pageNumber,
        strictArabic ? 'ar' : 'mix',
        cleanText.slice(0, 120),
        hasUsableImage ? 'img' : 'txt',
      ].join('|');

      const cached = sourcePageSummaryCache.get(cacheKey);
      if (cached) {
        if (!isCancelled()) {
          setGroundedSummary(cached);
        }
        return;
      }

      try {
        const shouldSendImage = hasUsableImage && cleanText.length < 180;
        const preparedImage =
          shouldSendImage && actualPageImageUrl
            ? await downscaleDataUrlForSummary(actualPageImageUrl)
            : null;

        if (isCancelled()) return;

        const summary = await summarizeSourcePageContent({
          settings: readSettingsFromLocalStorage(),
          pageNumber: citation.pageNumber,
          pageText: cleanText || undefined,
          pageImageDataUrl: preparedImage,
          strictArabic,
          subjectId: matchedSource?.subjectId || subjectId,
        });

        if (summary && !isCancelled()) {
          sourcePageSummaryCache.set(cacheKey, summary);
          setGroundedSummary(summary);
        }
      } catch {
        // Keep normalized citation description gracefully if provider is unavailable
      }
    },
    [resolvedSourceId, citation.pageNumber, strictArabic, matchedSource?.subjectId, subjectId]
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setTextExcerpt('');
    setImageUrl(null);
    setGroundedSummary('');
    setRelinkError('');

    const findFallbackImage = (): string | null => {
      const imgs = matchedSource?.images || [];
      if (imgs.length === 0) return null;
      const exactPage = imgs.find(
        (img) =>
          img.pageNumber === citation.pageNumber &&
          isSafeSourceImageDataUrl(img.dataUrl)
      );
      if (exactPage) return exactPage.dataUrl;
      if (citation.pageNumber === 1 && isSafeSourceImageDataUrl(imgs[0]?.dataUrl)) {
        return imgs[0].dataUrl;
      }
      return null;
    };

    const loadSnapshot = async () => {
      const extractedPageText = extractSourcePageTextExcerpt(
        matchedSource?.content || '',
        citation.pageNumber
      );

      let resolvedImg: string | null = null;
      try {
        resolvedImg = await renderPdfPageAsImage(
          resolvedSourceId,
          citation.pageNumber,
          { scale: 2.0, sourceTitle: matchedSource?.title }
        );
      } catch {
        resolvedImg = findFallbackImage();
      }

      if (cancelled) return;

      if (resolvedImg) {
        setImageUrl(resolvedImg);
      } else {
        setTextExcerpt(extractedPageText);
      }
      setLoading(false);

      void generateGroundedSummary(extractedPageText, resolvedImg, () => cancelled);
    };

    void loadSnapshot();
    return () => {
      cancelled = true;
    };
  }, [resolvedSourceId, citation.pageNumber, matchedSource, generateGroundedSummary]);

  const handleInlinePdfSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isPdf =
      file.type === 'application/pdf' ||
      file.type.includes('pdf') ||
      file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setRelinkError('يرجى اختيار ملف PDF صحيح لعرض صورة الصفحة.');
      return;
    }

    setIsRelinkingPdf(true);
    setRelinkError('');

    try {
      await savePdfBlobForSource(resolvedSourceId, file, matchedSource?.title);
      const rawCitId = citation.sourceId.trim();
      if (rawCitId && rawCitId !== resolvedSourceId) {
        await savePdfBlobForSource(rawCitId, file, matchedSource?.title);
      }
      const renderedPng = await renderPdfPageAsImage(
        resolvedSourceId,
        citation.pageNumber,
        { scale: 2.0, sourceTitle: matchedSource?.title }
      );
      setImageUrl(renderedPng);
      setTextExcerpt('');
      const extractedPageText = extractSourcePageTextExcerpt(
        matchedSource?.content || '',
        citation.pageNumber
      );
      void generateGroundedSummary(extractedPageText, renderedPng, () => false);
    } catch (err) {
      setRelinkError(
        err instanceof Error
          ? err.message
          : 'تعذر عرض هذه الصفحة من ملف الـ PDF المختار. تأكد من أن الملف يطابق نفس المصدر.'
      );
    } finally {
      setIsRelinkingPdf(false);
    }
  };

  const sourceDisplayName = matchedSource?.title || 'ملف المصدر المرفق';
  const actualPageTextForGuard = useMemo(
    () =>
      textExcerpt ||
      extractSourcePageTextExcerpt(
        matchedSource?.content || '',
        citation.pageNumber
      ),
    [textExcerpt, matchedSource?.content, citation.pageNumber]
  );
  const displayDescription = useMemo(() => {
    const rawDesc = normalizeMixedArabicEnglishSpacing(
      groundedSummary || citation.description
    );
    return sanitizeHallucinatedPageCaption(rawDesc, {
      strictArabic,
      subjectId: matchedSource?.subjectId || subjectId,
      actualPageText: actualPageTextForGuard,
      pageNumber: citation.pageNumber,
    });
  }, [
    groundedSummary,
    citation.description,
    strictArabic,
    matchedSource?.subjectId,
    subjectId,
    actualPageTextForGuard,
    citation.pageNumber,
  ]);
  const fallbackContentPreview = useMemo(() => {
    if (textExcerpt) return textExcerpt;
    const rawContent = (matchedSource?.content || '').trim();
    if (!rawContent) return '';
    // If the source has no matching page marker for this page number, show a clean preview snippet
    const cleaned = rawContent
      .replace(/^\s*-{2,}\s*\[?\s*(?:صفحة|الصفحة|page)\s*[0-9٠-٩۰-۹]+\s*\]?\s*-{2,}\s*$/gim, '')
      .replace(/\[صفحة مصوّرة أو تحتوي على رسومات وأشكال توضيحية\]/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (!cleaned) return '';
    return cleaned.length > 700 ? `${cleaned.slice(0, 700).trim()}…` : cleaned;
  }, [textExcerpt, matchedSource]);

  // Never surface unverified cards or obvious cover/TOC/illegible text-only page excerpts
  if (disableLocalStorageFallback && !matchedSource) {
    return null;
  }
  if (!loading && !imageUrl) {
    if (textExcerpt && classifyBookPageNoise(textExcerpt) !== 'ok') {
      return null;
    }
    if (
      disableLocalStorageFallback &&
      (!textExcerpt || classifyBookPageNoise(fallbackContentPreview) !== 'ok')
    ) {
      return null;
    }
  }

  return (
    <div
      dir="rtl"
      className="my-4 rounded-2xl border border-indigo-500/30 bg-indigo-50/70 dark:bg-slate-900/90 overflow-hidden shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-indigo-500/10 dark:bg-indigo-500/15 border-b border-indigo-500/20">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 shrink-0">
                صفحة {citation.pageNumber} من الكتاب
              </span>
              <span
                aria-hidden="true"
                className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0"
              >
                ·
              </span>
              <span
                dir="ltr"
                title={sourceDisplayName}
                className="block min-w-0 max-w-[240px] text-[11px] text-slate-600 dark:text-slate-400 text-right overflow-hidden text-ellipsis whitespace-nowrap"
              >
                {sourceDisplayName}
              </span>
            </div>
            <p
              dir="auto"
              className="bidi-plaintext text-xs sm:text-sm font-semibold text-slate-900 dark:text-white leading-relaxed"
            >
              {displayDescription}
            </p>
          </div>
        </div>

        {imageUrl && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                triggerDataUrlDownload(
                  imageUrl,
                  `page-${citation.pageNumber}-${resolvedSourceId.slice(0, 12)}.png`
                )
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PNG</span>
            </button>
            <button
              type="button"
              onClick={() => setIsExpanded(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-500 transition-colors"
            >
              <Expand className="w-3.5 h-3.5" />
              <span>تكبير الصفحة</span>
            </button>
          </div>
        )}
      </div>

      <div className="p-3 sm:p-4">
        {loading ? (
          <div className="flex items-center justify-center gap-2.5 py-10 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            <Loader2 className="w-4 h-4 text-indigo-500 animate-spin" />
            <span>جاري استخراج صورة صفحة {citation.pageNumber} من الـ PDF...</span>
          </div>
        ) : imageUrl ? (
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            className="group relative block w-full text-center focus:outline-none"
            aria-label={`تكبير صفحة ${citation.pageNumber}: ${displayDescription}`}
          >
            <img
              src={imageUrl}
              alt={`${sourceDisplayName} - صفحة ${citation.pageNumber}: ${displayDescription}`}
              className="mx-auto max-h-[420px] w-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white shadow-md object-contain group-hover:ring-2 group-hover:ring-indigo-500 transition-all"
            />
          </button>
        ) : (
          <div className="rounded-xl border border-amber-500/25 bg-white/95 dark:bg-slate-950/80 p-3.5 sm:p-4 shadow-sm space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800 pb-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>مقتطف من الكتاب — صفحة {citation.pageNumber}</span>
              </div>
              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf"
                onChange={(e) => {
                  void handleInlinePdfSelect(e);
                }}
                className="hidden"
                aria-label="اختر ملف PDF لربطه وعرض صورة الصفحة"
              />
              <button
                type="button"
                disabled={isRelinkingPdf}
                onClick={() => pdfInputRef.current?.click()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 underline decoration-indigo-400/50 underline-offset-2 disabled:opacity-50 transition-colors"
              >
                {isRelinkingPdf ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Upload className="w-3 h-3" />
                )}
                <span>
                  {isRelinkingPdf
                    ? 'جاري ربط ملف PDF وعرض الصفحة...'
                    : 'ارفع ملف PDF لعرض صورة الصفحة'}
                </span>
              </button>
            </div>
            {relinkError && (
              <p dir="auto" className="text-xs font-medium text-red-600 dark:text-red-400">
                {relinkError}
              </p>
            )}
            {fallbackContentPreview ? (
              <p
                dir="auto"
                className="text-xs sm:text-sm leading-7 text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words"
              >
                {fallbackContentPreview}
              </p>
            ) : (
              <p dir="auto" className="text-xs leading-6 text-slate-600 dark:text-slate-400">
                هذا المرجع مسجل بعنوان «{sourceDisplayName}» (صفحة {citation.pageNumber}).
              </p>
            )}
          </div>
        )}
      </div>

      {isExpanded && imageUrl && (
        <ImageLightboxModal
          title={`${sourceDisplayName} — صفحة ${citation.pageNumber}`}
          subtitle={displayDescription}
          imageUrl={imageUrl}
          onDownloadPng={() =>
            triggerDataUrlDownload(
              imageUrl,
              `page-${citation.pageNumber}-${resolvedSourceId.slice(0, 12)}.png`
            )
          }
          onClose={() => setIsExpanded(false)}
        />
      )}
    </div>
  );
};

interface CachedWebImageEntry {
  thumburl: string | null;
}

const webImageLookupCache = new Map<string, CachedWebImageEntry>();

function isSafeHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL((rawUrl || '').trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const WebImageVisualCard: React.FC<{ directive: WebImageDirective }> = ({ directive }) => {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [imageFailed, setImageFailed] = useState<boolean>(false);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    const cleanQuery = directive.query.trim();
    const cacheKey = cleanQuery.toLowerCase();

    setLoading(true);
    setImageFailed(false);
    setImageUrl(null);

    if (!cleanQuery) {
      setLoading(false);
      return;
    }

    const cached = webImageLookupCache.get(cacheKey);
    if (cached) {
      setImageUrl(cached.thumburl);
      setLoading(false);
      return;
    }

    const fetchImage = async () => {
      try {
        const resp = await fetch(`/api/wiki-image?q=${encodeURIComponent(cleanQuery)}`);
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status}`);
        }
        const data = (await resp.json()) as {
          ok?: boolean;
          url?: string | null;
          thumburl?: string | null;
          imageUrl?: string | null;
        };
        const rawCandidate = data?.url ?? data?.thumburl ?? data?.imageUrl ?? '';
        const candidate = typeof rawCandidate === 'string' ? rawCandidate.trim() : '';
        const safeUrl = candidate && isSafeHttpsUrl(candidate) ? candidate : null;

        if (webImageLookupCache.size >= 150) {
          const oldest = webImageLookupCache.keys().next().value;
          if (oldest) webImageLookupCache.delete(oldest);
        }
        webImageLookupCache.set(cacheKey, { thumburl: safeUrl });

        if (!cancelled) {
          setImageUrl(safeUrl);
          setLoading(false);
        }
      } catch {
        webImageLookupCache.set(cacheKey, { thumburl: null });
        if (!cancelled) {
          setImageUrl(null);
          setLoading(false);
        }
      }
    };

    void fetchImage();
    return () => {
      cancelled = true;
    };
  }, [directive.query]);

  if (!loading && (!imageUrl || imageFailed)) {
    return null;
  }

  if (loading) {
    return (
      <div
        dir="rtl"
        className="my-4 rounded-2xl border border-slate-700/70 bg-slate-900/90 px-4 py-4 flex items-center gap-3 text-xs sm:text-sm text-slate-300 shadow-sm"
      >
        <Loader2 className="w-4 h-4 text-indigo-400 animate-spin shrink-0" />
        <span className="truncate">جاري تحميل الصورة التوضيحية: {directive.caption}</span>
      </div>
    );
  }

  return (
    <figure
      dir="rtl"
      className="my-4 rounded-2xl border border-slate-700/80 bg-slate-900 text-slate-100 overflow-hidden shadow-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-950/90 border-b border-slate-800">
        <div className="flex items-center gap-2 text-xs font-bold text-indigo-300">
          <FileImage className="w-4 h-4 text-indigo-400 shrink-0" />
          <span>صورة توضيحية تعليمية</span>
        </div>

        <button
          type="button"
          onClick={() => setIsExpanded(true)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-200 hover:bg-slate-700 transition-colors"
        >
          <Expand className="w-3.5 h-3.5" />
          <span>تكبير الصورة</span>
        </button>
      </div>

      <div className="p-3 sm:p-4 bg-slate-900 flex items-center justify-center">
        <button
          type="button"
          onClick={() => setIsExpanded(true)}
          className="group block w-full text-center focus:outline-none"
          aria-label={`تكبير الصورة: ${directive.caption}`}
        >
          <img
            src={imageUrl!}
            alt={directive.caption}
            loading="lazy"
            onError={() => setImageFailed(true)}
            className="mx-auto max-h-[380px] w-auto rounded-xl border border-slate-700/80 bg-slate-950 shadow-md object-contain group-hover:ring-2 group-hover:ring-indigo-500 transition-all"
          />
        </button>
      </div>

      <figcaption className="px-4 py-3 bg-slate-950/70 border-t border-slate-800 text-xs sm:text-sm font-medium text-slate-200 text-center">
        {directive.caption}
      </figcaption>

      {isExpanded && imageUrl && (
        <ImageLightboxModal
          title={directive.caption}
          imageUrl={imageUrl}
          isDarkStage={true}
          onClose={() => setIsExpanded(false)}
        />
      )}
    </figure>
  );
};

const DiagramMathText: React.FC<{
  text?: string;
  strictArabic?: boolean;
}> = ({ text = '', strictArabic = false }) => {
  const segments = useMemo(() => {
    if (!text) return [];
    if (strictArabic) return [{ type: 'text' as const, content: text }];
    return splitDiagramTextWithMath(text);
  }, [text, strictArabic]);

  if (!text) return null;
  if (strictArabic || (segments.length === 1 && segments[0].type === 'text')) {
    return <>{segments[0]?.content ?? text}</>;
  }

  return (
    <>
      {segments.map((seg, idx) => {
        if (seg.type === 'text') {
          return <React.Fragment key={`dt_${idx}`}>{seg.content}</React.Fragment>;
        }
        let html = '';
        try {
          html = katex.renderToString(seg.content, {
            displayMode: Boolean(seg.displayMode),
            throwOnError: false,
            strict: 'ignore',
            trust: false,
          });
        } catch {
          return (
            <span
              key={`dm_${idx}`}
              dir="ltr"
              className="diagram-math-inline font-mono text-sky-200"
            >
              {seg.content}
            </span>
          );
        }
        return seg.displayMode ? (
          <div
            key={`dm_${idx}`}
            dir="ltr"
            className="diagram-math-block"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <span
            key={`dm_${idx}`}
            dir="ltr"
            className="diagram-math-inline"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </>
  );
};

const DiagramSubNodeCard: React.FC<{
  node: VisualDiagramNode;
  childrenMap: Map<string, VisualDiagramNode[]>;
  visitedIds: Set<string>;
  strictArabic?: boolean;
}> = ({ node, childrenMap, visitedIds, strictArabic = false }) => {
  const children = (childrenMap.get(node.id) || []).filter(
    (c) => !visitedIds.has(c.id)
  );
  const nextVisited = new Set(visitedIds);
  children.forEach((c) => nextVisited.add(c.id));

  return (
    <div className="rounded-lg border border-sky-400/35 bg-[#162440] p-3 text-right shadow-sm">
      {node.badge && (
        <span className="inline-block mb-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-500/25 text-sky-100 border border-sky-400/45">
          <DiagramMathText text={node.badge} strictArabic={strictArabic} />
        </span>
      )}
      <h5 dir="auto" className="text-xs sm:text-sm font-bold text-white leading-snug">
        <DiagramMathText text={node.title} strictArabic={strictArabic} />
      </h5>
      {node.subtitle && (
        <div dir="auto" className="mt-1 text-xs text-slate-100/90 leading-relaxed whitespace-pre-line">
          <DiagramMathText text={node.subtitle} strictArabic={strictArabic} />
        </div>
      )}
      {children.length > 0 && (
        <div className="mt-2.5 pt-2.5 border-t border-sky-400/20 pr-3 border-r-2 border-r-sky-400/60 space-y-2">
          {children.map((child) => (
            <DiagramSubNodeCard
              key={child.id}
              node={child}
              childrenMap={childrenMap}
              visitedIds={nextVisited}
              strictArabic={strictArabic}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const VisualDiagramCanvas: React.FC<{
  data: VisualDiagramData;
  strictArabic?: boolean;
}> = ({ data, strictArabic = false }) => {
  const { rootNode, topBranches, childrenMap } = useMemo(() => {
    const map = new Map<string, VisualDiagramNode[]>();
    for (const node of data.nodes) {
      if (node.parentId) {
        const list = map.get(node.parentId) || [];
        list.push(node);
        map.set(node.parentId, list);
      }
    }

    const roots = data.nodes.filter((n) => n.parentId === null);
    if (roots.length === 1) {
      const root = roots[0];
      const directChildren = map.get(root.id) || [];
      return {
        rootNode: root,
        topBranches: directChildren,
        childrenMap: map,
      };
    }

    // Multiple roots or flat list: treat diagram title as root header and all root nodes as branches
    return {
      rootNode: null,
      topBranches: roots.length > 0 ? roots : data.nodes,
      childrenMap: map,
    };
  }, [data]);

  const rootTitle = data.title || rootNode?.title || 'مخطط توضيحي ذكي';
  const showRootNodeExtraTitle =
    Boolean(rootNode?.title) &&
    rootNode!.title.trim() !== rootTitle.trim();
  const rootSubtitle = rootNode?.subtitle || '';
  const rootBadge = rootNode?.badge || '';

  const gridColsClass =
    topBranches.length <= 1
      ? 'grid-cols-1 max-w-lg mx-auto'
      : topBranches.length === 2 || data.type === 'comparison'
        ? 'grid-cols-1 md:grid-cols-2'
        : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3';

  const crossbarWidthClass =
    topBranches.length === 2
      ? 'w-1/2'
      : topBranches.length >= 3
        ? 'w-2/3'
        : 'w-0';

  return (
    <div dir="rtl" className="w-full font-sans select-text">
      {/* Prominent High-Contrast Root Header Card */}
      <div className="max-w-xl mx-auto rounded-2xl border-2 border-sky-400/80 bg-gradient-to-l from-[#1e3a5f] to-[#312e81] px-5 py-4 text-center shadow-lg">
        {rootBadge && (
          <span className="inline-block mb-2 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-sky-400/20 text-sky-100 border border-sky-300/50">
            <DiagramMathText text={rootBadge} strictArabic={strictArabic} />
          </span>
        )}
        <h4 dir="auto" className="text-base sm:text-lg font-extrabold text-white leading-snug">
          <DiagramMathText text={rootTitle} strictArabic={strictArabic} />
        </h4>
        {showRootNodeExtraTitle && (
          <div dir="auto" className="mt-1 text-sm font-bold text-sky-200 leading-snug">
            <DiagramMathText text={rootNode?.title} strictArabic={strictArabic} />
          </div>
        )}
        {rootSubtitle && (
          <div dir="auto" className="mt-1.5 text-xs sm:text-sm text-sky-50/95 leading-relaxed whitespace-pre-line">
            <DiagramMathText text={rootSubtitle} strictArabic={strictArabic} />
          </div>
        )}
      </div>

      {/* Connector Lines & Responsive Branch Grid */}
      {topBranches.length > 0 && (
        <div className="mt-0">
          <div className="w-0.5 h-5 bg-sky-400/90 mx-auto" aria-hidden="true" />

          {topBranches.length > 1 && (
            <div
              className={`hidden md:block h-0.5 bg-sky-400/80 mx-auto ${crossbarWidthClass}`}
              aria-hidden="true"
            />
          )}

          <div className={`grid gap-4 ${gridColsClass}`}>
            {topBranches.map((branch) => {
              const grandchildren = (childrenMap.get(branch.id) || []).filter(
                (c) => c.id !== rootNode?.id && c.id !== branch.id
              );
              const visited = new Set<string>([
                ...(rootNode ? [rootNode.id] : []),
                branch.id,
                ...grandchildren.map((g) => g.id),
              ]);

              return (
                <div key={branch.id} className="flex flex-col">
                  <div
                    className="w-0.5 h-4 bg-sky-400/85 mx-auto shrink-0"
                    aria-hidden="true"
                  />
                  <div className="flex-1 rounded-xl border border-sky-400/40 bg-[#13223e] p-4 shadow-md text-right flex flex-col">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      {branch.badge ? (
                        <span className="inline-block px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-indigo-500/30 text-sky-100 border border-sky-400/45">
                          <DiagramMathText text={branch.badge} strictArabic={strictArabic} />
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-300">
                          <GitBranch className="w-3 h-3" />
                        </span>
                      )}
                    </div>

                    <h5 dir="auto" className="text-sm sm:text-base font-bold text-white leading-snug">
                      <DiagramMathText text={branch.title} strictArabic={strictArabic} />
                    </h5>

                    {branch.subtitle && (
                      <div dir="auto" className="mt-2 text-xs sm:text-sm text-slate-100/90 leading-relaxed whitespace-pre-line">
                        <DiagramMathText text={branch.subtitle} strictArabic={strictArabic} />
                      </div>
                    )}

                    {grandchildren.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-sky-400/20 pr-3 border-r-2 border-r-sky-400/60 space-y-2.5">
                        {grandchildren.map((child) => (
                          <DiagramSubNodeCard
                            key={child.id}
                            node={child}
                            childrenMap={childrenMap}
                            visitedIds={visited}
                            strictArabic={strictArabic}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

const GeometryFigureCard: React.FC<{
  figure: GeometryFigureResult;
  onShowAlternate?: () => void;
  alternateLabel?: string;
}> = ({ figure, onShowAlternate, alternateLabel }) => {
  const sanitizedSvg = useMemo(() => sanitizeSvgMarkup(figure.svg), [figure.svg]);
  const [downloadError, setDownloadError] = useState<string>('');
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  const handleDownloadPng = useCallback(async () => {
    if (!sanitizedSvg) return;
    setDownloadError('');
    setIsDownloading(true);
    try {
      const { width, height } = parseSvgDimensions(sanitizedSvg);
      const pngUrl = await svgMarkupToPngDataUrl(sanitizedSvg, width, height);
      triggerDataUrlDownload(pngUrl, `meridian-figure-${Date.now()}.png`);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'حدث خطأ أثناء تحميل الرسم كصورة PNG.'
      );
    } finally {
      setIsDownloading(false);
    }
  }, [sanitizedSvg]);

  return (
    <div
      dir="rtl"
      data-testid="geometry-figure-card"
      className="my-5 rounded-2xl border border-sky-400/45 bg-[#0d1729] text-slate-100 overflow-hidden shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-gradient-to-l from-[#1e3a5f]/90 to-[#111c33] border-b border-sky-400/25">
        <div className="flex items-center gap-2 min-w-0">
          <span className="p-1.5 rounded-lg bg-sky-500/20 text-sky-300 border border-sky-400/35 shrink-0">
            <Sparkles className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-bold text-sky-100 truncate">
              {figure.title}
            </div>
            <div className="text-[11px] text-sky-200/80 truncate">
              رسم توضيحي دقيق عالي التباين — قابل للتكبير والتحميل
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onShowAlternate && (
            <button
              type="button"
              onClick={onShowAlternate}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-800/90 text-slate-100 border border-slate-600/80 hover:border-sky-400/60 transition-colors"
            >
              <span>{alternateLabel || 'عرض المخطط النصي'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleDownloadPng()}
            disabled={isDownloading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors"
          >
            {isDownloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>تحميل PNG</span>
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-100 border border-slate-600/70 hover:bg-slate-700 transition-colors"
          >
            <Expand className="w-3.5 h-3.5" />
            <span>تكبير</span>
          </button>
        </div>
      </div>

      <div className="p-3 sm:p-5 bg-[#0b1528] overflow-x-auto">
        <div className="min-w-[300px] max-w-3xl mx-auto">
          <SafeSvgCanvas sanitizedSvg={sanitizedSvg} />
        </div>
        {figure.subtitle && (
          <p
            dir="auto"
            className="mt-3 text-center text-xs sm:text-sm font-medium text-sky-100/90 leading-relaxed"
          >
            {figure.subtitle}
          </p>
        )}
      </div>

      {downloadError && (
        <div className="px-4 py-2 bg-red-500/10 border-t border-red-500/30 text-xs text-red-300">
          {downloadError}
        </div>
      )}

      {isExpanded && (
        <ImageLightboxModal
          title={figure.title}
          subtitle={figure.subtitle}
          sanitizedSvg={sanitizedSvg}
          onDownloadPng={() => void handleDownloadPng()}
          onClose={() => setIsExpanded(false)}
        />
      )}
    </div>
  );
};

const FallbackDiagramCard: React.FC<{
  rawCode: string;
  strictArabic?: boolean;
}> = ({ rawCode, strictArabic = false }) => {
  const summary = useMemo(
    () => buildFallbackDiagramSummary(rawCode, strictArabic),
    [rawCode, strictArabic]
  );

  return (
    <div
      dir="rtl"
      data-testid="fallback-diagram-card"
      className="my-5 rounded-2xl border border-sky-400/40 bg-[#0d1729] text-slate-100 overflow-hidden shadow-md"
    >
      <div className="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-l from-[#1e3a5f]/85 to-[#111c33] border-b border-sky-400/25">
        <Sparkles className="w-4 h-4 text-sky-300 shrink-0" />
        <span className="text-xs font-bold text-sky-100">{summary.title}</span>
      </div>
      <div className="p-4 sm:p-5 grid gap-2.5 sm:grid-cols-2">
        {summary.points.map((point, idx) => (
          <div
            key={`${idx}_${point.slice(0, 12)}`}
            className="flex items-start gap-2.5 rounded-xl border border-sky-400/30 bg-[#14233f] px-3.5 py-2.5"
          >
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-sky-500/20 text-sky-200 border border-sky-400/40 text-xs font-bold shrink-0">
              {idx + 1}
            </span>
            <div dir="auto" className="text-xs sm:text-sm text-slate-100 leading-relaxed">
              <DiagramMathText text={point} strictArabic={strictArabic} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const VisualDiagram: React.FC<{
  rawCode: string;
  lessonContextText?: string;
  strictArabic?: boolean;
}> = ({ rawCode, lessonContextText = '', strictArabic = false }) => {
  const captureRef = useRef<HTMLDivElement | null>(null);
  const [downloadError, setDownloadError] = useState<string>('');
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [preferCards, setPreferCards] = useState<boolean>(false);

  const diagramData = useMemo(() => parseDiagramBlock(rawCode), [rawCode]);
  const geometryFigure = useMemo(() => {
    if (!shouldUpgradeDiagramToGeometryFigure(rawCode, lessonContextText)) {
      return null;
    }
    return buildGeometryFigureFromContext(lessonContextText, {
      strictArabic,
      preferDiagramText: rawCode,
    });
  }, [rawCode, lessonContextText, strictArabic]);

  const handleDownloadPng = useCallback(async () => {
    const el = captureRef.current;
    if (!el) return;

    setDownloadError('');
    setIsDownloading(true);
    try {
      const pngUrl = await toPng(el, {
        pixelRatio: 2,
        backgroundColor: '#0d1729',
        skipFonts: true,
        cacheBust: true,
      });
      triggerDataUrlDownload(pngUrl, `meridian-diagram-${Date.now()}.png`);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'حدث خطأ أثناء تحميل المخطط كصورة PNG.'
      );
    } finally {
      setIsDownloading(false);
    }
  }, []);

  if (geometryFigure && !preferCards) {
    return (
      <GeometryFigureCard
        figure={geometryFigure}
        onShowAlternate={diagramData ? () => setPreferCards(true) : undefined}
        alternateLabel="عرض المخطط النصي"
      />
    );
  }

  if (!diagramData) {
    return <FallbackDiagramCard rawCode={rawCode} strictArabic={strictArabic} />;
  }

  return (
    <div
      dir="rtl"
      className="my-4 rounded-2xl border border-sky-400/40 bg-[#0d1729] text-slate-100 overflow-hidden shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-gradient-to-l from-[#1e3a5f]/85 to-[#111c33] border-b border-sky-400/25">
        <div className="flex items-center gap-2 text-xs font-bold text-sky-100">
          <Sparkles className="w-4 h-4 text-sky-300 shrink-0" />
          <span>مخطط توضيحي ذكي</span>
        </div>

        <div className="flex items-center gap-2">
          {geometryFigure && (
            <button
              type="button"
              onClick={() => setPreferCards(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-sky-500/20 text-sky-100 border border-sky-400/40 hover:bg-sky-500/30 transition-colors"
            >
              <span>عرض الشكل الهندسي</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleDownloadPng()}
            disabled={isDownloading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors"
          >
            {isDownloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>تحميل PNG</span>
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-100 border border-slate-600/70 hover:bg-slate-700 transition-colors"
          >
            <Expand className="w-3.5 h-3.5" />
            <span>تكبير</span>
          </button>
        </div>
      </div>

      <div
        ref={captureRef}
        data-visual-diagram="true"
        className="p-4 sm:p-6 bg-[#0d1729]"
      >
        <VisualDiagramCanvas data={diagramData} strictArabic={strictArabic} />
      </div>

      {downloadError && (
        <div className="px-4 py-2 bg-red-500/10 border-t border-red-500/30 text-xs text-red-300">
          {downloadError}
        </div>
      )}

      {isExpanded && (
        <ImageLightboxModal
          title={diagramData.title || 'مخطط توضيحي ذكي'}
          visualDiagramData={diagramData}
          strictArabic={strictArabic}
          onDownloadPng={() => void handleDownloadPng()}
          onClose={() => setIsExpanded(false)}
        />
      )}
    </div>
  );
};

const SvgDiagramCard: React.FC<{
  rawSvg: string;
  strictArabic?: boolean;
}> = ({ rawSvg, strictArabic = false }) => {
  const sanitizedSvg = useMemo(() => {
    const clean = sanitizeSvgMarkup(rawSvg);
    return clean ? enhanceSvgContrastForDarkUi(clean) : '';
  }, [rawSvg]);
  const [downloadError, setDownloadError] = useState<string>('');
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  const handleDownloadPng = useCallback(async () => {
    if (!sanitizedSvg) return;
    setDownloadError('');
    setIsDownloading(true);
    try {
      const { width, height } = parseSvgDimensions(sanitizedSvg);
      const pngUrl = await svgMarkupToPngDataUrl(sanitizedSvg, width, height);
      triggerDataUrlDownload(pngUrl, `meridian-diagram-${Date.now()}.png`);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'حدث خطأ أثناء تحميل الرسم كصورة PNG.'
      );
    } finally {
      setIsDownloading(false);
    }
  }, [sanitizedSvg]);

  if (!sanitizedSvg) {
    return <FallbackDiagramCard rawCode={rawSvg} strictArabic={strictArabic} />;
  }

  return (
    <div
      dir="rtl"
      className="my-4 rounded-2xl border border-sky-400/45 bg-[#0d1729] text-slate-100 overflow-hidden shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-gradient-to-l from-[#1e3a5f]/85 to-[#111c33] border-b border-sky-400/25">
        <div className="flex items-center gap-2 text-xs font-bold text-sky-100">
          <Sparkles className="w-4 h-4 text-sky-300 shrink-0" />
          <span>مخطط توضيحي ذكي</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDownloadPng()}
            disabled={isDownloading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors"
          >
            {isDownloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>تحميل PNG</span>
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-100 border border-slate-600/70 hover:bg-slate-700 transition-colors"
          >
            <Expand className="w-3.5 h-3.5" />
            <span>تكبير</span>
          </button>
        </div>
      </div>

      <div className="p-3 sm:p-5 bg-[#0b1528] overflow-x-auto">
        <div className="min-w-[320px] max-w-full mx-auto">
          <SafeSvgCanvas sanitizedSvg={sanitizedSvg} />
        </div>
      </div>

      {downloadError && (
        <div className="px-4 py-2 bg-red-500/10 border-t border-red-500/30 text-xs text-red-300">
          {downloadError}
        </div>
      )}

      {isExpanded && (
        <ImageLightboxModal
          title="مخطط توضيحي ذكي"
          sanitizedSvg={sanitizedSvg}
          onDownloadPng={() => void handleDownloadPng()}
          onClose={() => setIsExpanded(false)}
        />
      )}
    </div>
  );
};

let mermaidInitialized = false;
let mermaidRenderCounter = 0;

const MermaidDiagramCard: React.FC<{
  rawCode: string;
  lessonContextText?: string;
  strictArabic?: boolean;
}> = ({ rawCode, lessonContextText = '', strictArabic = false }) => {
  const prepared = useMemo(() => prepareStrictEnglishMermaidCode(rawCode), [rawCode]);
  const geometryFigure = useMemo(() => {
    if (!shouldUpgradeDiagramToGeometryFigure(rawCode, lessonContextText)) {
      return null;
    }
    return buildGeometryFigureFromContext(lessonContextText, {
      strictArabic,
      preferDiagramText: rawCode,
    });
  }, [rawCode, lessonContextText, strictArabic]);

  const [sanitizedSvg, setSanitizedSvg] = useState<string>('');
  const [preferFlowchart, setPreferFlowchart] = useState<boolean>(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'invalid'>(() =>
    prepared.isValidStructure ? 'loading' : 'invalid'
  );
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [downloading, setDownloading] = useState<boolean>(false);
  const [downloadError, setDownloadError] = useState<string>('');

  useEffect(() => {
    if (geometryFigure && !preferFlowchart) {
      return;
    }
    if (!prepared.isValidStructure || !prepared.code) {
      setSanitizedSvg('');
      setStatus('invalid');
      return;
    }

    let cancelled = false;
    setStatus('loading');

    (async () => {
      try {
        const mermaidModule = await import('mermaid');
        const mermaidApi = mermaidModule.default || mermaidModule;
        if (!mermaidInitialized) {
          mermaidApi.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            theme: 'base',
            flowchart: {
              htmlLabels: false,
              curve: 'basis',
              padding: 16,
            },
            themeVariables: {
              darkMode: true,
              background: '#0b1528',
              primaryColor: '#1e3a5f',
              primaryTextColor: '#f8fafc',
              primaryBorderColor: '#38bdf8',
              lineColor: '#38bdf8',
              secondaryColor: '#312e81',
              secondaryTextColor: '#f8fafc',
              secondaryBorderColor: '#818cf8',
              tertiaryColor: '#172554',
              tertiaryTextColor: '#f8fafc',
              edgeLabelBackground: '#13223e',
              textColor: '#f8fafc',
              fontFamily: 'ui-sans-serif, system-ui, sans-serif',
            },
          });
          mermaidInitialized = true;
        }

        // Strict pre-render validation with mermaid.parse() so broken syntax or single-node boxes never render
        const parsedOk = await mermaidApi.parse(prepared.code, { suppressErrors: true });
        if (!parsedOk) {
          if (!cancelled) {
            setSanitizedSvg('');
            setStatus('invalid');
          }
          return;
        }

        mermaidRenderCounter += 1;
        const renderId = `meridian_mmd_${mermaidRenderCounter}_${Date.now()}`;
        const rendered = await mermaidApi.render(renderId, prepared.code);
        const safeSvg = sanitizeSvgMarkup(rendered?.svg || '');
        if (!cancelled) {
          if (safeSvg) {
            setSanitizedSvg(enhanceSvgContrastForDarkUi(safeSvg));
            setStatus('ready');
          } else {
            setSanitizedSvg('');
            setStatus('invalid');
          }
        }
      } catch {
        if (!cancelled) {
          setSanitizedSvg('');
          setStatus('invalid');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [prepared, geometryFigure, preferFlowchart]);

  const handleDownloadPng = useCallback(async () => {
    if (!sanitizedSvg) return;
    setDownloading(true);
    setDownloadError('');
    try {
      const { width, height } = parseSvgDimensions(sanitizedSvg);
      const pngUrl = await svgMarkupToPngDataUrl(sanitizedSvg, width, height);
      triggerDataUrlDownload(pngUrl, `meridian-diagram-${Date.now()}.png`);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'تعذر تحميل المخطط كصورة PNG.'
      );
    } finally {
      setDownloading(false);
    }
  }, [sanitizedSvg]);

  if (geometryFigure && !preferFlowchart) {
    return (
      <GeometryFigureCard
        figure={geometryFigure}
        onShowAlternate={
          prepared.isValidStructure ? () => setPreferFlowchart(true) : undefined
        }
        alternateLabel="عرض المخطط النصي"
      />
    );
  }

  if (status === 'invalid') {
    return <FallbackDiagramCard rawCode={rawCode} strictArabic={strictArabic} />;
  }

  if (status === 'loading') {
    return (
      <div className="my-5 rounded-2xl border border-sky-400/35 bg-[#0d1729] px-4 py-6 flex items-center justify-center gap-2 text-xs text-sky-100">
        <Loader2 className="w-4 h-4 animate-spin text-sky-300" />
        <span>جاري تجهيز المخطط التوضيحي الذكي...</span>
      </div>
    );
  }

  return (
    <div className="my-5 rounded-2xl border border-sky-400/45 bg-[#0d1729] shadow-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-gradient-to-l from-[#1e3a5f]/90 to-[#111c33] border-b border-sky-400/25">
        <div className="flex items-center gap-2 min-w-0">
          <span className="p-1.5 rounded-lg bg-sky-500/20 text-sky-300 border border-sky-400/35 shrink-0">
            <GitBranch className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-bold text-sky-100 truncate">
              مخطط توضيحي ذكي
            </div>
            <div className="text-[11px] text-sky-200/80 truncate">
              مخطط علمي موثّق عالي التباين — قابل للتكبير والتحميل
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {geometryFigure && (
            <button
              type="button"
              onClick={() => setPreferFlowchart(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-sky-500/20 text-sky-100 border border-sky-400/40 hover:bg-sky-500/30 transition-colors"
            >
              <span>عرض الشكل الهندسي</span>
            </button>
          )}
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownloadPng()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/25 text-emerald-200 hover:bg-emerald-600/35 border border-emerald-400/40 transition-colors disabled:opacity-50"
          >
            {downloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>تحميل PNG</span>
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-100 border border-slate-600/70 hover:bg-slate-700 transition-colors"
          >
            <Expand className="w-3.5 h-3.5" />
            <span>تكبير</span>
          </button>
        </div>
      </div>

      <div dir="ltr" className="p-4 sm:p-5 bg-[#0b1528] overflow-x-auto">
        <div className="min-w-[300px] max-w-full mx-auto flex justify-center">
          <SafeSvgCanvas sanitizedSvg={sanitizedSvg} />
        </div>
      </div>

      {downloadError && (
        <div className="px-4 py-2 bg-red-500/10 border-t border-red-500/30 text-xs text-red-300">
          {downloadError}
        </div>
      )}

      {isExpanded && (
        <ImageLightboxModal
          title="مخطط توضيحي ذكي"
          sanitizedSvg={sanitizedSvg}
          onDownloadPng={() => void handleDownloadPng()}
          onClose={() => setIsExpanded(false)}
        />
      )}
    </div>
  );
};

function extractTextFromReactNode(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractTextFromReactNode).join('');
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractTextFromReactNode(node.props.children);
  }
  return '';
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  content,
  className = '',
  sources = [],
  subjectId,
  subjectNameAr,
  fontScale = 100,
  allowedSourcePages = null,
  strictPageAllowlist = false,
}) => {
  const isWebImagesBlocked = useMemo(() => {
    if (subjectId || subjectNameAr) {
      return isWebImageForbiddenSubject(subjectNameAr, subjectId);
    }
    const referencedIds = extractReferencedSourceIdsFromMarkdown(content || '');
    if (referencedIds.length === 0) return false;
    const allSources =
      sources.length > 0 ? sources : readSourcesFromLocalStorage();
    const matchedSubjects = referencedIds
      .map((id) => allSources.find((s) => s.id === id)?.subjectId)
      .filter((sId): sId is SubjectId => Boolean(sId));
    if (matchedSubjects.length === 0) return false;
    return matchedSubjects.every((sId) => isWebImageForbiddenSubject(undefined, sId));
  }, [subjectId, subjectNameAr, content, sources]);

  const isStrictArabic = useMemo(
    () =>
      isStrictArabicSubject(
        subjectNameAr,
        subjectId === 'general' ? undefined : subjectId
      ),
    [subjectNameAr, subjectId]
  );

  const isEnglishContent = useMemo(() => {
    if (isStrictArabic) return false;
    const raw = (content || '').slice(0, 3000);
    const latinCount = (raw.match(/[A-Za-z]/g) || []).length;
    const arabicCount = (raw.match(/[\u0600-\u06FF]/g) || []).length;
    return latinCount >= 40 && arabicCount <= latinCount * 0.2;
  }, [content, isStrictArabic]);

  const segments = useMemo(() => {
    const cleanInput = isWebImagesBlocked
      ? stripWebImageDirectives(content || '')
      : content || '';
    const cleanedInlineTags = cleanLeakedPromptInstructions(
      cleanLeakedInlineSourceTags(cleanInput)
    );
    const spacedTerms = isStrictArabic
      ? cleanedInlineTags
      : separateGluedArabicPrefixFromLatin(cleanedInlineTags);
    const spacedArabicExamples = preserveArabicExampleSpacing(spacedTerms);
    const dedupedPages = deduplicatePageImageTags(spacedArabicExamples);
    const sanitizedEquations = isStrictArabic
      ? dedupedPages
      : sanitizeLatexEquations(dedupedPages);
    const normalized = normalizeSvgCodeBlocksInMarkdown(sanitizedEquations);
    const split = splitMarkdownWithVisualMarkers(normalized);
    const afterWebFilter = isWebImagesBlocked
      ? split.filter((seg) => seg.type !== 'web_image')
      : split;
    if (!strictPageAllowlist) {
      return afterWebFilter;
    }
    return afterWebFilter.filter((seg) => {
      if (seg.type !== 'source_page') return true;
      if (!allowedSourcePages) return false;
      const entries = Object.entries(allowedSourcePages);
      if (entries.length === 0) return false;
      const { sourceId, pageNumber } = seg.citation;
      if (Object.prototype.hasOwnProperty.call(allowedSourcePages, sourceId)) {
        const allowedPages = allowedSourcePages[sourceId];
        return allowedPages.length === 0 || allowedPages.includes(pageNumber);
      }
      if (sourceId === 'active_source') {
        return entries.some(
          ([, allowedPages]) =>
            allowedPages.length === 0 || allowedPages.includes(pageNumber)
        );
      }
      return false;
    });
  }, [content, isWebImagesBlocked, isStrictArabic, strictPageAllowlist, allowedSourcePages]);

  const markdownComponents = useMemo(
    () => ({
      h1: ({ children }: { children?: React.ReactNode }) => (
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-6 mb-3 pb-2 border-b border-slate-200 dark:border-slate-800">
          {children}
        </h1>
      ),
      h2: ({ children }: { children?: React.ReactNode }) => (
        <h2 className="text-lg sm:text-xl font-bold text-indigo-700 dark:text-indigo-300 mt-5 mb-2.5">
          {children}
        </h2>
      ),
      h3: ({ children }: { children?: React.ReactNode }) => (
        <h3 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 mt-4 mb-2">
          {children}
        </h3>
      ),
      p: ({ children }: { children?: React.ReactNode }) => (
        <p className="mb-3.5 leading-7 text-slate-700 dark:text-slate-200">{children}</p>
      ),
      ul: ({ children }: { children?: React.ReactNode }) => (
        <ul className="list-disc list-inside space-y-1.5 mb-4 pr-2 text-slate-700 dark:text-slate-200">
          {children}
        </ul>
      ),
      ol: ({ children }: { children?: React.ReactNode }) => (
        <ol className="list-decimal list-inside space-y-1.5 mb-4 pr-2 text-slate-700 dark:text-slate-200">
          {children}
        </ol>
      ),
      li: ({ children }: { children?: React.ReactNode }) => (
        <li className="leading-7">{children}</li>
      ),
      blockquote: ({ children }: { children?: React.ReactNode }) => (
        <blockquote className="my-4 p-4 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
          {children}
        </blockquote>
      ),
      table: ({ children }: { children?: React.ReactNode }) => (
        <ExpandableTableBlock>{children}</ExpandableTableBlock>
      ),
      span: ({
        className: spanClass,
        children,
        ...props
      }: React.ComponentPropsWithoutRef<'span'>) => {
        if (typeof spanClass === 'string' && spanClass.split(/\s+/).includes('katex-display')) {
          return <ExpandableMathBlock className={spanClass}>{children}</ExpandableMathBlock>;
        }
        return (
          <span className={spanClass} {...props}>
            {children}
          </span>
        );
      },
      thead: ({ children }: { children?: React.ReactNode }) => (
        <thead className="bg-slate-100 dark:bg-slate-800/90 text-slate-900 dark:text-slate-100">
          {children}
        </thead>
      ),
      th: ({ children }: { children?: React.ReactNode }) => (
        <th className="px-4 py-2.5 font-semibold border-b border-slate-200 dark:border-slate-700">
          {children}
        </th>
      ),
      td: ({ children }: { children?: React.ReactNode }) => (
        <td className="px-4 py-2.5 border-b border-slate-200/70 dark:border-slate-800/80">
          {children}
        </td>
      ),
      pre: ({ children }: { children?: React.ReactNode }) => {
        const childArray = React.Children.toArray(children);
        const firstChild = childArray[0];
        if (
          React.isValidElement<{ className?: string; children?: React.ReactNode }>(
            firstChild
          )
        ) {
          const codeClass = String(firstChild.props.className || '');
          const rawCode = extractTextFromReactNode(firstChild.props.children).trim();

          const isMermaidBlock =
            codeClass.includes('language-mermaid') ||
            ((!codeClass || codeClass === 'language-text') &&
              (/^\s*(?:flowchart\s+(?:TD|TB|BT|LR|RL)|graph\s+(?:TD|TB|BT|LR|RL)|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram)\b/i.test(
                rawCode
              ) ||
                (!/^\s*\{/.test(rawCode) &&
                  /[A-Za-z][A-Za-z0-9_-]*\s*(?:\[[^\]]+\]|\([^)]+\))?\s*(?:--+>|==+>)\s*[A-Za-z]/.test(
                    rawCode
                  ))));

          if (isMermaidBlock && rawCode) {
            return (
              <MermaidDiagramCard
                rawCode={rawCode}
                lessonContextText={content}
                strictArabic={isStrictArabic}
              />
            );
          }

          const isDiagramBlock =
            codeClass.includes('language-diagram') ||
            (codeClass.includes('language-json') &&
              /"nodes"\s*:\s*\[/.test(rawCode)) ||
            ((!codeClass || codeClass === 'language-text') &&
              /^\s*\{[\s\S]*"nodes"\s*:\s*\[[\s\S]*\}\s*$/.test(rawCode));

          if (isDiagramBlock && rawCode) {
            return (
              <VisualDiagram
                rawCode={rawCode}
                lessonContextText={content}
                strictArabic={isStrictArabic}
              />
            );
          }

          const isSvgBlock =
            codeClass.includes('language-svg') ||
            ((codeClass.includes('language-xml') || codeClass.includes('language-html')) &&
              /^\s*<svg\b[\s\S]*<\/svg>\s*$/i.test(rawCode));

          if (isSvgBlock && rawCode) {
            return <SvgDiagramCard rawSvg={rawCode} strictArabic={isStrictArabic} />;
          }
        }

        return (
          <pre
            dir="ltr"
            className="my-4 p-4 rounded-xl bg-slate-900 text-slate-100 border border-slate-800 overflow-x-auto text-xs sm:text-sm font-mono leading-relaxed"
          >
            {children}
          </pre>
        );
      },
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
            className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 font-mono text-xs sm:text-sm"
            {...props}
          >
            {children}
          </code>
        );
      },
      strong: ({ children }: { children?: React.ReactNode }) => (
        <strong className="font-bold text-slate-900 dark:text-white">{children}</strong>
      ),
    }),
    [content, isStrictArabic]
  );

  const safeFontScale = fontScale === 115 || fontScale === 130 ? fontScale : 100;

  const autoGeometryFigure = useMemo(() => {
    const raw = content || '';
    if (!raw.trim()) return null;
    const hasEmbeddedDiagram = /```(?:svg|diagram|mermaid)\b|<svg\b/i.test(raw);
    if (hasEmbeddedDiagram) return null;
    return buildGeometryFigureFromContext(raw, { strictArabic: isStrictArabic });
  }, [content, isStrictArabic]);

  return (
    <div
      dir={isEnglishContent ? 'ltr' : 'rtl'}
      data-lesson-scale={safeFontScale}
      className={`prose prose-sm sm:prose-base dark:prose-invert max-w-none text-slate-800 dark:text-slate-200 leading-relaxed ${isEnglishContent ? 'text-left' : 'text-right'} ${className}`}
    >
      {segments.map((seg, idx) =>
        seg.type === 'source_page' ? (
          <SourcePageVisualCard
            key={`page_${idx}_${seg.citation.sourceId}_${seg.citation.pageNumber}`}
            citation={seg.citation}
            sources={sources}
            strictArabic={isStrictArabicSubject(
              subjectNameAr,
              subjectId === 'general' ? undefined : subjectId
            )}
            subjectId={subjectId === 'general' ? undefined : subjectId}
            disableLocalStorageFallback={strictPageAllowlist}
          />
        ) : seg.type === 'web_image' ? (
          <WebImageVisualCard
            key={`webimg_${idx}_${seg.image.query}`}
            directive={seg.image}
          />
        ) : (
          <ReactMarkdown
            key={`md_${idx}`}
            remarkPlugins={[remarkGfm, remarkMath]}
            rehypePlugins={[rehypeKatex]}
            components={markdownComponents}
          >
            {seg.content}
          </ReactMarkdown>
        )
      )}
      {autoGeometryFigure && <GeometryFigureCard figure={autoGeometryFigure} />}
    </div>
  );
};
