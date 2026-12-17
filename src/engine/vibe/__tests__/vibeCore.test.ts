/**
 * The obervave firmware (public/vibe/fw/obervave) renders sound through VibeCore, the same module the
 * VibeHost worklet runs, at the firmware rate and resampled to 44.1 kHz.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

interface Core {
  noteOn(note: number, vel: number): void;
  render(l: Float32Array, r: Float32Array, n: number): void;
  params(): { id: string; group: string }[];
  screen(): Uint16Array;
}
interface CoreModule { VibeCore: { create(wasm: BufferSource, opts: { outRate?: number }): Promise<Core> } }

const root = resolve(__dirname, '../../../..');
const load = async (): Promise<CoreModule> =>
  (await import(/* @vite-ignore */ pathToFileURL(resolve(root, 'public/vibe/vibeCore.js')).href)) as CoreModule;
const wasm = () => readFileSync(resolve(root, 'public/vibe/fw/obervave/firmware.wasm'));

const peakAfterNote = (core: Core, rate: number): number => {
  const l = new Float32Array(128); const r = new Float32Array(128);
  for (let i = 0; i < rate / 1280; i++) core.render(l, r, 128);
  core.noteOn(60, 100);
  let peak = 0;
  for (let i = 0; i < rate / 128 / 2; i++) {
    core.render(l, r, 128);
    for (let j = 0; j < 128; j++) peak = Math.max(peak, Math.abs(l[j]), Math.abs(r[j]));
  }
  return peak;
};

describe('VibeCore + obervave', () => {
  it('renders a note at 48 kHz and resampled to 44.1 kHz', async () => {
    const { VibeCore } = await load();
    for (const rate of [48000, 44100]) {
      const core = await VibeCore.create(wasm(), { outRate: rate });
      expect(core.params().length).toBe(236);
      expect(peakAfterNote(core, rate)).toBeGreaterThan(1e-3);
      expect(core.screen().length).toBe(480 * 320);
    }
  }, 30000);
});
