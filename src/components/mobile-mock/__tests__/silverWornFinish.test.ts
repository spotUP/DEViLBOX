/** SILVER-GRIT-TOGGLE: the worn finish is drawn only with the toggle on and a Silver 303 theme current. */
import { describe, it, expect } from 'vitest';
import { hardcoreThemes, modernTheme, useThemeStore } from '@stores/useThemeStore';
import { applySilverLook, startSilverLook } from '../silverAppLook';

const store = () => useThemeStore.getState();
const sheet = () => [...document.head.querySelectorAll('style')].find((node) => node.textContent?.includes('html[data-silver-look]'))!;
const WEAR = /feTurbulence|--silver-key-wear|mask-image/;

describe('Silver 303 worn finish', () => {
  it('is off by default and the clean sheet holds no wear', () => {
    expect(store().silverWornFinish).toBe(false);
    startSilverLook('day');
    expect(sheet().textContent).not.toMatch(WEAR);
  });

  it('toggle on under every silver light: wear on keys, around knobs and on knob print only; the open panel, values and fields stay clean', () => {
    store().setSilverWornFinish(true);
    for (const light of ['day', 'night', 'colour'] as const) {
      applySilverLook(light);
      const css = sheet().textContent ?? '';
      expect(css, light).toMatch(/feTurbulence/);
      expect(css).toContain('.knob-body:has(>.db303-face)::before{');
      expect(css).toContain('background-image:var(--silver-key-wear),');
      // Owner 2026-12-21: wear follows the controls, never scattered over open panel. No noise in a surface rule.
      const noisy = [...css.matchAll(/([^{}]+)\{[^{}]*feTurbulence/g)].map((match) => match[1]).join(',');
      expect(noisy).not.toMatch(/bg-dark|synth-editor-container|data-dj-set-panel/);
      const masked = [...css.matchAll(/([^{}]+)\{[^{}]*mask-image/g)].map((match) => match[1]).join(',');
      expect(masked).toContain('.knob-label');
      expect(masked).not.toMatch(/knob-value|input|textarea|button|pattern|data-ui/);
      // Seeded and still: the same sheet on a second paint, nothing animated.
      applySilverLook(light);
      expect(sheet().textContent).toBe(css);
      expect(css).not.toMatch(/animation|@keyframes/);
    }
    store().setSilverWornFinish(false);
    expect(sheet().textContent).not.toMatch(WEAR);
  });

  it('toggle on under a retro or modern theme: the silver sheet stays off', () => {
    store().setSilverWornFinish(true);
    for (const id of [hardcoreThemes[0].id, modernTheme.id]) {
      store().setTheme(id);
      store().setSilverWornFinish(false);
      store().setSilverWornFinish(true);
      expect(sheet().disabled, id).toBe(true);
      expect(document.documentElement.hasAttribute('data-silver-look')).toBe(false);
    }
    store().setSilverWornFinish(false);
  });
});
