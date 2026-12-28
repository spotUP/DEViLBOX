/**
 * SILVER-SWITCHES (owner 2026-12-28, on the Silver 303 pictures: "The switch buttons look weird").
 * Three causes: at finger size the 44 px minimum for touch buttons landed on the Toggle's track (52 x 44, a square thumb
 * with 8 px of travel, in every theme); at night the cap was as dark as its slot; and a key that was on showed no lamp at
 * all, because the rule that sinks it outweighed the rule that lights its lamp.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contrastRatio } from '@components/ui/controlColor';
import { Switch3Way } from '@components/controls/Switch3Way';
import { TOUCH_TOGGLE } from '@components/controls/Toggle';
import { applySilverLook, SLIDE_CAP_ASPECT, SLIDE_CAP_SHARE, SLIDE_LAMP_OFF_AT, SLIDE_LAMP_ON_AT, startSilverLook } from '../silverAppLook';
import type { SilverLight } from '../mobileMockFlag';

const ROOT = 'html[data-silver-look]';
const sheet = (light: SilverLight): string => {
  applySilverLook(light);
  return [...document.head.querySelectorAll('style')].find((node) => node.textContent?.includes(ROOT))?.textContent ?? '';
};
const rule = (css: string, selector: string): string => css.split('\n').find((line) => line.startsWith(`${selector}{`)) ?? '';
const indexCss = readFileSync(resolve(__dirname, '../../../index.css'), 'utf8');
const LIGHTS = ['day', 'night', 'colour'] as const;

beforeAll(() => startSilverLook('day'));
afterEach(cleanup);

describe('the Toggle at finger size, every theme', () => {
  it('the 44 px minimum for touch buttons does not land on the track', () => {
    const minimums = [...indexCss.matchAll(/\.instrument-touch :is\(button,[^{]*\{\s*min-(?:height|width): 44px;/g)].map((match) => match[0]);
    expect(minimums.length).toBe(2);
    for (const minimum of minimums) expect(minimum).toMatch(/:not\([^{]*\.toggle-switch\)/);
  });

  it('the cap takes about half the track and has room to travel, at 34 x 16, 28 x 14 and 52 x 28', () => {
    const css = sheet('night');
    expect(rule(css, `${ROOT} .toggle-switch>.toggle-thumb`)).toContain(`aspect-ratio:${SLIDE_CAP_ASPECT};`);
    expect(rule(css, `${ROOT} .toggle-touch>.toggle-thumb`)).toBe(`${ROOT} .toggle-touch>.toggle-thumb{aspect-ratio:1}`);
    const [across, down] = SLIDE_CAP_ASPECT.split('/').map(Number);
    // index.css: the thumb fills the slot's inner height less one 1 px gap on each side; the slot has a 1 px border.
    const fit = (width: number, height: number, aspect: number) => { const cap = (height - 4) * aspect; return { share: cap / width, travel: width - 4 - cap, cap }; };
    for (const size of [fit(34, 16, across / down), fit(28, 14, across / down), fit(TOUCH_TOGGLE.width, TOUCH_TOGGLE.height, 1)]) {
      expect(size.share).toBeGreaterThanOrEqual(0.4);
      expect(size.share).toBeLessThanOrEqual(0.55);
      expect(size.travel).toBeGreaterThanOrEqual(size.cap * 0.75);
    }
    // The stretched track this replaces: 52 x 44 with a square thumb.
    expect(fit(52, 44, 1).travel).toBeLessThan(fit(52, 44, 1).cap * 0.75);
  });
});

describe('one slide switch for the silver themes', () => {
  for (const light of LIGHTS) {
    it(`${light}: off and on differ by the cap's place and by a lamp, not by colour alone`, () => {
      const css = sheet(light);
      const off = rule(css, `${ROOT} .toggle-switch`);
      const on = rule(css, `${ROOT} .toggle-on`);
      // Off: an unlit lamp in the open right end. On: a lit lamp, white hot in the middle, in the open left end.
      expect(off).toContain(`background-image:radial-gradient(circle closest-side at ${SLIDE_LAMP_OFF_AT}% 50%,#6a2436 0,`);
      expect(on).toContain(`background-image:radial-gradient(circle closest-side at ${SLIDE_LAMP_ON_AT}% 50%,#fff 0,`);
      expect(on).toMatch(/box-shadow:[^;]*0 0 6px 1px rgba\(244,85,79,\.55\)!important/);
      // The native checkbox is the same switch: same lamps, the cap parked left, then right.
      const check = `${ROOT} input[type=checkbox]:not(.sr-only,.opacity-0)`;
      expect(rule(css, check)).toContain(`at ${SLIDE_LAMP_OFF_AT}% 50%,#6a2436 0,`);
      expect(rule(css, check)).toContain(`background-position:4px center,1px center,1px center,0 0!important`);
      expect(rule(css, `${check}:checked`)).toContain(`at ${SLIDE_LAMP_ON_AT}% 50%,#fff 0,`);
      expect(rule(css, `${check}:checked`)).toContain('background-position:calc(100% - 4px) center,calc(100% - 1px) center,calc(100% - 1px) center,0 0!important');
      expect(rule(css, check)).toContain(`${SLIDE_CAP_SHARE}% calc(100% - 2px)`);
      expect(rule(css, `${ROOT} .instrument-touch input[type=checkbox]:not(.sr-only,.opacity-0)`)).toContain(`width:${TOUCH_TOGGLE.width}px!important;height:${TOUCH_TOGGLE.height}px!important;margin-block:8px`);
      // A disabled switch still shows its lamp.
      expect(rule(css, `${check}:checked:disabled`)).toContain(`at ${SLIDE_LAMP_ON_AT}% 50%,#fff 0,`);
    });

    it(`${light}: the cap is ridged and stands out from its slot`, () => {
      const css = sheet(light);
      const cap = rule(css, `${ROOT} .toggle-switch>.toggle-thumb`);
      expect(cap).toContain('background-image:repeating-linear-gradient(90deg,');
      const face = /background-color:(#[0-9a-f]{6})!important/.exec(cap)?.[1] ?? '';
      const slot = /background-color:(#[0-9a-f]{3,6})!important/.exec(rule(css, `${ROOT} .toggle-switch`))?.[1] ?? '';
      // Night before: #202025 on #000, 1.28:1, a dark key in a black hole.
      expect(contrastRatio(face, slot.length === 4 ? `#${[...slot.slice(1)].map((c) => c + c).join('')}` : slot), `${face} on ${slot}`).toBeGreaterThanOrEqual(1.8);
      // The three-way switch has the same cap, and its legends are print, not keys.
      expect(rule(css, `${ROOT} .switch3way-indicator`)).toContain(`background-color:${face}!important;background-image:repeating-linear-gradient(90deg,`);
      expect(css).toContain('.toggle-switch,.switch3way-option,[data-ui=select]');
    });

    it(`${light}: a key that is on shows its lit lamp`, () => {
      const css = sheet(light);
      // Inside an :is() list `:active:not(:disabled)` raised the sinking rule's weight over the lamp rule.
      expect(css).not.toContain(',:active:not(:disabled)){');
      const lamp = css.split('\n').find((line) => line.startsWith(`:is(${ROOT} [data-ui=button]`) && line.includes('{background-image:radial-gradient(circle at calc(100% - 4px) 4px,#fff 0,')) ?? '';
      expect(lamp).toContain(':is([aria-pressed=true],[aria-checked=true],.btn-on,.btn-selected)');
    });
  }
});

describe('Switch3Way', () => {
  it('puts the indicator under the chosen third of the track', () => {
    for (const [value, left] of [['a', '0%'], ['b', '33.3'], ['c', '66.6']] as const) {
      const { container } = render(<Switch3Way label="Range" value={value} options={['a', 'b', 'c']} onChange={() => undefined} />);
      expect((container.querySelector('.switch3way-indicator') as HTMLElement).style.left.startsWith(left), `${value}: ${(container.querySelector('.switch3way-indicator') as HTMLElement).style.left}`).toBe(true);
      cleanup();
    }
  });
});
