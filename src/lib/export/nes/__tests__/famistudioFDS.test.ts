import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import { bestSlideStep, buildFamistudioRom, encodeEnvelope, expandProcMacro, famistudioPlayerName, fdsPitchOffset, fdsWaveSynthFrames, furnaceTableFreq, furnaceToFamistudio, loopPeriodicTail, mergeVibratoPitch, FDS_SYSTEM, type FamistudioMeta, type FurnaceWaveSynth } from '../famistudioSong';
import { buildFamistudioFds, FDS_SIDE_BYTES } from '../fdsDisk';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const load = async (rel: string): Promise<FurnaceModule> => {
  const fur = readFileSync(path.join(ROOT, rel));
  return parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
};
const r16 = (b: Uint8Array, at: number): number => b[at] | (b[at + 1] << 8);
/** Volume envelope values (encodeEnvelope): byte 0 = release offset, values 0x80+ (v + 192), 1-0x7f = repeat counts,
 *  0x00 + index = loop; the 0x00 just before the release offset is the sustain loop, any other 0x00 ends the envelope. */
const volEnv = (mu: Uint8Array, at: number, dedupe = false): number[] => {
  const vals: number[] = [], rel = mu[at] ? at + mu[at] - 2 : -1;
  for (let i = at + 1; i < at + 256; i++) {
    if (mu[i] === 0) { if (i !== rel) break; i++; continue; }
    if (mu[i] >= 0x80 && !(dedupe && vals[vals.length - 1] === mu[i] - 192)) vals.push(mu[i] - 192);
  }
  return vals;
};

