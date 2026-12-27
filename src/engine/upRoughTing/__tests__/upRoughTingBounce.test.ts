/** Bounce to Pad through the real worklet and wasm: the print holds the effect and its tail, the new pad plays the print dry, and no filled pad is taken. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { base64ToBytes, bytesToBase64 } from '@/lib/persistence/typedJson';
import { ROOT, inlineWorkletImports } from '../../__tests__/workletHarness';
import { hostTingWorklet, printTingPad, type TingOfflineHost } from '../upRoughTingBounce';
import { tingSoundOf, tingValue, withOnlyTingEffect, withTingBounce, withTingValue, type TingPrint } from '../upRoughTingKit';
import { TING_LEVEL } from '../upRoughTingTables';
import type { UpRoughTingConfig, UpRoughTingSound } from '../upRoughTingParams';

const RATE = 48000, REVERB = 2;
/** A struck tone of a fifth of a second, as a sound of the kit. */
const hit = (): UpRoughTingSound => {
  const frames = Int16Array.from({ length: 4800 }, (_, i) => Math.round(12000 * Math.exp(-i / 1500) * Math.sin((2 * Math.PI * 440 * i) / 24000)));
  return { number: 1, name: 'hit', rate: 24000, channels: 1, pcm: bytesToBase64(new Uint8Array(frames.buffer)) };
};
/** Pad 0 of group A plays the hit; group A sends half to the main effect. */
const KIT: UpRoughTingConfig = withTingValue({ pad: { 0: { sound: 1 } }, sounds: [hit()] }, 'group', 0, 'effectSend', 128);

async function host(): Promise<TingOfflineHost> {
  const file = (name: string) => readFileSync(resolve(ROOT, 'public/up-rough-ting', name));
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { value: {}, configurable: true }); // the Emscripten glue must not take node for its host
  try {
    return await hostTingWorklet(inlineWorkletImports(file('UpRoughTing.worklet.js').toString('utf8'), 'up-rough-ting'), file('UpRoughTing.js').toString('utf8'), file('UpRoughTing.wasm'), RATE);
  } finally { Object.defineProperty(process, 'versions', versions); }
}
const print = async (config: UpRoughTingConfig, pad: number): Promise<TingPrint> => {
  const made = await printTingPad(await host(), config, pad);
  if (!made) throw new Error('the pad made no sound');
  return made;
};
const seconds = (p: TingPrint): number => p.frames.length / p.channels / p.rate;
/** The print at the level it is heard at: a print is as loud as it goes, and its Amplitude takes it back. */
const heard = (p: TingPrint): number[] => Array.from(p.frames, (v) => (v * TING_LEVEL[p.amplitude]) / TING_LEVEL[100]);
/** How far `a` is from `b` in dB under the level of `b`, at the shift of up to 64 frames where they lie closest. */
function apart(a: number[], b: number[]): number {
  let best = Infinity;
  const all = b.reduce((sum, v) => sum + v * v, 0);
  for (let shift = -64; shift <= 64; shift++) {
    let off = 0;
    for (let i = 0; i < b.length; i++) { const d = (a[i + shift] ?? 0) - b[i]; off += d * d; }
    best = Math.min(best, off);
  }
  return 10 * Math.log10((best + 1) / (all + 1));
}

