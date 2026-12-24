import { scrapeExternalSource } from './scraper.ts';

export const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

export const OPENROUTER_MAX_MODELS = 3;
export const OPENROUTER_DEFAULT_MAX_TOKENS = 4096;
export const OPENROUTER_MAX_ALLOWED_TOKENS = 8192;

export const OPENROUTER_VERIFIED_FREE_MODELS = [
  'openrouter/free',
  'google/gemma-3-27b-it:free',
  'meta-llama/llama-3.3-70b-instruct:free',
  'mistralai/mistral-small-3.1-24b-instruct:free',
  'qwen/qwen3-235b-a22b:free',
] as const;

export const OPENROUTER_DEFAULT_MODELS = [
  'openrouter/free',
  'google/gemma-3-27b-it:free',
  'meta-llama/llama-3.3-70b-instruct:free',
] as const;

export const OPENROUTER_ARABIC_PRIORITY_MODELS = [
  'qwen/qwen3-235b-a22b:free',
  'google/gemma-3-27b-it:free',
  'openrouter/free',
] as const;

export const OPENROUTER_VISION_MODELS = [
  'google/gemma-3-27b-it:free',
  'mistralai/mistral-small-3.1-24b-instruct:free',
  'openrouter/free',
] as const;

export const OPENROUTER_SNAP_SOLVE_MODELS = [
  'meta-llama/llama-3.3-70b-instruct:free',
  'google/gemma-3-27b-it:free',
  'qwen/qwen3-235b-a22b:free',
] as const;

export const OPENROUTER_PROVIDER_ORDER = [
  'Google AI Studio',
  'Mistral',
  'Groq',
] as const;

export const OPENROUTER_DEFAULT_TEMPERATURE = 0.3;
export const OPENROUTER_DEFAULT_TOP_P = 0.85;

export const STRICT_ARABIC_ONLY_SUBJECTS = [
  'اللغة العربية',
  'الفلسفة والمنطق',
  'التاريخ',
  'التربية الدينية',
] as const;

export const EGYPTIAN_ARABIC_SYSTEM_RULE =
  'جاوب بالعامية المصرية البسيطة والمباشرة فقط (زي: إزيك، عشان، دلوقتي، يعني إيه، خلينا نفهم). ممنوع تماماً استخدام الفصحى أو أي حروف صينية أو روسية، ومع ذلك حافظ دائماً في المواد العلمية والرياضية والبرمجية واللغات الأجنبية على إقران المصطلحات العلمية والأكواد واللغات الأصلية بصيغتها الإنجليزية أو الألمانية مع الشرح المصري.';

export const STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE =
  'جاوب بالعامية المصرية البسيطة والمباشرة فقط (زي: إزيك، عشان، دلوقتي، يعني إيه، خلينا نفهم). ممنوع تماماً استخدام اللغة العربية الفصحى، وممنوع منعاً باتاً ونهائياً استخدام أي كلمات إنجليزية أو حروف لاتينية أو صينية أو روسية أو أي رموز أجنبية حتى عند الاقتباس من المصادر أو المواقع أو الصور المرفقة.';

export const ARABIC_NAHW_ACCURACY_SYSTEM_RULE =
  'قواعد الدقة الصارمة في اللغة العربية والنحو والالتزام بمصادر الطالب: (1) استند في جميع التعريفات، وشروط الإعمال، والأمثلة، والإعراب حصرياً على مصادر الطالب المرفوعة والنشطة متى توفرت، وممنوع تماماً اختراع أمثلة ركيكة أو غير صحيحة نحوياً. (2) راجع الصيغة الصرفية للمشتقات والوظيفة الإعرابية للمعمول مرتين قبل الكتابة: فرّق بدقة بين اسم الفاعل (المشتق من الفعل المبني للمعلوم والذي يرفع فاعلاً وقد ينصب مفعولاً به) وبين اسم المفعول (المشتق من الفعل المبني للمجهول والذي يرفع نائب فاعل مرفوع دائماً)، وتحقق من شروط الإعمال (المقترن بـ «ال» يعمل مطلقاً بلا شروط، والمجرد من «ال» يعمل بشرط الدلالة على الحال أو الاستقبال والاعتماد على نفي أو استفهام أو مبتدأ أو موصوف أو نداء). (3) اكتب كل جملة مثال عربية (خاصةً مع التشكيل) داخل علامات التنصيص أو الأقواس بمسافة طبيعية واضحة واحدة بين كل كلمة والتي تليها وعلامات ترقيم سليمة (مثل: «الممنوح الطالبُ جائزةً» و«أمميّز الكتابُ محتواه» — ممنوع إلصاق الكلمات مثل «الممنوحالطالبُجائزةً» وممنوع إحاطة الجمل العربية بعلامات المعادلات أو الدولار). (4) قبل كتابة أي سؤال «علل» أو «ماذا يحدث إذا» (مثل السؤال عن سبب كون كلمة مرفوعة أو منصوبة)، راجع وتأكد حرفياً أن الكلمة المستهدفة موجودة فعلياً بنصّها داخل جملة المثال المرفقة بها — ممنوع تماماً السؤال عن كلمة مفقودة غير موجودة في المثال (مثل السؤال عن «أثره» إن لم ترد في المثال).';

export const HUMANITIES_TERM_ACCURACY_SYSTEM_RULE =
  'قواعد دقة المصطلحات المنهجية العربية (التزام إلزامي): راجع كل مصطلح من مصطلحات المنهج المصري حرفياً قبل كتابته والتزم بالنص الدقيق للمصادر المرفوعة دون تحريف أو اختراع مصطلحات بديلة. في الفلسفة والمنطق مثلاً، اكتب بدقة تامة: «القابلية للاستهواء» (ممنوع تماماً «القابلية للاستواء»)، و«التعصب والتطرف» (ممنوع تماماً اختراع «تطرف المعرفة»)، و«تغليب العاطفة على العقل»، و«التسرع في إصدار الأحكام»، و«عدم الدقة في استخدام اللغة»، و«نقص المعلومات»، و«الهيمنة والسيطرة»، و«صعوبة المشكلة». لا تنسب أي مصطلح غير موجود في الدرس، ولا تغيّر حروف المصطلح المنهجي أبداً.';

export const SNAP_SOLVE_VERIFICATION_SYSTEM_RULE =
  'قواعد التحقق الزمني والمنهجي الصامت قبل الإجابة (إلزامي حتى في وضع حل بسرعه): (1) راجع ذهنياً وبصمت جميع الاختيارات الأربعة ورتّبها زمنياً وفق كتاب وزارة التربية والتعليم المصرية، وتحقق من أقدم حدث أو أدق نص منهجي يطابق صيغة السؤال قبل كتابة الإجابة النهائية والتعليل. (2) قاعدة التمييز الدقيق بين «أول ظهور / بداية» وبين «أول معركة / ذروة»: في منهج التاريخ المصري (أولى ثانوي)، يجب التفريق بدقة بين أول ظهور للأسطول البحري في مصر الفرعونية (عصر الدولة القديمة / بناة الأهرام في عهد الملك سنفرو الذي أرسل أسطولاً من 40 سفينة لجلب خشب الأرز من فينيقيا) وبين أول معركة بحرية (عصر الدولة الحديثة / المجد الحربي في عهد رمسيس الثالث ضد شعوب البحر)، وينطبق نفس التمييز الدقيق بين البداية والذروة في الفلسفة واللغة العربية والعلوم.';