describe('FamiStudio export: FDS (infinity.fur, NES + FDS)', () => {
  const fur = 'public/data/songs/furnace/nes/infinity.fur';

  it('converts NES + FDS for player-fds: 16-byte records with wave table, mod table, depth and speed', async () => {
    const m = await load(fur);
    expect(m.systems.slice(0, 2)).toEqual([0x06, FDS_SYSTEM]);
    const song = furnaceToFamistudio(m, 0, 0x2000);
    const mu = song.music;
    expect([song.chip, famistudioPlayerName(song)]).toEqual(['fds', 'player-fds']);
    expect(song.lossy.some((l) => l.startsWith('FDS tuning'))).toBe(false); // buildFamistudioRom retunes the FDS table
    // Endless wave synths (Lead / Lead 3) bake the instrument's longest note, not a 32-wave cap held from frame 1518 on.
    expect(song.lossy.some((l) => l.includes('32 waves'))).toBe(false);
    const headerLen = 1 + 2 + 2 + 2 + 6 * 2 + 4; // 6 channels: 2A03 + FDS
    const base = r16(mu, 1) - headerLen;
    const expAt = r16(mu, 3) - base;
    const recs = (song.sizes.header - expAt) / 16;
    expect(Number.isInteger(recs) && recs >= 1 && recs <= 32).toBe(true);
    const fdsIns = m.instruments.filter((i) => i.fds);
    const depths = new Set([0, ...fdsIns.map((i) => (i.fds!.modDepth & 63) << 2)]); // 0: an instrument with no FDS block
    for (let k = 0; k < recs; k++) {
      const rec = mu.slice(expAt + k * 16, expAt + k * 16 + 16);
      expect(depths, `record ${k} byte 8 = ${rec[8]}`).toContain(rec[8]); // (mod depth << 2) | master volume 0
      expect(rec[15]).toBe(0); // mod delay
      // Volume envelope in raw 0-32 gain units (patched player: $4080 = envelope at channel volume 15). Read up to the envelope's end marker (volEnv).
      const vals = volEnv(mu, r16(rec, 0) - base);
      expect(vals.every((v) => v >= 0 && v <= 32), `record ${k} vol envelope ${vals}`).toBe(true);
      const mod = r16(rec, 11) - base;
      expect([...mu.slice(mod, mod + 32)].every((v) => v < 8)).toBe(true); // fds.cpp: modTable & 7
      const tbl = r16(rec, 9) - base, wave = r16(mu, tbl) - base;
      const smp = [...mu.slice(wave, wave + 64)];
      expect(smp.every((v) => v <= 63)).toBe(true);
      expect(new Set(smp).size).toBeGreaterThan(1); // a real wave, not silence
    }
  });

  it('sends the FDS channel volume as opcode $61 over a raw 0-32 macro envelope (fds.cpp VOL_SCALE_LINEAR(C, M, 32))', async () => {
    const m = await load(fur);
    const song = furnaceToFamistudio(m, 0, 0x2000);
    const mu = song.music;
    const base = r16(mu, 1) - (1 + 2 + 2 + 2 + 6 * 2 + 4);
    const expAt = r16(mu, 3) - base;
    const envs: number[][] = [];
    for (let k = 0; k < (song.sizes.header - expAt) / 16; k++) {
      envs.push(volEnv(mu, r16(mu, expAt + k * 16) - base, true));
    }
    // Order 0 row 6: "Intro" macro [16,20,23,26,14,9,1,2,3,...] stays raw 0-32 (no bake); the channel volume C = 31 goes
    // to opcode $61 and the player plays floor(C * M / 32) (fds.cpp VOL_SCALE_LINEAR), so a later 30 under the same macro
    // gives Furnace's 24 at M = 26 (a baked 31-envelope played 25).
    expect(envs.map((v) => String(v.slice(0, 8)))).toContain(String([16, 20, 23, 26, 14, 9, 1, 2]));
    expect([...mu].some((b, i) => b === 0x61 && mu[i + 1] === 31)).toBe(true);
  });

  it('expands pre-245 LFO macros on the 10-bit Furnace position (infinity.fur Arp duty and volume)', () => {
    const lfo = (low: number, high: number, speed: number, wave: number, phase: number): number[] => {
      const data = new Array(16).fill(0);
      Object.assign(data, { 0: low, 1: high, 11: speed, 12: wave, 13: phase });
      const mac = { code: 0, type: 4, data, length: 16, loop: 255, release: 255, mode: 0, speed: 1, delay: 0 } as unknown as Parameters<typeof expandProcMacro>[0];
      const out = expandProcMacro(mac, 197);
      expect(out.loop).toBe(0);
      return out.data.slice(0, 8);
    };
    // Furnace dev258 -vgmout pulse1 frame 314: duty still 2 (0.6.8.3 played 2,1,1,1,2,2,2; dev258 converts the speed on load).
    expect(lfo(1, 2, 192, 0, 416)).toEqual([2, 2, 2, 1, 1, 1, 1, 1]);
    // saw volume, inst 8 "Arp 2": macro 10,10,11 then wraps to the bottom
    expect(lfo(6, 11, 128, 1, 600).slice(0, 4)).toEqual([10, 10, 11, 6]);
  });

  it('writes the FDS note table Furnace dev258 plays (pitchTable.cpp: one rounded octave, shifted)', async () => {
    const song = furnaceToFamistudio(await load(fur), 0, 0x2000);
    const meta = JSON.parse(readFileSync(path.join(ROOT, 'public/nes/famistudio/player-fds.json'), 'utf8')) as FamistudioMeta;
    const player = new Uint8Array(readFileSync(path.join(ROOT, 'public/nes/famistudio/player-fds.bin')));
    const tableAt = Buffer.from(player).indexOf(readFileSync(path.join(ROOT, 'third-party/famistudio/NoteTables/famistudio_fds_note_table_lsb.bin')));
    const entry = (rom: Uint8Array, i: number): number => rom[tableAt + i] | (rom[tableAt + 97 + i] << 8);
    expect([tableAt > 0, entry(player, 70), entry(player, 77)]).toEqual([true, 1031, 1545]); // stock table rounds
    const rom = buildFamistudioRom(player, meta, { ...song, tuning: 440 });
    // Exact rounding gives 773 / 819 for E-3 / F-3; Furnace shifts a higher octave down and plays 772 / 818. 4630 clamps like fds.cpp.
    expect([65, 66, 70, 77, 96].map((i) => entry(rom, i))).toEqual([772, 818, 1031, 1545, 4095]);
  });

  it('packs the player image into a .fds side: header, disk info, four files, bypass boot file then a skipped pad file', async () => {
    const m = await load(fur);
    const song = furnaceToFamistudio(m, 0, 0x2000);
    const meta = JSON.parse(readFileSync(path.join(ROOT, 'public/nes/famistudio/player-fds.json'), 'utf8')) as FamistudioMeta;
    const prg = buildFamistudioRom(new Uint8Array(readFileSync(path.join(ROOT, 'public/nes/famistudio/player-fds.bin'))), meta, song, { title: 'infinity' });
    expect(prg.length).toBe(0x8000);
    expect(meta.musicAddr + meta.musicCap).toBe(0xdff6); // music follows the code and runs to the vectors (no DPCM in this song)
    expect(song.lossy.filter((l) => l.includes('to fit the'))).toEqual([]);
    const at = meta.musicAddr - 0x6000; // file offset = CPU address - $6000
    expect([...prg.slice(at, at + 16)]).toEqual([...song.music.slice(0, 16)]);
    const chr = new Uint8Array(readFileSync(path.join(ROOT, 'public/nes/screen.chr')));
    const fds = buildFamistudioFds(prg, chr);
    expect(fds.length).toBe(16 + FDS_SIDE_BYTES);
    expect([...fds.slice(0, 5)]).toEqual([0x46, 0x44, 0x53, 0x1a, 1]);
    const d = fds.subarray(16);
    expect(String.fromCharCode(...d.slice(1, 15))).toBe('*NINTENDO-HVC*');
    expect([d[0x19], d[56], d[57]]).toEqual([2, 0x02, 4]); // boot file code 2, block 2: four files
    let p = 58;
    let bootByte = -1;
    const files: Array<{ id: number; addr: number; size: number; type: number }> = [];
    for (let i = 0; i < 4; i++) {
      expect([d[p], d[p + 1]]).toEqual([0x03, i]);
      const f = { id: d[p + 2], addr: r16(d, p + 11), size: r16(d, p + 13), type: d[p + 15] };
      files.push(f);
      if (f.id === 2) bootByte = d[p + 17];
      expect(d[p + 16]).toBe(0x04);
      p += 17 + f.size;
    }
    expect(files).toEqual([
      { id: 0, addr: 0x6000, size: 0x8000, type: 0 }, { id: 1, addr: 0, size: chr.length, type: 1 }, { id: 2, addr: 0x2000, size: 1, type: 0 },
      { id: 3, addr: 0x6000, size: 0x400, type: 0 }, // id > boot id: read but not loaded, BIOS still busy at the next vblank
    ]);
    expect(bootByte).toBe(0x90); // PPU $2000 = $90: NMI on during load, NMI 3 runs fs_fdsboot
    expect(r16(prg, 0xdffa - 0x6000)).not.toBe(meta.nmiAddr); // NMI 3 points at the boot stub, not the music NMI
  });
});

