import type { SourceItem, SubjectId } from '../types/study.ts';
import {
  EGYPTIAN_ARABIC_SYSTEM_RULE,
  STRICT_ARABIC_SYSTEM_INSTRUCTION,
  isEnglishStemSubject,
  isStrictArabicSubject,
  sanitizeForeignTokenizerGlitches,
  sanitizeStrictArabicOutput,
} from './studyLogic.ts';
import { extractRelevantSourceExcerpts, isSafeSourceImageDataUrl } from './sourceLookup.ts';
import { isBareUrlOnlySourceContent } from './sourceLookup.ts';

export type FlashcardCountOption = 10 | 15 | 20;
export type FlashcardMastery = 'new' | 'hard' | 'medium' | 'mastered';
export type FlashcardRating = 'hard' | 'medium' | 'easy';
export type FlashcardSessionMode = 'all' | 'hard_only' | 'due';

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  tag: string;
  mastery: FlashcardMastery;
  nextReviewAt: string | null;
  reviewCount: number;
  hardCount: number;
  lastRatedAt?: string;
}

export interface FlashcardDeck {
  id: string;
  title: string;
  subjectId: SubjectId;
  subjectName: string;
  topicName?: string;
  sourceIds: string[];
  sourceTitles: string[];
  cards: FlashcardItem[];
  createdAt: string;
  updatedAt: string;
  sessionQueueIds?: string[];
  sessionCursor?: number;
  sessionMode?: FlashcardSessionMode;
}

export interface FlashcardDeckStats {
  total: number;
  newCount: number;
  hardCount: number;
  mediumCount: number;
  masteredCount: number;
  dueCount: number;
}

export const FLASHCARDS_STORAGE_KEY = 'meridian_flashcards_decks_v1';

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTomorrowDateKey(fromDate: Date = new Date()): string {
  const next = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate() + 1);
  return getLocalDateKey(next);
}

export function isCardDueForReview(
  card: Pick<FlashcardItem, 'mastery' | 'nextReviewAt'>,
  todayKey: string = getLocalDateKey()
): boolean {
  if (card.mastery === 'hard' || card.mastery === 'new') {
    return true;
  }
  if (card.mastery === 'mastered') {
    return false;
  }
  // medium: scheduled for tomorrow or specific date
  if (!card.nextReviewAt) return true;
  return card.nextReviewAt <= todayKey;
}

export function getDeckStats(
  deck: Pick<FlashcardDeck, 'cards'>,
  todayKey: string = getLocalDateKey()
): FlashcardDeckStats {
  let newCount = 0;
  let hardCount = 0;
  let mediumCount = 0;
  let masteredCount = 0;
  let dueCount = 0;

  for (const card of deck.cards) {
    if (card.mastery === 'new') newCount += 1;
    else if (card.mastery === 'hard') hardCount += 1;
    else if (card.mastery === 'medium') mediumCount += 1;
    else if (card.mastery === 'mastered') masteredCount += 1;

    if (isCardDueForReview(card, todayKey)) {
      dueCount += 1;
    }
  }

  return {
    total: deck.cards.length,
    newCount,
    hardCount,
    mediumCount,
    masteredCount,
    dueCount,
  };
}

export function buildStudyQueueIds(
  deck: Pick<FlashcardDeck, 'cards'>,
  mode: FlashcardSessionMode = 'all',
  todayKey: string = getLocalDateKey()
): string[] {
  if (!Array.isArray(deck.cards) || deck.cards.length === 0) return [];
  if (mode === 'hard_only') {
    return deck.cards.filter((c) => c.mastery === 'hard').map((c) => c.id);
  }
  if (mode === 'due') {
    return deck.cards.filter((c) => isCardDueForReview(c, todayKey)).map((c) => c.id);
  }
  return deck.cards.map((c) => c.id);
}

