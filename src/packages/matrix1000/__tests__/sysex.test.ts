import { describe, expect, it } from 'vitest';
import { PARAMS, at } from '../machine';
import { readMatrixSysex } from '../sysex';

/** One message as a Matrix-1000 sends it: opcode 01 with a patch number */
function message(number: number, name: string, bytes: Record<number, number>): number[] {
  const data = new Uint8Array(134);
  [...name.padEnd(8)].forEach((c, i) => { data[i] = c.charCodeAt(0) & 0x3f; });
  for (const [byte, value] of Object.entries(bytes)) data[Number(byte)] = value;
  const sum = data.reduce((s, b) => s + b, 0) & 0x7f;
  return [0xf0, 0x10, 0x06, 0x01, number, ...[...data].flatMap((b) => [b & 15, b >> 4]), sum, 0xf7];
}

describe('Matrix SysEx files', () => {
  it('reads every patch of a bank with its name and signed values, and leaves the rows that are no patch open', () => {
    const patches = readMatrixSysex(Uint8Array.from([...message(0, 'BRASS 1', { 26: 100, 90: 256 - 40 }), 0xf0, 0x7e, 0xf7, ...message(1, 'PAD', { 104: 4, 105: 30, 106: 9 })]));
    expect(patches.map((p) => p.name)).toEqual(['BRASS 1', 'PAD']);
    expect(patches[0].params[at('cutoff')]).toBe(100);
    expect(patches[0].params[at('filter_env1')]).toBe(-40);
    expect(patches[1].params.slice(at('mod1_source'), at('mod1_source') + 3)).toEqual([4, 30, 9]);
    for (const [i, p] of PARAMS.entries()) expect(patches[0].params[i] === null, p.key).toBe(p.at === undefined);
  });
  it('leaves out a damaged message and a file of another synth', () => {
    const bad = message(0, 'X', { 26: 100 });
    bad[60] ^= 1;
    expect(readMatrixSysex(Uint8Array.from(bad))).toEqual([]);
    expect(readMatrixSysex(Uint8Array.from([0xf0, 0x43, 0, 9, 32, 0, ...Array(300).fill(1), 0xf7]))).toEqual([]);
  });
});