describe('Up Rough Ting: Bounce to Pad', () => {
  it('prints a pad with Reverb longer than its dry sound, and the new pad plays that print dry', async () => {
    const wetKit = withOnlyTingEffect(KIT, REVERB);
    const dry = await print(KIT, 0), wet = await print(wetKit, 0);
    console.log(`bounce: dry ${seconds(dry).toFixed(3)} s, with Reverb ${seconds(wet).toFixed(3)} s, ${wet.channels} channels`);
    expect(seconds(dry)).toBeGreaterThan(0.15);
    expect(seconds(dry)).toBeLessThan(0.6);
    expect(seconds(wet)).toBeGreaterThan(seconds(dry) + 0.3); // the tail of the reverb is in the print

    const done = withTingBounce(wetKit, 0, null, { ...wet, name: 'Bounce of A Dot' });
    expect(done.problem).toBeUndefined();
    expect(done.pad).toBe(12); // group A sends to the effect: the first empty pad of a group that does not is the lowest of B
    expect(done.config.pad?.[0]).toEqual(wetKit.pad?.[0]);
    expect(done.config.pad?.[12]).toEqual({ sound: 2, amplitude: wet.amplitude });
    // stored as a sound of the kit, frame for frame, in what a save writes
    const saved = JSON.parse(JSON.stringify(done.config)) as UpRoughTingConfig, stored = tingSoundOf(saved, 12)!;
    expect(saved).toEqual(done.config);
    expect([stored.name, stored.rate, stored.channels]).toEqual(['Bounce of A Dot', RATE, wet.channels]);
    const bytes = base64ToBytes(stored.pcm);
    expect(Array.from(new Int16Array(bytes.buffer, 0, bytes.length >> 1))).toEqual(Array.from(wet.frames));

    // the Reverb is still on: the new pad plays the print and nothing more
    const again = await print(saved, 12), off = apart(heard(again), heard(wet));
    console.log(`bounce: the new pad plays ${seconds(again).toFixed(3)} s, ${off.toFixed(1)} dB from the print`);
    expect(Math.abs(seconds(again) - seconds(wet))).toBeLessThan(0.05);
    expect(off).toBeLessThan(-20); // the core plays a sample through its own rate and volume steps: not bit for bit
  }, 120_000);

  it('gives the new pad the pan of the old one, and prints a pad the same at every pan', async () => {
    const middle = await print(KIT, 0), right = await print(withTingValue(withTingValue(KIT, 'pad', 0, 'pan', 8), 'group', 0, 'pan', 32), 0);
    expect(right).toEqual({ ...middle, pan: 12 });
    expect(withTingBounce(KIT, 0, null, { ...right, name: 'x' }).config.pad?.[12]).toMatchObject({ pan: 12 });
  }, 120_000);

  it('gives a notice and changes nothing when no pad is empty or every empty pad would get the effect again', () => {
    const made: TingPrint & { name: string } = { name: 'Bounce of A Dot', rate: RATE, channels: 1, frames: new Int16Array(64).fill(1000), amplitude: 100, pan: 0 };
    const full: UpRoughTingConfig = { ...KIT, pad: Object.fromEntries(Array.from({ length: 48 }, (_, p) => [p, p % 2 ? { source: 1, synthPreset: 1 } : { sound: 1 }])) as unknown as UpRoughTingConfig['pad'] };
    for (const kit of [full, withTingValue(full, 'group', 0, 'effectSend', 0)]) {
      const done = withTingBounce(kit, 0, null, made);
      expect(done.problem).toBe('No pad is empty. Nothing was changed');
      expect(done.pad).toBe(-1);
      expect(done.config).toBe(kit);
    }
    // one empty pad, in a group that sends another amount than the printed pad's
    const { 5: _empty, ...rest } = full.pad!, sent = withTingValue(withTingValue({ ...full, pad: rest }, 'group', 1, 'effectSend', 60), 'pad', 5, 'sound', 0);
    const refused = withTingBounce(sent, 12, null, made);
    expect(refused.problem).toContain('Effect Send');
    expect(refused.config).toBe(sent);
    // with the send at 0 it is taken, and every other pad is as it was
    const open = withTingValue(sent, 'group', 0, 'effectSend', 0), done = withTingBounce(open, 0, null, made);
    expect(done.pad).toBe(5);
    expect(tingValue(done.config, 'pad', 5, 'sound')).toBe(2);
    expect({ ...done.config.pad, 5: undefined }).toEqual({ ...open.pad, 5: undefined });
    expect(done.config.sounds?.[0]).toBe(open.sounds?.[0]);
    expect(withTingBounce({ sounds: [hit()] }, 0, null, made).problem).toBe('No sound on this pad');
  });

  it('where every bank sends, the new pad gets the print without the effect and sounds as the old one', async () => {
    const wet = withOnlyTingEffect([1, 2, 3].reduce((kit, bank) => withTingValue(kit, 'group', bank, 'effectSend', 128), KIT), REVERB);
    const goes = withTingBounce(wet, 0);
    expect([goes.pad, goes.dry]).toEqual([1, true]);
    const done = withTingBounce(wet, 0, null, { ...await print(withOnlyTingEffect(wet, 0), 0), name: 'x', dry: true });
    const off = apart(heard(await print(done.config, 1)), heard(await print(wet, 0)));
    console.log(`bounce in a kit where every bank sends: ${off.toFixed(1)} dB from the old pad`);
    expect(off).toBeLessThan(-15);
  }, 120_000);
});
