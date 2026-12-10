import type {
  AppState,
  BranchItem,
  SavedNote,
  SourceItem,
  StudyModeId,
  SubjectId,
} from '../types/study.ts';
import type { FlashcardDeck, FlashcardItem, FlashcardMastery } from './flashcardsLogic.ts';
import { STUDY_MODES, validateAndParseBackup } from './studyLogic.ts';

export const WORKSPACE_BACKUP_SCHEMA = 'meridian_workspace_backup_v1' as const;

export type ExportFormat = 'pdf' | 'png' | 'jpg' | 'docx';

export interface DocxTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
}

export type DocxBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'paragraph'; runs: DocxTextRun[] }
  | { type: 'bullet'; runs: DocxTextRun[] }
  | { type: 'numbered'; indexLabel: string; runs: DocxTextRun[] }
  | { type: 'blockquote'; text: string }
  | { type: 'diagram'; index: number; caption: string; kind: 'mermaid' | 'svg' };

export interface WorkspaceBackupPayload {
  schema: typeof WORKSPACE_BACKUP_SCHEMA;
  version: number;
  exportedAt: string;
  appState: AppState;
  flashcardDecks: FlashcardDeck[];
  counts: {
    sources: number;
    notes: number;
    flashcardDecks: number;
    flashcardCards: number;
    subjects: number;
  };
}

export interface ParsedWorkspaceBackup {
  appState: AppState;
  flashcardDecks: FlashcardDeck[];
  exportedAt: string;
  summaryCounts: {
    sources: number;
    notes: number;
    flashcardDecks: number;
    flashcardCards: number;
  };
}

export function sanitizeExportFilename(title: string, ext: string): string {
  const cleanExt = ext.replace(/^\.+/, '').toLowerCase() || 'txt';
  const base = (title || '')
    .trim()
    .replace(/[\\/:*?"<>|؟]+/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 72);
  const safeBase = base || `meridian_summary_${new Date().toISOString().slice(0, 10)}`;
  return `${safeBase}.${cleanExt}`;
}

function replaceVisualTagsWithReadableArabic(input: string): string {
  return input
    .replace(
      /\[\[SOURCE_PAGE:([^|\]]+)\|([^|\]]+)\|([^\]]+)\]\]/g,
      (_m, _src, pageNum, caption) => `[مرجع صفحة ${String(pageNum).trim()}: ${String(caption).trim()}]`
    )
    .replace(
      /\[\[WEB_IMAGE:([^|\]]+)\|([^\]]+)\]\]/g,
      (_m, _query, caption) => `[صورة توضيحية: ${String(caption).trim()}]`
    );
}

