/**
 * Theme Store - Manages application themes
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_HARDCORE_SKIN,
  isHardcoreThemeId,
} from '@/lib/persistence/migrations/themeHardcoreV1';
import { THEME_STORE_VERSION, migrateThemeStore } from '@/lib/persistence/migrations/themeFormatThemesV2';
import { pt23LookRegistry } from './pt23Look';
import { useUIStore } from './useUIStore';
import type { MainView } from './uiViews';
import { OPTIONAL_COLOR_VARS, resolveTheme, type FormatThemeLayers, type FormatThemeSelection } from './formatTheme';

export interface ThemeColors {
  // Background colors
  bg: string;
  bgSecondary: string;
  bgTertiary: string;
  bgHover: string;
  bgActive: string;

  // Border colors
  border: string;
  borderLight: string;

  // Accent colors
  accent: string;
  accentSecondary: string;
  accentHighlight: string;
  accentGlow: string;

  // Text colors
  text: string;
  textSecondary: string;
  textMuted: string;
  textInverse: string;

  // Status colors
  error: string;
  success: string;
  warning: string;

  // Tracker-specific colors
  trackerRowEven: string;
  trackerRowOdd: string;
  trackerRowHighlight: string;
  trackerRowCurrent: string;
  trackerRowCursor: string;
  /** Band across the edit row in the pattern grid. Unset: accentGlow. */
  trackerCenterLine?: string;
  trackerBorder: string;     // Channel dividers / borders inside pattern editor

  // Cell colors
  cellNote: string;
  cellInstrument: string;
  cellVolume: string;
  cellEffect: string;
  cellAccent: string;
  cellSlide: string;
  cellEmpty: string;

  // Playback / UI chrome
  playbackCursor: string;   // Playback position line (default: cyan)
  currentRowText: string;   // Text color on the active playback row
  panelShadow: string;      // FT2 panel inset shadow

  // Piano keyboard colors — 7-element array for white key groups.
  // Index 0=C, 1=D, 2=E, 3=F, 4=G, 5=A, 6=B (H in German notation).
  // Only white keys are colored; black keys stay dark.
  pianoKeyColors?: string[];

  // Theme-specific typography — when set, overrides the default Inter/JetBrains Mono fonts.
  // Uses CSS font-family syntax (comma-separated fallback stack).
  fontFamily?: string;
  monoFontFamily?: string;
  fontSize?: string;        // Base font size (e.g., '13px', '12px')

  // Theme-specific control styles
  knobStyle?: 'default' | 'metallic' | 'rubber' | 'vintage' | 'led';
  buttonRadius?: string;    // CSS border-radius (e.g., '2px', '8px', '50%')
  buttonStyle?: 'default' | 'raised' | 'flat' | 'beveled';

  // Format-theme roles (see ./formatTheme.ts). Unset in every user theme: each
  // consumer falls back to the token it used before, so the look is unchanged.
  trackerRowHighlight2?: string;   // second row highlight; falls back to a lightened trackerRowHighlight
  trackerCursorBg?: string;        // pattern-grid caret; falls back to accent
  trackerCursorText?: string;
  trackerCursorRowText?: string;   // pattern-grid text on the current row; falls back to each cell's colour
  trackerNote?: string;            // pattern-grid note text; falls back to textSecondary
  trackerEffectParam?: string;
  trackerLineNumber?: string;      // falls back to textMuted
  trackerLineNumberBeat?: string;  // falls back to accentSecondary
  trackerHeaderBg?: string;
  trackerHeaderText?: string;
  vuMeter?: string;                // channel VU meters; falls back to green/yellow/red segments (fill style: accent)
  vuMeterRamp?: [string, string, string]; // segment colours low/mid/high; wins over vuMeter for segments
  // Instrument editors: canvas-drawn graphs (envelope, wave, table) and knobs
  graphBg?: string;
  graphLine?: string;
  graphFill?: string;
  graphGrid?: string;
  knobBody?: string;
  knobIndicator?: string;
}

