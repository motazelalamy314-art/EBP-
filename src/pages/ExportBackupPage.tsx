import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkCheck,
  CheckCircle2,
  ChevronDown,
  DatabaseBackup,
  Download,
  FileImage,
  FileOutput,
  FileText,
  Layers,
  Loader2,
  Printer,
  Upload,
} from 'lucide-react';
import { toJpeg, toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import {
  AlignmentType,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';
import type { AppState, PageId, SavedNote, StudyModeId, SubjectId } from '../types/study';
import { STUDY_MODES, getSubjectDisplayName } from '../utils/studyLogic';
import { loadSavedDecksFromStorage, saveDecksToStorage, type FlashcardDeck } from '../utils/flashcardsLogic';
import {
  buildCombinedBookletContent,
  buildFullWorkspaceBackupPayload,
  computePdfPageSlices,
  mergeWorkspaceBackups,
  parseAndValidateWorkspaceBackup,
  parseDataUrlBytes,
  parseMarkdownToDocxBlocks,
  sanitizeExportFilename,
  type ExportFormat,
} from '../utils/exportBackupLogic';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { recordUserEvent } from '../utils/eventTracker';

interface ExportBackupPageProps {
  state: AppState;
  prefillNoteId?: string | null;
  onClearPrefillNote?: () => void;
  onImportBackup: (restoredState: AppState) => void;
  onNavigate: (page: PageId) => void;
}

function triggerFileDownload(blobOrDataUrl: Blob | string, filename: string): void {
  let blob: Blob;
  if (typeof blobOrDataUrl === 'string') {
    const { mimeType, bytes } = parseDataUrlBytes(blobOrDataUrl);
    blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });
  } else {
    blob = blobOrDataUrl;
  }

  if (!blob || blob.size === 0) {
    throw new Error('الملف الناتج فارغ ولا يمكن تنزيله.');
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();

  window.setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 1000);
}

function escapePrintHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function openSandboxedPrintPopup(previewEl: HTMLElement, documentTitle: string): void {
  const clone = previewEl.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('button').forEach((btn) => btn.remove());

  const printWindow = window.open('', '_blank', 'width=960,height=1100');
  if (!printWindow) {
    throw new Error('تعذر فتح نافذة الطباعة. يرجى السماح بالنوافذ المنبثقة أو تنزيل ملف PDF مباشرة.');
  }

  const safeTitle = escapePrintHtml(documentTitle || 'ملخص دراسي — MERIDIAN');
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="utf-8" />
    <title>${safeTitle}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&family=Tajawal:wght@400;500;700&display=swap" rel="stylesheet" />
    <style>
      @page { size: A4 portrait; margin: 12mm; }
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        color: #0f172a;
        font-family: "Cairo", "Tajawal", system-ui, -apple-system, sans-serif;
        direction: rtl;
      }
      #study-sheet-preview {
        width: 100%;
        max-width: 210mm;
        margin: 0 auto;
        padding: 16px 24px;
        background: #ffffff;
        color: #0f172a;
      }
      #study-sheet-preview header { border-bottom: 2px solid #4338ca; padding-bottom: 12px; margin-bottom: 18px; }
      #study-sheet-preview footer { border-top: 1px solid #cbd5e1; padding-top: 12px; margin-top: 24px; display: flex; justify-content: space-between; font-size: 11px; color: #64748b; }
      #study-sheet-preview h1, #study-sheet-preview h2, #study-sheet-preview h3 { color: #0f172a; page-break-after: avoid; }
      #study-sheet-preview p, #study-sheet-preview li { color: #1e293b; line-height: 1.8; }
      #study-sheet-preview blockquote { background: #f8fafc; border-right: 4px solid #4338ca; padding: 10px 14px; border-radius: 8px; break-inside: avoid; }
      #study-sheet-preview .bg-slate-900, #study-sheet-preview .bg-slate-950, #study-sheet-preview .bg-slate-950\\/90 { background: #ffffff !important; color: #0f172a !important; border-color: #cbd5e1 !important; }
      #study-sheet-preview svg .node rect, #study-sheet-preview svg .node polygon, #study-sheet-preview svg .node circle { fill: #eef2ff !important; stroke: #4338ca !important; }
      #study-sheet-preview svg text, #study-sheet-preview svg .nodeLabel, #study-sheet-preview svg .nodeLabel span { fill: #0f172a !important; color: #0f172a !important; }
      #study-sheet-preview svg .edgePath path, #study-sheet-preview svg .flowchart-link { stroke: #1e293b !important; }
      #study-sheet-preview svg marker path { fill: #1e293b !important; stroke: #1e293b !important; }
      #study-sheet-preview figure, #study-sheet-preview table, #study-sheet-preview pre, #study-sheet-preview .prose > div { break-inside: avoid; page-break-inside: avoid; }
      button { display: none !important; }
    </style>
  </head>
  <body>
    ${clone.outerHTML}
  </body>
