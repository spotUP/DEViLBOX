import { describe, it, expect } from 'vitest';
import { contrastRatio } from '@/components/ui/controlColor';
import { BORDER_CONTRAST, CONTRAST_RULES, MUTED_CONTRAST, dividerReads } from '../themeContrast';
import { hardcoreThemes, modernTheme, type Theme } from '../useThemeStore';
import { formatThemeRegistry, pt23LookRegistry, resolveTheme, themeInMode } from '../formatTheme';
import { linearToLab, parse } from '../instrumentCategoryColors';
import { colorsInMode, edgeFade, flipColor, flipLightness, isGreyPanel, isMidPanel, modeFlips } from '../themeMode';

/**
 * Dark and light variants of every theme (owner 2026-12-17): the generated
 * variant of every app theme and every format editor theme is readable, and a
 * theme in its own mode is the theme itself.
 *
 *   THEME_MODE_REPORT=1 nice -n 19 npx vitest run src/stores/__tests__/themeMode.test.ts --maxWorkers=2
 */
const TOKEN_PAIRS = CONTRAST_RULES.flatMap(([fgs, bgs, min]) => fgs.flatMap((fg) => bgs.map((bg) => [fg, bg, min] as const)));

const themes: Theme[] = [
  modernTheme,
  ...hardcoreThemes,
  ...Object.keys(formatThemeRegistry.formats).map((key) => ({
    ...resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }),
    id: `format:${key}`,
  })),
];
const MODES = ['dark', 'light'] as const;
const lightness = (color: string) => contrastRatio(color, '#000000');
/** OKLab lightness. */
const L = (color: string) => linearToLab(parse(color).rgb)[0];