const SNAP_SOLVE_STRONG_EXPLICIT_MODELS = new Set<string>([
  'meta-llama/llama-3.3-70b-instruct:free',
  'qwen/qwen3-235b-a22b:free',
]);

export const CLEAN_CITATION_AND_EQUATION_RULE =
  'قواعد نظافة الاستشهاد بالمصادر وسلامة المعادلات (إلزامية): (1) ممنوع منعاً باتاً حشو وسوم المصادر الداخلية الخام مثل [مصدر كتاب مصور OCR: ...] أو [... OCR مصدر كتاب مصور] أو [مصدر فيديو يوتيوب: ...] أو معرفات اليوتيوب العشوائية مثل zaqwp-8MPk أو الروابط الخام وسط جمل الشرح؛ اكتب الشرح بالعامية المصرية السلسة والمسترسلة بدون مقاطعة، وضع المراجع بصيغة مقروءة نظيفة (مثل: المعاصر - ص 283 أو فيديو الشرح - دقيقة 02:15) فقط في نهاية الأقسام أو في قسم ختامي مختصر بعنوان ## المصادر المستخدمة في الشرح بأسفل الدرس. (2) في المواد العلمية والرياضية، راجع كل معادلة واكتبها بصيغة LaTeX سليمة محاطة بعلامتي $...$ أو $$...$$ (مثل \\frac{AB}{AC} و \\sqrt{x} و $V = f \\cdot \\lambda$ و $t_F = (1.8 \\times t_C) + 32$ و $T_K = t_C + 273$) بعلامة التساوي (=) الصحيحة، وممنوع تماماً استبدال علامة التساوي (=) بعلامة (-) أو (—)، وعند كتابة أي معادلة LaTeX داخل كائن JSON في مخطط ```diagram يجب مضاعفة الشرطة المائلة العكسية دائماً (\\\\frac و \\\\sqrt و \\\\times و \\\\theta و \\\\text) حتى لا يتحول \\f إلى حرف تحكم ويفقد الأمر شكله.';

export const CLEAN_CITATION_STRICT_ARABIC_RULE =
  'قاعدة نظافة الاستشهاد بالمصادر: ممنوع منعاً باتاً حشو وسوم المصادر الداخلية الخام أو أي معرفات أو روابط أجنبية وسط جمل الشرح؛ اكتب الشرح بالعامية المصرية السلسة والمسترسلة بدون مقاطعة، وضع المراجع العربية المقروءة النظيفة (مثل: كتاب الوزارة - صفحة 26 أو فيديو الشرح - دقيقة 04:15) فقط في نهاية الأقسام أو في قسم ختامي مختصر بعنوان ## المصادر المستخدمة في الشرح بأسفل الدرس.';

export const ENGLISH_CLEAN_CITATION_AND_EQUATION_RULE =
  'Citation & Equation Hygiene (Mandatory): (1) Never inject raw internal OCR tags, video IDs, or URLs inside prose; place clean readable citations (e.g., Textbook - p. 52) only at section ends or under a short "## Sources Used" footer. (2) Write every formula in clean LaTeX ($...$ or $$...$$) with accurate equals signs (=) and operators (e.g., $\\frac{AB}{AC} = \\frac{BD}{DC}$, $\\sqrt{x}$); inside ```diagram JSON strings always double-escape backslashes (\\\\frac, \\\\sqrt, \\\\times, \\\\theta, \\\\text). (3) Never echo formatting notes or prompt instructions into the student-facing response. (4) Keep the ENTIRE explanation and Secret Keyword in clear, natural English with zero Egyptian Arabic mixing.';

export const ENGLISH_VISUAL_DIAGRAM_RULE =
  'When explaining a core concept (outside exam/quiz/Q&A/script modes), include 1-2 high-contrast visuals: for geometric/spatial math or physics examples (triangles, angle bisectors, parallel lines, circles, vectors), emit a ```svg figure matching exact vertex labels and measurements on a dark #0b1528 background with bright strokes (#38bdf8, #34d399, #fbbf24, #a78bfa) and white labels (#f8fafc); for concept hierarchies or comparisons, emit a ```diagram JSON block with English text and double-escaped LaTeX backslashes (\\\\frac, \\\\sqrt, \\\\times).';

export const VISUAL_DIAGRAM_SYSTEM_RULE =
  'عند شرح أي درس أو مفهوم تعليمي جوهري في جميع المواد أو في محادثة المعلم (باستثناء أوضاع الامتحانات والاختبارات وبنك الأسئلة وأسئلة وأجوبة والاسكريبت)، يجب أن يتضمن الشرح 1–2 مخطط تفصيلي على الأقل بصيغة ```diagram بداخلها كائن JSON صالح بهذا البناء الحرفي: {"title": "عنوان المخطط", "type": "hierarchy", "nodes": [{"id": "1", "parentId": null, "title": "الفكرة الرئيسية", "subtitle": "شرح مختصر"}, {"id": "2", "parentId": "1", "title": "الفرع الأول", "subtitle": "القاعدة والمثال"}, {"id": "3", "parentId": "1", "title": "الفرع الثاني", "subtitle": "القاعدة والمثال"}]} (ويمكن استخدام "type": "comparison" عند المقارنات). يُمنع تماماً استخدام صيغة mermaid بعناوين عربية أو flowchart غير موثق أو mindmap أو كتابة كود <svg> خام؛ وعند استخدام كتلة ```mermaid في المواد العلمية واللغات يجب استخدام عناوين إنجليزية/لاتينية فقط محاطة بعلامات تنصيص مزدوجة وبعقدتين متصلتين على الأقل مثل: NodeA["Concept A"] --> NodeB["Concept B"]. في المعادلات الرياضية والعلمية بصيغة LaTeX ($ ... $ أو $$ ... $$)، حافظ بدقة صارمة على علامات التساوي (=) مثل $V = f \\cdot \\lambda$ و $t_F = (1.8 \\times t_C) + 32$ وجميع العمليات (+, -, \\times, \\div, \\rightarrow) بدون استبدال (=) بعلامة (-)، وعند تضمين معادلات LaTeX داخل نصوص JSON في ```diagram يجب دائماً مضاعفة كل شرطة مائلة عكسية (مثل \\\\frac{AB}{AC} و \\\\sqrt{x} و \\\\times و \\\\theta و \\\\text{...}) مع إغلاق علامتي $...$ بإحكام حتى لا يتلف \\frac إلى rac{ أبداً، ولا تكرر أبداً وسم الصفحة [[SOURCE_PAGE:...]] أو [PAGE_IMAGE:...] لنفس رقم الصفحة أكثر من مرة واحدة، وممنوع حشو وسوم المصادر الخام أو معرفات اليوتيوب وسط جمل الشرح (اكتب مراجع مقروءة فقط في نهاية الأقسام أو في قسم ## المصادر المستخدمة في الشرح). في المواد غير الإنسانية (العلوم المتكاملة، الرياضيات، الفيزياء، الكيمياء، الأحياء، البرمجة، الإنجليزية، الألمانية) يجب الحفاظ على المصطلحات العلمية والرياضية والرموز والأكواد (مثل Atmospheric Pressure, Solar Radiation, for loop, Array, API, async/await) ومفردات وجمل اللغة الأجنبية مقترنة بالعامية المصرية سواء داخل النص أو داخل بطاقات ```diagram. أما في مواد اللغة العربية والفلسفة والمنطق والتربية الدينية فيُمنع منعاً باتاً استخدام [[WEB_IMAGE: ...]] أو أي كلمات أجنبية، بينما في التاريخ والعلوم المتكاملة والجغرافيا تُستخدم [[WEB_IMAGE: English Wikipedia Entity | وصف بالعربية]] للكيانات الواقعية فقط (مثل [[WEB_IMAGE: Muhammad Ali of Egypt | محمد علي باشا]] و[[WEB_IMAGE: Battle of Ain Jalut | معركة عين جالوت]] و[[WEB_IMAGE: Rosetta Stone | حجر رشيد]] و[[WEB_IMAGE: Suez Canal | قناة السويس]] و[[WEB_IMAGE: Caridea | الجمبري]]) ويُمنع استخدامها للمفاهيم المجردة.';

