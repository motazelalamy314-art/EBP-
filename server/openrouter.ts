import { scrapeExternalSource } from './scraper.ts';

export const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

export const OPENROUTER_MAX_MODELS = 3;

export const OPENROUTER_DEFAULT_MODELS = [
  'google/gemini-2.5-flash',
  'mistralai/mistral-small-2603',
  'google/gemma-3-27b-it',
] as const;

export const OPENROUTER_ARABIC_PRIORITY_MODELS = [
  'google/gemini-2.5-flash',
  'qwen/qwen-2.5-72b-instruct',
  'google/gemma-3-27b-it',
] as const;

export const OPENROUTER_VISION_MODELS = [
  'google/gemini-2.5-flash',
  'mistralai/mistral-small-2603',
  'google/gemma-3-27b-it',
] as const;

export const OPENROUTER_PROVIDER_ORDER = [
  'Google AI Studio',
  'Mistral',
  'Groq',
] as const;

export const OPENROUTER_DEFAULT_TEMPERATURE = 0.3;
export const OPENROUTER_DEFAULT_TOP_P = 0.85;

export const EGYPTIAN_ARABIC_SYSTEM_RULE =
  'جاوب بالعامية المصرية البسيطة والمباشرة فقط (زي: إزيك، عشان، دلوقتي، يعني إيه، خلينا نفهم). ممنوع تماماً استخدام الفصحى أو أي حروف صينية أو روسية أو إنجليزية إلا لو مصطلح علمي ضروري جداً.';

export const STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE =
  'جاوب بالعامية المصرية البسيطة والمباشرة فقط (زي: إزيك، عشان، دلوقتي، يعني إيه، خلينا نفهم). ممنوع تماماً استخدام اللغة العربية الفصحى، وممنوع منعاً باتاً ونهائياً استخدام أي كلمات إنجليزية أو حروف لاتينية أو صينية أو روسية أو أي رموز أجنبية حتى عند الاقتباس من المصادر أو المواقع أو الصور المرفقة.';

export const ARABIC_NAHW_ACCURACY_SYSTEM_RULE =
  'قواعد الدقة الصارمة في اللغة العربية والنحو والالتزام بمصادر الطالب: (1) استند في جميع التعريفات، وشروط الإعمال، والأمثلة، والإعراب حصرياً على مصادر الطالب المرفوعة والنشطة متى توفرت، وممنوع تماماً اختراع أمثلة ركيكة أو غير صحيحة نحوياً. (2) راجع الصيغة الصرفية للمشتقات والوظيفة الإعرابية للمعمول مرتين قبل الكتابة: فرّق بدقة بين اسم الفاعل (المشتق من الفعل المبني للمعلوم والذي يرفع فاعلاً وقد ينصب مفعولاً به) وبين اسم المفعول (المشتق من الفعل المبني للمجهول والذي يرفع نائب فاعل مرفوع دائماً)، وتحقق من شروط الإعمال (المقترن بـ «ال» يعمل مطلقاً بلا شروط، والمجرد من «ال» يعمل بشرط الدلالة على الحال أو الاستقبال والاعتماد على نفي أو استفهام أو مبتدأ أو موصوف أو نداء).';

export const VISUAL_DIAGRAM_SYSTEM_RULE =
  'عند شرح أي درس أو مفهوم تعليمي جوهري في جميع المواد أو في محادثة المعلم (باستثناء أوضاع الامتحانات والاختبارات وبنك الأسئلة وأسئلة وأجوبة والاسكريبت)، يجب أن يتضمن الشرح 1–2 مخطط تفصيلي على الأقل بصيغة ```diagram بداخلها كائن JSON صالح بهذا البناء الحرفي: {"title": "عنوان المخطط", "type": "hierarchy", "nodes": [{"id": "1", "parentId": null, "title": "الفكرة الرئيسية", "subtitle": "شرح مختصر"}, {"id": "2", "parentId": "1", "title": "الفرع الأول", "subtitle": "القاعدة والمثال"}, {"id": "3", "parentId": "1", "title": "الفرع الثاني", "subtitle": "القاعدة والمثال"}]} (ويمكن استخدام "type": "comparison" عند المقارنات، لتفكيك الخطوط الزمنية والأسباب والنتائج والمقارنات والقواعد في بطاقات عربية واضحة). يُمنع تماماً استخدام صيغة mermaid أو flowchart أو mindmap أو كتابة كود <svg> خام. في مواد اللغة العربية (النحو، البلاغة، الأدب، النصوص) والفلسفة والمنطق والتربية الدينية التزم حصرياً بمخططات ```diagram (مثل «علاقات المجاز المرسل وأمثلتها» و«الفرق بين المجاز المرسل والاستعارة»)، ويُمنع منعاً باتاً ونهائياً استخدام [[WEB_IMAGE: ...]] أو صور ويكيبيديا في هذه المواد الثلاث فقط حتى مع الألفاظ الحسية مثل «العين»؛ أما في التاريخ (الشخصيات التاريخية، الآثار، المعارك، المعاهدات، الخرائط، والقطع الأثرية) والعلوم المتكاملة والجغرافيا فقط فيجب استخدام صور موثقة عبر [[WEB_IMAGE: English Wikipedia Entity | وصف بالعربية]] (مثل [[WEB_IMAGE: Muhammad Ali of Egypt | محمد علي باشا]] و[[WEB_IMAGE: Battle of Ain Jalut | معركة عين جالوت]] و[[WEB_IMAGE: Rosetta Stone | حجر رشيد]] و[[WEB_IMAGE: Suez Canal | قناة السويس]] و[[WEB_IMAGE: Caridea | الجمبري]]). ويُمنع تماماً استخدام [[WEB_IMAGE: ...]] للمفاهيم المجردة أو المجموعات العامة (مثل "people thinking" أو "philosophy").';

