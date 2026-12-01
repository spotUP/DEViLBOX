import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import { buildFamistudioRom, encodeEnvelope, expandProcMacro, famistudioPlayerName, fdsPitchOffset, fdsWaveSynthFrames, furnaceToFamistudio, mergeVibratoPitch, FDS_SYSTEM, type FamistudioMeta, type FurnaceWaveSynth } from '../famistudioSong';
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
    expect(song.lossy).toContain('FDS tuning (the player FDS note table is not retuned): 1');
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
      // Volume envelope in 0-15 units (the player doubles it; a value past 15 corrupts the volume-track nibble). Read up to the envelope's end marker (volEnv).
      const vals = volEnv(mu, r16(rec, 0) - base);
      expect(vals.every((v) => v >= 0 && v <= 15), `record ${k} vol envelope ${vals}`).toBe(true);
      const mod = r16(rec, 11) - base;
      expect([...mu.slice(mod, mod + 32)].every((v) => v < 8)).toBe(true); // fds.cpp: modTable & 7
      const tbl = r16(rec, 9) - base, wave = r16(mu, tbl) - base;
      const smp = [...mu.slice(wave, wave + 64)];
      expect(smp.every((v) => v <= 63)).toBe(true);
      expect(new Set(smp).size).toBeGreaterThan(1); // a real wave, not silence
    }
  });

  it('bakes the FDS channel volume in the 0-32 domain once (fds.cpp VOL_SCALE_LINEAR_BROKEN(C, M, 32)), then halves for the player', async () => {
    const m = await load(fur);
    const song = furnaceToFamistudio(m, 0, 0x2000);
    const mu = song.music;
    const base = r16(mu, 1) - (1 + 2 + 2 + 2 + 6 * 2 + 4);
    const expAt = r16(mu, 3) - base;
    const envs: number[][] = [];
    for (let k = 0; k < (song.sizes.header - expAt) / 16; k++) {
      envs.push(volEnv(mu, r16(mu, expAt + k * 16) - base, true));
    }
    // Order 0 row 6: "Intro" macro [16,20,23,26,14,9,1,2,3,...] at C = 31 -> min(15, floor(31 * M / 32) >> 1), runs collapsed
    // (first 8 values). Halving C first (round(31 / 2) = 15 = full) left the macro unbaked as M >> 1: 8,10,11,13,7,4,0,1.
    expect(envs.map((v) => String(v.slice(0, 8)))).toContain(String([7, 9, 11, 12, 6, 4, 0, 1]));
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
    // Furnace -vgmout pulse1 frames 312-318: duty 2,1,1,1,2,2,2 (was 2,2,2,1,1,1,1 before the fix)
    expect(lfo(1, 2, 192, 0, 416)).toEqual([2, 1, 1, 1, 2, 2, 2, 1]);
    // saw volume, inst 8 "Arp 2": macro 10,11,11 then wraps to the bottom
    expect(lfo(6, 11, 128, 1, 600).slice(0, 4)).toEqual([10, 11, 11, 6]);
  });

  it('packs the player image into a .fds side: header, disk info, four files, bypass boot file then a skipped pad file', async () => {
    const m = await load(fur);
    const song = furnaceToFamistudio(m, 0, 0x2000);
    const meta = JSON.parse(readFileSync(path.join(ROOT, 'public/nes/famistudio/player-fds.json'), 'utf8')) as FamistudioMeta;
    const prg = buildFamistudioRom(new Uint8Array(readFileSync(path.join(ROOT, 'public/nes/famistudio/player-fds.bin'))), meta, song, { title: 'infinity' });
    expect(prg.length).toBe(0x8000);
    expect([...prg.slice(0, 16)]).toEqual([...song.music.slice(0, 16)]); // music at $6000 = file offset 0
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
  // 1251 1262 1251 1226 1202 1192; the ROM stayed at 1226.
  it('moves C-5 by the same frequency steps Furnace plays', () => {
    expect([44, 63, -44, -63].map((u) => 1226 + fdsPitchOffset(73, u))).toEqual([1251, 1262, 1202, 1192]);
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
    const top = vibIdx(await build(false), true)[0];
    expect(vibIdx(await build(true), false)).toEqual([top - 24]); // depth at index top-24 stays inside +-63: absolute envelope
  }, 120000);
});
