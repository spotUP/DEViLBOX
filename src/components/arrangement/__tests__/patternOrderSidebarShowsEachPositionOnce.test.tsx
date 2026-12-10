/**
 * MED-POSLIST-DOUBLE (owner 2026-12-10, med.sadman): the order sidebar left of the pattern editor showed the song
 * positions doubled. The order itself is right (36 positions = the file's MMD1 playseq); each row printed its position
 * index above its pattern index, so the 17 leading positions that play their own-numbered block read 00 00, 01 01 ...
 * A row now shows the position index only where it differs from the pattern it plays.
 *
 * Reachability: the real file goes through parseMEDFile, its songPositions are set as the tracker store's
 * patternOrder (applySong's order) and the real PatternOrderSidebar renders from that store.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseMEDFile } from '@/lib/import/formats/MEDParser';
import { useTrackerStore } from '@stores/useTrackerStore';
import { PatternOrderSidebar } from '@components/arrangement/PatternOrderSidebar';

const FILE = resolve(__dirname, '../../../../public/data/songs/octamed-mmd0/med.sadman');

/** MMD0/MMD1 MMD0song: 63 x 8-byte sample entries, numblocks u16, songlen u16, playseq[256]; song pointer at 8. */
function filePlayseq(b: Buffer): number[] {
  const so = b.readUInt32BE(8) + 63 * 8;
  return [...b.subarray(so + 4, so + 4 + b.readUInt16BE(so + 2))];
}

describe('med.sadman order sidebar', () => {
  afterEach(cleanup);

  it('lists each position once, in the file play sequence, with one number where position and pattern match', () => {
    const b = readFileSync(FILE);
    const song = parseMEDFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, 'med.sadman');
    const playseq = filePlayseq(b);
    expect(playseq.length).toBe(36);
    expect(song.songPositions).toEqual(playseq);

    useTrackerStore.setState({ patterns: song.patterns, patternOrder: song.songPositions, currentPositionIndex: 0 });
    const { container } = render(<PatternOrderSidebar />);
    const rows = [...container.querySelectorAll('button[title^="Pos "]')].map((el) => el.textContent);
    const pad = (n: number) => String(n).padStart(2, '0');
    expect(rows).toEqual(playseq.map((pat, pos) => (pat === pos ? pad(pat) : pad(pos) + pad(pat))));
  });
});
