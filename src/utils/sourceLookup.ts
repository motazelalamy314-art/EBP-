import type { SourceItem, SourceType } from '../types/study.ts';

const SOURCE_TYPE_NAMES: Record<SourceType, string> = {
  ministry_book: 'كتاب الوزارة',
  summary_sheet: 'ملزمة / تلخيص',
  video_article: 'رابط فيديو / مقال',
  video_link: 'لينك فيديو',
  web_article: 'مقال / موقع خارجي',
};

export function sanitizeWebSourceContent(content: string): string {
  return (content || '')
    .replace(/\r\n/g, '\n')
    .replace(/^(?:URL Source|Published Time|Markdown Content):\s*.*$/gim, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]+\)/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatSourceLevelTag(
  src: Pick<SourceItem, 'level'>,
  arabicOnlyLabels = false
): string {
  if (arabicOnlyLabels) {
    return src.level === 'A-Level' ? 'المستوى المتقدم' : 'المستوى العادي';
  }
  return src.level === 'A-Level'
    ? 'A-Level (مستوى رفيع / متقدم)'
    : 'O-Level (مستوى عادي)';
}

const STOP_WORDS = new Set([
  'الدرس',
  'درس',
  'الوحده',
  'وحده',
  'الفصل',
  'فصل',
  'الباب',
  'باب',
  'المحور',
  'محور',
  'الموضوع',
  'موضوع',
  'الاول',
  'الثاني',
  'الثالث',
  'الرابع',
  'الخامس',
  'السادس',
  'السابع',
  'الثامن',
  'التاسع',
  'العاشر',
  'في',
  'من',
  'علي',
  'على',
  'عن',
  'الي',
  'إلى',
  'مع',
  'او',
  'أو',
  'هذا',
  'هذه',
  'ما',
  'كيف',
  'لماذا',
  'هل',
  'lesson',
  'unit',
  'chapter',
  'module',
  'topic',
  'section',
  'part',
  'the',
  'and',
  'of',
  'in',
  'on',
  'at',
  'for',
  'to',
  'a',
  'an',
  'with',
  'by',
  'is',
  'are',
]);

export function normalizeSearchText(input: string): string {
  return (input || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u0640]/g, '') // tatweel
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function stripOrdinalPrefix(title: string): string {
  return (title || '')
    .trim()
    .replace(
      /^(?:الدرس|الوحدة|الفصل|الباب|المحور|الموضوع)\s+(?:الأول|الاول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|[\d٠-٩]+)\s*[:\-–—.]?\s*/i,
      ''
    )
    .replace(
      /^(?:lesson|unit|chapter|module|topic|section|part)\s+[\divx]+\s*[:\-–—.]?\s*/i,
      ''
    )
    .replace(/^(?:\d+|[٠-٩]+)\s*[.)\-–—:]\s*/, '')
    .trim();
}

export function extractSearchKeywords(text: string): string[] {
  const norm = normalizeSearchText(text);
  if (!norm) return [];
  const rawTokens = norm.split(' ');
  const seen = new Set<string>();
  const keywords: string[] = [];

  for (const token of rawTokens) {
    if (token.length < 2 || /^\d+$/.test(token) || STOP_WORDS.has(token)) {
      continue;
    }
    if (!seen.has(token)) {
      seen.add(token);
      keywords.push(token);
    }
    // Also add Arabic definite-article-stripped stem when long enough
    if (token.startsWith('ال') && token.length >= 5) {
      const bare = token.slice(2);
      if (!STOP_WORDS.has(bare) && !seen.has(bare)) {
        seen.add(bare);
        keywords.push(bare);
      }
    }
  }

  return keywords;
}

