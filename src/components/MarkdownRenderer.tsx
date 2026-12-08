import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import mermaid from 'mermaid';
import {
  AlertTriangle,
  BookOpen,
  Download,
  Expand,
  FileImage,
  FileText,
  Loader2,
  Sparkles,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { SourceItem, SubjectId } from '../types/study';
import {
  extractSourcePageTextExcerpt,
  renderPdfPageAsImage,
} from '../utils/pdfExtractor';
import {
  extractReferencedSourceIdsFromMarkdown,
  isWebImageForbiddenSubject,
  normalizeMermaidSyntax,
  normalizeSvgCodeBlocksInMarkdown,
  parseSvgDimensions,
  sanitizeSvgMarkup,
  splitMarkdownWithVisualMarkers,
  stripWebImageDirectives,
  type SourcePageCitation,
  type WebImageDirective,
} from '../utils/visualMarkers';
import { isSafeSourceImageDataUrl, normalizeSearchText } from '../utils/sourceLookup';
import { STORAGE_KEY } from '../utils/studyLogic';

interface MarkdownRendererProps {
  content: string;
  className?: string;
  sources?: SourceItem[];
  subjectId?: SubjectId | 'general';
  subjectNameAr?: string;
}

let mermaidInitialized = false;
function ensureMermaidInitialized() {
  if (mermaidInitialized) return;
  mermaid.initialize({
    startOnLoad: false,
    suppressErrorRendering: true,
    theme: 'base',
    securityLevel: 'loose',
    themeVariables: {
      primaryColor: '#1e1b4b',
      primaryTextColor: '#f8fafc',
      primaryBorderColor: '#818cf8',
      lineColor: '#94a3b8',
      secondaryColor: '#0f172a',
      tertiaryColor: '#1e293b',
    },
    flowchart: {
      htmlLabels: true,
      curve: 'basis',
    },
  });
  mermaidInitialized = true;
}

function cleanupMermaidArtifacts(diagramId?: string) {
  if (typeof document === 'undefined') return;
  if (diagramId) {
    document.getElementById(`d${diagramId}`)?.remove();
    const strayEl = document.getElementById(diagramId);
    if (strayEl && strayEl.parentElement === document.body) {
      strayEl.remove();
    }
  }
  document
    .querySelectorAll(
      'body > svg[id^="dmermaid"], body > svg[id^="dmeridian_mmd_"], body > div[id^="dmermaid"], body > div[id^="dmeridian_mmd_"], body > svg[aria-roledescription="error"]'
    )
    .forEach((el) => el.remove());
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

/**
 * Strips any <script> tags and inline on* / javascript: handlers from parsed SVG nodes
 * before mounting into the DOM.
 */
function hardenParsedSvgElement(svgRoot: Element) {
  svgRoot.querySelectorAll('script, iframe, object, embed').forEach((el) => el.remove());
  const allNodes = [svgRoot, ...Array.from(svgRoot.querySelectorAll('*'))];
  for (const node of allNodes) {
    for (const attr of Array.from(node.attributes)) {
      const lowerName = attr.name.toLowerCase();
      const val = attr.value.trim();
      if (
        lowerName.startsWith('on') ||
        /javascript:|vbscript:/i.test(val)
      ) {
        node.removeAttribute(attr.name);
      }
    }
  }
}

function SvgClonePreview({ sourceSvg }: { sourceSvg: SVGSVGElement | null }) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !sourceSvg) return;
    const cloned = sourceSvg.cloneNode(true) as SVGSVGElement;
    cloned.removeAttribute('style');
    cloned.style.maxWidth = '100%';
    cloned.style.height = 'auto';
    cloned.style.display = 'block';
    cloned.style.margin = '0 auto';
    host.replaceChildren(cloned);
    return () => {
      host.replaceChildren();
    };
  }, [sourceSvg]);

  return <div ref={hostRef} className="w-full flex items-center justify-center" />;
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

function getSvgExportSize(svgEl: SVGSVGElement): { width: number; height: number } {
  const vb = svgEl.getAttribute('viewBox');
  if (vb) {
    const parts = vb
      .trim()
      .split(/[\s,]+/)
      .map((n) => Number.parseFloat(n));
    if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3]) && parts[2] > 0 && parts[3] > 0) {
      return { width: Math.ceil(parts[2]), height: Math.ceil(parts[3]) };
    }
  }
  const rect = svgEl.getBoundingClientRect();
  if (rect.width > 10 && rect.height > 10) {
    return { width: Math.ceil(rect.width), height: Math.ceil(rect.height) };
  }
  return { width: 900, height: 500 };
}