export function applyFlashcardRating(params: {
  deck: FlashcardDeck;
  queueIds: string[];
  cursor: number;
  rating: FlashcardRating;
  sessionMode?: FlashcardSessionMode;
  now?: Date;
}): {
  updatedDeck: FlashcardDeck;
  nextQueueIds: string[];
  nextCursor: number;
  sessionCompleted: boolean;
} {
  const { deck, queueIds, cursor, rating, sessionMode = 'all', now = new Date() } = params;
  const currentId = queueIds[cursor];
  if (!currentId) {
    return {
      updatedDeck: deck,
      nextQueueIds: queueIds,
      nextCursor: cursor,
      sessionCompleted: true,
    };
  }

  const todayKey = getLocalDateKey(now);
  const tomorrowKey = getTomorrowDateKey(now);
  const nowIso = now.toISOString();

  const updatedCards: FlashcardItem[] = deck.cards.map((card) => {
    if (card.id !== currentId) return card;
    if (rating === 'hard') {
      return {
        ...card,
        mastery: 'hard',
        nextReviewAt: todayKey,
        reviewCount: card.reviewCount + 1,
        hardCount: card.hardCount + 1,
        lastRatedAt: nowIso,
      };
    }
    if (rating === 'medium') {
      return {
        ...card,
        mastery: 'medium',
        nextReviewAt: tomorrowKey,
        reviewCount: card.reviewCount + 1,
        lastRatedAt: nowIso,
      };
    }
    return {
      ...card,
      mastery: 'mastered',
      nextReviewAt: null,
      reviewCount: card.reviewCount + 1,
      lastRatedAt: nowIso,
    };
  });

  const nextQueueIds = [...queueIds];
  if (rating === 'hard') {
    // Re-queue 2-3 cards ahead in the active session so the student sees it again soon
    const remainingAfterCurrent = Math.max(0, nextQueueIds.length - 1 - cursor);
    const offset = remainingAfterCurrent >= 3 ? 3 : remainingAfterCurrent;
    const insertIndex = cursor + 1 + offset;
    nextQueueIds.splice(insertIndex, 0, currentId);
  }

  const nextCursor = cursor + 1;
  const sessionCompleted = nextCursor >= nextQueueIds.length;

  const updatedDeck: FlashcardDeck = {
    ...deck,
    cards: updatedCards,
    updatedAt: nowIso,
    sessionQueueIds: sessionCompleted ? undefined : nextQueueIds,
    sessionCursor: sessionCompleted ? 0 : nextCursor,
    sessionMode: sessionCompleted ? undefined : sessionMode,
  };

  return {
    updatedDeck,
    nextQueueIds,
    nextCursor,
    sessionCompleted,
  };
}

export const FLASHCARDS_MAX_SOURCE_CHARS = 12000;

export const FLASHCARDS_JSON_ONLY_SYSTEM_PROMPT =
  'أنت مولد بطاقات تعليمية. أرجع مصفوفة JSON صالحة فقط بدون أي نص قبلها أو بعدها وبدون علامات ```json وبدون أي مخططات Mermaid. كل عنصر يجب أن يكون بالشكل التالي: {"front": "...", "back": "...", "tag": "..."}. ممنوع استخدام علامات التنصيص المزدوجة " داخل النصوص العربية (استخدم «» بدلاً منها).';

export const FLASHCARDS_QUESTION_RULES_HEADER =
  'قواعد صياغة الأسئلة الصارمة للبطاقات (الوجه الأمامي والخلفي):';

