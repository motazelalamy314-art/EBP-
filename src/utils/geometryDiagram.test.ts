import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFallbackDiagramSummary,
  buildGeometryFigureFromContext,
  enhanceSvgContrastForDarkUi,
  ensureExplicitSvgPixelSize,
  shouldUpgradeDiagramToGeometryFigure,
} from './geometryDiagram.ts';

test('buildGeometryFigureFromContext extracts exact Interior Angle Bisector values (AB=6, AC=9, BC=10, BD=4, DC=6)', () => {
  const lessonText = `
## منصف الزاوية الداخلية (Interior Angle Bisector Theorem)
مثال تطبيقي: في المثلث triangle ABC لدينا AB = 6 cm و AC = 9 cm والقاعدة BC = 10 cm.
إذا كان AD هو المنصف الداخلي لزاوية A ويقطع BC في D، فإن BD = 4 cm و DC = 6 cm.
`;

  const figure = buildGeometryFigureFromContext(lessonText, { strictArabic: false });
  assert.ok(figure);
  assert.equal(figure.kind, 'interior_bisector');
  assert.ok(figure.svg.includes('AB = 6 cm'));
  assert.ok(figure.svg.includes('AC = 9 cm'));
  assert.ok(figure.svg.includes('BC = 10 cm'));
  assert.ok(figure.svg.includes('BD = 4 cm'));
  assert.ok(figure.svg.includes('DC = 6 cm'));
  assert.ok(figure.svg.includes('Bisector AD'));
  assert.ok(figure.svg.includes('6 / 9 = 4 / 6'));
  // High-contrast bright strokes on dark navy canvas (no black strokes)
  assert.ok(figure.svg.includes('#38bdf8'));
  assert.ok(figure.svg.includes('#34d399'));
  assert.ok(figure.svg.includes('#fbbf24'));
});

test('buildGeometryFigureFromContext enforces zero Latin visible labels in strictArabic mode', () => {
  const lessonText = 'مثال: منصف الزاوية الداخلية في المثلث حيث أ ب = 6 سم و أ ج = 9 سم و ب ج = 10 سم.';
  const figure = buildGeometryFigureFromContext(lessonText, { strictArabic: true });
  assert.ok(figure);
  assert.ok(figure.title.includes('منصف الزاوية الداخلية'));
  // Visible text elements must not contain English words like Bisector, Interior, cm, Theorem
  assert.equal(/Interior|Bisector|Theorem|\bcm\b/i.test(figure.title), false);
  assert.equal(/Interior|Bisector|Theorem|\bcm\b/i.test(figure.subtitle), false);
  assert.ok(figure.svg.includes('سم'));
  assert.ok(figure.svg.includes('المنصف'));
});

test('buildGeometryFigureFromContext supports exterior bisector, Thales parallel lines, and right triangle', () => {
  const ext = buildGeometryFigureFromContext(
    'Exterior angle bisector theorem in triangle ABC with AB = 8 cm, AC = 5 cm',
    { strictArabic: false }
  );
  assert.ok(ext);
  assert.equal(ext.kind, 'exterior_bisector');
  assert.ok(ext.svg.includes('AB = 8 cm'));
  assert.ok(ext.svg.includes('AC = 5 cm'));

  const thales = buildGeometryFigureFromContext(
    'نظرية تاليس: مستقيم يوازي أحد أضلاع المثلث DE \\parallel BC حيث AD = 3 cm و DB = 6 cm',
    { strictArabic: false }
  );
  assert.ok(thales);
  assert.equal(thales.kind, 'parallel_triangle');
  assert.ok(thales.svg.includes('3 cm'));
  assert.ok(thales.svg.includes('6 cm'));

  const right = buildGeometryFigureFromContext('شرح الدرس', {
    preferDiagramText: 'Right triangle Pythagoras AB = 3 cm, BC = 4 cm, AC = 5 cm',
    strictArabic: false,
  });
  assert.ok(right);
  assert.equal(right.kind, 'right_triangle');
  assert.ok(right.svg.includes('AC = 5 cm'));
});

test('shouldUpgradeDiagramToGeometryFigure flags generic flowcharts trying to depict geometry', () => {
  assert.equal(
    shouldUpgradeDiagramToGeometryFigure(
      'flowchart TD\nA["Interior Angle Bisector"] --> B["AB / AC = BD / DC"]',
      ''
    ),
    true
  );
  assert.equal(
    shouldUpgradeDiagramToGeometryFigure(
      'flowchart TD\nA["Concept"] --> B["Rule"]',
      'شرح منصف الزاوية الداخلية في المثلث ABC'
    ),
    true
  );
  assert.equal(
    shouldUpgradeDiagramToGeometryFigure(
      'flowchart TD\nA["Solar Radiation"] --> B["Atmospheric Heating"]',
      'درس الغلاف الجوي والضغط الجوي'
    ),
    false
  );
});

test('enhanceSvgContrastForDarkUi lifts black strokes/text while keeping canvas background sleek', () => {
  const raw = `<svg viewBox="0 0 800 450"><rect x="0" y="0" width="800" height="450" fill="#0f172a"/><line x1="10" y1="10" x2="200" y2="200" stroke="#000000"/><text x="50" y="50" fill="black">A</text><text x="80" y="50">B</text></svg>`;
  const enhanced = enhanceSvgContrastForDarkUi(raw);
  assert.ok(enhanced.includes('fill="#0f172a"'));
  assert.ok(enhanced.includes('stroke="#38bdf8"'));
  assert.ok(enhanced.includes('fill="#f8fafc">A'));
  assert.ok(enhanced.includes('fill="#f8fafc">B'));
});

test('ensureExplicitSvgPixelSize writes numeric width and height for reliable PNG export', () => {
  const resized = ensureExplicitSvgPixelSize(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 470" width="100%"></svg>',
    820,
    470
  );
  assert.ok(resized.includes('width="820"'));
  assert.ok(resized.includes('height="470"'));
  assert.equal(resized.includes('width="100%"'), false);
});

test('buildFallbackDiagramSummary extracts readable points instead of blank black boxes', () => {
  const summary = buildFallbackDiagramSummary(
    'flowchart TD\nA["Angle A"] --> B["Bisector AD"]\nB --> C["Divides BC"]',
    false
  );
  assert.ok(summary.title.length > 0);
  assert.ok(summary.points.length >= 2);
  assert.equal(summary.points.some((p) => p.includes('flowchart')), false);
});
