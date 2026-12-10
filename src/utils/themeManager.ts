export type ThemePresetId =
  | 'meridian-dark'
  | 'clean-light'
  | 'warm-sepia'
  | 'emerald-focus'
  | 'ocean-blue'
  | 'rose-velvet'
  | 'custom';

export interface ThemeColors {
  bgMain: string;
  bgSurface: string;
  bgCard: string;
  border: string;
  accent: string;
  accentHover: string;
  textPrimary: string;
  textSecondary: string;
}

export interface ThemePresetDefinition {
  id: Exclude<ThemePresetId, 'custom'>;
  nameAr: string;
  nameEn: string;
  description: string;
  mode: 'dark' | 'light';
  colors: ThemeColors;
}

export interface ThemeConfig {
  presetId: ThemePresetId;
  colors: ThemeColors;
  updatedAt?: string;
}

export const THEME_STORAGE_KEY = 'meridian_theme_config';
export const DEFAULT_THEME_PRESET_ID: Exclude<ThemePresetId, 'custom'> = 'meridian-dark';

export const CURATED_THEME_PRESETS: ThemePresetDefinition[] = [
  {
    id: 'meridian-dark',
    nameAr: 'الوضع الليلي الكلاسيكي (Meridian Dark)',
    nameEn: 'Meridian Dark',
    description: 'أزرق ليلي عميق مع لمسات بنفسجية مركزة لمذاكرة ليلية مريحة.',
    mode: 'dark',
    colors: {
      bgMain: '#020617',
      bgSurface: '#0b1224',
      bgCard: '#0f172a',
      border: '#1e293b',
      accent: '#4f46e5',
      accentHover: '#6366f1',
      textPrimary: '#f8fafc',
      textSecondary: '#94a3b8',
    },
  },
  {
    id: 'clean-light',
    nameAr: 'الوضع النهاري المريح (Clean Light)',
    nameEn: 'Clean Light',
    description: 'أبيض ناصع مريح للعين مع تباين واضح للمذاكرة في الإضاءة النهارية.',
    mode: 'light',
    colors: {
      bgMain: '#f8fafc',
      bgSurface: '#ffffff',
      bgCard: '#ffffff',
      border: '#e2e8f0',
      accent: '#4f46e5',
      accentHover: '#4338ca',
      textPrimary: '#0f172a',
      textSecondary: '#475569',
    },
  },
  {
    id: 'warm-sepia',
    nameAr: 'الوضع الدافئ للقراءة (Warm Sepia)',
    nameEn: 'Warm Sepia',
    description: 'ألوان ورقية كريمية دافئة تقلل إجهاد العين أثناء القراءة الطويلة.',
    mode: 'light',
    colors: {
      bgMain: '#f4ecd8',
      bgSurface: '#fbf6ea',
      bgCard: '#fffaf0',
      border: '#dfd1b8',
      accent: '#b45309',
      accentHover: '#92400e',
      textPrimary: '#2c221a',
      textSecondary: '#6b5744',
    },
  },
  {
    id: 'emerald-focus',
    nameAr: 'الأخضر الزمردي (Emerald Focus)',
    nameEn: 'Emerald Focus',
    description: 'خلفية غابية هادئة مع لون زمردي يرفع التركيز الذهني.',
    mode: 'dark',
    colors: {
      bgMain: '#04130f',
      bgSurface: '#071e18',
      bgCard: '#0b2921',
      border: '#174739',
      accent: '#059669',
      accentHover: '#10b981',
      textPrimary: '#ecfdf5',
      textSecondary: '#93c5b4',
    },
  },
  {
    id: 'ocean-blue',
    nameAr: 'الأزرق المحيطي (Ocean Blue)',
    nameEn: 'Ocean Blue',
    description: 'أزرق بحري عميق مع إضاءة سماوية صافية لصفاء الذهن.',
    mode: 'dark',
    colors: {
      bgMain: '#04101c',
      bgSurface: '#081b2d',
      bgCard: '#0c243b',
      border: '#183d5e',
      accent: '#0284c7',
      accentHover: '#0ea5e9',
      textPrimary: '#f0f9ff',
      textSecondary: '#8fb9d6',
    },
  },
  {
    id: 'rose-velvet',
    nameAr: 'الوردي الملكي (Rose Velvet)',
    nameEn: 'Rose Velvet',
    description: 'فحمي مخملي دافئ مع لمسات وردية ملكية عصرية.',
    mode: 'dark',
    colors: {
      bgMain: '#140914',
      bgSurface: '#1e0f1e',
      bgCard: '#271427',
      border: '#452245',
      accent: '#db2777',
      accentHover: '#ec4899',
      textPrimary: '#fdf2f8',
      textSecondary: '#cfa3be',
    },
  },
];

