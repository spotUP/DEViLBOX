/**
 * The New Song wizard lists GoatTracker Ultra and its template opens in the
 * GoatTracker editor: openSong classifies a GTS .sng as 'goatTracker' and
 * loadSongFile hands goatTrackerSongBytes' result to the GTUltra engine. The
 * template is blank (no notes) and holds one sounding instrument, so keys play.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { listNewSongFormats, editorOfMode } from '@lib/formats/EditableFormatRegistry';
import '@lib/formats/EditableFormatRegistry.builtins';
import { goatTrackerSongBytes, parseGoatTrackerSng, GT_FIRSTNOTE, GT_REST, GT_WTBL } from '@lib/import/formats/GoatTrackerSid';
import { detectFormatFromContent } from '@lib/import/FormatRegistry';

describe('GoatTracker Ultra new song', () => {
  const entry = listNewSongFormats().find((f) => f.formatId === 'goattracker');

  it('is listed in the wizard and its format owns the GoatTracker editor', () => {
    expect(entry?.name).toBe('GoatTracker Ultra');
    expect(editorOfMode('goattracker')?.label).toBe('GoatTracker');
  });

  it('template opens as a blank GoatTracker song with a sounding instrument', () => {
    const bytes = new Uint8Array(readFileSync(join('public', entry!.template)));
    expect(detectFormatFromContent('goattracker.sng', bytes)?.key).toBe('goatTracker');
    expect(goatTrackerSongBytes('goattracker.sng', bytes)).toBe(bytes);
    const song = parseGoatTrackerSng(bytes)!;
    const notes = song.patterns.flat().filter((r) => r[0] >= GT_FIRSTNOTE && r[0] < GT_REST);
    expect(notes).toEqual([]);
    const ins = song.instruments[1];
    expect(ins.ptr[0]).toBe(1);
    expect(song.tables[GT_WTBL].left[0] & 0xf0).toBeTruthy(); // first wave step selects a waveform
  });
});