export function parseInlineMarkdownRuns(line: string): DocxTextRun[] {
  const cleaned = replaceVisualTagsWithReadableArabic(line || '');
  const runs: DocxTextRun[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = tokenRegex.exec(cleaned);

  while (match !== null) {
    if (match.index > lastIndex) {
      runs.push({ text: cleaned.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      runs.push({ text: token.slice(2, -2), bold: true });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      runs.push({ text: token.slice(1, -1), code: true });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      runs.push({ text: token.slice(1, -1), italic: true });
    } else {
      runs.push({ text: token });
    }
    lastIndex = tokenRegex.lastIndex;
    match = tokenRegex.exec(cleaned);
  }

  if (lastIndex < cleaned.length) {
    runs.push({ text: cleaned.slice(lastIndex) });
  }

  return runs.filter((r) => r.text.length > 0);
}

export function parseMarkdownToDocxBlocks(markdown: string): DocxBlock[] {
  const normalized = (markdown || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const blocks: DocxBlock[] = [];
  let diagramIndex = 0;
  let paragraphLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const joined = paragraphLines.join(' ').replace(/\s+/g, ' ').trim();
    paragraphLines = [];
    if (!joined) return;
    const runs = parseInlineMarkdownRuns(joined);
    if (runs.length > 0) {
      blocks.push({ type: 'paragraph', runs });
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      flushParagraph();
      continue;
    }

    // Fenced code blocks (mermaid, svg, or code)
    if (trimmed.startsWith('```')) {
      flushParagraph();
      const lang = trimmed.slice(3).trim().toLowerCase();
      const innerLines: string[] = [];
      let j = i + 1;
      while (j < lines.length && !lines[j].trim().startsWith('```')) {
        innerLines.push(lines[j]);
        j += 1;
      }
      i = j;
      const body = innerLines.join('\n').trim();
      const isSvg = lang === 'svg' || /^\s*<svg\b[\s\S]*<\/svg>\s*$/i.test(body);

      if (lang === 'mermaid') {
        blocks.push({
          type: 'diagram',
          index: diagramIndex,
          kind: 'mermaid',
          caption: `مخطط توضيحي رقم ${diagramIndex + 1}`,
        });
        diagramIndex += 1;
      } else if (isSvg) {
        blocks.push({
          type: 'diagram',
          index: diagramIndex,
          kind: 'svg',
          caption: `رسم توضيحي رقم ${diagramIndex + 1}`,
        });
        diagramIndex += 1;
      } else if (body) {
        blocks.push({
          type: 'blockquote',
          text: body,
        });
      }
      continue;
    }

    // Standalone inline <svg> block
    if (/^<svg\b/i.test(trimmed)) {
      flushParagraph();
      let j = i;
      while (j < lines.length && !/<\/svg>/i.test(lines[j])) {
        j += 1;
      }
      i = j;
      blocks.push({
        type: 'diagram',
        index: diagramIndex,
        kind: 'svg',
        caption: `رسم توضيحي رقم ${diagramIndex + 1}`,
      });
      diagramIndex += 1;
      continue;
    }

    // Headings (#, ##, ###)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      flushParagraph();
      const levelRaw = headingMatch[1].length;
      const level: 1 | 2 | 3 = levelRaw <= 1 ? 1 : levelRaw === 2 ? 2 : 3;
      const text = replaceVisualTagsWithReadableArabic(headingMatch[2])
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .trim();
      if (text) {
        blocks.push({ type: 'heading', level, text });
      }
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushParagraph();
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      flushParagraph();
      const quoteText = replaceVisualTagsWithReadableArabic(
        trimmed.replace(/^>\s*/, '')
      ).trim();
      if (quoteText) {
        blocks.push({ type: 'blockquote', text: quoteText });
      }
      continue;
    }

    // Markdown table separator line (skip cleanly)
    if (/^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed)) {
      continue;
    }

    // Markdown table data row -> clean readable paragraph
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      flushParagraph();
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean);
      if (cells.length > 0) {
        blocks.push({
          type: 'bullet',
          runs: parseInlineMarkdownRuns(cells.join(' — ')),
        });
      }
      continue;
    }

    // Bullet item (-, *, •)
    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      flushParagraph();
      const runs = parseInlineMarkdownRuns(bulletMatch[1]);
      if (runs.length > 0) {
        blocks.push({ type: 'bullet', runs });
      }
      continue;
    }

    // Numbered item (1., 2., etc.)
    const numberedMatch = trimmed.match(/^([0-9\u0660-\u0669]+)[.)]\s+(.+)$/);
    if (numberedMatch) {
      flushParagraph();
      const runs = parseInlineMarkdownRuns(numberedMatch[2]);
      if (runs.length > 0) {
        blocks.push({
          type: 'numbered',
          indexLabel: `${numberedMatch[1]}.`,
          runs,
        });
      }
      continue;
    }

    paragraphLines.push(trimmed);
  }

  flushParagraph();
  return blocks;
}

