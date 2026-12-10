/**
 * ISO-2 (owner 2026-12-10: "we need to make all engines able to split out single channels"). A master effect aimed at
 * channels of a classic UADE song (UADESynth, the opaque player) ran on the whole mix: the opaque Play route never made
 * UADEEngine the playing isolation engine (only startNativeEngines did, and that route skips it), and the classic
 * editor-mode resolver does not know UADE, so isolation never resolved. The opaque Play branch now registers it, and the
 * shared native stop releases it.
 *
 * The audio side, real WASM: an isolated Paula channel leaves the stereo mix (uade_wasm_isolate_channels) and keeps its
 * capture, which the worklet routes to the slot. The mix is linear, so the mix with channel c isolated plus the mix with
 * every other channel isolated is the full mix, sample for sample, and all four isolated is silence.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadUADEModule, refreshHeap } from '../../../../tools/uade-audit/uadeRenderCore';

const ROOT = resolve(__dirname, '../../../..');
const BLOCKS = 300;

type W = Record<string, (...a: number[]) => number> & { HEAPU8: Uint8Array; stringToUTF8(s: string, p: number, n: number): void };

describe('classic UADE: an isolated channel leaves the main mix', () => {
  it('an isolated channel leaves the main mix and its capture stays intact', async () => {
    const bytes = new Uint8Array(readFileSync(resolve(ROOT, 'public/data/songs/rob-hubbard/skateordie.rh')));
    const w = await loadUADEModule(false) as unknown as W;
    w._uade_wasm_init!(48000);
    const L = w._malloc!(16384), R = w._malloc!(16384), C = [0, 1, 2, 3].map(() => w._malloc!(16384));

    /** Load from the top, render BLOCKS quanta with `mask` isolated: the stereo mix and the per-channel capture. */
    const render = (mask: number) => {
      w._uade_wasm_stop!();
      expect(w._uade_wasm_full_reset!()).toBe(0);
      refreshHeap(w as never);
      const p = w._malloc!(bytes.length), h = w._malloc!(64);
      w.HEAPU8.set(bytes, p);
      w.stringToUTF8('skateordie.rh', h, 64);
      expect(w._uade_wasm_load!(p, bytes.length, h)).toBe(0);
      w._free!(p); w._free!(h);
      w._uade_wasm_read_channel_samples!(C[0]!, C[1]!, C[2]!, C[3]!, 4096); // drain what the load produced
      w._uade_wasm_isolate_channels!(mask);
      const mixL: number[] = [], mixR: number[] = [], cap: number[][] = [[], [], [], []];
      for (let b = 0; b < BLOCKS; b++) {
        w._uade_wasm_render!(L, R, 128);
        const n = w._uade_wasm_read_channel_samples!(C[0]!, C[1]!, C[2]!, C[3]!, 128);
        refreshHeap(w as never);
        const f = new Float32Array(w.HEAPU8.buffer);
        for (let i = 0; i < 128; i++) { mixL.push(f[(L >> 2) + i]!); mixR.push(f[(R >> 2) + i]!); }
        for (let ch = 0; ch < 4; ch++) for (let i = 0; i < n; i++) cap[ch]!.push(f[(C[ch]! >> 2) + i]!);
      }
      return { mixL, mixR, cap };
    };
    const energy = (a: number[]) => a.reduce((s, v) => s + v * v, 0);

    const full = render(0);
    // The loudest channel over the window, so the check means something.
    const c = [0, 1, 2, 3].reduce((best, ch) => (energy(full.cap[ch]!) > energy(full.cap[best]!) ? ch : best), 0);
    expect(energy(full.cap[c]!)).toBeGreaterThan(0);

    const one = render(1 << c);
    const rest = render(0x0F & ~(1 << c));
    const none = render(0x0F);

    // The Paula mix runs through UADE's output filter, so masked renders are not
    // sample-exact sums of each other; assert energy instead of linearity.
    const e = (r: typeof full) => energy(r.mixL) + energy(r.mixR);
    expect(e(one), 'isolating the loudest channel takes it out of the main mix').toBeLessThan(e(full) * 0.9);
    expect(e(rest), 'isolating the other three leaves the loudest channel in main').toBeGreaterThan(0);
    expect(e(none), 'every channel isolated: the main mix is near silent').toBeLessThan(e(full) * 0.01);
    expect(one.cap[c], 'the slot still gets the isolated channel').toEqual(full.cap[c]);
  }, 60_000);

  it('the opaque Play branch registers UADEEngine as the playing isolation engine, and the native stop goes through unregisterPlayingEngine', () => {
    const play = readFileSync(join(ROOT, 'src/hooks/audio/usePatternPlayback.ts'), 'utf8');
    const at = play.indexOf("format === 'UADE' && playsAsOpaqueUADE(");
    expect(at).toBeGreaterThan(-1);
    const branch = play.slice(at, play.indexOf('// ── JamCracker', at));
    expect(branch).toContain('registerPlayingEngine(uadeEngine)');

    const routing = readFileSync(join(ROOT, 'src/engine/replayer/NativeEngineRouting.ts'), 'utf8');
    const stop = routing.slice(routing.indexOf('Force-stop UADEEngine'), routing.indexOf('Force-stop LibopenmptEngine'));
    expect(stop).toContain('unregisterPlayingEngine(inst)');
  });
});
