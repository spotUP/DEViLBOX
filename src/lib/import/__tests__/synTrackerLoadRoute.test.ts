/**
 * The app's load entry point (parseModuleToSong) hands every .synmod to
 * SynTrackerParser. Owner test 2026-12-18: the file opened as a UADE scan grid
 * ("No pattern decoder for this format yet") in the scope view, because the
 * route waited on UADE's reported player name.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseModuleToSong } from '@lib/import/parseModuleToSong';
import { detectFormatFromContent } from '@lib/import/FormatRegistry';
import { parseSynTrackerFile } from '@lib/import/formats/SynTrackerParser';

const DIR = resolve(process.cwd(), 'public/data/songs/syntracker');
const FILES = readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.synmod'));

describe('.synmod load path reaches SynTrackerParser', () => {
  it('finds the corpus', () => expect(FILES.length).toBe(16));

  it.each(FILES)('%s', async (name) => {
    const raw = new Uint8Array(readFileSync(resolve(DIR, name)));
    expect(detectFormatFromContent(name, raw)?.key).toBe('uade_synmod');
    const song = await parseModuleToSong(new File([raw], name));
    const direct = parseSynTrackerFile(raw.slice().buffer, name);
    expect(song.gridUnmatchedReason).toBe(direct.gridUnmatchedReason);
    expect(song.gridUnmatchedReason ?? '').not.toMatch(/No pattern decoder/);
    expect(song.patterns.length).toBe(direct.patterns.length);
    expect(song.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument]))))
      .toEqual(direct.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument]))));
  });
});