export function buildCombinedBookletContent(params: {
  notes: SavedNote[];
  getSubjectName: (id: SubjectId) => string;
  getModeLabel?: (id: StudyModeId) => string;
}): {
  title: string;
  subjectLabel: string;
  combinedMarkdown: string;
  noteCount: number;
} {
  const { notes, getSubjectName, getModeLabel } = params;
  if (!Array.isArray(notes) || notes.length === 0) {
    return {
      title: 'ملخص المذاكرة',
      subjectLabel: '',
      combinedMarkdown: '',
      noteCount: 0,
    };
  }

  if (notes.length === 1) {
    const only = notes[0];
    return {
      title: only.title,
      subjectLabel: getSubjectName(only.subjectId),
      combinedMarkdown: only.content,
      noteCount: 1,
    };
  }

  const distinctSubjectIds = Array.from(new Set(notes.map((n) => n.subjectId)));
  const subjectLabel =
    distinctSubjectIds.length === 1
      ? getSubjectName(distinctSubjectIds[0])
      : distinctSubjectIds.map((id) => getSubjectName(id)).join(' · ');

  const title =
    distinctSubjectIds.length === 1
      ? `كتيّب مراجعة ${getSubjectName(distinctSubjectIds[0])} (${notes.length} ملخصات)`
      : `كتيّب المراجعة الشامل (${notes.length} ملخصات)`;

  const resolveMode = (modeId: StudyModeId) =>
    getModeLabel
      ? getModeLabel(modeId)
      : STUDY_MODES.find((m) => m.id === modeId)?.label || modeId;

  const sections = notes.map((note, idx) => {
    const metaLine = `**المادة:** ${getSubjectName(note.subjectId)} · **الفرع:** ${note.branchTitle} · **الوضع:** ${resolveMode(note.modeId)}`;
    return `## ${idx + 1}. ${note.title}\n\n${metaLine}\n\n${note.content.trim()}`;
  });

  return {
    title,
    subjectLabel,
    combinedMarkdown: sections.join('\n\n---\n\n'),
    noteCount: notes.length,
  };
}

function sanitizeImportedCard(raw: unknown, idx: number): FlashcardItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Partial<FlashcardItem>;
  const front = typeof c.front === 'string' ? c.front.trim() : '';
  const back = typeof c.back === 'string' ? c.back.trim() : '';
  if (!front || !back) return null;

  const mastery: FlashcardMastery =
    c.mastery === 'hard' ||
    c.mastery === 'medium' ||
    c.mastery === 'mastered' ||
    c.mastery === 'new'
      ? c.mastery
      : 'new';

  return {
    id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : `fc_${idx + 1}`,
    front,
    back,
    tag: typeof c.tag === 'string' && c.tag.trim() ? c.tag.trim() : 'عام',
    mastery,
    nextReviewAt:
      typeof c.nextReviewAt === 'string' && c.nextReviewAt.trim()
        ? c.nextReviewAt.trim()
        : null,
    reviewCount:
      typeof c.reviewCount === 'number' && Number.isFinite(c.reviewCount)
        ? Math.max(0, c.reviewCount)
        : 0,
    hardCount:
      typeof c.hardCount === 'number' && Number.isFinite(c.hardCount)
        ? Math.max(0, c.hardCount)
        : 0,
    lastRatedAt: typeof c.lastRatedAt === 'string' ? c.lastRatedAt : undefined,
  };
}

function sanitizeImportedDecks(rawDecks: unknown): FlashcardDeck[] {
  if (!Array.isArray(rawDecks)) return [];
  const out: FlashcardDeck[] = [];

  for (const item of rawDecks) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<FlashcardDeck>;
    if (
      typeof rec.id !== 'string' ||
      !rec.id.trim() ||
      typeof rec.title !== 'string' ||
      !rec.title.trim() ||
      !Array.isArray(rec.cards)
    ) {
      continue;
    }

    const cards = rec.cards
      .map((c, idx) => sanitizeImportedCard(c, idx))
      .filter((c): c is FlashcardItem => c !== null);
    if (cards.length === 0) continue;

    const cardIds = new Set(cards.map((c) => c.id));
    const cleanQueue = Array.isArray(rec.sessionQueueIds)
      ? rec.sessionQueueIds.filter((id): id is string => typeof id === 'string' && cardIds.has(id))
      : undefined;

    out.push({
      id: rec.id.trim(),
      title: rec.title.trim(),
      subjectId: (rec.subjectId || 'arabic') as SubjectId,
      subjectName:
        typeof rec.subjectName === 'string' && rec.subjectName.trim()
          ? rec.subjectName.trim()
          : 'مادة دراسية',
      topicName: typeof rec.topicName === 'string' ? rec.topicName : undefined,
      sourceIds: Array.isArray(rec.sourceIds)
        ? rec.sourceIds.filter((s): s is string => typeof s === 'string')
        : [],
      sourceTitles: Array.isArray(rec.sourceTitles)
        ? rec.sourceTitles.filter((s): s is string => typeof s === 'string')
        : [],
      cards,
      createdAt:
        typeof rec.createdAt === 'string' ? rec.createdAt : new Date().toISOString(),
      updatedAt:
        typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
      sessionQueueIds: cleanQueue && cleanQueue.length > 0 ? cleanQueue : undefined,
      sessionCursor:
        typeof rec.sessionCursor === 'number' &&
        cleanQueue &&
        rec.sessionCursor >= 0 &&
        rec.sessionCursor < cleanQueue.length
          ? rec.sessionCursor
          : undefined,
      sessionMode:
        rec.sessionMode === 'all' ||
        rec.sessionMode === 'hard_only' ||
        rec.sessionMode === 'due'
          ? rec.sessionMode
          : undefined,
    });
  }

  return out;
}