export function buildFlashcardsQuestionRules(params: {
  subjectId: SubjectId;
  subjectNameAr?: string;
  strictArabic?: boolean;
}): { rulesBlock: string; schemaExampleJson: string } {
  const { subjectId, subjectNameAr = '', strictArabic: strictOverride } = params;
  const strictArabic =
    strictOverride ?? isStrictArabicSubject(subjectNameAr, subjectId);

  if (strictArabic) {
    const rulesBlock = [
      FLASHCARDS_QUESTION_RULES_HEADER,
      '- يُمنع منعاً باتاً أن يكون وجه البطاقة مجرد عنوان درس أو اسم موضوع مختصر من كلمتين مثل «الموقف الفلسفي» أو «ضرب الأعداد المركبة» أو «اسم الفاعل».',
      '- يجب أن يكون وجه كل بطاقة سؤالاً واضحاً ومحدداً وقابلاً للإجابة أو مسألة تطبيقية مباشرة ينتهي دائماً بعلامة الاستفهام «؟».',
      '- التزم بأسئلة الامتحانات المحددة: «بم تفسر...؟»، «دلل بالأمثلة على...؟»، «ما المقصود بـ...؟»، «أعرب ما تحته خط...؟»، «صحح الخطأ في العبارة التالية...؟»، «ما الفرق الجوهري بين... و...؟».',
      '- يجب أن يحتوي ظهر البطاقة على الإجابة الكاملة والمنظمة بالعامية المصرية الواضحة مع الدليل أو الإعراب أو المثال وملحوظة الامتحان (بدون أي حروف إنجليزية أو لاتينية).',
    ].join('\n');

    const schemaExampleJson =
      '{"cards":[{"front":"ما المقصود بالموقف الفلسفي وما الفرق بينه عند الإنسان العادي والفيلسوف؟","back":"الإجابة الدقيقة بالعامية المصرية مع مثال توضيحي وملحوظة امتحان","tag":"اسم الدرس أو الجزئية"}]}';

    return { rulesBlock, schemaExampleJson };
  }

  const isProgramming =
    subjectId === 'programming' || /برمج|حاسب|programming|ai/i.test(subjectNameAr);
  const isMathOrScience =
    subjectId === 'math' ||
    subjectId === 'science' ||
    /رياض|علم|علوم|فيز|كيم|أحي|math|science|physics|chem|bio/i.test(subjectNameAr);

  const subjectRule = isProgramming
    ? '- في البرمجة وعلوم الحاسب: ضع في "front" مقتطف كود قصير مع سؤال ("ما ناتج تنفيذ الكود التالي؟") أو سؤالاً تقنياً محدداً ("ما الفرق بين X و Y ومتى نستخدم كلاً منهما؟")؛ واكتب في "back" التتبع خطوة بخطوة والناتج أو المقارنة العملية.'
    : isMathOrScience
      ? '- في الرياضيات والعلوم: يجب أن يتضمن "front" أرقاماً حقيقية أو معادلات أو قوانين أو مسائل تطبيقية من نوع "احسب / أوجد / قارن / ماذا يحدث لو..." (مثل: "احسب ناتج: $(3 + 2i)(4 - 5i)$ في أبسط صورة؟")؛ ويجب أن يتضمن "back" خطوات الحل مرتبة بالـ LaTeX ثم الناتج النهائي بوضوح.\n- تنسيق المعادلات والرموز (إلزامي): استخدم صيغة LaTeX المضمنة `$ ... $` لكل المتغيرات والمعادلات والأسس والكسور داخل الجمل العربية (مثل `$L$` و `$M$` و `$(L - M)$` و `$x^2 - kx + 4k = 0$` و `$\\frac{a}{b}$`)، وتجنب تماماً وضع `$$ ... $$` في منتصف الجملة العربية (يُسمح بـ `$$ ... $$` فقط في سطر مستقل عند كتابة النتيجة النهائية أو قانون طويل في "back"). تأكد داخل JSON من مضاعفة الشرطة المائلة للخلف مثل `\\\\frac` و `\\\\sqrt` حتى لا تتلف المعادلات.'
      : '- في اللغات والإنسانيات: صُغ في "front" أسئلة امتحان محددة من نوع "بم تفسر / دلل / ما المقصود بـ / أعرب / صحح الخطأ / ما الفرق بين X و Y؟"، مع الإجابة الكاملة والشرح والمثال في "back".';

  const mathInlineRule = isMathOrScience
    ? ''
    : '\n- عند وجود أي معادلة أو رمز رياضي أو كيميائي في البطاقة، اكتبه بصيغة LaTeX المضمنة `$ ... $` داخل الجملة العربية وتجنب وضع `$$ ... $$` في منتصف الجملة.';

  const rulesBlock = [
    FLASHCARDS_QUESTION_RULES_HEADER,
    '- يُمنع منعاً باتاً أن يكون حقل "front" مجرد عنوان درس أو اسم موضوع من كلمتين (مثل "ضرب الأعداد المركبة").',
    '- يجب أن يكون كل "front" سؤالاً واضحاً ومحدداً وقابلاً للإجابة أو مسألة تطبيقية ينتهي دائماً بعلامة استفهام (؟ أو ?).',
    subjectRule + mathInlineRule,
    '- تأكد أن كل بطاقة تقيس فهماً حقيقياً أو حلاً عملياً وليس حفظ عنوان صامت.',
  ].join('\n');

  const schemaExampleJson = isProgramming
    ? '{"cards":[{"front":"ما ناتج تنفيذ الكود التالي في بايثون: x = [1, 2, 3]; print(x[-1]) وما الفرق بين القائمة Tuple و List ومتى نستخدم كلاً منهما؟","back":"الشرح بالعامية المصرية + الناتج النهائي وخطوات التتبع وملحوظة الامتحان","tag":"اسم الدرس/الجزئية"}]}'
    : isMathOrScience
      ? '{"cards":[{"front":"احسب ناتج: $(3 + 2i)(4 - 5i)$ في أبسط صورة؟ وإذا كان $L$ و $M$ جذري المعادلة $x^2 - kx + 4k = 0$ فأوجد قيمة $(L - M)^2$؟","back":"خطوات الحل:\\n1. $(3 + 2i)(4 - 5i) = 12 - 15i + 8i - 10i^2 = 22 - 7i$ (حيث $i^2 = -1$).\\n2. مجموع الجذرين $L + M = k$ وحاصل ضربهما $LM = 4k$، إذن $(L - M)^2 = (L + M)^2 - 4LM = k^2 - 16k$.\\nالناتج النهائي: $22 - 7i$ و $k^2 - 16k$.","tag":"ضرب الأعداد المركبة"}]}'
      : '{"cards":[{"front":"صحح الخطأ أو بم تفسر: سؤال تطبيقي محدد من المنهج ينتهي بعلامة استفهام؟","back":"الإجابة الكاملة بالعامية المصرية مع التفسير والمثال وملحوظة امتحان","tag":"اسم الدرس/الجزئية"}]}';

  return { rulesBlock, schemaExampleJson };
}