</html>`;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
  window.setTimeout(() => {
    try {
      printWindow.print();
    } catch {
      // Ignore if print dialog cancelled by browser
    }
  }, 300);
}

function getDiagramSvgElements(container: HTMLElement): SVGSVGElement[] {
  return Array.from(container.querySelectorAll('svg')).filter((svg) => {
    if (svg.closest('button')) return false;
    const rect = svg.getBoundingClientRect();
    return rect.width >= 90 && rect.height >= 40;
  });
}

function applyWhitePaperSvgTheme(svgRoot: SVGSVGElement): void {
  const styleEl = svgRoot.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'style');
  styleEl.textContent = `
    .node rect, .node polygon, .node circle, .node ellipse, .cluster rect, .basic.label-container {
      fill: #eef2ff !important;
      stroke: #4338ca !important;
      stroke-width: 1.6px !important;
    }
    .edgePath path, .flowchart-link {
      stroke: #1e293b !important;
      stroke-width: 1.6px !important;
    }
    .marker, marker path {
      fill: #1e293b !important;
      stroke: #1e293b !important;
    }
    .edgeLabel rect, .edgeLabel span {
      fill: #ffffff !important;
      background-color: #ffffff !important;
    }
    text, tspan {
      fill: #0f172a !important;
      color: #0f172a !important;
    }
  `;
  svgRoot.appendChild(styleEl);
}

function replaceSvgForeignObjectsWithText(svgRoot: SVGSVGElement): void {
  const foreignObjects = Array.from(svgRoot.querySelectorAll('foreignObject'));
  for (const fo of foreignObjects) {
    const x = Number(fo.getAttribute('x') || '0');
    const y = Number(fo.getAttribute('y') || '0');
    const width = Number(fo.getAttribute('width') || '140');
    const height = Number(fo.getAttribute('height') || '40');
    const lines = (fo.innerHTML || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .split('\n')
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const textEl = svgRoot.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'text');
    const centerX = x + width / 2;
    const lineHeight = 16;
    const startY = y + height / 2 - ((lines.length - 1) * lineHeight) / 2 + 4;
    textEl.setAttribute('x', String(centerX));
    textEl.setAttribute('y', String(startY));
    textEl.setAttribute('text-anchor', 'middle');
    textEl.setAttribute('fill', '#0f172a');
    textEl.setAttribute('font-size', '13');
    textEl.setAttribute('font-weight', '700');
    textEl.setAttribute('font-family', 'Cairo, Tajawal, sans-serif');

    if (lines.length <= 1) {
      textEl.textContent = lines[0] || (fo.textContent || '').replace(/\s+/g, ' ').trim();
    } else {
      lines.forEach((line, idx) => {
        const tspan = svgRoot.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'tspan');
        tspan.setAttribute('x', String(centerX));
        tspan.setAttribute('y', String(startY + idx * lineHeight));
        tspan.textContent = line;
        textEl.appendChild(tspan);
      });
    }

    fo.parentNode?.replaceChild(textEl, fo);
  }
}

async function svgElementToPngAsset(svg: SVGSVGElement): Promise<{
  dataUrl: string;
  bytes: Uint8Array;
  width: number;
  height: number;
} | null> {
  const viewBox = svg.viewBox?.baseVal;
  const rect = svg.getBoundingClientRect();
  const rawW = Math.round(
    (viewBox && viewBox.width > 0 ? viewBox.width : rect.width) || 640
  );
  const rawH = Math.round(
    (viewBox && viewBox.height > 0 ? viewBox.height : rect.height) || 320
  );
  const width = Math.max(240, Math.min(1800, rawW));
  const height = Math.max(120, Math.min(1400, rawH));

  try {
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(width));
    clone.setAttribute('height', String(height));
    clone.style.backgroundColor = '#ffffff';
    applyWhitePaperSvgTheme(clone);
    replaceSvgForeignObjectsWithText(clone);

    const svgStr = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const svgUrl = URL.createObjectURL(svgBlob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('SVG load failed'));
        image.src = svgUrl;
      });

      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const dataUrl = canvas.toDataURL('image/png');
      const pngBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('toBlob failed'))),
          'image/png'
        );
      });
      const buf = await pngBlob.arrayBuffer();
      return { dataUrl, bytes: new Uint8Array(buf), width, height };
    } finally {
      URL.revokeObjectURL(svgUrl);
    }
  } catch {
    return null;
  }
}

export const ExportBackupPage: React.FC<ExportBackupPageProps> = ({
  state,
  prefillNoteId,
  onClearPrefillNote,
  onImportBackup,
  onNavigate,
}) => {
  const languageSchoolMode = state.settings.languageSchoolMode ?? true;

  const [subjectFilter, setSubjectFilter] = useState<SubjectId | 'all'>('all');
  const [selectionMode, setSelectionMode] = useState<'single' | 'booklet'>('single');
  const [selectedNoteId, setSelectedNoteId] = useState<string>(
    () => prefillNoteId || state.notes[0]?.id || ''
  );
  const [bookletNoteIds, setBookletNoteIds] = useState<string[]>(() =>
    state.notes[0]?.id ? [state.notes[0].id] : []
  );

  const [exportMenuOpen, setExportMenuOpen] = useState<boolean>(false);
  const [activeExportingFormat, setActiveExportingFormat] = useState<ExportFormat | null>(null);
  const [exportFeedback, setExportFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const [flashcardDecks, setFlashcardDecks] = useState<FlashcardDeck[]>(() =>
    loadSavedDecksFromStorage()
  );
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [backupNotice, setBackupNotice] = useState<{ ok: boolean; message: string } | null>(null);

  const previewRef = useRef<HTMLDivElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync incoming prefillNoteId from المكتبة
  useEffect(() => {
    if (!prefillNoteId) return;
    const exists = state.notes.some((n) => n.id === prefillNoteId);
    if (exists) {
      setSubjectFilter('all');
      setSelectionMode('single');
      setSelectedNoteId(prefillNoteId);
      setBookletNoteIds([prefillNoteId]);
    }
    onClearPrefillNote?.();
  }, [prefillNoteId, state.notes, onClearPrefillNote]);

  // Close export dropdown on outside click or Escape
  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [exportMenuOpen]);

  const getSubjectName = (id: SubjectId): string => {
    const found = state.subjects.find((s) => s.id === id);
    return found ? getSubjectDisplayName(found, languageSchoolMode) : id;
  };

  const getModeLabel = (id: StudyModeId): string => {
    const known = STUDY_MODES.find((m) => m.id === id)?.label;
    if (known) return known;
    const legacyAliases: Record<string, string> = {
      feynman: 'شرح مبسط',
      mindmap: 'خريطة ذهنية',
      summary: 'مراجعة سريعة',
    };
    return legacyAliases[String(id)] || 'ملخص دراسي';
  };

  const filteredNotes = useMemo(() => {
    if (subjectFilter === 'all') return state.notes;
    return state.notes.filter((n) => n.subjectId === subjectFilter);
  }, [state.notes, subjectFilter]);

  // Ensure selectedNoteId stays valid when subject filter changes
  useEffect(() => {
    if (filteredNotes.length === 0) return;
    if (!filteredNotes.some((n) => n.id === selectedNoteId)) {
      setSelectedNoteId(filteredNotes[0].id);
    }
  }, [filteredNotes, selectedNoteId]);

  const selectedNotes: SavedNote[] = useMemo(() => {
    if (filteredNotes.length === 0) return [];
    if (selectionMode === 'single') {
      const match = filteredNotes.find((n) => n.id === selectedNoteId) || filteredNotes[0];
      return match ? [match] : [];
    }
    const chosen = filteredNotes.filter((n) => bookletNoteIds.includes(n.id));
    return chosen.length > 0 ? chosen : [filteredNotes[0]];
  }, [filteredNotes, selectionMode, selectedNoteId, bookletNoteIds]);

  const activeBooklet = useMemo(
    () =>
      buildCombinedBookletContent({
        notes: selectedNotes,
        getSubjectName,
        getModeLabel,
      }),
    [selectedNotes, languageSchoolMode]
  );

  const toggleBookletNote = (noteId: string) => {
    setBookletNoteIds((prev) =>
      prev.includes(noteId) ? prev.filter((id) => id !== noteId) : [...prev, noteId]
    );
  };

  const handlePrintPreview = () => {
    setExportFeedback(null);
    if (selectedNotes.length === 0 || !activeBooklet.combinedMarkdown.trim()) {
      setExportFeedback({
        ok: false,
        message: 'اختر ملخصاً واحداً على الأقل قبل الطباعة.',
      });
      return;
    }

    const previewEl = previewRef.current;
    if (!previewEl) return;

    try {
      let isInIframe = false;
      try {
        isInIframe = window.self !== window.top;
      } catch {
        isInIframe = true;
      }

      if (isInIframe) {
        openSandboxedPrintPopup(previewEl, activeBooklet.title);
        setExportFeedback({
          ok: true,
          message: 'تم فتح نافذة الطباعة المستقلة للورقة البيضاء.',
        });
      } else {
        window.print();
        setExportFeedback({
          ok: true,
          message: 'تم فتح نافذة الطباعة للورقة البيضاء.',
        });
      }

      recordUserEvent({
        type: 'button_click',
        label: `طباعة: ${activeBooklet.title}`,
        page: 'export-backup',
      });
    } catch (err) {
      setExportFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'تعذر فتح نافذة الطباعة. يمكنك تحميل ملف PDF مباشرة.',
      });
    }
  };

  const handleExport = async (format: ExportFormat) => {
    setExportMenuOpen(false);
    setExportFeedback(null);

    if (selectedNotes.length === 0 || !activeBooklet.combinedMarkdown.trim()) {
      setExportFeedback({
        ok: false,
        message: 'اختر ملخصاً واحداً على الأقل قبل التصدير.',
      });
      return;
    }

    const previewEl = previewRef.current;
    if (!previewEl) return;

    const summaryTitle = activeBooklet.title;
    setActiveExportingFormat(format);

    try {
      const captureFilter = (node: HTMLElement): boolean => {
        if (!node || typeof node.tagName !== 'string') return true;
        if (node.tagName === 'BUTTON' && Boolean(node.closest('#study-sheet-preview'))) {
          return false;
        }
        return true;
      };

      const withDiagramImagesSwapped = async <T,>(task: () => Promise<T>): Promise<T> => {
        const liveSvgs = getDiagramSvgElements(previewEl);
        const swaps: Array<{ svg: SVGSVGElement; img: HTMLImageElement; parent: Node }> = [];
        try {
          for (const svg of liveSvgs) {
            const asset = await svgElementToPngAsset(svg);
            if (!asset || !svg.parentNode) continue;
            const renderedRect = svg.getBoundingClientRect();
            const img = document.createElement('img');
            img.src = asset.dataUrl;
            img.alt = 'مخطط توضيحي';
            img.style.width = `${Math.round(renderedRect.width || asset.width)}px`;
            img.style.maxWidth = '100%';
            img.style.height = 'auto';
            img.style.display = 'block';
            img.style.margin = '0 auto';
            const parent = svg.parentNode;
            parent.replaceChild(img, svg);
            swaps.push({ svg, img, parent });
          }
          return await task();
        } finally {
          for (const swap of swaps) {
            if (swap.img.parentNode === swap.parent) {
              swap.parent.replaceChild(swap.svg, swap.img);
            }
          }
        }
      };

      if (format === 'pdf') {
        const pngDataUrl = await withDiagramImagesSwapped(() =>
          toPng(previewEl, {
            pixelRatio: 2,
            backgroundColor: '#ffffff',
            skipFonts: true,
            filter: captureFilter,
          })
        );

        const fullImg = await new Promise<HTMLImageElement>((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error('تعذر تجهيز صفحة المعاينة لتحويلها إلى PDF.'));
          image.src = pngDataUrl;
        });

        const slices = computePdfPageSlices({
          imageWidthPx: fullImg.naturalWidth || fullImg.width,
          imageHeightPx: fullImg.naturalHeight || fullImg.height,
        });

        if (slices.length === 0) {
          throw new Error('تعذر تقسيم المعاينة إلى صفحات A4.');
        }

        const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        const imgW = fullImg.naturalWidth || fullImg.width;

        for (const slice of slices) {
          const sliceCanvas = document.createElement('canvas');
          sliceCanvas.width = imgW;
          sliceCanvas.height = slice.sourceHeight;
          const ctx = sliceCanvas.getContext('2d');
          if (!ctx) {
            throw new Error('متصفحك لا يدعم الرسم على Canvas لإنشاء PDF.');
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
          ctx.drawImage(
            fullImg,
            0,
            slice.sourceY,
            imgW,
            slice.sourceHeight,
            0,
            0,
            imgW,
            slice.sourceHeight
          );
          const sliceDataUrl = sliceCanvas.toDataURL('image/jpeg', 0.95);
          if (slice.pageIndex > 0) {
            pdf.addPage();
          }
          pdf.addImage(
            sliceDataUrl,
            'JPEG',
            slice.marginMm,
            slice.marginMm,
            slice.targetWidthMm,
            slice.targetHeightMm
          );
        }

        const pdfBlob = pdf.output('blob');
        triggerFileDownload(pdfBlob, sanitizeExportFilename(summaryTitle, 'pdf'));
        setExportFeedback({
          ok: true,
          message: `تم تنزيل ملف PDF (${slices.length} ${slices.length === 1 ? 'صفحة A4' : 'صفحات A4'}) بنجاح.`,
        });
      } else if (format === 'png') {
        const dataUrl = await withDiagramImagesSwapped(() =>
          toPng(previewEl, {
            pixelRatio: 2,
            backgroundColor: '#ffffff',
            skipFonts: true,
            filter: captureFilter,
          })
        );
        triggerFileDownload(dataUrl, sanitizeExportFilename(summaryTitle, 'png'));
        setExportFeedback({
          ok: true,
          message: 'تم تنزيل الملخص كصورة PNG عالية الدقة بنجاح.',
        });
      } else if (format === 'jpg') {
        const dataUrl = await withDiagramImagesSwapped(() =>
          toJpeg(previewEl, {
            pixelRatio: 2,
            quality: 0.95,
            backgroundColor: '#ffffff',
            skipFonts: true,
            filter: captureFilter,
          })
        );
        triggerFileDownload(dataUrl, sanitizeExportFilename(summaryTitle, 'jpg'));
        setExportFeedback({
          ok: true,
          message: 'تم تنزيل الملخص كصورة JPG بنجاح.',
        });
      } else if (format === 'docx') {
        const blocks = parseMarkdownToDocxBlocks(activeBooklet.combinedMarkdown);
        const liveSvgs = getDiagramSvgElements(previewEl);
        const convertedImages: Array<{ bytes: Uint8Array; width: number; height: number } | null> = [];
        for (const svg of liveSvgs) {
          convertedImages.push(await svgElementToPngAsset(svg));
        }

        const docChildren: Paragraph[] = [
          new Paragraph({
            bidirectional: true,
            alignment: AlignmentType.RIGHT,
            heading: HeadingLevel.TITLE,
            spacing: { after: 120 },
            children: [
              new TextRun({
                text: activeBooklet.title,
                bold: true,
                size: 36,
                font: 'Cairo',
                color: '0F172A',
                rightToLeft: true,
              }),
            ],
          }),
          new Paragraph({
            bidirectional: true,
            alignment: AlignmentType.RIGHT,
            spacing: { after: 240 },
            children: [
              new TextRun({
                text: `${activeBooklet.subjectLabel} · ${new Date().toLocaleDateString('ar-EG')} · منصة MERIDIAN`,
                size: 20,
                font: 'Cairo',
                color: '475569',
                rightToLeft: true,
              }),
            ],
          }),
        ];

        for (const block of blocks) {
          if (block.type === 'heading') {
            const headingLevel =
              block.level === 1
                ? HeadingLevel.HEADING_1
                : block.level === 2
                  ? HeadingLevel.HEADING_2
                  : HeadingLevel.HEADING_3;
            const fontSize = block.level === 1 ? 30 : block.level === 2 ? 26 : 23;
            docChildren.push(
              new Paragraph({
                bidirectional: true,
                alignment: AlignmentType.RIGHT,
                heading: headingLevel,
                spacing: { before: 200, after: 100 },
                children: [
                  new TextRun({
                    text: block.text,
                    bold: true,
                    size: fontSize,
                    font: 'Cairo',
                    color: '1E1B4B',
                    rightToLeft: true,
                  }),
                ],
              })
            );
          } else if (block.type === 'paragraph') {
            docChildren.push(
              new Paragraph({
                bidirectional: true,
                alignment: AlignmentType.RIGHT,
                spacing: { after: 140, line: 340 },
                children: block.runs.map(
                  (r) =>
                    new TextRun({
                      text: r.text,
                      bold: Boolean(r.bold),
                      italics: Boolean(r.italic),
                      font: r.code ? 'IBM Plex Mono' : 'Cairo',
                      size: 22,
                      color: r.code ? '3730A3' : '1E293B',
                      rightToLeft: !r.code,
                    })
                ),
              })
            );
          } else if (block.type === 'bullet') {
            docChildren.push(
              new Paragraph({
                bidirectional: true,
                alignment: AlignmentType.RIGHT,
                bullet: { level: 0 },
                spacing: { after: 90, line: 320 },
                children: block.runs.map(
                  (r) =>
                    new TextRun({
                      text: r.text,
                      bold: Boolean(r.bold),
                      italics: Boolean(r.italic),
                      font: r.code ? 'IBM Plex Mono' : 'Cairo',
                      size: 22,
                      color: '1E293B',
                      rightToLeft: !r.code,
                    })
                ),
              })
            );
          } else if (block.type === 'numbered') {
            docChildren.push(
              new Paragraph({
                bidirectional: true,
                alignment: AlignmentType.RIGHT,
                spacing: { after: 90, line: 320 },
                children: [
                  new TextRun({
                    text: `${block.indexLabel} `,
                    bold: true,
                    font: 'Cairo',
                    size: 22,
                    color: '4338CA',
                    rightToLeft: true,
                  }),
                  ...block.runs.map(
                    (r) =>
                      new TextRun({
                        text: r.text,
                        bold: Boolean(r.bold),
                        italics: Boolean(r.italic),
                        font: r.code ? 'IBM Plex Mono' : 'Cairo',
                        size: 22,
                        color: '1E293B',
                        rightToLeft: !r.code,
                      })
                  ),
                ],
              })
            );
          } else if (block.type === 'blockquote') {
            docChildren.push(
              new Paragraph({
                bidirectional: true,
                alignment: AlignmentType.RIGHT,
                spacing: { before: 100, after: 140 },
                indent: { right: 320 },
                children: [
                  new TextRun({
                    text: block.text,
                    italics: true,
                    font: 'Cairo',
                    size: 21,
                    color: '334155',
                    rightToLeft: true,
                  }),
                ],
              })
            );
          } else if (block.type === 'diagram') {
            const imgAsset = convertedImages[block.index];
            if (imgAsset) {
              const maxDocWidth = 560;
              const ratio = imgAsset.width > maxDocWidth ? maxDocWidth / imgAsset.width : 1;
              const targetW = Math.max(180, Math.round(imgAsset.width * ratio));
              const targetH = Math.max(90, Math.round(imgAsset.height * ratio));
              docChildren.push(
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 160, after: 80 },
                  children: [
                    new ImageRun({
                      type: 'png',
                      data: imgAsset.bytes,
                      transformation: {
                        width: targetW,
                        height: targetH,
                      },
                    }),
                  ],
                }),
                new Paragraph({
                  bidirectional: true,
                  alignment: AlignmentType.CENTER,
                  spacing: { after: 180 },
                  children: [
                    new TextRun({
                      text: block.caption,
                      italics: true,
                      font: 'Cairo',
                      size: 18,
                      color: '64748B',
                      rightToLeft: true,
                    }),
                  ],
                })
              );
            }
          }
        }

        const doc = new Document({
          sections: [
            {
              properties: {
                page: {
                  margin: { top: 960, right: 960, bottom: 960, left: 960 },
                },
              },
              children: docChildren,
            },
          ],
        });

        const blob = await Packer.toBlob(doc);
        triggerFileDownload(blob, sanitizeExportFilename(summaryTitle, 'docx'));
        setExportFeedback({
          ok: true,
          message: 'تم إنشاء وتنزيل مستند Word (.docx) بالاتجاه العربي من اليمين لليسار بنجاح.',
        });
      }

      recordUserEvent({
        type: 'button_click',
        label: `تصدير ${format.toUpperCase()}: ${summaryTitle}`,
        page: 'export-backup',
      });
    } catch (err) {
      setExportFeedback({
        ok: false,
        message:
          err instanceof Error
            ? `تعذر التصدير بصيغة ${format.toUpperCase()}: ${err.message}`
            : `حدث خطأ أثناء تصدير الملف بصيغة ${format.toUpperCase()}.`,
      });
    } finally {
      setActiveExportingFormat(null);
    }
  };

  const handleExportFullBackup = () => {
    setBackupNotice(null);
    try {
      const latestDecks = loadSavedDecksFromStorage();
      setFlashcardDecks(latestDecks);

      const payload = buildFullWorkspaceBackupPayload({
        state,
        flashcardDecks: latestDecks,
      });
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      triggerFileDownload(
        blob,
        `meridian-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`
      );

      recordUserEvent({
        type: 'button_click',
        label: 'تصدير نسخة احتياطية شاملة (JSON)',
        page: 'export-backup',
      });

      setBackupNotice({
        ok: true,
        message: `تم تصدير النسخة الاحتياطية الشاملة (${payload.counts.sources} مصادر · ${payload.counts.notes} ملخصات · ${payload.counts.flashcardDecks} مجموعات بطاقات).`,
      });
    } catch (err) {
      setBackupNotice({
        ok: false,
        message:
          err instanceof Error
            ? `تعذر تصدير النسخة الاحتياطية: ${err.message}`
            : 'حدث خطأ أثناء إنشاء ملف النسخة الاحتياطية.',
      });
    }
  };

  const handleImportFullBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupNotice(null);

    try {
      const rawText = await file.text();
      const parsed = parseAndValidateWorkspaceBackup(rawText);

      if (restoreMode === 'merge') {
        const currentDecks = loadSavedDecksFromStorage();
        const merged = mergeWorkspaceBackups(
          { state, flashcardDecks: currentDecks },
          { appState: parsed.appState, flashcardDecks: parsed.flashcardDecks }
        );
        onImportBackup(merged.mergedState);
        saveDecksToStorage(merged.mergedDecks);
        setFlashcardDecks(merged.mergedDecks);
        setBackupNotice({
          ok: true,
          message: `تم دمج واستعادة النسخة الاحتياطية بنجاح (${merged.mergedState.sources.length} مصادر · ${merged.mergedState.notes.length} ملخصات · ${merged.mergedDecks.length} مجموعات بطاقات).`,
        });
      } else {
        onImportBackup(parsed.appState);
        saveDecksToStorage(parsed.flashcardDecks);
        setFlashcardDecks(parsed.flashcardDecks);
        setBackupNotice({
          ok: true,
          message: `تمت الاستعادة الكاملة بنجاح (${parsed.summaryCounts.sources} مصادر · ${parsed.summaryCounts.notes} ملخصات · ${parsed.summaryCounts.flashcardDecks} مجموعات بطاقات).`,
        });
      }

      recordUserEvent({
        type: 'button_click',
        label: `استيراد نسخة احتياطية (${restoreMode})`,
        page: 'export-backup',
      });
    } catch (err) {
      setBackupNotice({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'تعذر قراءة أو التحقق من ملف النسخة الاحتياطية.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const totalFlashcardsCount = useMemo(
    () => flashcardDecks.reduce((sum, d) => sum + d.cards.length, 0),
    [flashcardDecks]
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <header className="print-hidden flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <FileOutput className="w-6 h-6 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              تصدير الملخصات والنسخ الاحتياطي
            </h1>
          </div>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            عاين ملخصاتك على ورق A4 أبيض وصدّرها بصيغة PDF أو صور أو Word، أو احفظ نسخة احتياطية كاملة لبياناتك.
          </p>
        </div>

        <div className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-medium tabular-nums">
          <span>{state.notes.length} ملخص محفوظ</span>
          <span className="mx-2">·</span>
          <span>{state.sources.length} مصدر منهج</span>
          <span className="mx-2">·</span>
          <span>{flashcardDecks.length} مجموعة بطاقات</span>
        </div>
      </header>

      {/* Top Controls + "export as:" Dropdown */}
      <section
        aria-label="إعدادات التصدير واختيار الملخص"
        className="print-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Mode Switcher: Single Summary vs Combined Booklet */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectionMode('single')}
              aria-pressed={selectionMode === 'single'}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap ${
                selectionMode === 'single'
                  ? 'bg-indigo-600 border-indigo-600 text-white'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>ملخص واحد</span>
            </button>

            <button
              type="button"
              onClick={() => setSelectionMode('booklet')}
              aria-pressed={selectionMode === 'booklet'}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap ${
                selectionMode === 'booklet'
                  ? 'bg-indigo-600 border-indigo-600 text-white'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>تجميع كتيّب مراجعة</span>
            </button>
          </div>

          {/* Primary "export as:" Split Dropdown Button + Secondary Print Button */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrintPreview}
              disabled={selectedNotes.length === 0}
              data-testid="print-preview-button"
              title="طباعة مباشرة على الطابعة"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4 text-slate-600 dark:text-slate-300" />
              <span>طباعة</span>
            </button>

            <div ref={exportMenuRef} className="relative flex items-center">
              <div className="inline-flex rounded-xl shadow-xs overflow-hidden border border-indigo-500">
                <button
                  type="button"
                  onClick={() => setExportMenuOpen((prev) => !prev)}
                  disabled={selectedNotes.length === 0 || activeExportingFormat !== null}
                  aria-haspopup="menu"
                  aria-expanded={exportMenuOpen}
                  data-testid="export-as-trigger"
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-bold transition-colors whitespace-nowrap"
                >
                  {activeExportingFormat ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>جاري التصدير ({activeExportingFormat.toUpperCase()})...</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4" />
                      <span dir="ltr">export as:</span>
                      <ChevronDown className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>

              {exportMenuOpen && (
                <div
                  role="menu"
                  aria-label="خيارات صيغة التصدير"
                  className="absolute left-0 top-full mt-2 w-60 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5 z-30"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExport('pdf')}
                    className="w-full px-4 py-2.5 text-right flex items-center justify-between gap-3 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-indigo-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-rose-500" />
                      <span>ملف PDF جاهز</span>
                    </span>
                    <span dir="ltr" className="font-mono text-xs font-bold text-slate-500 dark:text-slate-400">
                      PDF
                    </span>
                  </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleExport('png')}
                  className="w-full px-4 py-2.5 text-right flex items-center justify-between gap-3 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-indigo-50 dark:hover:bg-slate-800 transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <FileImage className="w-4 h-4 text-emerald-500" />
                    <span>صورة عالية الدقة</span>
                  </span>
                  <span dir="ltr" className="font-mono text-xs font-bold text-slate-500 dark:text-slate-400">
                    PNG
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleExport('jpg')}
                  className="w-full px-4 py-2.5 text-right flex items-center justify-between gap-3 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-indigo-50 dark:hover:bg-slate-800 transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <FileImage className="w-4 h-4 text-amber-500" />
                    <span>صورة مضغوطة</span>
                  </span>
                  <span dir="ltr" className="font-mono text-xs font-bold text-slate-500 dark:text-slate-400">
                    JPG
                  </span>
                </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExport('docx')}
                    className="w-full px-4 py-2.5 text-right flex items-center justify-between gap-3 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-indigo-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-indigo-500" />
                      <span>مستند وورد عربي</span>
                    </span>
                    <span dir="ltr" className="font-mono text-xs font-bold text-slate-500 dark:text-slate-400">
                      DOCX
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Subject Filter & Summary Picker */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-4 space-y-1.5">
            <label
              htmlFor="export-subject-filter"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300"
            >
              تصفية حسب المادة
            </label>
            <select
              id="export-subject-filter"
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value as SubjectId | 'all')}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">كل المواد ({state.notes.length})</option>
              {state.subjects.map((sub) => {
                const count = state.notes.filter((n) => n.subjectId === sub.id).length;
                return (
                  <option key={sub.id} value={sub.id}>
                    {getSubjectDisplayName(sub, languageSchoolMode)} ({count})
                  </option>
                );
              })}
            </select>
          </div>

          {selectionMode === 'single' ? (
            <div className="md:col-span-8 space-y-1.5">
              <label
                htmlFor="export-summary-select"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                الملخص المختار من مكتبة الملخصات
              </label>
              <select
                id="export-summary-select"
                value={selectedNotes[0]?.id || ''}
                onChange={(e) => setSelectedNoteId(e.target.value)}
                disabled={filteredNotes.length === 0}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
              >
                {filteredNotes.length === 0 ? (
                  <option value="">لا توجد ملخصات محفوظة لهذا الاختيار</option>
                ) : (
                  filteredNotes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title} — {getSubjectName(n.subjectId)}
                    </option>
                  ))
                )}
              </select>
            </div>
          ) : (
            <div className="md:col-span-8 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <span className="font-bold text-slate-700 dark:text-slate-300">
                  اختر الملخصات لدمجها في كتيّب واحد ({selectedNotes.length} محدد):
                </span>
                {filteredNotes.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setBookletNoteIds(
                        bookletNoteIds.length === filteredNotes.length
                          ? []
                          : filteredNotes.map((n) => n.id)
                      )
                    }
                    className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                  >
                    {bookletNoteIds.length === filteredNotes.length ? 'إلغاء الكل' : 'تحديد الكل'}
                  </button>
                )}
              </div>
              {filteredNotes.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  لا توجد ملخصات متاحة لهذا الفلتر.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto">
                  {filteredNotes.map((note) => {
                    const checked = selectedNotes.some((n) => n.id === note.id);
                    return (
                      <button
                        key={note.id}
                        type="button"
                        onClick={() => toggleBookletNote(note.id)}
                        aria-pressed={checked}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                          checked
                            ? 'bg-indigo-600/12 border-indigo-500 text-indigo-700 dark:text-indigo-300'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <BookmarkCheck className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate max-w-[230px]">{note.title}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {exportFeedback && (
          <div
            role="status"
            className={`rounded-xl border px-4 py-3 text-xs sm:text-sm flex items-center gap-2 ${
              exportFeedback.ok
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{exportFeedback.message}</span>
          </div>
        )}
      </section>

      {/* Main Layout: White A4 Print Preview + Backup Card */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left/Center: Live White-Background A4 RTL Print Preview */}
        <section
          aria-label="معاينة الطباعة على ورق أبيض"
          className="xl:col-span-8 space-y-3"
        >
          <div className="print-hidden flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-bold text-slate-700 dark:text-slate-300">
              معاينة صفحة A4 للطباعة والتصدير (خلفية بيضاء موفرة للحبر)
            </span>
            <span>العرض جاهز لـ PDF / PNG / JPG / Word</span>
          </div>

          {selectedNotes.length === 0 ? (
            <div className="print-hidden bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-10 text-center space-y-3">
              <BookmarkCheck className="w-10 h-10 text-indigo-500 mx-auto" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                لا توجد ملخصات محفوظة في مكتبة الملخصات بعد
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                احفظ أي شرح أو ملخص من غرفة المذاكرة أولاً ليظهر هنا بمعاينة طباعة A4 جاهزة للتصدير.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('study-room')}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold"
                >
                  فتح غرفة المذاكرة
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('notes')}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold"
                >
                  مكتبة الملخصات
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-200/70 dark:bg-slate-950 p-3 sm:p-6 overflow-x-auto">
              <article
                id="study-sheet-preview"
                ref={previewRef}
                dir="rtl"
                className="mx-auto w-full max-w-[210mm] min-h-[240mm] bg-white text-slate-900 rounded-lg border border-slate-200 shadow-lg px-6 sm:px-10 py-8 sm:py-10 pb-10 space-y-6"
              >
                {/* Study Sheet Document Header */}
                <header className="border-b-2 border-indigo-700 pb-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span className="font-bold text-indigo-800">
                      {activeBooklet.subjectLabel}
                    </span>
                    <span className="tabular-nums whitespace-nowrap">
                      {new Date(selectedNotes[0].createdAt).toLocaleDateString('ar-EG')} · MERIDIAN
                    </span>
                  </div>

                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-950 leading-snug">
                    {activeBooklet.title}
                  </h2>

                  <p className="text-xs text-slate-600">
                    {selectedNotes.length === 1
                      ? `${selectedNotes[0].branchTitle} · ${getModeLabel(selectedNotes[0].modeId)}`
                      : `كتيّب مراجعة مجمّع · ${selectedNotes.length} ملخصات دراسية`}
                  </p>
                </header>

                {/* Markdown Content + Mermaid Diagrams */}
                <MarkdownRenderer
                  content={activeBooklet.combinedMarkdown}
                  sources={state.sources}
                />

                {/* Clean Study Sheet Footer */}
                <footer className="pt-4 mt-6 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
                  <span>منصة البكالوريا الذكية — الصف الأول الثانوي</span>
                  <span className="tabular-nums">
                    {new Date().toLocaleDateString('ar-EG')}
                  </span>
                </footer>
              </article>
            </div>
          )}
        </section>

        {/* Right/Side: Full Workspace JSON Backup & Restore */}
        <aside
          aria-label="النسخ الاحتياطي الشامل واستعادة البيانات"
          className="print-hidden xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5 shadow-xs"
        >
          <div className="flex items-start gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <DatabaseBackup className="w-6 h-6 text-emerald-500 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                النسخ الاحتياطي الشامل والاستعادة
              </h2>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                احفظ نسخة محلية كاملة تشمل مصادر المنهج، مكتبة الملخصات، مجموعات البطاقات التعليمية وتقدمك، وتفضيلاتك.
              </p>
            </div>
          </div>

          {/* Bundle Contents Breakdown */}
          <dl className="space-y-2.5 text-xs sm:text-sm">
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <dt className="text-slate-600 dark:text-slate-400">مصادر المنهج المحفوظة</dt>
              <dd className="font-bold text-slate-900 dark:text-white tabular-nums">
                {state.sources.length} مصدر
              </dd>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <dt className="text-slate-600 dark:text-slate-400">الملخصات في المكتبة</dt>
              <dd className="font-bold text-slate-900 dark:text-white tabular-nums">
                {state.notes.length} ملخص
              </dd>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <dt className="text-slate-600 dark:text-slate-400">البطاقات التعليمية والتقدم</dt>
              <dd className="font-bold text-slate-900 dark:text-white tabular-nums">
                {flashcardDecks.length} مجموعة ({totalFlashcardsCount} بطاقة)
              </dd>
            </div>
            <div className="flex items-center justify-between py-1.5">
              <dt className="text-slate-600 dark:text-slate-400">إنجاز الدروس والتفضيلات</dt>
              <dd className="font-bold text-emerald-600 dark:text-emerald-400">مشمولة بالكامل</dd>
            </div>
          </dl>

          {/* Export JSON Backup */}
          <button
            type="button"
            onClick={handleExportFullBackup}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold transition-colors"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>تصدير نسخة احتياطية شاملة (JSON)</span>
          </button>

          {/* Restore Mode + Import Trigger */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
              طريقة الاستعادة عند استيراد ملف:
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRestoreMode('merge')}
                aria-pressed={restoreMode === 'merge'}
                className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
                  restoreMode === 'merge'
                    ? 'bg-indigo-600 border-indigo-600 text-white'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                دمج مع الحالي
              </button>
              <button
                type="button"
                onClick={() => setRestoreMode('replace')}
                aria-pressed={restoreMode === 'replace'}
                className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
                  restoreMode === 'replace'
                    ? 'bg-amber-600 border-amber-600 text-white'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                استبدال كامل
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleImportFullBackup(e)}
              aria-label="اختيار ملف النسخة الاحتياطية JSON"
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-bold transition-colors"
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span>استيراد واستعادة نسخة احتياطية</span>
            </button>
          </div>

          {backupNotice && (
            <div
              role="status"
              data-testid="workspace-backup-notice"
              className={`rounded-xl border px-3.5 py-3 text-xs leading-relaxed flex items-start gap-2 ${
                backupNotice.ok
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{backupNotice.message}</span>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