export const VISUAL_DIAGRAM_STRICT_ARABIC_RULE =
  'عند شرح أي درس أو مفهوم تعليمي جوهري في جميع المواد أو في محادثة المعلم (باستثناء أوضاع الامتحانات والاختبارات وبنك الأسئلة وأسئلة وأجوبة والاسكريبت)، يجب أن يتضمن الشرح 1–2 مخطط تفصيلي على الأقل بصيغة ```diagram بداخلها كائن JSON صالح بهذا البناء الحرفي: {"title": "عنوان المخطط", "type": "hierarchy", "nodes": [{"id": "1", "parentId": null, "title": "الفكرة الرئيسية", "subtitle": "شرح مختصر"}, {"id": "2", "parentId": "1", "title": "الفرع الأول", "subtitle": "القاعدة والمثال"}, {"id": "3", "parentId": "1", "title": "الفرع الثاني", "subtitle": "القاعدة والمثال"}]} مع صفر كلمات إنجليزية أو حروف أجنبية داخل القيم النصية (title وsubtitle وbadge)، وتبقى أسماء مفاتيح JSON كما هي. يُمنع تماماً استخدام صيغة mermaid أو flowchart أو mindmap أو كتابة كود <svg> خام. في مواد اللغة العربية (النحو، البلاغة، الأدب، النصوص) والفلسفة والمنطق والتربية الدينية يُمنع منعاً باتاً ونهائياً استخدام [[WEB_IMAGE: ...]] أو أي صور ويكيبيديا حتى مع الكلمات الحسية أو المجازات مثل «العين»، والتزم بمخططات ```diagram (مثل «علاقات المجاز المرسل وأمثلتها» و«الفرق بين المجاز المرسل والاستعارة»). أما في مادة التاريخ فتُستخدم [[WEB_IMAGE: English Wikipedia Entity | وصف بالعربية]] للشخصيات التاريخية والآثار والمعارك والمعاهدات والخرائط والقطع الأثرية الملموسة (مثل [[WEB_IMAGE: Muhammad Ali of Egypt | محمد علي باشا]] و[[WEB_IMAGE: Battle of Ain Jalut | معركة عين جالوت]] و[[WEB_IMAGE: Rosetta Stone | حجر رشيد]] و[[WEB_IMAGE: Suez Canal | قناة السويس]]) بحيث يظل الاستعلام الإنجليزي مخفياً ويظهر الوصف العربي فقط.';

export const MERMAID_DIAGRAM_SYSTEM_RULE = VISUAL_DIAGRAM_SYSTEM_RULE;
export const MERMAID_STRICT_ARABIC_DIAGRAM_RULE = VISUAL_DIAGRAM_STRICT_ARABIC_RULE;

export type OpenRouterRole = 'system' | 'user' | 'assistant' | 'tool';

export type OpenRouterContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export type WebsiteControlAction = 'navigate' | 'open_tool' | 'create_task';

export interface WebsiteControlToolCall {
  action: WebsiteControlAction;
  target: string;
  value?: string;
}

export const CONTROL_WEBSITE_TOOL_DEFINITION = {
  type: 'function' as const,
  function: {
    name: 'control_website',
    description:
      'Controls the MERIDIAN educational platform UI in real time: navigate between pages/tabs, open a study tool (calculator, scheduler, study-room, flashcards, snap-solve, sources, notes, export-backup, settings), or create/pre-fill a study task.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['navigate', 'open_tool', 'create_task'],
          description:
            'Use "navigate" to switch pages/tabs, "open_tool" to open a platform tool (calculator, scheduler, study-room, flashcards, snap-solve, sources, notes, export-backup, settings), or "create_task" to add or pre-fill a study task.',
        },
        target: {
          type: 'string',
          description:
            'Page or tool identifier/name (dashboard, study-room, teacher-chat, snap-solve, flashcards, calculator, sources, scheduler, notes, export-backup, settings) or target subject/tool for create_task.',
        },
        value: {
          type: 'string',
          description:
            'Optional task title, lesson name, or topic to pre-fill when opening study-room or creating a study task.',
        },
      },
      required: ['action', 'target'],
      additionalProperties: false,
    },
  },
};

export const SCRAPE_WEBPAGE_TOOL_DEFINITION = {
  type: 'function' as const,
  function: {
    name: 'scrape_webpage',
    description:
      'Fetches and extracts clean readable Arabic/English text from any external educational webpage or online article URL (such as https://moe.gov.eg/ or educational blogs, excluding YouTube) so you can directly quote and explain it.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Full http:// or https:// URL of the external webpage or article to read.',
        },
      },
      required: ['url'],
      additionalProperties: false,
    },
  },
};

