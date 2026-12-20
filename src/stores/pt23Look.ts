/**
 * Spike (owner 2026-12-07): the ProTracker 2.3 look for the normal tracker layout.
 * Design card "Amiga: ProTracker 2.3 (DEViLBOX layout)" in
 * thoughts/shared/design/editor-palettes/index.html. This adds, on top of the
 * generated palette: one flat panel colour, pt2-clone bevels (CSS in
 * src/styles/pt23-look.css keyed on the `panelBevel` treatment), the PT2 font
 * (chrome and pattern grid), the outline cursor cell and the scope trace colour.
 * Always on while format themes are on. Gap table against the card:
 * thoughts/shared/design/editor-palettes/pt23-app-gap.md.
 */
import type { FormatThemeDescriptor, FormatThemeRegistry } from './formatTheme'; // type only: formatTheme imports this module
import { FORMAT_REGISTRY, type FormatFamily } from '@/lib/import/formatRegistryData';

const PLATFORM = 'protracker-2-3';
/** The layout card's own platform, beside the plain ProTracker 2.3 card (slug of the card name). */
export const PT23_LAYOUT = 'protracker-2-3-devilbox-layout';
/** Owner 2026-12-20: Syntracker takes the ProTracker interface as it is, in its own blues. */
export const SYNTRACKER_LAYOUT = 'syntracker-devilbox-layout';
/**
 * ProTracker derivatives that take the same layout in their own measured colours (owner 2026-12-08:
 * "it's a protracker derivative so use the protracker ui with these colors"). Base platform -> layout platform.
 */
const LAYOUTS: Record<string, string> = { [PLATFORM]: PT23_LAYOUT, 'soundtracker-pro-ii': 'soundtracker-pro-ii-devilbox-layout', syntracker: SYNTRACKER_LAYOUT };
// shortcut: palettes.json layout.scopes.trace is not in the generated registry; emit it from tools/gen-format-themes.ts when the look leaves spike.
// A derivative with no measured scope draws the trace in its pattern text colour.
const SCOPE_TRACE: Record<string, string> = { [PLATFORM]: '#ffdd00', syntracker: '#00bbff' };
/**
 * A layout whose editor has no panel tone of its own (Syntracker is navy #000044 all over) names one here, with the
 * colours ProTracker fixes (text shadow, selection, VU ramp) in its own hue. Panel: the editor's navy lifted above the
 * pattern, as ProTracker's panel sits above its black pattern, and kept a dark surface (OKLab L 0.304, under
 * `DARK_PANEL_MAX` in themeMode.ts) so the dark theme mode shows these blues as they are, not a grey tint of them.
 * Text #00bbff reads 6.3:1 on it. The editor's red #bb2244 reads 2.4:1 on any blue panel, so the chrome leaves it out.
 */
const OWN: Record<string, { panel: string; text: string; shadow: string; colors: FormatThemeDescriptor['colors'] }> = {
  syntracker: {
    panel: '#0f2373', text: '#00bbff', shadow: '#0c1b5a', // shadow: the panel at ProTracker's ratio (#6a6a6a under #888888)
    colors: { accentGlow: 'rgba(0, 187, 255, 0.5)', vuMeter: '#0088ff', vuMeterRamp: ['#1166ee', '#0088ff', '#00bbff'] },
  },
};

/** Registers each layout look as its own platform. No format points at them here: see `pt23LookFormats`. */
export function withPt23Layout(formatThemeRegistry: FormatThemeRegistry): FormatThemeRegistry {
  const platforms = { ...formatThemeRegistry.platforms };
  for (const [platform, layout] of Object.entries(LAYOUTS)) {
    const look = layoutLook(formatThemeRegistry.platforms[platform], SCOPE_TRACE[platform], OWN[platform]);
    if (look) platforms[layout] = look;
  }
  return { ...formatThemeRegistry, platforms };
}