export function buildFlashcardsSystemPromptOverride(params: {
  subjectId: SubjectId;
  subjectNameAr?: string;
}): string {
  const { rulesBlock } = buildFlashcardsQuestionRules(params);
  return `${FLASHCARDS_JSON_ONLY_SYSTEM_PROMPT}\n\n${rulesBlock}`;
}

export function recoverControlEscapedLatex(input: string): string {
  if (!input) return '';
  // Recover LaTeX commands corrupted when AI outputs single-backslash \frac, \beta, \theta inside JSON strings
  let out = input
    // eslint-disable-next-line no-control-regex
    .replace(/\u000c(?=[A-Za-z])/g, '\\f')
    // eslint-disable-next-line no-control-regex
    .replace(/\u0008(?=[A-Za-z])/g, '\\b');

  // Inside $...$ or $$...$$ math segments, also restore \t and \r control chars before command letters (\theta, \times, \tan, \right, \rho)
  out = out.replace(/(\$\$[\s\S]*?\$\$|\$[^$\n]+?\$)/g, (mathSeg) =>
    mathSeg
      .replace(/\t(?=[A-Za-z])/g, '\\t')
      .replace(/\r(?=[A-Za-z])/g, '\\r')
  );

  return out;
}

export function normalizeFlashcardMathMarkdown(rawText: string): string {
  if (!rawText) return '';
  let text = recoverControlEscapedLatex(rawText);

  // Split by fenced code blocks and inline code spans so code snippets stay untouched
  const parts = text.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  text = parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part;

      // Convert \( ... \) -> $...$ and \[ ... \] -> block $$...$$
      let seg = part
        .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) => `\n\n$$\n${inner.trim()}\n$$\n\n`)
        .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner: string) => `$${inner.trim()}$`);

      // Trim inner whitespace inside inline $ ... $ (when not currency-like) so KaTeX parses reliably
      seg = seg.replace(/\$([ \t]+[^$\n]*?[ \t]*|[ \t]*[^$\n]*?[ \t]+)\$/g, (full, inner: string) => {
        const trimmed = inner.trim();
        if (!trimmed) return full;
        if (/^\d+(?:[.,]\d+)?\s+[a-z]{2,}/i.test(trimmed) && !/[=+\-*/^_{}\\]/.test(trimmed)) {
          return full;
        }
        return `$${trimmed}$`;
      });

      // Preserve intentional single line breaks in flashcard prose (e.g. step-by-step solutions)
      // without touching display-math $$...$$ blocks.
      const subParts = seg.split(/(\$\$[\s\S]*?\$\$)/g);
      return subParts
        .map((sub, subIdx) => {
          if (subIdx % 2 === 1) return sub;
          return sub.replace(/([^\n ])\n(?!\n)/g, '$1  \n');
        })
        .join('');
    })
    .join('');

  return text;
}

function stripJsonCodeFences(rawText: string): string {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return '';

  // Complete fenced block anywhere in text
  const completeFence = trimmed.match(/```(?:json|javascript|js)?\s*\n?([\s\S]*?)```/i);
  if (completeFence && completeFence[1]) {
    return completeFence[1].trim();
  }

  // Unclosed leading fence (e.g. truncated response starting with ```json)
  return trimmed
    .replace(/^```(?:json|javascript|js)?\s*\n?/i, '')
    .replace(/```\s*$/i, '')
    .trim();
}

function normalizeJsonPunctuationAndControls(input: string): string {
  // Replace zero-width chars and normalize stray smart quotes used as JSON wrappers
  return input
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/,\s*([}\]])/g, '$1');
}

function repairMalformedJsonText(raw: string): string {
  const src = normalizeJsonPunctuationAndControls(raw);
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    const code = ch.charCodeAt(0);

    if (!inString) {
      if (ch === '"' || ch === '\u201C' || ch === '\u201D') {
        inString = true;
        out += '"';
        continue;
      }
      // Strip non-whitespace ASCII control chars outside strings
      if (code < 0x20 && ch !== '\n' && ch !== '\r' && ch !== '\t') {
        continue;
      }
      out += ch;
      continue;
    }

    // Inside a JSON string literal
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }

    if (ch === '\\') {
      const next = src[i + 1] ?? '';
      if ('"\\/bfnrtu'.includes(next)) {
        escaped = true;
        out += ch;
      } else {
        // Invalid escape sequence -> escape the backslash safely
        out += '\\\\';
      }
      continue;
    }

    if (ch === '\r') {
      if (src[i + 1] === '\n') {
        i += 1;
      }
      out += '\\n';
      continue;
    }
    if (ch === '\n') {
      out += '\\n';
      continue;
    }
    if (ch === '\t') {
      out += '\\t';
      continue;
    }
    if (code < 0x20) {
      out += ' ';
      continue;
    }

    if (ch === '"') {
      // Peek ahead past whitespace to decide if this closes the JSON string or is an unescaped inner quote
      let j = i + 1;
      while (j < src.length && /\s/.test(src[j])) {
        j += 1;
      }
      const nextSig = src[j] ?? '';
      const closesString =
        nextSig === '' ||
        nextSig === ':' ||
        nextSig === ',' ||
        nextSig === '}' ||
        nextSig === ']';

      if (closesString) {
        inString = false;
        out += '"';
      } else {
        // Unescaped double quote inside text -> escape safely so JSON.parse succeeds
        out += '\\"';
      }
      continue;
    }

    out += ch;
  }

  return normalizeJsonPunctuationAndControls(out);
}

