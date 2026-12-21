/**
 * SILVER-DISABLED-OPAQUE and SILVER-PHYSICAL-COMPONENTS group 1: the rules exist, and every one of them is
 * scoped to the silver attribute, so no other theme can take them.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { applySilverLook, startSilverLook } from '../silverAppLook';

const ROOT = 'html[data-silver-look]';
const sheet = (): string => [...document.head.querySelectorAll('style')].find((node) => node.textContent?.includes(ROOT))?.textContent ?? '';
/** Every selector of every rule that mentions `needle`. */
const selectorsWith = (css: string, needle: string): string[] =>
  [...css.matchAll(/(?:^|\}|\*\/)\s*([^{}]+)\{/g)].map((match) => match[1].trim()).filter((selector) => selector.includes(needle));

describe('silver physical controls', () => {
  beforeAll(() => startSilverLook('day'));

  for (const light of ['day', 'night'] as const) {
    it(`${light}: a disabled control keeps a solid face and grey print`, () => {
      applySilverLook(light);
      const css = sheet();
      expect(css).toMatch(/:is\(:disabled,\[aria-disabled=true\],\[data-disabled\],\.cursor-not-allowed\)[^{]*\{opacity:1!important;color:#[0-9a-f]{6}!important/);
      // No rule of the layer dims a disabled control any more.
      expect(css).not.toMatch(/disabled[^{}]*\{opacity:\.\d/);
    });

    it(`${light}: sliders, fader caps and meters are drawn, only under the silver attribute`, () => {
      applySilverLook(light);
      const css = sheet();
      for (const needle of ['::-webkit-slider-thumb', '::-webkit-slider-runnable-track', '::-moz-range-thumb', '[data-ui=fader-slot]', '[data-ui=fader-cap]', '[data-ui=meter]', ':disabled', '[data-disabled]']) {
        const selectors = selectorsWith(css, needle);
        expect(selectors.length, needle).toBeGreaterThan(0);
        for (const selector of selectors) for (const part of selector.split(/,(?![^(]*\))/)) expect(part.trim().startsWith(ROOT) || part.trim().startsWith(`:is(${ROOT}`), `${needle}: ${part}`).toBe(true);
      }
      // A cap never moves on a transition, and the meter only re-points the tokens its segments already read.
      expect(css).toContain('transition:none!important}\n' + `${ROOT} [data-ui=fader-cap]>*`);
      expect(css).toMatch(/\[data-ui=meter\]\{--color-bg-tertiary:[^;]+;--color-success:/);
    });
  }
});
