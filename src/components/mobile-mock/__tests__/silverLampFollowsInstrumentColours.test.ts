/**
 * HARDWARE-COLOURED-LIGHT, owner decisions 2026-12-20: the panel lamp is neutral while instrument colouring is off,
 * and it follows the chosen palette. The lamp reads the table the pattern grid and the instrument list read.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { instrumentColorTable } from '@hooks/useInstrumentCategoryColor';
import type { InstrumentConfig } from '@typedefs/instrument';
import { instrumentLamp, silverTheme } from '../silverAppLook';

const select = () => useInstrumentStore.setState({ instruments: [{ id: 3, name: 'Acid bass', synthType: 'TB303' } as InstrumentConfig], currentInstrumentId: 3 });
afterEach(() => {
  useInstrumentStore.setState({ instruments: [], currentInstrumentId: 0 });
  useSettingsStore.setState({ instrumentColors: false, instrumentColorMode: 'category' });
});

describe('the lamp of the instrument-colour night', () => {
  it('is neutral while Instrument Colors is off', () => {
    select();
    useSettingsStore.setState({ instrumentColors: false });
    expect(instrumentLamp()).toBeNull();
  });

  it('is the colour the pattern grid gives the selected instrument, in the chosen palette', () => {
    select();
    const seen = new Set<string>();
    for (const mode of ['category', 'c64'] as const) {
      useSettingsStore.setState({ instrumentColors: true, instrumentColorMode: mode });
      const lamp = instrumentLamp();
      expect(lamp, mode).toBe(instrumentColorTable(silverTheme('night'))?.[3][0]);
      expect(lamp, mode).toMatch(/^#/);
      seen.add(lamp ?? '');
    }
    expect(seen.size, 'the palette changes the lamp').toBe(2);
  });

  it('is neutral with no instrument selected', () => {
    useSettingsStore.setState({ instrumentColors: true });
    expect(instrumentLamp()).toBeNull();
  });
});