function tryJsonParse(candidate: string): unknown {
  if (!candidate) return null;
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function extractIndividualBalancedObjects(text: string): Record<string, unknown>[] {
  const results: Record<string, unknown>[] = [];
  let inString = false;
  let escaped = false;
  let depth = 0;
  let startIdx = -1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) startIdx = i;
      depth += 1;
      continue;
    }
    if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && startIdx !== -1) {
          const slice = text.slice(startIdx, i + 1);
          const parsed =
            tryJsonParse(slice) ?? tryJsonParse(repairMalformedJsonText(slice));
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            results.push(parsed as Record<string, unknown>);
          }
          startIdx = -1;
        }
      }
    }
  }

  return results;
}

function unescapeRecoveredValue(value: string): string {
  return value
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '')
    .replace(/\\t/g, ' ')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\')
    .trim();
}

function regexExtractFrontBackPairs(text: string): Array<Record<string, unknown>> {
  const extracted: Array<Record<string, unknown>> = [];

  // Primary pair extractor: "front": "...", "back": "..." with optional "tag": "..."
  const primaryRegex =
    /"front"\s*:\s*"([\s\S]*?)"\s*,\s*"back"\s*:\s*"([\s\S]*?)"(?:\s*,\s*"tag"\s*:\s*"([\s\S]*?)")?/gi;

  let match: RegExpExecArray | null = primaryRegex.exec(text);
  while (match !== null) {
    const front = unescapeRecoveredValue(match[1] || '');
    const back = unescapeRecoveredValue(match[2] || '');
    const tag = unescapeRecoveredValue(match[3] || '');
    if (front && back) {
      extracted.push({ front, back, ...(tag ? { tag } : {}) });
    }
    match = primaryRegex.exec(text);
  }

  if (extracted.length > 0) {
    return extracted;
  }

  // Secondary extractor when keys are ordered differently inside {...} chunks
  const chunks = text.split(/\}\s*,?\s*\{/);
  for (const chunk of chunks) {
    const fMatch = chunk.match(/"(?:front|question|term|السؤال|سؤال)"\s*:\s*"([\s\S]*?)"(?=\s*[,}])/i);
    const bMatch = chunk.match(/"(?:back|answer|explanation|الإجابة|إجابة)"\s*:\s*"([\s\S]*?)"(?=\s*[,}])/i);
    if (!fMatch?.[1] || !bMatch?.[1]) continue;
    const tMatch = chunk.match(/"(?:tag|topic|lesson|الدرس)"\s*:\s*"([\s\S]*?)"(?=\s*[,}])/i);
    extracted.push({
      front: unescapeRecoveredValue(fMatch[1]),
      back: unescapeRecoveredValue(bMatch[1]),
      ...(tMatch?.[1] ? { tag: unescapeRecoveredValue(tMatch[1]) } : {}),
    });
  }

  return extracted;
}

function normalizeParsedPayloadToArray(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) {
    return parsed;
  }
  if (!parsed || typeof parsed !== 'object') {
    return [];
  }

  const obj = parsed as Record<string, unknown>;
  const known =
    obj.cards ?? obj.flashcards ?? obj.items ?? obj.data ?? obj.deck ?? obj.questions ?? obj.list;
  if (Array.isArray(known)) {
    return known;
  }

  // Single flashcard object returned directly at root
  if (
    typeof (obj.front ?? obj.question ?? obj.term) === 'string' &&
    typeof (obj.back ?? obj.answer ?? obj.explanation) === 'string'
  ) {
    return [obj];
  }

  // Any array value inside root object
  for (const val of Object.values(obj)) {
    if (Array.isArray(val) && val.length > 0) {
      return val;
    }
  }

  return [];
}