function cleanOutlineLine(raw: string): string {
  return raw
    .trim()
    .replace(/^[\u2022\-*•+]+\s*/, '')
    .replace(/^(?:\d+|[٠-٩]+)\s*[.)\-–—:]\s*/, '')
    .replace(/\.{2,}\s*\d*\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export interface ParsedOutlineBranch {
  title: string;
  lessons: string[];
}

/**
 * Parses a pasted quick outline/list of branches and lessons into structured branches.
 * Supports:
 * 1) Markdown headings (# Branch) + bulleted or plain lessons
 * 2) Colon headers ("الفرع:" + lines underneath) or inline colon lists ("الجبر: درس 1، درس 2")
 * 3) Plain branch lines + bulleted/numbered/indented lesson lines
 * 4) Blank-line separated blocks (first line = branch, remaining lines = lessons)
 */
export function parseManualCurriculumOutline(rawOutline: string): ParsedOutlineBranch[] {
  const normalized = (rawOutline || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const allLines = normalized.split('\n');
  const hasExplicitBulletsOrIndent = allLines.some((line) =>
    /^(?:\s{2,}|\t|[-*•+]\s+|(?:\d+|[٠-٩]+)\s*[.)\-]\s+)/.test(line)
  );
  const hasHashHeaders = allLines.some((line) => /^#{1,6}\s+/.test(line.trim()));

  // Pure blank-line block mode when no # headers and no bullets/indentation are used
  if (!hasExplicitBulletsOrIndent && !hasHashHeaders) {
    const blocks = normalized
      .split(/\n\s*\n/)
      .map((b) =>
        b
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
      )
      .filter((lines) => lines.length > 0);

    const out: ParsedOutlineBranch[] = [];
    for (const blockLines of blocks) {
      if (blockLines.length === 1) {
        const line = blockLines[0];
        const colonIdx = line.indexOf(':');
        const arabicColonIdx = line.indexOf('：');
        const splitIdx = colonIdx !== -1 ? colonIdx : arabicColonIdx;
        if (splitIdx > 0) {
          const left = cleanOutlineLine(line.slice(0, splitIdx));
          const right = line.slice(splitIdx + 1).trim();
          const inlineLessons = right
            ? right
                .split(/[،,;؛|]+/)
                .map((x) => cleanOutlineLine(x))
                .filter(Boolean)
            : [];
          if (left) {
            out.push({ title: left, lessons: inlineLessons });
            continue;
          }
        }
        const cleanSingle = cleanOutlineLine(line);
        if (cleanSingle) {
          out.push({ title: cleanSingle, lessons: [] });
        }
        continue;
      }

      // Multi-line block without bullets/hashes: first line is branch, rest are lessons
      // Unless multiple lines contain inline "Branch: l1, l2" syntax
      const allInlineLists = blockLines.every((l) => {
        const idx = l.indexOf(':');
        return idx > 0 && /[،,;؛|]/.test(l.slice(idx + 1));
      });
      if (allInlineLists) {
        for (const l of blockLines) {
          const idx = l.indexOf(':');
          const title = cleanOutlineLine(l.slice(0, idx));
          const lessons = l
            .slice(idx + 1)
            .split(/[،,;؛|]+/)
            .map((x) => cleanOutlineLine(x))
            .filter(Boolean);
          if (title) out.push({ title, lessons });
        }
      } else {
        const branchTitle = cleanOutlineLine(blockLines[0].replace(/[:：]\s*$/, ''));
        const lessons = blockLines.slice(1).map(cleanOutlineLine).filter(Boolean);
        if (branchTitle) {
          out.push({ title: branchTitle, lessons });
        }
      }
    }
    return out;
  }

  // Structured outline mode (hashes / bullets / indents / colons)
  const branches: ParsedOutlineBranch[] = [];
  let current: ParsedOutlineBranch | null = null;

  const ensureBranch = (fallbackTitle: string) => {
    if (!current) {
      current = { title: fallbackTitle, lessons: [] };
      branches.push(current);
    }
    return current;
  };

  for (const rawLine of allLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // 1. Markdown heading -> always a new branch
    const hashMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (hashMatch) {
      const title = cleanOutlineLine(hashMatch[1].replace(/[:：]\s*$/, ''));
      if (title) {
        current = { title, lessons: [] };
        branches.push(current);
      }
      continue;
    }

    // 2. Indented or bulleted/numbered line -> lesson under current branch
    const isIndented = /^(?:\s{2,}|\t)/.test(rawLine);
    const isBulleted = /^(?:[-*•+]\s+|(?:\d+|[٠-٩]+)\s*[.)\-]\s+)/.test(trimmed);
    if (isIndented || isBulleted) {
      const lessonTitle = cleanOutlineLine(trimmed);
      if (lessonTitle) {
        const target = ensureBranch('عام');
        target.lessons.push(lessonTitle);
      }
      continue;
    }

    // 3. Trailing colon -> explicit branch header
    if (/[:：]\s*$/.test(trimmed)) {
      const title = cleanOutlineLine(trimmed.replace(/[:：]\s*$/, ''));
      if (title) {
        current = { title, lessons: [] };
        branches.push(current);
      }
      continue;
    }

    // 4. Inline "Branch: lesson1, lesson2"
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx > 0 && /[،,;؛|]/.test(trimmed.slice(colonIdx + 1))) {
      const title = cleanOutlineLine(trimmed.slice(0, colonIdx));
      const lessons = trimmed
        .slice(colonIdx + 1)
        .split(/[،,;؛|]+/)
        .map((x) => cleanOutlineLine(x))
        .filter(Boolean);
      if (title) {
        current = { title, lessons };
        branches.push(current);
      }
      continue;
    }

    // 5. Plain unindented line:
    // If the outline uses # headers without bullets, plain lines under a # header are lessons.
    // Otherwise, plain unindented lines are branch headers.
    if (hasHashHeaders && !hasExplicitBulletsOrIndent && current) {
      const lessonTitle = cleanOutlineLine(trimmed);
      if (lessonTitle) current.lessons.push(lessonTitle);
    } else {
      const title = cleanOutlineLine(trimmed);
      if (title) {
        current = { title, lessons: [] };
        branches.push(current);
      }
    }
  }

  return branches;
}

