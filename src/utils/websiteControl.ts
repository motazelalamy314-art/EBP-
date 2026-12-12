import type { PageId, StudyModeId, SubjectId } from '../types/study.ts';

export type WebsiteControlAction =
  | 'navigate'
  | 'open_tool'
  | 'create_task'
  | 'start_pomodoro'
  | 'pause_pomodoro'
  | 'reset_pomodoro'
  | 'switch_pomodoro_mode';

export interface WebsiteControlCommand {
  action: WebsiteControlAction;
  target: string;
  value?: string;
}

export const PAGE_LABELS_AR: Record<PageId, string> = {
  dashboard: 'لوحة التحكم',
  'study-room': 'غرفة المذاكرة بالـ 9 أوضاع',
  'teacher-chat': 'اتكلم مع المدرس',
  'snap-solve': 'حل المسائل بالصورة',
  flashcards: 'البطاقات التعليمية والمراجعة الذكية',
  calculator: 'حاسبة المذاكرة',
  sources: 'مصادر المنهج',
  scheduler: 'الجدول الذكي',
  notes: 'مكتبة الملخصات',
  themes: 'المظاهر والألوان',
  'export-backup': 'تصدير الملخصات والنسخ الاحتياطي',
  settings: 'الإعدادات',
};

const PAGE_ALIASES: Array<{ page: PageId; tokens: string[] }> = [
  {
    page: 'calculator',
    tokens: [
      'calculator',
      'calc',
      'study-calculator',
      'study calculator',
      'حاسبة',
      'الحاسبة',
      'حاسبة المذاكرة',
      'حاسبه',
    ],
  },
  {
    page: 'scheduler',
    tokens: [
      'scheduler',
      'smart-scheduler',
      'smart scheduler',
      'schedule',
      'planner',
      'calendar',
      'الجدول',
      'الجدول الذكي',
      'جدول',
    ],
  },
  {
    page: 'study-room',
    tokens: [
      'study-room',
      'study room',
      'studyroom',
      'study',
      'غرفة المذاكرة بالـ 9 أوضاع',
      'غرفة المذاكرة',
      'المذاكرة',
      'مذاكرة',
      'شرح',
    ],
  },
  {
    page: 'sources',
    tokens: [
      'sources',
      'sources-hub',
      'sources hub',
      'ocr',
      'مصادر المنهج',
      'المصادر',
      'مصادر',
    ],
  },
  {
    page: 'notes',
    tokens: [
      'notes',
      'notes-library',
      'notes library',
      'library',
      'مكتبة الملخصات',
      'الملخصات',
      'ملخصات',
    ],
  },
  {
    page: 'export-backup',
    tokens: [
      'export-backup',
      'export backup',
      'export',
      'backup',
      'print',
      'docx',
      'pdf',
      'تصدير الملخصات والنسخ الاحتياطي',
      'تصدير الملخصات',
      'تصدير',
      'طباعة',
      'نسخ احتياطي',
      'نسخة احتياطية',
      'النسخ الاحتياطي',
    ],
  },
  {
    page: 'snap-solve',
    tokens: [
      'snap-solve',
      'snap solve',
      'snap',
      'photo-solve',
      'camera-solve',
      'homework',
      'حل المسائل بالصورة والصوت',
      'حل المسائل بالصورة',
      'حل المسائل',
      'حل مسألة',
      'حل مساله',
      'حل واجب',
      'صورة مسألة',
    ],
  },
  {
    page: 'flashcards',
    tokens: [
      'flashcards',
      'flash-cards',
      'flash cards',
      'flashcard',
      'البطاقات التعليمية والمراجعة الذكية',
      'البطاقات التعليمية',
      'بطاقات تعليمية',
      'بطاقات المراجعة',
      'البطاقات',
      'بطاقات',
      'فلاش كاردز',
      'فلاش كارد',
      'مراجعة ذكية',
    ],
  },
  {
    page: 'teacher-chat',
    tokens: [
      'teacher-chat',
      'teacher chat',
      'teacher',
      'chat',
      'اتكلم مع المدرس',
      'المدرس',
      'المحادثة',
    ],
  },
  {
    page: 'themes',
    tokens: [
      'themes',
      'theme',
      'colors',
      'color',
      'palette',
      'appearance',
      'المظاهر والألوان',
      'المظاهر',
      'مظاهر',
      'الالوان',
      'الألوان',
      'لون الموقع',
      'تغيير اللون',
      'غير لون الموقع',
      'تخصيص الألوان',
      'ثيم',
    ],
  },
  {
    page: 'settings',
    tokens: [
      'settings',
      'setting',
      'config',
      'preferences',
      'الإعدادات',
      'الاعدادات',
      'اعدادات',
    ],
  },
  {
    page: 'dashboard',
    tokens: [
      'dashboard',
      'home',
      'main',
      'لوحة التحكم',
      'الرئيسية',
      'البداية',
    ],
  },
];