export interface Theme {
  id: string;
  name: string;
  colors: ThemeColors;
  /** Non-colour layers of a resolved format theme (device case, treatments, font, palette limit). */
  layers?: FormatThemeLayers;
  /** Only the tokens the active format palette set. Unset in every user theme. */
  formatColors?: Partial<ThemeColors>;
}

// DEViLBOX Modern Theme — Ableton-inspired, warm amber accent, spacious layout
export const modernTheme: Theme = {
  id: 'modern',
  name: 'Modern',
  colors: {
    // Background layers (light → dark: bg, surface, elevated, raised, hover, active)
    bg: '#1a1a1a',
    bgSecondary: '#222222',   // bgSurface — panels, strips
    bgTertiary: '#2c2c2c',    // bgElevated — toolbars, dock
    bgHover: '#404040',
    bgActive: '#4c4c4c',

    // Borders
    border: '#383838',
    borderLight: '#505050',   // borderMid — separators

    // Accent: warm amber
    accent: '#f59e0b',
    accentSecondary: '#b45309',   // accentDim
    accentHighlight: '#22d3ee',
    accentGlow: 'rgba(245, 158, 11, 0.25)',

    // Text
    text: '#f0f0f0',
    textSecondary: '#a0a0a0',
    textMuted: '#606060',
    textInverse: '#1a1a1a',

    // Semantic
    error: '#ef4444',
    success: '#22c55e',
    warning: '#f59e0b',

    // Tracker rows — neutral grey; amber stays on the cursor and accents only
    trackerRowEven: '#1e1e1e',
    trackerRowOdd: '#222222',
    trackerRowHighlight: '#282828',
    trackerRowCurrent: '#2e2e2e',
    trackerCenterLine: 'rgba(255, 255, 255, 0.06)',
    trackerRowCursor: '#f59e0b33',
    trackerBorder: '#282828',

    // Cell colors
    cellNote: '#f0f0f0',
    cellInstrument: '#fbbf24',
    cellVolume: '#22c55e',
    cellEffect: '#f59e0b',
    cellAccent: '#fbbf24',
    cellSlide: '#a0a0a0',
    cellEmpty: '#404040',
    playbackCursor: '#f59e0b',
    currentRowText: '#ffffff',
    panelShadow: '#111111',
  },
};

// Built-in themes (immutable)
const builtinThemes: Theme[] = [modernTheme];

// Hardcore skins: original Amiga tracker looks (AMIGA-HARDCORE). Ids start with
// `hardcore-`; src/styles/hardcore.css styles the chrome under [data-theme^="hardcore-"].
// Kept out of `themes` so the normal theme pickers never list them.
// Workbench 1.3 palette: blue #0055AA, white #FFFFFF, black #000022, orange #FF8800.
const WB13_BLUE = '#0055AA';
const WB13_WHITE = '#FFFFFF';
const WB13_BLACK = '#000022';
const WB13_ORANGE = '#FF8800';
const workbench13Theme: Theme = {
  id: 'hardcore-wb13',
  name: 'Workbench 1.3',
  colors: {
    bg: WB13_BLUE,
    bgSecondary: WB13_BLUE,
    bgTertiary: WB13_BLUE,
    bgHover: WB13_BLACK,
    bgActive: WB13_ORANGE,
    border: WB13_BLACK,
    borderLight: WB13_WHITE,
    accent: WB13_ORANGE,
    accentSecondary: WB13_BLACK,
    accentHighlight: WB13_WHITE,
    accentGlow: 'rgba(255, 136, 0, 0.35)',
    text: WB13_WHITE,
    textSecondary: WB13_WHITE,
    textMuted: WB13_ORANGE,
    textInverse: WB13_BLACK,
    // Four-colour palette: error and warning share orange.
    error: WB13_ORANGE,
    success: WB13_WHITE,
    warning: WB13_ORANGE,
    trackerRowEven: WB13_BLUE,
    trackerRowOdd: WB13_BLUE,
    trackerRowHighlight: '#004488',
    trackerRowCurrent: WB13_BLACK,
    trackerCenterLine: 'rgba(255, 136, 0, 0.35)',
    trackerRowCursor: '#FF880066',
    trackerBorder: WB13_BLACK,
    cellNote: WB13_WHITE,
    cellInstrument: WB13_ORANGE,
    cellVolume: WB13_WHITE,
    cellEffect: WB13_ORANGE,
    cellAccent: WB13_ORANGE,
    cellSlide: WB13_WHITE,
    cellEmpty: '#3377BB',
    playbackCursor: WB13_ORANGE,
    currentRowText: WB13_WHITE,
    panelShadow: WB13_BLACK,
    fontFamily: "'Topaz8', monospace",
    monoFontFamily: "'Topaz8', monospace",
    fontSize: '8px',
    buttonRadius: '0',
    buttonStyle: 'beveled',
  },
};

