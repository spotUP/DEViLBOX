import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseHivelyFile } from '@/lib/import/formats/HivelyParser';
import { baselineOf } from '@/lib/song/gridBaseline';
import { migrateHivelyNoteNames } from '../index';

/** A grid saved before AHX / HVL cells carried HivelyTracker's names: every note is the file's byte. */
describe('a saved AHX / HVL grid of raw note bytes opens with the names HivelyTracker shows', () => {
  for (const file of ['ahx/amanda.ahx', 'hivelytracker/hexplosion.hvl']) it(file, () => {
    const b = readFileSync(`public/data/songs/${file}`);
    const song = parseHivelyFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, file);
    const saved = structuredClone(song.patterns);
    for (const p of saved) for (const ch of p.channels) for (const c of ch.rows) if (c.note) c.note -= 12;
    const baseline = baselineOf(saved);
    migrateHivelyNoteNames(saved, song.hivelyNative, baseline);
    expect(saved).toEqual(song.patterns);
    expect(baseline).toEqual(baselineOf(song.patterns));
    migrateHivelyNoteNames(saved, song.hivelyNative, baseline);
    expect(saved).toEqual(song.patterns);
  });
});