function extractRawCardObjects(rawText: string): unknown[] {
  const stripped = stripJsonCodeFences(rawText);
  if (!stripped) return [];

  const arrStart = stripped.indexOf('[');
  const arrEnd = stripped.lastIndexOf(']');
  const objStart = stripped.indexOf('{');
  const objEnd = stripped.lastIndexOf('}');

  const candidates: string[] = [stripped];
  if (arrStart !== -1 && arrEnd > arrStart) {
    candidates.push(stripped.slice(arrStart, arrEnd + 1));
  }
  if (objStart !== -1 && objEnd > objStart) {
    candidates.push(stripped.slice(objStart, objEnd + 1));
  }

  // Stage 1 & 2: Direct JSON.parse, then repaired JSON.parse
  for (const candidate of candidates) {
    const direct = tryJsonParse(candidate);
    const directArr = normalizeParsedPayloadToArray(direct);
    if (directArr.length > 0) return directArr;

    const repaired = repairMalformedJsonText(candidate);
    const repairedParsed = tryJsonParse(repaired);
    const repairedArr = normalizeParsedPayloadToArray(repairedParsed);
    if (repairedArr.length > 0) return repairedArr;
  }

  // Stage 3: Recover individual balanced {...} objects (e.g. truncated JSON array)
  const sliceForObjects =
    arrStart !== -1 ? stripped.slice(arrStart) : objStart !== -1 ? stripped.slice(objStart) : stripped;
  const repairedObjects = extractIndividualBalancedObjects(
    repairMalformedJsonText(sliceForObjects)
  );
  if (repairedObjects.length > 0) {
    return repairedObjects;
  }

  // Stage 4: Regex fallback for front/back pairs on severely malformed JSON
  const repairedFull = repairMalformedJsonText(stripped);
  const regexPairs = regexExtractFrontBackPairs(repairedFull);
  if (regexPairs.length > 0) {
    return regexPairs;
  }

  return regexExtractFrontBackPairs(stripped);
}

