/**
 * A .jd Special FX song opens through the load path with its decoded grid (owner 2026-12-10, SPECIALFX-NO-PATTERN:
 * "i see an oscilloscope no pattern"). The router sent the .jd extension straight to UADE, so SpecialFXParser only
 * ran for the doda.* prefix; the browser got a UADE song with no pattern while the parser test built a grid.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const NAME = 'striker ingame.jd';

describe('Special FX .jd opens with its grid', { timeout: 120000 }, () => {
  it('parseModuleToSong runs SpecialFXParser and UADE plays the file', async () => {
    const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
    const bytes = readFileSync(join(__dirname, '../../../public/data/songs/special-fx', NAME));
    const song = await parseModuleToSong(new File([bytes], NAME));
    const notes = song.patterns.reduce((n, p) => n + p.channels.reduce((m, c) => m + c.rows.filter((r) => r.note > 0 && r.note < 97).length, 0), 0);
    expect(notes).toBeGreaterThan(0);
    expect(song.uadeEditableFileData).toBeDefined();
    const { editorModeOfSong } = await import('@/lib/formats/editorModeOfSong');
    expect(editorModeOfSong(song)).not.toBe('sc68');
  });
});
