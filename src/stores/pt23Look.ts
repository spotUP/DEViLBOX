/**
 * Spike (owner 2026-12-07): the ProTracker 2.3 look for the normal tracker layout.
 * Design card "Amiga: ProTracker 2.3 (DEViLBOX layout)" in
 * thoughts/shared/design/editor-palettes/index.html. This adds, on top of the
 * generated palette: one flat panel colour, pt2-clone bevels (CSS in
 * src/styles/pt23-look.css keyed on the `panelBevel` treatment), the PT2 font
 * and the scope trace colour. Behind `pt23LookEnabled` in useThemeStore.
 */
import { formatThemeRegistry, type FormatThemeRegistry } from './formatTheme';

const PLATFORM = 'protracker-2-3';
// shortcut: palettes.json layout.scopes.trace is not in the generated registry; emit it from tools/gen-format-themes.ts when the look leaves spike.
const SCOPE_TRACE = '#ffdd00';

function build(): FormatThemeRegistry {
  const base = formatThemeRegistry.platforms[PLATFORM];
  // Local shape: the generated `chrome` block may not be present in every checkout.
  const panel = (base as { chrome?: { panel?: string } } | undefined)?.chrome?.panel;
  if (!base || !panel) return formatThemeRegistry;
  return {
    ...formatThemeRegistry,
    platforms: {
      ...formatThemeRegistry.platforms,
      [PLATFORM]: {
        ...base,
        // pt2-clone paints every face in the one panel colour; only the bevel separates parts.
        colors: { ...base.colors, bg: panel, bgSecondary: panel, bgTertiary: panel, bgHover: panel, bgActive: panel, accent: SCOPE_TRACE, buttonRadius: '0' },
        layers: {
          ...base.layers,
          treatments: ['panelBevel', 'textShadow'],
          font: { family: "'PT2', monospace", cellPx: 8, uppercase: true },
          cssVars: { ...base.layers?.cssVars, '--ft-value-text': base.roles?.cursorRowText ?? 'currentColor' },
        },
      },
    },
  };
}

const pt23Registry = build();

/** Registry for `resolveTheme`: the generated one, or with the ProTracker 2.3 look layered on when the spike flag is on. */
export function pt23LookRegistry(enabled: boolean | undefined): FormatThemeRegistry {
  return enabled ? pt23Registry : formatThemeRegistry;
}
