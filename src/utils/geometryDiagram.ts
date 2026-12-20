/**
 * Accurate, high-contrast geometric & relational SVG figure generator for MERIDIAN's dark UI.
 *
 * Extracts concrete worked-example parameters directly from lesson markdown or diagram code
 * (e.g., Interior/Exterior Angle Bisector Theorem triangle ABC with AB=6, AC=9, BC=10, AD bisecting
 * angle A with BD=4, DC=6; Right Triangle / Pythagoras; Parallel line / Thales in a triangle;
 * Circle chords/tangents; Coordinate axes) and produces mathematically scaled, bright, high-contrast
 * SVG markup safe for both inline React rendering and PNG export.
 */

export type GeometryFigureKind =
  | 'interior_bisector'
  | 'exterior_bisector'
  | 'right_triangle'
  | 'parallel_triangle'
  | 'circle_theorem'
  | 'coordinate_plane';

export interface GeometryFigureResult {
  kind: GeometryFigureKind;
  title: string;
  subtitle: string;
  formula?: string;
  svg: string;
  labels: string[];
}

export interface BisectorParams {
  vertexTop: string;
  vertexLeft: string;
  vertexRight: string;
  footPoint: string;
  sideLeft?: number;
  sideRight?: number;
  baseTotal?: number;
  segLeft?: number;
  segRight?: number;
  unit: string;
}

const ARABIC_TO_WESTERN_DIGITS: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '٫': '.',
};

function normalizeDigits(text: string): string {
  return (text || '').replace(/[٠-٩٫]/g, (ch) => ARABIC_TO_WESTERN_DIGITS[ch] ?? ch);
}

