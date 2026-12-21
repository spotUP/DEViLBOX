import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { contrastRatio } from '@components/ui/controlColor';
import { lightRig } from '../hardwareLight';
import { SILVER_LIGHTS } from '../mobileMockFlag';
import { SILVER_BLOCKS, SILVER_COLOUR_LIGHT, SILVER_DISPLAY, SILVER_KEY_PRINT, SILVER_MOCK_SCREENS } from '../SilverComponentMocks';

describe('silver component mockups', () => {
  it('has the five gallery pages, each with its own id', () => {
    const ids = SILVER_MOCK_SCREENS.map((screen) => screen.id);
    expect(ids).toEqual(['silver-controls', 'silver-chrome', 'silver-tracker', 'silver-mixer-dj', 'silver-dialogs']);
  });

  for (const screen of SILVER_MOCK_SCREENS) {
    for (const light of SILVER_LIGHTS) {
      it(`${screen.id} renders in ${light}`, () => {
        window.history.replaceState(null, '', `?mobile-mock=${screen.id}&look=${light}`);
        const html = renderToStaticMarkup(<screen.Component />);
        expect(html).toContain(`data-silver-light="${light}"`);
        expect(html.split('data-family=').length - 1).toBeGreaterThanOrEqual(3);
        // The night rig wrapper is there only when the lamp is the light source.
        expect(html.includes('class="hwl ')).toBe(light !== 'day');
      });
    }
  }

  it('day print reads at 4.5:1 or more on the display window, the key and the blocks', () => {
    const { window: glass, windowShade, ...prints } = SILVER_DISPLAY.day;
    for (const [name, print] of Object.entries(prints)) for (const surface of [glass, windowShade]) expect(contrastRatio(print, surface), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    const { faceLight, faceDark, ...keyPrints } = SILVER_KEY_PRINT;
    for (const [name, print] of Object.entries(keyPrints)) for (const face of [faceLight, faceDark]) expect(contrastRatio(print, face), `${name} on key ${face}`).toBeGreaterThanOrEqual(4.5);
    const { print, ...blocks } = SILVER_BLOCKS;
    for (const [name, block] of Object.entries(blocks)) expect(contrastRatio(print, block), `print on ${name}`).toBeGreaterThanOrEqual(4.5);
  });

  it('night print reads at 4.5:1 or more on the dark window, neutral and coloured', () => {
    const { window: glass, glassTop, ...prints } = SILVER_DISPLAY.night;
    for (const color of [null, SILVER_COLOUR_LIGHT]) {
      const rig = lightRig(color);
      for (const [name, print] of Object.entries({ ...prints, ink: rig['--hwl-ink'], inkDim: rig['--hwl-ink-dim'], key: rig['--hwl-key'] })) for (const surface of [glass, glassTop]) expect(contrastRatio(print, surface), `${name} ${color} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      // Plate rows at night: ink on the darkest and lightest plate tone.
      for (const plate of ['#23232b', '#15151a', '#2c2c34']) expect(contrastRatio(rig['--hwl-ink'], plate), `ink on plate ${plate} ${color}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
