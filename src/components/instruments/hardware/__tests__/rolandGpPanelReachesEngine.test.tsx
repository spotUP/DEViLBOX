// The Roland GP showed a knob grid for a chip that had no engine (ledger MISSING-CHIPS). Every control on its
// drawn panel must reach the engine. Inventory: thoughts/shared/research/rolandgp-parameter-audit-2026-12-25.md.
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { HardwareUIWrapper } from '../HardwareUIWrapper';
import { RolandGPSynth } from '@engine/rolandgp/RolandGPSynth';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { hasRoute } from '@/midi/performance/parameterRouter';
import { getNKSParametersForSynth } from '@/midi/performance/synthParameterMaps';

afterEach(cleanup);

type Message = { type: string; paramId: number; value: number };
const PARAMETERS = CHIP_SYNTH_DEFS.MAMERolandGP.parameters;
const idOf = (key: string) => PARAMETERS.findIndex((p) => p.key === key);

function panel() {
  const sent: Message[] = [];
  const touched = new Set<string>();
  const synth = Object.assign(Object.create(RolandGPSynth.prototype) as object, {
    _isReady: true, workletNode: { port: { postMessage: (m: Message) => { sent.push(m); } } },
  }) as unknown as RolandGPSynth;
  const view = render(
    <HardwareUIWrapper
      synthType="MAMERolandGP" parameters={{}} instrumentId={1}
      onParamChange={(key, value) => { touched.add(key); synth.setParam(key, value); }}
    />,
  );
  return { ...view, sent, touched, last: () => sent[sent.length - 1] };
}

describe('the drawn panel of the Roland GP', () => {
  it.each(PARAMETERS.filter((p) => p.type === 'knob').map((p) => [p.label, p] as const))('the %s knob sends its full range', (label, p) => {
    const { getByRole, last } = panel();
    const knob = getByRole('slider', { name: label });
    fireEvent.keyDown(knob, { key: 'End' });
    expect(last().value).toBe(p.max ?? 1);
    fireEvent.keyDown(knob, { key: 'Home' });
    expect(last().value).toBe(p.min ?? 0);
  });

  it.each(['bank'])('each choice of %s has a button', (key) => {
    const { getByRole, last } = panel();
    const p = PARAMETERS[idOf(key)];
    for (const option of p.options ?? []) {
      fireEvent.click(getByRole('button', { name: `${p.label}: ${option.label}` }));
      expect(last()).toMatchObject({ type: 'setParameter', value: option.value });
    }
  });

  it('shows every parameter of the chip, each with its own message and a MIDI route', () => {
    const { container, getAllByRole, touched, sent } = panel();
    expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
    for (const button of getAllByRole('button')) fireEvent.click(button);
    for (const knob of getAllByRole('slider')) fireEvent.keyDown(knob, { key: 'End' });
    const keys = PARAMETERS.map((p) => p.key).sort();
    expect(keys.length).toBe(45);
    expect([...touched].sort()).toEqual(keys);
    expect(new Set(sent.map((m) => m.paramId)).size).toBe(45);
    for (const key of keys) expect(hasRoute(`mamerolandgp.${key}`), key).toBe(true);
    expect(getNKSParametersForSynth('MAMERolandGP').map((p) => p.id).sort()).toEqual(keys.map((k) => `mamerolandgp.${k}`).sort());
  });
});
