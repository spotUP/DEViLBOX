/**
 * RETRO-THEMES-ROUND-3 (2026-12-27): on a white button the highlight edge was the face colour (1.0:1), so the
 * buttons of OpenMPT, Vortex Tracker II, Aegis Sonix and TFMX 7-voice drew flat. Both bevel edges stand off the face.
 */
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '@components/ui/controlColor';
import { formatThemeRegistry, resolveTheme, tonalBevel } from '../formatTheme';
import { modernTheme } from '../useThemeStore';

const HEX = /^#[0-9a-f]{6}$/i;
/** Under this an edge is not told from the face (table of round 3). */
const EDGE_APART = 1.15;

describe('bevel edges on the button face', () => {
  it('gives a white surface a light edge that is not white', () => {
    const { light, dark } = tonalBevel('#ffffff');
    expect(contrastRatio(light, '#ffffff')).toBeGreaterThanOrEqual(EDGE_APART);
    expect(contrastRatio(dark, light)).toBeGreaterThanOrEqual(EDGE_APART);
  });

  it('keeps the highlight lighter than the face where there is room', () => {
    expect(tonalBevel('#f0f0f0').light).toBe('#ffffff');
    expect(tonalBevel('#808080').light).toBe('#b0b0b0');
  });

  it('shows both edges on the button of every bevelled look', () => {
    const lost: string[] = [];
    for (const slug of Object.keys(formatThemeRegistry.platforms)) {
      const key = Object.entries(formatThemeRegistry.formats).find(([, f]) => f.platform === slug)?.[0];
      if (!key) continue;
      const t = resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }, formatThemeRegistry);
      const v = t.layers?.cssVars ?? {};
      const light = v['--ft-bevel-light'], dark = v['--ft-bevel-dark'], face = v['--ft-btn-bg'] ?? t.colors.bgSecondary;
      if (!t.layers?.treatments?.includes('bevel') || !light || !dark || !HEX.test(light) || !HEX.test(dark) || !HEX.test(face)) continue;
      // One colour for both edges is a flat button by the card (Music Assembler: flat panels in the original).
      if (light.toLowerCase() === dark.toLowerCase()) continue;
      const least = Math.min(contrastRatio(light, face), contrastRatio(dark, face));
      if (least < EDGE_APART) lost.push(`${slug} ${light}/${dark} on ${face} ${least.toFixed(2)}`);
    }
    expect(lost).toEqual([]);
  });
});
