// Theme colours are CSS variables, which Tailwind cannot fade on its own:
// with a plain 'var(--x)' an opacity modifier such as bg-accent-primary/20
// generated no CSS at all, so every faded tint in the app was silently
// missing. color-mix takes Tailwind's <alpha-value>, so /NN works and a
// class without a modifier stays the solid colour.
const tone = (name) => `color-mix(in srgb, var(${name}) calc(<alpha-value> * 100%), transparent)`;

// Decorative hues follow the theme: the label shades (300..600) of Tailwind's
// hue names resolve to the per-theme --hue-<name> variables the theme store
// writes (themeHues in src/components/ui/controlColor.ts), so text-blue-400 on
// a category icon or chip is that theme's blue. Other shades keep stock values.
const HUES = ['red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose'];
const hueShades = (suffix) => Object.fromEntries(HUES.map((h) => [h, Object.fromEntries([300, 400, 500, 600].map((s) => [s, tone(`--hue-${h}${suffix}`)]))]));
const themedHues = hueShades('');
// Backgrounds take the wash variant: the same colour on a dark or light theme,
// and on a mid-tone theme the hue leaning away from the label (themeHueWashes),
// so a bg-blue-500/20 chip does not eat its own label's contrast.
const themedHueWashes = hueShades('-wash');

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    // Every file a positive glob matches becomes a Vite watch dependency of
    // index.css (negated globs below only skip scanning, not watching), so an
    // edit to any of them re-runs Tailwind and sends an index.css hmr update.
    // The format importers/exporters (.ts under src/lib/import and
    // src/lib/export, ~1500 files, edited all day by agents) hold no UI
    // classes, so they are left out of the positive globs. The .tsx panels
    // there stay covered by the first glob.
    "./src/**/*.{js,jsx,tsx}",
    "./src/*.ts",
    "./src/!(lib)/**/*.ts",
    "./src/lib/*.ts",
    "./src/lib/!(import|export)/**/*.ts",
    // Tests hold no UI classes. Scanning them only costs time, and a test
    // deleted while the dev server runs left a stale path that failed the
    // whole CSS build with ENOENT.
    "!./src/**/__tests__/**",
    "!./src/test/**",
  ],
  theme: {
    // Breakpoint scale — MUST stay identical to BREAKPOINTS in
    // src/hooks/useBreakpoint.ts, which is the app's only threshold source.
    // Declared as a full replacement (not `extend`) so the variants stay in
    // ascending order: an `extend` would append `wide` AFTER `2xl`, letting a
    // `wide:` utility beat a `2xl:` one on a large screen.
    // `wide` is the app's own threshold — enough room for the tracker's side
    // instrument panel. The rest are Tailwind's stock values, kept as-is.
    screens: {
      sm: '640px',
      md: '768px',
      wide: '900px',
      lg: '1024px',
      xl: '1280px',
      '2xl': '1536px',
    },
    extend: {
      // `h-screen` / `min-h-screen` / `max-h-screen` resolve to the app's own
      // viewport-height variable, defined once in `src/index.css` and upgraded
      // to `100dvh` where the browser has it. Overriding the core `screen` key
      // means the 14 existing `h-screen` sites follow without being edited.
      height: {
        screen: 'var(--app-vh)',
      },
      minHeight: {
        screen: 'var(--app-vh)',
      },
      maxHeight: {
        screen: 'var(--app-vh)',
      },
      gridTemplateColumns: {
        '16': 'repeat(16, minmax(0, 1fr))',
      },
      backgroundColor: themedHueWashes,
      colors: {
        // Theme-aware colors using CSS variables
        dark: {
          bg: tone('--color-bg'),
          bgSecondary: tone('--color-bg-secondary'),
          bgTertiary: tone('--color-bg-tertiary'),
          bgHover: tone('--color-bg-hover'),
          bgActive: tone('--color-bg-active'),
          border: tone('--color-border'),
          borderLight: tone('--color-border-light'),
        },
        // Text colors
        text: {
          primary: tone('--color-text'),
          secondary: tone('--color-text-secondary'),
          muted: tone('--color-text-muted'),
          inverse: tone('--color-text-inverse'),
        },
        // Accent colors
        accent: {
          primary: tone('--color-accent'),
          secondary: tone('--color-accent-secondary'),
          highlight: tone('--color-accent-highlight'),
          warning: tone('--color-warning'),
          error: tone('--color-error'),
          success: tone('--color-success'),
        },
        ...themedHues,
        // DJ deck identity: one colour per deck (defined in index.css)
        deck: {
          a: tone('--color-deck-a'),
          b: tone('--color-deck-b'),
          c: tone('--color-deck-c'),
        },
        // Tracker-specific colors
        tracker: {
          row: {
            even: tone('--color-tracker-row-even'),
            odd: tone('--color-tracker-row-odd'),
            highlight: tone('--color-tracker-row-highlight'),
            current: tone('--color-tracker-row-current'),
            cursor: tone('--color-tracker-row-cursor'),
          },
          cell: {
            note: tone('--color-cell-note'),
            instrument: tone('--color-cell-instrument'),
            volume: tone('--color-cell-volume'),
            effect: tone('--color-cell-effect'),
            accent: tone('--color-cell-accent'),
            slide: tone('--color-cell-slide'),
            empty: tone('--color-cell-empty'),
          }
        }
      },
      fontFamily: {
        sans: ['var(--theme-font-sans)', 'Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['var(--theme-font-mono)', 'JetBrains Mono', 'SF Mono', 'Fira Code', 'Consolas', 'monospace'],
        code: ['var(--theme-font-code)', 'JetBrains Mono', 'SF Mono', 'Fira Code', 'Consolas', 'monospace'],
      },
      fontSize: {
        'tracker': '12px',
      },
      // One radius scale: 2 (badges), 3 (controls), 4 (cards, dialogs), 6 (large sheets).
      // rounded-full stays for dots and meters only.
      borderRadius: {
        'sm': '2px',
        DEFAULT: '3px',
        'md': '3px',
        'lg': '4px',
        'xl': '6px',
        '2xl': '6px',
        '3xl': '6px',
      },
      borderColor: {
        DEFAULT: 'var(--color-border)',
      },
      divideColor: {
        DEFAULT: 'var(--color-border)',
      },
      boxShadow: {
        // No glows: colour means state, drawn as a fill. Kept as keys so existing class sites stay valid.
        'glow': 'none',
        'glow-sm': 'none',
        'inner-glow': 'none',
      },
      keyframes: {
        // Indeterminate progress bar — a bright chunk sweeping left-to-right
        // across a muted bar. Used for "rendering / analyzing" states where
        // we don't have chunk-level progress from the pipeline.
        'indeterminate': {
          '0%':   { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(300%)' },
        },
      },
      animation: {
        'indeterminate': 'indeterminate 1.2s ease-in-out infinite',
        // A state that holds (connected, a status message) pulses three times
        // to be noticed, then rests: a pulse that never ends keeps the
        // compositor and GPU drawing frames in an otherwise idle app.
        'pulse-brief': 'pulse 2s cubic-bezier(0.4, 0, 0.6, 1) 3',
      },
    },
  },
  plugins: [],
}
