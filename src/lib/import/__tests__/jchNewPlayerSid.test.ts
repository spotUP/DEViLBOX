import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadGTUltraModule } from '@/engine/gtultra/gtUltraModule';
import { sidJchDecodeWith, sidTraceDumpWith } from '../formats/sidToSng';

// JCH NewPlayer V20: notes read from the song data (sid_jch.c) must match what the real
// player writes to the SID, frame by frame, over the first 3000 play calls. No golden log
// exists for these tunes, so "plays" is our own 6502 register trace of the original player.
const FRAMES = 3000;
const bytes = (f: string) => new Uint8Array(readFileSync(`public/data/songs/sid/${f}`));

/** Note of a SID frequency, by the decoder's rule: below 20 Hz, above 20 kHz or off 1..96 is 0. */
function noteOf(freq: number, clock: number): number {
  const hz = (freq * clock) / 16777216;
  if (freq === 0 || hz < 20 || hz > 20000) return 0;
  const raw = Math.round(12 * Math.log2(hz / 440) + 69);
  return raw >= 1 && raw <= 96 ? raw : 0;
}

describe('JCH NewPlayer V20 SID decoder', () => {
  // cmp-dns: CIA-timed (main tick + half-frame call); Coops Ups: 50 Hz, counter starts at speed.
  for (const file of ['cmp-dns-jchnewplayer20.sid', 'jch-coops-ups-jchnewplayer20.sid']) {
    it(`matches the played trace on ${file}`, async () => {
      const m = await loadGTUltraModule();
      const sid = bytes(file);
      const dec = sidJchDecodeWith(m, sid, 0, FRAMES);
      const tr = sidTraceDumpWith(m, sid);
      expect(dec).not.toBeNull();
      expect(tr).not.toBeNull();
      if (!dec || !tr) return;
      const starts = new Set(dec.notes.map((n) => `${n.voice}:${n.start}`));
      let bad = 0, rises = 0, unmatched = 0;
      for (const n of dec.notes) {
        if (n.start + 1 >= FRAMES) continue;
        // Gate, AD and SR are written on the start frame; pitch and waveform on the next wave step.
        const a = tr.voices[n.voice][n.start], b = tr.voices[n.voice][n.start + 1];
        if (noteOf(b.freq, tr.clock) !== n.note || b.control >> 4 !== n.waves || !(a.control & 1) || a.ad !== n.ad || a.sr !== n.sr) bad++;
        // A release ends the note: gate off there unless the next note starts on that frame.
        if (n.end !== null && n.end < FRAMES && !starts.has(`${n.voice}:${n.end}`) && tr.voices[n.voice][n.end].control & 1) bad++;
      }
      for (let v = 0; v < 3; v++) for (let fr = 1; fr < FRAMES; fr++) {
        if ((tr.voices[v][fr].control & 1) && !(tr.voices[v][fr - 1].control & 1)) {
          rises++;
          if (!starts.has(`${v}:${fr}`)) unmatched++;
        }
      }
      console.log('JCH', JSON.stringify({ file, fpr: dec.framesPerRow, notes: dec.notes.length, rises, bad, unmatched }));
      expect(bad).toBe(0);
      expect(unmatched).toBe(0);
      expect(dec.notes.length).toBeGreaterThan(90);
    });
  }

  it('declines tunes of other drivers', async () => {
    const m = await loadGTUltraModule();
    expect(sidJchDecodeWith(m, bytes('galway-wizball.sid'))).toBeNull();
    expect(sidJchDecodeWith(m, bytes('hubbard-commando.sid'))).toBeNull();
  });
});