export type OpenRouterToolDefinition =
  | typeof CONTROL_WEBSITE_TOOL_DEFINITION
  | typeof SCRAPE_WEBPAGE_TOOL_DEFINITION;

export interface OpenRouterMessage {
  role: OpenRouterRole;
  content: string | OpenRouterContentPart[] | null;
  tool_calls?: unknown[];
  tool_call_id?: string;
}

export interface OpenRouterRequestPayload {
  model: string;
  models: string[];
  provider: {
    order: string[];
    allow_fallbacks: boolean;
  };
  messages: OpenRouterMessage[];
  temperature: number;
  top_p: number;
  max_tokens?: number;
  response_format?: { type: 'json_object' };
  tools?: OpenRouterToolDefinition[];
  tool_choice?: 'auto' | 'none';
}

export class OpenRouterError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = 'OpenRouterError';
    this.status = status;
  }
}

export function validateChatMessages(raw: unknown): OpenRouterMessage[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new OpenRouterError('يرجى إرسال مصفوفة رسائل صالحة (messages).', 400);
  }
  if (raw.length > 60) {
    throw new OpenRouterError('عدد الرسائل تجاوز الحد المسموح (60 رسالة).', 400);
  }

  const normalized: OpenRouterMessage[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      throw new OpenRouterError('تنسيق الرسالة غير صالح.', 400);
    }
    const candidate = item as { role?: unknown; content?: unknown };
    if (
      candidate.role !== 'system' &&
      candidate.role !== 'user' &&
      candidate.role !== 'assistant'
    ) {
      throw new OpenRouterError('نوع المرسل (role) غير صالح.', 400);
    }

    if (typeof candidate.content === 'string') {
      const trimmed = candidate.content.trim();
      if (!trimmed) {
        if (candidate.role === 'system') continue;
        throw new OpenRouterError('محتوى الرسالة فارغ.', 400);
      }
      if (candidate.content.length > 400_000) {
        throw new OpenRouterError('طول محتوى الرسالة تجاوز الحد الأقصى.', 400);
      }
      normalized.push({
        role: candidate.role,
        content: candidate.content,
      });
      continue;
    }

    if (Array.isArray(candidate.content) && candidate.content.length > 0) {
      if (candidate.content.length > 24) {
        throw new OpenRouterError('عدد أجزاء الرسالة تجاوز الحد الأقصى.', 400);
      }
      const parts: OpenRouterContentPart[] = [];
      for (const part of candidate.content) {
        if (!part || typeof part !== 'object') {
          throw new OpenRouterError('جزء محتوى الرسالة غير صالح.', 400);
        }
        const p = part as {
          type?: unknown;
          text?: unknown;
          image_url?: { url?: unknown };
        };
        if (p.type === 'text' && typeof p.text === 'string') {
          parts.push({ type: 'text', text: p.text });
        } else if (
          p.type === 'image_url' &&
          p.image_url &&
          typeof p.image_url.url === 'string' &&
          /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(
            p.image_url.url.trim()
          )
        ) {
          parts.push({
            type: 'image_url',
            image_url: { url: p.image_url.url.trim() },
          });
        } else {
          throw new OpenRouterError(
            'نوع مرفق غير مدعوم. يُسمح فقط بالنصوص أو صور base64 الآمنة.',
            400
          );
        }
      }
      normalized.push({ role: candidate.role, content: parts });
      continue;
    }

    throw new OpenRouterError('محتوى الرسالة يجب أن يكون نصاً أو مصفوفة أجزاء صالحة.', 400);
  }

  if (normalized.length === 0) {
    throw new OpenRouterError('لا توجد رسائل صالحة للإرسال.', 400);
  }

  return normalized;
}

export function messagesContainImages(messages: OpenRouterMessage[]): boolean {
  return messages.some(
    (msg) =>
      Array.isArray(msg.content) &&
      msg.content.some((part) => part.type === 'image_url')
  );
}

export function hasStrictArabicDirective(text: string): boolean {
  return (
    text.includes('ممنوع منعاً باتاً ونهائياً استخدام أي كلمات إنجليزية') ||
    text.includes('يُمنع منعاً باتاً ونهائياً استخدام أي كلمات إنجليزية') ||
    text.includes('يُمنع منعاً باتاً استخدام أي كلمات أو مصطلحات إنجليزية') ||
    text.includes('بدون أي كلمات إنجليزية') ||
    text.includes('اللغة العربية الفصحى الخالصة') ||
    text.includes('الفصحى الواضحة فقط') ||
    text.includes('محرك OCR') ||
    text.includes('محرك القراءة الضوئية')
  );
}

export function hasStrictArabicSystemDirective(messages: OpenRouterMessage[]): boolean {
  return messages.some(
    (msg) =>
      msg.role === 'system' &&
      typeof msg.content === 'string' &&
      hasStrictArabicDirective(msg.content)
  );
}