export function resolvePageFromTarget(rawTarget: string): PageId | null {
  const norm = (rawTarget || '')
    .replace(/^[\s/#]+/, '')
    .trim()
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ');
  if (!norm) return null;
  const dashed = norm.replace(/\s+/g, '-');

  // Prefer exact matches first
  for (const entry of PAGE_ALIASES) {
    if (entry.tokens.some((tok) => norm === tok || dashed === tok)) {
      return entry.page;
    }
  }
  for (const entry of PAGE_ALIASES) {
    if (entry.tokens.some((tok) => norm.includes(tok) || dashed.includes(tok))) {
      return entry.page;
    }
  }
  return null;
}

const SUBJECT_ALIASES: Array<{ id: SubjectId; tokens: string[] }> = [
  { id: 'arabic', tokens: ['arabic', 'عربي', 'اللغة العربية', 'العربي', 'نحو', 'بلاغة', 'أدب'] },
  { id: 'english', tokens: ['english', 'انجليزي', 'اللغة الإنجليزية', 'إنجليزي'] },
  { id: 'german', tokens: ['german', 'deutsch', 'ألماني', 'الماني', 'اللغة الألمانية'] },
  { id: 'math', tokens: ['math', 'mathematics', 'algebra', 'geometry', 'trigonometry', 'رياضيات', 'رياضة', 'جبر', 'هندسة', 'حساب مثلثات'] },
  { id: 'science', tokens: ['science', 'integrated science', 'physics', 'chemistry', 'biology', 'علوم', 'العلوم المتكاملة', 'فيزياء', 'كيمياء', 'أحياء'] },
  { id: 'programming', tokens: ['programming', 'coding', 'python', 'ai', 'برمجة', 'البرمجة', 'ذكاء اصطناعي'] },
  { id: 'religion', tokens: ['religion', 'islamic', 'دين', 'التربية الدينية'] },
  { id: 'philosophy', tokens: ['philosophy', 'logic', 'فلسفة', 'منطق', 'الفلسفة والمنطق'] },
  { id: 'history', tokens: ['history', 'تاريخ', 'التاريخ'] },
];

export function resolveSubjectFromText(rawText: string): SubjectId | null {
  const norm = (rawText || '').trim().toLowerCase();
  if (!norm) return null;
  for (const entry of SUBJECT_ALIASES) {
    if (entry.tokens.some((tok) => norm.includes(tok))) {
      return entry.id;
    }
  }
  return null;
}

export function resolveStudyModeFromText(rawText?: string): StudyModeId {
  const norm = (rawText || '').trim().toLowerCase();
  if (!norm) return 'detailed';
  if (norm.includes('امتحان شامل') || norm.includes('comprehensive exam') || norm.includes('comprehensive_exam')) {
    return 'comprehensive_exam';
  }
  if (norm.includes('امتحان') || norm.includes('exam')) {
    return 'exam';
  }
  if (norm.includes('ملخص') || norm.includes('quick') || norm.includes('summary')) return 'quick_review';
  if (norm.includes('اسئلة') || norm.includes('أسئلة') || norm.includes('quiz') || norm.includes('bank')) return 'question_bank';
  if (norm.includes('شاملة') || norm.includes('شامله') || norm.includes('comprehensive')) return 'comprehensive_review';
  if (norm.includes('اسكريبت') || norm.includes('بودكاست') || norm.includes('script')) return 'script';
  if (norm.includes('سؤال') || norm.includes('qa')) return 'qa';
  return 'detailed';
}

function normalizeWebsiteCommandCandidate(raw: unknown): WebsiteControlCommand | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  // Handle wrapper objects like { name: "control_website", arguments: ... }
  if (
    typeof obj.name === 'string' &&
    obj.name.toLowerCase() === 'control_website' &&
    (obj.arguments !== undefined || obj.parameters !== undefined || obj.args !== undefined)
  ) {
    const inner = obj.arguments ?? obj.parameters ?? obj.args;
    if (typeof inner === 'string') {
      try {
        return normalizeWebsiteCommandCandidate(JSON.parse(inner));
      } catch {
        return null;
      }
    }
    return normalizeWebsiteCommandCandidate(inner);
  }

  if (
    obj.function &&
    typeof obj.function === 'object' &&
    (obj.function as { name?: unknown }).name === 'control_website'
  ) {
    const fnArgs = (obj.function as { arguments?: unknown }).arguments;
    if (typeof fnArgs === 'string') {
      try {
        return normalizeWebsiteCommandCandidate(JSON.parse(fnArgs));
      } catch {
        return null;
      }
    }
    return normalizeWebsiteCommandCandidate(fnArgs);
  }

  const rawAction =
    typeof obj.action === 'string' ? obj.action.trim().toLowerCase() : '';
  const target =
    typeof obj.target === 'string' ? obj.target.trim().slice(0, 200) : '';
  const value =
    typeof obj.value === 'string' && obj.value.trim()
      ? obj.value.trim().slice(0, 400)
      : undefined;

  if (
    rawAction === 'start_pomodoro' ||
    rawAction === 'pause_pomodoro' ||
    rawAction === 'reset_pomodoro' ||
    rawAction === 'switch_pomodoro_mode'
  ) {
    return {
      action: rawAction,
      target: target || 'pomodoro',
      ...(value ? { value } : {}),
    };
  }

  if (
    (rawAction === 'navigate' ||
      rawAction === 'open_tool' ||
      rawAction === 'create_task') &&
    target
  ) {
    return {
      action: rawAction,
      target,
      ...(value ? { value } : {}),
    };
  }

  return null;
}

export function dedupeWebsiteCommands(
  commands: WebsiteControlCommand[]
): WebsiteControlCommand[] {
  const seen = new Set<string>();
  const out: WebsiteControlCommand[] = [];
  for (const cmd of commands) {
    const norm = normalizeWebsiteCommandCandidate(cmd);
    if (!norm) continue;
    const key = `${norm.action}::${norm.target.toLowerCase()}::${(norm.value || '').toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(norm);
  }
  return out;
}

export function parseRawToolCallsArray(
  rawToolCalls: unknown
): WebsiteControlCommand[] {
  if (!Array.isArray(rawToolCalls)) return [];
  const extracted: WebsiteControlCommand[] = [];

  for (const entry of rawToolCalls) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as {
      name?: unknown;
      arguments?: unknown;
      function?: { name?: unknown; arguments?: unknown };
      action?: unknown;
      target?: unknown;
      value?: unknown;
    };

    // Either already normalized or raw OpenAI/OpenRouter tool_call shape
    const fnName =
      typeof rec.function?.name === 'string'
        ? rec.function.name
        : typeof rec.name === 'string'
          ? rec.name
          : '';

    if (fnName && fnName.trim().toLowerCase() !== 'control_website') {
      continue;
    }

    if (fnName) {
      const argsSource = rec.function?.arguments ?? rec.arguments;
      if (typeof argsSource === 'string') {
        try {
          const parsed = normalizeWebsiteCommandCandidate(JSON.parse(argsSource));
          if (parsed) extracted.push(parsed);
        } catch {
          // Ignore malformed JSON arguments
        }
      } else {
        const parsed = normalizeWebsiteCommandCandidate(argsSource);
        if (parsed) extracted.push(parsed);
      }
      continue;
    }

    const direct = normalizeWebsiteCommandCandidate(rec);
    if (direct) extracted.push(direct);
  }

  return dedupeWebsiteCommands(extracted);
}

function parseControlWebsiteArgsString(argsBody: string): WebsiteControlCommand | null {
  const trimmed = (argsBody || '').trim();
  if (!trimmed) return null;

  // 1. JSON object inside parentheses: control_website({"action":"navigate","target":"scheduler"})
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const candidate = normalizeWebsiteCommandCandidate(JSON.parse(trimmed));
      if (candidate) return candidate;
    } catch {
      const singleQuoteJson = trimmed.replace(
        /'([^'\\]*(?:\\.[^'\\]*)*)'/g,
        (_m, inner: string) => JSON.stringify(inner)
      );
      try {
        const candidate = normalizeWebsiteCommandCandidate(JSON.parse(singleQuoteJson));
        if (candidate) return candidate;
      } catch {
        // Continue to key=value parsing
      }
    }
  }

  // 2. Key-value pairs: action="navigate", target="scheduler", value="..."
  const kvMap: Record<string, string> = {};
  const kvRegex =
    /(action|target|value)\s*[:=]\s*(?:"([^"]*)"|'([^']*)'|([A-Za-z0-9_-]+))/gi;
  let kvMatch: RegExpExecArray | null;
  while ((kvMatch = kvRegex.exec(trimmed)) !== null) {
    const key = kvMatch[1].toLowerCase();
    const val = (kvMatch[2] ?? kvMatch[3] ?? kvMatch[4] ?? '').trim();
    if (val) kvMap[key] = val;
  }

  const fromKv = normalizeWebsiteCommandCandidate(kvMap);
  if (fromKv) return fromKv;

  // 3. Positional quoted arguments: ("navigate", "scheduler", "optional")
  const positional: string[] = [];
  const posRegex = /"([^"]*)"|'([^']*)'/g;
  let posMatch: RegExpExecArray | null;
  while ((posMatch = posRegex.exec(trimmed)) !== null) {
    positional.push((posMatch[1] ?? posMatch[2] ?? '').trim());
  }
  if (positional.length >= 2) {
    return normalizeWebsiteCommandCandidate({
      action: positional[0],
      target: positional[1],
      value: positional[2],
    });
  }

  return null;
}

function parseJsonCommandBlock(jsonCandidate: string): WebsiteControlCommand[] {
  const attempts = [jsonCandidate];
  if (jsonCandidate.includes("'")) {
    attempts.push(
      jsonCandidate.replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_m, inner: string) =>
        JSON.stringify(inner)
      )
    );
  }

  for (const src of attempts) {
    try {
      const parsed = JSON.parse(src) as unknown;
      if (Array.isArray(parsed)) {
        const list = parsed
          .map((item) => normalizeWebsiteCommandCandidate(item))
          .filter((item): item is WebsiteControlCommand => Boolean(item));
        if (list.length > 0) return list;
      } else {
        const single = normalizeWebsiteCommandCandidate(parsed);
        if (single) return [single];
      }
    } catch {
      // Try next variant
    }
  }
  return [];
}

function stripAndExtractBalancedJsonObjects(input: string): {
  text: string;
  commands: WebsiteControlCommand[];
} {
  const commands: WebsiteControlCommand[] = [];
  const rangesToStrip: Array<{ start: number; end: number }> = [];

  let i = 0;
  while (i < input.length) {
    if (input[i] !== '{') {
      i += 1;
      continue;
    }

    let depth = 0;
    let inString = false;
    let quoteChar = '"';
    let escaped = false;
    let end = -1;

    for (let j = i; j < input.length; j += 1) {
      const ch = input[j];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === quoteChar) {
          inString = false;
        }
        continue;
      }

      if (ch === '"' || ch === "'") {
        inString = true;
        quoteChar = ch;
        continue;
      }
      if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }

    if (end === -1) {
      i += 1;
      continue;
    }

    const candidate = input.slice(i, end + 1);
    const extracted = parseJsonCommandBlock(candidate);
    if (extracted.length > 0) {
      commands.push(...extracted);
      rangesToStrip.push({ start: i, end: end + 1 });
      i = end + 1;
    } else {
      i += 1;
    }
  }

  if (rangesToStrip.length === 0) {
    return { text: input, commands };
  }

  let output = '';
  let cursor = 0;
  for (const range of rangesToStrip) {
    output += input.slice(cursor, range.start);
    cursor = range.end;
  }
  output += input.slice(cursor);

  return { text: output, commands };
}

export function extractWebsiteCommandsFromText(rawText: string): {
  cleanText: string;
  commands: WebsiteControlCommand[];
} {
  if (!rawText || typeof rawText !== 'string') {
    return { cleanText: '', commands: [] };
  }

  let working = rawText;
  const commands: WebsiteControlCommand[] = [];

  // 1. XML-like <tool_call>...</tool_call>, <function_call>...</function_call>, <call>...</call>
  working = working.replace(
    /<(tool_call|function_call|call|tool)\b[^>]*>([\s\S]*?)<\/\1>/gi,
    (fullMatch, _tagName: string, inner: string) => {
      const nested = extractWebsiteCommandsFromText(inner);
      if (nested.commands.length > 0) {
        commands.push(...nested.commands);
        return '';
      }
      if (/control_website|"action"\s*:/.test(inner)) {
        return '';
      }
      return fullMatch;
    }
  );

  // 2. Fenced markdown code blocks ```json\n...\n``` or ```...```
  working = working.replace(
    /```(?:[a-zA-Z0-9_-]+[ \t]*\r?\n|[ \t]*\r?\n?)([\s\S]*?)```/g,
    (fullMatch, inner: string) => {
      const nested = extractWebsiteCommandsFromText(inner);
      if (nested.commands.length > 0) {
        commands.push(...nested.commands);
        return '';
      }
      return fullMatch;
    }
  );

  // 2b. Single-backtick inline code wrapped commands: `control_website(...)` or `{"action":"navigate"...}`
  working = working.replace(/`([^`\r\n]+)`/g, (fullMatch, inner: string) => {
    const nested = extractWebsiteCommandsFromText(inner);
    if (nested.commands.length > 0) {
      commands.push(...nested.commands);
      return '';
    }
    return fullMatch;
  });

  // 3. Bracketed or bare control_website(...) calls (single-paren balanced body)
  working = working.replace(
    /\[?\s*control_website\s*\(([^()]*|\{(?:[^{}]|\{[^{}]*\})*\})\)\s*\]?\s*;?/gi,
    (fullMatch, argsBody: string) => {
      const parsed = parseControlWebsiteArgsString(argsBody);
      if (parsed) {
        commands.push(parsed);
        return '';
      }
      return fullMatch;
    }
  );

  // 4. Inline or standalone JSON objects like {"action":"navigate","target":"scheduler"}
  const jsonPass = stripAndExtractBalancedJsonObjects(working);
  working = jsonPass.text;
  commands.push(...jsonPass.commands);

  // Clean leftover formatting artifacts (empty lines, dangling backticks/whitespace)
  const cleanText = working
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    cleanText,
    commands: dedupeWebsiteCommands(commands),
  };
}

export function describeWebsiteCommandEgyptian(cmd: WebsiteControlCommand): string {
  if (cmd.action === 'start_pomodoro') {
    return 'تمام يا بطل! شغّلتلك مؤقت التركيز (بومودورو) دلوقتي — يلا نركز سوا!';
  }
  if (cmd.action === 'pause_pomodoro') {
    return 'تمام! وقّفتلك مؤقت البومودورو مؤقتاً لحد ما تكون جاهز تكمل.';
  }
  if (cmd.action === 'reset_pomodoro') {
    return 'تمام! رجّعتلك مؤقت البومودورو من البداية تاني.';
  }
  if (cmd.action === 'switch_pomodoro_mode') {
    const modeHint = `${cmd.value || ''} ${cmd.target || ''}`.toLowerCase();
    const isBreak =
      modeHint.includes('break') || modeHint.includes('راحة') || modeHint.includes('استراحة');
    return isBreak
      ? 'تمام يا بطل! حوّلتلك مؤقت البومودورو لوضع الاستراحة دلوقتي.'
      : 'تمام يا بطل! حوّلتلك مؤقت البومودورو لوضع التركيز عشان نكمل مذاكرة.';
  }

  const resolvedPage = resolvePageFromTarget(cmd.target);
  if (cmd.action === 'navigate' || cmd.action === 'open_tool') {
    if (resolvedPage === 'calculator') {
      return 'تمام يا بطل! فتحتلك حاسبة المذاكرة دلوقتي عشان تحسب تركيزك وإنتاجيتك.';
    }
    if (resolvedPage === 'scheduler') {
      return 'تمام يا بطل! فتحتلك صفحة الجدول الذكي دلوقتي عشان ترتب مواعيد مذاكرتك.';
    }
    if (resolvedPage === 'study-room') {
      return cmd.value
        ? `تمام! فتحتلك غرفة المذاكرة وجهزتلك موضوع "${cmd.value}" عشان تبدأ فوراً.`
        : 'تمام! فتحتلك غرفة المذاكرة دلوقتي عشان تبدأ تذاكر.';
    }
    if (resolvedPage === 'sources') {
      return 'تمام! فتحتلك صفحة مصادر المنهج والـ OCR عشان ترفع أو تضيف مصادرك.';
    }
    if (resolvedPage === 'notes') {
      return 'تمام! فتحتلك مكتبة الملخصات عشان تراجع ملخصاتك المحفوظة.';
    }
    if (resolvedPage === 'settings') {
      return 'تمام! فتحتلك صفحة الإعدادات.';
    }
    if (resolvedPage === 'dashboard') {
      return 'تمام! رجعتك للوحة التحكم الرئيسية.';
    }
    if (resolvedPage === 'teacher-chat') {
      return 'أهلاً بيك في صفحة اتكلم مع المدرس! جاهز نذاكر سوا.';
    }
    if (resolvedPage === 'snap-solve') {
      return 'تمام يا بطل! فتحتلك صفحة حل المسائل بالصورة والصوت دلوقتي عشان ترفع أو تصوّر مسألتك وتحلها خطوة بخطوة.';
    }
    if (resolvedPage === 'flashcards') {
      return 'تمام يا بطل! فتحتلك صفحة البطاقات التعليمية والمراجعة الذكية دلوقتي عشان تعمل بطاقات من مصادرك وتراجعها بالتكرار المتباعد.';
    }
    if (resolvedPage === 'export-backup') {
      return 'تمام يا بطل! فتحتلك صفحة تصدير الملخصات والنسخ الاحتياطي دلوقتي عشان تطبع أو تحول ملخصاتك إلى PDF وWord وصور أو تحفظ نسخة احتياطية كاملة.';
    }
    if (resolvedPage === 'themes') {
      return 'تمام يا بطل! فتحتلك صفحة المظاهر والألوان دلوقتي عشان تختار مظهر جاهز أو تغير ألوان الموقع براحتك.';
    }
    return `تمام! نفذت طلبك وفتحتلك "${cmd.target}".`;
  }

  const taskDesc = (cmd.value || cmd.target || 'مهمة مذاكرة جديدة').trim();
  return `تمام يا بطل! جهزتلك مهمة مذاكرة "${taskDesc}" وأضفتها للجدول الذكي وغرفة المذاكرة عشان تبدأ فيها دلوقتي.`;
}

export function describeWebsiteCommandStrictEgyptian(cmd: WebsiteControlCommand): string {
  if (cmd.action === 'start_pomodoro') {
    return 'تمام يا بطل! شغّلتلك مؤقت التركيز دلوقتي عشان نركز سوا.';
  }
  if (cmd.action === 'pause_pomodoro') {
    return 'تمام! وقّفتلك مؤقت التركيز مؤقتاً لحد ما تكمل.';
  }
  if (cmd.action === 'reset_pomodoro') {
    return 'تمام! رجّعتلك مؤقت التركيز من البداية تاني.';
  }
  if (cmd.action === 'switch_pomodoro_mode') {
    const modeHint = `${cmd.value || ''} ${cmd.target || ''}`.toLowerCase();
    const isBreak =
      modeHint.includes('break') || modeHint.includes('راحة') || modeHint.includes('استراحة');
    return isBreak
      ? 'تمام يا بطل! حوّلتلك المؤقت لوضع الاستراحة دلوقتي.'
      : 'تمام يا بطل! حوّلتلك المؤقت لوضع التركيز دلوقتي.';
  }

  const resolvedPage = resolvePageFromTarget(cmd.target);
  if (cmd.action === 'navigate' || cmd.action === 'open_tool') {
    if (resolvedPage === 'calculator') {
      return 'تمام يا بطل! فتحتلك حاسبة المذاكرة دلوقتي عشان تحسب تركيزك وإنتاجيتك.';
    }
    if (resolvedPage === 'scheduler') {
      return 'تمام يا بطل! فتحتلك صفحة الجدول الذكي دلوقتي عشان ترتب مواعيد مذاكرتك.';
    }
    if (resolvedPage === 'study-room') {
      return 'تمام! فتحتلك غرفة المذاكرة بالوضع المناسب دلوقتي عشان تبدأ تذاكر على طول.';
    }
    if (resolvedPage === 'sources') {
      return 'تمام! فتحتلك صفحة مصادر المنهج والقراءة الضوئية الذكية دلوقتي عشان تضيف مصادرك.';
    }
    if (resolvedPage === 'notes') {
      return 'تمام! فتحتلك مكتبة الملخصات دلوقتي عشان تراجع ملخصاتك المحفوظة.';
    }
    if (resolvedPage === 'settings') {
      return 'تمام! فتحتلك صفحة الإعدادات دلوقتي.';
    }
    if (resolvedPage === 'dashboard') {
      return 'تمام! رجعتك للوحة التحكم الرئيسية.';
    }
    if (resolvedPage === 'teacher-chat') {
      return 'أهلاً بيك في صفحة اتكلم مع المدرس! جاهز نذاكر سوا بالعامية المصرية.';
    }
    if (resolvedPage === 'snap-solve') {
      return 'تمام يا بطل! فتحتلك صفحة حل المسائل بالصورة والصوت دلوقتي عشان ترفع أو تصوّر مسألتك.';
    }
    if (resolvedPage === 'flashcards') {
      return 'تمام يا بطل! فتحتلك صفحة البطاقات التعليمية والمراجعة الذكية دلوقتي عشان تراجع وتثبت حفظك بسهولة.';
    }
    if (resolvedPage === 'export-backup') {
      return 'تمام يا بطل! فتحتلك صفحة تصدير الملخصات والنسخ الاحتياطي دلوقتي عشان تطبع ملخصاتك أو تحفظ نسخة احتياطية شاملة.';
    }
    if (resolvedPage === 'themes') {
      return 'تمام يا بطل! فتحتلك صفحة المظاهر والألوان دلوقتي عشان تختار الشكل والألوان اللي تريح عينك.';
    }
    return 'تمام! نفذت طلبك وفتحتلك القسم المطلوب دلوقتي.';
  }

  return 'تمام يا بطل! جهزتلك مهمة المذاكرة المطلوبة وضفتها في الجدول الذكي وغرفة المذاكرة عشان تبدأ فيها دلوقتي.';
}

export function describeWebsiteCommandStandardArabic(cmd: WebsiteControlCommand): string {
  return describeWebsiteCommandStrictEgyptian(cmd);
}

