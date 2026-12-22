export interface SourcePageCitation {
  raw: string;
  sourceId: string;
  pageNumber: number;
  description: string;
}

export interface WebImageDirective {
  raw: string;
  query: string;
  caption: string;
}

export type MarkdownVisualSegment =
  | { type: 'markdown'; content: string }
  | { type: 'source_page'; citation: SourcePageCitation }
  | { type: 'web_image'; image: WebImageDirective };

const ARABIC_INDIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function normalizeArabicDigits(input: string): string {
  return (input || '').replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_DIGIT_MAP[ch] ?? ch);
}

/**
 * Extracts sorted unique page numbers referenced via `--- [صفحة X] ---` / `--- صفحة X ---`
 * markers or image attachments.
 */
export function extractPdfPageNumbersFromContent(
  content: string,
  images?: Array<{ pageNumber?: number }>
): number[] {
  const pages = new Set<number>();
  const pageRegex = /---\s*\[?\s*(?:صفحة|page)\s*([٠-٩۰-۹\d]+)\s*\]?\s*---/gi;
  let match: RegExpExecArray | null;
  while ((match = pageRegex.exec(content || '')) !== null) {
    const parsed = Number.parseInt(normalizeArabicDigits(match[1]), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      pages.add(parsed);
    }
  }
  if (Array.isArray(images)) {
    for (const img of images) {
      if (typeof img?.pageNumber === 'number' && Number.isFinite(img.pageNumber) && img.pageNumber > 0) {
        pages.add(Math.floor(img.pageNumber));
      }
    }
  }
  return Array.from(pages).sort((a, b) => a - b);
}

/**
 * Ensures clean spacing between Arabic letters (such as 'و') and adjacent English words
 * so mixed Arabic/English phrases never visually collide (e.g., 'وPython' -> 'و Python',
 * 'وFunctions' -> 'و Functions'). Excludes tatweel (ـ) so prefixes like 'الـPDF' stay intact.
 */
export function normalizeMixedArabicEnglishSpacing(text: string): string {
  if (!text) return '';
  return text
    .replace(/([\u0621-\u063A\u0641-\u064A\u066E-\u06D3])([A-Za-z])/g, '$1 $2')
    .replace(/([A-Za-z])([\u0621-\u063A\u0641-\u064A\u066E-\u06D3])/g, '$1 $2')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function parseSourcePageTag(rawInner: string): Omit<SourcePageCitation, 'raw'> | null {
  const parts = (rawInner || '').split('|').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;

  // Support both `sourceId | pageNumber | description` AND `[PAGE_IMAGE: pageNumber]` / `[PAGE_IMAGE: page_5 | وصف]`
  if (parts.length === 1) {
    const singlePageMatch = normalizeArabicDigits(parts[0]).match(/\d+/);
    if (!singlePageMatch) return null;
    const pageNumber = Number.parseInt(singlePageMatch[0], 10);
    if (!Number.isFinite(pageNumber) || pageNumber < 1) return null;
    return {
      sourceId: 'active_source',
      pageNumber,
      description: `صفحة ${pageNumber} من المصدر`,
    };
  }

  // Check if parts[0] itself is purely a page label like `page 5` or `صفحة 5` (e.g. `[PAGE_IMAGE: صفحة 5 | وصف]`)
  const firstPartDigits = normalizeArabicDigits(parts[0]).match(/^(?:page|p|صفحة|ص)?[\s_:-]*(\d+)$/i);
  const secondPartDigits = normalizeArabicDigits(parts[1]).match(/\d+/);

  if (firstPartDigits && !secondPartDigits) {
    const pageNumber = Number.parseInt(firstPartDigits[1], 10);
    if (!Number.isFinite(pageNumber) || pageNumber < 1) return null;
    const rawDescription = parts.slice(1).join(' | ').trim() || `صفحة ${pageNumber} من المصدر`;
    const description = normalizeMixedArabicEnglishSpacing(rawDescription) || `صفحة ${pageNumber} من المصدر`;
    return {
      sourceId: 'active_source',
      pageNumber,
      description,
    };
  }

  const sourceId = parts[0];
  if (!sourceId || !secondPartDigits) return null;

  const pageNumber = Number.parseInt(secondPartDigits[0], 10);
  if (!Number.isFinite(pageNumber) || pageNumber < 1) return null;

  const rawDescription = parts.slice(2).join(' | ').trim() || `صفحة ${pageNumber} من المصدر`;
  const description = normalizeMixedArabicEnglishSpacing(rawDescription) || `صفحة ${pageNumber} من المصدر`;
  return {
    sourceId,
    pageNumber,
    description,
  };
}

export function parseWebImageTag(rawInner: string): Omit<WebImageDirective, 'raw'> | null {
  const parts = (rawInner || '').split('|').map((p) => p.trim());
  const query = (parts[0] || '').replace(/[\[\]]+/g, '').replace(/\s+/g, ' ').trim();
  if (!query) return null;

  const rawCaption = parts.slice(1).join(' | ').trim();
  const caption = rawCaption || 'صورة توضيحية تعليمية';
  return {
    query,
    caption,
  };
}

function findCodeFenceRanges(text: string): Array<{ start: number; end: number }> {
  const fenceRegex = /```[\s\S]*?```/g;
  const codeRanges: Array<{ start: number; end: number }> = [];
  let fenceMatch: RegExpExecArray | null;
  while ((fenceMatch = fenceRegex.exec(text)) !== null) {
    codeRanges.push({
      start: fenceMatch.index,
      end: fenceMatch.index + fenceMatch[0].length,
    });
  }
  return codeRanges;
}

const SOURCE_PAGE_TAG_REGEX =
  /\[\[?\s*(?:SOURCE_PAGE|PAGE_IMAGE)\s*:\s*([^\]\n]+?)\s*\]?\]/gi;

const VISUAL_MARKER_TAG_REGEX =
  /\[\[?\s*(SOURCE_PAGE|PAGE_IMAGE|WEB_IMAGE)\s*:\s*([^\]\n]+?)\s*\]?\]/gi;

function buildPageCitationDedupeKey(citation: { sourceId: string; pageNumber: number }): string {
  const normId = (citation.sourceId || '').trim().toLowerCase();
  const canonicalSource =
    !normId || normId === 'active_source' || normId === 'source' ? '*' : normId;
  return `${canonicalSource}::${citation.pageNumber}`;
}

/**
 * Deduplicates `[PAGE_IMAGE:...]` and `[[SOURCE_PAGE:...]]` tags across markdown output
 * (outside fenced code blocks) so any given textbook page image is embedded AT MOST ONCE.
 */
export function deduplicatePageImageTags(markdown: string): string {
  const text = markdown || '';
  if (!text) return '';

  const codeRanges = findCodeFenceRanges(text);
  const isInsideCodeFence = (idx: number) =>
    codeRanges.some((r) => idx >= r.start && idx < r.end);

  const seenExactKeys = new Set<string>();
  const seenPages = new Set<number>();

  let result = '';
  let cursor = 0;
  SOURCE_PAGE_TAG_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = SOURCE_PAGE_TAG_REGEX.exec(text)) !== null) {
    if (isInsideCodeFence(match.index)) continue;

    const parsed = parseSourcePageTag(match[1]);
    if (!parsed) continue;

    const key = buildPageCitationDedupeKey(parsed);
    const isWildcard = key.startsWith('*::');
    const isDuplicate =
      seenExactKeys.has(key) ||
      (isWildcard && seenPages.has(parsed.pageNumber)) ||
      seenExactKeys.has(`*::${parsed.pageNumber}`);

    if (isDuplicate) {
      result += text.slice(cursor, match.index);
      cursor = match.index + match[0].length;
    } else {
      seenExactKeys.add(key);
      seenPages.add(parsed.pageNumber);
    }
  }

  result += text.slice(cursor);
  return result.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Splits markdown content around `[[SOURCE_PAGE: ...]]` and `[PAGE_IMAGE: ...]` tags
 * outside fenced code blocks, deduplicating repeated page cards so each page appears at most once.
 */
export function splitMarkdownWithSourcePages(markdown: string): MarkdownVisualSegment[] {
  const text = markdown || '';
  if (!text) return [];

  const segments: MarkdownVisualSegment[] = [];
  const codeRanges = findCodeFenceRanges(text);
  const isInsideCodeFence = (idx: number) =>
    codeRanges.some((r) => idx >= r.start && idx < r.end);

  const seenKeys = new Set<string>();
  const seenPages = new Set<number>();

  let cursor = 0;
  SOURCE_PAGE_TAG_REGEX.lastIndex = 0;
  let tagMatch: RegExpExecArray | null;

  while ((tagMatch = SOURCE_PAGE_TAG_REGEX.exec(text)) !== null) {
    if (isInsideCodeFence(tagMatch.index)) {
      continue;
    }

    const parsed = parseSourcePageTag(tagMatch[1]);
    if (!parsed) {
      continue;
    }

    if (tagMatch.index > cursor) {
      const mdChunk = text.slice(cursor, tagMatch.index);
      if (mdChunk.trim()) {
        segments.push({ type: 'markdown', content: mdChunk });
      }
    }

    const key = buildPageCitationDedupeKey(parsed);
    const isWildcard = key.startsWith('*::');
    const isDuplicate =
      seenKeys.has(key) ||
      (isWildcard && seenPages.has(parsed.pageNumber)) ||
      seenKeys.has(`*::${parsed.pageNumber}`);

    if (!isDuplicate) {
      seenKeys.add(key);
      seenPages.add(parsed.pageNumber);
      segments.push({
        type: 'source_page',
        citation: {
          raw: tagMatch[0],
          ...parsed,
        },
      });
    }

    cursor = tagMatch.index + tagMatch[0].length;
  }

  if (cursor < text.length) {
    const tail = text.slice(cursor);
    if (tail.trim()) {
      segments.push({ type: 'markdown', content: tail });
    }
  }

  return segments;
}

/**
 * Splits markdown content around `[[SOURCE_PAGE: ...]]`, `[PAGE_IMAGE: ...]`, and
 * `[[WEB_IMAGE: query | caption]]` tags outside fenced code blocks in exact document order,
 * ensuring any given textbook page card is embedded at most once.
 */
