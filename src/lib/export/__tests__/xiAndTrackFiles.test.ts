/**
 * .xi, .xp and .xt are FastTracker 2's own files. The byte places checked here are those of ft2_inst_ed.c (saveInstr),
 * ft2_pattern_ed.c (savePattern, saveTrack); the real .xi files are the ones the app ships.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { InstrumentConfig } from '@typedefs/instrument';
import { EMPTY_CELL, type Pattern, type TrackerCell } from '@typedefs/tracker';
import { readXI } from '@lib/import/formats/XIParser';
import { patchXmInstruments, readXmInstrumentBodies } from '@lib/import/formats/xmInstrumentBody';
import { writeXI } from '../XIExporter';
import { placeXP, readXP, writeXP } from '../PatternExport';
import { placeXT, readXT, writeXT } from '../TrackExport';

const ROOT = resolve(__dirname, '../../../..');
const file = (path: string): ArrayBuffer => new Uint8Array(readFileSync(resolve(ROOT, path))).buffer;
const REAL_XI = execFileSync('git', ['ls-files', 'public/data/instruments/sunvox/instruments/**/*.xi'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n');

const kept = (i: InstrumentConfig) => {
  const m = i.metadata!;
  return {
    name: i.name, env: m.originalEnvelope, pan: m.panningEnvelope, vibrato: m.autoVibrato, fadeout: m.fadeout, map: m.sampleMap,
    playback: m.modPlayback,
    loop: [i.sample?.loop, i.sample?.loopStart, i.sample?.loopEnd, i.sample?.loopType],
    samples: m.multiSamples?.map((s) => [s.finetune, s.relativeNote, s.defaultVolume, s.panning, s.name, s.sample.loopStart, s.sample.loopEnd]),
  };
};

describe('.xi instrument files', () => {
  it('finds the real files', () => expect(REAL_XI.length).toBeGreaterThan(5));

  it.each(REAL_XI)('%s comes back the same after a save', async (path) => {
    const source = file(path);
    const first = readXI(source, 3);
    const saved = await writeXI(first);
    expect(kept(readXI(saved, 3))).toEqual(kept(first));
    // The note map and envelopes of the file itself, byte for byte (points past the count are unused).
    expect([...new Uint8Array(saved, 66, 96)]).toEqual([...new Uint8Array(source, 66, 96)]);
    const points = new Uint8Array(source)[66 + 192]!;
    expect([...new Uint8Array(saved, 162, points * 4)]).toEqual([...new Uint8Array(source, 162, points * 4)]);
  });

  it('adds the instrument tuning of a SunVox file to its samples', () => {
    const source = file(REAL_XI.find((f) => f.endsWith('/bass04.xi'))!);
    const view = new DataView(source);
    expect(view.getUint16(64, true)).toBe(0x5050);
    // Instrument finetune -20 at 275, sample finetune -20 at 298 + 13, sample relative note 20 at 298 + 16.
    expect([view.getInt8(275), view.getInt8(311), view.getInt8(314)]).toEqual([-20, -20, 20]);
    expect(readXI(source, 1).metadata!.modPlayback).toMatchObject({ finetune: -40, relativeNote: 20 });
    view.setInt8(275, -120);
    view.setUint8(274, 32);
    expect(readXI(source, 1).metadata!.modPlayback).toMatchObject({ finetune: -12, relativeNote: 19, defaultVolume: 32 });
    view.setUint8(312, 0x40);
    expect(() => readXI(source, 1)).toThrow('float or stereo');
  });

  it('refuses other files with a message', () => {
    expect(() => readXI(new ArrayBuffer(400), 1)).toThrow('not a FastTracker 2 instrument');
    expect(() => readXI(file(REAL_XI[0]!).slice(0, 320), 1)).toThrow();
  });
});

describe('edited envelopes in a real .xm', () => {
  const song = file('public/data/songs/xm/flo boarding - level 1.xm');

  it('changes the edited instrument only', () => {
    const before = readXmInstrumentBodies(song);
    expect(before.size).toBeGreaterThan(1);
    const [id, body] = [...before][0]!;
    expect(patchXmInstruments(song, [{ id, body }])).toBe(song);
    const volumeEnvelope = { enabled: true, points: [{ tick: 0, value: 10 }, { tick: 7, value: 60 }, { tick: 30, value: 0 }], sustainPoint: 1, loopStartPoint: null, loopEndPoint: null };
    const sampleMap = body.sampleMap.map(() => 0);
    const patched = patchXmInstruments(song, [{ id, body: { ...body, volumeEnvelope, sampleMap } }]);
    expect(patched.byteLength).toBe(song.byteLength);
    const after = readXmInstrumentBodies(patched);
    expect(after.get(id)!.volumeEnvelope).toMatchObject(volumeEnvelope);
    for (const [other, was] of before) if (other !== id) expect(after.get(other)).toEqual(was);
  });
});

const cell = (over: Partial<TrackerCell>): TrackerCell => ({ ...EMPTY_CELL, ...over });
const pattern = (rows: number, channels: number): Pattern => ({
  id: 'p', name: 'P', length: rows,
  channels: Array.from({ length: channels }, (_, c) => ({
    id: `c${c}`, name: `C${c}`, rows: Array.from({ length: rows }, (_, r) => (r === 2 ? cell({ note: 49 + c, instrument: 5, volume: 0x30, effTyp: 1, eff: 0x23 }) : cell({}))),
    muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
  })),
} as unknown as Pattern);

describe('.xp and .xt files', () => {
  it('writes FastTracker 2 bytes: version 1, the row count, five bytes a cell, 32 channels in a pattern', () => {
    const xp = writeXP(pattern(16, 4));
    expect(xp.length).toBe(4 + 16 * 32 * 5);
    expect([...xp.subarray(0, 4)]).toEqual([1, 0, 16, 0]);
    expect([...xp.subarray(4 + (2 * 32 + 1) * 5, 4 + (2 * 32 + 1) * 5 + 5)]).toEqual([50, 5, 0x30, 1, 0x23]);
    const xt = writeXT(3, pattern(16, 4));
    expect(xt.length).toBe(4 + 16 * 5);
    expect([...xt.subarray(4 + 2 * 5, 4 + 3 * 5)]).toEqual([52, 5, 0x30, 1, 0x23]);
  });

  it('reads them back into a pattern', () => {
    const source = pattern(16, 4);
    const target = pattern(64, 4);
    placeXP(target, readXP(writeXP(source).buffer), false);
    expect(target.length).toBe(16);
    expect(target.channels.every((c) => c.rows.length === 16)).toBe(true);
    expect(target.channels[1]!.rows[2]).toMatchObject({ note: 50, instrument: 5, volume: 0x30, effTyp: 1, eff: 0x23 });

    const kept64 = pattern(64, 4);
    placeXP(kept64, readXP(writeXP(source).buffer), true);
    expect(kept64.length).toBe(64);

    const track = pattern(8, 2);
    placeXT(track, 0, readXT(writeXT(3, source).buffer));
    expect(track.channels[0]!.rows).toHaveLength(8);
    expect(track.channels[0]!.rows[2]).toMatchObject({ note: 52, instrument: 5 });
    expect(track.channels[1]!.rows[2]).toMatchObject({ note: 50 });
  });

  it('refuses a file of another version or one cut short', () => {
    const xt = writeXT(0, pattern(16, 1));
    expect(() => readXT(xt.slice(0, 20).buffer)).toThrow();
    xt[0] = 9;
    expect(() => readXT(xt.buffer)).toThrow();
  });
});
