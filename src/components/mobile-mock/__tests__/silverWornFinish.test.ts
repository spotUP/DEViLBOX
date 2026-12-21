/** SILVER-GRIT-TOGGLE: the worn finish is drawn only with the toggle on and a Silver 303 theme current. */
import { describe, it, expect } from 'vitest';
import { hardcoreThemes, modernTheme, useThemeStore } from '@stores/useThemeStore';
import { applySilverLook, startSilverLook } from '../silverAppLook';

const store = () => useThemeStore.getState();
const sheet = () => [...document.head.querySelectorAll('style')].find((node) => node.textContent?.includes('html[data-silver-look]'))!;
const WEAR = /feTurbulence|--silver-(key-dirt|knob-flake|grime|scratches)|mask-image|border-image|knob-body::(before|after)/;
/** Owner 2026-12-21: "not all buttons and knobs should be worn only the most used ones". */
const WORN_KNOBS = ['cutoff', 'resonance', 'envMod', 'decay', 'tuning'];
const WORN_KEYS = ['play-song', 'play-pattern'];
/** z-index of knob faces, value readouts and switches: above both wear layers. */
const LIFT = 3;
const URL = /url\("[^"]*"\)/g;

describe('Silver 303 worn finish', () => {
  it('is off by default and the clean sheet holds no wear', () => {
    expect(store().silverWornFinish).toBe(false);
    startSilverLook('day');
    expect(sheet().textContent).not.toMatch(WEAR);
  });

  it('toggle on under every silver light: own artwork around the listed controls only, the surface clean but for one scratch sheet', () => {
    for (const light of ['day', 'night', 'colour'] as const) {
      store().setSilverWornFinish(false);
      applySilverLook(light);
      const clean = sheet().textContent ?? '';
      expect(clean, light).not.toMatch(WEAR);
      store().setSilverWornFinish(true);
      applySilverLook(light);
      const css = sheet().textContent ?? '';
      // Owner 2026-12-21: "the surface of the 303 should look like the clean one but it should have some scratches
      // and grit". Take the one scratch layer off and every rule of the clean sheet is there unchanged: no surface,
      // panel, toolbar, case or unlisted control gets any other wear background, mask or border.
      expect(css).toContain('background-image:var(--silver-scratches),');
      const bare = css.replaceAll('background-image:var(--silver-scratches),', 'background-image:').replaceAll('background-size:2400px 2000px,', 'background-size:').replaceAll('background-attachment:local,', 'background-attachment:').replace(/background-position:var\(--silver-scratches-at,0 0\)[^;]*;/g, '');
      // Owner 2026-12-21: "the 303 dirty ui scratches dont move when i scroll the screen".
      expect(css).toContain('background-attachment:local,');
      expect(bare.startsWith(clean), light).toBe(true);
      const tail = bare.slice(clean.length);
      expect(tail).not.toMatch(/feTurbulence|feDisplacementMap|<pattern|animation|@keyframes/);
      expect(tail).not.toContain('var(--silver-scratches)');
      const art: string[] = [];
      const seen: string[] = [];
      let scratches = '';
      let lifted = false;
      for (const [, raw, body] of tail.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selector = raw.trim();
        if (selector === 'html[data-silver-look] .db303-editor') {
          expect(body).toBe('isolation:isolate');
          continue;
        }
        if (/^html\[data-silver-look\] body :nth-child\([^)]*\)$/.test(selector)) {
          expect(body).toMatch(/^--silver-scratches-at:-\d+px -\d+px$/);
          continue;
        }
        if (selector === 'html[data-silver-look]') {
          expect(body).toMatch(/^--silver-scratches:url\("[^"]*"\)$/);
          scratches = decodeURIComponent(body);
          continue;
        }
        // Owner 2026-12-21: "the grit should cover labels ... put the wear in front of the labels". The wear layers
        // lie in front of the print (z-index above 0 in the editor's own stacking context); knob faces and
        // switches are lifted above the wear. The value text under a knob is not: "the labels under the knobs are not
        // hidden by the wear".
        if (selector === 'html[data-silver-look] .db303-editor :is(.knob-body>*,.toggle-switch)') {
          expect(body).toBe(`z-index:${LIFT}`);
          lifted = true;
          continue;
        }
        const knob = selector.match(/^html\[data-silver-look\] \.db303-editor \.knob-container\[data-param=(\w+)\](>\.knob-body::before|>\.knob-body::after)$/);
        const key = selector.match(/^html\[data-silver-look\] \[data-transport=([\w-]+)\]$/);
        expect(knob ?? key, `${light}: ${selector}`).not.toBeNull();
        seen.push(selector);
        art.push(...(body.match(URL) ?? []));
        if (knob) {
          expect(WORN_KNOBS, selector).toContain(knob[1]);
          // Owner: "the knobs and buttons themselves are not worn". The layer is empty inside the drawn face and
          // dead to clicks. The legend has no mask of its own: it is missing where the wear in front covers it.
          {
            const rim = knob[2].endsWith('after');
            const layer = Number(body.match(/z-index:(-?\d+);/)![1]);
            expect(layer, selector).toBe(rim ? 1 : 2);
            expect(layer, selector).toBeLessThan(LIFT);
            for (const part of ['pointer-events:none', 'mask-image:radial-gradient(circle,transparent 33px,']) expect(body, selector).toContain(part);
            // Owner: "the edges should not be in the overlaps". Outlines only in the layer under all fills; the
            // fills carry no edge and no transparency, so overlapping wear reads as one patch of one tone.
            const drawing = decodeURIComponent(body.match(URL)![0]);
            if (rim) expect(drawing.match(/fill='[^']*'/g), selector).toEqual(["fill='none'"]);
            else expect(drawing, selector).not.toMatch(/stroke|fill-opacity|<g[^>]*opacity/);
            // Owner: "less polygonal and more organic and rounded": every outline is curves, no straight edge.
            for (const path of drawing.match(/ d='[^']*'/g)!) expect(path, selector).toMatch(/^ d='(M[-\d. ]+(Q[-\d. ]+)+Z)+'$/);
          }
        } else {
          expect(WORN_KEYS, selector).toContain(key![1]);
          // Outside the key's box only: a border image with an outset and no fill, so the face and the print on
          // it stay as they are. The key is positioned, so its wear paints over the panel print beside it.
          expect(body).toMatch(/^border-style:solid!important;border-image:url\("[^"]*"\) 12\/[\dpx ]+\/7px 3px 9px 3px stretch!important;position:relative$/);
        }
      }
      expect(lifted, light).toBe(true);
      expect(css, light).not.toMatch(/\.knob-label[^{]*\{[^}]*mask/);
      expect(seen.length, light).toBe(WORN_KNOBS.length * 2 + WORN_KEYS.length);
      expect(new Set(seen).size).toBe(seen.length);
      // No stamps: no two worn controls share a drawing, flake or print.
      expect(art.length).toBe(seen.length);
      expect(new Set(art).size, light).toBe(art.length);
      // A few scratches and a little grit: one drawn sheet larger than a window.
      expect(scratches).toContain("width='2400' height='2000'");
      expect(scratches.match(/L/g)!.length).toBeLessThanOrEqual(120);
      expect(scratches.match(/<circle/g)!.length).toBeLessThanOrEqual(400);
      // Still: the same sheet on a second paint.
      applySilverLook(light);
      expect(sheet().textContent).toBe(css);
      store().setSilverWornFinish(false);
      expect(sheet().textContent, light).toBe(clean);
    }
  });

  it('a compact key that stacks a picture over its label is not held at 18px, under the silver look only', () => {
    startSilverLook('day');
    expect(sheet().textContent).toContain('html[data-silver-look] .btn-compact.flex-col{height:auto}');
    expect(sheet().textContent?.match(/btn-compact\.flex-col/g)).toHaveLength(1);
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
