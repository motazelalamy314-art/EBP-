import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURATED_THEME_PRESETS,
  THEME_STORAGE_KEY,
  createDefaultThemeConfig,
  createThemeConfigFromPreset,
  deriveCustomAccentHover,
  getContrastTextColor,
  isLightColor,
  isValidHexColor,
  sanitizeThemeConfig,
} from './themeManager.ts';
import { createInitialState, validateAndParseBackup } from './studyLogic.ts';
import {
  buildFullWorkspaceBackupPayload,
  parseAndValidateWorkspaceBackup,
} from './exportBackupLogic.ts';
import {
  PAGE_LABELS_AR,
  describeWebsiteCommandEgyptian,
  describeWebsiteCommandStrictEgyptian,
  resolvePageFromTarget,
} from './websiteControl.ts';

test('CURATED_THEME_PRESETS defines all 6 required presets with valid hex palettes', () => {
  assert.equal(THEME_STORAGE_KEY, 'meridian_theme_config');
  assert.equal(CURATED_THEME_PRESETS.length, 6);

  const ids = CURATED_THEME_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, [
    'meridian-dark',
    'clean-light',
    'warm-sepia',
    'emerald-focus',
    'ocean-blue',
    'rose-velvet',
  ]);

  for (const preset of CURATED_THEME_PRESETS) {
    assert.ok(isValidHexColor(preset.colors.bgMain));
    assert.ok(isValidHexColor(preset.colors.bgSurface));
    assert.ok(isValidHexColor(preset.colors.bgCard));
    assert.ok(isValidHexColor(preset.colors.border));
    assert.ok(isValidHexColor(preset.colors.accent));
    assert.ok(isValidHexColor(preset.colors.accentHover));
    assert.ok(isValidHexColor(preset.colors.textPrimary));
    assert.ok(isValidHexColor(preset.colors.textSecondary));

    assert.equal(
      isLightColor(preset.colors.bgMain),
      preset.mode === 'light',
      `Luminance mismatch for preset ${preset.id}`
    );
  }
});

test('custom hex validation, contrast text, and hover derivation work safely', () => {
  assert.equal(isValidHexColor('#059669'), true);
  assert.equal(isValidHexColor('#123'), false);
  assert.equal(isValidHexColor('not-a-hex'), false);

  assert.equal(getContrastTextColor('#0f172a'), '#ffffff');
  assert.equal(getContrastTextColor('#facc15'), '#0f172a');

  const hover = deriveCustomAccentHover('#059669');
  assert.equal(isValidHexColor(hover), true);
  assert.notEqual(hover, '#059669');

  const sanitized = sanitizeThemeConfig({
    presetId: 'custom',
    colors: {
      accent: '#16a34a',
      bgMain: '#fafafa',
      bgCard: '#ffffff',
      textPrimary: '#18181b',
    },
  });
  assert.equal(sanitized.presetId, 'custom');
  assert.equal(sanitized.colors.accent, '#16a34a');
  assert.equal(isLightColor(sanitized.colors.bgMain), true);
  assert.equal(isValidHexColor(sanitized.colors.accentHover), true);
});

test('workspace JSON backup preserves custom and preset themeConfig across export/import', () => {
  const state = createInitialState();
  const sepiaTheme = createThemeConfigFromPreset('warm-sepia');
  state.themeConfig = sepiaTheme;

  const payload = buildFullWorkspaceBackupPayload({
    state,
    flashcardDecks: [],
  });
  const json = JSON.stringify(payload);

  const parsedBackup = parseAndValidateWorkspaceBackup(json);
  assert.equal(parsedBackup.appState.themeConfig?.presetId, 'warm-sepia');
  assert.equal(
    parsedBackup.appState.themeConfig?.colors.bgMain,
    sepiaTheme.colors.bgMain
  );
  assert.equal(parsedBackup.appState.settings.theme, 'light');

  const legacyState = createInitialState();
  delete legacyState.themeConfig;
  legacyState.settings.theme = 'light';
  const legacyParsed = validateAndParseBackup(JSON.stringify(legacyState));
  assert.equal(legacyParsed.themeConfig?.presetId, 'clean-light');
  assert.equal(createDefaultThemeConfig().presetId, 'meridian-dark');
});

test('websiteControl resolves themes aliases and outputs Arabic descriptions', () => {
  assert.equal(PAGE_LABELS_AR.themes, 'المظاهر والألوان');
  assert.equal(resolvePageFromTarget('themes'), 'themes');
  assert.equal(resolvePageFromTarget('المظاهر'), 'themes');
  assert.equal(resolvePageFromTarget('المظاهر والألوان'), 'themes');
  assert.equal(resolvePageFromTarget('غيّر لون الموقع'), 'themes');
  assert.equal(resolvePageFromTarget('الألوان'), 'themes');

  const egyptianDesc = describeWebsiteCommandEgyptian({
    action: 'navigate',
    target: 'themes',
  });
  assert.ok(egyptianDesc.includes('المظاهر والألوان'));

  const strictDesc = describeWebsiteCommandStrictEgyptian({
    action: 'navigate',
    target: 'المظاهر',
  });
  assert.ok(strictDesc.includes('المظاهر والألوان'));
  assert.equal(/[A-Za-z]/.test(strictDesc), false);
});