export function buildFullWorkspaceBackupPayload(params: {
  state: AppState;
  flashcardDecks: FlashcardDeck[];
  exportedAt?: string;
}): WorkspaceBackupPayload {
  const { state, flashcardDecks, exportedAt = new Date().toISOString() } = params;
  const cleanDecks = Array.isArray(flashcardDecks) ? flashcardDecks : [];
  const flashcardCards = cleanDecks.reduce((sum, d) => sum + (d.cards?.length || 0), 0);

  return {
    schema: WORKSPACE_BACKUP_SCHEMA,
    version: 1,
    exportedAt,
    appState: state,
    flashcardDecks: cleanDecks,
    counts: {
      sources: state.sources.length,
      notes: state.notes.length,
      flashcardDecks: cleanDecks.length,
      flashcardCards,
      subjects: state.subjects.length,
    },
  };
}

export function parseAndValidateWorkspaceBackup(rawJson: string): ParsedWorkspaceBackup {
  let root: unknown;
  try {
    root = JSON.parse(rawJson);
  } catch {
    throw new Error('تعذر قراءة ملف النسخة الاحتياطية: الملف ليس بصيغة JSON صالحة.');
  }

  if (!root || typeof root !== 'object') {
    throw new Error('ملف النسخة الاحتياطية غير صالح.');
  }

  const obj = root as Record<string, unknown>;
  const hasWrappedState = Boolean(obj.appState && typeof obj.appState === 'object');

  const appState = validateAndParseBackup(
    hasWrappedState ? JSON.stringify(obj.appState) : rawJson
  );

  const flashcardDecks = sanitizeImportedDecks(obj.flashcardDecks);
  const flashcardCards = flashcardDecks.reduce((sum, d) => sum + d.cards.length, 0);
  const exportedAt =
    typeof obj.exportedAt === 'string' && obj.exportedAt.trim()
      ? obj.exportedAt.trim()
      : new Date().toISOString();

  return {
    appState,
    flashcardDecks,
    exportedAt,
    summaryCounts: {
      sources: appState.sources.length,
      notes: appState.notes.length,
      flashcardDecks: flashcardDecks.length,
      flashcardCards,
    },
  };
}

function mergeBranchCompletion(
  currentBranches: BranchItem[],
  incomingBranches: BranchItem[]
): BranchItem[] {
  const completedIds = new Set<string>();
  const collectCompleted = (branches: BranchItem[]) => {
    for (const b of branches) {
      for (const l of b.lessons || []) {
        if (l.completed) completedIds.add(l.id);
      }
      if (b.subBranches) collectCompleted(b.subBranches);
    }
  };
  collectCompleted(currentBranches);
  collectCompleted(incomingBranches);

  const byId = new Map<string, BranchItem>();
  for (const b of currentBranches) byId.set(b.id, b);
  for (const b of incomingBranches) {
    if (!byId.has(b.id)) byId.set(b.id, b);
  }

  const applyCompleted = (branches: BranchItem[]): BranchItem[] =>
    branches.map((b) => ({
      ...b,
      lessons: (b.lessons || []).map((l) =>
        completedIds.has(l.id) ? { ...l, completed: true } : l
      ),
      subBranches: b.subBranches ? applyCompleted(b.subBranches) : undefined,
    }));

  return applyCompleted(Array.from(byId.values()));
}

