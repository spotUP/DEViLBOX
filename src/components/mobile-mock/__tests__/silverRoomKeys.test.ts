/**
 * SILVER-NIGHT-COLOUR-FLAT (owner 2026-12-28, Silver 303 Night Colour): "the dark room colored theme has flat buttons
 * etc. they dont fit in they look bolted on" and "the buttons etc needs to be room aware, where in the room they are".
 * Cause: the night key was one opaque grey face with a top edge and a shadow that are the same everywhere, so the lamp
 * that lights every panel never reached a control. Each kind of control now takes the room's pool on its face and its
 * side edges from a map fixed to the window (roomKeyPaint).
 *
 * Round 2 (owner 2026-12-29): the light was right in direction but too weak to see at normal size (a 1 px strip at
 * 0.12), and slide switches, fader caps, slots, windows and scrollbars were still flat. The light now comes from the
 * form: walls of ROOM_BEVEL px, light falling across the face, and a dark wall on the side away from the lamp
 * (roomLayers), and the same layers paint every raised and sunk part.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { contrastRatio } from '@components/ui/controlColor';
import { COLOUR_CATEGORIES, panelCategoryColors } from '@stores/instrumentCategoryColors';
import { lightRig, POOL_PEAK } from '../hardwareLight';
import { applySilverLook, KEY_SIDE_EDGE, KNOB_TILT, OWN_SPACE, ROOM_BEVEL, ROOM_SHADE, ROOM_TILT, roomKeyPaint, roomLit, roomShare, silverTheme, startSilverLook } from '../silverAppLook';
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
/** The kinds that round 1 left flat: [start of the rule, the part is sunk]. */
const PARTS: Record<string, [RegExp, boolean]> = {
  'slide switch slot': [/^html\[data-silver-look\] \.toggle-switch\{/, true],
  'slide switch cap': [/^html\[data-silver-look\] \.toggle-switch>\.toggle-thumb\{/, false],
  'three-way switch slot': [/^html\[data-silver-look\] \.switch3way-track\{/, true],
  'three-way switch cap': [/^html\[data-silver-look\] \.switch3way-indicator\{/, false],
  'fader slot': [/^html\[data-silver-look\] \[data-ui=fader-slot\]\{/, true],
  'fader track': [/^html\[data-silver-look\] \[data-ui=fader-track\]\{/, true],
  'fader cap': [/^html\[data-silver-look\] \[data-ui=fader-cap\]\{/, false],
  'range track': [/^html\[data-silver-look\] input\[type=range\][^{]*::-webkit-slider-runnable-track\{height/, true],
  'unchecked checkbox slot': [/^html\[data-silver-look\] input\[type=checkbox\]:not\(\.sr-only,\.opacity-0\):not\(:checked\)\{/, true],
  'range thumb': [/^html\[data-silver-look\] input\[type=range\][^{]*::-webkit-slider-thumb\{-webkit-appearance/, false],
  'text field and number window': [/^html\[data-silver-look\] :is\(input:not\(\[type\]\),input\[type=text\],input\[type=number\][^{]*\{color:/, true],
  'scrollbar track': [/^html\[data-silver-look\] :not\(\.scrollbar-hidden\)::-webkit-scrollbar-track\{/, true],
  'scrollbar thumb': [/^html\[data-silver-look\] :not\(\.scrollbar-hidden\)::-webkit-scrollbar-thumb\{/, false],
};
const ruleOf = (css: string, start: RegExp): string => css.split('\n').find((line) => start.test(line)) ?? '';
const wall = (sunk: boolean): string => `linear-gradient(${sunk ? 270 : 90}deg,#fff ${ROOM_BEVEL}px,`;
const level = (hex: string): number => parseInt(hex.slice(1, 3), 16);

describe('silver night: every control stands in the room light', () => {
  beforeAll(() => startSilverLook('day'));

  for (const light of ['night', 'colour'] as const) {
    for (const [kind, start] of Object.entries(KINDS)) {
      it(`${light}: the ${kind} takes the pool on its face and its walls from the window`, () => {
        const paint = roomPaint(ruleOf(sheet(light), start));
        const images = layers(paint, 'image');
        const attachments = layers(paint, 'attachment');
        const blends = layers(paint, 'blend-mode');
        expect(images).toHaveLength(6);
        for (const property of ['size', 'position', 'attachment', 'blend-mode']) expect(layers(paint, property)).toHaveLength(images.length);
        // The face light is the panels' own pool and shade, fixed to the window: near the lamp a key is lit more.
        expect(images[0]).toBe(POOL_LAYER);
        expect(images[1]).toBe('var(--silver-far-shade,var(--silver-unlit))');
        expect(attachments.slice(0, 2)).toEqual(['fixed', 'fixed']);
        // The side map is fixed to the window; the key's own form (walls and a tilted face over its whole width, not a
        // 1 px strip) is laid over it as an exclusion, and the lit colour is multiplied by the result.
        expect(images[5]).toContain('var(--silver-far-side,linear-gradient(90deg,#fff 0,#808080 50%,#000 100%))');
        expect(attachments[5]).toBe('fixed');
        expect(images[4].startsWith(wall(false))).toBe(true);
        expect(layers(paint, 'size')[4]).toBe('auto');
        expect(blends[4]).toBe('exclusion');
        expect(blends[2]).toBe('multiply');
      });
    }

    it(`${light}: a knob takes the side light of its place in the window, laid over its drawing`, () => {
      const rule = ruleOf(sheet(light), /^html\[data-silver-look\] \.knob-body:has\(>\.db303-face\)::after\{/);
      const level = (value: number): number => Math.round(value * 255);
      expect(rule).toContain('mix-blend-mode:hard-light');
      expect(rule).toContain('pointer-events:none');
      // Its own form (left side to right side) over the room's side map, which is fixed to the window.
      expect(layers(rule, 'image')[0]).toBe(`linear-gradient(90deg,rgb(${level(0.5 + KNOB_TILT)} ${level(0.5 + KNOB_TILT)} ${level(0.5 + KNOB_TILT)}),rgb(${level(0.5 - KNOB_TILT)} ${level(0.5 - KNOB_TILT)} ${level(0.5 - KNOB_TILT)}))`);
      expect(layers(rule, 'image')[1]).toContain('var(--silver-far-side,');
      expect(layers(rule, 'attachment')).toEqual(['scroll', 'fixed']);
      expect(layers(rule, 'blend-mode')).toEqual(['exclusion', 'normal']);
      // Under the lamp (map 0.5) the layer is mid grey, which hard light leaves alone; at the wall the lit side gains at most 2 * KNOB_TILT.
      expect(roomShare(0.5, 0.5 + KNOB_TILT, 0)).toBeCloseTo(0.5, 5);
      expect(roomShare(1, 0.5 - KNOB_TILT, 0)).toBeCloseTo(0.5 + KNOB_TILT, 5);
      expect(KNOB_TILT).toBeLessThanOrEqual(ROOM_TILT);
    });

    for (const [kind, [start, sunk]] of Object.entries(PARTS)) {
      it(`${light}: the ${kind} is ${sunk ? 'sunk' : 'raised'} in the same room light`, () => {
        const rule = ruleOf(sheet(light), start);
        expect(rule, 'rule found').not.toBe('');
        const paint = roomPaint(rule);
        const images = layers(paint, 'image');
        for (const property of ['size', 'position', 'attachment', 'blend-mode']) expect(layers(paint, property)).toHaveLength(images.length);
        expect(images).toContain(POOL_LAYER);
        expect(images[images.length - 1]).toContain('var(--silver-far-side,');
        expect(layers(paint, 'attachment')[images.length - 1]).toBe('fixed');
        // A raised part is lit on the lamp side, a sunk part on its far wall: the form is turned round.
        expect(images[images.length - 2].startsWith(wall(sunk))).toBe(true);
        expect(layers(paint, 'blend-mode')[images.length - 2]).toBe('exclusion');
      });
    }

    it(`${light}: a chip takes the pool where it stands`, () => {
      const chip = ruleOf(sheet(light), /^html\[data-silver-look\] :is\(\[data-ui=badge\],span\.instrument-badge\)\{/);
      expect(chip).toContain(`background-image:${POOL_LAYER}!important`);
      expect(chip).toContain('background-attachment:fixed!important');
    });

    it(`${light}: keys on a surface in its own space take a flat share, never a pool, shade or map each`, () => {
      const rule = ruleOf(sheet(light), /^html\[data-silver-look\] :is\(:is\(\[data-own-space\]/);
      expect(rule).toContain('--silver-far:linear-gradient(');
      expect(rule).toContain('--silver-far-side:linear-gradient(#808080,#808080)');
      expect(rule).toContain('--silver-far-shade:none');
      // The cap of a switched-on Toggle is moved by a transform.
      expect(rule).toContain('.toggle-on');
    });

    it(`${light}: a key with a border in its own style draws no frame round its face`, () => {
      expect(sheet(light)).toMatch(/\)\[style\*="border"\]\{border-color:transparent!important\}/);
    });
  }

  it('a key left of the lamp and a key right of it are lit from different sides, strongly enough to see', () => {
    const shade = ROOM_SHADE.raised;
    const [leftWall, rightWall] = [1, 0];
    // Left of the lamp (map 0.9) the wall that faces right is lit; right of the lamp (map 0.1) the wall that faces left.
    expect(roomShare(0.9, rightWall, shade)).toBeGreaterThan(roomShare(0.9, leftWall, shade));
    expect(roomShare(0.1, leftWall, shade)).toBeGreaterThan(roomShare(0.1, rightWall, shade));
    // Under the lamp both walls and the face are equal.
    expect(roomShare(0.5, leftWall, shade)).toBeCloseTo(roomShare(0.5, rightWall, shade));
    // Strength at normal size: the two walls of a key at a tenth of the window stand at least 20 of 255 apart (the old
    // strip was 1 px wide at 0.12 of the lamp's colour under a veil), and the face itself falls across its width.
    const lit = level(roomLit('#26262b', shade));
    expect(ROOM_BEVEL).toBeGreaterThanOrEqual(2);
    expect(lit * (roomShare(0.9, rightWall, shade) - roomShare(0.9, leftWall, shade))).toBeGreaterThanOrEqual(20);
    // Owner check 2026-12-29: a fall of 9 of 255 across the face showed only on zoom.
    expect(lit * (roomShare(0.9, 0.5 - ROOM_TILT, shade) - roomShare(0.9, 0.5 + ROOM_TILT, shade))).toBeGreaterThanOrEqual(15);
    // The middle of the face under the lamp is the key colour itself.
    expect(Math.abs(lit * roomShare(0.5, 0.5, shade) - 0x26)).toBeLessThanOrEqual(1);
  });

  it('a key that is down is a pit: its form is turned round, and its lamp is one more layer with every list in step', () => {
    const up = roomKeyPaint(['#111111', '#222222'], false);
    const down = roomKeyPaint(['#111111', '#222222'], true, 'radial-gradient(circle at 4px 4px,#fff 0,#000 3px)');
    expect(layers(up, 'image')[4].startsWith(wall(false))).toBe(true);
    expect(layers(down, 'image')[5].startsWith(wall(true))).toBe(true);
    for (const property of ['image', 'size', 'position', 'attachment', 'blend-mode']) expect(layers(down, property)).toHaveLength(7);
    // The key's own lamp stays with the key.
    expect(layers(down, 'attachment')[0]).toBe('scroll');
  });

  it('pressed, chosen and lamp states keep the room light', () => {
    const css = sheet('colour');
    const lit = css.split('\n').filter((line) => /\[aria-pressed=(true|false)\]|\[aria-selected=true\]/.test(line) && line.includes('radial-gradient(circle at calc(100% - 4px) 4px') && !line.includes('.db303-editor') && !line.includes('[data-lit]'));
    expect(lit.length).toBeGreaterThanOrEqual(6);
    for (const line of lit) expect(roomPaint(line), line.slice(0, 80)).toContain(POOL_LAYER);
  });

  // Owner 2026-12-29: the label of the active view key ("Tracker", "DJ") was #0b0b0e on the nearly black down face. The
  // nav bar reverses its print with `!text-text-inverse`, which beat the look's plain `color` on a down key.
  it('a down key prints in the key ink even when the key reverses its own print', () => {
    const css = sheet('colour');
    const down = css.split('\n').filter((line) => line.includes(':active:not(:disabled){--color-text:'));
    expect(down.length).toBe(2);
    for (const line of down) expect(line, line.slice(0, 80)).toContain('color:var(--hwl-ink)!important');
    // the active view key of the nav bar is one of them
    const key = document.createElement('button');
    key.setAttribute('data-ui', 'button');
    key.setAttribute('aria-pressed', 'true');
    key.className = 'btn-ghost btn-md h-7 px-2 !rounded-sm !bg-text-primary !text-text-inverse';
    document.body.append(key);
    expect(down.some((line) => key.matches(line.slice(0, line.indexOf('{'))))).toBe(true);
    key.remove();
    // the ink on the down face (top and bottom of its fall), under the lamp of the owner's theme and the neutral one
    for (const color of [null, '#70a3d7']) for (const face of ['#131316', '#202025']) expect(contrastRatio(lightRig(color)['--hwl-ink'], face), `${color} ${face}`).toBeGreaterThanOrEqual(4.5);
  });

  it('only a declared transform puts a surface in its own space', () => {
    const matches = (attributes: Record<string, string>): boolean => {
      const node = document.createElement('div');
      for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
      return node.matches(OWN_SPACE);
    };
    // The Master FX rack: a transition on transform transforms nothing (old code matched it, 7 surfaces with 19 keys each).
    expect(matches({ style: 'opacity: 1; transition: transform linear;' })).toBe(false);
    expect(matches({ class: 'px-2 active:scale-95 transition-transform' })).toBe(false);
    expect(matches({ style: 'transform: translateX(3px);' })).toBe(true);
    expect(matches({ style: 'opacity: 1; transform: scale(0.9);' })).toBe(true);
    expect(matches({ class: 'absolute -translate-x-1/2' })).toBe(true);
    expect(matches({ class: 'scale-95' })).toBe(true);
    expect(matches({ 'data-own-space': '' })).toBe(true);
  });

  it('a lit wall stands no further above its face than the old edge (owner 2026-12-21: edge light halved)', () => {
    expect(KEY_SIDE_EDGE).toBeLessThanOrEqual(0.12);
    // The key, the cap of the slide switch, and the walls of a slot.
    for (const [face, shade] of [['#26262b', ROOM_SHADE.raised], ['#484851', ROOM_SHADE.raised], ['#1c1c21', ROOM_SHADE.sunk]] as const) {
      expect((level(roomLit(face, shade)) - level(face)) / 255, face).toBeLessThanOrEqual(KEY_SIDE_EDGE);
    }
  });

  it('the key print reads at 4.5:1 on the face under every lamp, at the pool\'s peak and on the brightest end of a face', () => {
    const panel = panelCategoryColors(silverTheme('night'));
    // Under the lamp the face is the key colour; at the wall of the room its lit end is the brightest face there is, with no pool on it.
    const brightest = Math.round(level(roomLit('#26262b', ROOM_SHADE.raised)) * roomShare(1, 0.5 - ROOM_TILT, ROOM_SHADE.raised)).toString(16).padStart(2, '0');
    for (const color of [null, ...COLOUR_CATEGORIES.map((category) => panel[category][0])]) {
      const rig = lightRig(color);
      const face = `#${rig['--hwl-wash-rgb'].split(' ').map((v, i) => Math.round(Number(v) * POOL_PEAK + parseInt('26262b'.slice(i * 2, i * 2 + 2), 16) * (1 - POOL_PEAK)).toString(16).padStart(2, '0')).join('')}`;
      expect(contrastRatio(rig['--hwl-ink'], face), `${color}`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(rig['--hwl-ink'], `#${brightest}${brightest}${brightest}`), `${color} far end`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('day keeps its own key: no room layers, no blend', () => {
    const css = sheet('day');
    expect(css).not.toContain('--silver-far');
    expect(css).not.toContain('background-blend-mode');
  });
});
