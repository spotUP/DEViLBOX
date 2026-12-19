/**
 * The app's load entry point (parseModuleToSong) hands every MAX.* song to
 * MaximumEffectParser: the same grid, or the parser's own notice for the two
 * damaged files, never a UADE scan grid.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseModuleToSong } from '@lib/import/parseModuleToSong';
import { detectFormatFromContent } from '@lib/import/FormatRegistry';
import { parseMaximumEffectFile } from '@lib/import/formats/MaximumEffectParser';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const DIR = resolve(process.cwd(), 'public/data/songs/maximum-effect');
const FILES = readdirSync(DIR).filter((f) => f.startsWith('MAX.'));
const cells = (song: TrackerSong) => song.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument, r.effTyp, r.eff, r.effTyp2, r.eff2])));

describe('MAX.* load path reaches MaximumEffectParser', () => {
  it('finds the corpus', () => expect(FILES.length).toBe(14));

  it.each(FILES)('%s', async (name) => {
    const raw = new Uint8Array(readFileSync(resolve(DIR, name)));
    expect(detectFormatFromContent(name, raw)?.key).toBe('maximumEffect');
    const song = await parseModuleToSong(new File([raw], name));
    const direct = parseMaximumEffectFile(raw.slice().buffer, name);
    expect(song.gridUnmatchedReason).toBe(direct.gridUnmatchedReason);
    expect(song.uadePatternLayout?.formatId).toBe(direct.uadePatternLayout?.formatId);
    expect(cells(song)).toEqual(cells(direct));
  });
});