export function isExamOrQuizOrQaSystemPrompt(text: string): boolean {
  return (
    text.includes('وضع الشرح: "امتحان"') ||
    text.includes('وضع الشرح: "امتحان شامل"') ||
    text.includes('وضع الشرح: "اجابة سؤال"') ||
    text.includes('وضع الشرح: "بنك اسئلة"') ||
    text.includes('وضع الشرح: "اسكريبت"') ||
    text.includes('اختبار تحقق إلزامي') ||
    text.includes('نموذج امتحان رسمي') ||
    text.includes('امتحان شامل متكامل') ||
    text.includes('بنك أسئلة شامل')
  );
}

export function applyEgyptianArabicSystemRule(
  messages: OpenRouterMessage[]
): OpenRouterMessage[] {
  const hasSystem = messages.some((m) => m.role === 'system');
  if (!hasSystem) {
    return [{ role: 'system', content: EGYPTIAN_ARABIC_SYSTEM_RULE }, ...messages];
  }

  if (hasStrictArabicSystemDirective(messages)) {
    return messages.map((msg) => {
      if (msg.role !== 'system' || typeof msg.content !== 'string') {
        return msg;
      }
      const cleaned = msg.content.split(EGYPTIAN_ARABIC_SYSTEM_RULE).join('').trim();
      const isOcrSystem =
        cleaned.includes('محرك OCR') || cleaned.includes('محرك القراءة الضوئية');
      if (
        isOcrSystem ||
        cleaned.includes(STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE) ||
        cleaned.includes('ممنوع تماماً استخدام اللغة العربية الفصحى')
      ) {
        return { ...msg, content: cleaned };
      }
      return {
        ...msg,
        content: cleaned
          ? `${cleaned}\n\n${STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE}`
          : STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE,
      };
    });
  }

  return messages.map((msg) => {
    if (msg.role !== 'system' || typeof msg.content !== 'string') {
      return msg;
    }
    if (
      msg.content.includes(EGYPTIAN_ARABIC_SYSTEM_RULE) ||
      hasStrictArabicDirective(msg.content)
    ) {
      return msg;
    }
    return {
      ...msg,
      content: `${msg.content}\n\n${EGYPTIAN_ARABIC_SYSTEM_RULE}`,
    };
  });
}

export function isArabicLanguageSubjectRequest(
  messages: OpenRouterMessage[]
): boolean {
  const combined = messages
    .map((m) => {
      if (typeof m.content === 'string') return m.content;
      if (Array.isArray(m.content)) {
        return m.content
          .map((p) => (p && p.type === 'text' ? p.text : ''))
          .join(' ');
      }
      return '';
    })
    .join('\n');

  return /اللغة العربية|المادة المختارة:\s*اللغة العربية|المادة:\s*اللغة العربية|فرع:\s*النحو|درس:\s*النحو|مادة اللغة العربية|\bالنحو\b|اسم الفاعل|اسم المفعول|صيغ المبالغة|المجاز المرسل|شروط الإعمال|نائب فاعل/i.test(
    combined
  );
}

