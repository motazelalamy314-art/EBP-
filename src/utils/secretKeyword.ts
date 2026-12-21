import type { SubjectId } from '../types/study.ts';
import { separateGluedArabicPrefixFromLatin } from './visualMarkers.ts';

export const SECRET_KEYWORDS_STORAGE_PREFIX = 'meridian_secret_keywords_v1_';

export interface SecretKeywordEntry {
  id: string;
  subjectId: SubjectId;
  subjectNameAr: string;
  branchTitle: string;
  lessonTitle: string;
  phrase: string;
  createdAt: string;
  updatedAt: string;
  isStrictArabic?: boolean;
}

export function getSecretKeywordStorageKey(activeStateKey?: string): string {
  const raw = (activeStateKey || 'guest').trim();
  const safe = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'guest';
  return `${SECRET_KEYWORDS_STORAGE_PREFIX}${safe}`;
}

function normalizeDedupPart(value: string): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا');
}

function cleanExtractedPhrase(raw: string): string {
  const cleaned = (raw || '')
    .replace(/^[\s>*_#`\-•—:–]+/, '')
    .replace(/[\s*_`]+$/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/^["'«»“”]+|["'«»“”]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length < 3) return '';
  if (cleaned.length <= 320) return cleaned;

  // Keep only the first concise sentence/phrase if the model appended extra prose
  const sentenceEnd = cleaned.search(/[.!؟\n]/);
  if (sentenceEnd >= 12 && sentenceEnd <= 320) {
    return cleaned.slice(0, sentenceEnd + 1).trim();
  }
  return cleaned.slice(0, 320).trim();
}

/**
 * Extracts ONLY the "كلمة السر" catchy sentence/mnemonic phrase from a "بالتفصيل" response.
 * Supports Markdown headings (## كلمة السر), bold labels (**كلمة السر:** ...), blockquotes, and plain lines.
 */
export function extractSecretKeyword(
  markdown: string,
  options?: { strictArabic?: boolean }
): string | null {
  const text = (markdown || '').replace(/\r\n/g, '\n');
  if (!text.trim()) return null;

  let candidate = '';

  // 1) Heading form: ## كلمة السر OR ## Secret Keyword / Memory Hook
  const headingMatch = text.match(
    /(?:^|\n)[ \t]*(?:#{1,4}[ \t]+)?(?:[\p{Emoji_Presentation}\u200d\ufe0f🔑💡✨⭐]*[ \t]*)(?:\*\*)?(?:كلمة\s+السر(?:\s+للدرس|\s+الذهبية)?|Secret\s+(?:Keyword|Key|Phrase|Hook)|Memory\s+Hook|Catchy\s+Hook)(?:\*\*)?[ \t]*[:：\-–—]?[ \t]*\n+([\s\S]*?)(?=\n[ \t]*(?:#{1,4}[ \t]+|---|\*\*\*|___)|$)/iu
  );

  if (headingMatch && headingMatch[1]) {
    const lines = headingMatch[1]
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !/^[-*_]{3,}$/.test(l));
    // Take the first meaningful line or blockquote paragraph
    if (lines.length > 0) {
      const firstBlockLines: string[] = [];
      for (const line of lines) {
        if (
          /^(?:\*\*|__)?\s*فك\s+الشفرة(?:\*\*|__)?\s*[:：\-–—]?/i.test(line) ||
          (/^(?:\d+[.)]|[-•*]\s+[*_]*\S+:)/.test(line) && firstBlockLines.length > 0)
        ) {
          break;
        }
        firstBlockLines.push(line.replace(/^>\s*/, ''));
        if (firstBlockLines.join(' ').length >= 220) break;
      }
      candidate = firstBlockLines.join(' ');
    }
  }

  // 2) Inline form: **كلمة السر:** sentence OR **Secret Keyword:** hook
  if (!candidate) {
    const inlineMatch = text.match(
      /(?:^|\n)[ \t]*(?:>[ \t]*)?(?:#{1,4}[ \t]+)?(?:[\p{Emoji_Presentation}\u200d\ufe0f🔑💡✨⭐]*[ \t]*)(?:\*\*)?(?:كلمة\s+السر(?:\s+للدرس|\s+الذهبية)?|Secret\s+(?:Keyword|Key|Phrase|Hook)|Memory\s+Hook|Catchy\s+Hook)(?:\*\*)?[ \t]*[:：\-–—][ \t]*([^\n]+)/iu
    );
    if (inlineMatch && inlineMatch[1]) {
      candidate = inlineMatch[1];
    }
  }

  if (!candidate) return null;

  candidate = candidate
    .replace(/(?:يعني\s+)?باختصار\s+شديد\s+وبصيغة\s+رياضية\s+دقيقة\s+باستخدام\s+معادلات\s+LaTeX\s*[:：]?/gi, '')
    .replace(/بصيغة\s+رياضية\s+دقيقة\s+باستخدام\s+معادلات\s+LaTeX\s*[:：]?/gi, '')
    .trim();

  let phrase = cleanExtractedPhrase(candidate);
  if (!phrase) return null;

  if (options?.strictArabic) {
    phrase = phrase
      .replace(/[A-Za-z]+/g, '')
      .replace(/\(\s*\)|\[\s*\]/g, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s.,،؛:()\-–—]+|[\s.,،؛:()\-–—]+$/g, '')
      .trim();
    if (phrase.length < 3) return null;
  } else {
    phrase = separateGluedArabicPrefixFromLatin(phrase);
  }

  return phrase;
}

export function upsertSecretKeywordEntry(
  existing: SecretKeywordEntry[],
  input: {
    subjectId: SubjectId;
    subjectNameAr: string;
    branchTitle: string;
    lessonTitle: string;
    phrase: string;
    isStrictArabic?: boolean;
    nowIso?: string;
  }
): {
  nextEntries: SecretKeywordEntry[];
  saved: SecretKeywordEntry;
  updated: boolean;
} {
  const nowIso = input.nowIso || new Date().toISOString();
  const cleanPhrase = input.phrase.trim();
  const cleanBranch = (input.branchTitle || 'عام').trim();
  const cleanLesson = (input.lessonTitle || input.subjectNameAr || 'درس').trim();

  const matchKey = [
    normalizeDedupPart(input.subjectId),
    normalizeDedupPart(cleanBranch),
    normalizeDedupPart(cleanLesson),
  ].join('||');

  const existingIndex = existing.findIndex((entry) => {
    const key = [
      normalizeDedupPart(entry.subjectId),
      normalizeDedupPart(entry.branchTitle || 'عام'),
      normalizeDedupPart(entry.lessonTitle),
    ].join('||');
    return key === matchKey;
  });

  if (existingIndex !== -1) {
    const prev = existing[existingIndex];
    const updatedEntry: SecretKeywordEntry = {
      ...prev,
      subjectNameAr: input.subjectNameAr || prev.subjectNameAr,
      branchTitle: cleanBranch,
      lessonTitle: cleanLesson,
      phrase: cleanPhrase,
      updatedAt: nowIso,
      isStrictArabic: input.isStrictArabic ?? prev.isStrictArabic,
    };
    const rest = existing.filter((_item, idx) => idx !== existingIndex);
    return {
      nextEntries: [updatedEntry, ...rest],
      saved: updatedEntry,
      updated: true,
    };
  }

  const createdEntry: SecretKeywordEntry = {
    id: `sk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    subjectId: input.subjectId,
    subjectNameAr: input.subjectNameAr,
    branchTitle: cleanBranch,
    lessonTitle: cleanLesson,
    phrase: cleanPhrase,
    createdAt: nowIso,
    updatedAt: nowIso,
    isStrictArabic: input.isStrictArabic,
  };

  return {
    nextEntries: [createdEntry, ...existing],
    saved: createdEntry,
    updated: false,
  };
}

export function loadSecretKeywordEntries(storageKey: string): SecretKeywordEntry[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SecretKeywordEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.subjectId === 'string' &&
        typeof item.lessonTitle === 'string' &&
        typeof item.phrase === 'string' &&
        item.phrase.trim().length > 0
    );
  } catch {
    return [];
  }
}

export function saveSecretKeywordEntries(
  storageKey: string,
  entries: SecretKeywordEntry[]
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors gracefully
  }
}