function escapeXml(value: string): string {
  return (value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatNum(n: number): string {
  if (!Number.isFinite(n)) return '';
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function parseLength(text: string, segA: string, segB: string): number | undefined {
  const normalized = normalizeDigits(text);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pairForward = `${esc(segA)}\\s*${esc(segB)}`;
  const pairReverse = `${esc(segB)}\\s*${esc(segA)}`;

  const patterns = [
    new RegExp(`(?:^|[^A-Za-z])(?:${pairForward}|${pairReverse})(?:\\s*\\])?\\s*=\\s*(\\d+(?:\\.\\d+)?)`, 'i'),
    new RegExp(`(?:طول\\s*(?:الضلع\\s*)?)?(?:${pairForward}|${pairReverse})\\s*(?:يساوي|:)\\s*(\\d+(?:\\.\\d+)?)`, 'i'),
    new RegExp(`\\\\overline\\{\\s*(?:${pairForward}|${pairReverse})\\s*\\}\\s*=\\s*(\\d+(?:\\.\\d+)?)`, 'i'),
    new RegExp(`\\\\text\\{\\s*(?:${pairForward}|${pairReverse})\\s*\\}\\s*=\\s*(\\d+(?:\\.\\d+)?)`, 'i'),
  ];

  for (const rx of patterns) {
    const m = normalized.match(rx);
    if (m && m[1]) {
      const val = Number.parseFloat(m[1]);
      if (Number.isFinite(val) && val > 0 && val < 10000) {
        return val;
      }
    }
  }
  return undefined;
}

function detectUnit(text: string): string {
  if (/\bmm\b|مم\b/i.test(text)) return 'mm';
  if (/\bm\b(?![A-Za-z])|متر/i.test(text) && !/\bcm\b|سم/i.test(text)) return 'm';
  if (/\bcm\b|سم|سنتيمتر/i.test(text)) return 'cm';
  return 'cm';
}

function detectBisectorParams(text: string): BisectorParams | null {
  const normalized = normalizeDigits(text);

  // Detect vertex labels from common patterns like "triangle ABC", "ΔABC", "△ABC", "ABC"
  let vertexTop = 'A';
  let vertexLeft = 'B';
  let vertexRight = 'C';
  let footPoint = 'D';

  const triMatch = normalized.match(
    /(?:[Tt]riangle|Δ|△|المثلث)\s+([A-Z])\s*([A-Z])\s*([A-Z])(?![A-Za-z])/
  );
  if (triMatch) {
    vertexTop = triMatch[1];
    vertexLeft = triMatch[2];
    vertexRight = triMatch[3];
  }

  const bisectorMatch = normalized.match(
    /(?:[Bb]isector|منصف)\s+(?:الزاوية\s*الداخلية\s*|الزاوية\s*الخارجية\s*|الزاوية\s*|angle\s+)?(?:is\s+|هو\s+)?(?:\\overline\{)?([A-Z])\s*([A-Z])\}?(?![A-Za-z])/
  );
  if (bisectorMatch) {
    const p1 = bisectorMatch[1];
    const p2 = bisectorMatch[2];
    if (p1 === vertexTop || p1 === vertexLeft || p1 === vertexRight) {
      footPoint = p2;
    }
  }

  let sideLeft = parseLength(normalized, vertexTop, vertexLeft);
  let sideRight = parseLength(normalized, vertexTop, vertexRight);
  let baseTotal = parseLength(normalized, vertexLeft, vertexRight);
  let segLeft = parseLength(normalized, vertexLeft, footPoint);
  let segRight = parseLength(normalized, footPoint, vertexRight);

  // Fallback for Arabic vertex naming if no Latin letters matched
  if (
    sideLeft === undefined &&
    sideRight === undefined &&
    baseTotal === undefined &&
    segLeft === undefined &&
    segRight === undefined
  ) {
    const abAr = normalized.match(/(?:أ\s*ب|ا\s*ب)\s*=\s*(\d+(?:\.\d+)?)/);
    const acAr = normalized.match(/(?:أ\s*ج|ا\s*ج)\s*=\s*(\d+(?:\.\d+)?)/);
    const bcAr = normalized.match(/(?:ب\s*ج)\s*=\s*(\d+(?:\.\d+)?)/);
    const bdAr = normalized.match(/(?:ب\s*د)\s*=\s*(\d+(?:\.\d+)?)/);
    const dcAr = normalized.match(/(?:د\s*ج|ج\s*د)\s*=\s*(\d+(?:\.\d+)?)/);
    if (abAr) sideLeft = Number.parseFloat(abAr[1]);
    if (acAr) sideRight = Number.parseFloat(acAr[1]);
    if (bcAr) baseTotal = Number.parseFloat(bcAr[1]);
    if (bdAr) segLeft = Number.parseFloat(bdAr[1]);
    if (dcAr) segRight = Number.parseFloat(dcAr[1]);
  }

  // Derive missing complementary segment/base mathematically when possible
  if (baseTotal === undefined && segLeft !== undefined && segRight !== undefined) {
    baseTotal = segLeft + segRight;
  }
  if (
    sideLeft !== undefined &&
    sideRight !== undefined &&
    baseTotal !== undefined &&
    (segLeft === undefined || segRight === undefined)
  ) {
    const computedLeft = (baseTotal * sideLeft) / (sideLeft + sideRight);
    const computedRight = baseTotal - computedLeft;
    if (segLeft === undefined) segLeft = computedLeft;
    if (segRight === undefined) segRight = computedRight;
  }
  if (baseTotal !== undefined && segLeft !== undefined && segRight === undefined && baseTotal > segLeft) {
    segRight = baseTotal - segLeft;
  }
  if (baseTotal !== undefined && segRight !== undefined && segLeft === undefined && baseTotal > segRight) {
    segLeft = baseTotal - segRight;
  }

  const unit = detectUnit(normalized);

  return {
    vertexTop,
    vertexLeft,
    vertexRight,
    footPoint,
    sideLeft,
    sideRight,
    baseTotal,
    segLeft,
    segRight,
    unit,
  };
}

function buildInteriorBisectorSvg(params: BisectorParams, strictArabic: boolean): GeometryFigureResult {
  const A = strictArabic ? 'أ' : params.vertexTop;
  const B = strictArabic ? 'ب' : params.vertexLeft;
  const C = strictArabic ? 'ج' : params.vertexRight;
  const D = strictArabic ? 'د' : params.footPoint;
  const unitLabel = strictArabic ? (params.unit === 'mm' ? 'مم' : params.unit === 'm' ? 'م' : 'سم') : params.unit;

  const hasValidTriangle =
    params.sideLeft !== undefined &&
    params.sideRight !== undefined &&
    params.baseTotal !== undefined &&
    params.sideLeft + params.sideRight > params.baseTotal &&
    params.sideLeft + params.baseTotal > params.sideRight &&
    params.sideRight + params.baseTotal > params.sideLeft;

  const ab = hasValidTriangle ? params.sideLeft! : 6;
  const ac = hasValidTriangle ? params.sideRight! : 9;
  const bc = hasValidTriangle ? params.baseTotal! : 10;

  // Law of Cosines in math coords: B=(0,0), C=(bc,0), A=(xA,yA)
  const xA = (ab * ab + bc * bc - ac * ac) / (2 * bc);
  const yASq = Math.max(0.25, ab * ab - xA * xA);
  const yA = Math.sqrt(yASq);

  // Interior angle bisector D divides BC in ratio AB : AC
  const computedBd = (bc * ab) / (ab + ac);
  const bdRatio =
    params.segLeft !== undefined && params.segRight !== undefined && params.segLeft + params.segRight > 0
      ? params.segLeft / (params.segLeft + params.segRight)
      : computedBd / bc;
  const xD = Math.max(0.12 * bc, Math.min(0.88 * bc, bdRatio * bc));

  // Map math coords to SVG viewBox (820 x 470) with generous margins for crisp labels
  const W = 820;
  const H = 470;
  const plotLeft = 115;
  const plotRight = 705;
  const plotTop = 88;
  const plotBottom = 315;

  const minX = Math.min(0, xA);
  const maxX = Math.max(bc, xA);
  const mathW = Math.max(1, maxX - minX);
  const mathH = Math.max(1, yA);

  const scale = Math.min((plotRight - plotLeft) / mathW, (plotBottom - plotTop) / mathH);
  const drawW = mathW * scale;
  const drawH = mathH * scale;
  const offsetX = plotLeft + (plotRight - plotLeft - drawW) / 2 - minX * scale;
  const baseY = plotTop + (plotBottom - plotTop + drawH) / 2;

  const mapX = (x: number) => Math.round((offsetX + x * scale) * 10) / 10;
  const mapY = (y: number) => Math.round((baseY - y * scale) * 10) / 10;

  const Ax = mapX(xA);
  const Ay = mapY(yA);
  const Bx = mapX(0);
  const By = mapY(0);
  const Cx = mapX(bc);
  const Cy = mapY(0);
  const Dx = mapX(xD);
  const Dy = mapY(0);

  // Unit direction vectors from A along AB, AD, AC for accurate angle-bisector arcs
  const unitVec = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  };
  const vAB = unitVec(Ax, Ay, Bx, By);
  const vAD = unitVec(Ax, Ay, Dx, Dy);
  const vAC = unitVec(Ax, Ay, Cx, Cy);

  const arcR1 = 44;
  const arcR2 = 54;
  const pAB1 = { x: Ax + vAB.x * arcR1, y: Ay + vAB.y * arcR1 };
  const pAD1 = { x: Ax + vAD.x * arcR1, y: Ay + vAD.y * arcR1 };
  const pAD2 = { x: Ax + vAD.x * arcR2, y: Ay + vAD.y * arcR2 };
  const pAC2 = { x: Ax + vAC.x * arcR2, y: Ay + vAC.y * arcR2 };

  // Side label positions pushed cleanly outward along edge normals
  const abMid = { x: (Ax + Bx) / 2, y: (Ay + By) / 2 };
  const abNormal = { x: -(By - Ay), y: Bx - Ax };
  const abNLen = Math.hypot(abNormal.x, abNormal.y) || 1;
  // Ensure normal points outward (away from C)
  const abSign = (abNormal.x * (Cx - abMid.x) + abNormal.y * (Cy - abMid.y)) > 0 ? -1 : 1;
  const abLabelPos = {
    x: abMid.x + abSign * (abNormal.x / abNLen) * 52,
    y: abMid.y + abSign * (abNormal.y / abNLen) * 32,
  };

  const acMid = { x: (Ax + Cx) / 2, y: (Ay + Cy) / 2 };
  const acNormal = { x: -(Cy - Ay), y: Cx - Ax };
  const acNLen = Math.hypot(acNormal.x, acNormal.y) || 1;
  const acSign = (acNormal.x * (Bx - acMid.x) + acNormal.y * (By - acMid.y)) > 0 ? -1 : 1;
  const acLabelPos = {
    x: acMid.x + acSign * (acNormal.x / acNLen) * 52,
    y: acMid.y + acSign * (acNormal.y / acNLen) * 32,
  };

  const adMid = { x: (Ax + Dx) / 2, y: (Ay + Dy) / 2 };

  const abText = params.sideLeft !== undefined
    ? `${A}${B} = ${formatNum(params.sideLeft)} ${unitLabel}`
    : `${A}${B}`;
  const acText = params.sideRight !== undefined
    ? `${A}${C} = ${formatNum(params.sideRight)} ${unitLabel}`
    : `${A}${C}`;
  const bdText = params.segLeft !== undefined
    ? `${B}${D} = ${formatNum(params.segLeft)} ${unitLabel}`
    : `${B}${D}`;
  const dcText = params.segRight !== undefined
    ? `${D}${C} = ${formatNum(params.segRight)} ${unitLabel}`
    : `${D}${C}`;
  const bcText = params.baseTotal !== undefined
    ? `${B}${C} = ${formatNum(params.baseTotal)} ${unitLabel}`
    : '';

  const adTag = strictArabic ? `المنصف ${A}${D}` : `Bisector ${A}${D}`;
  const titleText = strictArabic
    ? `منصف الزاوية الداخلية في المثلث ${A}${B}${C}`
    : `Interior Angle Bisector Theorem — △${A}${B}${C}`;
  const subtitleText = params.baseTotal !== undefined && params.sideLeft !== undefined && params.sideRight !== undefined
    ? strictArabic
      ? `الضلع ${abText}، ${acText}، القاعدة ${bcText} ← يقسم المنصف ${A}${D} القاعدة إلى ${bdText} و ${dcText}`
      : `${A}${B} = ${formatNum(params.sideLeft)} ${unitLabel}, ${A}${C} = ${formatNum(params.sideRight)} ${unitLabel}, ${B}${C} = ${formatNum(params.baseTotal)} ${unitLabel} → ${B}${D} = ${formatNum(params.segLeft ?? computedBd)} ${unitLabel}, ${D}${C} = ${formatNum(params.segRight ?? (bc - computedBd))} ${unitLabel}`
    : strictArabic
      ? `المنصف ${A}${D} يقسم زاوية ${A} لنصفين متساويين ويقسم القاعدة ${B}${C} بنسبة الضلعين`
      : `Ray ${A}${D} bisects ∠${A} and divides base ${B}${C} in the exact ratio ${A}${B} : ${A}${C}`;

  const ratioFormula =
    params.sideLeft !== undefined &&
    params.sideRight !== undefined &&
    params.segLeft !== undefined &&
    params.segRight !== undefined
      ? `${A}${B} / ${A}${C} = ${B}${D} / ${D}${C}   ⇒   ${formatNum(params.sideLeft)} / ${formatNum(params.sideRight)} = ${formatNum(params.segLeft)} / ${formatNum(params.segRight)} = ${formatNum(params.sideLeft / params.sideRight)}`
      : `${A}${B} / ${A}${C} = ${B}${D} / ${D}${C}`;

  const dot = (x: number, y: number, r: number, color: string) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" stroke="#0b1324" stroke-width="2.5" />`;

  // Compute clean badge widths based on text length
  const badge = (cx: number, cy: number, text: string, stroke: string, textColor: string, w = 112) =>
    `<g><rect x="${(cx - w / 2).toFixed(1)}" y="${(cy - 14).toFixed(1)}" width="${w}" height="28" rx="8" fill="#0f1b33" fill-opacity="0.96" stroke="${stroke}" stroke-width="1.6" /><text x="${cx.toFixed(1)}" y="${(cy + 5).toFixed(1)}" text-anchor="middle" fill="${textColor}" font-size="13.5" font-weight="700" direction="ltr">${escapeXml(text)}</text></g>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet" direction="ltr" font-family="'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif">
  <defs>
    <pattern id="geoGrid" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#1e2f4f" stroke-width="0.9" />
    </pattern>
    <linearGradient id="triFill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.18" />
      <stop offset="100%" stop-color="#6366f1" stop-opacity="0.06" />
    </linearGradient>
    <linearGradient id="leftZone" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.22" />
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.04" />
    </linearGradient>
    <linearGradient id="rightZone" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#a78bfa" stop-opacity="0.20" />
      <stop offset="100%" stop-color="#a78bfa" stop-opacity="0.04" />
    </linearGradient>
  </defs>

  <rect x="0" y="0" width="${W}" height="${H}" rx="16" fill="#0b1528" />
  <rect x="0" y="0" width="${W}" height="${H}" rx="16" fill="url(#geoGrid)" />
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="15" fill="none" stroke="#334c78" stroke-width="2" />

  <text x="${W / 2}" y="38" text-anchor="middle" fill="#f8fafc" font-size="18.5" font-weight="800" direction="${strictArabic ? 'rtl' : 'ltr'}">${escapeXml(titleText)}</text>

  <!-- Subtle triangle zone fills -->
  <polygon points="${Ax},${Ay} ${Bx},${By} ${Dx},${Dy}" fill="url(#leftZone)" />
  <polygon points="${Ax},${Ay} ${Dx},${Dy} ${Cx},${Cy}" fill="url(#rightZone)" />

  <!-- Equal angle bisector arcs at vertex A -->
  <path d="M ${pAB1.x.toFixed(1)},${pAB1.y.toFixed(1)} A ${arcR1},${arcR1} 0 0 0 ${pAD1.x.toFixed(1)},${pAD1.y.toFixed(1)}" fill="none" stroke="#fbbf24" stroke-width="2.6" />
  <path d="M ${pAD2.x.toFixed(1)},${pAD2.y.toFixed(1)} A ${arcR2},${arcR2} 0 0 0 ${pAC2.x.toFixed(1)},${pAC2.y.toFixed(1)}" fill="none" stroke="#fbbf24" stroke-width="2.6" />
  <circle cx="${(Ax + (vAB.x + vAD.x) * 16).toFixed(1)}" cy="${(Ay + (vAB.y + vAD.y) * 16).toFixed(1)}" r="2.8" fill="#fbbf24" />
  <circle cx="${(Ax + (vAD.x + vAC.x) * 19).toFixed(1)}" cy="${(Ay + (vAD.y + vAC.y) * 19).toFixed(1)}" r="2.8" fill="#fbbf24" />

  <!-- Main triangle outline (high-contrast bright strokes) -->
  <line x1="${Ax}" y1="${Ay}" x2="${Bx}" y2="${By}" stroke="#38bdf8" stroke-width="3.6" stroke-linecap="round" />
  <line x1="${Ax}" y1="${Ay}" x2="${Cx}" y2="${Cy}" stroke="#a78bfa" stroke-width="3.6" stroke-linecap="round" />
  <line x1="${Bx}" y1="${By}" x2="${Dx}" y2="${Dy}" stroke="#38bdf8" stroke-width="3.6" stroke-linecap="round" />
  <line x1="${Dx}" y1="${Dy}" x2="${Cx}" y2="${Cy}" stroke="#a78bfa" stroke-width="3.6" stroke-linecap="round" />

  <!-- Angle bisector AD -->
  <line x1="${Ax}" y1="${Ay}" x2="${Dx}" y2="${Dy}" stroke="#34d399" stroke-width="3.4" stroke-dasharray="9 6" stroke-linecap="round" />
  ${badge(adMid.x + 4, adMid.y - 4, adTag, '#34d399', '#a7f3d0', strictArabic ? 104 : 112)}

  <!-- Dimension lines beneath BC for BD, DC, and total BC -->
  <line x1="${Bx}" y1="${By + 18}" x2="${Bx}" y2="${By + 36}" stroke="#38bdf8" stroke-width="1.6" />
  <line x1="${Dx}" y1="${Dy + 18}" x2="${Dx}" y2="${Dy + 36}" stroke="#34d399" stroke-width="1.6" />
  <line x1="${Cx}" y1="${Cy + 18}" x2="${Cx}" y2="${Cy + 36}" stroke="#a78bfa" stroke-width="1.6" />
  <line x1="${Bx}" y1="${By + 28}" x2="${Dx}" y2="${Dy + 28}" stroke="#38bdf8" stroke-width="2" />
  <line x1="${Dx}" y1="${Dy + 28}" x2="${Cx}" y2="${Cy + 28}" stroke="#a78bfa" stroke-width="2" />
  ${badge((Bx + Dx) / 2, By + 30, bdText, '#38bdf8', '#bae6fd', 102)}
  ${badge((Dx + Cx) / 2, Dy + 30, dcText, '#a78bfa', '#ddd6fe', 102)}

  ${bcText ? `<line x1="${Bx}" y1="${By + 58}" x2="${Cx}" y2="${Cy + 58}" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="5 4" /><line x1="${Bx}" y1="${By + 50}" x2="${Bx}" y2="${By + 66}" stroke="#94a3b8" stroke-width="1.5" /><line x1="${Cx}" y1="${Cy + 50}" x2="${Cx}" y2="${Cy + 66}" stroke="#94a3b8" stroke-width="1.5" />${badge((Bx + Cx) / 2, By + 59, bcText, '#64748b', '#e2e8f0', 120)}` : ''}

  <!-- Side badges for AB and AC -->
  ${badge(abLabelPos.x, abLabelPos.y, abText, '#38bdf8', '#e0f2fe', 112)}
  ${badge(acLabelPos.x, acLabelPos.y, acText, '#a78bfa', '#ede9fe', 112)}

  <!-- Vertices -->
  ${dot(Ax, Ay, 6.5, '#fbbf24')}
  ${dot(Bx, By, 6.5, '#38bdf8')}
  ${dot(Cx, Cy, 6.5, '#a78bfa')}
  ${dot(Dx, Dy, 6.5, '#34d399')}

  <!-- Crisp vertex labels -->
  <text x="${Ax}" y="${Ay - 18}" text-anchor="middle" fill="#fde68a" font-size="19" font-weight="900">${escapeXml(A)}</text>
  <text x="${Bx - 24}" y="${By + 8}" text-anchor="middle" fill="#bae6fd" font-size="19" font-weight="900">${escapeXml(B)}</text>
  <text x="${Cx + 24}" y="${Cy + 8}" text-anchor="middle" fill="#ddd6fe" font-size="19" font-weight="900">${escapeXml(C)}</text>
  <text x="${Dx}" y="${Dy - 12}" text-anchor="middle" fill="#6ee7b7" font-size="17" font-weight="900">${escapeXml(D)}</text>

  <!-- Equal angle annotation -->
  <text x="${W - 28}" y="68" text-anchor="end" fill="#fde68a" font-size="12.5" font-weight="700" direction="${strictArabic ? 'rtl' : 'ltr'}">${escapeXml(strictArabic ? `∠${B}${A}${D} = ∠${D}${A}${C}` : `∠${B}${A}${D} = ∠${D}${A}${C}`)}</text>

  <!-- Bottom formula card -->
  <rect x="64" y="400" width="${W - 128}" height="48" rx="12" fill="#13223e" stroke="#38bdf8" stroke-opacity="0.55" stroke-width="1.6" />
  <text x="${W / 2}" y="430" text-anchor="middle" fill="#f8fafc" font-size="16" font-weight="800" direction="ltr">${escapeXml(ratioFormula)}</text>
</svg>`;

  return {
    kind: 'interior_bisector',
    title: titleText,
    subtitle: subtitleText,
    formula: ratioFormula,
    svg,
    labels: [A, B, C, D, abText, acText, bdText, dcText, ...(bcText ? [bcText] : [])],
  };
}

function buildExteriorBisectorSvg(params: BisectorParams, strictArabic: boolean): GeometryFigureResult {
  const A = strictArabic ? 'أ' : params.vertexTop;
  const B = strictArabic ? 'ب' : params.vertexLeft;
  const C = strictArabic ? 'ج' : params.vertexRight;
  const D = strictArabic ? 'د' : params.footPoint;
  const unitLabel = strictArabic ? (params.unit === 'mm' ? 'مم' : params.unit === 'm' ? 'م' : 'سم') : params.unit;

  const W = 820;
  const H = 450;
  const Ax = 310;
  const Ay = 128;
  const Bx = 135;
  const By = 315;
  const Cx = 425;
  const Cy = 315;
  const Dx = 690;
  const Dy = 315;

  const abText = params.sideLeft !== undefined ? `${A}${B} = ${formatNum(params.sideLeft)} ${unitLabel}` : `${A}${B}`;
  const acText = params.sideRight !== undefined ? `${A}${C} = ${formatNum(params.sideRight)} ${unitLabel}` : `${A}${C}`;
  const titleText = strictArabic
    ? `منصف الزاوية الخارجية في المثلث ${A}${B}${C}`
    : `Exterior Angle Bisector Theorem — △${A}${B}${C}`;
  const subtitleText = strictArabic
    ? `المنصف الخارجي ${A}${D} يقطع امتداد القاعدة ${B}${C} في النقطة ${D}`
    : `Exterior bisector ${A}${D} intersects extended base ${B}${C} at point ${D}`;
  const ratioFormula = `${A}${B} / ${A}${C} = ${B}${D} / ${C}${D}`;

  const badge = (cx: number, cy: number, text: string, stroke: string, textColor: string, w = 104) =>
    `<g><rect x="${(cx - w / 2).toFixed(1)}" y="${(cy - 13).toFixed(1)}" width="${w}" height="26" rx="8" fill="#0f1b33" stroke="${stroke}" stroke-width="1.6" /><text x="${cx.toFixed(1)}" y="${(cy + 5).toFixed(1)}" text-anchor="middle" fill="${textColor}" font-size="13" font-weight="700" direction="ltr">${escapeXml(text)}</text></g>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet" direction="ltr" font-family="'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif">
  <defs>
    <pattern id="extGrid" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#1e2f4f" stroke-width="0.9" />
    </pattern>
  </defs>
  <rect x="0" y="0" width="${W}" height="${H}" rx="16" fill="#0b1528" />
  <rect x="0" y="0" width="${W}" height="${H}" rx="16" fill="url(#extGrid)" />
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="15" fill="none" stroke="#334c78" stroke-width="2" />
  <text x="${W / 2}" y="38" text-anchor="middle" fill="#f8fafc" font-size="18.5" font-weight="800" direction="${strictArabic ? 'rtl' : 'ltr'}">${escapeXml(titleText)}</text>

  <polygon points="${Ax},${Ay} ${Bx},${By} ${Cx},${Cy}" fill="#38bdf8" fill-opacity="0.14" />
  <!-- Extension of BA upward to show exterior angle -->
  <line x1="${Bx}" y1="${By}" x2="${Ax + 95}" y2="${Ay - 102}" stroke="#64748b" stroke-width="2" stroke-dasharray="6 5" />
  <!-- Base extension BC -> D -->
  <line x1="${Cx}" y1="${Cy}" x2="${Dx}" y2="${Dy}" stroke="#94a3b8" stroke-width="2.4" stroke-dasharray="7 5" />
  <!-- Triangle sides -->
  <line x1="${Ax}" y1="${Ay}" x2="${Bx}" y2="${By}" stroke="#38bdf8" stroke-width="3.6" />
  <line x1="${Ax}" y1="${Ay}" x2="${Cx}" y2="${Cy}" stroke="#a78bfa" stroke-width="3.6" />
  <line x1="${Bx}" y1="${By}" x2="${Cx}" y2="${Cy}" stroke="#e2e8f0" stroke-width="3.4" />
  <!-- Exterior bisector AD -->
  <line x1="${Ax}" y1="${Ay}" x2="${Dx}" y2="${Dy}" stroke="#34d399" stroke-width="3.4" stroke-linecap="round" />

  ${badge(172, 208, abText, '#38bdf8', '#e0f2fe', 96)}
  ${badge(395, 210, acText, '#a78bfa', '#ede9fe', 96)}
  ${badge(535, 205, strictArabic ? `المنصف ${A}${D}` : `Bisector ${A}${D}`, '#34d399', '#a7f3d0', 112)}
  ${badge(280, 344, `${B}${C}`, '#64748b', '#e2e8f0', 64)}
  ${badge(558, 344, `${C}${D}`, '#a78bfa', '#ddd6fe', 64)}

  <circle cx="${Ax}" cy="${Ay}" r="6.5" fill="#fbbf24" stroke="#0b1324" stroke-width="2.5" />
  <circle cx="${Bx}" cy="${By}" r="6.5" fill="#38bdf8" stroke="#0b1324" stroke-width="2.5" />
  <circle cx="${Cx}" cy="${Cy}" r="6.5" fill="#a78bfa" stroke="#0b1324" stroke-width="2.5" />
  <circle cx="${Dx}" cy="${Dy}" r="6.5" fill="#34d399" stroke="#0b1324" stroke-width="2.5" />

  <text x="${Ax - 22}" y="${Ay - 8}" text-anchor="middle" fill="#fde68a" font-size="19" font-weight="900">${escapeXml(A)}</text>
  <text x="${Bx - 22}" y="${By + 8}" text-anchor="middle" fill="#bae6fd" font-size="19" font-weight="900">${escapeXml(B)}</text>
  <text x="${Cx}" y="${Cy + 28}" text-anchor="middle" fill="#ddd6fe" font-size="19" font-weight="900">${escapeXml(C)}</text>
  <text x="${Dx + 22}" y="${Dy + 8}" text-anchor="middle" fill="#6ee7b7" font-size="19" font-weight="900">${escapeXml(D)}</text>

  <rect x="110" y="380" width="${W - 220}" height="48" rx="12" fill="#13223e" stroke="#38bdf8" stroke-opacity="0.55" stroke-width="1.6" />
  <text x="${W / 2}" y="410" text-anchor="middle" fill="#f8fafc" font-size="16" font-weight="800" direction="ltr">${escapeXml(ratioFormula)}</text>
</svg>`;

  return {
    kind: 'exterior_bisector',
    title: titleText,
    subtitle: subtitleText,
    formula: ratioFormula,
    svg,
    labels: [A, B, C, D, abText, acText],
  };
}

function buildRightTriangleSvg(text: string, strictArabic: boolean): GeometryFigureResult {
  const A = strictArabic ? 'أ' : 'A';
  const B = strictArabic ? 'ب' : 'B';
  const C = strictArabic ? 'ج' : 'C';
  const unit = detectUnit(text);
  const unitLabel = strictArabic ? (unit === 'mm' ? 'مم' : unit === 'm' ? 'م' : 'سم') : unit;
  const ab = parseLength(text, 'A', 'B');
  const bc = parseLength(text, 'B', 'C');
  const ac = parseLength(text, 'A', 'C');

  const W = 800;
  const H = 440;
  const Bx = 210;
  const By = 315;
  const Ax = 210;
  const Ay = 105;
  const Cx = 580;
  const Cy = 315;

  const titleText = strictArabic
    ? `المثلث قائم الزاوية ونظرية فيثاغورس`
    : `Right Triangle & Pythagoras — △${A}${B}${C}`;
  const subtitleText = strictArabic
    ? `مربع طول الوتر يساوي مجموع مربعي طولي ضلعي القائمة`
    : `Square of hypotenuse equals the sum of squares of the two legs`;
  const formula = `${A}${C}² = ${A}${B}² + ${B}${C}²`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet" direction="ltr" font-family="'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif">
  <defs>
    <pattern id="rtGrid" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#1e2f4f" stroke-width="0.9" />
    </pattern>
  </defs>
  <rect x="0" y="0" width="${W}" height="${H}" rx="16" fill="#0b1528" />
  <rect x="0" y="0" width="${W}" height="${H}" rx="16" fill="url(#rtGrid)" />
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="15" fill="none" stroke="#334c78" stroke-width="2" />
  <text x="${W / 2}" y="40" text-anchor="middle" fill="#f8fafc" font-size="18.5" font-weight="800" direction="${strictArabic ? 'rtl' : 'ltr'}">${escapeXml(titleText)}</text>

  <polygon points="${Ax},${Ay} ${Bx},${By} ${Cx},${Cy}" fill="#38bdf8" fill-opacity="0.14" />
  <polyline points="${Bx},${By - 28} ${Bx + 28},${By - 28} ${Bx + 28},${By}" fill="none" stroke="#fbbf24" stroke-width="2.6" />
  <line x1="${Ax}" y1="${Ay}" x2="${Bx}" y2="${By}" stroke="#38bdf8" stroke-width="3.8" />
  <line x1="${Bx}" y1="${By}" x2="${Cx}" y2="${Cy}" stroke="#34d399" stroke-width="3.8" />
  <line x1="${Ax}" y1="${Ay}" x2="${Cx}" y2="${Cy}" stroke="#a78bfa" stroke-width="3.8" />

  <circle cx="${Ax}" cy="${Ay}" r="6.5" fill="#fbbf24" stroke="#0b1324" stroke-width="2.5" />
  <circle cx="${Bx}" cy="${By}" r="6.5" fill="#38bdf8" stroke="#0b1324" stroke-width="2.5" />
  <circle cx="${Cx}" cy="${Cy}" r="6.5" fill="#34d399" stroke="#0b1324" stroke-width="2.5" />

  <text x="${Ax - 22}" y="${Ay + 4}" text-anchor="middle" fill="#fde68a" font-size="19" font-weight="900">${escapeXml(A)}</text>
  <text x="${Bx - 24}" y="${By + 10}" text-anchor="middle" fill="#bae6fd" font-size="19" font-weight="900">${escapeXml(B)}</text>
  <text x="${Cx + 24}" y="${Cy + 10}" text-anchor="middle" fill="#6ee7b7" font-size="19" font-weight="900">${escapeXml(C)}</text>

  <text x="160" y="216" text-anchor="middle" fill="#bae6fd" font-size="15" font-weight="700">${escapeXml(ab !== undefined ? `${A}${B} = ${formatNum(ab)} ${unitLabel}` : `${A}${B}`)}</text>
  <text x="395" y="346" text-anchor="middle" fill="#a7f3d0" font-size="15" font-weight="700">${escapeXml(bc !== undefined ? `${B}${C} = ${formatNum(bc)} ${unitLabel}` : `${B}${C}`)}</text>
  <text x="425" y="192" text-anchor="middle" fill="#ddd6fe" font-size="15.5" font-weight="800">${escapeXml(ac !== undefined ? `${A}${C} = ${formatNum(ac)} ${unitLabel}` : `${A}${C}`)}</text>

  <rect x="130" y="372" width="${W - 260}" height="46" rx="12" fill="#13223e" stroke="#38bdf8" stroke-opacity="0.55" stroke-width="1.6" />
  <text x="${W / 2}" y="401" text-anchor="middle" fill="#f8fafc" font-size="16" font-weight="800" direction="ltr">${escapeXml(formula)}</text>
</svg>`;

  return {
    kind: 'right_triangle',
    title: titleText,
    subtitle: subtitleText,
    formula,
    svg,
    labels: [A, B, C],
  };
}

function buildParallelTriangleSvg(text: string, strictArabic: boolean): GeometryFigureResult {
  const A = strictArabic ? 'أ' : 'A';
  const B = strictArabic ? 'ب' : 'B';
  const C = strictArabic ? 'ج' : 'C';
  const D = strictArabic ? 'د' : 'D';
  const E = strictArabic ? 'هـ' : 'E';

  const W = 800;
  const H = 440;
  const Ax = 390;
  const Ay = 88;
  const Bx = 175;
  const By = 315;
  const Cx = 625;
  const Cy = 315;
  const t = 0.52;
  const Dx = Ax + (Bx - Ax) * t;
  const Dy = Ay + (By - Ay) * t;
  const Ex = Ax + (Cx - Ax) * t;
  const Ey = Ay + (Cy - Ay) * t;

  const unit = detectUnit(text);
  const unitLabel = strictArabic ? (unit === 'mm' ? 'مم' : unit === 'm' ? 'م' : 'سم') : unit;
  const ad = parseLength(text, 'A', 'D');
  const db = parseLength(text, 'D', 'B');
  const ae = parseLength(text, 'A', 'E');
  const ec = parseLength(text, 'E', 'C');

  const titleText = strictArabic
    ? `التوازي داخل المثلث (نظرية تاليس)`
    : `Parallel Lines in Triangle (Thales Theorem) — ${D}${E} ∥ ${B}${C}`;
  const subtitleText = strictArabic
    ? `المستقيم ${D}${E} يوازي القاعدة ${B}${C} ويقسم الضلعين بنسبة متساوية`
    : `Segment ${D}${E} is parallel to base ${B}${C}, creating proportional sides`;
  const formula = `${A}${D} / ${D}${B} = ${A}${E} / ${E}${C}`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet" direction="ltr" font-family="'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif">
  <defs>
    <pattern id="thGrid" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#1e2f4f" stroke-width="0.9" />
    </pattern>
  </defs>
  <rect x="0" y="0" width="${W}" height="${H}" rx="16" fill="#0b1528" />
  <rect x="0" y="0" width="${W}" height="${H}" rx="16" fill="url(#thGrid)" />
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="15" fill="none" stroke="#334c78" stroke-width="2" />
  <text x="${W / 2}" y="40" text-anchor="middle" fill="#f8fafc" font-size="18.5" font-weight="800" direction="${strictArabic ? 'rtl' : 'ltr'}">${escapeXml(titleText)}</text>

  <polygon points="${Ax},${Ay} ${Dx},${Dy} ${Ex},${Ey}" fill="#34d399" fill-opacity="0.16" />
  <polygon points="${Dx},${Dy} ${Bx},${By} ${Cx},${Cy} ${Ex},${Ey}" fill="#38bdf8" fill-opacity="0.09" />
  <line x1="${Ax}" y1="${Ay}" x2="${Bx}" y2="${By}" stroke="#38bdf8" stroke-width="3.6" />
  <line x1="${Ax}" y1="${Ay}" x2="${Cx}" y2="${Cy}" stroke="#a78bfa" stroke-width="3.6" />
  <line x1="${Bx}" y1="${By}" x2="${Cx}" y2="${Cy}" stroke="#fbbf24" stroke-width="3.8" />
  <line x1="${Dx}" y1="${Dy}" x2="${Ex}" y2="${Ey}" stroke="#34d399" stroke-width="3.8" />

  <!-- Parallel chevrons -->
  <polyline points="392,${Dy - 8} 404,${Dy} 392,${Dy + 8}" fill="none" stroke="#34d399" stroke-width="2.6" />
  <polyline points="392,${By - 8} 404,${By} 392,${By + 8}" fill="none" stroke="#fbbf24" stroke-width="2.6" />

  <text x="${Ax}" y="${Ay - 18}" text-anchor="middle" fill="#fde68a" font-size="19" font-weight="900">${escapeXml(A)}</text>
  <text x="${Bx - 24}" y="${By + 8}" text-anchor="middle" fill="#bae6fd" font-size="19" font-weight="900">${escapeXml(B)}</text>
  <text x="${Cx + 24}" y="${Cy + 8}" text-anchor="middle" fill="#ddd6fe" font-size="19" font-weight="900">${escapeXml(C)}</text>
  <text x="${Dx - 24}" y="${Dy + 5}" text-anchor="middle" fill="#6ee7b7" font-size="18" font-weight="900">${escapeXml(D)}</text>
  <text x="${Ex + 24}" y="${Ey + 5}" text-anchor="middle" fill="#6ee7b7" font-size="18" font-weight="900">${escapeXml(E)}</text>

  ${ad !== undefined ? `<text x="${(Ax + Dx) / 2 - 44}" y="${(Ay + Dy) / 2}" text-anchor="middle" fill="#bae6fd" font-size="14" font-weight="700">${escapeXml(`${formatNum(ad)} ${unitLabel}`)}</text>` : ''}
  ${db !== undefined ? `<text x="${(Bx + Dx) / 2 - 44}" y="${(By + Dy) / 2}" text-anchor="middle" fill="#bae6fd" font-size="14" font-weight="700">${escapeXml(`${formatNum(db)} ${unitLabel}`)}</text>` : ''}
  ${ae !== undefined ? `<text x="${(Ax + Ex) / 2 + 44}" y="${(Ay + Ey) / 2}" text-anchor="middle" fill="#ddd6fe" font-size="14" font-weight="700">${escapeXml(`${formatNum(ae)} ${unitLabel}`)}</text>` : ''}
  ${ec !== undefined ? `<text x="${(Cx + Ex) / 2 + 44}" y="${(Cy + Ey) / 2}" text-anchor="middle" fill="#ddd6fe" font-size="14" font-weight="700">${escapeXml(`${formatNum(ec)} ${unitLabel}`)}</text>` : ''}

  <circle cx="${Ax}" cy="${Ay}" r="6" fill="#fbbf24" stroke="#0b1324" stroke-width="2" />
  <circle cx="${Bx}" cy="${By}" r="6" fill="#38bdf8" stroke="#0b1324" stroke-width="2" />
  <circle cx="${Cx}" cy="${Cy}" r="6" fill="#a78bfa" stroke="#0b1324" stroke-width="2" />
  <circle cx="${Dx}" cy="${Dy}" r="6" fill="#34d399" stroke="#0b1324" stroke-width="2" />
  <circle cx="${Ex}" cy="${Ey}" r="6" fill="#34d399" stroke="#0b1324" stroke-width="2" />

  <rect x="130" y="370" width="${W - 260}" height="46" rx="12" fill="#13223e" stroke="#38bdf8" stroke-opacity="0.55" stroke-width="1.6" />
  <text x="${W / 2}" y="399" text-anchor="middle" fill="#f8fafc" font-size="16" font-weight="800" direction="ltr">${escapeXml(formula)}</text>
</svg>`;

  return {
    kind: 'parallel_triangle',
    title: titleText,
    subtitle: subtitleText,
    formula,
    svg,
    labels: [A, B, C, D, E],
  };
}

/**
 * Detects whether a given lesson/diagram text describes a geometric figure we can render
 * accurately and mathematically as a crisp high-contrast SVG instead of stacked dark boxes.
 */
export function buildGeometryFigureFromContext(
  contextText: string,
  options?: { strictArabic?: boolean; preferDiagramText?: string }
): GeometryFigureResult | null {
  const strictArabic = Boolean(options?.strictArabic);
  const combined = [options?.preferDiagramText || '', contextText || '']
    .filter(Boolean)
    .join('\n');
  if (!combined.trim()) return null;

  const isExteriorBisector =
    /منصف\s*(?:الزاوية\s*)?الخارجي|exterior\s+angle\s+bisector|external\s+(?:angle\s+)?bisector/i.test(
      combined
    );
  const hasExplicitInterior =
    /منصف\s*(?:الزاوية\s*)?الداخلي|interior\s+angle\s+bisector|internal\s+(?:angle\s+)?bisector|المنصف\s*الداخلي/i.test(
      combined
    );
  const isInteriorBisector =
    hasExplicitInterior ||
    (!isExteriorBisector &&
      /angle\s+bisector\s+theorem|نظرية\s*منصف\s*الزاوية/i.test(combined));

  // Also detect diagram/mermaid text referencing bisector directly
  const diagramMentionsBisector =
    Boolean(options?.preferDiagramText) &&
    /bisector|منصف/i.test(options!.preferDiagramText!);

  if (isExteriorBisector && !hasExplicitInterior) {
    const params = detectBisectorParams(combined);
    if (params) {
      return buildExteriorBisectorSvg(params, strictArabic);
    }
  }

  if (isInteriorBisector || diagramMentionsBisector) {
    const params = detectBisectorParams(combined);
    if (params) {
      return buildInteriorBisectorSvg(params, strictArabic);
    }
  }

  const isParallelTriangle =
    /thales|نظرية\s*تاليس|مستقيم\s*يوازي\s*(?:أحد\s*)?أضلاع\s*المثلث|parallel\s+(?:line|segment).{0,35}triangle|DE\s*\\parallel\s*BC/i.test(
      combined
    );
  if (isParallelTriangle) {
    return buildParallelTriangleSvg(combined, strictArabic);
  }

  const isRightTriangle =
    /فيثاغورس|pythagor|مثلث\s*قائم\s*الزاوية|right\s+triangle/i.test(
      options?.preferDiagramText || ''
    );
  if (isRightTriangle) {
    return buildRightTriangleSvg(combined, strictArabic);
  }

  return null;
}

/**
 * Checks whether a Mermaid or diagram JSON block looks like a generic stacked flowchart
 * trying to depict a geometric example (like Angle Bisector, Thales, or Pythagoras).
 */
export function shouldUpgradeDiagramToGeometryFigure(
  diagramRawCode: string,
  lessonContextText?: string
): boolean {
  const combined = `${diagramRawCode || ''}\n${lessonContextText || ''}`;
  const rawMentionsGeometry =
    /bisector|منصف|triangle|مثلث|pythagor|فيثاغورس|thales|تاليس|زاوية\s*الداخل|AB\s*=\s*\d|AC\s*=\s*\d|BD\s*=\s*\d/i.test(
      diagramRawCode || ''
    );
  if (rawMentionsGeometry) return true;
  if (
    lessonContextText &&
    /منصف\s*(?:الزاوية\s*)?(?:الداخلي|الخارجي)|(?:interior|exterior|internal)\s+angle\s+bisector|نظرية\s*تاليس|thales/i.test(
      combined
    )
  ) {
    return true;
  }
  return false;
}

const DARK_COLOR_HEX_REGEX = /^#(?:000|000000|020617|0a0a0a|0f172a|111|111111|111827|171717|1e293b|222|222222|262626|333|333333|334155)$/i;

/**
 * Lifts low-contrast black/very-dark strokes and text inside AI-generated SVGs so figures
 * are crisp and bright against MERIDIAN's dark canvas (without altering dark background rects).
 */
export function enhanceSvgContrastForDarkUi(sanitizedSvg: string): string {
  if (!sanitizedSvg) return '';

  return sanitizedSvg.replace(
    /<(line|path|polyline|polygon|circle|ellipse|rect|text|tspan)\b([^>]*?)(\/?)>/gi,
    (full, rawTag: string, rawAttrs: string, selfClose: string) => {
      const tag = rawTag.toLowerCase();
      let attrs = rawAttrs;

      // Skip huge background canvas rects so they stay sleek navy
      const isCanvasRect =
        tag === 'rect' &&
        /(?:width\s*=\s*"(?:100%|[4-9]\d\d|\d{4,})"|x\s*=\s*"0"\s+y\s*=\s*"0")/i.test(attrs);
      if (isCanvasRect) {
        return full;
      }

      if (tag === 'text' || tag === 'tspan') {
        if (/\bfill\s*=\s*"([^"]+)"/i.test(attrs)) {
          attrs = attrs.replace(/\bfill\s*=\s*"([^"]+)"/i, (m, val: string) => {
            const v = val.trim().toLowerCase();
            if (v === 'black' || DARK_COLOR_HEX_REGEX.test(v)) {
              return 'fill="#f8fafc"';
            }
            return m;
          });
        } else {
          attrs = `${attrs} fill="#f8fafc"`;
        }
        return `<${rawTag}${attrs}${selfClose}>`;
      }

      // Lift dark/black strokes on geometric shapes and lines
      attrs = attrs.replace(/\bstroke\s*=\s*"([^"]+)"/i, (m, val: string) => {
        const v = val.trim().toLowerCase();
        if (v === 'black' || DARK_COLOR_HEX_REGEX.test(v)) {
          return 'stroke="#38bdf8"';
        }
        return m;
      });

      // Lift dark solid fills on small non-background rects/shapes
      if (tag === 'rect' || tag === 'circle' || tag === 'polygon') {
        attrs = attrs.replace(/\bfill\s*=\s*"([^"]+)"/i, (m, val: string) => {
          const v = val.trim().toLowerCase();
          if (v === 'black' || v === '#000' || v === '#000000') {
            return 'fill="#172554"';
          }
          return m;
        });
      }

      return `<${rawTag}${attrs}${selfClose}>`;
    }
  );
}

