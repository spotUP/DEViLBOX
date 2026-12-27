/**
 * A UADE song plays at the same speed whatever rate the audio device runs at.
 *
 * uade_wasm_init and uade_wasm_full_reset turned every rate except 44100 into 48000 (entry.c), while the worklet hands
 * over the device rate and takes that many frames per second: on a 96 kHz device a song ran twice as fast, an octave up.
 *
 * Runs the real bundle in node (public/uade/UADE.js + .wasm) in the worklet's 128-frame blocks and counts the player's
 * own ticks in 4 seconds of output.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadUADEModule, refreshHeap, PROJECT_ROOT, type UADEModule } from '../../../../tools/uade-audit/uadeRenderCore';

type TickModule = UADEModule & { _uade_wasm_get_player_tick_count(): number };

const SECONDS = 4;
const QUANTUM = 128;

async function ticksPlayed(rate: number, afterReset: boolean): Promise<number> {
  const mod = (await loadUADEModule(false)) as TickModule;
  expect(mod._uade_wasm_init(rate)).toBe(0);
  if (afterReset) expect(mod._uade_wasm_full_reset()).toBe(0);
  const data = new Uint8Array(readFileSync(join(PROJECT_ROOT, 'public/data/songs/bp-soundmon-2/nicktune1.bp')));
  const ptr = mod._malloc(data.byteLength);
  const hint = mod._malloc(64);
  refreshHeap(mod);
  mod.HEAPU8.set(data, ptr);
  mod.stringToUTF8('nicktune1.bp', hint, 64);
  expect(mod._uade_wasm_load(ptr, data.byteLength, hint)).toBe(0);
  const left = mod._malloc(QUANTUM * 4);
  const right = mod._malloc(QUANTUM * 4);
  for (let frames = 0; frames < SECONDS * rate; frames += QUANTUM) {
    expect(mod._uade_wasm_render(left, right, QUANTUM)).toBe(1);
  }
  return mod._uade_wasm_get_player_tick_count();
}

describe('UADE song speed on any audio device', { timeout: 120_000 }, () => {
  for (const afterReset of [false, true]) {
    it.each([32000, 44100, 48000, 88200, 96000, 192000])(
      `plays 50 ticks a second at %i Hz ${afterReset ? 'after a full reset' : 'from the first load'}`,
      async (rate) => {
        const ticks = await ticksPlayed(rate, afterReset);
        expect(Math.abs(ticks - SECONDS * 50), `${ticks} ticks in ${SECONDS} s`).toBeLessThanOrEqual(1);
      },
    );
  }
});