export function isValidHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test((value || '').trim());
}

export function normalizeHexColor(raw: string, fallback: string): string {
  const trimmed = (raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  const shortMatch = trimmed.match(/^#([0-9a-fA-F]{3})$/);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback.toLowerCase();
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHexColor(hex, '#000000').slice(1);
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function blendHexColors(hexA: string, hexB: string, ratioB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, ratioB));
  return rgbToHex(
    a.r + (b.r - a.r) * t,
    a.g + (b.g - a.g) * t,
    a.b + (b.b - a.b) * t
  );
}

export function computeRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const linearize = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

export function isLightColor(hex: string): boolean {
  return computeRelativeLuminance(hex) > 0.38;
}

export function getContrastTextColor(backgroundHex: string): string {
  return computeRelativeLuminance(backgroundHex) > 0.45 ? '#0f172a' : '#ffffff';
}

export function deriveCustomAccentHover(accentHex: string): string {
  const lum = computeRelativeLuminance(accentHex);
  return lum > 0.35
    ? blendHexColors(accentHex, '#000000', 0.16)
    : blendHexColors(accentHex, '#ffffff', 0.18);
}

export function deriveSecondaryTextColor(
  bgMainHex: string,
  textPrimaryHex: string
): string {
  return blendHexColors(textPrimaryHex, bgMainHex, 0.38);
}

export function deriveSurfaceColor(
  bgMainHex: string,
  bgCardHex: string
): string {
  return blendHexColors(bgMainHex, bgCardHex, 0.55);
}

export function deriveBorderColor(
  bgCardHex: string,
  textPrimaryHex: string
): string {
  return isLightColor(bgCardHex)
    ? blendHexColors(bgCardHex, textPrimaryHex, 0.14)
    : blendHexColors(bgCardHex, textPrimaryHex, 0.16);
}

export function getPresetById(presetId: ThemePresetId): ThemePresetDefinition {
  return (
    CURATED_THEME_PRESETS.find((p) => p.id === presetId) ||
    CURATED_THEME_PRESETS[0]
  );
}

export function createThemeConfigFromPreset(
  presetId: Exclude<ThemePresetId, 'custom'> = DEFAULT_THEME_PRESET_ID
): ThemeConfig {
  const preset = getPresetById(presetId);
  return {
    presetId: preset.id,
    colors: { ...preset.colors },
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultThemeConfig(): ThemeConfig {
  return createThemeConfigFromPreset(DEFAULT_THEME_PRESET_ID);
}

export function sanitizeThemeConfig(raw: unknown, fallbackLight = false): ThemeConfig {
  const fallback = createThemeConfigFromPreset(
    fallbackLight ? 'clean-light' : DEFAULT_THEME_PRESET_ID
  );
  if (!raw || typeof raw !== 'object') {
    return fallback;
  }

  const obj = raw as {
    presetId?: unknown;
    colors?: Partial<ThemeColors>;
    updatedAt?: unknown;
  };

  const presetMatch = CURATED_THEME_PRESETS.find((p) => p.id === obj.presetId);
  if (presetMatch && (!obj.colors || typeof obj.colors !== 'object')) {
    return {
      presetId: presetMatch.id,
      colors: { ...presetMatch.colors },
      updatedAt:
        typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
          ? obj.updatedAt
          : undefined,
    };
  }

  const baseColors = presetMatch ? presetMatch.colors : fallback.colors;
  const rawColors = (obj.colors && typeof obj.colors === 'object' ? obj.colors : {}) as Partial<ThemeColors>;

  const bgMain = normalizeHexColor(String(rawColors.bgMain || ''), baseColors.bgMain);
  const bgCard = normalizeHexColor(String(rawColors.bgCard || ''), baseColors.bgCard);
  const bgSurface = normalizeHexColor(
    String(rawColors.bgSurface || ''),
    isValidHexColor(String(rawColors.bgMain || '')) &&
      isValidHexColor(String(rawColors.bgCard || '')) &&
      !presetMatch
      ? deriveSurfaceColor(bgMain, bgCard)
      : baseColors.bgSurface
  );
  const textPrimary = normalizeHexColor(
    String(rawColors.textPrimary || ''),
    baseColors.textPrimary
  );
  const textSecondary = normalizeHexColor(
    String(rawColors.textSecondary || ''),
    isValidHexColor(String(rawColors.textPrimary || '')) && !presetMatch
      ? deriveSecondaryTextColor(bgMain, textPrimary)
      : baseColors.textSecondary
  );
  const border = normalizeHexColor(
    String(rawColors.border || ''),
    isValidHexColor(String(rawColors.bgCard || '')) && !presetMatch
      ? deriveBorderColor(bgCard, textPrimary)
      : baseColors.border
  );
  const accent = normalizeHexColor(String(rawColors.accent || ''), baseColors.accent);
  const accentHover = normalizeHexColor(
    String(rawColors.accentHover || ''),
    isValidHexColor(String(rawColors.accent || '')) && !presetMatch
      ? deriveCustomAccentHover(accent)
      : baseColors.accentHover
  );

  const presetId: ThemePresetId =
    obj.presetId === 'custom'
      ? 'custom'
      : presetMatch
        ? presetMatch.id
        : 'custom';

  return {
    presetId,
    colors: {
      bgMain,
      bgSurface,
      bgCard,
      border,
      accent,
      accentHover,
      textPrimary,
      textSecondary,
    },
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt
        : undefined,
  };
}

export function loadThemeConfigFromStorage(legacyAppTheme?: 'dark' | 'light'): ThemeConfig {
  const fallbackLight = legacyAppTheme === 'light';
  if (typeof window === 'undefined' || !window.localStorage) {
    return createThemeConfigFromPreset(
      fallbackLight ? 'clean-light' : DEFAULT_THEME_PRESET_ID
    );
  }
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw) {
      return sanitizeThemeConfig(JSON.parse(raw), fallbackLight);
    }
    const appStateRaw = window.localStorage.getItem('bacc_ai_study_hub_state_v1');
    if (appStateRaw) {
      const parsedApp = JSON.parse(appStateRaw) as {
        themeConfig?: unknown;
        settings?: { theme?: unknown };
      };
      if (parsedApp?.themeConfig) {
        return sanitizeThemeConfig(
          parsedApp.themeConfig,
          parsedApp?.settings?.theme === 'light'
        );
      }
      if (parsedApp?.settings?.theme === 'light') {
        return createThemeConfigFromPreset('clean-light');
      }
    }
  } catch {
    // ignore storage errors
  }
  return createThemeConfigFromPreset(
    fallbackLight ? 'clean-light' : DEFAULT_THEME_PRESET_ID
  );
}

export function saveThemeConfigToStorage(config: ThemeConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore quota errors
  }
}

