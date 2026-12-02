/**
 * Owner report 2026-12-02: "puma still has bogus grid... missing a lot of notes". The earlier proof compared the grid
 * with our own reading of the track bytes (circular). This one compares it with what the real replayer plays: the
 * PumaTracker worklet and WASM (the transpiled 68k player) run each real song, the shared software Paula counts every
 * channel's DMA start (the chip's note trigger), and at the end of every song position the count must equal the notes
 * the grid shows up to there, on all four channels. A note the player starts that the grid lacks (or the reverse)
 * fails at the first position it happens in.
 */
import { describe, it, expect } from 'vitest';
import { startWorklet, songBuffer, stereoOutputs } from './workletHarness';
import { parsePumaTrackerFile } from '@/lib/import/formats/PumaTrackerParser';
import { isPitchedNote } from '@/lib/tracker/noteValue';

const SONGS = ['public/data/songs/pumatracker/st-castle.puma', 'public/data/songs/pumatracker/liquid kids - lv1a.puma'];
const SAMPLES_PER_TICK = 48000 / 50;

describe('PumaTracker grid shows the notes the replayer starts', { timeout: 180_000 }, () => {
  for (const path of SONGS) {
    it(path, async () => {
      const song = await parsePumaTrackerFile(songBuffer(path), path);
      // Notes the grid shows, summed up to the end of each position, and that position's end time in player ticks.
      const shown = [0, 0, 0, 0];
      let speed = song.initialSpeed, tick = 0;
      const ends = song.songPositions.map((patternIndex) => {
        const pattern = song.patterns[patternIndex];
        const first = pattern.channels[0].rows[0];
        if (first.effTyp === 0x0F) speed = first.eff; else if (first.effTyp2 === 0x0F) speed = first.eff2;
        pattern.channels.forEach((channel, ch) => {
          // isPitchedNote, not note > 0: the octave below C-0 is stored as negative values (lv1a's channel 0 has 37 such notes).
          for (const cell of channel.rows) if (isPitchedNote(cell.note)) shown[ch]++;
        });
        tick += pattern.length * speed;
        return { tick, shown: [...shown] };
      });
      expect(shown.reduce((a, b) => a + b), 'fixture has notes').toBeGreaterThan(300);

      const { proc, send, posted } = await startWorklet('pumatracker', 'PumaTracker', undefined, 'Pumatracker');
      await send({ type: 'loadModule', moduleData: songBuffer(path) });
      let started = [0, 0, 0, 0];
      const wrong: string[] = [];
      for (let quantum = 0, at = 0; at < ends.length; quantum++) {
        proc.process([], stereoOutputs(1));
        while (posted.length) {
          const message = posted.shift() as { type?: string; noteStarts?: number[] };
          if (message.type === 'chLevels' && message.noteStarts) started = [...message.noteStarts];
        }
        // Half a tick before the position ends: its last row's notes started ticks ago, the next position's have not.
        if ((quantum + 1) * 128 < (ends[at].tick - 0.5) * SAMPLES_PER_TICK) continue;
        if (started.join() !== ends[at].shown.join()) wrong.push(`position ${at}: player started ${started.join()}, grid shows ${ends[at].shown.join()}`);
        at++;
      }
      expect(wrong).toEqual([]);
    });
  }
});