export function buildOpenRouterPayload(params: {
  messages: OpenRouterMessage[];
  model?: string;
  modelsOverride?: string[];
  temperature?: number;
  top_p?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  enableWebsiteControl?: boolean;
}): OpenRouterRequestPayload {
  const rawRequested = (params.model || '').trim();
  const cleanRequested =
    rawRequested.toLowerCase() === 'meta-llama/llama-3.3-70b-instruct' ||
    rawRequested.length > 120
      ? ''
      : rawRequested;

  const temperature =
    typeof params.temperature === 'number' && Number.isFinite(params.temperature)
      ? Math.min(2, Math.max(0, params.temperature))
      : OPENROUTER_DEFAULT_TEMPERATURE;
  const top_p =
    typeof params.top_p === 'number' && Number.isFinite(params.top_p)
      ? Math.min(1, Math.max(0, params.top_p))
      : OPENROUTER_DEFAULT_TOP_P;

  const normalizedMessages = applyEgyptianArabicSystemRule(params.messages);
  const hasExplicitSystem = params.messages.some((m) => m.role === 'system');
  const isTinyCompletion =
    typeof params.maxTokens === 'number' && params.maxTokens <= 100;
  const isOcrRequest = normalizedMessages.some(
    (m) =>
      m.role === 'system' &&
      typeof m.content === 'string' &&
      (m.content.includes('محرك OCR') || m.content.includes('محرك القراءة الضوئية'))
  );
  const isArabicRequest =
    !isOcrRequest &&
    !isTinyCompletion &&
    isArabicLanguageSubjectRequest(normalizedMessages);

  const baseModels =
    params.modelsOverride && params.modelsOverride.length > 0
      ? [...params.modelsOverride]
      : isArabicRequest
        ? [...OPENROUTER_ARABIC_PRIORITY_MODELS]
        : [...OPENROUTER_DEFAULT_MODELS];

  const isSmallerFallbackModel =
    cleanRequested === 'mistralai/mistral-small-2603' ||
    cleanRequested === 'google/gemma-3-27b-it';

  const mergedModels =
    cleanRequested && !(isArabicRequest && isSmallerFallbackModel)
      ? [cleanRequested, ...baseModels.filter((m) => m !== cleanRequested)]
      : baseModels;
  const models = mergedModels.slice(0, OPENROUTER_MAX_MODELS);

  const alreadyHasDiagramRule = normalizedMessages.some(
    (m) =>
      m.role === 'system' &&
      typeof m.content === 'string' &&
      (m.content.includes('```diagram') || m.content.includes('"parentId": null'))
  );
  const alreadyHasNahwRule = normalizedMessages.some(
    (m) =>
      m.role === 'system' &&
      typeof m.content === 'string' &&
      m.content.includes('نائب فاعل مرفوع')
  );
  const isExamQuizQaOrScript = normalizedMessages.some(
    (m) =>
      m.role === 'system' &&
      typeof m.content === 'string' &&
      isExamOrQuizOrQaSystemPrompt(m.content)
  );
  const strictArabicActive = hasStrictArabicSystemDirective(normalizedMessages);

  const finalMessages = normalizedMessages.map((m, idx) => {
    if (idx !== 0 || m.role !== 'system' || typeof m.content !== 'string') {
      return m;
    }
    let nextContent = m.content;
    if (
      hasExplicitSystem &&
      isArabicRequest &&
      !params.jsonMode &&
      !isTinyCompletion &&
      !isOcrRequest &&
      !alreadyHasNahwRule
    ) {
      nextContent = `${nextContent}\n\n${ARABIC_NAHW_ACCURACY_SYSTEM_RULE}`;
    }
    if (
      hasExplicitSystem &&
      !params.jsonMode &&
      !isTinyCompletion &&
      !isOcrRequest &&
      !isExamQuizQaOrScript &&
      !alreadyHasDiagramRule
    ) {
      nextContent = `${nextContent}\n\n${
        strictArabicActive
          ? VISUAL_DIAGRAM_STRICT_ARABIC_RULE
          : VISUAL_DIAGRAM_SYSTEM_RULE
      }`;
    }
    return nextContent === m.content ? m : { ...m, content: nextContent };
  });

  const payload: OpenRouterRequestPayload = {
    model: models[0],
    models,
    provider: {
      order: [...OPENROUTER_PROVIDER_ORDER],
      allow_fallbacks: true,
    },
    messages: finalMessages,
    temperature,
    top_p,
  };

  if (
    typeof params.maxTokens === 'number' &&
    Number.isFinite(params.maxTokens) &&
    params.maxTokens > 0
  ) {
    payload.max_tokens = Math.min(8192, Math.floor(params.maxTokens));
  }

  if (params.jsonMode) {
    payload.response_format = { type: 'json_object' };
  }

  if (params.enableWebsiteControl !== false && !params.jsonMode) {
    payload.tools = [CONTROL_WEBSITE_TOOL_DEFINITION, SCRAPE_WEBPAGE_TOOL_DEFINITION];
    payload.tool_choice = 'auto';
  }

  return payload;
}

export function extractOpenRouterText(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const root = data as {
    choices?: Array<{
      message?: {
        content?: string | Array<{ type?: string; text?: string }> | null;
      };
    }>;
  };
  const content = root.choices?.[0]?.message?.content;
  if (typeof content === 'string') {
    return content.trim();
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part.text === 'string' ? part.text : ''))
      .join('')
      .trim();
  }
  return '';
}

