// A song loaded from a non-MOD format exports as that format, or not at all: never a converted ProTracker MOD written as its
// "native" export. apb.dw (David Whittaker) came back as an empty 2108-byte MOD when its grid did not match the replayer walk:
// the parser keeps format 'MOD' and sets no layout, so the router's MOD writer took it.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { exportNativeSong } from '../nativeExportRouter';
import { songFormatId } from '@lib/formats/EditableFormatRegistry';

const ROOT = path.resolve(__dirname, '../../../..');
const apb = (): ArrayBuffer => new Uint8Array(readFileSync(path.join(ROOT, 'public/data/songs/david-whittaker/apb.dw'))).buffer;

const blankGrid = (): TrackerSong['patterns'] => [{
  id: 'pattern-0', name: 'Pattern 1', length: 64,
  channels: Array.from({ length: 4 }, (_, ch) => ({
    id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
    rows: Array.from({ length: 64 }, () => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 })),
  })),
}];

/** What DavidWhittakerParser returns when the grid is not matched to the replayer walk (opens in the scope view). */
const unmatchedSong = (extra: Partial<TrackerSong>): TrackerSong => ({
  name: 'apb', format: 'MOD', patterns: blankGrid(), instruments: [], songPositions: [0], songLength: 1, restartPosition: 0,
  numChannels: 4, initialSpeed: 6, initialBPM: 125, gridUnmatchedReason: 'the replayer could not walk the song', ...extra,
} as TrackerSong);

describe('native export never writes a converted MOD for a non-MOD song', () => {
  it('apb.dw with an unmatched grid carries its formatId and exports its own .dw bytes', async () => {
    const original = apb();
    const song = unmatchedSong({ davidWhittakerFileData: original.slice(0), uadeEditableFileData: original.slice(0), uadeEditableFileName: 'apb.dw' });
    expect(songFormatId(song)).toBe('davidWhittaker');
    const out = await exportNativeSong(song);
    expect(out).not.toBeNull();
    expect(out!.filename).toMatch(/\.dw$/);
    expect(out!.data.length).not.toBe(2108);
    expect(Buffer.from(out!.data).equals(Buffer.from(new Uint8Array(original)))).toBe(true);
  }, 30000);

  it('a layout-less MOD-tagged song holding its own module (sc68) gets no converted MOD', async () => {
    const song = unmatchedSong({ sc68FileData: apb() });
    const out = await exportNativeSong(song);
    expect(out?.filename ?? '').not.toMatch(/\.mod$/i);
  }, 30000);
});