interface CandidateWindow {
  start: number;
  end: number;
  score: number;
}

function isLikelyTocWindow(rawSlice: string): boolean {
  const lines = rawSlice
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 4) return false;
  const dotLeaderLines = lines.filter((l) => /\.{3,}\s*\d+/.test(l)).length;
  if (dotLeaderLines >= 3 || dotLeaderLines / lines.length >= 0.4) {
    return true;
  }
  const hasTocHeading = lines.some((l) =>
    /^(?:table of contents|contents|فهرس|المحتويات)$/i.test(l)
  );
  const shortLineRatio = lines.filter((l) => l.length <= 48).length / lines.length;
  return hasTocHeading && shortLineRatio > 0.7;
}

function detectPageLabelNearIndex(content: string, startIndex: number, endIndex: number): string {
  const lookbackStart = Math.max(0, startIndex - 2200);
  const beforeSlice = content.slice(lookbackStart, startIndex);
  const insideSlice = content.slice(startIndex, endIndex);

  const pageRegex = /---\s*\[?\s*(?:صفحة|page)\s*([٠-٩\d]+)\s*\]?\s*---/gi;
  const pagesFound = new Set<string>();

  let lastBeforePage = '';
  let m: RegExpExecArray | null;
  while ((m = pageRegex.exec(beforeSlice)) !== null) {
    lastBeforePage = m[1];
  }
  if (lastBeforePage) pagesFound.add(lastBeforePage);

  pageRegex.lastIndex = 0;
  while ((m = pageRegex.exec(insideSlice)) !== null) {
    pagesFound.add(m[1]);
  }

  const list = Array.from(pagesFound);
  if (list.length === 0) return '';
  if (list.length === 1) return `صفحة ${list[0]}`;
  return `صفحات ${list[0]}–${list[list.length - 1]}`;
}

function snapRangeToLines(content: string, start: number, end: number): { start: number; end: number } {
  let s = Math.max(0, start);
  let e = Math.min(content.length, end);

  if (s > 0) {
    const prevNl = content.lastIndexOf('\n', s);
    if (prevNl !== -1 && s - prevNl <= 180) {
      s = prevNl + 1;
    }
  }
  if (e < content.length) {
    const nextNl = content.indexOf('\n', e);
    if (nextNl !== -1 && nextNl - e <= 180) {
      e = nextNl;
    }
  }
  return { start: s, end: e };
}

export interface RelevantSourceMatchSummary {
  title: string;
  matchCount: number;
  pages: string[];
}

export interface RelevantSourceExcerptsResult {
  excerptsText: string;
  matchedCount: number;
  matchedSources: RelevantSourceMatchSummary[];
  usedFallback: boolean;
}

/**
 * Searches active sources for the selected Lesson title, Branch title, and user query,
 * returning the highest-scoring sections/pages with surrounding context merged cleanly.
 */