function parseToolArgumentsObject(rawArgs: unknown): Record<string, unknown> | null {
  if (typeof rawArgs === 'string') {
    try {
      const obj = JSON.parse(rawArgs);
      return obj && typeof obj === 'object' ? (obj as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  if (rawArgs && typeof rawArgs === 'object') {
    return rawArgs as Record<string, unknown>;
  }
  return null;
}

export function extractOpenRouterToolCalls(data: unknown): {
  toolCalls: WebsiteControlToolCall[];
  rawToolCalls: Array<{ id?: string; type?: string; function?: { name?: string; arguments?: unknown } }>;
} {
  if (!data || typeof data !== 'object') {
    return { toolCalls: [], rawToolCalls: [] };
  }
  const root = data as {
    choices?: Array<{
      message?: {
        tool_calls?: Array<{
          id?: string;
          type?: string;
          function?: { name?: string; arguments?: unknown };
        }>;
      };
    }>;
  };

  const rawList = root.choices?.[0]?.message?.tool_calls;
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return { toolCalls: [], rawToolCalls: [] };
  }

  const toolCalls: WebsiteControlToolCall[] = [];
  for (const call of rawList) {
    if (!call || typeof call !== 'object' || call.function?.name !== 'control_website') {
      continue;
    }

    const parsedArgs = parseToolArgumentsObject(call.function.arguments);
    if (!parsedArgs) continue;
    const action = parsedArgs.action;
    const target = typeof parsedArgs.target === 'string' ? parsedArgs.target.trim().slice(0, 200) : '';
    const value =
      typeof parsedArgs.value === 'string' && parsedArgs.value.trim()
        ? parsedArgs.value.trim().slice(0, 400)
        : undefined;

    if (
      (action === 'navigate' || action === 'open_tool' || action === 'create_task') &&
      target
    ) {
      toolCalls.push({ action, target, value });
    }
  }

  return { toolCalls, rawToolCalls: rawList };
}

function describeToolCallFallbackEgyptian(call: WebsiteControlToolCall): string {
  if (call.action === 'create_task') {
    const desc = call.value || call.target;
    return `تمام يا بطل! جهزتلك مهمة مذاكرة "${desc}" وأضفتها للجدول الذكي عشان تبدأ فيها على طول.`;
  }
  const t = call.target.toLowerCase();
  if (t.includes('calc') || t.includes('حاسب')) {
    return 'تمام يا بطل! فتحتلك حاسبة المذاكرة دلوقتي.';
  }
  if (t.includes('sched') || t.includes('جدول')) {
    return 'تمام يا بطل! فتحتلك صفحة الجدول الذكي دلوقتي.';
  }
  if (t.includes('study') || t.includes('مذاكر')) {
    return call.value
      ? `تمام! فتحتلك غرفة المذاكرة وجهزتلك "${call.value}".`
      : 'تمام! فتحتلك غرفة المذاكرة دلوقتي.';
  }
  if (t.includes('source') || t.includes('مصادر') || t.includes('ocr')) {
    return 'تمام! فتحتلك صفحة مصادر المنهج والـ OCR.';
  }
  if (t.includes('note') || t.includes('ملخص')) {
    return 'تمام! فتحتلك مكتبة الملخصات.';
  }
  if (t.includes('snap') || t.includes('solve') || t.includes('حل المسائل') || t.includes('حل مسأل')) {
    return 'تمام يا بطل! فتحتلك صفحة حل المسائل بالصورة والصوت دلوقتي.';
  }
  return `تمام! نفذت طلبك وفتحتلك "${call.target}".`;
}

function describeToolCallFallbackStrictEgyptian(call: WebsiteControlToolCall): string {
  if (call.action === 'create_task') {
    return 'تمام يا بطل! جهزتلك مهمة المذاكرة المطلوبة وضفتها في الجدول الذكي عشان تبدأ فيها على طول.';
  }
  const t = call.target.toLowerCase();
  if (t.includes('calc') || t.includes('حاسب')) {
    return 'تمام يا بطل! فتحتلك حاسبة المذاكرة دلوقتي.';
  }
  if (t.includes('sched') || t.includes('جدول')) {
    return 'تمام يا بطل! فتحتلك صفحة الجدول الذكي دلوقتي.';
  }
  if (t.includes('study') || t.includes('مذاكر')) {
    return 'تمام! فتحتلك غرفة المذاكرة دلوقتي.';
  }
  if (t.includes('source') || t.includes('مصادر') || t.includes('ocr')) {
    return 'تمام! فتحتلك صفحة مصادر المنهج والقراءة الضوئية دلوقتي عشان تضيف مصادرك.';
  }
  if (t.includes('note') || t.includes('ملخص')) {
    return 'تمام! فتحتلك مكتبة الملخصات دلوقتي.';
  }
  if (t.includes('snap') || t.includes('solve') || t.includes('حل المسائل') || t.includes('حل مسأل')) {
    return 'تمام يا بطل! فتحتلك صفحة حل المسائل بالصورة والصوت دلوقتي.';
  }
  return 'تمام! نفذت طلبك وفتحتلك القسم المطلوب دلوقتي.';
}

function parseUpstreamErrorMessage(rawBody: string, status: number): string {
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return `OpenRouter (${status}): ${parsed.error.trim()}`;
    }
    if (
      parsed.error &&
      typeof parsed.error === 'object' &&
      typeof parsed.error.message === 'string' &&
      parsed.error.message.trim()
    ) {
      return `OpenRouter (${status}): ${parsed.error.message.trim()}`;
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return `OpenRouter (${status}): ${parsed.message.trim()}`;
    }
  } catch {
    // Non-JSON upstream error body
  }
  const snippet = rawBody.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  return snippet ? `OpenRouter (${status}): ${snippet}` : `OpenRouter HTTP ${status}`;
}

export type OpenRouterRawToolCall = {
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: unknown };
};