function layoutLook(base: FormatThemeDescriptor | undefined, scopeTrace: string | undefined, own?: (typeof OWN)[string]): FormatThemeDescriptor | undefined {
  const panel = own?.panel ?? base?.chrome?.panel;
  if (!base || !panel) return undefined;
  // The card's own button, label and side-list colours belong to its flat look, fitted to the navy panel: the layout draws ProTracker's faces.
  if (own) base = { ...base, chrome: { ...base.chrome, panel, text: own.text }, layers: { ...base.layers, cssVars: { '--ft-text-shadow': own.shadow } } };
  const roles = base.roles ?? {};
  // Values print in the cursor row's dark text on ProTracker's grey; a dark panel prints them in its label colour.
  const value = own?.text ?? roles.cursorRowText;
  const font = "'PT2', monospace";
  return {
        ...base,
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
          accentHighlight: base.chrome?.text ?? undefined,
          // Text on an accent fill: the value colour; inverse video (panel colour) where labels and values share one colour.
          textInverse: (roles.cursorRowText === base.chrome?.text ? panel : roles.cursorRowText) ?? undefined,
          // ProTracker prints headlines, button captions and values dark; only fixed labels are the
          // light grey with a drop shadow (owner 2026-12-07: "pt never use white text"). The generated
          // palette puts the label colour on every text role, which washes the whole chrome out.
          text: value ?? undefined,
          textSecondary: base.chrome?.text ?? undefined, textMuted: base.chrome?.text ?? undefined,
          // Status colours would come from the user theme (red, orange, green); the look has label colour only.
          error: base.chrome?.text ?? undefined, success: base.chrome?.text ?? undefined, warning: base.chrome?.text ?? undefined,
          accentGlow: 'rgba(119, 0, 119, 0.5)', // selection: pt2-clone PAL_TEXTMARK #770077 (pt2_textedit.c)
          cellEmpty: roles.note ?? undefined,
          // pt2-clone vuMeterColors (gfx/pt2_gfx_vumeter.c): green at the foot, yellow, red at the top.
          vuMeter: '#00ee00', vuMeterRamp: ['#00ee00', '#ffff00', '#ff0000'],
          fontFamily: font, buttonRadius: '0',
          ...own?.colors,
        },
        layers: {
          ...base.layers,
          treatments: ['panelBevel', 'panelFrame', 'textShadow', 'cursorOutline'],
          font: { family: font, cellPx: 8, rowPx: 12, uppercase: true, url: '/fonts/pt2.ttf', big: { family: "'PT2Big', " + font, url: '/fonts/pt2-big.ttf' } },
          cssVars: {
            ...base.layers?.cssVars,
            // The layout names its own face: a derivative's card font size (Topaz at 16 px) must not carry over to PT2.
            '--ft-font-px': '8px', '--ft-font-row': '12px', '--ft-font-large': "'PT2Big', " + font, '--ft-font-large-scale': '2',
            '--ft-value-text': value ?? 'currentColor',
            '--ft-scope-trace': scopeTrace ?? roles.note ?? 'currentColor',
            '--ft-waveform-bg': roles.rowBg ?? '#000000', // pt2-clone draws the sample on the pattern black, not the panel
            // Label shadow: the border grey (#555555) sits 2.24:1 from the dark label text; lightened in hue to 3:1 (owner 2026-12-10).
            '--ft-text-shadow': base.layers?.cssVars?.['--ft-text-shadow'] ?? '#6a6a6a',
          },
        },
  };
}

/** Families of FORMAT_REGISTRY that are Amiga formats. */
const AMIGA_FAMILIES: ReadonlySet<FormatFamily> = new Set<FormatFamily>(['amiga-native', 'uade-only']);

/**
 * The registry with the flag on: every format of the ProTracker 2.3 card (and of each derivative) gets its layout card.
 * Every other Amiga format (FORMAT_REGISTRY family) with no look of its own gets the ProTracker layout too, and one
 * whose look names no font gets the PT2 font; a look with its own font keeps it (owner 2026-12-17).
 */
export function pt23LookFormats(registry: FormatThemeRegistry): FormatThemeRegistry {
  const layoutLook = registry.platforms[PT23_LAYOUT];
  if (!layoutLook) return registry;
  const formats: Record<string, FormatThemeDescriptor> = Object.fromEntries(Object.entries(registry.formats).map(([key, f]) => {
    const layout = f.platform ? LAYOUTS[f.platform] : undefined;
    return [key, layout && registry.platforms[layout] ? { ...f, platform: layout } : f];
  }));
  const hasFont = (d: FormatThemeDescriptor | undefined) => !!(d?.layers?.font || d?.colors?.monoFontFamily);
  for (const def of FORMAT_REGISTRY) {
    if (!AMIGA_FAMILIES.has(def.family)) continue;
    const key = def.key.toLowerCase();
    const f = formats[key];
    if (!f) formats[key] = { platform: PT23_LAYOUT };
    else if (!hasFont(f) && !hasFont(f.platform ? registry.platforms[f.platform] : undefined)) {
      formats[key] = { ...f, colors: { ...f.colors, fontFamily: layoutLook.colors?.fontFamily }, layers: { ...f.layers, font: layoutLook.layers?.font } };
    }
  }
  return { ...registry, formats };
}
