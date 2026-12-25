import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import { famistudioPlayerName, furnaceToFamistudio, n163ChannelsOf, n163PitchError, n163PitchOffset } from '../famistudioSong';
import { withN163 } from './n163Fixture';

const load = async (): Promise<FurnaceModule> => {
  const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Famitune1.fur'));
  return parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
};

const r16 = (b: Uint8Array, at: number): number => b[at] | (b[at + 1] << 8);
// waveSynth.cpp: data * 15 / max, two samples a byte, low nibble first (n163.cpp updateWave).
const pack = (smp: (i: number) => number): number[] => Array.from({ length: 16 }, (_, k) => smp(2 * k) | (smp(2 * k + 1) << 4));
const SAW = pack((i) => Math.floor(i * 15 / 31));
const SQUARE = pack((i) => (i < 16 ? 15 : 0));

describe('FamiStudio export: Namco 163 (synthetic fixture)', () => {
  it('maps the channels flag to the player build', () => {
    expect([0, 1, 2, 3, 4, 7].map((n) => n163ChannelsOf({ chipFlags: ['', `channels=${n}\n`] }))).toEqual([
      { furnace: 1, build: 1 }, { furnace: 2, build: 2 }, { furnace: 3, build: 4 }, { furnace: 4, build: 4 }, { furnace: 5, build: 8 }, { furnace: 8, build: 8 },
    ]);
    expect(n163ChannelsOf({ chipFlags: ['', ''] })).toEqual({ furnace: 8, build: 8 }); // Furnace default channels=7
  });

  it('converts NES + N163 (2 channels) for player-n163-2: 16-byte record with wave position, length and wave table', async () => {
    const song = furnaceToFamistudio(withN163(await load()), 0, 0x2000);
    const mu = song.music;
    expect([song.chip, song.n163Channels, famistudioPlayerName(song)]).toEqual(['n163', 2, 'player-n163-2']);
    const headerLen = 1 + 2 + 2 + 2 + 7 * 2 + 4;
    const base = r16(mu, 1) - headerLen;
    const expAt = r16(mu, 3) - base;
    expect(r16(mu, 7)).toBe(base + song.sizes.header + song.sizes.samples + song.sizes.envelopes); // stream 0 at bytes 7-8
    const recs = (song.sizes.header - expAt) / 16;
    expect(Number.isInteger(recs) && recs >= 1 && recs <= 32).toBe(true);
    const rec = mu.slice(expAt, expAt + 16);
    expect([rec[8], rec[9], ...rec.slice(12)]).toEqual([0, 32, 0, 0, 0, 0]); // wave position, length (samples), pad
    const tbl = r16(rec, 10) - base;
    const wave = (k: number): number[] => [...mu.slice(r16(mu, tbl + k * 2) - base, r16(mu, tbl + k * 2) - base + 16)];
    expect([wave(0), wave(1)]).toEqual([SAW, SQUARE]);
    // wave-index envelope: release lead byte (famistudio_do_n163_note_attack starts at index 1), then 0, then 1 held (0xc0 + value)
    const envAt = r16(rec, 6) - base;
    expect([...mu.slice(envAt, envAt + 3)]).toEqual([0x00, 0xc0, 0xc1]);
    expect(song.channelsWithNotes[5]).toBe(true);
    // Six rows of 0433 vibrato on low notes, where one driver unit is over 6 cents: the only N163 loss.
    expect(song.lossy.filter((l) => l.startsWith('N163')), [...song.lossy].join(' | ')).toEqual([expect.stringMatching(/^N163 fine pitch, vibrato or slide between two driver steps/)]);
  });

  it('without wave mode uploads only the first wave (one table entry, constant wave envelope)', async () => {
    const song = furnaceToFamistudio(withN163(await load(), 0), 0, 0x2000);
    const mu = song.music, base = r16(mu, 1) - (1 + 2 + 2 + 2 + 7 * 2 + 4), expAt = r16(mu, 3) - base;
    const rec = mu.slice(expAt, expAt + 16), tbl = r16(rec, 10) - base;
    expect([...mu.slice(r16(mu, tbl) - base, r16(mu, tbl) - base + 16)]).toEqual(SAW);
    expect([...mu.slice(r16(rec, 6) - base, r16(rec, 6) - base + 4)]).toEqual([0x00, 0xc0, 0x7f, 0]); // release lead byte, as the volume envelope
    expect(song.lossy.some((l) => l.startsWith('N163 wave macro without wave mode')), [...song.lossy].join(' | ')).toBe(true);
  });

  it('plays a 16-sample wave an octave lower with lenCompensate, as Furnace scales the frequency by length / 32', async () => {
    const m = await load();
    const build = (flag: boolean, down: number): Uint8Array => {
      const f = withN163(m);
      f.chipFlags![1] += flag ? 'lenCompensate=true\n' : '';
      f.instruments[f.instruments.length - 1].n163!.waveLen = 16;
      f.patterns = new Map([...f.patterns].map(([key, p]) => [key, key.split('_')[1] !== '5' ? p : { ...p, rows: p.rows.map((c) => (c.note <= 12 && !(c.note === 0 && c.octave === 0) ? { ...c, octave: c.octave - down } : c)) }]));
      return furnaceToFamistudio(f, 0, 0x2000).music;
    };
    expect(build(false, 0)).not.toEqual(build(false, 1));
    expect(build(true, 0)).toEqual(build(false, 1));
  });

  // carve_your_own_path channel 6: E590 was dropped, so the channel played a constant 13 cents flat.
  it('plays E5xx fine pitch and 04xy vibrato on an N163 channel', async () => {
    // A-4 (index 58) on 8 channels is table value 15466; +16/128 semitone is x 1.00725, 113 steps, one driver unit = 32 steps.
    expect([n163PitchOffset(58, 16, 8), n163PitchOffset(58, 0, 8), n163PitchOffset(58, 128, 8), n163PitchOffset(58, -128, 8)]).toEqual([4, 0, 29, -27]);
    const m = await load();
    const build = (type: number, value: number) => {
      const f = withN163(m);
      f.compatFlags = { ...f.compatFlags, linearPitch: 1 };
      let done = false;
      f.patterns = new Map([...f.patterns].map(([key, p]) => [key, key.split('_')[1] !== '5' ? p : {
        ...p, rows: p.rows.map((c) => {
          if (done || c.note < 1 || c.note > 12) return { ...c, effects: [] };
          done = true;
          return { ...c, effects: [{ type, value }] };
        }),
      }]));
      expect(done).toBe(true);
      return furnaceToFamistudio(f, 0, 0x2000);
    };
    const plain = build(0xe5, 0x80), fine = build(0xe5, 0x90), vib = build(0x04, 0x48);
    expect(fine.sizes.streams[5]).toBeGreaterThan(plain.sizes.streams[5]);
    expect(vib.sizes.envelopes).toBeGreaterThan(plain.sizes.envelopes);
    for (const s of [fine, vib]) expect([...s.lossy].filter((l) => /^effect (E5|04)/.test(l))).toEqual([]);
  });

  // carve_your_own_path channel 6 from frame 4103: 02xx / 03xx were dropped, the channel held the note Furnace slid away from.
  it('plays 01xx, 02xx and 03xx slides on an N163 channel along Furnace\'s pitch curve', async () => {
    const m = await load();
    const build = (type: number, value: number) => {
      const f = withN163(m);
      f.compatFlags = { ...f.compatFlags, linearPitch: 1 };
      let notes = 0;
      f.patterns = new Map([...f.patterns].map(([key, p]) => [key, key.split('_')[1] !== '5' ? p : {
        ...p, rows: p.rows.map((c) => {
          if (c.note < 1 || c.note > 12 || ++notes > 2) return { ...c, effects: [] };
          return notes === (type === 0x03 ? 2 : 1) ? { ...c, note: type === 0x03 ? (c.note % 12) + 1 : c.note, effects: [{ type, value }] } : { ...c, effects: type !== 0x03 && notes === 2 ? [{ type, value: 0 }] : [] }; // note 2 ends 01 / 02
        }),
      }]));
      expect(notes).toBeGreaterThan(1);
      return furnaceToFamistudio(f, 0, 0x2000);
    };
    const plain = build(0x01, 0);
    for (const type of [0x01, 0x02, 0x03]) {
      const slid = build(type, 0x02);
      expect(slid.sizes.envelopes, `0${type}02`).toBeGreaterThan(plain.sizes.envelopes);
      expect([...slid.lossy].filter((l) => /^effect 0[123]|^N163 pitch slide/.test(l))).toEqual([]);
    }
  });

  it('keeps the instrument pitch macro under a 01xx / 02xx slide on an N163 channel', async () => {
    const m = await load();
    const build = (type: number, onNote: boolean, macro: boolean) => {
      const f = withN163(m);
      f.compatFlags = { ...f.compatFlags, linearPitch: 1 };
      if (macro) f.instruments.at(-1)!.macros.push({ code: 4, length: 4, loop: 0, release: 255, mode: 0, type: 0, delay: 0, speed: 1, data: [0, 40, 0, -40] });
      let notes = 0;
      f.patterns = new Map([...f.patterns].map(([key, p]) => {
        let at = -1;
        return [key, key.split('_')[1] !== '5' ? p : { ...p, rows: p.rows.map((c, r) => {
          if (at < 0 && c.note >= 1 && c.note <= 12) { at = r; notes++; return { ...c, effects: onNote ? [{ type, value: 2 }] : [] }; }
          const d = at < 0 ? -1 : r - at; // the first note of a pattern slides, stops, and no other note follows
          return { ...c, note: -1, octave: 0, instrument: -1, volume: -1, effects: !onNote && d === 1 ? [{ type, value: 2 }] : d === 3 ? [{ type, value: 0 }] : [] };
        }) }];
      }));
      expect(notes).toBeGreaterThan(0);
      return furnaceToFamistudio(f, 0, 0x2000);
    };
    for (const type of [0x01, 0x02]) for (const onNote of [true, false]) {
      const both = build(type, onNote, true), slide = build(type, onNote, false);
      expect([...both.lossy].filter((l) => l.includes('pitch slide')), `0${type}02 ${onNote ? 'on the note' : 'later'}`).toEqual([]);
      expect(both.sizes.envelopes).toBeGreaterThan(slide.sizes.envelopes);
    }
  });

  // carve_your_own_path channel 6: 752 of 7,790 frames are more than 3 cents off, because one driver unit is 32 table steps.
  it('names a fine pitch that falls between two driver steps in the loss list', async () => {
    expect(n163PitchError(58, 0, 8)).toBe(0);
    expect(n163PitchError(58, 16, 8)).toBeLessThan(3);
    expect(n163PitchError(20, 8, 8)).toBeGreaterThan(3); // 6.25 cents, one unit is 32 cents there
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/carve_your_own_path.fur'));
    const song = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000);
    expect(song.lossy.filter((l) => l.startsWith('N163 fine pitch')), song.lossy.join(' | ')).toHaveLength(1);
  }, 300_000);
});