/**
 * Replaces <foreignObject> HTML node labels (produced by Mermaid htmlLabels: true) with pure
 * SVG <text>/<tspan> elements so canvas export succeeds without cross-origin/tainted-canvas errors.
 */
function replaceForeignObjectsWithSvgText(svgClone: SVGSVGElement) {
  const foreignObjects = Array.from(svgClone.querySelectorAll('foreignObject'));
  const svgNs = 'http://www.w3.org/2000/svg';

  for (const fo of foreignObjects) {
    fo.querySelectorAll('br').forEach((br) => {
      br.replaceWith('\n');
    });
    const lines = (fo.textContent || '')
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .filter(Boolean);
    const x = Number.parseFloat(fo.getAttribute('x') || '0') || 0;
    const y = Number.parseFloat(fo.getAttribute('y') || '0') || 0;
    const width = Number.parseFloat(fo.getAttribute('width') || '120') || 120;
    const height = Number.parseFloat(fo.getAttribute('height') || '36') || 36;

    if (lines.length > 0) {
      const textEl = document.createElementNS(svgNs, 'text');
      const centerX = x + width / 2;
      const lineHeight = 18;
      const startY = y + height / 2 - ((lines.length - 1) * lineHeight) / 2;
      textEl.setAttribute('x', String(centerX));
      textEl.setAttribute('y', String(startY));
      textEl.setAttribute('fill', '#f8fafc');
      textEl.setAttribute('font-size', '14');
      textEl.setAttribute('font-weight', '600');
      textEl.setAttribute(
        'font-family',
        "'Cairo', 'Tajawal', 'Segoe UI', Tahoma, Arial, sans-serif"
      );
      textEl.setAttribute('text-anchor', 'middle');
      textEl.setAttribute('dominant-baseline', 'central');
      textEl.setAttribute('direction', 'rtl');

      if (lines.length === 1) {
        textEl.textContent = lines[0];
      } else {
        lines.forEach((lineText, idx) => {
          const tspan = document.createElementNS(svgNs, 'tspan');
          tspan.setAttribute('x', String(centerX));
          if (idx > 0) {
            tspan.setAttribute('dy', String(lineHeight));
          }
          tspan.textContent = lineText;
          textEl.appendChild(tspan);
        });
      }
      fo.parentNode?.replaceChild(textEl, fo);
    } else {
      fo.remove();
    }
  }
}

async function svgMarkupToPngDataUrl(
  svgString: string,
  width: number,
  height: number
): Promise<string> {
  const scale = 2;
  const exportWidth = Math.max(480, Math.min(2800, Math.round(width * scale)));
  const exportHeight = Math.max(260, Math.min(2200, Math.round(height * scale)));
  const dataUri = `data:image/svg+xml;base64,${utf8ToBase64(svgString)}`;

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

  ctx.fillStyle = '#0f172a';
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
  mermaidSvgElement?: SVGSVGElement | null;
  onDownloadPng?: () => void;
  onClose: () => void;
}> = ({
  title,
  subtitle,
  imageUrl,
  isDarkStage = false,
  sanitizedSvg,
  mermaidSvgElement,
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
              <p className="text-xs text-slate-400 truncate mt-0.5">{subtitle}</p>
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
          ) : mermaidSvgElement ? (
            <div
              dir="rtl"
              style={{ width: `${zoomPercent}%`, maxWidth: zoomPercent === 100 ? '100%' : 'none' }}
              className="rounded-xl border border-slate-700 bg-slate-900 p-4 transition-[width] duration-150"
            >
              <SvgClonePreview sourceSvg={mermaidSvgElement} />
            </div>
          ) : sanitizedSvg ? (
            <div
              dir="rtl"
              style={{ width: `${zoomPercent}%`, maxWidth: zoomPercent === 100 ? '100%' : 'none' }}
              className="rounded-xl border border-slate-700 bg-slate-900 p-3 transition-[width] duration-150"
            >
              <SafeSvgCanvas sanitizedSvg={sanitizedSvg} />
            </div>
          ) : null}
        </div>
      </div>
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

