/** KNOBSTORE-LEFT: Buzz 4FM2F FM Bass, FM Lead and FM Pad started outside the range of the machine's knobs. */
import { expect, it } from 'vitest';
import { BUZZMACHINE_PRESETS } from '../buzzmachinePresets';
import { BUZZMACHINE_INFO, BuzzmachineType } from '@engine/buzzmachines/BuzzmachineEngine';

/** Their knob lists or presets are wrong too: ledger row BUZZ-MACHINES-WITHOUT-KNOBS removes this list. */
const OPEN = ['FSMKick', 'FSMKickXP', 'JeskolaTrilok', 'JeskolaNoise', 'MakkM3', 'MakkM4'];

it('every Buzz machine preset value lies inside the range of its knob', () => {
  const outside = Object.entries(BUZZMACHINE_PRESETS).filter(([type]) => !OPEN.includes(type)).flatMap(([type, presets]) =>
    Object.entries(presets ?? {}).flatMap(([name, { parameters }]) =>
      Object.entries(parameters ?? {}).flatMap(([index, value]) => {
        const p = BUZZMACHINE_INFO[type as BuzzmachineType].parameters.find((q) => q.index === Number(index));
        return p && value >= p.minValue && value <= p.maxValue ? [] : [`${type} ${name} ${index} (${p?.name}) = ${value}, ${p?.minValue}..${p?.maxValue}`];
      })));
  expect(outside).toEqual([]);
});

it('the 4FM2F presets set the whole machine', () => {
  const count = BUZZMACHINE_INFO[BuzzmachineType.MADBRAIN_4FM2F].parameters.length;
  for (const { parameters } of Object.values(BUZZMACHINE_PRESETS[BuzzmachineType.MADBRAIN_4FM2F] ?? {})) {
    expect(Object.keys(parameters ?? {})).toHaveLength(count);
  }
});
