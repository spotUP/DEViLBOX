/**
 * The AV sync probe (avSyncProbe.ts) reads note starts from the timed channel-meter posts. AdPlug posted levels
 * only, unstamped, so it could not be measured. The worklet now posts 'levels' with the replayer's cumulative OPL
 * key-ons (adplug_get_note_starts) on the block a note starts, stamped with that block's audio time. The replayer
 * ticks every sampleRate / refresh frames, so a rise must land in the block that renders up to a tick.
 * Real worklet and WASM, real song.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startWorklet, stereoOutputs, ROOT } from './workletHarness';

type Msg = { type?: string; channelLevels?: Float32Array; noteStarts?: number[]; audioTime?: number };
const SR = 48000, BLOCK = 128;
// A real 50 Hz song: the adplug.rad template holds only two notes, too few to prove the stamping.
const SONG = 'public/data/songs/ad-lib/Reality AdLib Tracker/FBY/action.rad';

describe('AdPlug meters stamp note starts on the replayer tick', { timeout: 60_000 }, () => {
  it('every key-on rise is posted in the block of a replayer tick, at that block\'s audio time', async () => {
    const clock = globalThis as { __workletClock?: number };
    clock.__workletClock = 0;
    const { proc, send, posted } = await startWorklet('adplug', 'AdPlugPlayer', undefined, 'AdPlugPlayer', true);
    await send({ type: 'load', data: new Uint8Array(readFileSync(resolve(ROOT, SONG))), filename: 'action.rad' });
    const mod = (proc as unknown as { module: { _adplug_get_refresh(): number } }).module;
    const tick = SR / mod._adplug_get_refresh();
    expect(Number.isInteger(tick), 'whole-frame tick for this check').toBe(true);
    posted.length = 0;
    let prev: number[] = []; let rises = 0; let maxLevel = 0;
    for (let b = 0; b < (SR * 6) / BLOCK; b++) {
      clock.__workletClock = (b * BLOCK) / SR;
      proc.process([], stereoOutputs(1));
      for (const m of posted.splice(0) as Msg[]) {
        if (m.type !== 'levels') continue;
        expect(m.audioTime, 'stamped with the block it was rendered in').toBe((b * BLOCK) / SR);
        maxLevel = Math.max(maxLevel, ...Array.from(m.channelLevels ?? []));
        const starts = m.noteStarts!;
        if (starts.some((n, c) => n > (prev[c] ?? 0))) {
          rises++;
          // A tick runs once the render reaches frame k*tick: one must end inside this block.
          const k = Math.floor(((b + 1) * BLOCK) / tick);
          expect(k * tick, `key-on in block ${b} has a tick`).toBeGreaterThan(b * BLOCK);
        }
        prev = starts;
      }
    }
    expect(mod._adplug_get_refresh(), 'refresh held').toBe(SR / tick);
    expect(rises, 'key-ons posted').toBeGreaterThan(10);
    expect(maxLevel, 'a channel is audible').toBeGreaterThan(0.01);
  });
});