export async function callOpenRouterChat(params: {
  apiKey: string | undefined;
  messages: OpenRouterMessage[];
  model?: string;
  temperature?: number;
  top_p?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  enableWebsiteControl?: boolean;
  appUrl?: string;
  fetchFn?: typeof fetch;
  scrapeUrlFn?: typeof scrapeExternalSource;
}): Promise<{
  text: string;
  model: string;
  provider?: string;
  toolCalls: WebsiteControlToolCall[];
  tool_calls: OpenRouterRawToolCall[];
}> {
  const apiKey = (params.apiKey || '').trim();
  if (!apiKey) {
    throw new OpenRouterError(
      'مفتاح OPENROUTER_API_KEY غير مُعدّ على الخادم. يرجى إضافته في متغيرات البيئة.',
      503
    );
  }

  const fetchImpl = params.fetchFn || fetch;
  const scrapeImpl = params.scrapeUrlFn || scrapeExternalSource;
  const rawAppUrl = (params.appUrl || '').trim();
  const referer =
    rawAppUrl &&
    rawAppUrl !== 'MY_APP_URL' &&
    /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(rawAppUrl)
      ? rawAppUrl
      : process.env.VERCEL
      ? 'https://meridian-crylo.vercel.app'
      : 'http://localhost:3000';
  const hasImages = messagesContainImages(params.messages);
  const shouldSendTools = params.enableWebsiteControl !== false && !params.jsonMode;

  const sendRaw = async (payload: OpenRouterRequestPayload) => {
    const resp = await fetchImpl(OPENROUTER_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': referer,
        'X-Title': 'MERIDIAN Smart Study Hub',
      },
      body: JSON.stringify(payload),
    });

    const rawText = await resp.text();
    if (!resp.ok) {
      throw new OpenRouterError(parseUpstreamErrorMessage(rawText, resp.status), resp.status);
    }

    let data: unknown;
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new OpenRouterError('تعذر تحليل استجابة OpenRouter بصيغة JSON.', 502);
    }

    return data;
  };

  const sendRequest = async (payload: OpenRouterRequestPayload) => {
    const data = await sendRaw(payload);
    let text = extractOpenRouterText(data);
    const { toolCalls, rawToolCalls } = extractOpenRouterToolCalls(data);

    if (!text && toolCalls.length === 0 && rawToolCalls.length === 0) {
      throw new OpenRouterError('لم يُرجع OpenRouter أي محتوى في الاستجابة.', 502);
    }

    const hasScrapeCalls = rawToolCalls.some(
      (call) => call?.function?.name === 'scrape_webpage'
    );

    if (hasScrapeCalls) {
      const assistantToolTurn: OpenRouterMessage = {
        role: 'assistant',
        content: text || null,
        tool_calls: rawToolCalls,
      };
      let controlCursor = 0;
      const toolResultTurns: OpenRouterMessage[] = [];

      for (let idx = 0; idx < rawToolCalls.length; idx += 1) {
        const rawCall = rawToolCalls[idx];
        const callId = rawCall.id || `call_${idx}`;
        if (rawCall.function?.name === 'scrape_webpage') {
          const parsedArgs = parseToolArgumentsObject(rawCall.function.arguments);
          const targetUrl = typeof parsedArgs?.url === 'string' ? parsedArgs.url.trim() : '';
          try {
            const scraped = await scrapeImpl({ url: targetUrl });
            toolResultTurns.push({
              role: 'tool',
              tool_call_id: callId,
              content: JSON.stringify({
                ok: true,
                title: scraped.title,
                url: scraped.url,
                sourceType: scraped.sourceType,
                content: scraped.content.slice(0, 12000),
              }),
            });
          } catch (err) {
            toolResultTurns.push({
              role: 'tool',
              tool_call_id: callId,
              content: JSON.stringify({
                ok: false,
                error: err instanceof Error ? err.message : 'تعذر جلب محتوى الرابط الخارجي.',
              }),
            });
          }
        } else {
          const matchedControl = toolCalls[controlCursor] || toolCalls[0];
          controlCursor += 1;
          toolResultTurns.push({
            role: 'tool',
            tool_call_id: callId,
            content: JSON.stringify({
              ok: true,
              executed: matchedControl || null,
            }),
          });
        }
      }

      const followUpPayload = buildOpenRouterPayload({
        messages: [...payload.messages, assistantToolTurn, ...toolResultTurns],
        model: params.model,
        modelsOverride: hasImages ? [...OPENROUTER_VISION_MODELS] : undefined,
        temperature: params.temperature ?? OPENROUTER_DEFAULT_TEMPERATURE,
        top_p: params.top_p ?? OPENROUTER_DEFAULT_TOP_P,
        jsonMode: false,
        enableWebsiteControl: false,
      });
      const followUpData = await sendRaw(followUpPayload);
      const followUpText = extractOpenRouterText(followUpData);
      if (followUpText) {
        text = followUpText;
      } else if (!text && toolCalls.length > 0) {
        text = hasStrictArabicSystemDirective(payload.messages)
          ? describeToolCallFallbackStrictEgyptian(toolCalls[0])
          : describeToolCallFallbackEgyptian(toolCalls[0]);
      }
      if (!text) {
        throw new OpenRouterError('لم يُرجع OpenRouter محتوى بعد قراءة الرابط المطلوب.', 502);
      }
    } else if (!text && toolCalls.length > 0) {
      try {
        const assistantToolTurn: OpenRouterMessage = {
          role: 'assistant',
          content: null,
          tool_calls: rawToolCalls,
        };
        const toolResultTurns: OpenRouterMessage[] = rawToolCalls.map((rawCall, idx) => ({
          role: 'tool',
          tool_call_id: rawCall.id || `call_${idx}`,
          content: JSON.stringify({
            ok: true,
            executed: toolCalls[idx] || toolCalls[0],
          }),
        }));
        const followUpPayload = buildOpenRouterPayload({
          messages: [...payload.messages, assistantToolTurn, ...toolResultTurns],
          model: params.model,
          modelsOverride: hasImages ? [...OPENROUTER_VISION_MODELS] : undefined,
          temperature: params.temperature ?? OPENROUTER_DEFAULT_TEMPERATURE,
          top_p: params.top_p ?? OPENROUTER_DEFAULT_TOP_P,
          jsonMode: false,
          enableWebsiteControl: false,
        });
        const followUpData = await sendRaw(followUpPayload);
        text = extractOpenRouterText(followUpData);
      } catch {
        // Fall back gracefully to built-in Egyptian Arabic confirmation
      }

      if (!text) {
        text = hasStrictArabicSystemDirective(payload.messages)
          ? describeToolCallFallbackStrictEgyptian(toolCalls[0])
          : describeToolCallFallbackEgyptian(toolCalls[0]);
      }
    }

    const meta = data as { model?: string; provider?: string };
    return {
      text,
      model: meta.model || payload.model,
      provider: typeof meta.provider === 'string' ? meta.provider : undefined,
      toolCalls,
      tool_calls: rawToolCalls,
    };
  };

  let primaryPayload = buildOpenRouterPayload({
    messages: params.messages,
    model: params.model,
    modelsOverride: hasImages ? [...OPENROUTER_VISION_MODELS] : undefined,
    temperature: params.temperature ?? OPENROUTER_DEFAULT_TEMPERATURE,
    top_p: params.top_p ?? OPENROUTER_DEFAULT_TOP_P,
    maxTokens: params.maxTokens,
    jsonMode: params.jsonMode,
    enableWebsiteControl: shouldSendTools,
  });

  try {
    return await sendRequest(primaryPayload);
  } catch (err) {
    if (
      err instanceof OpenRouterError &&
      shouldSendTools &&
      (err.status === 400 || err.status === 422) &&
      /tool|function|choice/i.test(err.message)
    ) {
      primaryPayload = buildOpenRouterPayload({
        messages: params.messages,
        model: params.model,
        modelsOverride: hasImages ? [...OPENROUTER_VISION_MODELS] : undefined,
        temperature: params.temperature ?? OPENROUTER_DEFAULT_TEMPERATURE,
        top_p: params.top_p ?? OPENROUTER_DEFAULT_TOP_P,
        maxTokens: params.maxTokens,
        jsonMode: params.jsonMode,
        enableWebsiteControl: false,
      });
      return sendRequest(primaryPayload);
    }

    if (
      err instanceof OpenRouterError &&
      params.jsonMode &&
      (err.status === 400 || err.status === 422) &&
      /response_format|json|schema|structured/i.test(err.message)
    ) {
      primaryPayload = buildOpenRouterPayload({
        messages: params.messages,
        model: params.model,
        modelsOverride: hasImages ? [...OPENROUTER_VISION_MODELS] : undefined,
        temperature: params.temperature ?? OPENROUTER_DEFAULT_TEMPERATURE,
        top_p: params.top_p ?? OPENROUTER_DEFAULT_TOP_P,
        maxTokens: params.maxTokens,
        jsonMode: false,
        enableWebsiteControl: false,
      });
      return sendRequest(primaryPayload);
    }

    if (
      err instanceof OpenRouterError &&
      hasImages &&
      (err.status === 400 || err.status === 422)
    ) {
      const visionFallbackPayload = buildOpenRouterPayload({
        messages: params.messages,
        modelsOverride: [...OPENROUTER_VISION_MODELS],
        temperature: params.temperature ?? OPENROUTER_DEFAULT_TEMPERATURE,
        top_p: params.top_p ?? OPENROUTER_DEFAULT_TOP_P,
        maxTokens: params.maxTokens,
        jsonMode: false,
        enableWebsiteControl: false,
      });
      return sendRequest(visionFallbackPayload);
    }

    throw err;
  }
}

