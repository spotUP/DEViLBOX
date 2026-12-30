/** Sing and One Syllable a Note of DECtalk: on both editors, on the panel, on a controller page with a route, and in every preset. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { InstrumentConfig } from '@typedefs/instrument';

const applied: Array<Record<string, unknown>> = [];
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ instruments: new Map(), updateComplexSynthParameters: (_id: number, c: Record<string, unknown>) => { applied.push(c); } }, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined),
  }),
}));

import { DECtalkUI } from '@components/drumpad/synth-controls/DECtalkUI';
import { DECTALK_PRESETS } from '@/constants/dectalkPresets';
import { getInstrumentLayout } from '@/constants/synthLayouts';
import { DEFAULT_DECTALK, type DECtalkConfig } from '@/engine/dectalk/DECtalkSynth';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { getNKSParametersForSynth } from '@/midi/performance/synthParameterMaps';
import { useInstrumentStore } from '@/stores';
import { DECtalkControls } from '../DECtalkControls';

let frames: FrameRequestCallback[] = [];
beforeEach(() => { frames = []; vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const SWITCHES = ['singMode', 'syllableMode', 'vowelLoopSingle'] as const;
const saved: DECtalkConfig = { text: 'DAI-SY', voice: 2, rate: 120, pitch: 0.42, volume: 0.6 };
const instrument = (dectalk: DECtalkConfig) => ({ id: 1, name: 'x', type: 'synth', synthType: 'DECtalk', volume: -12, pan: 0, effects: [], dectalk }) as unknown as InstrumentConfig;

it('a song saved before speaks, and a new instrument sings syllables once Sing is on', () => {
  expect(DEFAULT_DECTALK).toMatchObject({ singMode: false, syllableMode: true, vowelSequence: [], vowelLoopSingle: true });
  for (const preset of DECTALK_PRESETS) expect(preset.dectalk, preset.name).toMatchObject({ singMode: false, syllableMode: true });
});

it.each([
  ['Sing', { singMode: true }], ['One Syllable a Note', { syllableMode: false }],
])('the editor switches %s and leaves the rest', (label, change) => {
  const onChange = vi.fn();
  const editor = render(<DECtalkControls config={{ ...saved, singMode: false, syllableMode: true }} onChange={onChange} />);
  fireEvent.click(editor.getByRole('button', { name: label }));
  expect(onChange.mock.calls.at(-1)![0]).toEqual({ ...saved, singMode: false, syllableMode: true, ...change });
});

it('the vowel editor is there with Sing on only', () => {
  const editor = render(<DECtalkControls config={{ ...saved, singMode: false }} onChange={() => {}} />);
  expect(editor.queryByText('Vowel Sequence')).toBeNull();
  editor.rerender(<DECtalkControls config={{ ...saved, singMode: true }} onChange={() => {}} />);
  expect(editor.getByText('Vowel Sequence')).toBeTruthy();
});

it.each([[false, 'Pitch', 'Voice Size'], [true, 'Voice Size', 'Pitch']])('Sing %s: the pitch knob is labelled %s everywhere', (singMode, shown, hidden) => {
  const editor = render(<DECtalkControls config={{ ...saved, singMode }} onChange={() => {}} />);
  expect(editor.getByText(shown)).toBeTruthy();
  expect(editor.queryByText(hidden)).toBeNull();
  editor.unmount();
  const pad = render(<DECtalkUI config={instrument({ ...saved, singMode })} onChange={() => {}} />);
  expect(pad.getByText(shown)).toBeTruthy();
  expect(pad.queryByText(hidden)).toBeNull();
  const knob = getInstrumentLayout(instrument({ ...saved, singMode }))!.sections!.flatMap((s) => s.controls).find((c) => c.key === 'pitch');
  expect(knob?.label).toBe(shown.toUpperCase());
});

it('the drum pad editor has both switches', () => {
  const onChange = vi.fn();
  const pad = render(<DECtalkUI config={instrument(saved)} onChange={onChange} />);
  fireEvent.click(pad.getByRole('button', { name: 'Sing Mode' }));
  expect(onChange.mock.calls.at(-1)![0]).toEqual({ dectalk: { ...saved, singMode: true } });
  fireEvent.click(pad.getByRole('button', { name: 'One Syllable a Note' }));
  expect(onChange.mock.calls.at(-1)![0]).toEqual({ dectalk: { ...saved, syllableMode: false } });
});

it.each(SWITCHES)('%s is on the panel and the controller page, and a controller switches it in the song and the synth', (key) => {
  expect(getInstrumentLayout(instrument(saved))!.sections!.flatMap((s) => s.controls).map((c) => c.key)).toContain(key);
  expect(getNKSParametersForSynth('DECtalk').map((p) => p.id)).toContain(`dectalk.${key}`);
  for (const [turn, value] of [[0, false], [1, true]] as const) {
    applied.length = 0;
    useInstrumentStore.setState({ instruments: [instrument({ ...saved, [key]: !value })], currentInstrumentId: 1 });
    routeParameterToEngine(`dectalk.${key}`, turn, 1);
    const run = frames; frames = []; run.forEach((f) => f(0));
    expect(useInstrumentStore.getState().instruments[0].dectalk).toEqual({ ...saved, [key]: value });
    expect(applied.at(-1)).toMatchObject({ [key]: value });
  }
});