export function splitMarkdownWithVisualMarkers(markdown: string): MarkdownVisualSegment[] {
  const text = markdown || '';
  if (!text) return [];

  const segments: MarkdownVisualSegment[] = [];
  const codeRanges = findCodeFenceRanges(text);
  const isInsideCodeFence = (idx: number) =>
    codeRanges.some((r) => idx >= r.start && idx < r.end);

  const seenPageKeys = new Set<string>();
  const seenPageNumbers = new Set<number>();

  let cursor = 0;
  VISUAL_MARKER_TAG_REGEX.lastIndex = 0;
  let tagMatch: RegExpExecArray | null;

  while ((tagMatch = VISUAL_MARKER_TAG_REGEX.exec(text)) !== null) {
    if (isInsideCodeFence(tagMatch.index)) {
      continue;
    }

    const tagType = (tagMatch[1] || '').toUpperCase();
    const rawInner = tagMatch[2] || '';

    if (tagType === 'SOURCE_PAGE' || tagType === 'PAGE_IMAGE') {
      const parsed = parseSourcePageTag(rawInner);
      if (!parsed) continue;

      if (tagMatch.index > cursor) {
        const mdChunk = text.slice(cursor, tagMatch.index);
        if (mdChunk.trim()) {
          segments.push({ type: 'markdown', content: mdChunk });
        }
      }

      const key = buildPageCitationDedupeKey(parsed);
      const isWildcard = key.startsWith('*::');
      const isDuplicate =
        seenPageKeys.has(key) ||
        (isWildcard && seenPageNumbers.has(parsed.pageNumber)) ||
        seenPageKeys.has(`*::${parsed.pageNumber}`);

      if (!isDuplicate) {
        seenPageKeys.add(key);
        seenPageNumbers.add(parsed.pageNumber);
        segments.push({
          type: 'source_page',
          citation: { raw: tagMatch[0], ...parsed },
        });
      }
      cursor = tagMatch.index + tagMatch[0].length;
    } else if (tagType === 'WEB_IMAGE') {
      const parsed = parseWebImageTag(rawInner);
      if (!parsed) continue;

      if (tagMatch.index > cursor) {
        const mdChunk = text.slice(cursor, tagMatch.index);
        if (mdChunk.trim()) {
          segments.push({ type: 'markdown', content: mdChunk });
        }
      }
      segments.push({
        type: 'web_image',
        image: { raw: tagMatch[0], ...parsed },
      });
      cursor = tagMatch.index + tagMatch[0].length;
    }
  }

  if (cursor < text.length) {
    const tail = text.slice(cursor);
    if (tail.trim()) {
      segments.push({ type: 'markdown', content: tail });
    }
  }

  return segments;
}

/**
 * Normalizes fenced xml/html blocks containing <svg> or standalone inline <svg>...</svg>
 * blocks into standard ```svg fenced code blocks for uniform interactive rendering.
 */
export function normalizeSvgCodeBlocksInMarkdown(markdown: string): string {
  const text = markdown || '';
  if (!/<svg\b/i.test(text)) return text;

  const parts = text.split(/(```[\s\S]*?```)/g);
  return parts
    .map((part) => {
      if (part.startsWith('```') && part.endsWith('```')) {
        const fenceHeaderMatch = part.match(/^```([a-zA-Z0-9_-]*)\s*\n([\s\S]*?)```$/);
        if (!fenceHeaderMatch) return part;
        const lang = (fenceHeaderMatch[1] || '').toLowerCase();
        const body = fenceHeaderMatch[2] || '';
        if (
          (lang === 'xml' || lang === 'html' || lang === '') &&
          /^\s*<svg\b[\s\S]*<\/svg>\s*$/i.test(body)
        ) {
          return `\`\`\`svg\n${body.trim()}\n\`\`\``;
        }
        return part;
      }

      return part.replace(/<svg\b[\s\S]*?<\/svg>/gi, (svgMatch) => {
        return `\n\n\`\`\`svg\n${svgMatch.trim()}\n\`\`\`\n\n`;
      });
    })
    .join('');
}

const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'g',
  'defs',
  'lineargradient',
  'radialgradient',
  'stop',
  'marker',
  'pattern',
  'clippath',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'path',
  'text',
  'tspan',
  'title',
  'desc',
]);

const STRIP_WITH_CONTENT_TAGS = [
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'style',
  'link',
  'meta',
  'base',
  'use',
  'image',
  'a',
  'animate',
  'animatemotion',
  'animatetransform',
  'set',
];

const ALLOWED_SVG_ATTRS = new Set([
  'id',
  'xmlns',
  'viewbox',
  'width',
  'height',
  'preserveaspectratio',
  'direction',
  'unicode-bidi',
  'transform',
  'opacity',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'marker-end',
  'marker-start',
  'marker-mid',
  'clip-path',
  'dominant-baseline',
  'alignment-baseline',
  'text-anchor',
  'font-size',
  'font-weight',
  'font-family',
  'font-style',
  'letter-spacing',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'dx',
  'dy',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'd',
  'points',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientunits',
  'gradienttransform',
  'spreadmethod',
  'markerwidth',
  'markerheight',
  'refx',
  'refy',
  'orient',
  'markerunits',
  'patternunits',
  'clippathunits',
  'aria-label',
  'role',
  'style',
]);

const ATTR_CANONICAL_CASE: Record<string, string> = {
  viewbox: 'viewBox',
  preserveaspectratio: 'preserveAspectRatio',
  gradientunits: 'gradientUnits',
  gradienttransform: 'gradientTransform',
  spreadmethod: 'spreadMethod',
  markerwidth: 'markerWidth',
  markerheight: 'markerHeight',
  refx: 'refX',
  refy: 'refY',
  markerunits: 'markerUnits',
  patternunits: 'patternUnits',
  clippathunits: 'clipPathUnits',
};

const SAFE_STYLE_PROPS = new Set([
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'opacity',
  'font-size',
  'font-weight',
  'font-family',
  'text-anchor',
  'dominant-baseline',
  'direction',
  'unicode-bidi',
]);

