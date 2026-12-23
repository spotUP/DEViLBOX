/** Scream Tracker 3 songs with AdLib instruments, row by row against the libopenmpt that plays them. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compareGridWithLibopenmpt, effectDiffers } from '@/engine/libopenmpt/__tests__/libopenmptOracle';
import { s3mEncoder } from '@/engine/uade/encoders/S3MEncoder';
import { songStateAtMs } from '@/lib/tracker/timeToPosition';
import { timeOrderPositions } from '@/lib/tracker/orderWalk';
import { shimOpenMptScriptTag } from '@/lib/export/__tests__/openMptShim';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { PSA_FX } from '../commandStreamEffectGlyphs';
import { parseS3MFile } from '../S3MParser';
import { extendedGridToS3M, extendedS3MToGrid } from '../s3mExtendedEffect';

const DIR = 'public/data/songs/ad-lib/Screamtracker 3 AdLib';

describe('S3M AdLib grids against the player', () => {
  // [song, set-speed commands of 32 ticks and more, which have a command of their own]
  it.each([
    ['Barbatruc/authentic adlib attempt.s3m', 1],
    ['Marvin (DK)/popcorn mix.s3m', 0],
    ['Skaven/starport bbs introtune 2 v2.s3m', 0],
  ])('%s: positions, ticks, notes, instruments, volumes and commands', async (name, longSpeeds) => {
    const bytes = new Uint8Array(readFileSync(join(process.cwd(), DIR, name)));
    const r = await compareGridWithLibopenmpt(bytes, parseS3MFile(bytes.slice().buffer, name), (p, g) => {
      const note = p.note === 0 ? 0 : p.note >= 253 ? 97 : p.note - 12;
      const volume = p.volcmd === 1 ? 0x10 + p.volume : 0;
      if (note !== g.note || p.instrument !== g.instrument || volume !== g.volume) {
        return `player ${note} ${p.instrument} ${volume}, grid ${g.note} ${g.instrument} ${g.volume}`;
      }
      return effectDiffers(p, g);
    });
    expect(r.wrong).toEqual([]);
    expect(r.longSpeeds).toBe(longSpeeds);
    expect(r.notes).toBeGreaterThan(100);
  }, 120_000);

  it('shows Sxy as the Exy that does the same (OpenMPT ExtendedS3MtoMOD) and writes it back', () => {
    const pairs = [[0x11, 0x31], [0x23, 0x5B], [0x31, 0x41], [0x42, 0x72], [0x84, 0x84], [0xB3, 0x63], [0xC2, 0xC2], [0xD1, 0xD1], [0xE5, 0xE5]];
    for (const [s, e] of pairs) {
      expect(extendedS3MToGrid(s)).toBe(e);
      expect(extendedGridToS3M(e)).toBe(s);
    }
    // S5x, S6x, S7x, S9x, SAx and SFx have no Exy.
    for (const s of [0x51, 0x61, 0x71, 0x91, 0xA1, 0xF1]) expect(extendedS3MToGrid(s)).toBeNull();
  });

  const BARBATRUC = 'Barbatruc/authentic adlib attempt.s3m';
  const file = (): ArrayBuffer => new Uint8Array(readFileSync(join(process.cwd(), DIR, BARBATRUC))).slice().buffer;
  const converted = async (): Promise<TrackerSong> => {
    shimOpenMptScriptTag();
    return (await import('@/lib/import/wasm/OpenMPTConverter')).parseWithOpenMPT(file(), BARBATRUC);
  };
  const longSpeed = (song: TrackerSong) =>
    song.patterns[song.songPositions[44]].channels.map((c) => c.rows[7]).find((c) => c.effTyp === PSA_FX.speed);

  it.each([
    ['the soundlib import', converted],
    ['the native parser', async () => parseS3MFile(file(), BARBATRUC)],
  ])('%s keeps a set speed of 20h and above a speed, and shows the AdLib registers of the file', async (_name, load) => {
    const song = await load();
    const cell = longSpeed(song)!;
    expect(cell.eff).toBeGreaterThanOrEqual(0x20);

    const bytes = new Uint8Array(file()), view = new DataView(bytes.buffer);
    let adlib = 0;
    song.instruments.forEach((inst, i) => {
      const at = view.getUint16(0x60 + view.getUint16(0x20, true) + 2 * i, true) * 16;
      if (bytes[at] !== 2) return;
      adlib++;
      const o = inst.opl3!;
      expect(inst.synthType).toBe('OPL3');
      const op = (t: number, v: number, h: number, k: number, m: number): number => (t << 7) | (v << 6) | (h << 5) | (k << 4) | m;
      expect([
        op(o.op1Tremolo!, o.op1Vibrato!, o.op1SustainHold!, o.op1KSR!, o.op1Multi!), op(o.op2Tremolo!, o.op2Vibrato!, o.op2SustainHold!, o.op2KSR!, o.op2Multi!),
        (o.op1KSL! << 6) | (63 - o.op1Level!), (o.op2KSL! << 6) | (63 - o.op2Level!),
        (o.op1Attack! << 4) | o.op1Decay!, (o.op2Attack! << 4) | o.op2Decay!,
        (o.op1Sustain! << 4) | o.op1Release!, (o.op2Sustain! << 4) | o.op2Release!,
        o.op1Waveform!, o.op2Waveform!, (o.feedback! << 1) | o.connection!,
      ], `instrument ${i + 1}`).toEqual([...bytes.slice(at + 16, at + 24), bytes[at + 24] & 3, bytes[at + 25] & 3, bytes[at + 26] & 15]);
    });
    expect(adlib).toBe(10);
  }, 60_000);

  it('plays and saves the long speed as a speed', async () => {
    const song = parseS3MFile(file(), BARBATRUC);
    const eff = longSpeed(song)!.eff;
    const cell = { note: 0, instrument: 0, volume: 0, effTyp: PSA_FX.speed as number, eff, effTyp2: 0, eff2: 0 };
    const pattern = { ...song.patterns[0], length: 64, channels: [{ ...song.patterns[0].channels[0], rows: Array.from({ length: 64 }, (_, i) => (i ? { ...cell, effTyp: 0, eff: 0 } : cell)) }] };
    const two = { ...song, patterns: [pattern], songPositions: [0], songLength: 1, initialSpeed: 6, initialBPM: 125 };
    expect(songStateAtMs(two, 1)).toMatchObject({ speed: eff, bpm: 125 });
    expect(timeOrderPositions(two).endTick).toBe(64 * eff);

    const bytes = [...s3mEncoder.encodePattern([cell], 1)];
    expect(bytes.some((b, i) => b === 1 && bytes[i + 1] === eff)).toBe(true); // A, not T (20)

    shimOpenMptScriptTag();
    const { exportWithOpenMPT } = await import('@/lib/export/OpenMPTExporter');
    const { parseWithOpenMPT } = await import('@/lib/import/wasm/OpenMPTConverter');
    const out = await exportWithOpenMPT(two.patterns, [], [0], { format: 's3m', moduleName: 'long', songFormat: 'S3M' });
    const saved = parseS3MFile(await out.data.arrayBuffer(), 'long.s3m').patterns[0].channels[0].rows[0];
    const again = (await parseWithOpenMPT(await out.data.arrayBuffer(), 'long.s3m')).patterns[0].channels[0].rows[0];
    for (const c of [saved, again]) expect(c).toMatchObject({ effTyp: PSA_FX.speed, eff });
  }, 60_000);
});
