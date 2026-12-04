export const USER_EVENTS_STORAGE_KEY = 'bacc_user_events';
export const MAX_USER_EVENTS = 10;

export type UserEventType = 'page_view' | 'button_click' | 'lesson_open' | 'ai_action';

export interface UserEventRecord {
  id: string;
  type: UserEventType;
  label: string;
  detail?: string;
  page?: string;
  timestamp: string;
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

function resolveSessionStorage(customStorage?: StorageLike): StorageLike | null {
  if (customStorage) return customStorage;
  if (typeof window !== 'undefined' && window.sessionStorage) {
    return window.sessionStorage;
  }
  return null;
}

export function getUserEvents(customStorage?: StorageLike): UserEventRecord[] {
  const storage = resolveSessionStorage(customStorage);
  if (!storage) return [];
  try {
    const raw = storage.getItem(USER_EVENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is UserEventRecord =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof item.label === 'string' &&
          typeof item.type === 'string' &&
          typeof item.timestamp === 'string'
      )
      .slice(-MAX_USER_EVENTS);
  } catch {
    return [];
  }
}

export function recordUserEvent(
  input: {
    type: UserEventType;
    label: string;
    detail?: string;
    page?: string;
  },
  customStorage?: StorageLike
): UserEventRecord[] {
  const cleanLabel = (input.label || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!cleanLabel) {
    return getUserEvents(customStorage);
  }

  const cleanDetail = input.detail
    ? input.detail.replace(/\s+/g, ' ').trim().slice(0, 160)
    : undefined;
  const cleanPage = input.page ? input.page.trim().slice(0, 40) : undefined;

  const existing = getUserEvents(customStorage);
  const nowIso = new Date().toISOString();
  const last = existing[existing.length - 1];

  // Avoid duplicate back-to-back identical page_view within 1.5s (e.g. strict mode double mount)
  if (
    last &&
    last.type === input.type &&
    last.label === cleanLabel &&
    last.detail === cleanDetail &&
    last.page === cleanPage &&
    Math.abs(Date.parse(nowIso) - Date.parse(last.timestamp)) < 1500
  ) {
    return existing;
  }

  const nextEvent: UserEventRecord = {
    id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type: input.type,
    label: cleanLabel,
    detail: cleanDetail,
    page: cleanPage,
    timestamp: nowIso,
  };

  const nextList = [...existing, nextEvent].slice(-MAX_USER_EVENTS);
  const storage = resolveSessionStorage(customStorage);
  if (storage) {
    try {
      storage.setItem(USER_EVENTS_STORAGE_KEY, JSON.stringify(nextList));
    } catch {
      // Ignore sessionStorage quota or privacy mode errors
    }
  }
  return nextList;
}

export function clearUserEvents(customStorage?: StorageLike): void {
  const storage = resolveSessionStorage(customStorage);
  if (!storage) return;
  try {
    if (storage.removeItem) {
      storage.removeItem(USER_EVENTS_STORAGE_KEY);
    } else {
      storage.setItem(USER_EVENTS_STORAGE_KEY, '[]');
    }
  } catch {
    // Ignore storage errors
  }
}

export const USER_EVENTS_PROMPT_HEADER = 'سجل آخر تحركات الطالب داخل المنصة';

const ARABIC_EVENT_PAGE_LABELS: Record<string, string> = {
  dashboard: 'لوحة التحكم',
  'study-room': 'غرفة المذاكرة',
  'teacher-chat': 'المعلم الذكي',
  calculator: 'حاسبة المذاكرة',
  sources: 'مصادر المنهج',
  scheduler: 'الجدول الذكي',
  notes: 'مكتبة الملخصات',
  settings: 'الإعدادات',
};

function sanitizeArabicOnlyEventFragment(value: string): string {
  return value
    .replace(/[A-Za-z]+(?:[-_./'][A-Za-z0-9]+)*/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function formatUserEventsForPrompt(
  eventsOverride?: UserEventRecord[],
  customStorage?: StorageLike,
  arabicOnly = false
): string {
  const events = eventsOverride ?? getUserEvents(customStorage);
  if (events.length === 0) return '';

  const lines = events.map((evt, idx) => {
    let timeTag = '';
    try {
      timeTag = new Date(evt.timestamp).toLocaleTimeString(arabicOnly ? 'ar-EG' : 'en-GB', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      timeTag = '';
    }
    const typeLabel =
      evt.type === 'page_view'
        ? 'انتقال إلى صفحة'
        : evt.type === 'lesson_open'
          ? 'فتح درس'
          : evt.type === 'ai_action'
            ? 'أمر تحكم بالمنصة'
            : 'ضغط زر';
    const rawPage = evt.page || '';
    const mappedPage = arabicOnly
      ? ARABIC_EVENT_PAGE_LABELS[rawPage] || sanitizeArabicOnlyEventFragment(rawPage)
      : rawPage;
    const pagePart = mappedPage ? ` [${mappedPage}]` : '';
    const labelText = arabicOnly
      ? sanitizeArabicOnlyEventFragment(evt.label) || typeLabel
      : evt.label;
    const rawDetail = evt.detail || '';
    const detailText = arabicOnly
      ? sanitizeArabicOnlyEventFragment(rawDetail)
      : rawDetail;
    const detailPart = detailText ? ` — ${detailText}` : '';
    return `${idx + 1}. (${timeTag || 'الآن'}) ${typeLabel}: ${labelText}${detailPart}${pagePart}`;
  });

  return `${USER_EVENTS_PROMPT_HEADER} (آخر ${events.length} أحداث من الأقدم للأحدث):\n${lines.join('\n')}`;
}