/** Hardcore skins, listed only by the Settings > Theme skin picker. */
export const hardcoreThemes: Theme[] = [workbench13Theme];

// Placeholder custom theme (uses Modern colors until user customizes)
const defaultCustomTheme: Theme = { id: 'custom', name: 'Custom', colors: { ...modernTheme.colors } };

// Exported themes list — always includes Custom
export let themes: Theme[] = [...builtinThemes, defaultCustomTheme];

/** Rebuild the exported themes array when custom theme changes */
function rebuildThemesList(customColors: ThemeColors | null) {
  // Merge with defaults so persisted colors missing newer keys still have values
  const colors = customColors ? { ...modernTheme.colors, ...customColors } : { ...modernTheme.colors };
  const customTheme: Theme = { id: 'custom', name: 'Custom', colors };
  themes = [...builtinThemes, customTheme];
}

/** Any theme by id: normal themes (incl. Custom) and hardcore skins. */
function findTheme(id: string): Theme | undefined {
  return themes.find(t => t.id === id) ?? hardcoreThemes.find(t => t.id === id);
}

/** Default custom theme — clone of Modern as starting point */
export function getDefaultCustomColors(): ThemeColors {
  return { ...modernTheme.colors };
}

/** Labels for each ThemeColors token, grouped for UI display */
export const THEME_TOKEN_GROUPS: { label: string; tokens: { key: ThemeColorKey; label: string }[] }[] = [
  {
    label: 'Backgrounds',
    tokens: [
      { key: 'bg', label: 'Primary' },
      { key: 'bgSecondary', label: 'Secondary' },
      { key: 'bgTertiary', label: 'Tertiary' },
      { key: 'bgHover', label: 'Hover' },
      { key: 'bgActive', label: 'Active' }
],
  },
  {
    label: 'Borders',
    tokens: [
      { key: 'border', label: 'Border' },
      { key: 'borderLight', label: 'Border Light' }
],
  },
  {
    label: 'Accent',
    tokens: [
      { key: 'accent', label: 'Primary' },
      { key: 'accentSecondary', label: 'Secondary' },
      { key: 'accentHighlight', label: 'Highlight' },
      { key: 'accentGlow', label: 'Glow' }
],
  },
  {
    label: 'Text',
    tokens: [
      { key: 'text', label: 'Primary' },
      { key: 'textSecondary', label: 'Secondary' },
      { key: 'textMuted', label: 'Muted' },
      { key: 'textInverse', label: 'Inverse' }
],
  },
  {
    label: 'Status',
    tokens: [
      { key: 'error', label: 'Error' },
      { key: 'success', label: 'Success' },
      { key: 'warning', label: 'Warning' }
],
  },
  {
    label: 'Tracker Rows',
    tokens: [
      { key: 'trackerRowEven', label: 'Even' },
      { key: 'trackerRowOdd', label: 'Odd' },
      { key: 'trackerRowHighlight', label: 'Highlight' },
      { key: 'trackerRowCurrent', label: 'Current' },
      { key: 'trackerRowCursor', label: 'Cursor' }
],
  },
  {
    label: 'Cell Colors',
    tokens: [
      { key: 'cellNote', label: 'Note' },
      { key: 'cellInstrument', label: 'Instrument' },
      { key: 'cellVolume', label: 'Volume' },
      { key: 'cellEffect', label: 'Effect' },
      { key: 'cellAccent', label: 'Accent' },
      { key: 'cellSlide', label: 'Slide' },
      { key: 'cellEmpty', label: 'Empty' }
],
  },
  {
    label: 'Playback / Chrome',
    tokens: [
      { key: 'playbackCursor', label: 'Playback Cursor' },
      { key: 'currentRowText', label: 'Current Row Text' },
      { key: 'panelShadow', label: 'Panel Shadow' }
],
  }
];

