/** A key on an instrument of an opened .v2m played the V2's default patch until a knob was turned. */
import { readFileSync } from 'node:fs';
import { beforeAll, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => context,
}));
import { context, installRig, now, render, rms } from './ronanRig';
import { V2Synth } from '../V2Synth';
import { importV2M } from '@/lib/import/V2MToPattern';
import type { V2Config } from '@/types/instrument';

const instruments = importV2M(new Uint8Array(readFileSync('public/data/songs/v2/gamma projection.v2m')).buffer).instruments;

/** What a key sounds like; `prepare` runs before the synth is up, `later` after it. */
async function key(config: V2Config | undefined, prepare?: (s: V2Synth) => void, later?: (s: V2Synth) => void): Promise<Float32Array> {
  const synth = new V2Synth(config);
  prepare?.(synth);
  await synth.ready();
  later?.(synth);
  synth.triggerAttack('C4', now());
  const x = await render(0.5);
  synth.dispose();
  return x;
}
const apart = (a: Float32Array, b: Float32Array): number => rms(a.map((v, i) => v - b[i])) / rms(b);

beforeAll(installRig);

it('the first key plays the settings of the instrument', async () => {
  const plain = await key(undefined);
  let checked = 0;
  for (const { v2 } of instruments) {
    const edited = await key(undefined, undefined, (s) => s.applyConfig(v2!));
    // Silent on this key, or with a noise or random start that never repeats: nothing to compare
    if (rms(edited) < 0.001 || apart(await key(undefined, undefined, (s) => s.applyConfig(v2!)), edited) > 0.001) continue;
    expect(apart(plain, edited)).toBeGreaterThan(0.1);
    expect(apart(await key(v2), edited)).toBeLessThan(0.001);
    expect(apart(await key(undefined, (s) => s.applyConfig(v2!)), edited)).toBeLessThan(0.001);
    checked++;
  }
  expect(checked).toBeGreaterThan(2);
}, 60_000);