export function applyThemeConfigToDocument(
  config: ThemeConfig,
  targetDocument: Document | undefined = typeof document !== 'undefined' ? document : undefined
): void {
  if (!targetDocument) return;
  const root = targetDocument.documentElement;
  const { colors } = config;
  const light = isLightColor(colors.bgMain);
  const accentContrast = getContrastTextColor(colors.accent);
  const controlBg = blendHexColors(colors.bgCard, colors.textPrimary, light ? 0.08 : 0.1);
  const controlHoverBg = blendHexColors(colors.bgCard, colors.textPrimary, light ? 0.14 : 0.16);

  root.style.setProperty('--color-bg-main', colors.bgMain);
  root.style.setProperty('--color-bg-surface', colors.bgSurface);
  root.style.setProperty('--color-bg-card', colors.bgCard);
  root.style.setProperty('--color-border', colors.border);
  root.style.setProperty('--color-accent', colors.accent);
  root.style.setProperty('--color-accent-hover', colors.accentHover);
  root.style.setProperty('--color-text-primary', colors.textPrimary);
  root.style.setProperty('--color-text-secondary', colors.textSecondary);
  root.style.setProperty('--color-accent-contrast', accentContrast);
  root.style.setProperty('--color-bg-control', controlBg);
  root.style.setProperty('--color-bg-control-hover', controlHoverBg);
  root.setAttribute('data-theme-preset', config.presetId);
  root.setAttribute('data-theme-mode', light ? 'light' : 'dark');

  if (light) {
    root.classList.remove('dark');
  } else {
    root.classList.add('dark');
  }
}

export function resetThemeConfigToDefault(): ThemeConfig {
  const def = createDefaultThemeConfig();
  saveThemeConfigToStorage(def);
  applyThemeConfigToDocument(def);
  return def;
}