/** Keys in ThemeColors that are actual color values (excludes arrays, fonts, and style fields) */
type ThemeStyleKey = 'pianoKeyColors' | 'fontFamily' | 'monoFontFamily' | 'fontSize' | 'knobStyle' | 'buttonRadius' | 'buttonStyle';
export type ThemeColorKey = NonNullable<{ [K in keyof ThemeColors]-?: K extends ThemeStyleKey ? never : ThemeColors[K] extends string ? K : never }[keyof ThemeColors]>;

interface ThemeStore {
  currentThemeId: string;
  customThemeColors: ThemeColors | null;
  /** Hardcore mode on: currentThemeId is hardcoreSkinId. */
  hardcoreMode: boolean;
  hardcoreSkinId: string;
  /** Normal theme to restore when hardcore mode is switched off. */
  previousThemeId: string;
  setHardcoreMode: (on: boolean) => void;
  setHardcoreSkin: (skinId: string) => void;
  setTheme: (themeId: string) => void;
  getCurrentTheme: () => Theme;
  setCustomColor: (key: ThemeColorKey, value: string) => void;
  resetCustomTheme: () => void;
  copyThemeToCustom: (themeId: string) => void;

  /** Feature flag for per-format editor themes. On by default (owner 2026-12-07); per-format opt-out is `formatThemeOverrides`. */
  formatThemesEnabled: boolean;
  /** Format ids of the loaded song, most specific first. Runtime only. */
  activeFormatKeys: readonly string[] | null;
  setFormatThemesEnabled: (enabled: boolean) => void;
  /** Spike: ProTracker 2.3 look (bevels, PT2 font) for ProTracker-family songs. Off by default. Needs `formatThemesEnabled`. */
  pt23LookEnabled: boolean;
  setPt23LookEnabled: (enabled: boolean) => void;
  setActiveFormat: (keys: readonly string[] | null) => void;
  /** True while a view that always shows the user's theme (DJ, drum pad) is open. Runtime only. */
  defaultThemeOnly: boolean;
  /** Formats (lower-case registry keys) where the user keeps their own theme. Persisted. */
  formatThemeOverrides: readonly string[];
  setFormatThemeOverride: (formatKey: string, keepMyTheme: boolean) => void;
}

/** Views that always show the user's theme, never a format theme or look (owner 2026-12-07). */
const isDefaultThemeView = (view: MainView): boolean => view === 'dj' || view === 'drumpad';

let appliedLayerVars: string[] = [];

// Apply theme to CSS variables. `userTheme` is the user's pick; the format
// theme (if any) is resolved here so every call site gets it.
type ThemeSelection = FormatThemeSelection & { pt23LookEnabled?: boolean; defaultThemeOnly?: boolean };

/** The user's theme with the loaded format's theme on top, unless the open view always shows the user's theme. */
const resolveSelected = (userTheme: Theme, selection: ThemeSelection): Theme =>
  resolveTheme(userTheme, modernTheme, selection.defaultThemeOnly ? { ...selection, formatThemesEnabled: false } : selection, pt23LookRegistry(selection.pt23LookEnabled));