describe('theme dark / light mode', () => {
  it('keeps every token pair readable in every theme in both modes', () => {
    const seen = new Set<string>();
    const report: string[] = [];
    let generated = 0;
    for (const theme of themes) for (const mode of MODES) {
      const { colors } = themeInMode(theme, mode);
      const signature = JSON.stringify(colors);
      if (seen.has(signature)) continue;
      seen.add(signature);
      if (colors !== theme.colors) generated++;
      const failures = TOKEN_PAIRS.flatMap(([fg, bg, min]) => {
        const [f, b] = [colors[fg], colors[bg]];
        if (f === undefined || b === undefined) return [];
        const ratio = contrastRatio(f, b);
        return ratio < min ? [`${fg} ${f} on ${bg} ${b}: ${ratio.toFixed(2)} < ${min}`] : [];
      });
      for (const key of ['cellAccent', 'cellSlide'] as const) for (const row of [colors.trackerRowEven, colors.trackerRowOdd]) {
        if (colors !== theme.colors && contrastRatio(colors[key], row) < MUTED_CONTRAST) failures.push(`${key} ${colors[key]} on row ${row}`);
      }
      if (!dividerReads(colors)) failures.push(`border ${colors.border}: neither an outline nor a recessed divider`);
      if (failures.length) report.push(`${theme.id} ${mode} (${failures.length})\n  ${failures.join('\n  ')}`);
    }
    if (process.env.THEME_MODE_REPORT) console.log(`looks ${seen.size}, generated ${generated}, failing ${report.length}\n${report.join('\n')}`);
    expect(generated).toBeGreaterThan(0);
    expect(report).toEqual([]);
  });

  it('puts both regions of every theme in the asked mode', () => {
    for (const theme of themes) for (const mode of MODES) {
      const { colors } = themeInMode(theme, mode);
      expect(modeFlips(colors, mode), `${theme.id} ${mode}`).toEqual({ chrome: false, grid: false });
    }
  });

  it('never changes a theme at its own mode or at "original"', () => {
    for (const theme of themes) {
      expect(themeInMode(theme, 'original')).toBe(theme);
      const flips = MODES.map((mode) => modeFlips(theme.colors, mode));
      // Each region is native to at least one of the two modes (a coloured mid panel to both).
      expect(flips[0].chrome && flips[1].chrome).toBe(false);
      expect(flips[0].grid && flips[1].grid).toBe(false);
      for (const [i, mode] of MODES.entries()) if (!flips[i].chrome && !flips[i].grid) expect(themeInMode(theme, mode)).toBe(theme);
    }
    expect(themeInMode(modernTheme, 'dark')).toBe(modernTheme);
  });

  // Owner 2026-12-17: "this protracker theme should be considered the light theme, we need a dark theme
  // similiar to the tfmx theme. this applies to all grey themes".
  it('gives ProTracker 2.3 a dark variant with the TFMX Editor structure', () => {
    const format = (key: string, registry?: ReturnType<typeof pt23LookRegistry>) =>
      resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }, registry);
    const pt = format('mod', pt23LookRegistry());
    const tfmx = format('tfmx').colors;
    expect([pt.colors.bg, pt.colors.text, pt.colors.trackerRowEven]).toEqual(['#888888', '#000000', '#000000']);
    expect(themeInMode(pt, 'light')).toBe(pt);
    const dark = themeInMode(pt, 'dark').colors;
    expect(Math.abs(L(dark.bg) - L(tfmx.bg))).toBeLessThan(0.02);
    // TFMX order: near-black divider, panel, fields and button faces no darker than it, light bevel edge, accent, text.
    const faces = [dark.bgSecondary, dark.bgTertiary, dark.bgHover, dark.bgActive].map(L);
    expect(L(dark.border)).toBeLessThan(L(dark.bg));
    expect(Math.min(...faces)).toBeGreaterThanOrEqual(L(dark.bg));
    expect(Math.max(...faces)).toBeLessThan(L(dark.borderLight));
    expect(L(dark.borderLight)).toBeLessThan(L(dark.accent));
    expect(L(dark.accent)).toBeLessThan(L(dark.text));
    expect(Math.abs(L(dark.accent) - L(tfmx.accent))).toBeLessThan(0.03);
    // The shipped look keeps its own red at the TFMX accent lightness, not the TFMX blue.
    const shipped = themeInMode(format('mod'), 'dark').colors.accent;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(shipped.slice(i, i + 2), 16));
    expect([shipped, r > b && b > g]).toEqual([shipped, true]);
    for (const surface of [dark.bg, dark.bgSecondary, dark.bgTertiary, dark.bgHover, dark.bgActive]) expect(contrastRatio(dark.text, surface)).toBeGreaterThanOrEqual(4.5);
    // The grid was dark already and is the designed one.
    for (const key of ['trackerRowEven', 'trackerRowOdd', 'trackerNote', 'cellNote', 'trackerRowCursor'] as const) expect(dark[key]).toBe(pt.colors[key]);
  });

  // Owner 2026-12-17, on the 39 coloured mid-tone panels (Impulse Tracker 2, Commodore 64, ...): "Darken them too".
  it('gives every mid-panel look, grey or coloured, a dark panel and a dark grid in dark mode, and keeps it as designed in light mode', () => {
    const hue = (color: string) => { const [, a, b] = linearToLab(parse(color).rgb); return Math.atan2(b, a) * 180 / Math.PI; };
    const chroma = (color: string) => { const [, a, b] = linearToLab(parse(color).rgb); return Math.hypot(a, b); };
    const looks = new Map(themes.map((theme) => [JSON.stringify(theme.colors), theme]));
    let grey = 0;
    let coloured = 0;
    for (const theme of looks.values()) {
      const dark = themeInMode(theme, 'dark').colors;
      if (!isMidPanel(theme.colors.bg)) {
        // Dark themes keep their panel.
        if (lightness(theme.colors.text) > lightness(theme.colors.bg) || L(theme.colors.bg) < 0.88) expect(dark.bg, theme.id).toBe(theme.colors.bg);
        continue;
      }
      expect(themeInMode(theme, 'light'), theme.id).toBe(theme);
      expect(Math.abs(L(dark.bg) - 0.3), theme.id).toBeLessThan(0.01);
      for (const row of [dark.trackerRowEven, dark.trackerRowOdd]) expect(L(row), theme.id).toBeLessThan(0.31);
      expect(contrastRatio(dark.text, dark.bg), theme.id).toBeGreaterThanOrEqual(4.5);
      expect(lightness(dark.accent), theme.id).toBeGreaterThan(lightness(dark.bgTertiary));
      // Owner 2026-12-17: white text on the dark panels is "too contrasty"; text is light grey, the steps stay apart.
      // Above the light grey only as far as 4.5:1 on the look's lightest face needs.
      const faces = [dark.bg, dark.bgSecondary, dark.bgTertiary, dark.bgHover, dark.bgActive];
      for (const text of [dark.text, dark.textSecondary, dark.textMuted]) {
        if (L(text) > 0.85) expect(Math.min(...faces.map((face) => contrastRatio(text, face))), theme.id).toBeLessThan(4.8);
      }
      // The same for every mark of the dark variant, grid included: nothing but a surface stays white.
      for (const [key, value] of Object.entries(dark)) {
        if (typeof value === 'string' && !/^bg|border|piano/i.test(key)) expect(value, `${theme.id} ${key}`).not.toMatch(/^#(f[c-f]){3}$/i);
      }
      if (isGreyPanel(theme.colors.bg)) { grey++; continue; }
      coloured++;
      // The panel keeps its own hue, as a tint: more than a grey, far less than the designed colour.
      const turn = Math.abs(hue(dark.bg) - hue(theme.colors.bg));
      expect(Math.min(turn, 360 - turn), theme.id).toBeLessThan(8);
      expect(chroma(dark.bg), theme.id).toBeGreaterThan(0.03);
      expect(chroma(dark.bg), theme.id).toBeLessThanOrEqual(0.055);
    }
    expect(grey).toBe(43); // thoughts/shared/design/editor-palettes/grey-dark-variant-2026-12-17.md
    expect(coloured).toBe(40); // thoughts/shared/design/editor-palettes/coloured-dark-variant-2026-12-17.md

    // Second count, from the registry list: every platform look a format references, plus the app themes.
    const formatOf = new Map<string, string>();
    for (const [key, { platform }] of Object.entries(formatThemeRegistry.formats)) if (platform && !formatOf.has(platform)) formatOf.set(platform, key);
    const listed = [
      ...hardcoreThemes,
      ...Object.keys(formatThemeRegistry.platforms).flatMap((id) => {
        const key = formatOf.get(id);
        return key ? [resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] })] : [];
      }),
    ].filter((theme) => isMidPanel(theme.colors.bg) && !isGreyPanel(theme.colors.bg));
    expect(listed.length).toBe(40);
  });

  // Owner 2026-12-17: "the white texts and other elements needs to be light grey they are too contrasty".
  it('draws ProTracker 2.3 text light grey in dark mode and keeps its black sample screen black', () => {
    const pt = themeInMode(resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: ['mod'] }, pt23LookRegistry()), 'dark');
    expect(L(pt.colors.text)).toBeCloseTo(0.84, 2);
    expect(L(pt.colors.textMuted)).toBeLessThan(L(pt.colors.text));
    expect(contrastRatio(pt.colors.textMuted, pt.colors.bgSecondary)).toBeGreaterThanOrEqual(4.5);
    expect(L(pt.layers?.cssVars?.['--ft-value-text'] ?? '')).toBeCloseTo(0.84, 2);
    expect(pt.layers?.cssVars?.['--ft-waveform-bg']).toBe('#000000');
  });

  // Owner 2026-12-17: light mode turned mid-grey looks with white text, and ProTracker's black grid, light.
  it('keeps ProTracker 2.3 and every theme that is not clearly dark as designed in light mode', () => {
    const pt = resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: ['mod'] }, pt23LookRegistry());
    expect(themeInMode(pt, 'light')).toBe(pt);
    let kept = 0;
    for (const theme of themes) {
      if (linearToLab(parse(theme.colors.bg).rgb)[0] <= flipLightness(0.88)) continue; // a clearly dark panel (0.31) may flip
      kept++;
      expect(themeInMode(theme, 'light'), theme.id).toBe(theme);
    }
    expect(kept).toBeGreaterThan(100);
    expect(themeInMode(modernTheme, 'light')).not.toBe(modernTheme);
  });

  // Owner 2026-12-20, pas 2 jade.symmod: "edit row and vu's are black and hard to see".
  it('keeps the edit row and the meters of Symphonie red in dark mode, and no look in a generated mode has an edit row that sinks into the grid', () => {
    const symphonie = themes.find((theme) => theme.colors.trackerRowCurrent === '#da030a' && theme.colors.trackerRowEven === '#aaaaaa')!;
    const dark = themeInMode(symphonie, 'dark').colors;
    for (const key of ['trackerRowCurrent', 'vuMeter'] as const) {
      const [r, g, b] = parse(String(dark[key])).rgb;
      expect(r, key).toBeGreaterThan(2 * Math.max(g, b));
    }
    for (const theme of themes) for (const mode of ['dark', 'light'] as const) {
      const shown = themeInMode(theme, mode);
      if (shown === theme) continue;
      for (const row of [shown.colors.trackerRowEven, shown.colors.trackerRowOdd]) {
        expect(contrastRatio(String(shown.colors.trackerRowCurrent), row), `${theme.id} ${mode} edit row`).toBeGreaterThanOrEqual(BORDER_CONTRAST - 0.01);
        if (shown.colors.vuMeter) expect(contrastRatio(shown.colors.vuMeter, row), `${theme.id} ${mode} meter`).toBeGreaterThanOrEqual(MUTED_CONTRAST - 0.01);
      }
    }
  });

  it('returns one stable object per theme and mode', () => {
    expect(themeInMode(modernTheme, 'light')).toBe(themeInMode(modernTheme, 'light'));
  });
});

