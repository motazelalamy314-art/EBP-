import { GoogleGenAI, Type } from '@google/genai';

export const SNAP_EXTRACT_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
export const SNAP_EXTRACT_FALLBACK_MODEL = 'gemini-3-flash';
export const SNAP_EXTRACT_MAX_IMAGES = 8;
export const SNAP_EXTRACT_MAX_IMAGE_CHARS = 5_000_000;

export class SnapSolveExtractError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = 'SnapSolveExtractError';
    this.status = status;
  }
}

export interface ParsedSnapImage {
  mimeType: string;
  data: string;
}

export interface SnapSolveExtractionResult {
  ok: true;
  questionCount: number;
  extractedText: string;
  questions: string[];
  diagramDescription: string;
  visualCues: string;
  model: string;
  provider: string;
}

const DATA_URL_REGEX = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i;

export function validateSnapExtractImages(raw: unknown): ParsedSnapImage[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new SnapSolveExtractError('يرجى إرسال صورة واحدة على الأقل للاستخراج.', 400);
  }
  if (raw.length > SNAP_EXTRACT_MAX_IMAGES) {
    throw new SnapSolveExtractError(
      `الحد الأقصى للصور في الطلب الواحد هو ${SNAP_EXTRACT_MAX_IMAGES} صور.`,
      400
    );
  }

  const parsed: ParsedSnapImage[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      throw new SnapSolveExtractError('تنسيق الصورة غير صالح.', 400);
    }
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > SNAP_EXTRACT_MAX_IMAGE_CHARS) {
      throw new SnapSolveExtractError('حجم الصورة غير صالح أو يتجاوز الحد المسموح.', 400);
    }
    const match = trimmed.match(DATA_URL_REGEX);
    if (!match) {
      throw new SnapSolveExtractError(
        'يُسمح فقط بصور base64 الآمنة (PNG, JPG, WebP, GIF).',
        400
      );
    }
    const rawMime = match[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    parsed.push({ mimeType, data: match[2] });
  }

  return parsed;
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = (raw || '').trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  return trimmed;
}

function extractFirstJsonObject(raw: string): string {
  const cleaned = stripJsonCodeFences(raw);
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return cleaned.slice(start, end + 1);
  }
  return cleaned;
}

export function parseSnapExtractionJson(rawText: string): {
  questionCount: number;
  extractedText: string;
  questions: string[];
  diagramDescription: string;
  visualCues: string;
} {
  const candidate = extractFirstJsonObject(rawText);
  let parsed: Record<string, unknown>;
  try {
    const obj = JSON.parse(candidate);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      throw new Error('Not a JSON object');
    }
    parsed = obj as Record<string, unknown>;
  } catch {
    throw new SnapSolveExtractError(
      'تعذر تحليل استجابة استخراج السؤال من Gemini بصيغة JSON صالحة.',
      502
    );
  }

  const rawQuestions = Array.isArray(parsed.questions)
    ? parsed.questions
        .map((q) => (typeof q === 'string' ? q.trim() : ''))
        .filter(Boolean)
    : [];

  let extractedText =
    typeof parsed.extractedText === 'string' ? parsed.extractedText.trim() : '';

  if (!extractedText && rawQuestions.length > 0) {
    extractedText =
      rawQuestions.length === 1
        ? rawQuestions[0]
        : rawQuestions.map((q, idx) => `السؤال ${idx + 1}:\n${q}`).join('\n\n');
  }

  if (!extractedText) {
    throw new SnapSolveExtractError(
      'لم يتمكن Gemini من قراءة نص واضح من الصورة. تأكد من وضوح الصورة وحاول مرة أخرى.',
      502
    );
  }

  const rawCount =
    typeof parsed.questionCount === 'number' && Number.isFinite(parsed.questionCount)
      ? Math.round(parsed.questionCount)
      : typeof parsed.questionCount === 'string' && /^\d+$/.test(parsed.questionCount.trim())
        ? parseInt(parsed.questionCount.trim(), 10)
        : 0;

  const questionCount = Math.max(1, rawCount, rawQuestions.length);

  const questions = rawQuestions.length > 0 ? rawQuestions : [extractedText];

  const diagramDescription =
    typeof parsed.diagramDescription === 'string'
      ? parsed.diagramDescription.trim()
      : '';

  const visualCues =
    typeof parsed.visualCues === 'string' ? parsed.visualCues.trim() : '';

  return {
    questionCount,
    extractedText,
    questions,
    diagramDescription,
    visualCues,
  };
}

