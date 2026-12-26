/**
 * Sections of the Furnace editor that no chip ever read (measured with the dead-control probe): the PSG section of the
 * VIC and the FDS, the wave sections of the VERA, the FDS Compat Mode, and macro types the chip core ignores. And
 * sections the chip has but the editor did not offer: the waves of the FDS and the Namco, the Game Boy sequence.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FurnaceEditor } from '../FurnaceEditor';
import { buildInstrumentConfig, useInstrumentStore } from '@stores/useInstrumentStore';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import { DEFAULT_FURNACE, type FurnaceConfig, type SynthType } from '@typedefs/instrument';

vi.mock('@engine/ToneEngine', async (original) => ({
  ...(await original<object>()),
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function show(synthType: SynthType, change: Partial<FurnaceConfig> = {}): Array<Partial<FurnaceConfig>> {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, { get: () => () => {}, set: () => true }) as never);
  useInstrumentStore.setState({ instruments: [buildInstrumentConfig(7, { synthType, furnace: { ...(getDefaultFurnaceConfig(synthType) ?? DEFAULT_FURNACE), ...change } })] });
  const updates: Array<Partial<FurnaceConfig>> = [];
  render(<FurnaceEditor config={useInstrumentStore.getState().instruments[0].furnace!} instrumentId={7} onChange={(u) => { updates.push(u); }} />);
  return updates;
}
const count = (label: string | RegExp) => screen.queryAllByText(label).length;

describe('the Furnace editor', () => {
  it.each<SynthType>(['FurnaceVIC', 'FurnaceFDS', 'FurnaceVERA'])('shows no PSG section on %s, whose chip has none', (synthType) => {
    show(synthType);
    expect(count('Pulse Control')).toBe(0);
    expect(count('Compat Mode')).toBe(0);
  });

  it('shows waves on the chips that play them only', () => {
    const waveSections = (synthType: SynthType) => { show(synthType); const n = count(/wave ?synth|waveform studio|wavetable/i); cleanup(); return n; };
    expect(waveSections('FurnaceFDS')).toBeGreaterThan(0);
    expect(waveSections('FurnaceNAMCO')).toBeGreaterThan(0);
    expect(waveSections('FurnaceVERA')).toBe(0);
  });

  it.each<[SynthType, string[], string[]]>([
    ['FurnaceVIC', ['Volume', 'On and Off', 'Pitch'], ['Algorithm', 'Feedback', 'Pan Left']],
    ['FurnaceC64', ['Filter Cutoff', 'Filter Resonance', 'Pulse Width'], ['Feedback', 'Pan Left']],
    ['FurnaceVERA', ['Pulse Width', 'Waveform'], ['Algorithm', 'Phase Reset']],
    ['FurnaceMSM5232', ["Group Feet (1 16', 2 8', 4 4', 8 2', 16 sustain)", 'Group Attack', 'Group Decay', 'Noise'], ['Pitch', 'Algorithm', 'Pan Left']],
    ['FurnaceSID3', ['Volume', 'Pulse Width', 'Wave Mix Mode'], ['FM LFO Speed 2', 'AM LFO Speed 2']],
  ])('offers on %s the macros its chip reads', (synthType, present, absent) => {
    show(synthType, { macros: [] });
    fireEvent.click(screen.getByRole('button', { name: /Add Macro/ }));
    const names = screen.getAllByRole('button').map((b) => b.textContent?.trim());
    expect(present.filter((n) => !names.includes(n))).toEqual([]);
    expect(absent.filter((n) => names.includes(n))).toEqual([]);
  });

  it('adds the noise arpeggio of the SID3 to the operator slot its chip reads', () => {
    const updates = show('FurnaceSID3');
    fireEvent.click(screen.getByRole('button', { name: /Add Macro/ }));
    fireEvent.click(screen.getByRole('button', { name: /Noise Arpeggio/ }));
    expect(updates.at(-1)?.macros).toEqual([]);
    expect(updates.at(-1)?.opMacroArrays?.[3]).toMatchObject([{ code: 0 }]);
  });

  it('has no One-Shot in the wave synth, which Furnace stores and never reads', () => {
    show('FurnaceN163', { ws: { enabled: true, wave1: 0, wave2: 0, rateDivider: 1, effect: 0, oneShot: false, global: false, speed: 0, param1: 0, param2: 0, param3: 0, param4: 0 } });
    expect(count('Global')).toBeGreaterThan(0);
    expect(count('One-Shot')).toBe(0);
  });

  it('shows the N163 channel places the chip uses when the instrument has none', () => {
    const updates = show('FurnaceN163', { n163: { wave: 0, wavePos: 0, waveLen: 32, waveMode: 0, perChPos: true } });
    expect(screen.getByTitle<HTMLInputElement>('Position CH2').value).toBe('32');
    fireEvent.change(screen.getByTitle('Length CH2'), { target: { value: '16' } });
    expect(updates.at(-1)?.n163?.chLen).toEqual([32, 16, 32, 32, 32, 32, 32, 32]);
  });

  it('offers the hardware sequence of the Game Boy on an instrument without one', () => {
    show('FurnaceGB');
    expect(count('Hardware Sequence Commands')).toBe(1);
  });

  it('leaves the length of a Game Boy note alone when another control is moved', () => {
    const updates = show('FurnaceGB', { gb: undefined });
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Envelope Speed' }), { key: 'End' });
    expect(updates.at(-1)?.gb).toMatchObject({ soundLen: 64, alwaysInit: false });
  });
});