export function extractRelevantSourceExcerpts(params: {
  activeSources: SourceItem[];
  lessonTitle?: string;
  branchTitle?: string;
  userQuery?: string;
  maxTotalChars?: number;
  arabicOnlyLabels?: boolean;
}): RelevantSourceExcerptsResult {
  const {
    activeSources,
    lessonTitle = '',
    branchTitle = '',
    userQuery = '',
    maxTotalChars = 24000,
    arabicOnlyLabels = false,
  } = params;

  if (!activeSources || activeSources.length === 0) {
    return {
      excerptsText: '',
      matchedCount: 0,
      matchedSources: [],
      usedFallback: false,
    };
  }

  const cleanLesson = lessonTitle.trim();
  const cleanBranch = branchTitle.trim();
  const cleanQuery = userQuery.trim();

  const fullLessonNorm = normalizeSearchText(cleanLesson);
  const coreLessonNorm = normalizeSearchText(stripOrdinalPrefix(cleanLesson));
  const lessonKeywords = extractSearchKeywords(cleanLesson);

  const fullBranchNorm = normalizeSearchText(cleanBranch);
  const coreBranchNorm = normalizeSearchText(stripOrdinalPrefix(cleanBranch));
  const branchKeywords = extractSearchKeywords(cleanBranch);

  const queryKeywords = extractSearchKeywords(cleanQuery);

  const hasSearchTarget = Boolean(
    fullLessonNorm ||
      coreLessonNorm ||
      lessonKeywords.length > 0 ||
      fullBranchNorm ||
      queryKeywords.length > 0
  );

  // If no lesson/branch/query selected, return balanced leading slices
  if (!hasSearchTarget) {
    const perSource = Math.max(2500, Math.floor(maxTotalChars / activeSources.length));
    const text = activeSources
      .map((s, idx) => {
        const cleanBody =
          s.type === 'web_article' ? sanitizeWebSourceContent(s.content) : s.content;
        const urlNote = !arabicOnlyLabels && s.sourceUrl ? ` · ${s.sourceUrl}` : '';
        return `[مصدر ${idx + 1}: ${s.title} (${SOURCE_TYPE_NAMES[s.type]} · مستوى: ${formatSourceLevelTag(s, arabicOnlyLabels)}${urlNote})]\n${cleanBody.slice(0, perSource)}`;
      })
      .join('\n\n');
    return {
      excerptsText: text,
      matchedCount: 0,
      matchedSources: [],
      usedFallback: true,
    };
  }

  const WINDOW_SIZE = 1500;
  const WINDOW_STEP = 750;
  const perSourceHits: Array<{
    source: SourceItem;
    normalizedContent: string;
    sourceIdx: number;
    ranges: Array<{ start: number; end: number; score: number; pageLabel: string }>;
  }> = [];

  for (let sIdx = 0; sIdx < activeSources.length; sIdx += 1) {
    const src = activeSources[sIdx];
    const content =
      src.type === 'web_article'
        ? sanitizeWebSourceContent(src.content || '')
        : src.content || '';
    if (!content.trim()) continue;

    // Short sources fit wholly without window slicing
    if (content.length <= 5000) {
      const norm = normalizeSearchText(content);
      const matched =
        (fullLessonNorm && norm.includes(fullLessonNorm)) ||
        (coreLessonNorm && norm.includes(coreLessonNorm)) ||
        lessonKeywords.some((kw) => norm.includes(kw)) ||
        (fullBranchNorm && norm.includes(fullBranchNorm)) ||
        queryKeywords.some((kw) => norm.includes(kw));

      if (matched) {
        const pageLabel = detectPageLabelNearIndex(content, 0, content.length);
        perSourceHits.push({
          source: src,
          normalizedContent: content,
          sourceIdx: sIdx,
          ranges: [
            {
              start: 0,
              end: content.length,
              score: 100,
              pageLabel,
            },
          ],
        });
      }
      continue;
    }

    const candidates: CandidateWindow[] = [];
    for (let pos = 0; pos < content.length; pos += WINDOW_STEP) {
      const winEnd = Math.min(content.length, pos + WINDOW_SIZE);
      const rawSlice = content.slice(pos, winEnd);
      const normSlice = normalizeSearchText(rawSlice);
      if (!normSlice) {
        if (winEnd >= content.length) break;
        continue;
      }

      let score = 0;

      if (fullLessonNorm && fullLessonNorm.length >= 3 && normSlice.includes(fullLessonNorm)) {
        score += 130;
      }
      if (coreLessonNorm && coreLessonNorm.length >= 3 && normSlice.includes(coreLessonNorm)) {
        score += 95;
      }

      if (lessonKeywords.length > 0) {
        let hits = 0;
        for (const kw of lessonKeywords) {
          if (normSlice.includes(kw)) hits += 1;
        }
        if (hits > 0) {
          const ratio = hits / lessonKeywords.length;
          score += ratio * 55;
          if (hits === lessonKeywords.length) {
            score += 25;
          }
        }
      }

      if (fullBranchNorm && fullBranchNorm.length >= 3 && normSlice.includes(fullBranchNorm)) {
        score += 30;
      } else if (coreBranchNorm && coreBranchNorm.length >= 3 && normSlice.includes(coreBranchNorm)) {
        score += 22;
      } else if (branchKeywords.length > 0) {
        let bHits = 0;
        for (const kw of branchKeywords) {
          if (normSlice.includes(kw)) bHits += 1;
        }
        score += (bHits / branchKeywords.length) * 14;
      }

      if (queryKeywords.length > 0) {
        let qHits = 0;
        for (const kw of queryKeywords) {
          if (normSlice.includes(kw)) qHits += 1;
        }
        score += (qHits / queryKeywords.length) * 25;
      }

      if (score > 0 && isLikelyTocWindow(rawSlice)) {
        score *= 0.3;
      }

      if (score >= 18) {
        candidates.push({ start: pos, end: winEnd, score });
      }

      if (winEnd >= content.length) break;
    }

    if (candidates.length === 0) continue;

    // Sort descending by relevance score and expand context around top candidates
    candidates.sort((a, b) => b.score - a.score);
    const topCandidates = candidates.slice(0, 6);

    const expanded = topCandidates.map((cand) => {
      // Include surrounding context: 500 chars before heading/match + 2400 chars following explanation
      const snapped = snapRangeToLines(content, cand.start - 500, cand.end + 2400);
      return {
        start: snapped.start,
        end: snapped.end,
        score: cand.score,
      };
    });

    // Sort by document position and merge overlapping/close intervals
    expanded.sort((a, b) => a.start - b.start);
    const merged: Array<{ start: number; end: number; score: number }> = [];
    for (const item of expanded) {
      const prev = merged[merged.length - 1];
      if (prev && item.start <= prev.end + 250) {
        prev.end = Math.max(prev.end, item.end);
        prev.score = Math.max(prev.score, item.score);
      } else {
        merged.push({ ...item });
      }
    }

    // Keep highest-scoring merged blocks (max 3 blocks per source) in original order
    const topMerged = [...merged]
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .sort((a, b) => a.start - b.start)
      .map((range) => ({
        ...range,
        pageLabel: detectPageLabelNearIndex(content, range.start, range.end),
      }));

    perSourceHits.push({
      source: src,
      normalizedContent: content,
      sourceIdx: sIdx,
      ranges: topMerged,
    });
  }

  // Fallback when search found zero matching windows in any active source
  if (perSourceHits.length === 0) {
    const perSource = Math.max(2500, Math.floor(maxTotalChars / activeSources.length));
    const text = activeSources
      .map((s, idx) => {
        const cleanBody =
          s.type === 'web_article' ? sanitizeWebSourceContent(s.content) : s.content;
        const urlNote = !arabicOnlyLabels && s.sourceUrl ? ` · ${s.sourceUrl}` : '';
        return `[مصدر ${idx + 1}: ${s.title} (${SOURCE_TYPE_NAMES[s.type]} · مستوى: ${formatSourceLevelTag(s, arabicOnlyLabels)}${urlNote}) — لم يُعثر على تطابق حرفي لعنوان الدرس، مقتطف افتتاحي للمرجعية]\n${cleanBody.slice(0, perSource)}`;
      })
      .join('\n\n');
    return {
      excerptsText: text,
      matchedCount: 0,
      matchedSources: [],
      usedFallback: true,
    };
  }

  // Build final budget-respecting excerpts output
  let remainingChars = maxTotalChars;
  let totalMatches = 0;
  const matchedSources: RelevantSourceMatchSummary[] = [];
  const formattedSections: string[] = [];

  for (const hit of perSourceHits) {
    if (remainingChars <= 400) break;
    const pages: string[] = [];
    const blocksForSource: string[] = [];

    for (let rIdx = 0; rIdx < hit.ranges.length; rIdx += 1) {
      if (remainingChars <= 300) break;
      const r = hit.ranges[rIdx];
      const slice = hit.normalizedContent
        .slice(r.start, Math.min(r.end, r.start + remainingChars))
        .trim();
      if (!slice) continue;

      remainingChars -= slice.length;
      totalMatches += 1;
      if (r.pageLabel) pages.push(r.pageLabel);

      const locationTag = r.pageLabel ? ` · ${r.pageLabel}` : '';
      const levelTag = formatSourceLevelTag(hit.source, arabicOnlyLabels);
      const urlNote = !arabicOnlyLabels && hit.source.sourceUrl ? ` · ${hit.source.sourceUrl}` : '';
      blocksForSource.push(
        `[مصدر ${hit.sourceIdx + 1}: ${hit.source.title} (${SOURCE_TYPE_NAMES[hit.source.type]} · مستوى: ${levelTag}${urlNote})${locationTag} — مقتطف ${rIdx + 1}]\n${slice}`
      );
    }

    if (blocksForSource.length > 0) {
      matchedSources.push({
        title: hit.source.title,
        matchCount: blocksForSource.length,
        pages,
      });
      formattedSections.push(blocksForSource.join('\n\n'));
    }
  }

  return {
    excerptsText: formattedSections.join('\n\n'),
    matchedCount: totalMatches,
    matchedSources,
    usedFallback: false,
  };
}