export function extractFlashcardsFromResponse(
  rawText: string,
  options?: {
    strictArabic?: boolean;
    fallbackTag?: string;
    maxCount?: number;
  }
): FlashcardItem[] {
  const strictArabic = options?.strictArabic ?? false;
  const fallbackTag = options?.fallbackTag ?? 'مراجعة المنهج';
  const maxCount = options?.maxCount ?? 20;

  const rawArray = extractRawCardObjects(rawText);

  const cleanText = (val: unknown): string => {
    const str = typeof val === 'string' ? recoverControlEscapedLatex(val).trim() : '';
    if (!str) return '';
    return strictArabic
      ? sanitizeStrictArabicOutput(str)
      : sanitizeForeignTokenizerGlitches(str);
  };

  const safeFallbackTag = cleanText(fallbackTag) || 'مراجعة المنهج';
  const seenIds = new Set<string>();
  const cards: FlashcardItem[] = [];

  for (let i = 0; i < rawArray.length; i += 1) {
    if (cards.length >= maxCount) break;
    const item = rawArray[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;

    const front = cleanText(rec.front ?? rec.question ?? rec.term ?? rec['السؤال'] ?? rec['سؤال']);
    const back = cleanText(
      rec.back ?? rec.answer ?? rec.explanation ?? rec['الإجابة'] ?? rec['إجابة']
    );
    if (!front || !back) continue;

    const tag =
      cleanText(rec.tag ?? rec.topic ?? rec.lesson ?? rec['الدرس']) || safeFallbackTag;
    const rawId = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `fc_${i + 1}`;
    let uniqueId = rawId.replace(/[^A-Za-z0-9_-]/g, '_') || `fc_${i + 1}`;
    while (seenIds.has(uniqueId)) {
      uniqueId = `${uniqueId}_${i + 1}`;
    }
    seenIds.add(uniqueId);

    cards.push({
      id: uniqueId,
      front,
      back,
      tag,
      mastery: 'new',
      nextReviewAt: null,
      reviewCount: 0,
      hardCount: 0,
    });
  }

  if (cards.length === 0) {
    console.error('[Flashcards] Zero cards extracted from AI response:', rawText);
  }

  return cards;
}

export function parseFlashcardsJsonResponse(params: {
  rawText: string;
  strictArabic: boolean;
  fallbackTag: string;
  maxCount?: number;
}): FlashcardItem[] {
  return extractFlashcardsFromResponse(params.rawText, {
    strictArabic: params.strictArabic,
    fallbackTag: params.fallbackTag,
    maxCount: params.maxCount,
  });
}

export function buildFlashcardsGenerationPrompt(params: {
  subjectId: SubjectId;
  subjectNameAr: string;
  languageSchoolMode?: boolean;
  selectedSources: SourceItem[];
  topicName?: string;
  cardCount: FlashcardCountOption;
  systemPromptOverride?: string;
  sourceCharLimit?: number;
}): {
  systemInstruction: string;
  userPrompt: string;
  strictArabic: boolean;
  usedSourcesCount: number;
  matchedExcerptsCount: number;
} {
  const {
    subjectId,
    subjectNameAr,
    languageSchoolMode = true,
    selectedSources,
    topicName = '',
    cardCount,
    systemPromptOverride,
    sourceCharLimit = FLASHCARDS_MAX_SOURCE_CHARS,
  } = params;

  const effectiveCap = Math.min(FLASHCARDS_MAX_SOURCE_CHARS, Math.max(1000, sourceCharLimit));
  const strictArabic = isStrictArabicSubject(subjectNameAr, subjectId);
  const englishStem = !strictArabic && isEnglishStemSubject(subjectId, languageSchoolMode);
  const cleanTopic = topicName.trim();

  const usableSources = (selectedSources || []).filter((src) => {
    const raw = (src.content || '').trim();
    const hasImgs = Array.isArray(src.images) && src.images.some((i) => isSafeSourceImageDataUrl(i.dataUrl));
    if (src.type === 'video_link' && isBareUrlOnlySourceContent(raw) && !hasImgs) {
      return false;
    }
    return Boolean(raw || hasImgs);
  });

  const lookup =
    usableSources.length > 0
      ? extractRelevantSourceExcerpts({
          activeSources: usableSources,
          lessonTitle: cleanTopic || undefined,
          userQuery: cleanTopic || undefined,
          maxTotalChars: effectiveCap,
          maxImages: 0,
          arabicOnlyLabels: strictArabic,
          isFullBookReview: !cleanTopic,
        })
      : { excerptsText: '', matchedCount: 0, matchedSources: [], matchedImages: [], usedFallback: true };

  const rawSourceContext = lookup.excerptsText
    ? strictArabic
      ? sanitizeStrictArabicOutput(lookup.excerptsText)
      : lookup.excerptsText
    : '';
  const sourceContextText = rawSourceContext.slice(0, effectiveCap);

  const { rulesBlock: questionRulesBlock, schemaExampleJson } =
    buildFlashcardsQuestionRules({
      subjectId,
      subjectNameAr,
      strictArabic,
    });

  const baseSystemOverride =
    (systemPromptOverride || '').trim() || FLASHCARDS_JSON_ONLY_SYSTEM_PROMPT;
  const hasQuestionRulesInOverride = baseSystemOverride.includes(
    FLASHCARDS_QUESTION_RULES_HEADER
  );

  const systemLines: string[] = [
    baseSystemOverride,
    ...(hasQuestionRulesInOverride ? [] : [questionRulesBlock]),
    strictArabic ? STRICT_ARABIC_SYSTEM_INSTRUCTION : EGYPTIAN_ARABIC_SYSTEM_RULE,
    `المادة الدراسية: (${subjectNameAr}) للصف الأول الثانوي (نظام البكالوريا المصرية).`,
    strictArabic
      ? 'قاعدة لغة صارمة: اكتب جميع الحقول ("front" و"back" و"tag") بالعامية المصرية الواضحة فقط بدون فصحى وبدون أي كلمة إنجليزية أو حرف لاتيني أو أجنبي نهائياً.'
      : englishStem
        ? 'قاعدة مدارس اللغات: اكتب الشرح والأمثلة والحلول بالخطوات في "back" بالعامية المصرية المفهومة مع الحفاظ على المصطلحات العلمية والرياضية والبرمجية الإنجليزية الدقيقة والأرقام والمعادلات كما وردت في المنهج.'
        : 'اكتب الإجابات والحلول بالخطوات والأمثلة وملحوظات الامتحان في "back" بالعامية المصرية البسيطة والمباشرة.',
    sourceContextText
      ? 'الالتزام الحصري بالمصدر: اصنع كل البطاقات بالاعتماد الدقيق والمباشر على مقتطفات المصادر المرفقة أدناه فقط دون اختراع معلومات من خارجها.'
      : 'اصنع بطاقات تعليمية دقيقة وشاملة تغطي المفاهيم الأساسية والقوانين وأشهر أسئلة الامتحانات في الموضوع المطلوب.',
  ];

  const userParts: string[] = [
    `أنشئ بالضبط ${cardCount} بطاقة تعليمية في مادة ${subjectNameAr}${
      cleanTopic ? ` حول الدرس أو الموضوع: «${cleanTopic}»` : ''
    }.`,
    strictArabic
      ? 'أرجع النتيجة بصيغة منظمة تطابق هذا المثال التوضيحي بالضبط:'
      : 'أرجع النتيجة بصيغة JSON فقط بالشكل التالي (أو مصفوفة JSON مباشرة بنفس العناصر):',
    schemaExampleJson,
    'شروط حاسمة:',
    `1. العدد المطلوب: ${cardCount} بطاقة متنوعة تغطي القوانين، المسائل التطبيقية، المقارنات، وتريكات الامتحان.`,
    strictArabic
      ? '2. يجب أن يكون وجه كل بطاقة سؤالاً كاملاً واضحاً وقابلاً للإجابة (من نوع بم تفسر، دلل، ما المقصود بـ، أعرب، صحح الخطأ، ما الفرق) ينتهي دائماً بعلامة استفهام «؟» — ممنوع تماماً كتابة عنوان درس أو كلمتين فقط على وجه البطاقة.'
      : '2. يجب أن يكون حقل "front" في كل بطاقة سؤالاً واضحاً ومحدداً وقابلاً للإجابة أو مسألة تطبيقية بأرقام/كود تنتهي دائماً بـ (؟ أو ?) — يُمنع منعاً باتاً وضع مجرد عنوان موضوع من كلمتين مثل «ضرب الأعداد المركبة» على وجه البطاقة، ويجب أن يحتوي "back" على خطوات الحل ثم الإجابة النهائية.',
    '3. ممنوع تماماً استخدام علامات التنصيص المزدوجة " داخل النصوص العربية؛ استخدم «» بدلاً منها.',
    strictArabic
      ? '4. ممنوع إضافة أي كلام قبل أو بعد الرد المطلوب، وتنبيه حاسم: هذه المادة عربية بالكامل — يُمنع منعاً باتاً كتابة أي حروف إنجليزية أو لاتينية داخل قيم البطاقات.'
      : '4. ممنوع إضافة أي كلام قبل أو بعد الـ JSON أو استخدام ```json أو مخططات Mermaid.',
  ];

  if (sourceContextText) {
    userParts.push('', '=== محتوى المصادر المختارة للالتزام الحرفي بها ===', sourceContextText);
  }

  return {
    systemInstruction: systemLines.join('\n\n'),
    userPrompt: userParts.join('\n'),
    strictArabic,
    usedSourcesCount: usableSources.length,
    matchedExcerptsCount: lookup.matchedCount,
  };
}

function sanitizeStoredCard(raw: unknown, idx: number): FlashcardItem | null {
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
    nextReviewAt: typeof c.nextReviewAt === 'string' && c.nextReviewAt.trim() ? c.nextReviewAt.trim() : null,
    reviewCount: typeof c.reviewCount === 'number' && Number.isFinite(c.reviewCount) ? Math.max(0, c.reviewCount) : 0,
    hardCount: typeof c.hardCount === 'number' && Number.isFinite(c.hardCount) ? Math.max(0, c.hardCount) : 0,
    lastRatedAt: typeof c.lastRatedAt === 'string' ? c.lastRatedAt : undefined,
  };
}

