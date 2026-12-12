import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseMODFile } from '@lib/import/formats/MODParser';
import { exportSongToMOD } from '../modExport';

describe('MOD export keeps the header the file had', () => {
  // FLT4 tag, restart position 13, an empty sample slot with volume 64.
  const src = new Uint8Array(readFileSync('public/data/songs/audio-sculpture/Forni/m.mod'));
  it('unedited export equals the source', async () => {
    const song = await parseMODFile(src.buffer.slice(0) as ArrayBuffer, 'm.mod');
    const out = new Uint8Array(await (await exportSongToMOD(song, { bakeSynths: true })).blob.arrayBuffer());
    expect(out.length).toBe(src.length);
    expect(out.every((v, i) => v === src[i])).toBe(true);
  });

  // Octalyser CD81: 8 channels. The writer defaulted to 4 (M.K.), dropping channels 5-8 of every pattern.
  it('an 8-channel module keeps its tag and all 8 channels', async () => {
    const raw = new Uint8Array(readFileSync('public/data/songs/octalyser/follow me to hell.mod'));
    const song = await parseMODFile(raw.buffer.slice(0) as ArrayBuffer, 'follow me to hell.mod');
    const out = new Uint8Array(await (await exportSongToMOD(song, { bakeSynths: true })).blob.arrayBuffer());
    expect(String.fromCharCode(...out.subarray(1080, 1084))).toBe('CD81');
    const back = await parseMODFile(out.buffer.slice(0) as ArrayBuffer, 'back.mod');
    expect(back.numChannels).toBe(8);
    const cells = (s: typeof song) => JSON.stringify(s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument, r.effTyp, r.eff]))));
    expect(cells(back)).toBe(cells(song));
  });
});
