/**
 * Theme Store - Manages application themes
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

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
}

export interface Theme {
  id: string;
  name: string;
  colors: ThemeColors;
}

// DEViLBOX Modern Theme — Ableton-inspired, warm amber accent, spacious layout
const modernTheme: Theme = {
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
  setTheme: (themeId: string) => void;
  getCurrentTheme: () => Theme;
  setCustomColor: (key: ThemeColorKey, value: string) => void;
  resetCustomTheme: () => void;
  copyThemeToCustom: (themeId: string) => void;
}

// Apply theme to CSS variables
const applyTheme = (theme: Theme) => {
  const root = document.documentElement;
  const { colors } = theme;

  // Set data-theme attribute for theme-specific CSS
  root.setAttribute('data-theme', theme.id);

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
  root.style.setProperty('--theme-font-mono', colors.monoFontFamily || defaultMono);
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

      setTheme: (themeId: string) => {
        if (themeId === 'custom') {
          // Initialize custom colors if not yet created
          const { customThemeColors } = get();
          if (!customThemeColors) {
            const colors = getDefaultCustomColors();
            rebuildThemesList(colors);
            set({ customThemeColors: colors, currentThemeId: 'custom' });
            const customTheme = themes.find(t => t.id === 'custom');
            if (customTheme) applyTheme(customTheme);
            return;
          }
        }
        const theme = themes.find(t => t.id === themeId);
        if (theme) {
          applyTheme(theme);
          set({ currentThemeId: themeId });
        }
      },

      getCurrentTheme: () => {
        const { currentThemeId } = get();
        return themes.find(t => t.id === currentThemeId) || modernTheme;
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
        set({ customThemeColors: colors, currentThemeId: 'custom' });
        const customTheme = themes.find(t => t.id === 'custom');
        if (customTheme) applyTheme(customTheme);
      },
    }),
    {
      name: 'devilbox-theme',
      onRehydrateStorage: () => (state) => {
        // Rebuild themes list from persisted custom colors
        if (state?.customThemeColors) {
          rebuildThemesList(state.customThemeColors);
        }
        // Apply theme after rehydration
        if (state) {
          // A persisted id of a removed preset theme falls back to Modern.
          if (!themes.some(t => t.id === state.currentThemeId)) state.currentThemeId = modernTheme.id;
          const theme = themes.find(t => t.id === state.currentThemeId) || modernTheme;
          applyTheme(theme);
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
  const theme = themes.find(t => t.id === themeId) || modernTheme;
  applyTheme(theme);
}
