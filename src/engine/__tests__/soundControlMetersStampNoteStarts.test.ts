/**
 * The AV sync probe (avSyncProbe.ts) reads note starts from the timed channel-meter posts. Sound Control posted
 * none, so it could not be measured. The worklet now posts 'chLevels' with the replayer's cumulative sample starts
 * (sc_get_note_start_counts) on the block a note starts, stamped with that block's audio time. The replayer ticks
 * every sampleRate / 50 frames, so a rise must land in a block that holds a tick. Real worklet and WASM, real song.
 */
import { describe, it, expect } from 'vitest';
import { startWorklet, songBuffer, stereoOutputs } from './workletHarness';

type Msg = { type?: string; levels?: number[]; noteStarts?: number[]; audioTime?: number };
const SR = 48000, BLOCK = 128, TICK = SR / 50;

describe('Sound Control meters stamp note starts on the replayer tick', { timeout: 60_000 }, () => {
  it('every note-start rise is posted in the block of a replayer tick, at that block\'s audio time', async () => {
    const clock = globalThis as { __workletClock?: number };
    clock.__workletClock = 0;
    const { proc, send, posted } = await startWorklet('soundcontrol', 'SoundControl', undefined, 'SoundControl', true);
    await send({ type: 'loadModule', moduleData: songBuffer('public/data/songs/soundcontrol/north sea inferno ongame1.sc') });
    await send({ type: 'play' });
    posted.length = 0;
    let prev = [0, 0, 0, 0]; let rises = 0; let maxLevel = 0;
    for (let b = 0; b < (SR * 6) / BLOCK; b++) {
      clock.__workletClock = (b * BLOCK) / SR;
      proc.process([], stereoOutputs(1));
      for (const m of posted.splice(0) as Msg[]) {
        if (m.type !== 'chLevels') continue;
        expect(m.audioTime, 'stamped with the block it was rendered in').toBe((b * BLOCK) / SR);
        maxLevel = Math.max(maxLevel, ...(m.levels ?? []));
        const starts = m.noteStarts!;
        if (starts.some((n, c) => n > prev[c])) {
          rises++;
          // The tick at accumulator crossing k*TICK runs at frame k*TICK - 1: one must fall in this block.
          const k = Math.ceil((b * BLOCK + 1) / TICK);
          expect(k * TICK - 1, `note start in block ${b} has a tick`).toBeLessThan((b + 1) * BLOCK);
        }
        prev = starts;
      }
    }
    expect(rises, 'note starts posted').toBeGreaterThan(20);
    expect(maxLevel, 'a voice is audible').toBeGreaterThan(0.01);
  });
});
