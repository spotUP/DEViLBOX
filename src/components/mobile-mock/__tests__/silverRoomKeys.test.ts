/**
 * SILVER-NIGHT-COLOUR-FLAT (owner 2026-12-28, Silver 303 Night Colour): "the dark room colored theme has flat buttons
 * etc. they dont fit in they look bolted on" and "the buttons etc needs to be room aware, where in the room they are".
 * Cause: the night key was one opaque grey face with a top edge and a shadow that are the same everywhere, so the lamp
 * that lights every panel never reached a control. Each kind of control now takes the room's pool on its face and its
 * side edges from a map fixed to the window (roomKeyPaint).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { contrastRatio } from '@components/ui/controlColor';
import { COLOUR_CATEGORIES, panelCategoryColors } from '@stores/instrumentCategoryColors';
import { lightRig, POOL_PEAK } from '../hardwareLight';
import { applySilverLook, KEY_SIDE_EDGE, OWN_SPACE, roomKeyPaint, silverTheme, startSilverLook } from '../silverAppLook';
import type { SilverLight } from '../mobileMockFlag';

const ROOT = 'html[data-silver-look]';
const sheet = (light: SilverLight): string => {
  applySilverLook(light);
  return [...document.head.querySelectorAll('style')].find((node) => node.textContent?.includes(ROOT))?.textContent ?? '';
};
/** The layers of one background list; commas inside brackets do not split. */
const layers = (css: string, property: string): string[] => {
  const value = new RegExp(`background-${property}:([^;}]+)`).exec(css)?.[1].replace(/!important$/, '') ?? '';
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  [...value].forEach((char, index) => {
    if (char === '(') depth++;
    else if (char === ')') depth--;
    else if (char === ',' && depth === 0) { out.push(value.slice(from, index)); from = index + 1; }
  });
  return [...out, value.slice(from)];
};
/** The room paint of a rule: the last background lists in its body (a later declaration wins). */
const roomPaint = (rule: string): string => rule.slice(rule.lastIndexOf('background-image:'));
const POOL_LAYER = 'var(--silver-far,var(--silver-pool))';

/** The rule of each kind of control at rest, by the start of its line in the sheet. */
const KINDS: Record<string, RegExp> = {
  'Button': /^html\[data-silver-look\] \[data-ui=button\]:not\([^{]*\{border:0/,
  'small and plain button': /^html\[data-silver-look\] button:is\(\.btn-ghost,:not\(\[data-ui\]\)\):not\([^{]*\{border:0/,
  'tab': /^html\[data-silver-look\] \[role=tab\]\{/,
  'select': /^html\[data-silver-look\] \[data-ui=select\]\{/,
  'pad': /^html\[data-silver-look\] :is\(\.dub-move-button[^{]*\{border:0/,
  'inline key': /^html\[data-silver-look\] \[data-ui=key\]\{/,
};
const ruleOf = (css: string, start: RegExp): string => css.split('\n').find((line) => start.test(line)) ?? '';

describe('silver night: every control stands in the room light', () => {
  beforeAll(() => startSilverLook('day'));

  for (const light of ['night', 'colour'] as const) {
    for (const [kind, start] of Object.entries(KINDS)) {
      it(`${light}: the ${kind} takes the pool on its face and its side edges from the window`, () => {
        const paint = roomPaint(ruleOf(sheet(light), start));
        const images = layers(paint, 'image');
        const attachments = layers(paint, 'attachment');
        // Old code: one image (the grey sheen), no attachment list at all.
        expect(images).toHaveLength(6);
        for (const property of ['size', 'position', 'attachment', 'blend-mode']) expect(layers(paint, property)).toHaveLength(images.length);
        // The face light is the panels' own pool, fixed to the window.
        expect(images[0]).toBe(POOL_LAYER);
        expect(attachments[0]).toBe('fixed');
        // The side map is fixed to the window too; the key's own strip is laid over it as a difference, on the left while the key is up.
        expect(images[5]).toContain('var(--silver-far-side,linear-gradient(90deg,#fff 0,#808080 50%,#000 100%))');
        expect(attachments[5]).toBe('fixed');
        expect(layers(paint, 'blend-mode')[4]).toBe('difference');
        expect(layers(paint, 'position')[4]).toBe('left');
        // The edge takes the colour of the lamp in use.
        expect(images[3]).toContain('var(--hwl-wash-rgb)');
      });
    }

    it(`${light}: a chip takes the pool where it stands`, () => {
      const chip = ruleOf(sheet(light), /^html\[data-silver-look\] :is\(\[data-ui=badge\],span\.instrument-badge\)\{/);
      expect(chip).toContain(`background-image:${POOL_LAYER}!important`);
      expect(chip).toContain('background-attachment:fixed!important');
    });

    it(`${light}: keys on a surface in its own space take a flat share, never a pool each`, () => {
      expect(sheet(light)).toContain(`${ROOT} ${OWN_SPACE}{--silver-far:linear-gradient(`);
      expect(sheet(light)).toContain('--silver-far-side:linear-gradient(#808080,#808080)}');
    });
  }

  it('a key that is down is a pit: the lit wall is the far one, and its lamp is one more layer with every list in step', () => {
    const up = roomKeyPaint('linear-gradient(#111,#222)', false);
    const down = roomKeyPaint('linear-gradient(#111,#222)', true, 'radial-gradient(circle at 4px 4px,#fff 0,#000 3px)');
    expect(layers(up, 'position')[4]).toBe('left');
    expect(layers(down, 'position')[5]).toBe('right');
    for (const property of ['image', 'size', 'position', 'attachment', 'blend-mode']) expect(layers(down, property)).toHaveLength(7);
    // The key's own lamp stays with the key.
    expect(layers(down, 'attachment')[0]).toBe('scroll');
    // The face is opaque and covers the edge layers; only one pixel on each side shows them.
    expect(layers(up, 'size')[1]).toBe('calc(100% - 2px) 100%');
  });

  it('pressed, chosen and lamp states keep the room light', () => {
    const css = sheet('colour');
    const lit = css.split('\n').filter((line) => /\[aria-pressed=(true|false)\]|\[aria-selected=true\]/.test(line) && line.includes('radial-gradient(circle at calc(100% - 4px) 4px') && !line.includes('.db303-editor') && !line.includes('[data-lit]'));
    expect(lit.length).toBeGreaterThanOrEqual(6);
    for (const line of lit) expect(roomPaint(line), line.slice(0, 80)).toContain(POOL_LAYER);
  });

  it('the side edge is no stronger than the key\'s top edge (owner 2026-12-21: edge light halved)', () => {
    expect(KEY_SIDE_EDGE).toBeLessThanOrEqual(0.12);
  });

  it('the key print reads at 4.5:1 on the face at the pool\'s peak, under every lamp', () => {
    const panel = panelCategoryColors(silverTheme('night'));
    for (const color of [null, ...COLOUR_CATEGORIES.map((category) => panel[category][0])]) {
      const rig = lightRig(color);
      const face = `#${rig['--hwl-wash-rgb'].split(' ').map((v, i) => Math.round(Number(v) * POOL_PEAK + parseInt('26262b'.slice(i * 2, i * 2 + 2), 16) * (1 - POOL_PEAK)).toString(16).padStart(2, '0')).join('')}`;
      expect(contrastRatio(rig['--hwl-ink'], face), `${color}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('day keeps its own key: no room layers, no blend', () => {
    const css = sheet('day');
    expect(css).not.toContain('--silver-far');
    expect(css).not.toContain('background-blend-mode');
  });
});
