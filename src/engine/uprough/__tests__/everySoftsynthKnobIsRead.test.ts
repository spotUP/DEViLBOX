/**
 * Every knob of the Up Rough 808 and of the insert effects changes the render, with the switch it belongs to on. The
 * dead-controls sweep listed 25 of them as unread because it turned them with that switch off.
 */
import { expect, it } from 'vitest';
import { getSoftsynthVoice } from '../voiceRegistry';
import { SOFTSYNTH_RATE, voiceDefaults } from '../softsynthVoice';

it('every knob changes the render while its switch is on', () => {
  const voice = getSoftsynthVoice('bass808')!;
  // Each effect alone, so that a late one cannot hide an early one.
  const switches = ['', 'parallel', ...voice.params.filter((p) => p.type === 'toggle' && p.key.startsWith('fx_')).map((p) => p.key)];
  const render = (params: Record<string, number>, seed = 1) =>
    voice.render(params, { midi: 40, durSec: 0.2, velocity: 1 }, SOFTSYNTH_RATE, seed);
  const unread = voice.params.filter(({ key, type, min = 0, max = 1, default: def, options }) => {
    if (type === 'toggle') return false;
    const owner = switches.filter((s) => s && key.startsWith(`${s}_`))[0] ?? '';
    const base = { ...voiceDefaults(voice), sub_wet: 1, ...(owner && { [owner]: 1 }) };
    const places = options ? options.map((o) => o.value) : [min, max, (min + max) / 2];
    // Some knobs belong to one kind of the effect.
    const kinds = voice.params.find((p) => p.key === `${owner}_kind`)?.options?.map((o) => ({ [`${owner}_kind`]: o.value })) ?? [{}];
    return !kinds.some((kind) => {
      const plain = render({ ...base, ...kind });
      return places.some((value) => value !== def && render({ ...base, ...kind, [key]: value }).some((v, i) => v !== plain[i]));
    });
  });
  expect(unread.map((p) => p.key)).toEqual([]);
  const free = { ...voiceDefaults(voice), phase_mode: 1 };
  expect(render(free, 2)).not.toEqual(render(free, 1)); // Seed
}, 60000);
