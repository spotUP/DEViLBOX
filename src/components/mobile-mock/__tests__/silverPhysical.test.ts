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
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^|\})\s*([^{}]+)\{/g)].map((match) => match[1].trim()).filter((selector) => selector.includes(needle));
/** The comma-separated parts of a selector list; commas inside brackets do not split. */
const parts = (selector: string): string[] => {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  [...selector].forEach((char, index) => {
    if (char === '(') depth++;
    else if (char === ')') depth--;
    else if (char === ',' && depth === 0) { out.push(selector.slice(from, index)); from = index + 1; }
  });
  return [...out, selector.slice(from)];
};

describe('silver physical controls', () => {
  beforeAll(() => startSilverLook('day'));

  for (const light of ['day', 'night'] as const) {
    it(`${light}: a disabled control keeps a solid face and grey print`, () => {
      applySilverLook(light);
      const css = sheet();
      expect(css).toMatch(/:is\(:disabled,\[aria-disabled=true\],\[data-disabled\],\.cursor-not-allowed\)[^{]*\{opacity:1!important;color:#[0-9a-f]{6}!important/);
      // Down means on or held, never the variant: no rule sinks a key for being primary (owner 2026-12-22), and a held key is down.
      expect(selectorsWith(css, '.btn-primary').filter((selector) => /\.btn-primary\)$/.test(selector))).toEqual([]);
      expect(selectorsWith(css, ':active:not(:disabled)').some((selector) => selector.includes('[aria-pressed=true]'))).toBe(true);
      // A primary key at rest prints in the key's ink, never the theme's inverse text.
      expect(css).toMatch(/\.btn-primary\{--color-text:[^;}]+;color:[^;}]+\}/);
      // No rule of the layer dims a disabled control any more.
      expect(css).not.toMatch(/disabled[^{}]*\{opacity:\.\d/);
    });

    it(`${light}: sliders, fader caps and meters are drawn, only under the silver attribute`, () => {
      applySilverLook(light);
      const css = sheet();
      for (const needle of ['::-webkit-slider-thumb', '::-webkit-slider-runnable-track', '::-moz-range-thumb', '[data-ui=fader-slot]', '[data-ui=fader-cap]', '[data-ui=meter]', ':disabled', '[data-disabled]']) {
        const selectors = selectorsWith(css, needle);
        expect(selectors.length, needle).toBeGreaterThan(0);
        for (const selector of selectors) for (const part of parts(selector)) expect(part.trim().startsWith(ROOT) || part.trim().startsWith(`:is(${ROOT}`), `${needle}: ${part}`).toBe(true);
      }
      // A cap never moves on a transition, and the meter only re-points the tokens its segments already read.
      expect(css).toContain('transition:none!important}\n' + `${ROOT} [data-ui=fader-cap]>*`);
      expect(css).toMatch(/\[data-ui=meter\]\{--color-bg-tertiary:[^;]+;--color-success:/);
    });

    it(`${light}: DJ keys, lamps and fader states are drawn as 303 parts, only under the silver attribute`, () => {
      applySilverLook(light);
      const css = sheet();
      for (const needle of ['[data-ui=key]', '[data-ui=fader-level]', '[data-ui=fader-mark]', '[data-ui=fader-slot][data-cut]', '[data-ui=progress]', '[data-ui=lamp]', '[data-ui=print]', 'bg-accent-primary']) {
        const selectors = selectorsWith(css, needle);
        expect(selectors.length, needle).toBeGreaterThan(0);
        for (const selector of selectors) for (const part of parts(selector)) expect(part.trim().startsWith(ROOT) || part.trim().startsWith(`:is(${ROOT}`), `${needle}: ${part}`).toBe(true);
      }
      // A key with an inline colour keeps that colour only as its lamp and print; the face is the key cap.
      expect(css).toMatch(/\[data-ui=key\]\[data-led\]\[aria-pressed=true\]\{background-image:radial-gradient\([^{}]*currentColor/);
      // Loop and cue keys light the whole face when on, not only the corner lamp.
      expect(css).toMatch(/\[data-ui=key\]\[data-lit\]\[aria-pressed=true\]\{background-color:currentColor!important;background-image:none/);
      expect(css).toMatch(/\[data-ui=key\]\[aria-pressed=false\]\{background-image:radial-gradient/);
      // A declared button is a key at any width, but a left-aligned row is still not one.
      const button = /\[data-ui=button\]:not\(\.btn-ghost,([^[]*)\[role=tab\]/.exec(css)?.[1] ?? '';
      expect(button).not.toContain('.w-full');
      expect(button).toContain('.text-left');
      // A plain button that shows "on" by an accent fill is a pressed key with its lamp lit, and no key has bold or capital print.
      expect(css).toMatch(/\[class~=bg-accent-primary\][^{}]*\{background-image:radial-gradient/);
      expect(css).toMatch(/\[data-ui=key\]\)\{font-weight:400!important;text-transform:none!important/);
      // The lit Limiter lamp is red, never the theme's green.
      expect(css).toMatch(/\[data-ui=lamp\]\[data-on\]\{[^{}]*#(e0281c|c2271f)/);
    });

    it(`${light}: checkboxes and Switch3Way are slide switches, scrollbars and resize handles a slot with a ridged grip`, () => {
      applySilverLook(light);
      const css = sheet();
      for (const needle of ['input[type=checkbox]', '.switch3way-track', '.switch3way-indicator', '::-webkit-scrollbar-track', '::-webkit-scrollbar-thumb', '[data-ui=resize-handle]']) {
        const selectors = selectorsWith(css, needle);
        expect(selectors.length, needle).toBeGreaterThan(0);
        for (const selector of selectors) for (const part of parts(selector)) expect(part.trim().startsWith(ROOT) || part.trim().startsWith(`:is(${ROOT}`), `${needle}: ${part}`).toBe(true);
      }
      // The checkbox stays the native input: drawn by appearance and paint only, never hidden or replaced, with both states and keyboard focus shown.
      expect(css).toMatch(/input\[type=checkbox\][^{}]*\{-webkit-appearance:none;appearance:none;[^{}]*repeating-linear-gradient/);
      expect(css).not.toMatch(/input\[type=checkbox\][^{}]*\{[^{}]*(display:none|visibility:hidden|pointer-events:none)/);
      expect(css).toMatch(/input\[type=checkbox\][^{}]*:checked\{[^{}]*background-position:calc\(100% - 3px\)/);
      expect(css).toMatch(/input\[type=checkbox\][^{}]*:focus-visible\{background-image:/);
      // The grip is ridged, a hidden scrollbar stays hidden, and a focused handle shows it on the grip.
      expect(css).toMatch(/::-webkit-scrollbar-thumb\{[^{}]*repeating-linear-gradient/);
      for (const selector of selectorsWith(css, '::-webkit-scrollbar')) expect(selector).toContain(':not(.scrollbar-hidden)');
      expect(css).toMatch(/\[data-ui=resize-handle\]\{[^{}]*repeating-linear-gradient/);
      expect(css).toMatch(/\[data-ui=resize-handle\][^{}]*:focus-visible\)\{[^{}]*background-image:/);
    });

    it(`${light}: menus are a solid printed plate, dialogs a case with corner screws`, () => {
      applySilverLook(light);
      const css = sheet();
      for (const needle of ['[data-context-menu]', '[data-ui=menu]', '[data-anchored-popover]']) {
        const selectors = selectorsWith(css, needle);
        expect(selectors.length, needle).toBeGreaterThan(0);
        for (const selector of selectors) for (const part of parts(selector)) expect(part.trim().startsWith(ROOT) || part.trim().startsWith(`:is(${ROOT}`), `${needle}: ${part}`).toBe(true);
      }
      // The plate has the case edge and is never see-through; a disabled row is solid with grey print; the row under the pointer is a solid pressed band.
      expect(css).toMatch(/\[data-ui=menu\]\)\{border-color:[^{}]*box-shadow:[^{}]*;opacity:1/);
      expect(css).toMatch(/\[data-ui=menu\]\) [^{}]*:disabled\)\{opacity:1!important;color:#[0-9a-f]{6}!important/);
      expect(css).toMatch(/\[data-ui=menu\]\) [^{}]*\.bg-dark-bgHover\)\{background-color:#[0-9a-f]{6}!important;box-shadow:inset/);
      // Four screws in one layer that takes no clicks and no room; a popover on its anchor has none, and a dialog keeps its own position.
      const screwed = /([^{}]*)::after\{content:"";position:absolute;inset:0;z-index:1;pointer-events:none;[^{}]*background:([^{}]*)\}/.exec(css);
      expect(screwed?.[1]).toContain('[data-ui=modal]');
      expect(screwed?.[1]).toContain('[role=dialog]:not([data-anchored-popover])');
      expect(screwed?.[2].match(/radial-gradient/g)?.length).toBe(4);
      expect(css).toMatch(/:not\(\.absolute,\.fixed,\.sticky,\[style\*="position"\]\)\{position:relative\}/);
    });
  }

  for (const light of ['day', 'night'] as const) {
    it(`${light}: the on-screen keyboard, tooltips and toasts are 303 parts, in the silver themes only`, () => {
      applySilverLook(light);
      const css = sheet();
      for (const part of ['.piano-key-white', '.piano-key-black', '[role=tooltip]', '[data-ui=toast]']) {
        const selectors = selectorsWith(css, part);
        expect(selectors.length, part).toBeGreaterThan(0);
        for (const selector of selectors) for (const one of parts(selector)) expect(one.trim().startsWith(ROOT), one).toBe(true);
      }
    });
  }

  it('the DB303 editor prints its legends in mixed case, like the drawing', () => {
    const forced = selectorsWith(sheet(), '.uppercase,[style*="uppercase"]');
    expect(forced.length).toBe(1);
    expect(forced[0].startsWith(ROOT)).toBe(true);
    expect(sheet()).toContain(`${forced[0]}{text-transform:none!important`);
  });
});