function getHttpStatusFromError(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const candidate = err as { status?: unknown; code?: unknown; message?: unknown };
  if (typeof candidate.status === 'number') return candidate.status;
  if (typeof candidate.code === 'number') return candidate.code;
  if (typeof candidate.message === 'string') {
    const match = candidate.message.match(/\b(400|401|403|404|429|500|502|503)\b/);
    if (match) return Number(match[1]);
  }
  return undefined;
}

export type SnapGeminiGenerateFn = (params: {
  model: string;
  systemInstruction: string;
  parts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  >;
}) => Promise<string>;

export async function extractSnapQuestionsWithGemini(params: {
  geminiApiKey: string | undefined;
  images: unknown;
  subjectNameAr?: string;
  strictArabic?: boolean;
  generateFn?: SnapGeminiGenerateFn;
}): Promise<SnapSolveExtractionResult> {
  const apiKey = (params.geminiApiKey || '').trim();
  if (!apiKey && !params.generateFn) {
    throw new SnapSolveExtractError(
      'مفتاح GEMINI_API_KEY غير مُعدّ على الخادم لاستخراج نص الأسئلة من الصور.',
      503
    );
  }

  const parsedImages = validateSnapExtractImages(params.images);
  const subjectHint =
    typeof params.subjectNameAr === 'string' && params.subjectNameAr.trim()
      ? params.subjectNameAr.trim().slice(0, 120)
      : '';

  const systemInstruction = [
    'You are a high-precision OCR, equation transcription, visual-cue detector, and question-counting engine for Egyptian high-school (1st Secondary / Baccalaureate) homework photos and worksheets.',
    'Analyze ALL uploaded image(s) carefully and return STRICT valid JSON matching the requested schema.',
    'Rules:',
    '1. Accurately transcribe every visible word, Arabic/English text, number, symbol, ALL multiple-choice options (A/B/C/D or أ/ب/ج/د), and givens verbatim.',
    '2. Write all mathematical, physical, and chemical equations cleanly in standard LaTeX ($...$ for inline, $$...$$ for display).',
    '3. If there is any diagram, geometric figure, graph, circuit, or table, describe all labeled measurements, axes, angles, and givens in diagramDescription AND include them cleanly in extractedText.',
    '4. Preserve ALL visual cues/markings on the worksheet: if any multiple-choice option, phrase, or word is highlighted, underlined, circled, boxed, ticked/checked, or marked in color/pen, explicitly report it in visualCues (in Arabic when the question is in Arabic, e.g., "الاختيار (ب) بناة الأهرام مظلّل/محدد بدائرة في ورقة الأسئلة") AND note it neutrally in extractedText without assuming whether the student mark is right or wrong.',
    '5. Count the EXACT number of distinct questions across ALL uploaded image(s) in integer field questionCount:',
    '   - Return questionCount = 1 ONLY if there is strictly ONE single question across the image(s) (multiple-choice options or tightly coupled parts (a)/(b) of one single problem count as 1 question only when they belong to the same single numbered question; however, distinct numbered problems like Q1 and Q2, or 1) ... and 2) ..., or separate questions across multiple images MUST be counted individually!).',
    '   - If a worksheet page shows 3 numbered questions (e.g. 1, 2, 3), return questionCount = 3 and place each complete question as a separate string inside questions[].',
    '   - If multiple images were uploaded and each image has 1 question (e.g. 2 images = 2 questions), return questionCount = 2.',
    '6. Do NOT solve the questions—ONLY extract, transcribe, note visual cues, and count them faithfully.',
  ].join('\n');

  const userPrompt = [
    subjectHint ? `Subject: ${subjectHint}` : '',
    params.strictArabic
      ? 'This is a strict Arabic-language subject: transcribe the Arabic text and any visualCues faithfully in pure Arabic without English words.'
      : 'Preserve original English STEM terms, symbols, and LaTeX equations alongside Arabic text exactly as written.',
    `Uploaded images count: ${parsedImages.length}.`,
    'Extract all text, all multiple-choice options, equations, visual cues (highlights/underlines/circles/marks), and diagram givens into the required JSON object with exact questionCount.',
  ]
    .filter(Boolean)
    .join('\n');

  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [
    { text: userPrompt },
    ...parsedImages.map((img) => ({
      inlineData: {
        mimeType: img.mimeType,
        data: img.data,
      },
    })),
  ];

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      questionCount: {
        type: Type.INTEGER,
        description:
          'Exact integer count of distinct/numbered questions detected across all uploaded images (minimum 1).',
      },
      extractedText: {
        type: Type.STRING,
        description:
          'Complete accurate transcription of all questions, givens, options, visual cues, and LaTeX equations.',
      },
      questions: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Ordered array where each item is one complete distinct question.',
      },
      diagramDescription: {
        type: Type.STRING,
        description:
          'Concise description of any diagram, figure, graph, or table with all labeled values; empty string if none.',
      },
      visualCues: {
        type: Type.STRING,
        description:
          'Concise note of any highlighted, underlined, circled, boxed, or marked options/phrases in the uploaded worksheet image; empty string if none.',
      },
    },
    required: ['questionCount', 'extractedText', 'questions'],
  };

  const runWithSdk: SnapGeminiGenerateFn = async ({ model, systemInstruction: sys, parts: reqParts }) => {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model,
      contents: { parts: reqParts },
      config: {
        systemInstruction: sys,
        temperature: 0.1,
        maxOutputTokens: 4096,
        responseMimeType: 'application/json',
        responseSchema,
      },
    });

    return (response.text || '').trim();
  };

  const executeGenerate = params.generateFn || runWithSdk;
  const candidateModels = [SNAP_EXTRACT_PRIMARY_MODEL, SNAP_EXTRACT_FALLBACK_MODEL];

  let rawResponseText = '';
  let usedModel = SNAP_EXTRACT_PRIMARY_MODEL;

  for (let i = 0; i < candidateModels.length; i += 1) {
    const activeModel = candidateModels[i];
    usedModel = activeModel;
    try {
      rawResponseText = await executeGenerate({
        model: activeModel,
        systemInstruction,
        parts,
      });
      if (rawResponseText) {
        break;
      }
    } catch (err) {
      const httpStatus = getHttpStatusFromError(err);
      if (httpStatus === 404 && i < candidateModels.length - 1) {
        continue;
      }
      if (err instanceof SnapSolveExtractError) {
        throw err;
      }
      const message =
        err instanceof Error && err.message.trim()
          ? `Gemini Extract (${httpStatus ?? 502}): ${err.message.trim().slice(0, 220)}`
          : 'تعذر استخراج نص المسألة من الصورة عبر Gemini.';
      throw new SnapSolveExtractError(
        message,
        httpStatus && httpStatus >= 400 && httpStatus < 600 ? httpStatus : 502
      );
    }
  }

  if (!rawResponseText) {
    throw new SnapSolveExtractError(
      'لم يُرجع Gemini أي نص مستخرج من الصورة.',
      502
    );
  }

  const parsed = parseSnapExtractionJson(rawResponseText);

  return {
    ok: true,
    questionCount: parsed.questionCount,
    extractedText: parsed.extractedText,
    questions: parsed.questions,
    diagramDescription: parsed.diagramDescription,
    visualCues: parsed.visualCues,
    model: usedModel,
    provider: 'Google Gemini (Direct)',
  };
}
