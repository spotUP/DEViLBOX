import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadGTUltraModule } from '@/engine/gtultra/gtUltraModule';
import { sidHubbardDecodeWith, sidTraceDumpWith } from '../formats/sidToSng';
import { readSidGolden, sidGoldenTrace, alignSidGolden, shiftSidTrace } from '../formats/sidGolden';

// Rob Hubbard driver: notes read from the song data (sid_hubbard.c) must match what the
// real tune plays on the SID, frame by frame, over the first 3000 frames of each song.
// "Plays" is the JSIDPlay2 golden log (tools/sid-golden.ts), put on our trace's frame base.
const FRAMES = 3000;
const bytes = (f: string) => new Uint8Array(readFileSync(`public/data/songs/sid/${f}`));

/** The PSID with a 5-byte stub `LDA #s; JMP init` so the trace, which starts the default song, plays song s. */
function withSong(sid: Uint8Array, s: number): Uint8Array {
  const dv = new DataView(sid.buffer, sid.byteOffset);
  const dataOff = dv.getUint16(6), init = dv.getUint16(10);
  let load = dv.getUint16(8), data = sid.subarray(dataOff);
  if (load === 0) { load = data[0] | (data[1] << 8); data = data.subarray(2); }
  const out = new Uint8Array(dataOff + 5 + data.length);
  out.set(sid.subarray(0, dataOff));
  const o = new DataView(out.buffer);
  o.setUint16(8, load - 5); o.setUint16(10, load - 5); o.setUint16(14, 1); o.setUint16(16, 1);
  out.set([0xa9, s, 0x4c, init & 0xff, init >> 8], dataOff);
  out.set(data, dataOff + 5);
  return out;
}

describe('Rob Hubbard SID decoder', () => {
  it('matches the played trace on every Commando song', async () => {
    const m = await loadGTUltraModule();
    const sid = bytes('hubbard-commando.sid');
    for (let s = 0; s < 3; s++) {
      const dec = sidHubbardDecodeWith(m, sid, s, FRAMES);
      const ours = sidTraceDumpWith(m, withSong(sid, s));
      expect(dec).not.toBeNull();
      expect(ours).not.toBeNull();
      if (!dec || !ours) return;
      const golden = sidGoldenTrace(readSidGolden('hubbard-commando', s));
      const { shift, match } = alignSidGolden(golden, ours);
      const tr = shiftSidTrace(golden, shift);
      const starts = new Set(dec.notes.map((n) => `${n.voice}:${n.start}`));
      let bad = 0, rises = 0, unmatched = 0;
      for (const n of dec.notes) {
        const f = tr.voices[n.voice][n.start];
        const hz = (f.freq * tr.clock) / 16777216;
        const raw = Math.round(12 * Math.log2(hz / 440) + 69);
        // Off the 1..96 grid (silent freq 0, Commando's drum at freq $AF58 = note 100) decodes as 0.
        const note = raw >= 1 && raw <= 96 ? raw : 0;
        if (note !== n.note || f.control >> 4 !== n.waves || !(f.control & 1) || f.ad !== n.ad || f.sr !== n.sr) bad++;
        // A release ends the note: gate off there unless the next note starts on that frame.
        if (n.end !== null && n.end < FRAMES && !starts.has(`${n.voice}:${n.end}`) && tr.voices[n.voice][n.end].control & 1) bad++;
      }
      for (let v = 0; v < 3; v++) for (let fr = 1; fr < FRAMES; fr++) {
        if ((tr.voices[v][fr].control & 1) && !(tr.voices[v][fr - 1].control & 1)) {
          rises++;
          if (!starts.has(`${v}:${fr}`)) unmatched++;
        }
      }
      console.log('HUBBARD', JSON.stringify({ song: s, shift, match: +match.toFixed(4), fpr: dec.framesPerRow, notes: dec.notes.length, rises, bad, unmatched }));
      expect(bad).toBe(0);
      expect(unmatched).toBe(0);
      expect(dec.notes.length).toBeGreaterThan(40);
    }
  });

  it('declines tunes of other drivers', async () => {
    const m = await loadGTUltraModule();
    expect(sidHubbardDecodeWith(m, bytes('galway-wizball.sid'))).toBeNull();
  });
});