function navigateToSourcesHub(): void {
  if (typeof document === 'undefined') return;
  const navButtons = Array.from(document.querySelectorAll('nav button, header button, aside button'));
  const targetBtn = navButtons.find((btn) =>
    (btn.textContent || '').includes('مصادر المنهج')
  );
  if (targetBtn instanceof HTMLElement) {
    targetBtn.click();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

const SourcePageVisualCard: React.FC<{
  citation: SourcePageCitation;
  sources?: SourceItem[];
}> = ({ citation, sources = [] }) => {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [textExcerpt, setTextExcerpt] = useState<string>('');
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  const combinedSources = useMemo(() => {
    const stored = readSourcesFromLocalStorage();
    if (stored.length === 0) return sources;
    const seen = new Set(sources.map((s) => s.id));
    return [...sources, ...stored.filter((s) => !seen.has(s.id))];
  }, [sources]);

  const matchedSource = useMemo(() => {
    const exact = combinedSources.find((s) => s.id === citation.sourceId);
    if (exact) return exact;
    const normTarget = normalizeSearchText(citation.sourceId);
    if (!normTarget) return undefined;
    return combinedSources.find(
      (s) =>
        normalizeSearchText(s.title) === normTarget ||
        normalizeSearchText(s.title).includes(normTarget) ||
        (s.sourceUrl && s.sourceUrl.trim() === citation.sourceId.trim())
    );
  }, [combinedSources, citation.sourceId]);

  const resolvedSourceId = matchedSource?.id || citation.sourceId;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setTextExcerpt('');
    setImageUrl(null);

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
      try {
        const renderedPng = await renderPdfPageAsImage(
          resolvedSourceId,
          citation.pageNumber,
          { scale: 2.0, sourceTitle: matchedSource?.title }
        );
        if (!cancelled) {
          setImageUrl(renderedPng);
          setLoading(false);
        }
      } catch {
        const fallbackImg = findFallbackImage();
        if (!cancelled) {
          if (fallbackImg) {
            setImageUrl(fallbackImg);
          } else {
            const extractedPageText = extractSourcePageTextExcerpt(
              matchedSource?.content || '',
              citation.pageNumber
            );
            setTextExcerpt(extractedPageText);
          }
          setLoading(false);
        }
      }
    };

    void loadSnapshot();
    return () => {
      cancelled = true;
    };
  }, [resolvedSourceId, citation.pageNumber, matchedSource]);

  const sourceDisplayName = matchedSource?.title || 'ملف المصدر المرفق';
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

  return (
    <div
      dir="rtl"
      className="my-4 rounded-2xl border border-indigo-500/30 bg-indigo-50/70 dark:bg-slate-900/90 overflow-hidden shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-indigo-500/10 dark:bg-indigo-500/15 border-b border-indigo-500/20">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                صفحة {citation.pageNumber} من الكتاب
              </span>
              <span className="text-[11px] text-slate-600 dark:text-slate-400 truncate max-w-[240px]">
                · {sourceDisplayName}
              </span>
            </div>
            <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
              {citation.description}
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
            aria-label={`تكبير صفحة ${citation.pageNumber}: ${citation.description}`}
          >
            <img
              src={imageUrl}
              alt={`${sourceDisplayName} - صفحة ${citation.pageNumber}: ${citation.description}`}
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
              <button
                type="button"
                onClick={navigateToSourcesHub}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 underline decoration-indigo-400/50 underline-offset-2 transition-colors"
              >
                <Upload className="w-3 h-3" />
                <span>ارفع ملف PDF لعرض صورة الصفحة</span>
              </button>
            </div>
            {fallbackContentPreview ? (
              <p className="text-xs sm:text-sm leading-7 text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
                {fallbackContentPreview}
              </p>
            ) : (
              <p className="text-xs leading-6 text-slate-600 dark:text-slate-400">
                هذا المرجع مسجل بعنوان «{sourceDisplayName}» (صفحة {citation.pageNumber}).
              </p>
            )}
          </div>
        )}
      </div>

      {isExpanded && imageUrl && (
        <ImageLightboxModal
          title={`${sourceDisplayName} — صفحة ${citation.pageNumber}`}
          subtitle={citation.description}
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
        const resp = await fetch(`/api/search-images?q=${encodeURIComponent(cleanQuery)}`);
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

let mermaidRenderCounter = 0;

const MermaidDiagramCard: React.FC<{ rawCode: string }> = ({ rawCode }) => {
  const reactId = useId();
  const svgHostRef = useRef<HTMLDivElement | null>(null);
  const [renderedSvgEl, setRenderedSvgEl] = useState<SVGSVGElement | null>(null);
  const [isRendering, setIsRendering] = useState<boolean>(true);
  const [renderError, setRenderError] = useState<string>('');
  const [downloadError, setDownloadError] = useState<string>('');
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  const normalizedCode = useMemo(() => normalizeMermaidSyntax(rawCode), [rawCode]);

  useEffect(() => {
    let cancelled = false;
    setIsRendering(true);
    setRenderError('');
    setRenderedSvgEl(null);

    const renderDiagram = async () => {
      if (!normalizedCode) {
        if (!cancelled) {
          setRenderError('كود المخطط فارغ.');
          setIsRendering(false);
        }
        return;
      }

      mermaidRenderCounter += 1;
      const safeId = `meridian_mmd_${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}_${mermaidRenderCounter}`;

      try {
        ensureMermaidInitialized();
        const { svg, bindFunctions } = await mermaid.render(safeId, normalizedCode);

        if (cancelled) return;

        if (
          !svg ||
          /aria-roledescription\s*=\s*["']error["']/i.test(svg) ||
          /Syntax error in text/i.test(svg) ||
          /class\s*=\s*["'][^"']*error-icon/i.test(svg)
        ) {
          throw new Error('تعذر رسم المخطط التوضيحي تلقائياً.');
        }

        const parser = new DOMParser();
        const doc = parser.parseFromString(svg, 'image/svg+xml');
        if (doc.querySelector('parsererror')) {
          throw new Error('تعذر تحليل المخطط الناتج.');
        }

        const svgRoot = doc.documentElement;
        if (!svgRoot || svgRoot.tagName.toLowerCase() !== 'svg') {
          throw new Error('لم يُرجع Mermaid عنصر SVG صالحاً.');
        }

        hardenParsedSvgElement(svgRoot);
        const imported = document.importNode(svgRoot, true) as unknown as SVGSVGElement;
        imported.style.maxWidth = '100%';
        imported.style.height = 'auto';
        imported.style.display = 'block';
        imported.style.margin = '0 auto';

        if (svgHostRef.current) {
          svgHostRef.current.replaceChildren(imported);
          bindFunctions?.(svgHostRef.current);
        }

        setRenderedSvgEl(imported);
        setIsRendering(false);
      } catch (err) {
        cleanupMermaidArtifacts(safeId);
        if (!cancelled) {
          setRenderError(
            err instanceof Error ? err.message : 'تعذر رسم المخطط التوضيحي تلقائياً.'
          );
          setIsRendering(false);
        }
      } finally {
        cleanupMermaidArtifacts(safeId);
      }
    };

    void renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [normalizedCode, reactId]);

  const handleDownloadPng = useCallback(async () => {
    const liveSvg = svgHostRef.current?.querySelector('svg') || renderedSvgEl;
    if (!liveSvg) return;

    setDownloadError('');
    setIsDownloading(true);
    try {
      const { width, height } = getSvgExportSize(liveSvg);
      const serializer = new XMLSerializer();

      const clone1 = liveSvg.cloneNode(true) as SVGSVGElement;
      clone1.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      clone1.setAttribute('width', String(width));
      clone1.setAttribute('height', String(height));

      let pngUrl: string;
      try {
        const svgStr = serializer.serializeToString(clone1);
        pngUrl = await svgMarkupToPngDataUrl(svgStr, width, height);
      } catch {
        // Fallback when htmlLabels <foreignObject> causes canvas tainting in strict browsers
        const clone2 = liveSvg.cloneNode(true) as SVGSVGElement;
        clone2.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        clone2.setAttribute('width', String(width));
        clone2.setAttribute('height', String(height));
        replaceForeignObjectsWithSvgText(clone2);
        const pureSvgStr = serializer.serializeToString(clone2);
        pngUrl = await svgMarkupToPngDataUrl(pureSvgStr, width, height);
      }

      triggerDataUrlDownload(pngUrl, `meridian-diagram-${Date.now()}.png`);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'حدث خطأ أثناء تحميل المخطط كصورة PNG.'
      );
    } finally {
      setIsDownloading(false);
    }
  }, [renderedSvgEl]);

  if (renderError) {
    return (
      <div
        dir="rtl"
        className="my-4 rounded-2xl border border-amber-500/30 bg-slate-900 text-slate-100 overflow-hidden"
      >
        <div className="flex items-center gap-2 px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/20 text-xs font-semibold text-amber-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>تعذر عرض المخطط بالصيغة المرئية، إليك نص المخطط المنظّم:</span>
        </div>
        <pre
          dir="auto"
          className="p-4 text-xs sm:text-sm font-mono text-slate-200 overflow-x-auto leading-relaxed whitespace-pre-wrap"
        >
          <code>{rawCode}</code>
        </pre>
      </div>
    );
  }

  return (
    <div
      dir="rtl"
      className="my-4 rounded-2xl border border-slate-700/80 bg-slate-900 text-slate-100 overflow-hidden shadow-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-950/90 border-b border-slate-800">
        <div className="flex items-center gap-2 text-xs font-bold text-indigo-300">
          <Sparkles className="w-4 h-4 text-indigo-400 shrink-0" />
          <span>مخطط توضيحي ذكي</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDownloadPng()}
            disabled={isRendering || !renderedSvgEl || isDownloading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors"
          >
            {isDownloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>تحميل الصورة (PNG)</span>
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            disabled={isRendering || !renderedSvgEl}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-50 transition-colors"
          >
            <Expand className="w-3.5 h-3.5" />
            <span>تكبير</span>
          </button>
        </div>
      </div>

      <div className="p-3 sm:p-5 bg-slate-900 overflow-x-auto">
        {isRendering && (
          <div className="flex items-center justify-center gap-2 py-8 text-xs sm:text-sm text-slate-300">
            <Loader2 className="w-4 h-4 text-indigo-400 animate-spin" />
            <span>جاري تجهيز المخطط التوضيحي...</span>
          </div>
        )}
        <div
          ref={svgHostRef}
          dir="ltr"
          className={`min-w-[280px] max-w-full mx-auto [&_svg]:max-w-full [&_svg]:h-auto ${
            isRendering ? 'hidden' : 'block'
          }`}
        />
      </div>

      {downloadError && (
        <div className="px-4 py-2 bg-red-500/10 border-t border-red-500/30 text-xs text-red-300">
          {downloadError}
        </div>
      )}

      {isExpanded && renderedSvgEl && (
        <ImageLightboxModal
          title="مخطط توضيحي ذكي"
          mermaidSvgElement={renderedSvgEl}
          onDownloadPng={() => void handleDownloadPng()}
          onClose={() => setIsExpanded(false)}
        />
      )}
    </div>
  );
};

const SvgDiagramCard: React.FC<{ rawSvg: string }> = ({ rawSvg }) => {
  const sanitizedSvg = useMemo(() => sanitizeSvgMarkup(rawSvg), [rawSvg]);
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
    return (
      <pre
        dir="ltr"
        className="my-4 p-4 rounded-xl bg-slate-900 text-slate-100 border border-slate-800 overflow-x-auto text-xs font-mono"
      >
        <code>{rawSvg}</code>
      </pre>
    );
  }

  return (
    <div
      dir="rtl"
      className="my-4 rounded-2xl border border-slate-700/80 bg-slate-900 text-slate-100 overflow-hidden shadow-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-950/90 border-b border-slate-800">
        <div className="flex items-center gap-2 text-xs font-bold text-indigo-300">
          <Sparkles className="w-4 h-4 text-indigo-400 shrink-0" />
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
            <span>تحميل الصورة (PNG)</span>
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-200 hover:bg-slate-700 transition-colors"
          >
            <Expand className="w-3.5 h-3.5" />
            <span>تكبير</span>
          </button>
        </div>
      </div>

      <div className="p-3 sm:p-4 bg-slate-900 overflow-x-auto">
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

  const segments = useMemo(() => {
    const cleanInput = isWebImagesBlocked
      ? stripWebImageDirectives(content || '')
      : content || '';
    const normalized = normalizeSvgCodeBlocksInMarkdown(cleanInput);
    const split = splitMarkdownWithVisualMarkers(normalized);
    return isWebImagesBlocked
      ? split.filter((seg) => seg.type !== 'web_image')
      : split;
  }, [content, isWebImagesBlocked]);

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
        <div className="my-4 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-sm text-right border-collapse">{children}</table>
        </div>
      ),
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
              /^\s*(?:flowchart\s+(?:TD|TB|BT|LR|RL)|graph\s+(?:TD|TB|BT|LR|RL)|mindmap|timeline)\b/i.test(
                rawCode
              ));

          if (isMermaidBlock && rawCode) {
            return <MermaidDiagramCard rawCode={rawCode} />;
          }

          const isSvgBlock =
            codeClass.includes('language-svg') ||
            ((codeClass.includes('language-xml') || codeClass.includes('language-html')) &&
              /^\s*<svg\b[\s\S]*<\/svg>\s*$/i.test(rawCode));

          if (isSvgBlock && rawCode) {
            return <SvgDiagramCard rawSvg={rawCode} />;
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
    []
  );

  return (
    <div
      dir="rtl"
      className={`prose prose-sm sm:prose-base dark:prose-invert max-w-none text-slate-800 dark:text-slate-200 leading-relaxed ${className}`}
    >
      {segments.map((seg, idx) =>
        seg.type === 'source_page' ? (
          <SourcePageVisualCard
            key={`page_${idx}_${seg.citation.sourceId}_${seg.citation.pageNumber}`}
            citation={seg.citation}
            sources={sources}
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
    </div>
  );
};
