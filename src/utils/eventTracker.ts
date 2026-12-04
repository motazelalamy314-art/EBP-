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

export function formatUserEventsForPrompt(
  eventsOverride?: UserEventRecord[],
  customStorage?: StorageLike
): string {
  const events = eventsOverride ?? getUserEvents(customStorage);
  if (events.length === 0) return '';

  const lines = events.map((evt, idx) => {
    let timeTag = '';
    try {
      timeTag = new Date(evt.timestamp).toLocaleTimeString('en-GB', {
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
    const pagePart = evt.page ? ` [${evt.page}]` : '';
    const detailPart = evt.detail ? ` — ${evt.detail}` : '';
    return `${idx + 1}. (${timeTag || 'الآن'}) ${typeLabel}: ${evt.label}${detailPart}${pagePart}`;
  });

  return `${USER_EVENTS_PROMPT_HEADER} (آخر ${events.length} أحداث من الأقدم للأحدث):\n${lines.join('\n')}`;
}
