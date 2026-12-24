// The Roland SA piano (MAMERSA) showed the D-50 front panel; of its knobs only Volume reached the chip
// (ledger MAMERSA-WRONG-FACEPLATE). Its own panel is a drawn MKS-20 rack unit, and every control on it must
// change what the engine receives. Inventory: thoughts/shared/research/mks20-parameter-audit-2026-12-24.md.
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { HardwareUIWrapper } from '../HardwareUIWrapper';
import { RdPianoSynth } from '@engine/rdpiano/RdPianoSynth';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { hasRoute } from '@/midi/performance/parameterRouter';
import { getNKSParametersForSynth } from '@/midi/performance/synthParameterMaps';

afterEach(cleanup);

type Message = { type: string; paramId?: number; value?: number; patchIndex?: number };

/** The panel on a real RdPianoSynth.setParam, with the worklet port recorded. */
function panel() {
  const sent: Message[] = [];
  const touched = new Set<string>();
  const synth = Object.assign(Object.create(RdPianoSynth.prototype) as object, {
    isInitialized: true, config: {}, loadedRomSets: new Set([0, 1, 2]),
    _worklet: { port: { postMessage: (m: Message) => { sent.push(m); } } },
  }) as unknown as RdPianoSynth;
  const view = render(
    <HardwareUIWrapper
      synthType="MAMERSA" parameters={{}} instrumentId={1}
      onParamChange={(key, value) => { touched.add(key); synth.setParam(key, value); }}
    />,
  );
  return { ...view, sent, touched, last: () => sent[sent.length - 1] };
}

// ParamId of juce-wasm/rdpiano/RdPianoSynth.cpp
const KNOBS: Array<[label: string, paramId: number, max: number]> = [
  ['Chorus Rate', 1, 14], ['Chorus Depth', 2, 14], ['Phaser Rate', 4, 1], ['Phaser Depth', 5, 1],
  ['Tremolo Rate', 7, 14], ['Tremolo Depth', 8, 14], ['Volume', 9, 1],
];
// [button, ParamId, value after one press from the default]
const SWITCHES: Array<[label: string, paramId: number, pressed: number]> = [['Chorus', 0, 0], ['Phaser', 3, 1], ['Tremolo', 6, 1]];

describe('MKS-20 panel of the Roland SA piano', () => {
  it('is one drawn front panel, not the D-50 one', () => {
    const { container } = panel();
    expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
    expect(container.querySelector('svg[aria-label="MKS-20 front panel"]')).toBeTruthy();
  });

  it('each of the 16 voice buttons selects its patch on the chip', () => {
    const { getByRole, last } = panel();
    const voices = CHIP_SYNTH_DEFS.MAMERSA.parameters.find((p) => p.key === 'preset')!.options!;
    expect(voices.length).toBe(16);
    for (const voice of voices) {
      fireEvent.click(getByRole('button', { name: voice.label }));
      expect(last()).toEqual({ type: 'selectPatch', patchIndex: voice.value });
    }
  });

  it.each(SWITCHES)('the %s button switches the effect on the chip', (label, paramId, pressed) => {
    const { getByRole, last } = panel();
    fireEvent.click(getByRole('button', { name: label }));
    expect(last()).toEqual({ type: 'parameter', paramId, value: pressed });
  });

  it.each(KNOBS)('the %s knob sends its full range to the chip', (label, paramId, max) => {
    const { getByRole, last } = panel();
    const knob = getByRole('slider', { name: label });
    fireEvent.keyDown(knob, { key: 'End' });
    expect(last()).toEqual({ type: 'parameter', paramId, value: max });
    fireEvent.keyDown(knob, { key: 'Home' });
    expect(last()).toEqual({ type: 'parameter', paramId, value: 0 });
  });

  it('shows every parameter of the chip, each with a MIDI route', () => {
    const { getByRole, getAllByRole, touched } = panel();
    for (const button of getAllByRole('button')) fireEvent.click(button);
    for (const [label] of KNOBS) fireEvent.keyDown(getByRole('slider', { name: label }), { key: 'End' });
    const keys = CHIP_SYNTH_DEFS.MAMERSA.parameters.map((p) => p.key).sort();
    expect([...touched].sort()).toEqual(keys);
    expect(getAllByRole('button').length + getAllByRole('slider').length).toBe(26);
    for (const key of keys) expect(hasRoute(`mamersa.${key}`), key).toBe(true);
    expect(getNKSParametersForSynth('MAMERSA').map((p) => p.id).sort()).toEqual(keys.map((k) => `mamersa.${k}`).sort());
  });
});
