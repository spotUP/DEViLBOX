import { describe, expect, it } from 'vitest';
import { fcStepRows } from '../fcAdapter';

const pad = (b: number[]) => [...b, ...new Array(64 - b.length).fill(0)];
// Cytax instrument 5: wave 0, then a 0/3/7 arpeggio, looping back to byte 3.
const CYTAX_5 = pad([0xE2, 0x0A, 0, 3, 7, 0, 3, 7, 3, 7, 0, 0xE0, 0x03]);

describe('fcStepRows', () => {
  it('puts each freq step on a row, the loop as a marker row, vol by step', () => {
    const rows = fcStepRows(CYTAX_5, [64, 48, 32, 0xE1]);
    expect(rows[0]).toMatchObject({ kind: 'step', step: 0, wave: 0, arp: 0, ownTranspose: true, vol: 64, volPos: 0 });
    expect(rows[1]).toMatchObject({ kind: 'step', step: 1, arp: 3, arpRow: 1, vol: 48 });
    expect(rows[1]).not.toHaveProperty('wave');
    expect(rows.filter((r) => r.kind === 'step')).toHaveLength(9);
    expect(rows[9]).toEqual({ kind: 'loop', target: 1 });
  });

  it('shows a jump to another macro and skips vol opcodes', () => {
    const rows = fcStepRows(pad([0xE2, 0x0C, 0x0C, 0xE7, 0x05]), [0xE8, 4, 40, 0xE0, 0]);
    expect(rows[0]).toMatchObject({ kind: 'step', wave: 2, arp: 12, vol: 40, volPos: 2 });
    expect(rows[1]).toEqual({ kind: 'jump', target: 5 });
    expect(fcStepRows(pad([0x0C, 0xE1]), [0xE1]).at(-1)).toEqual({ kind: 'end' });
  });
});