/** Whether the loaded format's theme is in effect: for components that read the format keys themselves. */
export const formatThemeActive = (s: { formatThemesEnabled: boolean; defaultThemeOnly: boolean }): boolean =>
  s.formatThemesEnabled && !s.defaultThemeOnly;

const applyTheme = (userTheme: Theme, selection: ThemeSelection = useThemeStore.getState()) => {
  const root = document.documentElement;
  const theme = resolveSelected(userTheme, selection);
  const { colors, layers } = theme;

  for (const [key, cssVar] of Object.entries(OPTIONAL_COLOR_VARS) as [keyof typeof OPTIONAL_COLOR_VARS, string][]) {
    const value = colors[key];
    if (value) root.style.setProperty(cssVar, value); else root.style.removeProperty(cssVar);
  }
  // Format-theme layers: data attributes for CSS to key on, plus the layer's own variables.
  if (layers?.device) root.setAttribute('data-format-device', layers.device); else root.removeAttribute('data-format-device');
  if (layers?.treatments?.length) root.setAttribute('data-format-treatments', layers.treatments.join(' ')); else root.removeAttribute('data-format-treatments');
  for (const name of appliedLayerVars) root.style.removeProperty(name);
  appliedLayerVars = Object.keys(layers?.cssVars ?? {});
  for (const [name, value] of Object.entries(layers?.cssVars ?? {})) root.style.setProperty(name, value);

  // Set data-theme attribute for theme-specific CSS. A format look with its own chrome
  // (panelBevel) replaces the user theme's skin stylesheet (hardcore.css painted buttons blue under it).
  root.setAttribute('data-theme', layers?.treatments?.includes('panelBevel') ? 'format-look' : theme.id);

  root.style.setProperty('--color-bg', colors.bg);
  root.style.setProperty('--color-bg-secondary', colors.bgSecondary);
  root.style.setProperty('--color-bg-tertiary', colors.bgTertiary);
  root.style.setProperty('--color-bg-hover', colors.bgHover);
  root.style.setProperty('--color-bg-active', colors.bgActive);
  root.style.setProperty('--color-border', colors.border);
  root.style.setProperty('--color-border-light', colors.borderLight);
  root.style.setProperty('--color-accent', colors.accent);
  root.style.setProperty('--color-accent-secondary', colors.accentSecondary);
  root.style.setProperty('--color-accent-highlight', colors.accentHighlight);
  root.style.setProperty('--color-accent-glow', colors.accentGlow);
  root.style.setProperty('--color-text', colors.text);
  root.style.setProperty('--color-text-secondary', colors.textSecondary);
  root.style.setProperty('--color-text-muted', colors.textMuted);
  root.style.setProperty('--color-text-inverse', colors.textInverse);
  root.style.setProperty('--color-error', colors.error);
  root.style.setProperty('--color-success', colors.success);
  root.style.setProperty('--color-warning', colors.warning);
  root.style.setProperty('--color-tracker-row-even', colors.trackerRowEven);
  root.style.setProperty('--color-tracker-row-odd', colors.trackerRowOdd);
  root.style.setProperty('--color-tracker-row-highlight', colors.trackerRowHighlight);
  root.style.setProperty('--color-tracker-row-current', colors.trackerRowCurrent);
  root.style.setProperty('--color-tracker-row-cursor', colors.trackerRowCursor);
  root.style.setProperty('--color-tracker-border', colors.trackerBorder);
  root.style.setProperty('--color-cell-note', colors.cellNote);
  root.style.setProperty('--color-cell-instrument', colors.cellInstrument);
  root.style.setProperty('--color-cell-volume', colors.cellVolume);
  root.style.setProperty('--color-cell-effect', colors.cellEffect);
  root.style.setProperty('--color-cell-accent', colors.cellAccent);
  root.style.setProperty('--color-cell-slide', colors.cellSlide);
  root.style.setProperty('--color-cell-empty', colors.cellEmpty);
  root.style.setProperty('--color-tracker-cursor', colors.playbackCursor);
  root.style.setProperty('--ft2-shadow', colors.panelShadow);

  // Theme-specific fonts (fall back to defaults when not set)
  const defaultSans = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif";
  const defaultMono = "'JetBrains Mono', 'SF Mono', 'Fira Code', 'Consolas', monospace";
  root.style.setProperty('--theme-font-sans', colors.fontFamily || defaultSans);
  root.style.setProperty('--theme-font-mono', layers?.font?.family || colors.monoFontFamily || defaultMono);
  root.style.setProperty('--theme-font-size', colors.fontSize || '12px');

  // Theme-specific control styles
  root.style.setProperty('--theme-button-radius', colors.buttonRadius || '4px');
  root.style.setProperty('--theme-knob-style', colors.knobStyle || 'default');
  root.style.setProperty('--theme-button-style', colors.buttonStyle || 'default');

  // Persist accent for pre-React loading screen (index.html reads this synchronously)
  try { localStorage.setItem('devilbox-accent', colors.accent); } catch { /* quota */ }
};