describe('FDS vibrato pitch offset', () => {
  // The East frame 813: Furnace 04x8 on C-5 (FDS note 85 + Triangle Echo arp -12 = table index 73, period 1226) plays
  // 1251 1261 1251 1226 1202 1192 (dev258 interpolates its pitch table; the exact curve gives 1262); the ROM stayed at 1226.
  it('moves C-5 by the same frequency steps Furnace plays', () => {
    expect([44, 63, -44, -63].map((u) => 1226 + fdsPitchOffset(73, u))).toEqual([1251, 1261, 1202, 1192]);
  });
});

describe('FDS wave synth bake (fdsWaveSynthFrames)', () => {
  const flat = (v: number): number[] => Array(64).fill(v);
  const ws = (effect: number): FurnaceWaveSynth => ({ wave1: 0, wave2: 0, rateDivider: 1, effect, global: false, speed: 0, param1: 0, param2: 0 });
  // waveSynth.cpp effect 1 (invert), speed 0: one sample per frame, so every sample flips once per 64 frames; the state
  // after frame 0 comes back after 128 frames.
  it('inverts one sample per frame and loops after two passes', () => {
    const { frames, loop } = fdsWaveSynthFrames(ws(1), flat, undefined);
    expect(frames).toHaveLength(129);
    expect(loop).toBe(1);
    expect(frames[0].slice(0, 3)).toEqual([63, 0, 0]);
    expect(frames[63].every((v) => v === 63)).toBe(true);
    expect(frames[127].every((v) => v === 0)).toBe(true);
  });
  // No effect: the wave macro alone picks the output each frame; a macro without loop holds its last wave.
  it('follows the wave macro and holds its last value', () => {
    const { frames, loop } = fdsWaveSynthFrames(ws(0), (n) => flat(n * 10), { vals: [0, 1], loop: -1 });
    expect(frames.map((f) => f[0])).toEqual([0, 10, 10]);
    expect(loop).toBe(2);
  });
});

describe('wave index envelope (FDS / N163)', () => {
  // famistudio_do_fds_note_attack / _n163_ start the pointer at 1: byte 0 is the release lead, as for volume.
  it('carries the release lead byte', () => {
    expect(encodeEnvelope([0], -1, -1, 'wave')).toEqual([0x00, 192, 0x7f, 0x00, 0x02]);
    expect(encodeEnvelope([0, 1], -1, -1, 'wave')[0]).toBe(0x00);
  });
});

