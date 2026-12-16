/** OPENFW-HW-UI: Chordism and DUB-1 are in the hardware UI registry and their FM-1 panels render and edit the instrument. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import fs from 'fs';
import path from 'path';

vi.mock('@engine/ToneEngine', () => {
  const engine = { instruments: new Map() };
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
vi.mock('@/engine/chordism/chordismPresets', () => ({
  loadChordismWasmData: () => Promise.resolve({ params: [], presets: [{ name: 'Test Preset', values: [] }] }),
}));
// The browser loader fetches public/fm1dub; the test reads the same files from disk.
vi.mock('@/engine/fm1dub/fm1dubWasm', async (orig) => {
  const m = await orig<typeof import('@/engine/fm1dub/fm1dubWasm')>();
  const dir = path.resolve(__dirname, '../../../../../public/fm1dub');
  let cached: ReturnType<typeof m.readFm1DubWasmData> | null = null;
  return {
    ...m,
    loadFm1DubWasmData: () => (cached ??= m.readFm1DubWasmData(
      fs.readFileSync(path.join(dir, 'Fm1Dub.js'), 'utf8'), fs.readFileSync(path.join(dir, 'Fm1Dub.wasm')))),
  };
});
import { HardwareUIWrapper, hasHardwareUI, hardwareUIIsDefault } from '../HardwareUIWrapper';
import { CHORDISM_HW_PAGES } from '../ChordismHardwareUI';
import { FM1DUB_HW_PAGES } from '../Fm1DubHardwareUI';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { CHORDISM_PARAMS, DEFAULT_CHORDISM } from '@/engine/chordism/chordismParams';
import { DEFAULT_FM1DUB } from '@/engine/fm1dub/fm1dubParams';
import { loadFm1DubWasmData } from '@/engine/fm1dub/fm1dubWasm';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

afterEach(cleanup);

const mount = (synthType: SynthType, extra: Partial<InstrumentConfig>) => {
  useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType, ...extra } as InstrumentConfig] });
  return render(<HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={1} />);
};

describe('open-firmware hardware UIs', () => {
  it('registers both synths as hardware UI alternatives, knob panel first', () => {
    for (const type of ['Chordism', 'Fm1Dub'] as const) {
      expect(hasHardwareUI(type)).toBe(true);
      expect(hardwareUIIsDefault(type)).toBe(false);
    }
    expect(hardwareUIIsDefault('TB303')).toBe(true);
  });

  it('Chordism: every page knob is an engine parameter, and the page buttons change the screen', () => {
    const keys = new Set(CHORDISM_PARAMS.map(d => d.key));
    for (const [, name, knobs] of CHORDISM_HW_PAGES) {
      for (const key of knobs) if (key !== null) expect(keys.has(key), `${name}: ${key}`).toBe(true);
    }
    mount('Chordism', { chordism: DEFAULT_CHORDISM });
    expect(screen.getByTestId('fm1-screen').textContent).toContain('Chord');
    fireEvent.click(screen.getByRole('button', { name: 'FX' }));
    expect(screen.getByTestId('fm1-screen').textContent).toContain('Plate Reverb');
    fireEvent.click(screen.getByRole('button', { name: 'FX' }));
    expect(screen.getByTestId('fm1-screen').textContent).toContain('Shimmer');
  });

  it('DUB-1: page indexes name the engine parameters upstream puts on those knobs', async () => {
    const data = await loadFm1DubWasmData();
    for (const [, name, knobs] of FM1DUB_HW_PAGES) {
      for (const index of knobs) if (index !== null) expect(data.params[index], `${name}: ${index}`).toBeDefined();
    }
    const named = (page: string) => FM1DUB_HW_PAGES.find(p => p[1] === page)![2].map(i => (i === null ? null : data.params[i].name));
    expect(named('Dub')).toEqual(['Echo', 'Echo time', 'Feedback', 'Reverb']);
    expect(named('Kick')).toEqual(['Kick tune', 'Kick len', 'Punch', 'Rumble']);
    expect(named('Layers')).toEqual(['Chord', 'Pings', 'Bass', 'Drums']);
    expect(data.params[226].name).toBe('DJ filter');

    mount('Fm1Dub', { fm1dub: DEFAULT_FM1DUB });
    fireEvent.click(screen.getByRole('button', { name: 'FX' }));
    await waitFor(() => expect(screen.getByTestId('fm1-screen').textContent).toContain('Echo time'));
  });
});
