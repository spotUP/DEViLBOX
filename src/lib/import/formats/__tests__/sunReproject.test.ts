import { describe, it, expect } from 'vitest';
import { applySunNoteEdit, reprojectSunGrid } from '../sunReproject';
import { noteToSunPitch } from '../SunTronicV13';
import type { SunTronicNativeData } from '../sunNativeData';
import type { Pattern } from '../../../../types/tracker';

function fixture(): SunTronicNativeData {
  // block 0 shared by two positions at transpose +0 and +12
  return {
    blocks: [[{ note: 40, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, sunRaw: [~noteToSunPitch(40) & 0xff, 2, 0] }]],
    positions: [
      { blockIndex: [0, -1, -1, -1], transpose: [0, 0, 0, 0] },
      { blockIndex: [0, -1, -1, -1], transpose: [12, 0, 0, 0] },
    ],
    widths: { arpShift: 4, volSlideRateFromStream: false },
    numSampled: 0,
  };
}

describe('applySunNoteEdit + reprojectSunGrid', () => {
  // The grid shows the typed note (the byte's own table entry); the position transpose is applied at play time.
  // Table index 17 = grid note 40 (C-3), one index per semitone, note byte = ~index.
  const byteOf = (note: number): number => ~noteToSunPitch(note) & 0xff;

  it('stores the typed note whatever the transpose of the position, and patches only the note byte', () => {
    const nd = fixture();
    applySunNoteEdit(nd, 0, 0, 0, /*editedNote*/ 52, /*position*/ 1); // position 1 transpose +12
    expect(nd.blocks[0][0].note).toBe(52);
    expect(nd.blocks[0][0].sunRaw).toEqual([byteOf(52), 2, 0]);
  });

  it('the select after the sounding note survives a note edit and a clear', () => {
    const nd = fixture();
    nd.blocks[0][0].sunRaw = [1, byteOf(40), 2, 3, 0]; // select 1, note + select 2, then select 3 for the next bare note
    applySunNoteEdit(nd, 0, 0, 0, 43, 0);
    expect(nd.blocks[0][0].sunRaw).toEqual([1, byteOf(43), 2, 3, 0]);
    applySunNoteEdit(nd, 0, 0, 0, 0, 0);
    expect(nd.blocks[0][0].sunRaw).toEqual([1, 2, 3, 0]);
  });

  it('reprojectSunGrid shows the typed pool note at a transposed position', () => {
    const nd: SunTronicNativeData = {
      blocks: [[{ note: 40, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }]],
      positions: [
        { blockIndex: [0, -1, -1, -1], transpose: [0, 0, 0, 0] },
        { blockIndex: [0, -1, -1, -1], transpose: [12, 0, 0, 0] },
      ],
      widths: { arpShift: 4, volSlideRateFromStream: false },
      numSampled: 0,
    };
    const patterns: Pattern[] = [
      {
        id: 'p0',
        name: 'Pattern 0',
        length: 1,
        channels: [
          {
            id: 'ch0',
            name: 'Channel 0',
            muted: false,
            solo: false,
            collapsed: false,
            volume: 100,
            pan: 0,
            instrumentId: null,
            color: null,
            rows: [
              {
                note: 99, // will be overwritten
                instrument: 5,
                volume: 0,
                effTyp: 7,
                eff: 0x55,
                effTyp2: 0,
                eff2: 0,
                sunBlockIndex: 0,
                sunRowInBlock: 0,
                sunPosition: 1,
              },
            ],
          },
        ],
      },
    ];
    reprojectSunGrid(patterns, nd);
    const cell = patterns[0].channels[0].rows[0];
    expect(cell.note).toBe(40);        // typed note; the +12 is play time only
    expect(cell.effTyp).toBe(7);       // FX untouched
    expect(cell.eff).toBe(0x55);       // FX untouched
    expect(cell.instrument).toBe(5);   // instrument untouched
    expect(cell.sunBlockIndex).toBe(0); // provenance untouched
    expect(cell.sunPosition).toBe(1);  // provenance untouched
  });
});