function sanitizeInlineStyle(rawStyle: string): string {
  if (/javascript:|vbscript:|expression\s*\(|@import|url\s*\(/i.test(rawStyle)) {
    return '';
  }
  const safeParts: string[] = [];
  for (const decl of rawStyle.split(';')) {
    const colon = decl.indexOf(':');
    if (colon <= 0) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const val = decl.slice(colon + 1).trim();
    if (!SAFE_STYLE_PROPS.has(prop)) continue;
    if (!val || /[\\<>{}]/.test(val)) continue;
    safeParts.push(`${prop}:${val}`);
  }
  return safeParts.join(';');
}

function isSafeSvgAttributeValue(attrLower: string, value: string): boolean {
  const v = value.trim();
  if (/javascript:|vbscript:|data\s*:\s*text\/html|expression\s*\(/i.test(v)) {
    return false;
  }
  if (/url\s*\(/i.test(v)) {
    // Allow only internal fragment references such as url(#arrow)
    return /^url\(\s*#[A-Za-z0-9_-]+\s*\)$/i.test(v);
  }
  if (attrLower === 'href' || attrLower === 'xlink:href') {
    return false;
  }
  return true;
}

function sanitizeAttributeList(rawAttrs: string, isRootSvg: boolean): string {
  const attrs: Array<{ name: string; value: string }> = [];
  const seen = new Set<string>();
  const attrRegex = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;

  while ((m = attrRegex.exec(rawAttrs)) !== null) {
    const rawName = m[1];
    const lower = rawName.toLowerCase();
    const rawVal = m[2] ?? m[3] ?? '';

    if (lower.startsWith('on')) continue;
    if (!ALLOWED_SVG_ATTRS.has(lower)) continue;
    if (!isSafeSvgAttributeValue(lower, rawVal)) continue;

    let cleanVal = rawVal.replace(/[\r\n\t]+/g, ' ').trim();
    if (lower === 'style') {
      cleanVal = sanitizeInlineStyle(cleanVal);
      if (!cleanVal) continue;
    }

    const canonicalName = ATTR_CANONICAL_CASE[lower] || lower;
    if (seen.has(canonicalName)) continue;
    seen.add(canonicalName);
    attrs.push({ name: canonicalName, value: cleanVal });
  }

  if (isRootSvg) {
    const map = new Map(attrs.map((a) => [a.name, a.value]));
    map.set('xmlns', 'http://www.w3.org/2000/svg');
    if (!map.has('viewBox') || !/^\s*-?\d+(?:\.\d+)?[\s,]+-?\d+(?:\.\d+)?[\s,]+\d+(?:\.\d+)?[\s,]+\d+(?:\.\d+)?\s*$/.test(map.get('viewBox') || '')) {
      map.set('viewBox', '0 0 800 450');
    }
    map.set('width', '100%');
    map.delete('height');
    if (!map.has('preserveAspectRatio')) {
      map.set('preserveAspectRatio', 'xMidYMid meet');
    }
    if (!map.has('direction')) {
      map.set('direction', 'rtl');
    }
    if (!map.has('font-family')) {
      map.set('font-family', "'Cairo', 'Tajawal', 'Segoe UI', Tahoma, Arial, sans-serif");
    }
    return Array.from(map.entries())
      .map(([k, v]) => `${k}="${v.replace(/"/g, '&quot;')}"`)
      .join(' ');
  }

  return attrs
    .map((a) => `${a.name}="${a.value.replace(/"/g, '&quot;')}"`)
    .join(' ');
}

/**
 * Strictly sanitizes AI-generated SVG markup using an element and attribute allowlist
 * so scripts, foreignObject, event handlers, and external URLs can never execute.
 */
export function sanitizeSvgMarkup(rawSvg: string): string {
  const match = (rawSvg || '').match(/<svg\b[\s\S]*<\/svg>/i);
  if (!match) return '';

  let working = match[0]
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/gi, '');

  for (const dangerousTag of STRIP_WITH_CONTENT_TAGS) {
    const paired = new RegExp(`<${dangerousTag}\\b[^>]*>[\\s\\S]*?<\\/${dangerousTag}>`, 'gi');
    const selfClosing = new RegExp(`<${dangerousTag}\\b[^>]*\\/?>`, 'gi');
    working = working.replace(paired, '').replace(selfClosing, '');
  }

  let seenRootSvg = false;
  working = working.replace(
    /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*?)(\/?)>/g,
    (_full, slash: string, rawTag: string, rawAttrs: string, selfClose: string) => {
      const lowerTag = rawTag.toLowerCase();
      if (!ALLOWED_SVG_TAGS.has(lowerTag)) {
        return '';
      }

      const canonicalTag =
        lowerTag === 'lineargradient'
          ? 'linearGradient'
          : lowerTag === 'radialgradient'
            ? 'radialGradient'
            : lowerTag === 'clippath'
              ? 'clipPath'
              : lowerTag;

      if (slash === '/') {
        return `</${canonicalTag}>`;
      }

      const isRoot = canonicalTag === 'svg' && !seenRootSvg;
      if (isRoot) seenRootSvg = true;

      const cleanAttrs = sanitizeAttributeList(rawAttrs || '', isRoot);
      const closing = selfClose === '/' ? ' /' : '';
      return cleanAttrs ? `<${canonicalTag} ${cleanAttrs}${closing}>` : `<${canonicalTag}${closing}>`;
    }
  );

  return working.trim();
}

export function parseSvgDimensions(sanitizedSvg: string): { width: number; height: number } {
  const viewBoxMatch = (sanitizedSvg || '').match(
    /viewBox\s*=\s*"\s*-?\d+(?:\.\d+)?[\s,]+-?\d+(?:\.\d+)?[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)\s*"/i
  );
  if (viewBoxMatch) {
    const w = Number.parseFloat(viewBoxMatch[1]);
    const h = Number.parseFloat(viewBoxMatch[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { width: Math.round(w), height: Math.round(h) };
    }
  }
  return { width: 800, height: 450 };
}

/**
 * Normalizes and hardens AI-generated Mermaid diagram syntax before passing it to mermaid.render():
 * - Strips script tags, javascript: URLs, and interactive click directives
 * - Wraps unquoted [label] bracket text on flowchart node IDs in double quotes so Arabic colons/parentheses parse cleanly
 * - Prepends `flowchart TD` if an edge-based diagram omitted its header
 */
export function normalizeMermaidSyntax(rawMermaid: string): string {
  let working = (rawMermaid || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/\r\n?/g, '\n')
    .trim();

  if (!working) return '';

  const lines = working
    .split('\n')
    .filter((line) => !/^\s*(?:click\b|href\b|callback\b)/i.test(line))
    .map((line) => {
      if (/^\s*(?:flowchart|graph|mindmap|timeline|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|direction|subgraph|end)\b/i.test(line)) {
        return line;
      }
      // Wrap unquoted A[Arabic text: details] as A["Arabic text: details"] while leaving A["..."], A[[...]], A[(...)], A[/.../] intact
      return line.replace(
        /([A-Za-z][A-Za-z0-9_-]*)\[([^"\[\]\n]+)\]/g,
        (full, nodeId: string, label: string) => {
          const trimmed = label.trim();
          if (
            (trimmed.startsWith('(') && trimmed.endsWith(')')) ||
            trimmed.startsWith('/') ||
            trimmed.startsWith('\\')
          ) {
            return full;
          }
          const safeLabel = trimmed.replace(/"/g, "'");
          return `${nodeId}["${safeLabel || nodeId}"]`;
        }
      );
    });

  working = lines.join('\n').trim();
  if (!working) return '';

  const firstNonCommentLine = working
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('%%'));

  if (
    firstNonCommentLine &&
    !/^(?:flowchart|graph|mindmap|timeline|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie)\b/i.test(
      firstNonCommentLine
    ) &&
    /(?:-->|---|-\.-|==>)/.test(working)
  ) {
    working = `flowchart TD\n${working}`;
  }

  return working;
}

/**
 * Applies a label cleaner (such as strict Arabic sanitization) ONLY to human-readable node/edge labels
 * inside a Mermaid diagram while keeping structural keywords (`flowchart TD`, `mindmap`, `subgraph`,
 * `end`, `root`), node IDs, and arrows intact.
 */
export function sanitizeMermaidLabels(
  rawMermaid: string,
  cleanLabelFn: (label: string) => string
): string {
  const normalized = normalizeMermaidSyntax(rawMermaid);
  if (!normalized) return '';

  const headerLine = normalized
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('%%')) || '';
  const isMindmap = /^mindmap\b/i.test(headerLine);

  const lines = normalized.split('\n');
  const cleanedLines = lines.map((rawLine) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('%%')) return '';

    // Preserve Mermaid structural header/direction/end lines verbatim
    if (
      /^(?:flowchart\s+(?:TD|TB|BT|LR|RL)|graph\s+(?:TD|TB|BT|LR|RL)|mindmap|timeline|sequenceDiagram|direction\s+(?:TD|TB|BT|LR|RL)|end)\s*$/i.test(
        trimmed
      )
    ) {
      return rawLine;
    }

    let line = rawLine.replace(/::icon\([^)]*\)/gi, '');

    // Preserve `subgraph` keyword; sanitize title if unquoted
    const subgraphPlain = line.match(/^(\s*subgraph\s+)([^"\[\]\n]+)$/i);
    if (subgraphPlain) {
      const cleanedTitle = cleanLabelFn(subgraphPlain[2].trim()) || 'مجموعة';
      return `${subgraphPlain[1]}"${cleanedTitle.replace(/"/g, "'")}"`;
    }

    // 1. Clean quoted strings "..."
    line = line.replace(/"([^"\n]+)"/g, (_m, inner: string) => {
      const cleaned = cleanLabelFn(inner).replace(/"/g, "'").trim();
      return `"${cleaned || 'عنصر'}"`;
    });

    // 2. Clean pipe edge labels |...|
    line = line.replace(/\|([^"|\n]+)\|/g, (_m, inner: string) => {
      const cleaned = cleanLabelFn(inner).trim();
      return cleaned ? `|${cleaned}|` : '';
    });

    // 3. Clean double-paren labels ((...)) such as mindmap root((...))
    line = line.replace(/\(\(([^"()\n]+)\)\)/g, (_m, inner: string) => {
      const cleaned = cleanLabelFn(inner).replace(/"/g, "'").trim();
      return `(("${cleaned || 'فكرة'}"))`;
    });

    // 4. Clean single-paren node labels attached to node IDs or mindmap root/child: id(...)
    line = line.replace(
      /(\b(?:root|[A-Za-z][A-Za-z0-9_-]*)\b|\s)\(([^"()\n]+)\)/g,
      (_m, prefix: string, inner: string) => {
        const cleaned = cleanLabelFn(inner).replace(/"/g, "'").trim();
        return `${prefix}("${cleaned || 'عنصر'}")`;
      }
    );

    // 5. Clean unquoted curly-brace decision nodes id{...}
    line = line.replace(
      /([A-Za-z][A-Za-z0-9_-]*)\{([^"{}\n]+)\}/g,
      (_m, nodeId: string, inner: string) => {
        const cleaned = cleanLabelFn(inner).replace(/"/g, "'").trim();
        return `${nodeId}{"${cleaned || 'قرار'}"}`;
      }
    );

    // 6. Clean unquoted square-bracket mindmap labels [text]
    line = line.replace(/\[([^"\[\]\n]+)\]/g, (_m, inner: string) => {
      const cleaned = cleanLabelFn(inner).replace(/"/g, "'").trim();
      return `["${cleaned || 'عنصر'}"]`;
    });

    // 7. In mindmap diagrams, handle bare indented label lines with no brackets/quotes
    if (isMindmap && !/["\[\]\(\)\{\}]/.test(line)) {
      const indentMatch = line.match(/^(\s*)(.*)$/);
      const indent = indentMatch?.[1] || '';
      const body = indentMatch?.[2] || '';
      if (body && !/^root\b/i.test(body)) {
        const cleaned = cleanLabelFn(body).trim();
        return cleaned ? `${indent}${cleaned}` : '';
      }
    }

    return line;
  });

  return cleanedLines.filter((l, idx, arr) => l !== '' || (idx > 0 && arr[idx - 1] !== '')).join('\n').trim();
}

const WEB_IMAGE_FORBIDDEN_SUBJECT_IDS = new Set<string>([
  'arabic',
  'philosophy',
  'religion',
]);

export function isWebImageForbiddenSubject(
  subjectNameAr?: string,
  subjectId?: string
): boolean {
  if (subjectId && subjectId !== 'general') {
    return WEB_IMAGE_FORBIDDEN_SUBJECT_IDS.has(subjectId);
  }
  const normalized = (subjectNameAr || '')
    .trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .toLowerCase();
  if (!normalized) return false;
  if (/^(?:ال)?دين(?:\s+(?:الاسلامي|المسيحي))?$/.test(normalized)) {
    return true;
  }
  return /(?:^|[\s،.\-_/()«»])(?:و)?(?:ال)?(?:لغه\s+عربيه|عربي|نحو|بلاغه|ادب|نصوص|فلسف|منطق|تربيه\s+(?:ال)?دينيه|دين\s+(?:الاسلامي|المسيحي)|قران|حديث|arabic|philosophy|logic|relig)/.test(
    normalized
  );
}

export function stripWebImageDirectives(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';
  return rawText
    .replace(/\[\[?\s*WEB_IMAGE\s*:[^\]\n]+\]\]?/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractReferencedSourceIdsFromMarkdown(markdown: string): string[] {
  const segments = splitMarkdownWithVisualMarkers(markdown || '');
  const ids: string[] = [];
  for (const seg of segments) {
    if (seg.type === 'source_page' && seg.citation.sourceId) {
      ids.push(seg.citation.sourceId);
    }
  }
  return ids;
}

export interface VisualDiagramNode {
  id: string;
  parentId: string | null;
  title: string;
  subtitle?: string;
  badge?: string;
}

export interface VisualDiagramData {
  title: string;
  type: 'hierarchy' | 'comparison';
  nodes: VisualDiagramNode[];
}

const KNOWN_LATEX_COMMAND_NAMES =
  'frac|dfrac|tfrac|cfrac|sqrt|times|div|cdot|theta|vartheta|pi|varpi|alpha|beta|gamma|delta|Delta|epsilon|varepsilon|zeta|eta|iota|kappa|lambda|Lambda|mu|nu|xi|Xi|rho|varrho|sigma|Sigma|tau|upsilon|phi|varphi|Phi|chi|psi|Psi|omega|Omega|text|textbf|textit|textrm|texttt|mathsf|mathrm|mathbf|mathit|mathbb|mathcal|left|right|big|Big|bigg|Bigg|angle|measuredangle|triangle|bigtriangleup|overline|underline|vec|bar|hat|tilde|dot|ddot|pm|mp|neq|ne|leq|le|geq|ge|approx|equiv|sim|cong|propto|infty|sum|prod|int|iint|oint|lim|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|deg|circ|perp|parallel|nparallel|in|notin|subset|subseteq|supset|supseteq|cup|cap|emptyset|forall|exists|nabla|partial|neg|not|rightarrow|leftarrow|leftrightarrow|Rightarrow|Leftarrow|Leftrightarrow|longrightarrow|longleftarrow|xrightarrow|to|gets|mapsto|therefore|because|binom|choose|boxed|begin|end|cases|matrix|pmatrix|bmatrix|vmatrix|aligned|langle|rangle|lceil|rceil|lfloor|rfloor|flat|frown|bullet|bot|top|tiny|real';

const KNOWN_LATEX_DOUBLE_ESCAPE_REGEX = new RegExp(
  `\\\\\\\\(?=(?:${KNOWN_LATEX_COMMAND_NAMES})(?![a-zA-Z]))`,
  'g'
);

const AMBIGUOUS_JSON_LATEX_ESCAPE_REGEX =
  /^(?:f(?:rac(?=\{|\s|\d|\b)|orall\b|lat\b|rown\b)|t(?:imes\b|heta\b|ext(?:bf|it|rm|tt|sf)?\{|an(?:h)?\b|au\b|o\b|riangle\b|op\b|iny\b|frac(?=\{|\s|\d|\b)|ilde\b|herefore\b)|b(?:eta\b|ar(?=\{|\s|\b)|egin\{|ig[glrm]*\b|oxed\{|inom\{|ullet\b|ot\b|mod\b|ecause\b|oldsymbol\{|f\b|m\b)|r(?:ho\b|ight(?:arrow|leftharpoons)?\b|angle\b|ceil\b|floor\b|eal\b|m\b)|n(?:eq\b|e(?![a-zA-Z])|u(?![a-zA-Z])|abla\b|eg\b|atural\b|orm\b|parallel\b|otin\b|ot(?=\s|\\|=)))/;

/**
 * Repairs JSON/JS escape corruption inside raw JSON string literals BEFORE calling JSON.parse
 * so single-backslash LaTeX commands like `\frac`, `\times`, `\theta`, `\sqrt`, `\beta`, `\rho`
 * never get turned into control characters (`\f` form-feed -> `rac{`) or throw SyntaxError.
 */
export function repairJsonLatexEscapes(jsonText: string): string {
  const src = jsonText || '';
  if (!src || !src.includes('\\')) {
    return src;
  }

  let out = '';
  let inString = false;
  let i = 0;

  while (i < src.length) {
    const ch = src[i];

    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      i += 1;
      continue;
    }

    // Inside a JSON string literal
    if (ch === '"') {
      inString = false;
      out += ch;
      i += 1;
      continue;
    }

    // Escape raw literal control characters inside JSON strings
    if (ch === '\n') {
      out += '\\n';
      i += 1;
      continue;
    }
    if (ch === '\r') {
      out += '\\r';
      i += 1;
      continue;
    }
    if (ch === '\t') {
      out += '\\t';
      i += 1;
      continue;
    }
    if (ch === '\f') {
      out += '\\\\f';
      i += 1;
      continue;
    }
    if (ch === '\b') {
      out += '\\\\b';
      i += 1;
      continue;
    }

    if (ch === '\\') {
      const next = src[i + 1];
      if (next === undefined) {
        out += '\\\\';
        i += 1;
        continue;
      }

      // Preserve valid already-escaped backslash pairs, quotes, slashes, and \uXXXX
      if (next === '\\' || next === '"' || next === '/') {
        out += ch + next;
        i += 2;
        continue;
      }
      if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) {
        out += src.slice(i, i + 6);
        i += 6;
        continue;
      }

      // Double-escape ambiguous JSON escapes (\f, \t, \b, \r, \n) ONLY when they start a LaTeX command
      if (next === 'f' || next === 't' || next === 'b' || next === 'r' || next === 'n') {
        const rest = src.slice(i + 1, i + 26);
        if (AMBIGUOUS_JSON_LATEX_ESCAPE_REGEX.test(rest)) {
          out += '\\\\' + next;
          i += 2;
          continue;
        }
        out += ch + next;
        i += 2;
        continue;
      }

      // Any other \x (e.g. \sqrt, \cdot, \div, \lambda, \pi, \alpha, \angle, \overline, \[, \])
      // is INVALID in JSON — double-escape it so JSON.parse keeps the exact LaTeX command!
      out += '\\\\' + next;
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Repairs common corrupted LaTeX commands produced when `\f`, `\t`, `\b`, `\r`, `\n`, or `\\`
 * are misinterpreted as control characters or stripped before rendering.
 * Runs safely without disturbing valid LaTeX or regular prose.
 */
export function repairCorruptedLatexCommands(input: string): string {
  if (!input) return '';
  let out = input;

  // 1) Restore JSON control-character corruptions (must run BEFORE \r\n -> \n normalization!)
  out = out
    .replace(/\u000c(rac(?=\{|\s|\d|\b)|orall\b|lat\b|rown\b)/g, '\\f$1')
    .replace(/\u000c/g, '')
    .replace(
      /\u0008(eta\b|ar(?=\{|\s|\b)|egin\{|ig[glrm]*\b|oxed\{|inom\{|ullet\b|ot\b|mod\b|ecause\b|oldsymbol\{|f\b|m\b)/g,
      '\\b$1'
    )
    .replace(/\u0008/g, '')
    .replace(
      /\u0009(imes\b|heta\b|ext(?:bf|it|rm|tt|sf)?\{|an(?:h)?\b|au\b|o\b|riangle\b|op\b|iny\b|frac(?=\{|\s|\d|\b)|ilde\b|herefore\b)/g,
      '\\t$1'
    )
    .replace(
      /\u000d(ho\b|ight(?:arrow|leftharpoons)?\b|angle\b|ceil\b|floor\b|eal\b|m\b)/g,
      '\\r$1'
    )
    .replace(/\r\n?/g, '\n')
    .replace(
      /([\s$({=+\-*/,])\n(eq\b|e(?![a-zA-Z])|u(?![a-zA-Z])|abla\b|eg\b|atural\b|orm\b|parallel\b|otin\b)/g,
      '$1\\n$2'
    );

  // 2) Collapse literal double-escaped LaTeX command names (e.g. `\\frac{a}{b}` -> `\frac{a}{b}`)
  //    without touching matrix/cases row breaks `\\ ` or `\\\n`.
  out = out.replace(KNOWN_LATEX_DOUBLE_ESCAPE_REGEX, '\\');

  // 3) Repair stray orphaned command stems where the leading backslash + first letter disappeared
  out = out
    .replace(/(?<![\\a-zA-Z])rac\s*\{/g, '\\frac{')
    .replace(/(?<![\\a-zA-Z])qrt\s*(\[|\{)/g, '\\sqrt$1')
    .replace(/(?<![\\a-zA-Z])ightarrow\b/g, '\\rightarrow')
    .replace(/(?<![\\a-zA-Z])eftrightarrow\b/g, '\\leftrightarrow')
    .replace(/(?<![\\a-zA-Z])eftarrow\b/g, '\\leftarrow');

  return out;
}

/**
 * Repairs orphaned stems that are only unambiguous inside math mode (like `imes` -> `\times`,
 * `ext{` -> `\text{`, `heta` -> `\theta`, `ho` -> `\rho`, `dot` -> `\cdot`).
 */
function repairMathOnlyCorruptedTokens(expr: string): string {
  return repairCorruptedLatexCommands(expr)
    .replace(/(?<![\\a-zA-Z])ext(bf|it|rm|tt|sf)?\s*\{/g, '\\text$1{')
    .replace(/(?<![\\a-zA-Z])imes(?=\s|\\|\d|\(|[A-Za-z]|$)/g, '\\times')
    .replace(/(?<![\\a-zA-Z])heta\b/g, '\\theta')
    .replace(/(?<![\\a-zA-Z])ambda\b/g, '\\lambda')
    .replace(/(?<![\\a-zA-Z])pprox\b/g, '\\approx')
    .replace(/(?<![\\a-zA-Z])angle\b/g, '\\angle')
    .replace(/(?<![\\a-zA-Z])verline\s*\{/g, '\\overline{');
}

function normalizeMathDelimiters(text: string): string {
  if (!text) return '';
  return text
    // \[ ... \] -> display math $$ ... $$
    .replace(/\\\[([\s\S]+?)\\\]/g, (_m, inner: string) => `\n$$\n${inner.trim()}\n$$\n`)
    // \( ... \) -> inline math $ ... $
    .replace(/\\\(([\s\S]+?)\\\)/g, (_m, inner: string) => `$${inner.trim()}$`);
}

/**
 * Reads a balanced `{...}` group starting at `startIdx` (pointing at `{`).
 * Returns the index immediately after the closing `}`, or -1 if unbalanced.
 */
function skipBalancedBraces(text: string, startIdx: number): number {
  if (text[startIdx] !== '{') return -1;
  let depth = 0;
  for (let i = startIdx; i < text.length; i += 1) {
    if (text[i] === '\\') {
      i += 1;
      continue;
    }
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/**
 * Wraps bare standalone LaTeX fraction/root expressions (like `\frac{AB}{AC} = \frac{BD}{DC}`
 * or `\sqrt{x^2 + y^2}`) that appear outside `$...$` delimiters so KaTeX renders them cleanly
 * instead of showing raw LaTeX text.
 */
function wrapBareLatexCommands(chunk: string): string {
  if (!chunk || !/\\(?:frac|dfrac|tfrac|sqrt)\s*(?:\[|\{)/.test(chunk)) {
    return chunk;
  }

  // Split around existing $$...$$ and $...$ tokens so we never double-wrap math
  const parts: Array<{ isMath: boolean; text: string }> = [];
  const existingMathRegex = /\$\$[\s\S]+?\$\$|\$[^\n$]+?\$/g;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = existingMathRegex.exec(chunk)) !== null) {
    if (m.index > lastIdx) {
      parts.push({ isMath: false, text: chunk.slice(lastIdx, m.index) });
    }
    parts.push({ isMath: true, text: m[0] });
    lastIdx = m.index + m[0].length;
  }
  if (lastIdx < chunk.length) {
    parts.push({ isMath: false, text: chunk.slice(lastIdx) });
  }

  const wrapPlain = (plain: string): string => {
    let result = '';
    let i = 0;
    const cmdRegex = /\\(?:frac|dfrac|tfrac|sqrt)\s*(?:\[|\{)/g;
    cmdRegex.lastIndex = 0;
    let cm: RegExpExecArray | null;

    while ((cm = cmdRegex.exec(plain)) !== null) {
      const start = cm.index;
      if (start < i) continue;

      let end = start;
      const token = cm[0];
      if (/\\sqrt/.test(token)) {
        let pos = start + token.length - 1;
        if (plain[pos] === '[') {
          const closeBracket = plain.indexOf(']', pos + 1);
          if (closeBracket === -1) continue;
          pos = closeBracket + 1;
          while (pos < plain.length && /\s/.test(plain[pos])) pos += 1;
        }
        const after = skipBalancedBraces(plain, pos);
        if (after === -1) continue;
        end = after;
      } else {
        const brace1 = start + token.length - 1;
        const after1 = skipBalancedBraces(plain, brace1);
        if (after1 === -1) continue;
        let pos2 = after1;
        while (pos2 < plain.length && /\s/.test(plain[pos2])) pos2 += 1;
        const after2 = skipBalancedBraces(plain, pos2);
        if (after2 === -1) continue;
        end = after2;
      }

      // Optionally include chained `= \frac{...}{...}` or trailing `= simpleExpr`
      let look = end;
      while (look < plain.length) {
        const chainMatch = plain
          .slice(look)
          .match(/^\s*(?:=|\\times|\\cdot|\\div|\+|-|\\leq|\\geq|\\approx|\\neq)\s*/);
        if (!chainMatch) break;
        const afterOp = look + chainMatch[0].length;
        const nextCmd = plain
          .slice(afterOp)
          .match(/^\\(?:frac|dfrac|tfrac|sqrt)\s*(?:\[|\{)/);
        if (nextCmd) {
          let p = afterOp + nextCmd[0].length - 1;
          if (/\\sqrt/.test(nextCmd[0]) && plain[p] === '[') {
            const cb = plain.indexOf(']', p + 1);
            if (cb === -1) break;
            p = cb + 1;
            while (p < plain.length && /\s/.test(plain[p])) p += 1;
          }
          const a1 = skipBalancedBraces(plain, p);
          if (a1 === -1) break;
          if (/\\sqrt/.test(nextCmd[0])) {
            end = a1;
            look = a1;
            continue;
          }
          let p2 = a1;
          while (p2 < plain.length && /\s/.test(plain[p2])) p2 += 1;
          const a2 = skipBalancedBraces(plain, p2);
          if (a2 === -1) break;
          end = a2;
          look = a2;
          continue;
        }
        const simpleTerm = plain
          .slice(afterOp)
          .match(/^(?:[A-Za-z0-9_^{}().]+(?:\\[a-zA-Z]+)?)/);
        if (simpleTerm && simpleTerm[0]) {
          end = afterOp + simpleTerm[0].length;
          look = end;
          continue;
        }
        break;
      }

      result += plain.slice(i, start);
      result += `$${plain.slice(start, end).trim()}$`;
      i = end;
      cmdRegex.lastIndex = end;
    }

    result += plain.slice(i);
    return result;
  };

  return parts.map((p) => (p.isMath ? p.text : wrapPlain(p.text))).join('');
}

/**
 * Closes a genuinely unclosed `$` delimiter on a single line (e.g. `النسبة: $\frac{AB}{AC}` ->
 * `النسبة: $\frac{AB}{AC}$`) without touching plain currency numbers like `$50`.
 */
function repairUnclosedDollarDelimiters(text: string): string {
  if (!text || !text.includes('$')) return text;

  const lines = text.split('\n');
  let insideDisplayBlock = false;

  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed === '$$') {
        insideDisplayBlock = !insideDisplayBlock;
        return line;
      }
      if (insideDisplayBlock) return line;

      // Ignore lines containing inline $$ ... $$ pairs cleanly
      const withoutDisplay = line.replace(/\$\$[^$]+?\$\$/g, (m) => ' '.repeat(m.length));
      // Find standalone single `$` positions (not `$$` and not escaped `\$`)
      const positions: number[] = [];
      for (let i = 0; i < withoutDisplay.length; i += 1) {
        if (withoutDisplay[i] === '$' && withoutDisplay[i - 1] !== '\\') {
          if (withoutDisplay[i + 1] === '$') {
            i += 1;
            continue;
          }
          positions.push(i);
        }
      }
      if (positions.length % 2 === 1) {
        const lastPos = positions[positions.length - 1];
        const tail = line.slice(lastPos + 1);
        // Skip plain currency values like `$50` or `$12.50`
        if (/^\s*\d+(?:[.,]\d+)?(?:\s|[.,؛،)!؟]|$)/.test(tail)) {
          return line;
        }
        // Only auto-close if the remainder clearly looks like math (LaTeX cmd, =, ^, _, or algebraic ops)
        if (/\\[a-zA-Z]+|[=^_*/]|(?:\d\s*[+\-])|[A-Za-z]\s*[+\-]\s*[A-Za-z0-9]/.test(tail)) {
          // Close before trailing Arabic text or punctuation if present
          const mathMatch = tail.match(/^([\s\S]*?)(\s*[\u0600-\u06FF،؛؟!.:]+[\s\S]*)?$/);
          const mathBody = (mathMatch?.[1] || tail).trimEnd();
          const afterArabic = mathMatch?.[2] || '';
          if (mathBody.trim().length > 0) {
            return `${line.slice(0, lastPos + 1)}${mathBody}$${afterArabic}`;
          }
        }
      }
      return line;
    })
    .join('\n');
}

function normalizeDiagramTextField(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return repairCorruptedLatexCommands(raw)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .trim();
}

function splitLabelIntoTitleAndSubtitle(rawLabel: string): {
  title: string;
  subtitle?: string;
} {
  const normalized = normalizeDiagramTextField(rawLabel);
  if (!normalized) return { title: '' };
  const lines = normalized.split('\n').filter(Boolean);
  const title = lines[0] || '';
  const subtitle = lines.slice(1).join('\n').trim();
  return subtitle ? { title, subtitle } : { title };
}

function tryParseDiagramJson(rawCode: string): VisualDiagramData | null {
  let candidate = (rawCode || '').trim();
  if (!candidate) return null;

  // Unwrap accidental inner markdown fence if present
  const innerFence = candidate.match(/^```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)```$/);
  if (innerFence) {
    candidate = innerFence[1].trim();
  }

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  const jsonSlice = candidate.slice(firstBrace, lastBrace + 1);
  const repairedJson = repairJsonLatexEscapes(jsonSlice);
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(repairedJson);
  } catch {
    try {
      // Remove trailing commas before } or ] as a lenient recovery
      const noTrailingCommas = repairedJson.replace(/,\s*([}\]])/g, '$1');
      parsed = JSON.parse(noTrailingCommas);
    } catch {
      try {
        parsed = JSON.parse(jsonSlice.replace(/,\s*([}\]])/g, '$1'));
      } catch {
        return null;
      }
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as {
    title?: unknown;
    type?: unknown;
    nodes?: unknown;
  };
  if (!Array.isArray(obj.nodes) || obj.nodes.length === 0) {
    return null;
  }

  const normalizedNodes: VisualDiagramNode[] = [];
  const seenIds = new Set<string>();

  obj.nodes.forEach((rawNode, index) => {
    if (!rawNode || typeof rawNode !== 'object') return;
    const rec = rawNode as {
      id?: unknown;
      parentId?: unknown;
      title?: unknown;
      subtitle?: unknown;
      badge?: unknown;
    };

    const baseId = String(rec.id ?? index + 1).trim() || String(index + 1);
    const id = seenIds.has(baseId) ? `${baseId}_${index + 1}` : baseId;
    seenIds.add(id);

    const rawParent = rec.parentId;
    const parentStr =
      rawParent === null || rawParent === undefined
        ? ''
        : String(rawParent).trim();
    const parentId =
      !parentStr || parentStr.toLowerCase() === 'null' ? null : parentStr;

    const rawTitle = normalizeDiagramTextField(rec.title);
    const rawSubtitle = normalizeDiagramTextField(rec.subtitle);
    const rawBadge = normalizeDiagramTextField(rec.badge);

    // If title had embedded newlines and no explicit subtitle, split cleanly
    const split = !rawSubtitle && rawTitle.includes('\n')
      ? splitLabelIntoTitleAndSubtitle(rawTitle)
      : { title: rawTitle || rawSubtitle || id, subtitle: rawSubtitle || undefined };

    normalizedNodes.push({
      id,
      parentId: parentId === id ? null : parentId,
      title: split.title || id,
      ...(split.subtitle ? { subtitle: split.subtitle } : {}),
      ...(rawBadge ? { badge: rawBadge } : {}),
    });
  });

  if (normalizedNodes.length === 0) {
    return null;
  }

  // Ensure parent references point to existing nodes (treat dangling parentId as root-level)
  const idSet = new Set(normalizedNodes.map((n) => n.id));
  const sanitizedNodes = normalizedNodes.map((n) => ({
    ...n,
    parentId: n.parentId && idSet.has(n.parentId) ? n.parentId : null,
  }));

  const rootNodes = sanitizedNodes.filter((n) => n.parentId === null);
  const explicitTitle = normalizeDiagramTextField(obj.title);
  const diagramTitle =
    explicitTitle ||
    (rootNodes.length === 1 ? rootNodes[0].title : '') ||
    sanitizedNodes[0]?.title ||
    'مخطط توضيحي ذكي';

  const type: 'hierarchy' | 'comparison' =
    obj.type === 'comparison' ? 'comparison' : 'hierarchy';

  return {
    title: diagramTitle,
    type,
    nodes: sanitizedNodes,
  };
}

function parseNodeToken(token: string): { id: string; rawLabel?: string } | null {
  const cleaned = (token || '').trim().replace(/^;+|;+$/g, '').trim();
  if (!cleaned) return null;

  const quotedMatch = cleaned.match(
    /^([A-Za-z][A-Za-z0-9_-]*)\s*(?:\[\[|\[\(|\[\s*\/|\[\s*\\|\[|\(\(|\(|\{)\s*"([^"]+)"\s*(?:\]\]|\)\]|\s*\/\]|\s*\\\]|\]|\)\)|\)|\})$/
  );
  if (quotedMatch) {
    return { id: quotedMatch[1], rawLabel: quotedMatch[2] };
  }

  const unquotedMatch = cleaned.match(
    /^([A-Za-z][A-Za-z0-9_-]*)\s*(?:\[\[|\[\(|\[|\(\(|\(|\{)\s*([^\[\]\(\)\{\}]+?)\s*(?:\]\]|\)\]|\]|\)\)|\)|\})$/
  );
  if (unquotedMatch) {
    return { id: unquotedMatch[1], rawLabel: unquotedMatch[2] };
  }

  const bareIdMatch = cleaned.match(/^([A-Za-z][A-Za-z0-9_-]*)$/);
  if (bareIdMatch) {
    return { id: bareIdMatch[1] };
  }

  return null;
}

function parseLegacyArrowDiagram(rawCode: string): VisualDiagramData | null {
  const normalized = normalizeMermaidSyntax(rawCode);
  if (!normalized) return null;

  const lines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('%%'));

  if (lines.length === 0) return null;

  // Handle legacy mindmap indentation trees
  if (/^mindmap\b/i.test(lines[0])) {
    const rawLines = normalized
      .split('\n')
      .filter((l) => l.trim() && !l.trim().startsWith('%%'))
      .slice(1);
    const nodes: VisualDiagramNode[] = [];
    const stack: Array<{ indent: number; id: string }> = [];

    rawLines.forEach((rawLine, idx) => {
      const indent = rawLine.match(/^(\s*)/)?.[1].length ?? 0;
      const body = rawLine
        .trim()
        .replace(/^root\s*\(\(([\s\S]+)\)\)$/i, '$1')
        .replace(/^root\s*\(([\s\S]+)\)$/i, '$1')
        .replace(/^["'\[(\{]+|["'\]\)\}]+$/g, '')
        .trim();
      if (!body) return;

      while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
        stack.pop();
      }
      const id = String(idx + 1);
      const parentId = stack.length > 0 ? stack[stack.length - 1].id : null;
      const { title, subtitle } = splitLabelIntoTitleAndSubtitle(body);
      if (!title) return;
      nodes.push({
        id,
        parentId,
        title,
        ...(subtitle ? { subtitle } : {}),
      });
      stack.push({ indent, id });
    });

    if (nodes.length === 0) return null;
    return {
      title: nodes[0].title,
      type: 'hierarchy',
      nodes,
    };
  }

  const nodeMap = new Map<string, VisualDiagramNode>();
  const nodeOrder: string[] = [];

  const upsertNode = (
    id: string,
    rawLabel?: string,
    parentId?: string | null,
    badge?: string
  ) => {
    const existing = nodeMap.get(id);
    const parsedLabel = rawLabel ? splitLabelIntoTitleAndSubtitle(rawLabel) : null;

    if (!existing) {
      const node: VisualDiagramNode = {
        id,
        parentId: parentId ?? null,
        title: parsedLabel?.title || id,
        ...(parsedLabel?.subtitle ? { subtitle: parsedLabel.subtitle } : {}),
        ...(badge ? { badge } : {}),
      };
      nodeMap.set(id, node);
      nodeOrder.push(id);
      return;
    }

    if (
      parsedLabel?.title &&
      (existing.title === existing.id ||
        parsedLabel.title.length >= existing.title.length)
    ) {
      existing.title = parsedLabel.title;
      if (parsedLabel.subtitle) {
        existing.subtitle = parsedLabel.subtitle;
      }
    }
    if (parentId && !existing.parentId && parentId !== id) {
      existing.parentId = parentId;
    }
    if (badge && !existing.badge) {
      existing.badge = badge;
    }
  };

  // Pass 1: Extract every node definition globally (supports multiline labels & any brackets)
  const quotedBracketRegex =
    /\b([A-Za-z0-9_-]+)\s*(?:\[\[|\[\(|\[\s*\/|\[\s*\\|\[|\(\(|\(|\{)\s*"([^"]+)"\s*(?:\]\]|\)\]|\s*\/\]|\s*\\\]|\]|\)\)|\)|\})/g;
  let qm: RegExpExecArray | null;
  while ((qm = quotedBracketRegex.exec(normalized)) !== null) {
    upsertNode(qm[1], qm[2]);
  }

  const unquotedBracketRegex =
    /\b([A-Za-z0-9_-]+)\s*(?:\[\[|\[\(|\[|\(\(|\(|\{)\s*([^"\]\)\}\n]+?)\s*(?:\]\]|\)\]|\]|\)\)|\)|\})/g;
  let um: RegExpExecArray | null;
  while ((um = unquotedBracketRegex.exec(normalized)) !== null) {
    if (!nodeMap.has(um[1])) {
      upsertNode(um[1], um[2]);
    }
  }

  // Strip node shape payloads on non-directive lines so edges reduce cleanly to `A --> B`
  const edgeScanBody = normalized
    .split('\n')
    .filter(
      (l) =>
        !/^\s*(?:%%|flowchart\b|graph\b|direction\b|subgraph\b|end\b|classDef\b|class\b|style\b|linkStyle\b)/i.test(
          l
        )
    )
    .join('\n')
    .replace(quotedBracketRegex, '$1')
    .replace(unquotedBracketRegex, '$1');

  // Pass 2: Extract every edge `A --> B`, `A -->|label| B`, `A -- label --> B`, `A ==> B`, `A --- B`
  const edgeRegex =
    /\b([A-Za-z0-9_-]+)\s*(?:--+>\s*(?:\|([^|\n]+)\|)?|==+>\s*(?:\|([^|\n]+)\|)?|-\.+->\s*(?:\|([^|\n]+)\|)?|--\s+([^-\n]+?)\s+-->|---)\s*([A-Za-z0-9_-]+)\b/g;
  let em: RegExpExecArray | null;
  while ((em = edgeRegex.exec(edgeScanBody)) !== null) {
    const srcId = em[1];
    const targetId = em[6];
    const edgeLabel = normalizeDiagramTextField(
      em[2] || em[3] || em[4] || em[5] || ''
    );
    upsertNode(srcId);
    upsertNode(
      targetId,
      undefined,
      srcId !== targetId ? srcId : null,
      edgeLabel || undefined
    );
  }

  // Pass 3: Fallback line-by-line parse for complex chained expressions
  if (nodeOrder.length === 0) {
    for (const line of lines) {
      if (
        /^(?:flowchart|graph|direction|subgraph|end|classDef|class\b|style\b|linkStyle)\b/i.test(
          line
        )
      ) {
        continue;
      }
      const standalone = parseNodeToken(line);
      if (standalone && standalone.rawLabel) {
        upsertNode(standalone.id, standalone.rawLabel);
      }
    }
  }

  // Pass 4: Fallback for any non-empty legacy/prose diagram block so raw syntax is never shown
  if (nodeOrder.length === 0) {
    const cleanLines = lines
      .filter(
        (l) =>
          !/^(?:flowchart\b|graph\b|mindmap\b|timeline\b|direction\b|subgraph\b|end\b|classDef\b|style\b|linkStyle\b|```)/i.test(
            l
          )
      )
      .map((l) =>
        l
          .replace(/^[-*•\d.)]+\s*/, '')
          .replace(/^["'\[\(\{]+|["'\]\)\}]+$/g, '')
          .trim()
      )
      .filter(Boolean);

    if (cleanLines.length === 0) return null;

    cleanLines.forEach((lineText, idx) => {
      const { title, subtitle } = splitLabelIntoTitleAndSubtitle(lineText);
      const id = String(idx + 1);
      upsertNode(id, title ? (subtitle ? `${title}\n${subtitle}` : title) : lineText, idx === 0 ? null : '1');
    });
  }

  if (nodeOrder.length === 0) return null;

  const nodes = nodeOrder.map((id) => nodeMap.get(id)!);
  const roots = nodes.filter((n) => n.parentId === null);
  const diagramTitle =
    roots.length === 1 ? roots[0].title : nodes[0]?.title || 'مخطط توضيحي ذكي';

  return {
    title: diagramTitle,
    type: 'hierarchy',
    nodes,
  };
}

/**
 * Universal Diagram Parser: supports structured ```diagram JSON blocks AND legacy
 * ```mermaid / flowchart TD / arrow syntax (`A["..."] --> B["..."]`).
 */
export function parseDiagramBlock(code: string): VisualDiagramData | null {
  const fromJson = tryParseDiagramJson(code);
  if (fromJson) return fromJson;
  return parseLegacyArrowDiagram(code);
}

export const parseVisualDiagramSpec = parseDiagramBlock;

/**
 * Cleans all human-readable Arabic fields inside a structured diagram while keeping
 * JSON keys and structural hierarchy intact.
 */
export function sanitizeDiagramJsonStrictArabic(
  rawDiagramBody: string,
  cleanTextFn: (input: string) => string
): string {
  const parsed = parseDiagramBlock(rawDiagramBody);
  if (!parsed) return '';

  const cleanPreservingLines = (text: string | undefined): string => {
    if (!text) return '';
    return text
      .split('\n')
      .map((line) => cleanTextFn(line).trim())
      .filter(Boolean)
      .join('\n')
      .trim();
  };

  const cleanedTitle = cleanPreservingLines(parsed.title) || 'مخطط توضيحي ذكي';
  const cleanedNodes: VisualDiagramNode[] = parsed.nodes.map((node) => {
    const cleanNodeTitle = cleanPreservingLines(node.title) || 'عنصر';
    const cleanSubtitle = cleanPreservingLines(node.subtitle);
    const cleanBadge = cleanPreservingLines(node.badge);
    return {
      id: node.id,
      parentId: node.parentId,
      title: cleanNodeTitle,
      ...(cleanSubtitle ? { subtitle: cleanSubtitle } : {}),
      ...(cleanBadge ? { badge: cleanBadge } : {}),
    };
  });

  const output: VisualDiagramData = {
    title: cleanedTitle,
    type: parsed.type,
    nodes: cleanedNodes,
  };

  return JSON.stringify(output, null, 2);
}

/**
 * Sanitizes a single inner LaTeX math expression so OCR-corrupted equality signs (`=`) and
 * mathematical operators (`+`, `-`, `\times`, `\div`, `\rightarrow`) are restored cleanly.
 */
function sanitizeInnerLatexExpression(expr: string): string {
  let out = repairMathOnlyCorruptedTokens(expr || '')
    // Fullwidth / OCR-variant equals signs -> canonical ASCII `=`
    .replace(/[＝﹦═]/g, '=')
    // Unicode math operators -> clean LaTeX/ASCII operators
    .replace(/[×✕✖]/g, ' \\times ')
    .replace(/÷/g, ' \\div ')
    .replace(/[→⟶⇒]/g, ' \\rightarrow ')
    .replace(/−/g, '-')
    // Ensure commands followed immediately by digits don't get mangled
    .replace(/\\(times|div|pm|cdot)(\d)/g, '\\$1 $2');

  // Repair OCR-corrupted `=` turned into an em-dash (`—`), en-dash (`–`), hyphen (`-`), or colon (`:`)
  // in a formula assignment where NO `=` exists yet — while strictly preserving genuine subtractions like `x - y` or `T_2 - T_1`!
  if (!out.includes('=')) {
    const emDashEq = out.match(
      /^(\s*(?:\\[a-zA-Z]+|[A-Za-z][A-Za-z0-9_^{}]*(?:\s*\([^)]+\))?)\s*)[—–](\s*(?:\\frac|\\sqrt|\d|[A-Za-z(])[\s\S]*)$/
    );
    if (emDashEq) {
      out = `${emDashEq[1].trimEnd()} = ${emDashEq[2].trimStart()}`;
    } else {
      // OCR frequently misreads `=` as `-` in equations such as `V - f \cdot \lambda`,
      // `t_F - (1.8 \times t_C) + 32`, `P - \frac{F}{A}`, or `T_K - t_C + 273`.
      // Only convert `-` -> `=` when LHS is a single variable/symbol and RHS is clearly a multi-term formula
      // (contains `\times`, `\cdot`, `\frac`, `\sqrt`, `\div`, parenthesized product, `+`, or implicit product like `f \lambda`).
      const hyphenFormulaEq = out.match(
        /^(\s*(?:\\[a-zA-Z]+|[A-Za-z](?:_\{?[A-Za-z0-9]+\}?)?)\s*)-(\s*[\s\S]+)$/
      );
      if (hyphenFormulaEq) {
        const lhs = hyphenFormulaEq[1].trim();
        const rhs = hyphenFormulaEq[2].trim();
        const rhsLooksLikeFormula =
          /(?:\\times|\\cdot|\\frac|\\sqrt|\\div|\\lambda|\\rho|\\pi|\([^)]*(?:\\times|\\cdot|\*|\/)[^)]*\)|[A-Za-z0-9_}]\s*\+\s*[A-Za-z0-9_\\(])/.test(
            rhs
          );
        // Never convert genuine difference formulas like `T_2 - T_1`, `x - y`, `a - b + c` where LHS has numeric subscript like `_1`/`_2`
        const lhsHasNumericDifferenceSubscript = /_\{?[120]\}?$/.test(lhs);
        if (rhsLooksLikeFormula && !lhsHasNumericDifferenceSubscript) {
          out = `${lhs} = ${rhs}`;
        }
      }
    }

    if (!out.includes('=')) {
      const colonFormulaEq = out.match(
        /^(\s*(?:\\[a-zA-Z]+|[A-Za-z][A-Za-z0-9_^{}]*)\s*):(\s*(?:\\frac|\\sqrt|[^:\n]*(?:\\times|\\div|\\cdot|\/|\^))[\s\S]*)$/
      );
      if (colonFormulaEq) {
        out = `${colonFormulaEq[1].trimEnd()} = ${colonFormulaEq[2].trimStart()}`;
      }
    }
  }

  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

/**
 * Sanitizes `$ ... $`, `$$ ... $$`, `\[ ... \]`, and `\( ... \)` LaTeX expressions across markdown
 * (outside fenced code blocks) so corrupted escapes (`\f`->`rac{`, `\\frac`), unclosed `$` delimiters,
 * equality signs (`=`), and operators (`+`, `-`, `\times`, `\div`, `\rightarrow`) are always clean.
 */
export function sanitizeLatexEquations(markdown: string): string {
  const text = markdown || '';
  if (!text) return text;

  const codeRanges = findCodeFenceRanges(text);

  const sanitizeProseChunk = (rawChunk: string): string => {
    if (!rawChunk) return rawChunk;
    // 1) Repair control-char / stripped LaTeX corruptions & normalize \[...\] / \(...\)
    let prepared = normalizeMathDelimiters(repairCorruptedLatexCommands(rawChunk));
    // 2) Wrap bare `\frac{...}{...}` / `\sqrt{...}` expressions missing `$` delimiters
    prepared = wrapBareLatexCommands(prepared);
    // 3) Repair genuinely unclosed single-line `$` delimiters
    prepared = repairUnclosedDollarDelimiters(prepared);

    if (!prepared.includes('$')) return prepared;

    // 4) Match $$...$$ (multiline) OR $...$ (single-line) and sanitize inner LaTeX expressions
    const mathRegex = /\$\$([\s\S]+?)\$\$|\$([^\n$]+?)\$/g;
    let result = '';
    let cursor = 0;
    let m: RegExpExecArray | null;

    while ((m = mathRegex.exec(prepared)) !== null) {
      result += prepared.slice(cursor, m.index);
      if (typeof m[1] === 'string') {
        const inner = sanitizeInnerLatexExpression(m[1]);
        result += `$$\n${inner}\n$$`;
      } else if (typeof m[2] === 'string') {
        const rawInline = m[2];
        // Skip plain currency numbers like `$50`
        if (/^\d+(?:[.,]\d+)?\s*$/.test(rawInline.trim())) {
          result += m[0];
        } else {
          const inner = sanitizeInnerLatexExpression(rawInline);
          result += `$${inner}$`;
        }
      } else {
        result += m[0];
      }
      cursor = m.index + m[0].length;
    }

    result += prepared.slice(cursor);
    return result;
  };

  if (codeRanges.length === 0) {
    return sanitizeProseChunk(text);
  }

  let output = '';
  let cursor = 0;
  for (const range of codeRanges) {
    if (range.start > cursor) {
      output += sanitizeProseChunk(text.slice(cursor, range.start));
    }
    output += text.slice(range.start, range.end);
    cursor = range.end;
  }
  if (cursor < text.length) {
    output += sanitizeProseChunk(text.slice(cursor));
  }
  return output;
}

export interface DiagramTextSegment {
  type: 'text' | 'math';
  content: string;
  displayMode?: boolean;
}

/**
 * Sanitizes text inside a "مخطط توضيحي ذكي" card so corrupted escapes, raw `\[...\]`/`\(...\)`,
 * unclosed `$`, and bare `\frac`/`\sqrt` commands are ready for clean KaTeX rendering.
 */
export function sanitizeDiagramMathText(text: string): string {
  if (!text) return '';
  let prepared = normalizeMathDelimiters(repairCorruptedLatexCommands(text));
  prepared = wrapBareLatexCommands(prepared);
  prepared = repairUnclosedDollarDelimiters(prepared);
  return prepared;
}

/**
 * Splits a diagram card string into plain text and math segments (`$...$` / `$$...$$`)
 * so DiagramMathText can render formulas with KaTeX instead of showing raw `$` strings.
 */
export function splitDiagramTextWithMath(text: string): DiagramTextSegment[] {
  const raw = text || '';
  if (!raw) return [];

  const prepared = sanitizeDiagramMathText(raw);
  if (!prepared.includes('$')) {
    return [{ type: 'text', content: prepared }];
  }

  const segments: DiagramTextSegment[] = [];
  const mathRegex = /\$\$([\s\S]+?)\$\$|\$([^\n$]+?)\$/g;
  let cursor = 0;
  let m: RegExpExecArray | null;

  while ((m = mathRegex.exec(prepared)) !== null) {
    if (m.index > cursor) {
      segments.push({ type: 'text', content: prepared.slice(cursor, m.index) });
    }
    if (typeof m[1] === 'string') {
      const inner = sanitizeInnerLatexExpression(m[1]);
      if (inner) {
        segments.push({ type: 'math', content: inner, displayMode: true });
      }
    } else if (typeof m[2] === 'string') {
      const rawInline = m[2];
      // Preserve plain currency like `$50`
      if (/^\d+(?:[.,]\d+)?\s*$/.test(rawInline.trim())) {
        segments.push({ type: 'text', content: m[0] });
      } else {
        const inner = sanitizeInnerLatexExpression(rawInline);
        if (inner) {
          segments.push({ type: 'math', content: inner, displayMode: false });
        }
      }
    }
    cursor = m.index + m[0].length;
  }

  if (cursor < prepared.length) {
    segments.push({ type: 'text', content: prepared.slice(cursor) });
  }

  return segments.length > 0 ? segments : [{ type: 'text', content: prepared }];
}

/**
 * Cleans raw internal source tags (e.g. `[مصدر كتاب مصور OCR: ...]`, `[... OCR مصدر كتاب مصور]`,
 * `[مصدر فيديو يوتيوب: ...]`, `[مصدر ملف/ملخص: ...]`) and stray YouTube video IDs (`zaqwp-8MPk` / `watch?v=...`)
 * if a model accidentally leaks them inline into student-facing prose, while preserving all valid
 * `[[SOURCE_PAGE:...]]`, `[PAGE_IMAGE:...]`, `[[WEB_IMAGE:...]]`, fenced code blocks, and LaTeX equations.
 */
export function cleanLeakedInlineSourceTags(markdown: string): string {
  const text = markdown || '';
  if (!text) return '';

  const codeRanges = findCodeFenceRanges(text);

  const cleanProseChunk = (chunk: string): string => {
    let out = chunk;

    // 1) Remove leaked raw bracketed internal tags like `[مصدر كتاب مصور OCR: ...]` or `[... OCR مصدر كتاب مصور]`
    //    or `[مصدر فيديو يوتيوب: ...]` or `[مصدر ملف/ملخص: ...]` (strictly excluding [[SOURCE_PAGE]] / [PAGE_IMAGE] / [[WEB_IMAGE]])
    out = out.replace(
      /\[(?![\[\s]*(?:SOURCE_PAGE|PAGE_IMAGE|WEB_IMAGE)\s*:)[^\]\n]{0,220}(?:مصدر\s+كتاب\s+مصور|مصدر\s+فيديو\s+يوتيوب|مصدر\s+ملف\s*\/\s*ملخص|الرابط\s*\/\s*المعرف)[^\]\n]{0,220}\]/gi,
      ''
    );

    // 2) Remove leaked pipe/parenthetical YouTube ID metadata (`| الرابط/المعرف: zaqwp-8MPk`, `(المعرف: zaqwp-8MPk)`)
    out = out.replace(
      /\s*\|?\s*(?:الرابط\s*\/\s*المعرف|معرف\s+الفيديو|المعرف)\s*[:：]\s*(?:https?:\/\/\S+|[A-Za-z0-9_-]{8,20})/gi,
      ''
    );

    // 3) Remove raw YouTube watch/short URLs dumped inline inside prose (outside markdown links)
    out = out.replace(
      /\s*\(?\s*https?:\/\/(?:www\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)[A-Za-z0-9_-]{6,}(?:[^\s)\]]*)\s*\)?/gi,
      ''
    );

    // 4) Remove parenthetical or bracketed bare YouTube video IDs like `(zaqwp-8MPk)` or `[zaqwp-8MPk]`
    //    (requires 10–12 chars containing letters AND at least one digit or hyphen/underscore, so normal English words like `(temperature)` are never touched)
    out = out.replace(
      /\s*[\(\[]\s*(?=[A-Za-z0-9_-]{10,12}\s*[\)\]])(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*(?:[0-9]|[-_]))[A-Za-z0-9_-]{10,12}\s*[\)\]]/g,
      ''
    );

    // 5) Clean up leftover empty brackets/parentheses and double inline spaces while keeping newlines intact
    out = out
      .replace(/\(\s*[-–—|،,:]*\s*\)/g, '')
      .replace(/\[\s*[-–—|،,:]*\s*\]/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/[ \t]+([،؛:.؟!])/g, '$1')
      .replace(/[ \t]+\n/g, '\n');

    return out;
  };

  if (codeRanges.length === 0) {
    return cleanProseChunk(text).replace(/\n{3,}/g, '\n\n').trim();
  }

  let result = '';
  let cursor = 0;
  for (const range of codeRanges) {
    if (range.start > cursor) {
      result += cleanProseChunk(text.slice(cursor, range.start));
    }
    result += text.slice(range.start, range.end);
    cursor = range.end;
  }
  if (cursor < text.length) {
    result += cleanProseChunk(text.slice(cursor));
  }

  return result.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Strips leaked prompt meta-instructions and formatting notes (such as
 * "يعني باختصار شديد وبصيغة رياضية دقيقة باستخدام معادلات LaTeX:") from student-facing
 * explanations outside fenced code blocks while leaving actual math and content untouched.
 */
export function cleanLeakedPromptInstructions(markdown: string): string {
  const text = markdown || '';
  if (!text) return '';

  const codeRanges = findCodeFenceRanges(text);

  const cleanChunk = (chunk: string): string => {
    let out = chunk;

    // 1) Arabic leaked formatting/meta instructions (often echoed verbatim from system rules)
    out = out.replace(
      /[ \t]*(?:يعني\s+)?باختصار\s+شديد\s+وبصيغة\s+رياضية\s+دقيقة\s+باستخدام\s+معادلات\s+LaTeX\s*[:：]?/gi,
      ''
    );
    out = out.replace(
      /[ \t]*بصيغة\s+رياضية\s+دقيقة\s+باستخدام\s+معادلات\s+LaTeX\s*[:：]?/gi,
      ''
    );
    out = out.replace(
      /[ \t]*\(?\s*باستخدام\s+معادلات\s+LaTeX(?:\s+(?:السليمة|الدقيقة|الواضحة|الصحيحة))?\s*\)?\s*[:：]?/gi,
      ''
    );
    out = out.replace(
      /^[ \t]*(?:ملاحظة\s+للمنصة|تعليمات\s+النظام|وفقاً\s+للتعليمات|حسب\s+تعليمات\s+البرومبت)\s*[:：][^\n]*$/gim,
      ''
    );
    out = out.replace(
      /^[ \t]*ممنوع\s+التلخيص\s+السطحي[^\n]*$/gim,
      ''
    );

    // 2) English leaked formatting/meta instructions
    out = out.replace(
      /[ \t]*(?:Note:\s*)?(?:in\s+short\s+and\s+)?(?:in\s+)?(?:an?\s+)?(?:exact|accurate|proper|clean)\s+math(?:ematical)?\s+format\s+using\s+LaTeX(?:\s+equations?|\s+notation)?\s*[:：]?/gi,
      ''
    );
    out = out.replace(
      /^[ \t]*RESPONSE\s+LANGUAGE\s*:\s*NATURAL\s+ENGLISH[^\n]*$/gim,
      ''
    );

    // 3) Clean leftover empty punctuation/parentheses and extra inline spaces
    out = out
      .replace(/\(\s*[-–—|،,:]*\s*\)/g, '')
      .replace(/^[ \t]*[:：][ \t]*$/gm, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/[ \t]+([،؛:.؟!])/g, '$1')
      .replace(/[ \t]+\n/g, '\n');

    return out;
  };

  if (codeRanges.length === 0) {
    return cleanChunk(text).replace(/\n{3,}/g, '\n\n').trim();
  }

  let result = '';
  let cursor = 0;
  for (const range of codeRanges) {
    if (range.start > cursor) {
      result += cleanChunk(text.slice(cursor, range.start));
    }
    result += text.slice(range.start, range.end);
    cursor = range.end;
  }
  if (cursor < text.length) {
    result += cleanChunk(text.slice(cursor));
  }

  return result.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Separates Arabic tatweel prefixes glued directly onto English technical terms
 * (e.g., "الـexterior angle bisector" -> "الـ exterior angle bisector",
 * "والـratio" -> "والـ ratio") outside fenced code blocks and inline code spans.
 */
export function separateGluedArabicPrefixFromLatin(markdown: string): string {
  const text = markdown || '';
  if (!text) return '';

  const fixChunk = (chunk: string): string =>
    chunk.replace(
      /(^|[\s([«"'\u2018\u201C:،؛])((?:[وفبكل]?الـ|[وفبكل]?للـ))([A-Za-z])/g,
      '$1$2 $3'
    );

  const codeRanges = findCodeFenceRanges(text);
  const processOutsideInlineCode = (segment: string): string =>
    segment
      .split(/(`[^`\n]*`)/g)
      .map((part) => (part.startsWith('`') && part.endsWith('`') ? part : fixChunk(part)))
      .join('');

  if (codeRanges.length === 0) {
    return processOutsideInlineCode(text);
  }

  let result = '';
  let cursor = 0;
  for (const range of codeRanges) {
    if (range.start > cursor) {
      result += processOutsideInlineCode(text.slice(cursor, range.start));
    }
    result += text.slice(range.start, range.end);
    cursor = range.end;
  }
  if (cursor < text.length) {
    result += processOutsideInlineCode(text.slice(cursor));
  }
  return result;
}

export interface PreparedMermaidResult {
  code: string;
  isValidStructure: boolean;
  nodeCount: number;
  edgeCount: number;
  hasForbiddenNonLatin: boolean;
}

const NON_LATIN_SCRIPT_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\u4E00-\u9FFF\u0400-\u04FF]/;

function sanitizeMermaidEnglishLabel(rawLabel: string): string {
  return (rawLabel || '')
    .replace(/<br\s*\/?>/gi, ' / ')
    .replace(/["`]/g, "'")
    .replace(/[\[\]{}()<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Prepares and validates Mermaid diagram code enforcing:
 * 1) English/Latin labels ONLY wrapped cleanly in double quotes (`NodeA["Concept A"] --> NodeB["Concept B"]`),
 * 2) Rejects Arabic/non-Latin labels inside Mermaid blocks,
 * 3) Rejects broken single-node boxes (requires at least 2 distinct nodes and 1 edge).
 */
export function prepareStrictEnglishMermaidCode(rawMermaid: string): PreparedMermaidResult {
  const cleanedRaw = (rawMermaid || '')
    .replace(/^```(?:mermaid)?\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
    .replace(/\r\n/g, '\n')
    .trim();

  if (!cleanedRaw) {
    return {
      code: '',
      isValidStructure: false,
      nodeCount: 0,
      edgeCount: 0,
      hasForbiddenNonLatin: false,
    };
  }

  // Reject any Arabic/non-Latin characters inside Mermaid blocks so garbled/RTL Mermaid boxes never appear
  if (NON_LATIN_SCRIPT_REGEX.test(cleanedRaw)) {
    return {
      code: '',
      isValidStructure: false,
      nodeCount: 0,
      edgeCount: 0,
      hasForbiddenNonLatin: true,
    };
  }

  const rawLines = cleanedRaw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawLines.length === 0) {
    return {
      code: '',
      isValidStructure: false,
      nodeCount: 0,
      edgeCount: 0,
      hasForbiddenNonLatin: false,
    };
  }

  const hasDirectiveHeader =
    /^(?:flowchart|graph)\s+(?:TD|TB|BT|LR|RL)\b|^(?:sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|mindmap|timeline)\b/i.test(
      rawLines[0]
    );

  const normalizedLines: string[] = [];
  if (!hasDirectiveHeader) {
    normalizedLines.push('flowchart TD');
  }

  const nodeIds = new Set<string>();
  let edgeCount = 0;

  const normalizeNodeToken = (token: string): string => {
    const trimmed = token.trim();
    const idAndLabel = trimmed.match(/^([A-Za-z][A-Za-z0-9_-]*)\s*(\[|\(\(|\(|\{\{|\{)([\s\S]*?)(\]|\)\)|\)|\}\}|\})$/);
    if (idAndLabel) {
      const id = idAndLabel[1];
      const open = idAndLabel[2];
      const innerRaw = idAndLabel[3].trim().replace(/^"(.*)"$/, '$1');
      const close = idAndLabel[4];
      const safeLabel = sanitizeMermaidEnglishLabel(innerRaw);
      if (!safeLabel || !/[A-Za-z0-9]/.test(safeLabel)) {
        return id;
      }
      nodeIds.add(id);
      return `${id}${open}"${safeLabel}"${close}`;
    }
    const bareId = trimmed.match(/^([A-Za-z][A-Za-z0-9_-]*)$/);
    if (bareId) {
      nodeIds.add(bareId[1]);
      return bareId[1];
    }
    return trimmed;
  };

  for (const line of rawLines) {
    if (
      /^(?:flowchart|graph)\s+(?:TD|TB|BT|LR|RL)\b/i.test(line) ||
      /^(?:sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|mindmap|timeline|direction\b|subgraph\b|end$|classDef\b|class\b|style\b|linkStyle\b)/i.test(
        line
      )
    ) {
      normalizedLines.push(line);
      continue;
    }

    // Parse edge statements: NodeA["A"] --> NodeB["B"] or NodeA["A"] -->|label| NodeB["B"]
    const edgeMatch = line.match(
      /^(.+?)\s*(--+>|==+>|-\.+->|---+)(?:\s*\|([^|\n]+)\|)?\s*(.+)$/
    );
    if (edgeMatch) {
      const left = normalizeNodeToken(edgeMatch[1]);
      const arrow = edgeMatch[2];
      const edgeLabel = edgeMatch[3] ? sanitizeMermaidEnglishLabel(edgeMatch[3]) : '';
      const right = normalizeNodeToken(edgeMatch[4]);
      edgeCount += 1;
      normalizedLines.push(
        edgeLabel ? `${left} ${arrow}|"${edgeLabel}"| ${right}` : `${left} ${arrow} ${right}`
      );
      continue;
    }

    // Standalone node declaration
    const standalone = normalizeNodeToken(line);
    normalizedLines.push(standalone);
  }

  const finalCode = normalizedLines.join('\n').trim();
  const isFlowchartOrGraph = /^(?:flowchart|graph)\s+/i.test(normalizedLines[0] || '');
  const isValidStructure = isFlowchartOrGraph
    ? nodeIds.size >= 2 && edgeCount >= 1
    : normalizedLines.length >= 3;

  return {
    code: finalCode,
    isValidStructure,
    nodeCount: nodeIds.size,
    edgeCount,
    hasForbiddenNonLatin: false,
  };
}

const PURE_ARABIC_MATH_OPERATOR_RE =
  /[=^_<>+\/*÷×±%\\]|(?:\d\s*[-–]\s*\d)/;

/**
 * Unwraps pure Arabic phrases accidentally placed inside `$...$` / `$$...$$` math delimiters
 * (where KaTeX strips all inter-word spaces, turning "الممنوح الطالبُ جائزةً" into "الممنوحالطالبُجائزةً")
 * and normalizes non-breaking/zero-width space glitches between Arabic words while leaving
 * genuine mathematical equations, code fences, and inline code spans untouched.
 */
export function preserveArabicExampleSpacing(markdown: string): string {
  const text = markdown || '';
  if (!text) return '';

  const maybeUnwrapArabicMath = (full: string, inner: string): string => {
    const trimmed = inner.trim();
    if (!trimmed) return full;

    // Strip a single outer \text{...} wrapper if the entire expression is plain Arabic text
    const outerTextMatch = trimmed.match(/^\\text(?:bf|it|rm)?\s*\{([^{}]+)\}$/);
    const candidate = outerTextMatch ? outerTextMatch[1].trim() : trimmed;

    // Must contain real Arabic letters and zero Latin letters or math operators/commands
    if (!/[\u0621-\u064A]/.test(candidate)) return full;
    if (/[A-Za-z]/.test(candidate)) return full;
    if (PURE_ARABIC_MATH_OPERATOR_RE.test(candidate)) return full;

    return candidate;
  };

  const fixChunk = (chunk: string): string =>
    chunk
      // Normalize non-breaking / narrow / thin spaces into standard spaces
      .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
      // Turn invisible zero-width breaks placed between Arabic chars into a real space so words never glue
      .replace(
        /([\u0600-\u06FF])[\u200B\u2060\uFEFF]+([\u0600-\u06FF])/g,
        '$1 $2'
      )
      // Unwrap display math $$...$$ that contains only pure Arabic text
      .replace(/\$\$([\s\S]+?)\$\$/g, (full, inner: string) =>
        maybeUnwrapArabicMath(full, inner)
      )
      // Unwrap inline math $...$ that contains only pure Arabic text
      .replace(/(?<!\$)\$(?!\$)([^\n$]+?)(?<!\$)\$(?!\$)/g, (full, inner: string) =>
        maybeUnwrapArabicMath(full, inner)
      );

  const codeRanges = findCodeFenceRanges(text);
  const processOutsideInlineCode = (segment: string): string =>
    segment
      .split(/(`[^`\n]*`)/g)
      .map((part) => (part.startsWith('`') && part.endsWith('`') ? part : fixChunk(part)))
      .join('');

  if (codeRanges.length === 0) {
    return processOutsideInlineCode(text);
  }

  let result = '';
  let cursor = 0;
  for (const range of codeRanges) {
    if (range.start > cursor) {
      result += processOutsideInlineCode(text.slice(cursor, range.start));
    }
    result += text.slice(range.start, range.end);
    cursor = range.end;
  }
  if (cursor < text.length) {
    result += processOutsideInlineCode(text.slice(cursor));
  }
  return result;
}

const HALLUCINATED_MATH_CAPTION_RE =
  /معادل(?:ة|ات)\s+رياضي(?:ة|ه)|توزيع(?:ات)?\s+احتمالي(?:ة|ه)|متغير\s+عشوائي|احتمال(?:ات)?\s+شرطي(?:ة|ه)|جبر\s+خطي|تفاضل\s+وتكامل|دال(?:ة|ه)\s+تربيعي(?:ة|ه)|مصفوفات\s+رياضي(?:ة|ه)|قوانين\s+ال(?:إ|ا)حصاء|math(?:ematical)?\s+equations?|probability\s+distributions?|random\s+variables?|quadratic\s+equations?|linear\s+algebra|calculus/i;

const REAL_PAGE_MATH_EVIDENCE_RE =
  /[=÷×]|\\(?:frac|sqrt|sum|int|sigma|mu)\b|توزيع\s+احتمال|متغير\s+عشوائ|احتمال\s+شرط|معادل[ةه]|دال[ةه]\s+تربيع|تفاضل|تكامل|مصفوف/;

const HUMANITIES_CAPTION_SUBJECT_IDS = new Set([
  'arabic',
  'philosophy',
  'history',
  'religion',
]);

/**
 * Prevents source page cards on humanities/strict-Arabic subjects (e.g. philosophy/logic)
 * from showing hallucinated captions claiming the page contains math equations or
 * probability distributions when the actual page text contains no real math evidence.
 */
export function sanitizeHallucinatedPageCaption(
  caption: string,
  options: {
    strictArabic?: boolean;
    subjectId?: string;
    actualPageText?: string;
    pageNumber: number;
  }
): string {
  const cleanCaption = (caption || '').trim();
  const fallbackLabel = `محتوى صفحة ${options.pageNumber} من المصدر`;
  if (!cleanCaption) return fallbackLabel;

  const isHumanities =
    Boolean(options.strictArabic) ||
    (options.subjectId ? HUMANITIES_CAPTION_SUBJECT_IDS.has(options.subjectId) : false);

  if (!isHumanities) return cleanCaption;
  if (!HALLUCINATED_MATH_CAPTION_RE.test(cleanCaption)) return cleanCaption;

  const rawPage = (options.actualPageText || '')
    .replace(/---+\s*\[?صفحة\s*\d+\]?\s*---+/g, ' ')
    .replace(/\[مصدر\s+[^\]]*\]/g, ' ')
    .replace(/\[صفحة\s+مصوّرة\s+أو\s+تحتوي\s+على\s+رسومات\s+وأشكال\s+توضيحية\]/g, ' ')
    .trim();

  // If the page actually contains math/probability indicators, keep the caption
  if (rawPage && REAL_PAGE_MATH_EVIDENCE_RE.test(rawPage)) {
    return cleanCaption;
  }

  // Extract a clean short heading/snippet from the actual page text when available
  if (rawPage) {
    const firstMeaningfulLine = rawPage
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-*•#\d.)\s]+/, '').trim())
      .find((l) => l.length >= 8 && /[\u0600-\u06FFa-zA-Z]{4,}/.test(l));
    if (firstMeaningfulLine) {
      const clipped =
        firstMeaningfulLine.length > 110
          ? `${firstMeaningfulLine.slice(0, 110).trim()}…`
          : firstMeaningfulLine;
      return `من محتوى صفحة ${options.pageNumber}: ${clipped}`;
    }
  }

  return fallbackLabel;
}

