import { describe, it, expect } from 'vitest';
import { allocateSequence, sequenceRows } from '../gtTableMemory';
import { decodeWaveProgram, encodeWaveSequence } from '../GTTableCodec';

function table(rows: Array<[number, number]>, at = 0) {
  const left = new Uint8Array(255);
  const right = new Uint8Array(255);
  rows.forEach(([l, r], i) => { left[at + i] = l; right[at + i] = r; });
  return { left, right };
}

describe('gtTableMemory', () => {
  it('walks a program through its end row', () => {
    const { left } = table([[0x41, 0x80], [0x21, 0x80], [0xFF, 0x00]]);
    expect(sequenceRows(left, 1)).toEqual([0, 1, 2]);
    expect(sequenceRows(left, 0)).toEqual([]);
  });

  it('gives a blank instrument rows that do not overlap other instruments', () => {
    const t = table([[0x41, 0x80], [0xFF, 0x00], [0x11, 0x80], [0xFF, 0x00]]);
    const a = allocateSequence(t.left, t.right, [1, 3], 0, 3);
    expect(a.ptr).toBe(5);
    expect(a.freedRows).toEqual([]);
  });

  it('keeps its own pointer when the new program fits', () => {
    const t = table([[0x41, 0x80], [0x21, 0x80], [0xFF, 0x00], [0x11, 0x80], [0xFF, 0x00]]);
    const a = allocateSequence(t.left, t.right, [4], 1, 2);
    expect(a.ptr).toBe(1);
    expect(a.freedRows).toEqual([2]);
  });

  it('moves a grown program past a neighbour and frees its old rows', () => {
    const t = table([[0x41, 0x80], [0xFF, 0x00], [0x11, 0x80], [0xFF, 0x00]]);
    const a = allocateSequence(t.left, t.right, [3], 1, 4);
    expect(a.ptr).toBe(5);
    expect(a.freedRows).toEqual([0, 1]);
  });

  it('never reuses rows shared with another instrument (copy on write)', () => {
    const t = table([[0x41, 0x80], [0xFF, 0x00]]);
    const a = allocateSequence(t.left, t.right, [1], 1, 2);
    expect(a.ptr).toBe(3);
    expect(a.freedRows).toEqual([]);
  });

  it('treats loose unreferenced rows as taken', () => {
    const t = table([[0x21, 0x80], [0xFF, 0x00]], 0);
    expect(allocateSequence(t.left, t.right, [], 0, 2).ptr).toBe(3);
  });

  it('returns 0 when the table is full', () => {
    const left = new Uint8Array(255).fill(0x11);
    expect(allocateSequence(left, new Uint8Array(255), [], 0, 2).ptr).toBe(0);
  });
});

describe('wave program codec round trip', () => {
  it('keeps delay rows, keep-waveform notes, silent rows and the loop target', () => {
    const t = table([[0x41, 0x80], [0x00, 0x0C], [0x02, 0x07], [0xE1, 0x80], [0xFF, 0x0B]], 9);
    const { steps, loopStep } = decodeWaveProgram(t.left, t.right, 10);
    expect(steps).toHaveLength(4);
    expect(loopStep).toBe(1);
    const enc = encodeWaveSequence(steps, loopStep, 10);
    expect(enc.left).toEqual([0x41, 0x00, 0x02, 0xE1, 0xFF]);
    expect(enc.right).toEqual([0x80, 0x0C, 0x07, 0x80, 0x0B]);
  });
});
