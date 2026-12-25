// @vitest-environment node
/** The phone grid and the worker grid read a WASM engine's position through these two functions. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createChannelRowsClock, createRowProgressClock } from '@engine/rowProgressClock';
import { wasmChannelRows, wasmGridPosition, type WasmPosition } from '../wasmGridPosition';

const pos: WasmPosition = { active: true, row: 3, songPos: 1, channelRows: [3, 7], channelRowsAt: () => [3.5, 7.25], songPosAt: () => 2 };
const song = { patternOrder: [4, 5, 6], held: null, fallback: 0 };

describe('position of a WASM engine in the grid', () => {
  it('gives TFMX channels their own rows, whole ones without smooth scrolling', () => {
    expect(wasmChannelRows(pos, true, true, 0, createChannelRowsClock())).toEqual([3.5, 7.25]);
    expect(wasmChannelRows(pos, true, false, 0, createChannelRowsClock())).toEqual([3, 7]);
  });
  it('gives none to other engines and to a stopped one', () => {
    expect(wasmChannelRows(pos, false, true, 0, createChannelRowsClock())).toBeUndefined();
    expect(wasmChannelRows({ ...pos, active: false }, true, true, 0, createChannelRowsClock())).toBeUndefined();
  });
  it('reads the pattern on the clock of the rows', () => {
    expect(wasmGridPosition(pos, [3.5, 7.25], 0, createRowProgressClock(), song).resolved.pattern).toBe(6);
  });
  it('reaches both drawing paths of the pattern editor', () => {
    const source = readFileSync(new URL('../PatternEditorCanvas.tsx', import.meta.url), 'utf8');
    expect(source.match(/= wasmChannelRows\(/g)).toHaveLength(2);
    expect(source.match(/playback: \{[^}]*isPlaying, channelRows \}/g)).toHaveLength(1);
  });
});