export const VISUAL_DIAGRAM_STRICT_ARABIC_RULE =
  'عند شرح أي درس أو مفهوم تعليمي جوهري في جميع المواد أو في محادثة المعلم (باستثناء أوضاع الامتحانات والاختبارات وبنك الأسئلة وأسئلة وأجوبة والاسكريبت)، يجب أن يتضمن الشرح 1–2 مخطط تفصيلي على الأقل بصيغة ```diagram بداخلها كائن JSON صالح بهذا البناء الحرفي: {"title": "عنوان المخطط", "type": "hierarchy", "nodes": [{"id": "1", "parentId": null, "title": "الفكرة الرئيسية", "subtitle": "شرح مختصر"}, {"id": "2", "parentId": "1", "title": "الفرع الأول", "subtitle": "القاعدة والمثال"}, {"id": "3", "parentId": "1", "title": "الفرع الثاني", "subtitle": "القاعدة والمثال"}]} مع صفر كلمات إنجليزية أو حروف أجنبية داخل القيم النصية (title وsubtitle وbadge)، وتبقى أسماء مفاتيح JSON كما هي. يُمنع تماماً استخدام صيغة mermaid أو flowchart أو mindmap أو كتابة كود <svg> خام، ويُمنع تكرار وسم الصفحة [[SOURCE_PAGE:...]] لنفس الصفحة أكثر من مرة واحدة، وممنوع حشو وسوم المصادر الخام أو أي معرفات أجنبية وسط جمل الشرح (ضع المراجع العربية المقروءة فقط في نهاية الأقسام أو في قسم ## المصادر المستخدمة في الشرح). في مواد اللغة العربية (النحو، البلاغة، الأدب، النصوص) والفلسفة والمنطق والتربية الدينية يُمنع منعاً باتاً ونهائياً استخدام [[WEB_IMAGE: ...]] أو أي صور ويكيبيديا حتى مع الكلمات الحسية أو المجازات مثل «العين»، والتزم بمخططات ```diagram (مثل «علاقات المجاز المرسل وأمثلتها» و«الفرق بين المجاز المرسل والاستعارة»). أما في مادة التاريخ فتُستخدم [[WEB_IMAGE: English Wikipedia Entity | وصف بالعربية]] للشخصيات التاريخية والآثار والمعارك والمعاهدات والخرائط والقطع الأثرية الملموسة (مثل [[WEB_IMAGE: Muhammad Ali of Egypt | محمد علي باشا]] و[[WEB_IMAGE: Battle of Ain Jalut | معركة عين جالوت]] و[[WEB_IMAGE: Rosetta Stone | حجر رشيد]] و[[WEB_IMAGE: Suez Canal | قناة السويس]]) بحيث يظل الاستعلام الإنجليزي مخفياً ويظهر الوصف العربي فقط.';

export const MERMAID_DIAGRAM_SYSTEM_RULE = VISUAL_DIAGRAM_SYSTEM_RULE;
export const MERMAID_STRICT_ARABIC_DIAGRAM_RULE = VISUAL_DIAGRAM_STRICT_ARABIC_RULE;

const VERIFIED_FREE_MODEL_SET = new Set<string>(OPENROUTER_VERIFIED_FREE_MODELS);

const LEGACY_FREE_MODEL_ALIASES: Record<string, string> = {
  'google/gemma-3-27b-it': 'google/gemma-3-27b-it:free',
  'meta-llama/llama-3.3-70b-instruct': 'meta-llama/llama-3.3-70b-instruct:free',
  'mistralai/mistral-small-2603': 'mistralai/mistral-small-3.1-24b-instruct:free',
  'mistralai/mistral-small-3.1-24b-instruct': 'mistralai/mistral-small-3.1-24b-instruct:free',
  'qwen/qwen-2.5-72b-instruct': 'qwen/qwen3-235b-a22b:free',
  'qwen/qwen3-235b-a22b': 'qwen/qwen3-235b-a22b:free',
};

