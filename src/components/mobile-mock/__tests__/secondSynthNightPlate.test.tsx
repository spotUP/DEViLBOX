/** NIGHT-SECOND-SYNTH-BROKEN: under the night light the Elements plate is the drawn 303 hardware, not flat discs. */
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ResponsiveProvider } from '@/contexts/ResponsiveContext';
import { FaceplateMock } from '../HardwareMocks';

const count = (html: string, part: string): number => html.split(part).length - 1;

describe('Elements plate at night', () => {
  for (const light of ['', '&light=pad']) {
    it(`draws every knob as a 303 knob with its value, and every key with a state (look=night${light})`, () => {
      window.history.replaceState(null, '', `?mobile-mock=faceplate&look=night${light}`);
      const html = renderToStaticMarkup(<ResponsiveProvider><FaceplateMock /></ResponsiveProvider>);
      expect(html).toContain('class="hwl ');
      expect(html).toContain('db303s');
      const knobs = count(html, 'role="slider"');
      expect(knobs).toBeGreaterThanOrEqual(8);
      // Each knob: printed label, drawn art, value readout. The theme knob (DemoKnob) has no `knob-label` print.
      expect(count(html, 'class="knob-label')).toBe(knobs);
      const keys = html.match(/role="switch"[^>]*>/g) ?? [];
      expect(keys.length).toBeGreaterThanOrEqual(2);
      for (const key of keys) expect(key).toMatch(/aria-checked="(true|false)"/);
      for (const title of ['Exciter', 'Resonator', 'Patch']) expect(html).toContain(title);
    });
  }
});