describe('FDS vibrato depth and arpeggio (The East.fur, FDS channel only)', () => {
  /** SYNTHETIC FIXTURE (in memory): The East with every channel emptied except FDS order 0, which plays the song's highest FDS
   *  note (table index 92) on row 0 and a 0448 vibrato on row 4 without a note. `arp`: the instrument holds arp -24 (index 72, like Cool Bass). */
  const build = async (arp: boolean): Promise<Uint8Array> => {
    const m = await load('public/data/songs/furnace/nes/The East.fur');
    const s = m.subsongs[0], fdsCells = [...m.patterns].filter(([k]) => k.startsWith('0_5_')).flatMap(([, p]) => p.rows);
    const top = fdsCells.filter((c) => c.note >= 1 && c.note <= 12 && c.instrument >= 0).reduce((a, c) => (c.note + 12 * c.octave > a.note + 12 * a.octave ? c : a));
    const empty = { ...top, note: 0, octave: 0, instrument: -1, volume: -1, effects: [] };
    const ins = m.instruments.length;
    const base = m.instruments[top.instrument];
    const macros = base.macros.filter((x) => x.code !== 1 && x.code !== 4);
    if (arp) macros.push({ code: 1, length: 1, loop: 255, release: 255, mode: 0, type: 0, delay: 0, speed: 1, data: [-24] });
    const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].map(([k, p]) => [k, { ...p, rows: p.rows.map((_, r) =>
      k !== `0_5_${s.orders[5][0]}` ? empty : r === 0 ? { ...top, instrument: ins, volume: -1, effects: [] } : r === 4 ? { ...empty, effects: [{ type: 0x04, value: 0x48 }] } : empty) }]));
    const song = furnaceToFamistudio({ ...m, patterns, instruments: [...m.instruments, { ...base, macros }] }, 0, 0x2000);
    return song.music.slice(song.sizes.header + song.sizes.samples, song.sizes.header + song.sizes.samples + song.sizes.envelopes);
  };
  /** FDS table indexes whose 0448 vibrato envelope (one 16-frame cycle per loop, unrolled to 16k frames) sits in `env`, sent
   *  absolute or as relative per-frame deltas; offsets mirror Furnace (vibUnits in famistudioSong.ts: 1/128 semitone at y=8). */
  const vibIdx = (env: Uint8Array, rel: boolean): number[] => {
    const u = (i: number): number => Math.trunc(((8 * Math.trunc(127 * Math.sin(2 * Math.PI * ((4 * (i + 1)) & 63) / 64)) * 15) >> 4) / 15);
    const hay = Buffer.from(env), out = new Set<number>();
    for (let idx = 1; idx <= 96; idx++) for (let len = 16; len <= 240; len += 16) {
      const vib = Array.from({ length: len }, (_, i) => fdsPitchOffset(idx, u(i)));
      const mg = rel ? mergeVibratoPitch(vib, { vals: [0], loop: -1, relative: false }, { add: () => {} }, vib.slice(0, 16)) : null;
      if (hay.indexOf(Buffer.from(mg ? encodeEnvelope(mg.deltas, mg.loop, -1, 'pitch', true) : encodeEnvelope(vib, 0, -1, 'pitch'))) >= 0) out.add(idx);
    }
    return [...out];
  };

  it('sends deep vibrato on a high FDS note as relative wide steps, not clamped to +-63', async () => {
    const env = await build(false), idx = vibIdx(env, true);
    expect(idx).toHaveLength(1);
    const u = (i: number): number => Math.trunc(((8 * Math.trunc(127 * Math.sin(2 * Math.PI * ((4 * (i + 1)) & 63) / 64)) * 15) >> 4) / 15);
    expect(Math.max(...Array.from({ length: 16 }, (_, i) => Math.abs(fdsPitchOffset(idx[0], u(i)))))).toBeGreaterThan(63);
    expect(vibIdx(env, false)).toEqual([]);
  }, 120000);

  it('takes the vibrato offset on the arpeggiated note, also on a 04xy row without a note', async () => {
    // The top note is index 102 (past B-8): without arp it clamps to 96; with arp -24 the driver plays 102 - 24 = 78.
    expect(vibIdx(await build(false), true)).toEqual([96]);
    expect(vibIdx(await build(true), false)).toEqual([78]); // depth at index 78 stays inside +-63: absolute envelope
  }, 120000);
});

