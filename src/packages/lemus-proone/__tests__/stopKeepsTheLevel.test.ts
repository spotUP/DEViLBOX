/**
 * Stop fades the output of every native synth and puts it back at the level instrumentOutputLevel remembers. The
 * Pro-One's own factory set its gain without telling it, so after the first Stop it came back at 0 dB, not at -10.3 dB.
 * A package is created through the registry, which applies the level and remembers it.
 */
import { beforeAll, expect, it, vi } from 'vitest';
import { installRealWebAudio, realDelay } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@typedefs/instrument';

beforeAll(async () => {
  installRealWebAudio();
  // The engine files never arrive: the output is there without them
  const g = globalThis as unknown as { fetch: unknown; AudioWorklet: { prototype: { addModule: unknown } } };
  g.fetch = g.AudioWorklet.prototype.addModule = () => new Promise(() => {});
  for (const level of ['log', 'warn', 'info', 'debug'] as const) vi.spyOn(console, level).mockImplementation(() => {});
}, 240_000);

it('plays at the same level after a Stop', async () => {
  const { getToneEngine } = await import('@/engine/ToneEngine');
  const engine = getToneEngine();
  const config = { id: 7, name: 'Bass', type: 'synth', synthType: 'LemusProOne', effects: [], volume: -12, pan: 0 } as unknown as InstrumentConfig;
  const db = () => 20 * Math.log10((engine.getInstrument(7, config, 0) as unknown as { output: GainNode }).output.gain.value);
  expect(db()).toBeCloseTo(-10.3, 1);
  engine.releaseAll();
  await realDelay(200);
  expect(db()).toBeCloseTo(-10.3, 1);
}, 240_000);