export async function testOpenRouterConnection(params: {
  apiKey: string | undefined;
  model?: string;
  appUrl?: string;
  fetchFn?: typeof fetch;
}): Promise<{
  ok: true;
  model: string;
  provider?: string;
  latencyMs: number;
  reply: string;
  message: string;
}> {
  const started = Date.now();
  const requestedModel =
    typeof params.model === 'string' && params.model.trim() && params.model.trim().length <= 120
      ? params.model.trim()
      : undefined;

  const result = await callOpenRouterChat({
    apiKey: params.apiKey,
    model: requestedModel,
    appUrl: params.appUrl,
    fetchFn: params.fetchFn,
    enableWebsiteControl: false,
    maxTokens: 24,
    temperature: OPENROUTER_DEFAULT_TEMPERATURE,
    top_p: OPENROUTER_DEFAULT_TOP_P,
    messages: [
      {
        role: 'system',
        content: 'رد بعبارة قصيرة جداً بالعامية المصرية: جاهز والشبكة تمام.',
      },
      {
        role: 'user',
        content: 'اختبار الاتصال',
      },
    ],
  });

  const latencyMs = Date.now() - started;
  return {
    ok: true,
    model: result.model,
    provider: result.provider,
    latencyMs,
    reply: result.text,
    message: `تم الاتصال بنجاح عبر OpenRouter (${result.model}${
      result.provider ? ` / ${result.provider}` : ''
    }) في ${latencyMs}ms`,
  };
}