describe('FDS instrument pitch macro under linear pitch (infinity.fur, FDS channel only)', () => {
  /** SYNTHETIC FIXTURE (in memory): infinity with every channel emptied except FDS order 0 row 0, which plays the song's first
   *  FDS note on a copy of its instrument whose only pitch macro is a held +12 (1/128 semitone, absolute). */
  it('converts the macro to frequency register steps on the note: E-5 1545 + 12 units plays 1553, not 1557', async () => {
    const m = await load('public/data/songs/furnace/nes/infinity.fur');
    const s = m.subsongs[0], key = `0_5_${s.orders[5][0]}`;
    const top = m.patterns.get(key)!.rows.find((c) => c.note >= 1 && c.note <= 12 && c.instrument >= 0)!;
    const empty = { ...top, note: 0, octave: 0, instrument: -1, volume: -1, effects: [] };
    const base = m.instruments[top.instrument];
    const macros = [...base.macros.filter((x) => x.code !== 1 && x.code !== 4), { code: 4, length: 1, loop: 255, release: 255, mode: 0, type: 0, delay: 0, speed: 1, data: [12] }];
    const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].map(([k, p]) => [k, { ...p, rows: p.rows.map((_, r) =>
      (k === key && r === 0 ? { ...top, instrument: m.instruments.length, volume: -1, effects: [] } : empty)) }]));
    const song = furnaceToFamistudio({ ...m, patterns, instruments: [...m.instruments, { ...base, macros }] }, 0, 0x2000);
    const env = Buffer.from(song.music.slice(song.sizes.header + song.sizes.samples, song.sizes.header + song.sizes.samples + song.sizes.envelopes));
    // The per-note override: one relative envelope stepping to fdsPitchOffset(index, 12) and holding it.
    const sent = (o: number): boolean => { const lt = loopPeriodicTail([o, ...new Array<number>(239).fill(0)]); return env.indexOf(Buffer.from(encodeEnvelope(lt.deltas, lt.loop, -1, 'pitch', true))) >= 0; };
    const offs = [...new Set(Array.from({ length: 96 }, (_, i) => fdsPitchOffset(i + 1, 12)))].filter(sent);
    expect(offs).toHaveLength(1);
    expect(offs[0]).toBeLessThan(12); // 12 = the raw macro value added to the register (the bug)
    expect(1545 + fdsPitchOffset(77, 12)).toBe(1553); // Furnace 0.6.8.3 capture, infinity frame 14 (Mesen2 played 1557)
  }, 120000);

  it('starts the ADSR pitch macro on the tick the row runs on under a virtual tempo (infinity 200/150, row at 13.5 runs on tick 14)', async () => {
    const song = furnaceToFamistudio(await load('public/data/songs/furnace/nes/infinity.fur'), 0, 0x2000);
    const env = Buffer.from(song.music.slice(song.sizes.header + song.sizes.samples, song.sizes.header + song.sizes.samples + song.sizes.envelopes));
    // Furnace 0.6.8.3 capture, FDS frames 14-19 (Intro, arp 7,0): 1553 1034 1032 1030 1028 1027 over table 1545 / 1031 / 1031...
    // = offsets +8 +3 +1 -1 -3 -4, then held. Reading the macro a tick ahead played 1550 1032 1030 1028 1027 (+5 +1 -1 -3 -4).
    const offs = [8, 3, 1, -1, -3, -4], deltas = offs.map((o, i) => o - (offs[i - 1] ?? 0));
    const lt = loopPeriodicTail([...deltas, ...new Array<number>(240 - deltas.length).fill(0)]);
    expect(env.indexOf(Buffer.from(encodeEnvelope(lt.deltas, lt.loop, -1, 'pitch', true)))).toBeGreaterThanOrEqual(0);
  }, 120000);

  /** SYNTHETIC FIXTURE (in memory): infinity with every channel emptied except FDS order 0: row 0 plays the song's first FDS
   *  note on a copy of its instrument whose pitch macro steps 0 -> +24 on tick 1 and holds; row 2 is a 03 porta note
   *  two semitones away (no attack). */
  it('keeps the pitch macro running across a 03 porta note: offset carried, not restarted at phase 0 (infinity FDS frame 3163)', async () => {
    const m = await load('public/data/songs/furnace/nes/infinity.fur');
    const s = m.subsongs[0], key = `0_5_${s.orders[5][0]}`;
    const top = m.patterns.get(key)!.rows.find((c) => c.note >= 1 && c.note <= 12 && c.instrument >= 0)!;
    const empty = { ...top, note: 0, octave: 0, instrument: -1, volume: -1, effects: [] };
    const base = m.instruments[top.instrument];
    const macros = [...base.macros.filter((x) => x.code !== 1 && x.code !== 4), { code: 4, length: 2, loop: 255, release: 255, mode: 0, type: 0, delay: 0, speed: 1, data: [0, 24] }];
    const dn = top.note <= 10 ? 2 : -2;
    const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].map(([k, p]) => [k, { ...p, rows: p.rows.map((_, r) =>
      (k === key && r === 0 ? { ...top, instrument: m.instruments.length, volume: -1, effects: [] }
        : k === key && r === 2 ? { ...top, note: top.note + dn, instrument: -1, volume: -1, effects: [{ type: 0x03, value: 0x40 }] } : empty)) }]));
    const song = furnaceToFamistudio({ ...m, patterns, instruments: [...m.instruments, { ...base, macros }] }, 0, 0x2000);
    const env = Buffer.from(song.music.slice(song.sizes.header + song.sizes.samples, song.sizes.header + song.sizes.samples + song.sizes.envelopes));
    // The driver keeps the running offset (+24 on the old note) across 0x49: the porta envelope only moves it to +24 on the
    // new note and holds. Restarting at phase 0 sent 0 then +24 on top of the carried offset (twice the macro).
    const sent = (k: number): boolean => {
      const lt = loopPeriodicTail([fdsPitchOffset(k + dn, 24) - fdsPitchOffset(k, 24), ...new Array<number>(239).fill(0)]);
      return env.indexOf(Buffer.from(encodeEnvelope(lt.deltas, lt.loop, -1, 'pitch', true))) >= 0;
    };
    expect(Array.from({ length: 90 }, (_, i) => i + 3).some(sent)).toBe(true);
  }, 120000);

  it('starts a second 03 porta envelope from the offset the first one inherited (infinity FDS frames 3324-3334, -1)', async () => {
    const m = await load('public/data/songs/furnace/nes/infinity.fur');
    const s = m.subsongs[0], key = `0_5_${s.orders[5][0]}`;
    const top = m.patterns.get(key)!.rows.find((c) => c.note >= 1 && c.note <= 12 && c.instrument >= 0)!;
    const empty = { ...top, note: 0, octave: 0, instrument: -1, volume: -1, effects: [] };
    const base = m.instruments[top.instrument];
    const macros = [...base.macros.filter((x) => x.code !== 1 && x.code !== 4), { code: 4, length: 2, loop: 255, release: 255, mode: 0, type: 0, delay: 0, speed: 1, data: [0, 24] }];
    const dn = top.note <= 10 ? 2 : -2;
    const porta = (note: number) => ({ ...top, note, instrument: -1, volume: -1, effects: [{ type: 0x03, value: 0x40 }] });
    const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].map(([k, p]) => [k, { ...p, rows: p.rows.map((_, r) =>
      (k === key && r === 0 ? { ...top, instrument: m.instruments.length, volume: -1, effects: [] }
        : k === key && r === 2 ? porta(top.note + dn) : k === key && r === 4 ? porta(top.note) : empty)) }]));
    const song = furnaceToFamistudio({ ...m, patterns, instruments: [...m.instruments, { ...base, macros }] }, 0, 0x2000);
    const env = Buffer.from(song.music.slice(song.sizes.header + song.sizes.samples, song.sizes.header + song.sizes.samples + song.sizes.envelopes));
    // Note k (+24) -> porta k+dn: the driver's offset ends at off(k+dn). The second porta back to k must step by off(k) - off(k+dn);
    // taking the first porta envelope's own sum (off(k+dn) - off(k)) as the running offset left it off(k) high/low (1 on infinity).
    const has = (d: number): boolean => { const lt = loopPeriodicTail([d, ...new Array<number>(239).fill(0)]); return env.indexOf(Buffer.from(encodeEnvelope(lt.deltas, lt.loop, -1, 'pitch', true))) >= 0; };
    const ok = (k: number): boolean => fdsPitchOffset(k, 24) !== 0 && has(fdsPitchOffset(k + dn, 24) - fdsPitchOffset(k, 24)) && has(fdsPitchOffset(k, 24) - fdsPitchOffset(k + dn, 24));
    expect(Array.from({ length: 90 }, (_, i) => i + 3).some(ok)).toBe(true);
  }, 120000);

  /** SYNTHETIC FIXTURE (in memory): as above, but the row 2 porta is 03 40 over six semitones (768 units at 256 per tick). */
  it('folds a multi-tick 03 porta into the pitch-macro envelope instead of a 0x50 slide capped at 127 (infinity FDS frames 3315, 3319-3323)', async () => {
    const m = await load('public/data/songs/furnace/nes/infinity.fur');
    const s = m.subsongs[0], key = `0_5_${s.orders[5][0]}`;
    const top = m.patterns.get(key)!.rows.find((c) => c.note >= 1 && c.note <= 12 && c.instrument >= 0)!;
    const empty = { ...top, note: 0, octave: 0, instrument: -1, volume: -1, effects: [] };
    const base = m.instruments[top.instrument];
    const macros = [...base.macros.filter((x) => x.code !== 1 && x.code !== 4), { code: 4, length: 2, loop: 255, release: 255, mode: 0, type: 0, delay: 0, speed: 1, data: [0, 24] }];
    const dn = top.note <= 6 ? 6 : -6, sg = -Math.sign(dn);
    const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].map(([k, p]) => [k, { ...p, rows: p.rows.map((_, r) =>
      (k === key && r === 0 ? { ...top, instrument: m.instruments.length, volume: -1, effects: [] }
        : k === key && r === 2 ? { ...top, note: top.note + dn, instrument: -1, volume: -1, effects: [{ type: 0x03, value: 0x40 }] } : empty)) }]));
    const song = furnaceToFamistudio({ ...m, patterns, instruments: [...m.instruments, { ...base, macros }] }, 0, 0x2000);
    const env = Buffer.from(song.music.slice(song.sizes.header + song.sizes.samples, song.sizes.header + song.sizes.samples + song.sizes.envelopes));
    // The row plays the target note; the envelope carries the distance still to go (512, 256, 0 units, one tick per frame)
    // plus the macro, starting from the driver's carried offset. The 0x50 slide moved at most 63 register units per frame.
    const sent = (k: number): boolean => {
      const offs = Array.from({ length: 4 }, (_, t) => fdsPitchOffset(k + dn, 24 + sg * Math.max(0, 768 - 256 * (t + 1))));
      const deltas = offs.map((o, i) => o - (i ? offs[i - 1] : fdsPitchOffset(k, 24)));
      const lt = loopPeriodicTail([...deltas, ...new Array<number>(240 - deltas.length).fill(0)]);
      return env.indexOf(Buffer.from(encodeEnvelope(lt.deltas, lt.loop, -1, 'pitch', true))) >= 0;
    };
    expect(Array.from({ length: 90 }, (_, i) => i + 3).some(sent)).toBe(true);
  }, 120000);

  /** SYNTHETIC FIXTURE (in memory): the same 03 40 porta under a pitch macro on pulse 2 (2A03, linear pitch). */
  it('folds a multi-tick 03 porta into the pitch-macro envelope on pulse too (infinity pulse2 frame 2379: 03 8F, 0x50 capped 337 -> 273, Furnace 260)', async () => {
    const m = await load('public/data/songs/furnace/nes/infinity.fur');
    const s = m.subsongs[0], key = `0_1_${s.orders[1][0]}`;
    const top = { ...m.patterns.get(key)!.rows[0], note: 5, octave: 3, instrument: 0 };
    const empty = { ...top, note: 0, octave: 0, instrument: -1, volume: -1, effects: [] };
    const base = m.instruments[0];
    const macros = [...base.macros.filter((x) => x.code !== 1 && x.code !== 4), { code: 4, length: 2, loop: 255, release: 255, mode: 0, type: 0, delay: 0, speed: 1, data: [0, 24] }];
    const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].map(([k, p]) => [k, { ...p, rows: p.rows.map((_, r) =>
      (k === key && r === 0 ? { ...top, instrument: m.instruments.length, volume: -1, effects: [] }
        : k === key && r === 2 ? { ...top, octave: 3, note: 11, instrument: -1, volume: -1, effects: [{ type: 0x03, value: 0x40 }] } : empty)) }]));
    const song = furnaceToFamistudio({ ...m, patterns, instruments: [...m.instruments, { ...base, macros }] }, 0, 0x2000);
    const env = Buffer.from(song.music.slice(song.sizes.header + song.sizes.samples, song.sizes.header + song.sizes.samples + song.sizes.envelopes));
    // Period offset of 1/128-semitone units u on note k (NTSC, the song's A-4), as Furnace rounds note + slide + macro once.
    const raw = (k: number): number => 1789773 / (16 * (m.tuning || 440) * 2 ** ((k - 46) / 12));
    const off = (k: number, u: number): number => Math.round(raw(k) * 2 ** (-u / 1536)) - 1 - Math.max(1, Math.round(raw(k)) - 1);
    // Any note pair six semitones apart: the envelope runs from the carried offset on the start note to the target.
    const sent = (k: number): boolean => {
      const offs = Array.from({ length: 4 }, (_, t) => off(k + 6, 24 - Math.max(0, 768 - 256 * (t + 1))));
      const deltas = offs.map((o, i) => o - (i ? offs[i - 1] : off(k, 24)));
      const lt = loopPeriodicTail([...deltas, ...new Array<number>(240 - deltas.length).fill(0)]);
      return env.indexOf(Buffer.from(encodeEnvelope(lt.deltas, lt.loop, -1, 'pitch', true))) >= 0;
    };
    expect(Array.from({ length: 80 }, (_, i) => i + 3).some(sent)).toBe(true);
  }, 120000);
});