export function mergeWorkspaceBackups(
  current: { state: AppState; flashcardDecks: FlashcardDeck[] },
  incoming: { appState: AppState; flashcardDecks: FlashcardDeck[] }
): {
  mergedState: AppState;
  mergedDecks: FlashcardDeck[];
} {
  const sourceMap = new Map<string, SourceItem>();
  for (const s of incoming.appState.sources) sourceMap.set(s.id, s);
  for (const s of current.state.sources) sourceMap.set(s.id, s);

  const noteMap = new Map<string, SavedNote>();
  for (const n of incoming.appState.notes) noteMap.set(n.id, n);
  for (const n of current.state.notes) noteMap.set(n.id, n);

  const deckMap = new Map<string, FlashcardDeck>();
  for (const d of current.flashcardDecks) deckMap.set(d.id, d);
  for (const d of incoming.flashcardDecks) {
    const existing = deckMap.get(d.id);
    if (!existing || d.updatedAt >= existing.updatedAt) {
      deckMap.set(d.id, d);
    }
  }

  const mergedSubjects = current.state.subjects.map((sub) => {
    const incomingSub = incoming.appState.subjects.find((s) => s.id === sub.id);
    if (!incomingSub) return sub;
    return {
      ...sub,
      branches: mergeBranchCompletion(sub.branches, incomingSub.branches),
    };
  });

  const studyDatesSet = new Set([
    ...current.state.studyDates,
    ...incoming.appState.studyDates,
  ]);

  const quizMap = new Map(current.state.quizAttempts.map((q) => [q.id, q]));
  for (const q of incoming.appState.quizAttempts) {
    if (!quizMap.has(q.id)) quizMap.set(q.id, q);
  }

  return {
    mergedState: {
      ...current.state,
      subjects: mergedSubjects,
      sources: Array.from(sourceMap.values()),
      notes: Array.from(noteMap.values()),
      schedule: current.state.schedule ?? incoming.appState.schedule,
      studyMinutes: Math.max(current.state.studyMinutes, incoming.appState.studyMinutes),
      studyDates: Array.from(studyDatesSet).sort(),
      quizAttempts: Array.from(quizMap.values()),
      settings: {
        ...incoming.appState.settings,
        ...current.state.settings,
      },
      themeConfig: current.state.themeConfig ?? incoming.appState.themeConfig,
    },
    mergedDecks: Array.from(deckMap.values()),
  };
}

export interface PdfPageSlice {
  pageIndex: number;
  sourceY: number;
  sourceHeight: number;
  targetWidthMm: number;
  targetHeightMm: number;
  marginMm: number;
}

export function computePdfPageSlices(params: {
  imageWidthPx: number;
  imageHeightPx: number;
  pageWidthMm?: number;
  pageHeightMm?: number;
  marginMm?: number;
}): PdfPageSlice[] {
  const {
    imageWidthPx,
    imageHeightPx,
    pageWidthMm = 210,
    pageHeightMm = 297,
    marginMm = 8,
  } = params;

  if (imageWidthPx <= 0 || imageHeightPx <= 0) {
    return [];
  }

  const printableWidthMm = Math.max(20, pageWidthMm - marginMm * 2);
  const printableHeightMm = Math.max(20, pageHeightMm - marginMm * 2);
  const pxPerMm = imageWidthPx / printableWidthMm;
  const pageSliceHeightPx = Math.max(1, Math.floor(printableHeightMm * pxPerMm));

  const slices: PdfPageSlice[] = [];
  let offsetY = 0;
  let pageIndex = 0;

  while (offsetY < imageHeightPx) {
    const remaining = imageHeightPx - offsetY;
    const sourceHeight = Math.min(pageSliceHeightPx, remaining);
    const targetHeightMm = sourceHeight / pxPerMm;

    slices.push({
      pageIndex,
      sourceY: offsetY,
      sourceHeight,
      targetWidthMm: printableWidthMm,
      targetHeightMm,
      marginMm,
    });

    offsetY += sourceHeight;
    pageIndex += 1;
  }

  return slices;
}

export function parseDataUrlBytes(dataUrl: string): {
  mimeType: string;
  bytes: Uint8Array;
} {
  const commaIdx = (dataUrl || '').indexOf(',');
  if (commaIdx === -1 || !dataUrl.startsWith('data:')) {
    throw new Error('صيغة الملف المُنشأ غير صالحة للتحميل.');
  }

  const header = dataUrl.slice(0, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/^data:([^;,]+)/i);
  const mimeType = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const isBase64 = /;base64/i.test(header);

  if (!isBase64) {
    const decoded = decodeURIComponent(payload);
    return {
      mimeType,
      bytes: new TextEncoder().encode(decoded),
    };
  }

  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { mimeType, bytes };
}

