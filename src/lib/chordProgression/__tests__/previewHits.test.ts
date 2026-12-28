import { describe, expect, it } from 'vitest';
import { patternSnapshot, progressionPreviewHits } from '../planner';
import type { Progression } from '../theory';

const C_I_IV: Progression = {
  keyRoot: 0, scale: 'major',
  slots: [{ degree: 1, chordType: 'Major', rows: 4 }, { degree: 4, chordType: 'Major', rows: 4 }],
};

describe('progressionPreviewHits', () => {
  it('sustained: one hit per chord lasting the slot', () => {
    const hits = progressionPreviewHits(C_I_IV, { kind: 'sustained' });
    expect(hits.map((h) => [h.row, h.rows])).toEqual([[0, 4], [4, 4]]);
    expect(hits[0].notes).toEqual([49, 53, 56]);
  });

  it('retrigger and arpeggio follow the step', () => {
    expect(progressionPreviewHits(C_I_IV, { kind: 'retrigger', everyRows: 2 }).map((h) => h.row)).toEqual([0, 2, 4, 6]);
    const arp = progressionPreviewHits(C_I_IV, { kind: 'arpeggio', direction: 'up', stepRows: 1 });
    expect(arp.slice(0, 4).map((h) => h.notes[0])).toEqual([49, 53, 56, 49]);
    expect(arp.every((h) => h.notes.length === 1 && h.rows === 1)).toBe(true);
  });
});

describe('patternSnapshot', () => {
  it('copies rows, channels and note columns', () => {
    const snap = patternSnapshot(
      { length: 2, channels: [{ rows: [{ note: 1 }, { note: 0 }], channelMeta: { noteCols: 3 } }] },
      { noteColumns: true, arpeggioEffect: true, instrumentIsSample: false },
    );
    expect(snap.rows).toBe(2);
    expect(snap.channels[0].noteCols).toBe(3);
  });
});