describe('FDS linear-pitch slide (infinity.fur order 6 row 9, E1 81 on E-3)', () => {
  /** SYNTHETIC FIXTURE (in memory): infinity with every channel emptied except FDS order 0 row 0, the song's first FDS note
   *  with E1 A2 on a copy of its instrument whose only pitch macro is a held +12 (1/128 semitone). */
  it('merges a fast E1 slide into the pitch-macro envelope: offsets of note + slide + macro, not a 0x50 step capped at 127', async () => {
    // infinity FDS frames 979 / 998: E1 A2 needs ~67 register units per frame, the 0x50 step tops out at 63.5.
    const m = await load('public/data/songs/furnace/nes/infinity.fur');
    const s = m.subsongs[0], key = `0_5_${s.orders[5][0]}`;
    const top = m.patterns.get(key)!.rows.find((c) => c.note >= 1 && c.note <= 12 && c.instrument >= 0)!;
    const empty = { ...top, note: 0, octave: 0, instrument: -1, volume: -1, effects: [] };
    const base = m.instruments[top.instrument];
    const macros = [...base.macros.filter((x) => x.code !== 1 && x.code !== 4), { code: 4, length: 1, loop: 255, release: 255, mode: 0, type: 0, delay: 0, speed: 1, data: [12] }];
    const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].map(([k, p]) => [k, { ...p, rows: p.rows.map((_, r) =>
      (k === key && r === 0 ? { ...top, instrument: m.instruments.length, volume: -1, effects: [{ type: 0xe1, value: 0xa2 }] } : empty)) }]));
    const song = furnaceToFamistudio({ ...m, patterns, instruments: [...m.instruments, { ...base, macros }] }, 0, 0x2000);
    const env = Buffer.from(song.music.slice(song.sizes.header + song.sizes.samples, song.sizes.header + song.sizes.samples + song.sizes.envelopes));
    // Frame f: slide min(256, 160 (f + 1)) units (x = 10: 10 * 4 * pitchSlideSpeed 4 per tick, on the row tick too) + macro 12,
    // rounded once on the note (A-3, 70; E-3 = 65).
    const offs = Array.from({ length: 240 }, (_, f) => fdsPitchOffset(70, 12 + Math.min(256, 160 * (f + 1))));
    expect(offs[0] - fdsPitchOffset(70, 12)).toBeGreaterThan(63); // frame 0 slide step beyond one 0x50 step (frame 1 hits the 256 cap)
    const lt = loopPeriodicTail(offs.map((o, i) => o - (offs[i - 1] ?? 0)));
    expect(env.indexOf(Buffer.from(encodeEnvelope(lt.deltas, lt.loop, -1, 'pitch', true)))).toBeGreaterThanOrEqual(0);
  }, 120000);
  it('slides on the FDS frequency curve and lands on the target on the row tick: E-3 772 -> F-3 818', () => {
    // Furnace 0.6.8.3 capture, FDS frames 958-959: 762 then 807 = exact E-3 773 / F-3 819 under the LFO pitch macro's -11/-12
    // (1 semitone per tick); dev258's table holds 772 / 818. Before the fix the slide was dropped under linear pitch and the channel held E-3.
    const furAt = (u: number): number => furnaceTableFreq(65, 0, 440, 315000000 / 88 / 2) + fdsPitchOffset(65, u);
    expect([furAt(0), furAt(128)]).toEqual([772, 818]);
    const [step, curveErr] = bestSlideStep({ rawFrom: 0, furAt, fromPeriod: 772, toPeriod: 818, unitsPerTick: 128, totalUnits: 128, dirUp: true, furPitch: 0, fsOffset: 0, frames: 6, perTick: 1, guess: 92 });
    expect(step).toBeGreaterThanOrEqual(92); // 2 * (819 - 773) half-units: reached on the first frame
    expect(curveErr).toBe(0);
  });
});

