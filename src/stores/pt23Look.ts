/**
 * Spike (owner 2026-12-07): the ProTracker 2.3 look for the normal tracker layout.
 * Design card "Amiga: ProTracker 2.3 (DEViLBOX layout)" in
 * thoughts/shared/design/editor-palettes/index.html. This adds, on top of the
 * generated palette: one flat panel colour, pt2-clone bevels (CSS in
 * src/styles/pt23-look.css keyed on the `panelBevel` treatment), the PT2 font
 * (chrome and pattern grid), the outline cursor cell and the scope trace colour.
 * Behind `pt23LookEnabled` in useThemeStore. Gap table against the card:
 * thoughts/shared/design/editor-palettes/pt23-app-gap.md.
 */
import type { FormatThemeRegistry } from './formatTheme'; // type only: formatTheme imports this module

const PLATFORM = 'protracker-2-3';
/** The layout card's own platform, beside the plain ProTracker 2.3 card (slug of the card name). */
export const PT23_LAYOUT = 'protracker-2-3-devilbox-layout';
// shortcut: palettes.json layout.scopes.trace is not in the generated registry; emit it from tools/gen-format-themes.ts when the look leaves spike.
const SCOPE_TRACE = '#ffdd00';

/** Registers the layout card's look as its own platform. No format points at it here: see `pt23LookFormats`. */
export function withPt23Layout(formatThemeRegistry: FormatThemeRegistry): FormatThemeRegistry {
  const base = formatThemeRegistry.platforms[PLATFORM];
  const panel = base?.chrome?.panel;
  if (!base || !panel) return formatThemeRegistry;
  const roles = base.roles ?? {};
  const font = "'PT2', monospace";
  return {
    ...formatThemeRegistry,
    platforms: {
      ...formatThemeRegistry.platforms,
      [PT23_LAYOUT]: {
        ...base,
        forced: true, // the look has its own setting; "keep my theme" does not switch it off (owner 2026-12-07)
        // pt2-clone paints every face in the one panel colour; only the bevel separates parts.
        // The card has one row colour and one text colour in the pattern: roles the palette
        // leaves unset would keep the user theme's beat rows, beat numbers and volume colour.
        roles: {
          ...roles,
          rowAltBg: roles.rowBg, rowAltBg2: roles.rowBg,
          rowNumberBeat: roles.rowNumber, volume: roles.note,
          channelHeaderBg: panel, channelHeaderText: base.chrome?.text,
        },
        colors: {
          ...base.colors,
          bg: panel, bgSecondary: panel, bgTertiary: panel, bgHover: panel, bgActive: panel,
          // pt2-clone has red on the pattern cursor only (the grid reads trackerCursorBg, not the
          // accent), so accent text and fills take the label colour and text on them the value colour.
          accent: base.chrome?.text ?? undefined, accentSecondary: base.chrome?.text ?? undefined,
          accentHighlight: base.chrome?.text ?? undefined, textInverse: roles.cursorRowText ?? undefined,
          // ProTracker prints headlines, button captions and values dark; only fixed labels are the
          // light grey with a drop shadow (owner 2026-12-07: "pt never use white text"). The generated
          // palette puts the label colour on every text role, which washes the whole chrome out.
          text: roles.cursorRowText ?? undefined,
          textSecondary: base.chrome?.text ?? undefined, textMuted: base.chrome?.text ?? undefined,
          // Status colours would come from the user theme (red, orange, green); the look has label colour only.
          error: base.chrome?.text ?? undefined, success: base.chrome?.text ?? undefined, warning: base.chrome?.text ?? undefined,
          accentGlow: 'rgba(119, 0, 119, 0.5)', // selection: pt2-clone PAL_TEXTMARK #770077 (pt2_textedit.c)
          cellEmpty: roles.note ?? undefined,
          // pt2-clone vuMeterColors (gfx/pt2_gfx_vumeter.c): green at the foot, yellow, red at the top.
          vuMeter: '#00ee00', vuMeterRamp: ['#00ee00', '#ffff00', '#ff0000'],
          trackerCenterLine: roles.cursorRowBg ?? undefined, // solid current row, no glow
          fontFamily: font, buttonRadius: '0',
        },
        layers: {
          ...base.layers,
          treatments: ['panelBevel', 'panelFrame', 'textShadow', 'cursorOutline'],
          font: { family: font, cellPx: 8, rowPx: 12, uppercase: true, url: '/fonts/pt2.ttf', big: { family: "'PT2Big', " + font, url: '/fonts/pt2-big.ttf' } },
          cssVars: {
            ...base.layers?.cssVars,
            '--ft-value-text': roles.cursorRowText ?? 'currentColor',
            '--ft-scope-trace': SCOPE_TRACE,
            '--ft-waveform-bg': roles.rowBg ?? '#000000', // pt2-clone draws the sample on the pattern black, not the panel
          },
        },
      },
    },
  };
}

/** The registry with the flag on: every format of the ProTracker 2.3 card gets the layout card. */
export function pt23LookFormats(registry: FormatThemeRegistry): FormatThemeRegistry {
  if (!registry.platforms[PT23_LAYOUT]) return registry;
  return {
    ...registry,
    formats: Object.fromEntries(Object.entries(registry.formats).map(([key, f]) => [key, f.platform === PLATFORM ? { ...f, platform: PT23_LAYOUT } : f])),
  };
}
