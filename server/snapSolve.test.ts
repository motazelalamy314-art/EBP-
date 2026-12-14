import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SNAP_EXTRACT_FALLBACK_MODEL,
  SNAP_EXTRACT_PRIMARY_MODEL,
  SnapSolveExtractError,
  extractSnapQuestionsWithGemini,
  parseSnapExtractionJson,
  validateSnapExtractImages,
} from './snapSolve.ts';

const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('validateSnapExtractImages accepts valid base64 images and rejects invalid payloads', () => {
  const valid = validateSnapExtractImages([SAMPLE_PNG_DATA_URL]);
  assert.equal(valid.length, 1);
  assert.equal(valid[0].mimeType, 'image/png');

  assert.throws(
    () => validateSnapExtractImages([]),
    (err: unknown) => err instanceof SnapSolveExtractError && err.status === 400
  );

  assert.throws(
    () => validateSnapExtractImages(['https://evil.example/a.png']),
    (err: unknown) => err instanceof SnapSolveExtractError && err.status === 400
  );

  assert.throws(
    () => validateSnapExtractImages(Array.from({ length: 9 }, () => SAMPLE_PNG_DATA_URL)),
    (err: unknown) => err instanceof SnapSolveExtractError && err.status === 400
  );
});

test('parseSnapExtractionJson extracts single and multi-question structured JSON accurately', () => {
  const single = parseSnapExtractionJson(
    JSON.stringify({
      questionCount: 1,
      extractedText: 'Solve $x^2 - 5x + 6 = 0$.',
      questions: ['Solve $x^2 - 5x + 6 = 0$.'],
      diagramDescription: '',
    })
  );
  assert.equal(single.questionCount, 1);
  assert.equal(single.questions.length, 1);
  assert.ok(single.extractedText.includes('x^2'));

  const multiFenced = parseSnapExtractionJson(
    '```json\n' +
      JSON.stringify({
        questionCount: 3,
        extractedText: '1) $2x = 4$\n2) $3y = 9$\n3) $z + 1 = 5$',
        questions: ['1) $2x = 4$', '2) $3y = 9$', '3) $z + 1 = 5$'],
        diagramDescription: 'Right triangle with legs 3 cm and 4 cm',
      }) +
      '\n```'
  );
  assert.equal(multiFenced.questionCount, 3);
  assert.equal(multiFenced.questions.length, 3);
  assert.ok(multiFenced.diagramDescription.includes('Right triangle'));
});

test('extractSnapQuestionsWithGemini calls gemini-3.5-flash-lite and falls back only on 404', async () => {
  const calledModels: string[] = [];

  const result = await extractSnapQuestionsWithGemini({
    geminiApiKey: 'test-key',
    images: [SAMPLE_PNG_DATA_URL],
    subjectNameAr: 'Mathematics',
    generateFn: async ({ model, parts }) => {
      calledModels.push(model);
      assert.equal(parts.length, 2);
      if (model === SNAP_EXTRACT_PRIMARY_MODEL) {
        const err = Object.assign(new Error('404 Not Found'), { status: 404 });
        throw err;
      }
      return JSON.stringify({
        questionCount: 2,
        extractedText: 'Q1: $x+1=2$\nQ2: $y+3=7$',
        questions: ['Q1: $x+1=2$', 'Q2: $y+3=7$'],
        diagramDescription: '',
      });
    },
  });

  assert.deepEqual(calledModels, [
    SNAP_EXTRACT_PRIMARY_MODEL,
    SNAP_EXTRACT_FALLBACK_MODEL,
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.questionCount, 2);
  assert.equal(result.model, SNAP_EXTRACT_FALLBACK_MODEL);
  assert.equal(result.visualCues, '');
});

test('extractSnapQuestionsWithGemini preserves visual cues (highlighted/underlined/circled options) in extracted output', async () => {
  let capturedSystemInstruction = '';

  const result = await extractSnapQuestionsWithGemini({
    geminiApiKey: 'test-key',
    images: [SAMPLE_PNG_DATA_URL],
    subjectNameAr: 'التاريخ',
    strictArabic: true,
    generateFn: async ({ systemInstruction }) => {
      capturedSystemInstruction = systemInstruction;
      return JSON.stringify({
        questionCount: 1,
        extractedText:
          'عرفت مصر الفرعونية الأساطيل البحرية لأول مرة في عصر ...... (أ) الوحدة التاريخية (ب) بناة الأهرام (ج) الرخاء الاقتصادي (د) المجد الحربي',
        questions: [
          'عرفت مصر الفرعونية الأساطيل البحرية لأول مرة في عصر ...... (أ) الوحدة التاريخية (ب) بناة الأهرام (ج) الرخاء الاقتصادي (د) المجد الحربي',
        ],
        diagramDescription: '',
        visualCues: 'الاختيار (د) المجد الحربي محاط بدائرة بالقلم الرصاص في ورقة الأسئلة.',
      });
    },
  });

  assert.ok(capturedSystemInstruction.includes('visualCues'));
  assert.ok(capturedSystemInstruction.includes('highlighted, underlined, circled'));
  assert.equal(result.questionCount, 1);
  assert.ok(result.visualCues.includes('المجد الحربي'));
});