describe('mode derivation', () => {
  it('mirrors lightness with a curve that is its own inverse', () => {
    for (const L of [0, 0.16, 0.5, 0.9, 1]) expect(flipLightness(flipLightness(L))).toBeCloseTo(L, 6);
    expect(flipLightness(0.16)).toBeGreaterThan(0.93); // a dark surface lands near white
    expect(flipColor('#000000')).toBe('#ffffff');
    expect(flipColor('#ffffff')).toBe('#000000');
  });

  it('keeps hue, alpha and non-colours', () => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(flipColor('#ff8800').slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(g); // still orange: red over green over blue
    expect(g).toBeGreaterThan(b);
    expect(flipColor('#FF880066')).toMatch(/^#[0-9a-f]{6}66$/);
    expect(flipColor('rgba(255, 136, 0, 0.35)')).toMatch(/^rgba\(\d+, \d+, \d+, 0\.35\)$/);
    expect(flipColor("'Topaz8', monospace")).toBe("'Topaz8', monospace");
  });

  it('gives Modern a light variant: light surfaces, dark text, the amber accent hue', () => {
    const light = colorsInMode(modernTheme.colors, 'light');
    expect(lightness(light.bg)).toBeGreaterThan(lightness(light.text));
    expect(contrastRatio(light.text, light.bg)).toBeGreaterThanOrEqual(4.5);
    expect(lightness(light.trackerRowEven)).toBeGreaterThan(lightness(light.cellNote));
    expect(light.pianoKeyColors).toBe(modernTheme.colors.pianoKeyColors);
    expect(light.fontFamily).toBe(modernTheme.colors.fontFamily);
  });
});

/** Relative luminance of `color` after the sRGB multiply blend with the grey `shade` (the overlay at full strength). */
const shadedLuminance = (color: string, shade: string): number => {
  const k = parseInt(shade.slice(1, 3), 16) / 255;
  const [r, g, b] = parse(color).rgb.map((lin) => {
    const v = (lin <= 0.0031308 ? 12.92 * lin : 1.055 * lin ** (1 / 2.4) - 0.055) * k;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const shadedL = (color: string, shade: string) => Math.cbrt(shadedLuminance(color, shade));

describe('pattern grid edge fade', () => {
  it('shades a light grid darker than both grid and chrome with text contrast kept, in every look and mode, and fades a dark grid to itself', () => {
    let lightGrids = 0;
    let darkGrids = 0;
    for (const theme of themes) {
      for (const mode of ['original', ...MODES] as const) {
        const { trackerRowEven: grid, bg, cellNote } = themeInMode(theme, mode).colors;
        const fade = edgeFade(grid, bg);
        if (L(grid) < 0.3) {
          darkGrids++;
          expect(fade, `${theme.name} ${mode}`).toEqual({ color: grid, blend: 'normal' });
        } else if (L(grid) > 0.5) {
          lightGrids++;
          expect(fade.blend, `${theme.name} ${mode}`).toBe('multiply');
          const edge = shadedL(grid, fade.color);
          expect(edge, `${theme.name} ${mode}`).toBeLessThan(L(grid) - 0.05);
          if (L(bg) > 0.5) expect(edge, `${theme.name} ${mode} chrome`).toBeLessThan(L(bg) - 0.05);
          expect(edge, `${theme.name} ${mode} white`).toBeLessThan(0.9);
          // Shadow, not fog: the note text keeps its luminance ratio to its row all the way to the edge (fog takes it to 1;
          // the sRGB curve is no pure power, so a multiply moves it a little).
          const ratio = (shade: string) => {
            const [a, b] = [shadedLuminance(cellNote, shade), shadedLuminance(grid, shade)];
            return Math.min(a, b) / Math.max(a, b);
          };
          expect(Math.abs(ratio(fade.color) - ratio('#ffffff')), `${theme.name} ${mode} contrast`).toBeLessThan(0.1);
        }
      }
    }
    expect(lightGrids).toBeGreaterThan(themes.length / 2);
    expect(darkGrids).toBeGreaterThan(themes.length / 2);
  });

  it('keeps a light grid on dark chrome a shade of the grid, and passes a non-colour through', () => {
    expect(shadedL('#ffffff', edgeFade('#ffffff', '#101010').color)).toBeGreaterThan(0.6);
    expect(edgeFade('transparent', '#ffffff')).toEqual({ color: 'transparent', blend: 'normal' });
  });
});