describe('FDS note past B-8 brought back by the instrument arp (The East.fur, Cool Bass arp -24)', () => {
  it('keeps C-6 + 24 = 97 for the driver to add arp -24 (table 73 = 1226), not clamped to 96 (1157, frames 4452-4775)', async () => {
    const m = await load('public/data/songs/furnace/nes/The East.fur');
    const song = furnaceToFamistudio(m, 0, 0x2000);
    expect(song.lossy.some((l) => l.includes('(clamped)'))).toBe(false);
  });
});

describe('FDS channel volume at the song loop (The East.fur, loop B04 into order 4)', () => {
  it('enters the loop target with the $61 channel volume of both passes (start: 16, song end: 32), so it sends $61 16 again', async () => {
    // Order 4 row 3 sets volume 16. From the song start C is already 16 (order 3), from the song end it is 32 (orders 11-14):
    // the loop-target bytes must send $61 16 before the first note, not reuse the first pass's bytes without it (ROM frames 5769+).
    const m = await load('public/data/songs/furnace/nes/The East.fur');
    const song = furnaceToFamistudio(m, 0, 0x2000);
    const mu = song.music, base = r16(mu, 1) - (1 + 2 + 2 + 2 + 6 * 2 + 4);
    const at = song.sizes.header + song.sizes.samples + song.sizes.envelopes + song.sizes.streams.slice(0, 5).reduce((a, b) => a + b, 0);
    const end = at + song.sizes.streams[5];
    expect(mu[end - 3]).toBe(0x42); // FDS stream ends on the loop jump
    let p = r16(mu, end - 2) - base;
    const seen: number[] = [];
    while (seen.length < 16 && mu[p] !== 0x40) { // up to the first note (0x40 nn)
      if (mu[p] === 0x41) { p = r16(mu, p + 2) - base; continue; } // follow a reference (0x41 len lo hi)
      seen.push(mu[p++]);
    }
    expect(seen.some((b, i) => b === 0x61 && seen[i + 1] === 16)).toBe(true);
  });
});
