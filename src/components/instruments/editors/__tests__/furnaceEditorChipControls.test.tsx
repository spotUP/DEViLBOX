/**
 * The Furnace editor shows the controls of the chip that plays the instrument, named for what they do there:
 * a loaded .fui took the control set of another chip, OPZ kept "Multiplier" and "Fine Tune" for a fixed frequency,
 * and the half-sine waves of the OPLL sat under "Pitch Sensitivity" and "Amplitude Sensitivity".
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { FurnaceEditor } from '../FurnaceEditor';
import { buildInstrumentConfig, useInstrumentStore } from '@stores/useInstrumentStore';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import type { FurnaceConfig, SynthType } from '@typedefs/instrument';

vi.mock('@engine/ToneEngine', async (original) => ({
  ...(await original<object>()),
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** The editor on instrument 7; returns the updates it hands out. */
function show(synthType: SynthType, change: Partial<FurnaceConfig> = {}, fui?: string): Array<Partial<FurnaceConfig>> {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, { get: () => () => {}, set: () => true }) as never);
  const furnace = { ...getDefaultFurnaceConfig(synthType)!, ...change };
  useInstrumentStore.setState({ instruments: [buildInstrumentConfig(7, { synthType, furnace })] });
  if (fui) useInstrumentStore.getState().loadFurnaceInstrument(new Uint8Array(readFileSync(`public/data/instruments/furnace/${fui}`)).buffer, 7);
  const updates: Array<Partial<FurnaceConfig>> = [];
  render(<FurnaceEditor config={useInstrumentStore.getState().instruments[0].furnace!} instrumentId={7} onChange={(u) => { updates.push(u); }} />);
  return updates;
}
const count = (label: string) => screen.queryAllByText(label).length;

describe('a loaded .fui', () => {
  it.each<[SynthType, string, string, string[], string[]]>([
    ['FurnaceOPN', 'OPN', 'Sega Genesis (YM2612)', ['SSG Envelope', 'Detune'], ['Coarse Detune']],
    ['FurnaceOPM', 'OPM/Picked_Bass.fui', 'Arcade / X68000 (YM2151)', ['Coarse Detune'], ['SSG Envelope']],
    ['FurnaceOPL', 'OPL/DX7 Electric Piano.fui', 'AdLib / Sound Blaster (OPL3)', ['Key Scale Level', 'Waveform'], ['Detune', 'Enabled']],
    ['FurnaceOPLL', 'OPLL/Soft_Flute.fui', 'MSX / Sega (OPLL)', ['Key Scale Level', 'Operator 1 Half Sine'], ['Detune', 'Waveform']],
    ['FurnaceOPZ', 'OPZ/pickbass.fui', 'Yamaha TX81Z (OPZ)', ['Fixed Frequency', 'Envelope Shift'], ['SSG Envelope']],
    ['FurnaceGB', 'GB/GB_Lead.fui', 'Nintendo Game Boy (LR35902)', ['Envelope Speed'], ['Total Level']],
  ])('on %s keeps the controls of that chip', async (synthType, path, chip, present, absent) => {
    const { readdirSync } = await import('node:fs');
    const file = path.endsWith('.fui') ? path : `${path}/${readdirSync(`public/data/instruments/furnace/${path}`).filter((f) => f.endsWith('.fui'))[0]}`;
    show(synthType, {}, file);
    expect(count(chip)).toBe(1);
    expect(present.filter((label) => count(label) === 0)).toEqual([]);
    expect(absent.filter((label) => count(label) > 0)).toEqual([]);
  });
});

describe('an OPZ operator with a fixed frequency', () => {
  const operators = (egt: boolean) => getDefaultFurnaceConfig('FurnaceOPZ')!.operators.map((op) => ({ ...op, egt, mult: 5, dvb: 9 }));

  it('has a block and one frequency number, and no multiplier or fine tune', () => {
    const updates = show('FurnaceOPZ', { operators: operators(true) });
    expect(['Frequency Block', 'Frequency Number', 'Multiplier', 'Fine Tune', 'Detune'].map(count)).toEqual([4, 4, 0, 0, 0]);
    const knob = screen.getAllByRole('slider', { name: 'Frequency Number' })[0];
    expect(knob.getAttribute('aria-valuenow')).toBe('89'); // 5 * 16 + 9
    fireEvent.keyDown(knob, { key: 'End' });
    expect(updates.at(-1)?.operators?.[0]).toMatchObject({ mult: 15, dvb: 15 });
  });

  it('keeps the normal names without it', () => {
    show('FurnaceOPZ', { operators: operators(false) });
    expect(['Frequency Block', 'Frequency Number', 'Multiplier', 'Fine Tune', 'Detune'].map(count)).toEqual([0, 0, 4, 4, 4]);
  });
});

describe('the half-sine waves of the OPLL', () => {
  it('are one switch per operator', () => {
    const updates = show('FurnaceOPLL');
    expect(count('Pitch Sensitivity')).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Operator 1 Half Sine' }));
    fireEvent.click(screen.getByRole('button', { name: 'Operator 2 Half Sine' }));
    expect(updates).toMatchObject([{ ams: 1 }, { fms: 1 }]);
  });

  it('are off limits while a preset of the chip plays', () => {
    const updates = show('FurnaceOPLL', { opllPreset: 3 });
    fireEvent.click(screen.getByRole('button', { name: 'Operator 1 Half Sine' }));
    expect(updates).toEqual([]);
  });
});

describe('controls the chip does not have, or has and did not show', () => {
  it.each<SynthType>(['FurnaceOPL', 'FurnaceOPL4', 'FurnaceY8950'])('%s offers no sensitivity knobs', (synthType) => {
    show(synthType);
    expect(['Pitch Sensitivity', 'Amplitude Sensitivity'].map(count)).toEqual([0, 0]);
  });

  it('OPNA keeps its sensitivity knobs', () => {
    show('FurnaceOPNA');
    expect(['Pitch Sensitivity', 'Amplitude Sensitivity'].map(count)).toEqual([1, 1]);
  });

  it.each<SynthType>(['FurnaceC64', 'FurnaceSID6581', 'FurnaceSID8580'])('%s shows the SID envelope and pulse width', (synthType) => {
    show(synthType);
    expect(['ADSR Envelope', 'Pulse Width'].map(count)).toEqual([1, 1]);
  });
});
