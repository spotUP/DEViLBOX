/**
 * The two views of the firmware-free DX7 hold every row of its table, and what they turn lands in instrument.retroDx7.
 * Inventory: thoughts/shared/research/retrodx7-parameter-audit-2026-12-29.md
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { PackageConfig } from '@engine/registry/SynthDescriptor';
import { retroDx7Package } from '..';
import { RetroDX7Controls } from '../Controls';
import { RetroDX7Panel } from '../Panel';
import { PARAMS, at, dx7Values, nameToState, paramsToVoice, stateToName, voiceToParams } from '../machine';
import { ROWS } from '../panelLayout';
import { DX7_PRESETS } from '../presets';
import { readDx7Sysex } from '../sysex';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the front panel', () => {
  const open = () => {
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'RetroDX7' } as InstrumentConfig] });
    const view = render(<RetroDX7Panel instrumentId={1} />);
    const stored = (key: string) => useInstrumentStore.getState().instruments[0].retroDx7?.params[at(key)];
    return { ...view, stored };
  };

  it('has one control for every row, by its full name', () => {
    const { container } = open();
    const names = [...container.querySelectorAll('[role="slider"], [role="button"]')].map((e) => e.getAttribute('aria-label'));
    expect([...names].sort()).toEqual(PARAMS.map((p) => p.name).sort());
    expect(ROWS.flat().flatMap((b) => b.lines.flat()).length).toBe(PARAMS.length);
  });

  it('writes a knob, a rocker and a lamp, and shows the voice name', async () => {
    const { container, getByRole, stored } = open();
    fireEvent.keyDown(getByRole('slider', { name: 'Feedback' }), { key: 'ArrowUp' });
    fireEvent.click(getByRole('button', { name: 'Operator 3 On' }));
    fireEvent.click(container.querySelector('[data-choice="op2_left_curve:3"]') as Element);
    await waitFor(() => { expect(stored('op2_left_curve')).toBe(3); });
    expect([stored('feedback'), stored('op3_on')]).toEqual([1, 0]);
    expect(container.querySelector('[data-voice-name]')?.textContent).toBe('INIT VOICE');
    fireEvent.click(getByRole('button', { name: 'Operator 2 Left Curve' })); // past the last lamp comes the first
    await waitFor(() => { expect(stored('op2_left_curve')).toBe(0); });
  });
});

describe('the editor', () => {
  it('names every row, plots eight sections, draws the algorithm and writes the whole config', () => {
    const changes: PackageConfig[] = [];
    const { container, getAllByText, getByLabelText } = render(<RetroDX7Controls config={{}} onChange={(c) => changes.push(c)} />);
    for (const p of PARAMS) expect(getAllByText(p.name).length, p.key).toBeGreaterThan(0);
    expect(container.querySelectorAll('[data-retrodx7-plot]').length).toBe(8);
    expect(container.textContent).toContain('GPL-3.0');
    fireEvent.click(getByLabelText('Glissando'));
    expect(changes.at(-1)?.params.length).toBe(PARAMS.length);
    expect(changes.at(-1)?.params[at('glissando')]).toBe(1);
  });

  it('renames the voice', () => {
    const changes: PackageConfig[] = [];
    const { getByLabelText } = render(<RetroDX7Controls config={{}} onChange={(c) => changes.push(c)} />);
    const field = getByLabelText('Voice Name');
    fireEvent.change(field, { target: { value: 'My Bell' } });
    fireEvent.blur(field);
    expect(stateToName(changes.at(-1)?.state)).toBe('My Bell');
  });

  it('says so when a file holds no voice', async () => {
    const { getByLabelText, findByRole } = render(<RetroDX7Controls config={{}} onChange={() => undefined} />);
    fireEvent.change(getByLabelText('SysEx file'), { target: { files: [new File([new Uint8Array([1, 2, 3])], 'other.syx')] } });
    expect((await findByRole('alert')).textContent).toContain('other.syx');
  });
});

describe('voices', () => {
  it('go to the 155 bytes of the unit and back, name included', () => {
    const params = dx7Values();
    params[at('op3_detune')] = -7; params[at('algorithm')] = 32; params[at('transpose')] = 24; params[at('op6_output')] = 77;
    const vced = paramsToVoice(params, nameToState('Round Trip'));
    expect([vced[(6 - 3) * 21 + 20], vced[134], vced[144], vced[16]]).toEqual([0, 31, 48, 77]);
    const back = voiceToParams(vced);
    for (const [i, p] of PARAMS.entries()) if (p.at !== undefined) expect(back[i], p.key).toBe(params[i]);
    expect(String.fromCharCode(...vced.subarray(145))).toBe('Round Trip');
  });

  it('are read from a single-voice message', () => {
    const vced = paramsToVoice(dx7Values(), nameToState('ONE'));
    const message = new Uint8Array([0xf0, 0x43, 0, 0, 1, 0x1b, ...vced, 0, 0xf7]);
    const [voice] = readDx7Sysex(message);
    expect(voice.name).toBe('ONE');
    expect(voice.params[at('op1_output')]).toBe(99);
    expect(voice.params[at('volume')]).toBeNull();
  });
});

it('a preset changes the voice and its name and leaves the functions, the wheels and the volume as they are', () => {
  const now = dx7Values();
  now[at('volume')] = 90; now[at('bend_range')] = 12; now[at('algorithm')] = 7; now[at('op2_on')] = 0;
  const preset = DX7_PRESETS[1];
  const merged = retroDx7Package.mergeConfig?.({ params: now, state: nameToState('Before') }, preset.config) as PackageConfig;
  expect([merged.params[at('volume')], merged.params[at('bend_range')], merged.params[at('op2_on')]]).toEqual([90, 12, 1]);
  expect(merged.params[at('algorithm')]).toBe(preset.config.params[at('algorithm')]);
  expect(stateToName(merged.state)).toBe(preset.name.slice(0, 10).trimEnd());
});
