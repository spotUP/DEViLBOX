/**
 * MED-POSLIST-DOUBLE (owner 2026-12-10, med.sadman): the order sidebar left of the pattern editor showed the song
 * positions doubled. The order itself is right (36 positions = the file's MMD1 playseq); each row printed its position
 * index above its pattern index, so the 17 leading positions that play their own-numbered block read 00 00, 01 01 ...
 * XM-POSITION bug 3 (owner 2026-12-16, dope.xm): rows whose position differs from the pattern still stacked two
 * numbers, so every row read as two positions. Each row is now one line, FT2 style: position index, then pattern.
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

  it('lists each position once, in the file play sequence, as one line of position then pattern', () => {
    const b = readFileSync(FILE);
    const song = parseMEDFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, 'med.sadman');
    const playseq = filePlayseq(b);
    expect(playseq.length).toBe(36);
    expect(song.songPositions).toEqual(playseq);

    useTrackerStore.setState({ patterns: song.patterns, patternOrder: song.songPositions, currentPositionIndex: 0 });
    const { container } = render(<PatternOrderSidebar />);
    const buttons = [...container.querySelectorAll('button[title^="Pos "]')];
    const pad = (n: number) => String(n).padStart(2, '0');
    expect(buttons.map((el) => el.textContent)).toEqual(playseq.map((pat, pos) => pad(pos) + pad(pat)));
    // One line: no block-level children stacking the numbers, both numbers inline in one flex row
    for (const b of buttons) {
      expect(b.querySelector('div:not(.absolute)')).toBeNull();
      expect(b.querySelectorAll(':scope > span.flex > span')).toHaveLength(2);
    }
  });
});