export function loadSavedDecksFromStorage(): FlashcardDeck[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FLASHCARDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: FlashcardDeck[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Partial<FlashcardDeck>;
      if (typeof rec.id !== 'string' || typeof rec.title !== 'string' || !Array.isArray(rec.cards)) {
        continue;
      }
      const cards = rec.cards
        .map((c, idx) => sanitizeStoredCard(c, idx))
        .filter((c): c is FlashcardItem => c !== null);
      if (cards.length === 0) continue;

      const cardIdSet = new Set(cards.map((c) => c.id));
      const cleanQueue = Array.isArray(rec.sessionQueueIds)
        ? rec.sessionQueueIds.filter((id): id is string => typeof id === 'string' && cardIdSet.has(id))
        : undefined;
      const cleanCursor =
        typeof rec.sessionCursor === 'number' &&
        Number.isFinite(rec.sessionCursor) &&
        cleanQueue &&
        rec.sessionCursor >= 0 &&
        rec.sessionCursor < cleanQueue.length
          ? rec.sessionCursor
          : 0;

      out.push({
        id: rec.id,
        title: rec.title,
        subjectId: (rec.subjectId || 'arabic') as SubjectId,
        subjectName: typeof rec.subjectName === 'string' && rec.subjectName ? rec.subjectName : 'مادة دراسية',
        topicName: typeof rec.topicName === 'string' ? rec.topicName : undefined,
        sourceIds: Array.isArray(rec.sourceIds)
          ? rec.sourceIds.filter((s): s is string => typeof s === 'string')
          : [],
        sourceTitles: Array.isArray(rec.sourceTitles)
          ? rec.sourceTitles.filter((s): s is string => typeof s === 'string')
          : [],
        cards,
        createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : new Date().toISOString(),
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
        sessionQueueIds: cleanQueue && cleanQueue.length > 0 ? cleanQueue : undefined,
        sessionCursor: cleanQueue && cleanQueue.length > 0 ? cleanCursor : undefined,
        sessionMode:
          rec.sessionMode === 'all' || rec.sessionMode === 'hard_only' || rec.sessionMode === 'due'
            ? rec.sessionMode
            : undefined,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function saveDecksToStorage(decks: FlashcardDeck[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FLASHCARDS_STORAGE_KEY, JSON.stringify(decks));
  } catch {
    // Ignore localStorage quota issues gracefully
  }
}
