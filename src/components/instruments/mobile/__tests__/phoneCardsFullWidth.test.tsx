/**
 * Phone, upright, 30 December 2026 (fault F22 of the phone tour): the text field of SAM was a 90 px column that
 * showed "I am aw". Eight editors (SAM, V2 Speech, Melodica, Tonewheel Organ, FluidSynth, Sfizz, setBfree, the VST
 * bridge) lay their cards in a grid of four columns; on a phone each card got a quarter of 390 px.
 * happy-dom has no layout, so the rule of src/index.css is matched against real elements.
 */
import { cleanup, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

const css = readFileSync('src/index.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const oneColumn = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter(([, , body]) => /grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/.test(body))
  .map((m) => m[1].trim())
  .filter((selector) => selector.includes('instrument-touch'));

const flow = (rootClass: string, flowClass: string) => {
  const { container } = render(<div className={rootClass}><div data-testid="flow" className={flowClass} /></div>);
  return container.querySelector('[data-testid="flow"]')!;
};
const hit = (el: Element) => oneColumn.some((selector) => el.matches(selector));

describe('the cards of an instrument editor on a phone', () => {
  it('stand one under the other at full width where the editor asks for four columns', () => {
    expect(oneColumn.length).toBeGreaterThan(0);
    expect(hit(flow('instrument-touch', 'synth-controls-flow grid grid-cols-4 gap-2'))).toBe(true);
  });

  it('a tablet keeps its two columns and a desktop its own layout', () => {
    expect(hit(flow('instrument-touch instrument-touch-columns', 'synth-controls-flow grid grid-cols-4'))).toBe(false);
    expect(hit(flow('', 'synth-controls-flow grid grid-cols-4'))).toBe(false);
  });

  it('the eight editors still carry the classes the rule reads', () => {
    for (const name of ['SAMControls', 'V2SpeechControls', 'MelodicaControls', 'TonewheelOrganControls', 'FluidSynthControls', 'SfizzControls', 'SetBfreeControls', 'VSTBridgePanel']) {
      expect(readFileSync(`src/components/instruments/controls/${name}.tsx`, 'utf8'), name).toMatch(/synth-controls-flow grid grid-cols-4/);
    }
  });

  it('the three switches of the SAM text card wrap under its title instead of leaving the card', () => {
    const sam = readFileSync('src/components/instruments/controls/SAMControls.tsx', 'utf8');
    const head = sam.slice(sam.indexOf('{/* Speech Text Section */}'), sam.indexOf('placeholder="COMMODORE SIXTY FOUR"'));
    expect(head).toMatch(/className="flex flex-wrap items-center justify-between/);
    expect(head).toMatch(/className="flex flex-wrap items-center gap-x-3/);
  });
});
