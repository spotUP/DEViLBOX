/** KNOBSTORE-LEFT: Buzz 4FM2F FM Bass, FM Lead and FM Pad started outside the range of the machine's knobs. */
import { expect, it } from 'vitest';
import { BUZZMACHINE_PRESETS } from '../buzzmachinePresets';
import { BUZZMACHINE_INFO, BuzzmachineType } from '@engine/buzzmachines/BuzzmachineEngine';

it('every Buzz machine preset value lies inside the range of its knob', () => {
  const outside = Object.entries(BUZZMACHINE_PRESETS).flatMap(([type, presets]) =>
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