export function sanitizeOpenRouterFreeModel(rawModel?: string): string {
  const trimmed = (rawModel || '').trim();
  if (!trimmed || trimmed.length > 120) return '';
  if (VERIFIED_FREE_MODEL_SET.has(trimmed)) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  if (VERIFIED_FREE_MODEL_SET.has(lower)) {
    return lower;
  }
  if (LEGACY_FREE_MODEL_ALIASES[lower]) {
    return LEGACY_FREE_MODEL_ALIASES[lower];
  }
  return '';
}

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
      'Controls the MERIDIAN educational platform UI in real time: navigate between pages/tabs, open a study tool (calculator, scheduler, study-room, flashcards, snap-solve, sources, notes, themes, export-backup, settings), or create/pre-fill a study task.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['navigate', 'open_tool', 'create_task'],
          description:
            'Use "navigate" to switch pages/tabs, "open_tool" to open a platform tool (calculator, scheduler, study-room, flashcards, snap-solve, sources, notes, themes, export-backup, settings), or "create_task" to add or pre-fill a study task.',
        },
        target: {
          type: 'string',
          description:
            'Page or tool identifier/name (dashboard, study-room, teacher-chat, snap-solve, flashcards, calculator, sources, scheduler, notes, themes, export-backup, settings) or target subject/tool for create_task.',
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
  frequency_penalty?: number;
  presence_penalty?: number;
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

export function isDetailedExplanationSystemPrompt(text: string): boolean {
  return (
    text.includes('وضع الشرح: "بالتفصيل"') ||
    text.includes('ممنوع التلخيص السطحي أو اختصار الفقرات في سطر واحد')
  );
}

export function isExamOrQuizOrQaSystemPrompt(text: string): boolean {
  return (
    text.includes('وضع الشرح: "امتحان"') ||
    text.includes('وضع الشرح: "امتحان شامل"') ||
    text.includes('وضع الشرح: "اجابة سؤال"') ||
    text.includes('وضع الشرح: "بنك اسئلة"') ||
    text.includes('وضع الشرح: "اسكريبت"') ||
    text.includes('### وضع الحل المختار:') ||
    text.includes('قواعد الدقة المنهجية ومراجعة صياغة السؤال') ||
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
      const needsHumanitiesTermRule =
        !isOcrSystem &&
        (cleaned.includes('وضع الشرح: "اسكريبت"') ||
          /الفلسفة|المنطق|الاستهواء/.test(cleaned)) &&
        !cleaned.includes('القابلية للاستهواء');
      const withTerms = needsHumanitiesTermRule
        ? cleaned
          ? `${cleaned}\n\n${HUMANITIES_TERM_ACCURACY_SYSTEM_RULE}`
          : HUMANITIES_TERM_ACCURACY_SYSTEM_RULE
        : cleaned;
      if (
        isOcrSystem ||
        withTerms.includes(STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE) ||
        withTerms.includes('ممنوع تماماً استخدام اللغة العربية الفصحى')
      ) {
        return { ...msg, content: withTerms };
      }
      return {
        ...msg,
        content: withTerms
          ? `${withTerms}\n\n${STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE}`
          : STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE,
      };
    });
  }

  const isEnglishLessonSystem = messages.some(
    (m) =>
      m.role === 'system' &&
      typeof m.content === 'string' &&
      m.content.includes('RESPONSE LANGUAGE: NATURAL ENGLISH')
  );
  if (isEnglishLessonSystem) {
    return messages.map((msg) => {
      if (msg.role !== 'system' || typeof msg.content !== 'string') {
        return msg;
      }
      const cleaned = msg.content.split(EGYPTIAN_ARABIC_SYSTEM_RULE).join('').trim();
      return cleaned === msg.content ? msg : { ...msg, content: cleaned };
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
  frequency_penalty?: number;
  presence_penalty?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  enableWebsiteControl?: boolean;
}): OpenRouterRequestPayload {
  const cleanRequested = sanitizeOpenRouterFreeModel(params.model);

  const temperature =
    typeof params.temperature === 'number' && Number.isFinite(params.temperature)
      ? Math.min(2, Math.max(0, params.temperature))
      : OPENROUTER_DEFAULT_TEMPERATURE;
  const top_p =
    typeof params.top_p === 'number' && Number.isFinite(params.top_p)
      ? Math.min(1, Math.max(0, params.top_p))
      : OPENROUTER_DEFAULT_TOP_P;
  const frequency_penalty =
    typeof params.frequency_penalty === 'number' && Number.isFinite(params.frequency_penalty)
      ? Math.min(2, Math.max(-2, params.frequency_penalty))
      : undefined;
  const presence_penalty =
    typeof params.presence_penalty === 'number' && Number.isFinite(params.presence_penalty)
      ? Math.min(2, Math.max(-2, params.presence_penalty))
      : undefined;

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

  const sanitizedOverride = Array.isArray(params.modelsOverride)
    ? params.modelsOverride
        .map((m) => sanitizeOpenRouterFreeModel(m))
        .filter((m): m is string => Boolean(m))
    : [];

  const baseModels: string[] =
    sanitizedOverride.length > 0
      ? sanitizedOverride
      : isArabicRequest
        ? [...OPENROUTER_ARABIC_PRIORITY_MODELS]
        : [...OPENROUTER_DEFAULT_MODELS];

  const mergedModels = cleanRequested
    ? [cleanRequested, ...baseModels.filter((m) => m !== cleanRequested)]
    : baseModels;
  const dedupedModels = Array.from(new Set(mergedModels));
  const models = dedupedModels.slice(0, OPENROUTER_MAX_MODELS);

  const isDetailedModePrompt = normalizedMessages.some(
    (m) =>
      m.role === 'system' &&
      typeof m.content === 'string' &&
      isDetailedExplanationSystemPrompt(m.content)
  );

  const alreadyHasDiagramRule = normalizedMessages.some(
    (m) =>
      m.role === 'system' &&
      typeof m.content === 'string' &&
      (m.content.includes('```diagram') ||
        m.content.includes('"parentId": null') ||
        m.content.includes('ASCII / Mermaid'))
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
  const isEnglishLessonPrompt =
    !strictArabicActive &&
    normalizedMessages.some(
      (m) =>
        m.role === 'system' &&
        typeof m.content === 'string' &&
        m.content.includes('RESPONSE LANGUAGE: NATURAL ENGLISH')
    );

  const isSnapSolveSystemPrompt = normalizedMessages.some(
    (m) =>
      m.role === 'system' &&
      typeof m.content === 'string' &&
      m.content.includes('### وضع الحل المختار:')
  );
  const alreadyHasSnapVerificationRule = normalizedMessages.some(
    (m) =>
      m.role === 'system' &&
      typeof m.content === 'string' &&
      (m.content.includes('قاعدة التمييز الدقيق بين') ||
        m.content.includes('سنفرو الذي أرسل أسطولاً من 40 سفينة'))
  );

  const finalMessages = normalizedMessages.map((m, idx) => {
    if (idx !== 0 || m.role !== 'system' || typeof m.content !== 'string') {
      return m;
    }
    let nextContent = m.content;
    if (
      hasExplicitSystem &&
      isSnapSolveSystemPrompt &&
      !params.jsonMode &&
      !isTinyCompletion &&
      !isOcrRequest &&
      !alreadyHasSnapVerificationRule
    ) {
      nextContent = `${nextContent}\n\n${SNAP_SOLVE_VERIFICATION_SYSTEM_RULE}`;
    }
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
    const alreadyHasCleanCitationRule =
      (nextContent.includes('المصادر المستخدمة في الشرح') &&
        nextContent.includes('بدون مقاطعة')) ||
      nextContent.includes('Citation & Equation Hygiene');
    if (
      hasExplicitSystem &&
      !params.jsonMode &&
      !isTinyCompletion &&
      !isOcrRequest &&
      !alreadyHasCleanCitationRule
    ) {
      nextContent = `${nextContent}\n\n${
        strictArabicActive
          ? CLEAN_CITATION_STRICT_ARABIC_RULE
          : isEnglishLessonPrompt
            ? ENGLISH_CLEAN_CITATION_AND_EQUATION_RULE
            : CLEAN_CITATION_AND_EQUATION_RULE
      }`;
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
          : isEnglishLessonPrompt
            ? ENGLISH_VISUAL_DIAGRAM_RULE
            : VISUAL_DIAGRAM_SYSTEM_RULE
      }`;
    }
    return nextContent === m.content ? m : { ...m, content: nextContent };
  });

  const defaultMaxTokens =
    isDetailedModePrompt && !params.jsonMode && !isOcrRequest
      ? OPENROUTER_MAX_ALLOWED_TOKENS
      : OPENROUTER_DEFAULT_MAX_TOKENS;

  const resolvedMaxTokens =
    typeof params.maxTokens === 'number' &&
    Number.isFinite(params.maxTokens) &&
    params.maxTokens > 0
      ? Math.min(OPENROUTER_MAX_ALLOWED_TOKENS, Math.floor(params.maxTokens))
      : defaultMaxTokens;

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
    ...(frequency_penalty !== undefined ? { frequency_penalty } : {}),
    ...(presence_penalty !== undefined ? { presence_penalty } : {}),
    max_tokens: resolvedMaxTokens,
  };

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

export function extractOpenRouterFinishReason(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const root = data as {
    choices?: Array<{
      finish_reason?: unknown;
      native_finish_reason?: unknown;
    }>;
  };
  const first = root.choices?.[0];
  if (typeof first?.finish_reason === 'string' && first.finish_reason.trim()) {
    return first.finish_reason.trim();
  }
  if (typeof first?.native_finish_reason === 'string' && first.native_finish_reason.trim()) {
    return first.native_finish_reason.trim();
  }
  return undefined;
}

function toAsciiDigitsServer(input: string): string {
  return (input || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function isLikelyTruncatedOrIncompleteAnswer(params: {
  text: string;
  finishReason?: string;
  expectedQuestionCount?: number;
}): {
  incomplete: boolean;
  reasons: string[];
  coveredQuestions: number;
} {
  const raw = (params.text || '').trim();
  const expected =
    typeof params.expectedQuestionCount === 'number' &&
    Number.isFinite(params.expectedQuestionCount) &&
    params.expectedQuestionCount > 0
      ? Math.floor(params.expectedQuestionCount)
      : 1;
  const reasons: string[] = [];

  if (!raw) {
    return { incomplete: true, reasons: ['empty'], coveredQuestions: 0 };
  }

  const normReason = (params.finishReason || '').trim().toLowerCase();
  if (normReason === 'length' || normReason === 'max_tokens') {
    reasons.push('max_tokens');
  }

  const fenceMatches = raw.match(/```/g);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    reasons.push('unclosed_code_fence');
  }
  const mathMatches = raw.match(/\$\$/g);
  if (mathMatches && mathMatches.length % 2 === 1) {
    reasons.push('unclosed_math_block');
  }

  if (raw.length >= 60) {
    const tail = raw.slice(-40).trim();
    const danglingPunct = /[:،,(\[«=+\-×÷/\\]$/.test(tail);
    const danglingWord =
      /(?:^|\s)(?:و|أو|او|في|من|إلى|الى|على|علي|عن|أن|ان|لأن|لان|حيث|مثل|بسبب|نتيجة|وهو|وهي|التي|الذي|بين|عند|فإن|فان|إذن|اذن|وبالتالي|لذلك|كما|ثم|بعد|قبل)$/u.test(
        tail
      );
    if (danglingPunct || danglingWord) {
      reasons.push('mid_sentence_cutoff');
    }
  }

  let coveredQuestions = 1;
  if (expected > 1) {
    const ascii = toAsciiDigitsServer(raw);
    const answered = new Set<number>();
    const headingRe =
      /(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?\s*(?:السؤال|سؤال|المسألة|مسألة|س)\s*(?:رقم\s*)?[:#-]?\s*(\d{1,2})\b/gm;
    let match: RegExpExecArray | null;
    while ((match = headingRe.exec(ascii)) !== null) {
      const n = Number.parseInt(match[1], 10);
      if (n >= 1 && n <= expected) answered.add(n);
    }
    if (answered.size < expected) {
      const listRe = /(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?\s*(\d{1,2})\s*[.)\-–—:]\s+\S/gm;
      while ((match = listRe.exec(ascii)) !== null) {
        const n = Number.parseInt(match[1], 10);
        if (n >= 1 && n <= expected) answered.add(n);
      }
    }
    const arabicOrdinals: Array<[RegExp, number]> = [
      [/السؤال\s+(?:الأول|الاول)/, 1],
      [/السؤال\s+الثاني/, 2],
      [/السؤال\s+الثالث/, 3],
      [/السؤال\s+الرابع/, 4],
      [/السؤال\s+الخامس/, 5],
      [/السؤال\s+السادس/, 6],
      [/السؤال\s+السابع/, 7],
      [/السؤال\s+الثامن/, 8],
    ];
    for (const [re, idx] of arabicOrdinals) {
      if (idx <= expected && re.test(raw)) answered.add(idx);
    }
    coveredQuestions = answered.size;
    if (coveredQuestions < expected) {
      reasons.push('missing_questions');
    }
  }

  return {
    incomplete: reasons.length > 0,
    reasons,
    coveredQuestions,
  };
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

const RETRYABLE_OPENROUTER_STATUSES = new Set([402, 404, 429, 502, 503]);

export const GEMINI_DIRECT_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_DIRECT_FALLBACK_MODEL = 'gemini-3-flash';
const GEMINI_DIRECT_ENDPOINT =
  `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_DIRECT_MODEL}:generateContent`;
const GEMINI_DIRECT_FALLBACK_ENDPOINT =
  `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_DIRECT_FALLBACK_MODEL}:generateContent`;
export const MISTRAL_DIRECT_ENDPOINT = 'https://api.mistral.ai/v1/chat/completions';
export const MISTRAL_DIRECT_MODEL = 'mistral-small-latest';

function toOpenAiCompatibleFallbackMessages(
  messages: OpenRouterMessage[]
): Array<{ role: string; content: string }> {
  return messages
    .filter((m) => m.role === 'system' || m.role === 'user' || m.role === 'assistant')
    .map((m) => {
      if (typeof m.content === 'string') {
        return { role: m.role, content: m.content };
      }
      if (Array.isArray(m.content)) {
        const textOnly = m.content
          .map((p) => (p.type === 'text' ? p.text : '[صورة مرفقة]'))
          .join('\n')
          .trim();
        return { role: m.role, content: textOnly || 'اقرأ المحتوى وأجب.' };
      }
      return { role: m.role, content: '' };
    })
    .filter((m) => Boolean(m.content.trim()));
}

async function callDirectGeminiFallback(params: {
  apiKey: string;
  messages: OpenRouterMessage[];
  temperature: number;
  topP: number;
  maxTokens: number;
  jsonMode?: boolean;
  enableSilentThinking?: boolean;
  fetchFn: typeof fetch;
}): Promise<{
  text: string;
  model: string;
  provider: string;
  finishReason?: string;
  toolCalls: WebsiteControlToolCall[];
  tool_calls: OpenRouterRawToolCall[];
}> {
  const systemTexts: string[] = [];
  const contents: Array<{
    role: 'user' | 'model';
    parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    >;
  }> = [];

  for (const msg of params.messages) {
    if (msg.role === 'system') {
      if (typeof msg.content === 'string' && msg.content.trim()) {
        systemTexts.push(msg.content.trim());
      }
      continue;
    }
    if (msg.role !== 'user' && msg.role !== 'assistant') continue;
    const role: 'user' | 'model' = msg.role === 'assistant' ? 'model' : 'user';
    const parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [];

    if (typeof msg.content === 'string') {
      if (msg.content.trim()) parts.push({ text: msg.content });
    } else if (Array.isArray(msg.content)) {
      for (const p of msg.content) {
        if (p.type === 'text' && p.text) {
          parts.push({ text: p.text });
        } else if (p.type === 'image_url' && p.image_url?.url) {
          const match = p.image_url.url.match(
            /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i
          );
          if (match) {
            parts.push({
              inlineData: {
                mimeType: match[1].toLowerCase(),
                data: match[2],
              },
            });
          }
        }
      }
    }

    if (parts.length === 0) continue;
    const prev = contents[contents.length - 1];
    if (prev && prev.role === role) {
      prev.parts.push(...parts);
    } else {
      contents.push({ role, parts });
    }
  }

  if (contents.length === 0) {
    contents.push({ role: 'user', parts: [{ text: 'أهلاً' }] });
  }

  const effectiveMaxOutputTokens = params.enableSilentThinking
    ? Math.min(OPENROUTER_MAX_ALLOWED_TOKENS, Math.max(params.maxTokens, 2048))
    : params.maxTokens;

  const buildRequestBody = (includeThinking: boolean): Record<string, unknown> => {
    const reqBody: Record<string, unknown> = {
      contents,
      generationConfig: {
        temperature: params.temperature,
        topP: params.topP,
        maxOutputTokens: effectiveMaxOutputTokens,
        ...(params.jsonMode ? { responseMimeType: 'application/json' } : {}),
        ...(includeThinking ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
      },
    };
    if (systemTexts.length > 0) {
      reqBody.systemInstruction = {
        parts: [{ text: systemTexts.join('\n\n') }],
      };
    }
    return reqBody;
  };

  const attempts: Array<{ endpoint: string; model: string }> = [
    { endpoint: GEMINI_DIRECT_ENDPOINT, model: GEMINI_DIRECT_MODEL },
    { endpoint: GEMINI_DIRECT_FALLBACK_ENDPOINT, model: GEMINI_DIRECT_FALLBACK_MODEL },
  ];

  let resp: Response | null = null;
  let rawText = '';
  let usedModel = GEMINI_DIRECT_MODEL;

  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    usedModel = attempt.model;
    const useThinking = Boolean(params.enableSilentThinking);
    resp = await params.fetchFn(attempt.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': params.apiKey,
        'User-Agent': 'aistudio-build',
      },
      body: JSON.stringify(buildRequestBody(useThinking)),
    });
    rawText = await resp.text();
    if (!resp.ok && resp.status === 400 && useThinking && /thinking/i.test(rawText)) {
      resp = await params.fetchFn(attempt.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': params.apiKey,
          'User-Agent': 'aistudio-build',
        },
        body: JSON.stringify(buildRequestBody(false)),
      });
      rawText = await resp.text();
    }
    if (resp.ok) {
      break;
    }
    if (resp.status === 404 && i === 0) {
      continue;
    }
    throw new OpenRouterError(
      `Gemini Direct (${resp.status}): ${rawText.slice(0, 180)}`,
      resp.status
    );
  }

  if (!resp || !resp.ok) {
    throw new OpenRouterError(
      `Gemini Direct (${resp?.status ?? 502}): ${rawText.slice(0, 180)}`,
      resp?.status ?? 502
    );
  }

  const parsed = JSON.parse(rawText) as {
    candidates?: Array<{
      finishReason?: string;
      content?: {
        parts?: Array<{ text?: string; thought?: boolean }>;
      };
    }>;
  };
  const firstCandidate = parsed.candidates?.[0];
  const candidateParts = firstCandidate?.content?.parts || [];
  const text = candidateParts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text || '')
    .join('')
    .trim() ||
    candidateParts
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('')
      .trim();

  if (!text) {
    throw new OpenRouterError('لم يُرجع Gemini Direct أي محتوى في الاستجابة.', 502);
  }

  return {
    text,
    model: usedModel,
    provider: 'Google Gemini (Direct)',
    finishReason:
      typeof firstCandidate?.finishReason === 'string'
        ? firstCandidate.finishReason
        : undefined,
    toolCalls: [],
    tool_calls: [],
  };
}

async function callDirectOpenAiCompatibleFallback(params: {
  endpoint: string;
  apiKey: string;
  model: string;
  providerLabel: string;
  messages: OpenRouterMessage[];
  temperature: number;
  topP: number;
  maxTokens: number;
  jsonMode?: boolean;
  fetchFn: typeof fetch;
}): Promise<{
  text: string;
  model: string;
  provider: string;
  toolCalls: WebsiteControlToolCall[];
  tool_calls: OpenRouterRawToolCall[];
}> {
  const payload: Record<string, unknown> = {
    model: params.model,
    messages: toOpenAiCompatibleFallbackMessages(params.messages),
    temperature: params.temperature,
    top_p: params.topP,
    max_tokens: params.maxTokens,
  };
  if (params.jsonMode) {
    payload.response_format = { type: 'json_object' };
  }

  const resp = await params.fetchFn(params.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify(payload),
  });

  const rawText = await resp.text();
  if (!resp.ok) {
    throw new OpenRouterError(
      `${params.providerLabel} (${resp.status}): ${rawText.slice(0, 180)}`,
      resp.status
    );
  }

  const parsed = JSON.parse(rawText) as { model?: string };
  const text = extractOpenRouterText(parsed);
  if (!text) {
    throw new OpenRouterError(
      `لم يُرجع ${params.providerLabel} أي محتوى في الاستجابة.`,
      502
    );
  }

  return {
    text,
    model: parsed.model || params.model,
    provider: params.providerLabel,
    toolCalls: [],
    tool_calls: [],
  };
}

export async function callOpenRouterChat(params: {
  apiKey: string | undefined;
  geminiApiKey?: string;
  mistralApiKey?: string;
  messages: OpenRouterMessage[];
  model?: string;
  temperature?: number;
  top_p?: number;
  frequency_penalty?: number;
  presence_penalty?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  enableWebsiteControl?: boolean;
  preferHighReasoning?: boolean;
  preferOpenRouterFirst?: boolean;
  expectedQuestionCount?: number;
  requestTimeoutMs?: number;
  appUrl?: string;
  fetchFn?: typeof fetch;
  scrapeUrlFn?: typeof scrapeExternalSource;
}): Promise<{
  text: string;
  model: string;
  provider?: string;
  finishReason?: string;
  truncated?: boolean;
  toolCalls: WebsiteControlToolCall[];
  tool_calls: OpenRouterRawToolCall[];
}> {
  const apiKey = (params.apiKey || '').trim();
  const geminiKey = (params.geminiApiKey || '').trim();
  const mistralKey = (params.mistralApiKey || '').trim();

  if (!apiKey && !geminiKey && !mistralKey) {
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
  const isDetailedModeRequest =
    !params.jsonMode &&
    params.messages.some(
      (m) =>
        m.role === 'system' &&
        typeof m.content === 'string' &&
        isDetailedExplanationSystemPrompt(m.content)
    );
  const preferHighReasoning = params.preferHighReasoning === true || isDetailedModeRequest;
  const requestedMaxTokens =
    typeof params.maxTokens === 'number' &&
    Number.isFinite(params.maxTokens) &&
    params.maxTokens > 0
      ? params.maxTokens
      : isDetailedModeRequest
        ? OPENROUTER_MAX_ALLOWED_TOKENS
        : undefined;
  const expectedQuestionCount =
    typeof params.expectedQuestionCount === 'number' &&
    Number.isFinite(params.expectedQuestionCount) &&
    params.expectedQuestionCount > 0
      ? Math.floor(params.expectedQuestionCount)
      : undefined;

  const cleanRequested = sanitizeOpenRouterFreeModel(params.model);
  // Only true 70B+ reasoning models may take priority ahead of Gemini Direct;
  // weak/small :free models (e.g., mistral-small-24b or openrouter/free) never preempt Gemini Direct or Llama-3.3-70B.
  const explicitStrongOpenRouterModel =
    cleanRequested && SNAP_SOLVE_STRONG_EXPLICIT_MODELS.has(cleanRequested)
      ? cleanRequested
      : '';

  const highReasoningModelsOverride: string[] | undefined = preferHighReasoning
    ? Array.from(
        new Set<string>([
          ...(explicitStrongOpenRouterModel ? [explicitStrongOpenRouterModel] : []),
          ...OPENROUTER_SNAP_SOLVE_MODELS,
        ])
      )
    : undefined;

  const basePrepared = buildOpenRouterPayload({
    messages: params.messages,
    model: preferHighReasoning ? explicitStrongOpenRouterModel || undefined : params.model,
    modelsOverride: hasImages
      ? [...OPENROUTER_VISION_MODELS]
      : highReasoningModelsOverride,
    temperature: params.temperature ?? OPENROUTER_DEFAULT_TEMPERATURE,
    top_p: params.top_p ?? OPENROUTER_DEFAULT_TOP_P,
    frequency_penalty: params.frequency_penalty,
    presence_penalty: params.presence_penalty,
    maxTokens: requestedMaxTokens,
    jsonMode: params.jsonMode,
    enableWebsiteControl: shouldSendTools,
  });

  const startedAt = Date.now();
  const perAttemptTimeoutMs =
    typeof params.requestTimeoutMs === 'number' && Number.isFinite(params.requestTimeoutMs) && params.requestTimeoutMs > 0
      ? Math.min(50_000, Math.max(4_000, Math.floor(params.requestTimeoutMs)))
      : params.jsonMode
        ? 18_000
        : 40_000;
  const overallBudgetMs = params.jsonMode ? 42_000 : 52_000;

  const fastJsonModels =
    params.jsonMode && !hasImages && !preferHighReasoning && !cleanRequested
      ? [
          'google/gemma-3-27b-it:free',
          'meta-llama/llama-3.3-70b-instruct:free',
          'openrouter/free',
        ]
      : undefined;

  const candidateFreeModels = preferHighReasoning
    ? Array.from(
        new Set<string>([
          ...(explicitStrongOpenRouterModel ? [explicitStrongOpenRouterModel] : []),
          ...OPENROUTER_SNAP_SOLVE_MODELS,
        ])
      )
    : fastJsonModels
      ? fastJsonModels
      : Array.from(
          new Set<string>([
            ...basePrepared.models,
            ...(hasImages ? [...OPENROUTER_VISION_MODELS] : []),
            ...OPENROUTER_VERIFIED_FREE_MODELS,
          ])
        );

  let lastOpenRouterError: OpenRouterError | null = null;
  const directMaxTokens = basePrepared.max_tokens ?? OPENROUTER_DEFAULT_MAX_TOKENS;

  type CandidateChatResult = {
    text: string;
    model: string;
    provider?: string;
    finishReason?: string;
    truncated?: boolean;
    toolCalls: WebsiteControlToolCall[];
    tool_calls: OpenRouterRawToolCall[];
    coveredQuestions: number;
  };

  let bestIncompleteCandidate: CandidateChatResult | null = null;
  const considerIncomplete = (
    res: {
      text: string;
      model: string;
      provider?: string;
      finishReason?: string;
      toolCalls: WebsiteControlToolCall[];
      tool_calls: OpenRouterRawToolCall[];
    },
    coveredQuestions: number
  ) => {
    if (
      !bestIncompleteCandidate ||
      coveredQuestions > bestIncompleteCandidate.coveredQuestions ||
      (coveredQuestions === bestIncompleteCandidate.coveredQuestions &&
        res.text.length > bestIncompleteCandidate.text.length)
    ) {
      bestIncompleteCandidate = {
        ...res,
        truncated: true,
        coveredQuestions,
      };
    }
  };

  let geminiDirectAttempted = false;
  const tryGeminiDirect = async (): Promise<CandidateChatResult | null> => {
    if (!geminiKey || geminiDirectAttempted) return null;
    geminiDirectAttempted = true;
    try {
      const gemResult = await callDirectGeminiFallback({
        apiKey: geminiKey,
        messages: basePrepared.messages,
        temperature: basePrepared.temperature,
        topP: basePrepared.top_p,
        maxTokens: directMaxTokens,
        jsonMode: params.jsonMode,
        enableSilentThinking: preferHighReasoning && !params.jsonMode,
        fetchFn: fetchImpl,
      });
      if (!preferHighReasoning) {
        return { ...gemResult, truncated: false, coveredQuestions: expectedQuestionCount ?? 1 };
      }
      const check = isLikelyTruncatedOrIncompleteAnswer({
        text: gemResult.text,
        finishReason: gemResult.finishReason,
        expectedQuestionCount,
      });
      if (!check.incomplete) {
        return { ...gemResult, truncated: false, coveredQuestions: check.coveredQuestions };
      }
      considerIncomplete(gemResult, check.coveredQuestions);
      return null;
    } catch (err) {
      lastOpenRouterError =
        err instanceof OpenRouterError
          ? err
          : new OpenRouterError(
              err instanceof Error ? err.message : 'تعذر الاتصال بـ Gemini Direct.',
              502
            );
      return null;
    }
  };

  // For SnapSolve high-reasoning mode, prioritize Gemini Direct (gemini-3.5-flash-lite) first
  // unless an explicit strong OpenRouter model was specifically requested OR Stage 1 Gemini research already ran
  // and requested OpenRouter Stage 2 first (when OPENROUTER_API_KEY is available).
  if (
    preferHighReasoning &&
    geminiKey &&
    !explicitStrongOpenRouterModel &&
    !(params.preferOpenRouterFirst && apiKey)
  ) {
    const directWinner = await tryGeminiDirect();
    if (directWinner) {
      return {
        text: directWinner.text,
        model: directWinner.model,
        provider: directWinner.provider,
        finishReason: directWinner.finishReason,
        truncated: false,
        toolCalls: directWinner.toolCalls,
        tool_calls: directWinner.tool_calls,
      };
    }
  }

  if (apiKey) {
    const sendRaw = async (payload: OpenRouterRequestPayload) => {
      const remainingMs = overallBudgetMs - (Date.now() - startedAt);
      const effectiveTimeoutMs = Math.max(4_000, Math.min(perAttemptTimeoutMs, remainingMs));
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), effectiveTimeoutMs);

      let resp: Response;
      let rawText = '';
      try {
        resp = await fetchImpl(OPENROUTER_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            'HTTP-Referer': referer,
            'X-Title': 'MERIDIAN Smart Study Hub',
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        rawText = await resp.text();
      } catch (err) {
        const isAbort =
          (err instanceof Error && err.name === 'AbortError') ||
          controller.signal.aborted;
        if (isAbort) {
          throw new OpenRouterError(
            'انتهت مهلة الاتصال بمزوّد الذكاء الاصطناعي (504). يرجى المحاولة مرة أخرى.',
            504
          );
        }
        throw err;
      } finally {
        clearTimeout(timeoutId);
      }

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

    const sendRequest = async (
      payload: OpenRouterRequestPayload,
      modelsForFollowUp: string[]
    ) => {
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
          model: payload.model,
          modelsOverride: modelsForFollowUp,
          temperature: params.temperature ?? OPENROUTER_DEFAULT_TEMPERATURE,
          top_p: params.top_p ?? OPENROUTER_DEFAULT_TOP_P,
          frequency_penalty: params.frequency_penalty,
          presence_penalty: params.presence_penalty,
          maxTokens: params.maxTokens,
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
            model: payload.model,
            modelsOverride: modelsForFollowUp,
            temperature: params.temperature ?? OPENROUTER_DEFAULT_TEMPERATURE,
            top_p: params.top_p ?? OPENROUTER_DEFAULT_TOP_P,
            frequency_penalty: params.frequency_penalty,
            presence_penalty: params.presence_penalty,
            maxTokens: params.maxTokens,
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
      const finishReason = extractOpenRouterFinishReason(data);
      return {
        text,
        model: meta.model || payload.model,
        provider: typeof meta.provider === 'string' ? meta.provider : undefined,
        finishReason,
        truncated: false,
        toolCalls,
        tool_calls: rawToolCalls,
      };
    };

    for (let i = 0; i < candidateFreeModels.length; i += 1) {
      if (i > 0 && Date.now() - startedAt >= overallBudgetMs - 3_000) {
        break;
      }
      const candidateModel = candidateFreeModels[i];
      const candidateGroup = [
        candidateModel,
        ...candidateFreeModels.filter((m) => m !== candidateModel),
      ].slice(0, OPENROUTER_MAX_MODELS);

      let attemptPayload = buildOpenRouterPayload({
        messages: params.messages,
        model: candidateModel,
        modelsOverride: candidateGroup,
        temperature: params.temperature ?? OPENROUTER_DEFAULT_TEMPERATURE,
        top_p: params.top_p ?? OPENROUTER_DEFAULT_TOP_P,
        frequency_penalty: params.frequency_penalty,
        presence_penalty: params.presence_penalty,
        maxTokens: requestedMaxTokens,
        jsonMode: params.jsonMode,
        enableWebsiteControl: shouldSendTools,
      });

      try {
        const res = await sendRequest(attemptPayload, candidateGroup);
        if (preferHighReasoning) {
          const check = isLikelyTruncatedOrIncompleteAnswer({
            text: res.text,
            finishReason: res.finishReason,
            expectedQuestionCount,
          });
          if (check.incomplete) {
            considerIncomplete(res, check.coveredQuestions);
            continue;
          }
        }
        return res;
      } catch (err) {
        let finalAttemptErr: unknown = err;

        if (
          err instanceof OpenRouterError &&
          shouldSendTools &&
          (err.status === 400 || err.status === 422) &&
          /tool|function|choice/i.test(err.message)
        ) {
          try {
            attemptPayload = buildOpenRouterPayload({
              messages: params.messages,
              model: candidateModel,
              modelsOverride: candidateGroup,
              temperature: params.temperature ?? OPENROUTER_DEFAULT_TEMPERATURE,
              top_p: params.top_p ?? OPENROUTER_DEFAULT_TOP_P,
              frequency_penalty: params.frequency_penalty,
              presence_penalty: params.presence_penalty,
              maxTokens: requestedMaxTokens,
              jsonMode: params.jsonMode,
              enableWebsiteControl: false,
            });
            return await sendRequest(attemptPayload, candidateGroup);
          } catch (retryErr) {
            finalAttemptErr = retryErr;
          }
        } else if (
          err instanceof OpenRouterError &&
          params.jsonMode &&
          (err.status === 400 || err.status === 422) &&
          /response_format|json|schema|structured/i.test(err.message)
        ) {
          try {
            attemptPayload = buildOpenRouterPayload({
              messages: params.messages,
              model: candidateModel,
              modelsOverride: candidateGroup,
              temperature: params.temperature ?? OPENROUTER_DEFAULT_TEMPERATURE,
              top_p: params.top_p ?? OPENROUTER_DEFAULT_TOP_P,
              frequency_penalty: params.frequency_penalty,
              presence_penalty: params.presence_penalty,
              maxTokens: requestedMaxTokens,
              jsonMode: false,
              enableWebsiteControl: false,
            });
            return await sendRequest(attemptPayload, candidateGroup);
          } catch (retryErr) {
            finalAttemptErr = retryErr;
          }
        } else if (
          err instanceof OpenRouterError &&
          hasImages &&
          (err.status === 400 || err.status === 422)
        ) {
          try {
            const visionFallbackPayload = buildOpenRouterPayload({
              messages: params.messages,
              model: candidateModel,
              modelsOverride: candidateGroup,
              temperature: params.temperature ?? OPENROUTER_DEFAULT_TEMPERATURE,
              top_p: params.top_p ?? OPENROUTER_DEFAULT_TOP_P,
              frequency_penalty: params.frequency_penalty,
              presence_penalty: params.presence_penalty,
              maxTokens: requestedMaxTokens,
              jsonMode: false,
              enableWebsiteControl: false,
            });
            return await sendRequest(visionFallbackPayload, candidateGroup);
          } catch (retryErr) {
            finalAttemptErr = retryErr;
          }
        }

        if (finalAttemptErr instanceof OpenRouterError) {
          lastOpenRouterError = finalAttemptErr;
          if (RETRYABLE_OPENROUTER_STATUSES.has(finalAttemptErr.status)) {
            continue;
          }
          if (finalAttemptErr.status === 401 || finalAttemptErr.status === 403) {
            // Invalid OpenRouter key: allow direct provider fallback if configured
            break;
          }
          throw finalAttemptErr;
        }

        lastOpenRouterError = new OpenRouterError(
          finalAttemptErr instanceof Error
            ? finalAttemptErr.message
            : 'تعذر الاتصال بنموذج OpenRouter.',
          502
        );
      }
    }
  }

  // Direct API fallbacks when all OpenRouter models fail or return incomplete/truncated outputs
  const geminiFallbackWinner = await tryGeminiDirect();
  if (geminiFallbackWinner) {
    return {
      text: geminiFallbackWinner.text,
      model: geminiFallbackWinner.model,
      provider: geminiFallbackWinner.provider,
      finishReason: geminiFallbackWinner.finishReason,
      truncated: false,
      toolCalls: geminiFallbackWinner.toolCalls,
      tool_calls: geminiFallbackWinner.tool_calls,
    };
  }

  if (mistralKey) {
    try {
      const mistralRes = await callDirectOpenAiCompatibleFallback({
        endpoint: MISTRAL_DIRECT_ENDPOINT,
        apiKey: mistralKey,
        model: MISTRAL_DIRECT_MODEL,
        providerLabel: 'Mistral (Direct)',
        messages: basePrepared.messages,
        temperature: basePrepared.temperature,
        topP: basePrepared.top_p,
        maxTokens: directMaxTokens,
        jsonMode: params.jsonMode,
        fetchFn: fetchImpl,
      });
      if (!preferHighReasoning) {
        return { ...mistralRes, truncated: false };
      }
      const check = isLikelyTruncatedOrIncompleteAnswer({
        text: mistralRes.text,
        expectedQuestionCount,
      });
      if (!check.incomplete) {
        return { ...mistralRes, truncated: false };
      }
      considerIncomplete(mistralRes, check.coveredQuestions);
    } catch (err) {
      lastOpenRouterError =
        err instanceof OpenRouterError
          ? err
          : new OpenRouterError(
              err instanceof Error ? err.message : 'تعذر الاتصال بـ Mistral Direct.',
              502
            );
    }
  }

  if (bestIncompleteCandidate) {
    const partial: CandidateChatResult = bestIncompleteCandidate;
    return {
      text: partial.text,
      model: partial.model,
      provider: partial.provider,
      finishReason: partial.finishReason,
      truncated: true,
      toolCalls: partial.toolCalls,
      tool_calls: partial.tool_calls,
    };
  }

  throw (
    lastOpenRouterError ||
    new OpenRouterError(
      'مفتاح OPENROUTER_API_KEY غير مُعدّ على الخادم. يرجى إضافته في متغيرات البيئة.',
      503
    )
  );
}

export async function testOpenRouterConnection(params: {
  apiKey: string | undefined;
  geminiApiKey?: string;
  mistralApiKey?: string;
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
  const requestedModel = sanitizeOpenRouterFreeModel(params.model) || undefined;

  const result = await callOpenRouterChat({
    apiKey: params.apiKey,
    geminiApiKey: params.geminiApiKey,
    mistralApiKey: params.mistralApiKey,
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