export const useThemeStore = create<ThemeStore>()(
  persist(
    (set, get) => ({
      currentThemeId: 'modern',
      customThemeColors: null,
      hardcoreMode: false,
      hardcoreSkinId: DEFAULT_HARDCORE_SKIN,
      previousThemeId: 'modern',
      formatThemesEnabled: true,
      pt23LookEnabled: true,
      activeFormatKeys: null,
      defaultThemeOnly: false,
      formatThemeOverrides: [],

      setFormatThemeOverride: (formatKey: string, keepMyTheme: boolean) => {
        const key = formatKey.toLowerCase();
        const rest = get().formatThemeOverrides.filter((k) => k !== key);
        set({ formatThemeOverrides: keepMyTheme ? [...rest, key] : rest });
        applyTheme(findTheme(get().currentThemeId) || modernTheme, get());
      },

      setFormatThemesEnabled: (enabled: boolean) => {
        set({ formatThemesEnabled: enabled });
        applyTheme(findTheme(get().currentThemeId) || modernTheme, get());
      },

      setPt23LookEnabled: (enabled: boolean) => {
        set({ pt23LookEnabled: enabled });
        applyTheme(findTheme(get().currentThemeId) || modernTheme, get());
      },

      setActiveFormat: (keys: readonly string[] | null) => {
        const next = keys?.length ? keys : null;
        if ((next?.join('\n') ?? null) === (get().activeFormatKeys?.join('\n') ?? null)) return;
        set({ activeFormatKeys: next });
        if (get().formatThemesEnabled) applyTheme(findTheme(get().currentThemeId) || modernTheme, get());
      },

      setHardcoreMode: (on: boolean) => {
        const { hardcoreSkinId, previousThemeId } = get();
        get().setTheme(on ? hardcoreSkinId : previousThemeId);
      },

      setHardcoreSkin: (skinId: string) => {
        if (!hardcoreThemes.some(t => t.id === skinId)) return;
        if (get().hardcoreMode) get().setTheme(skinId);
        else set({ hardcoreSkinId: skinId });
      },

      setTheme: (themeId: string) => {
        if (themeId === 'custom') {
          // Initialize custom colors if not yet created
          const { customThemeColors } = get();
          if (!customThemeColors) {
            const colors = getDefaultCustomColors();
            rebuildThemesList(colors);
            set({ customThemeColors: colors, currentThemeId: 'custom', hardcoreMode: false, previousThemeId: 'custom' });
            const customTheme = themes.find(t => t.id === 'custom');
            if (customTheme) applyTheme(customTheme);
            return;
          }
        }
        const theme = findTheme(themeId);
        if (!theme) return;
        applyTheme(theme);
        if (isHardcoreThemeId(themeId)) {
          // Entering hardcore mode remembers the normal theme to restore.
          const { hardcoreMode, currentThemeId } = get();
          set({
            currentThemeId: themeId,
            hardcoreMode: true,
            hardcoreSkinId: themeId,
            previousThemeId: hardcoreMode ? get().previousThemeId : currentThemeId,
          });
        } else {
          set({ currentThemeId: themeId, hardcoreMode: false, previousThemeId: themeId });
        }
      },

      getCurrentTheme: () => {
        const state = get();
        return resolveSelected(findTheme(state.currentThemeId) || modernTheme, state);
      },

      setCustomColor: (key: ThemeColorKey, value: string) => {
        const { customThemeColors, currentThemeId } = get();
        const colors = customThemeColors ? { ...customThemeColors } : getDefaultCustomColors();
        colors[key] = value;
        rebuildThemesList(colors);
        set({ customThemeColors: colors });
        // Live-update if currently viewing custom theme
        if (currentThemeId === 'custom') {
          const customTheme = themes.find(t => t.id === 'custom');
          if (customTheme) applyTheme(customTheme);
        }
      },

      resetCustomTheme: () => {
        const colors = getDefaultCustomColors();
        rebuildThemesList(colors);
        set({ customThemeColors: colors });
        const { currentThemeId } = get();
        if (currentThemeId === 'custom') {
          const customTheme = themes.find(t => t.id === 'custom');
          if (customTheme) applyTheme(customTheme);
        }
      },

      copyThemeToCustom: (themeId: string) => {
        const source = builtinThemes.find(t => t.id === themeId);
        if (!source) return;
        const colors = { ...source.colors };
        rebuildThemesList(colors);
        set({ customThemeColors: colors, currentThemeId: 'custom', hardcoreMode: false, previousThemeId: 'custom' });
        const customTheme = themes.find(t => t.id === 'custom');
        if (customTheme) applyTheme(customTheme);
      },
    }),
    {
      name: 'devilbox-theme',
      version: THEME_STORE_VERSION,
      migrate: (persisted, version) => migrateThemeStore(persisted, version) as ThemeStore,
      onRehydrateStorage: () => (state) => {
        // Rebuild themes list from persisted custom colors
        if (state?.customThemeColors) {
          rebuildThemesList(state.customThemeColors);
        }
        // Apply theme after rehydration
        if (state) {
          // A persisted id of a removed preset theme falls back to Modern.
          if (!findTheme(state.currentThemeId)) state.currentThemeId = modernTheme.id;
          if (!findTheme(state.previousThemeId) || isHardcoreThemeId(state.previousThemeId)) state.previousThemeId = modernTheme.id;
          state.hardcoreMode = isHardcoreThemeId(state.currentThemeId);
          state.activeFormatKeys = null; // runtime only: no song is loaded yet
          state.defaultThemeOnly = isDefaultThemeView(useUIStore.getState().activeView); // runtime only
          if (!Array.isArray(state.formatThemeOverrides)) state.formatThemeOverrides = [];
          const theme = findTheme(state.currentThemeId) || modernTheme;
          applyTheme(theme, state); // the store constant is not assigned yet during rehydration
        }
      },
    }
  )
);

// Initialize theme on load
if (typeof window !== 'undefined') {
  const stored = localStorage.getItem('devilbox-theme');
  let themeId = 'modern';
  let customColors: ThemeColors | null = null;
  if (stored) {
    try {
      const parsed = JSON.parse(stored);
      themeId = parsed.state?.currentThemeId || 'modern';
      customColors = parsed.state?.customThemeColors || null;
    } catch {
      // Use default
    }
  }
  if (customColors) rebuildThemesList(customColors);
  const theme = findTheme(themeId) || modernTheme;
  applyTheme(theme);
}

// The DJ and drum pad views always show the user's theme (owner 2026-12-07).
useUIStore.subscribe((ui) => {
  const on = isDefaultThemeView(ui.activeView);
  const state = useThemeStore.getState();
  if (on === state.defaultThemeOnly) return;
  useThemeStore.setState({ defaultThemeOnly: on });
  applyTheme(findTheme(state.currentThemeId) || modernTheme, useThemeStore.getState());
});