/**
 * Ensures root `<svg>` has explicit numeric `width` and `height` attributes matching its viewBox
 * so rasterizing to `<canvas>` for PNG download works reliably across all browsers.
 */
export function ensureExplicitSvgPixelSize(
  sanitizedSvg: string,
  width: number,
  height: number
): string {
  const safeW = Math.max(320, Math.round(width || 800));
  const safeH = Math.max(200, Math.round(height || 450));
  return sanitizedSvg.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    const cleaned = attrs
      .replace(/\swidth\s*=\s*"[^"]*"/gi, '')
      .replace(/\sheight\s*=\s*"[^"]*"/gi, '');
    return `<svg${cleaned} width="${safeW}" height="${safeH}">`;
  });
}

/**
 * Generates a clean, high-contrast fallback relation card data structure when a Mermaid
 * or diagram block fails to parse or contains invalid syntax, guaranteeing users never see
 * an empty black box.
 */
export function buildFallbackDiagramSummary(
  rawCode: string,
  strictArabic: boolean
): { title: string; points: string[] } {
  const cleanedLines = (rawCode || '')
    .replace(/^```[a-zA-Z0-9_-]*\s*/i, '')
    .replace(/\s*```$/i, '')
    .split('\n')
    .map((line) => {
      if (/^\s*(?:flowchart|graph|sequenceDiagram|classDiagram|mindmap)\b/i.test(line)) {
        return '';
      }
      // Protect LaTeX math segments ($...$, $$...$$, \[...\], \(...\)) before stripping diagram brackets
      const placeholders: string[] = [];
      const protectedLine = line.replace(
        /\$\$[\s\S]+?\$\$|\$[^\n$]+?\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\\(?:frac|dfrac|tfrac|sqrt|text|overline)\s*(?:\[[^\]]*\])?(?:\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}){1,2}/g,
        (match) => {
          const token = `@@MATH_${placeholders.length}@@`;
          placeholders.push(match);
          return token;
        }
      );
      const cleaned = protectedLine
        .replace(/-->|==>|-\.->|---/g, ' ← ')
        .replace(/\[|\]|\(|\)|\{|\}|"/g, ' ')
        .replace(/^\s*[A-Za-z][A-Za-z0-9_-]*\s*←\s*/, '')
        .replace(/\s+/g, ' ')
        .trim();
      return cleaned.replace(/@@MATH_(\d+)@@/g, (_m, idx) => placeholders[Number(idx)] || '');
    })
    .filter((l) => l.length >= 2);

  const uniquePoints = Array.from(new Set(cleanedLines)).slice(0, 6);
  const title = strictArabic
    ? 'ملخص بصري للعلاقة في الدرس'
    : 'Visual Relation Summary';

  if (uniquePoints.length === 0) {
    return {
      title,
      points: [
        strictArabic
          ? 'راجع عناصر الشرح والمثال التطبيقي بالأعلى لربط القاعدة بالخطوات.'
          : 'Review the worked example above to connect the key rule and its steps.',
      ],
    };
  }

  return { title, points: uniquePoints };
}
