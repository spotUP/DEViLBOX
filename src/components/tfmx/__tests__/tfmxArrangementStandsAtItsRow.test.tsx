/**
 * The TFMX arrangement stood at tick 0 of the trackstep line whenever the song was stopped, wherever the cursor was,
 * and while playing it moved a grid row at a time (row TFMX-TIME-AXIS-BUILD, point d). Stopped, it now stands at
 * the cursor's row; playing, its blocks run on from the reported row at the song's tempo and wait just before the
 * next row. Song: mdat.monkey island, through the parser and the song walk.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';
import { walkTfmxSong } from '@/lib/tfmx/tfmxSongWalk';
import { tfmxGlideTick, tfmxLabelDrop, tfmxRulerUnit, tfmxTickOfGridRow } from '@/lib/tfmx/tfmxTimeAxis';
import { act } from 'react';
import { TFMXArrangement } from '../TFMXArrangement';
import { TFMXView } from '../TFMXView';
import { useFormatStore } from '@stores/useFormatStore';
import { useCursorStore } from '@stores/useCursorStore';
import { useTrackerStore } from '@stores';

// The pattern grid beside the arrangement needs workers and an audio engine; it is not what is looked at here.
vi.mock('@/components/tracker/PatternEditorCanvas', () => ({ PatternEditorCanvas: () => null }));

afterEach(cleanup);

const file = readFileSync(resolve(process.cwd(), 'public/data/songs/tfmx/mdat.monkey island'));
const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
const native = parseTFMXFile(bytes.slice(0), 'mdat.monkey island').tfmxNative!;
const walk = walkTfmxSong(new Uint8Array(bytes), native);
const position = native.gridRowTicks.findIndex((rows) => rows.length > 60);

const firstBlockTop = (row: number): number => {
  const { container } = render(<TFMXArrangement width={600} height={300} native={native} fileData={bytes} position={position} row={row} selectedPattern={-1} onSelectPattern={() => {}} />);
  const block = container.querySelector<HTMLElement>('button[title^="Pattern "]')!;
  const top = parseFloat(block.style.top);
  cleanup();
  return top;
};

describe('TFMX arrangement', () => {
  it('stands at the row it is given, not at the start of the line', () => {
    const perTick = 2 / (native.gridTicksPerRow ?? tfmxRulerUnit(walk));
    const ticks = native.gridRowTicks[position][40];
    expect(ticks).toBeGreaterThan(0);
    expect(firstBlockTop(0) - firstBlockTop(40)).toBeCloseTo(ticks * perTick, 3);
  });

  it('stopped, the view stands at the row of the cursor', () => {
    const song = parseTFMXFile(bytes.slice(0), 'mdat.monkey island');
    act(() => {
      useTrackerStore.setState({ patterns: song.patterns, patternOrder: song.songPositions, currentPositionIndex: position, currentPatternIndex: song.songPositions[position] });
      useFormatStore.setState({ tfmxNative: native, tfmxFileData: bytes });
      useCursorStore.setState({ cursor: { ...useCursorStore.getState().cursor, rowIndex: 0 } });
    });
    const { container } = render(<TFMXView />);
    const top = () => parseFloat(container.querySelector<HTMLElement>('button[title^="Pattern "]')!.style.top);
    const atLineStart = top();
    act(() => useCursorStore.setState({ cursor: { ...useCursorStore.getState().cursor, rowIndex: 40 } }));
    const perTick = 2 / (native.gridTicksPerRow ?? tfmxRulerUnit(walk));
    expect(atLineStart - top()).toBeCloseTo(native.gridRowTicks[position][40] * perTick, 3);
  });

  it('keeps the number of a block and of a line in view while the block is, and inside the block', () => {
    // with the cursor deep in a long line the top edges are above the view: the first pictures showed blank columns
    const { container } = render(<TFMXArrangement width={600} height={300} native={native} fileData={bytes} position={position} row={200} selectedPattern={-1} onSelectPattern={() => {}} />);
    const labels = [...container.querySelectorAll<HTMLElement>('[data-tfmx-label]')];
    const long = labels.filter((l) => parseFloat(l.parentElement!.style.top) < 0);
    expect(long.length).toBeGreaterThanOrEqual(4); // the line's number and three blocks at least
    for (const l of long) {
      const box = l.parentElement!, top = parseFloat(box.style.top), drop = parseFloat(l.style.top);
      expect(top + drop, l.textContent!).toBeGreaterThanOrEqual(0);
      expect(top + drop, l.textContent!).toBeLessThan(2);
      if (box.style.height) expect(drop + 13).toBeLessThanOrEqual(parseFloat(box.style.height));
    }
    // top edge in view: at the edge; a block that ends in view: the label stops at the block's end
    expect(tfmxLabelDrop(40, 300, 13)).toBe(0);
    expect(tfmxLabelDrop(-100, 300, 13)).toBe(100);
    expect(tfmxLabelDrop(-295, 300, 13)).toBe(287);
    expect(tfmxLabelDrop(-500, 300, 13)).toBe(287);
  });

  it('reads the tick of a row from the grid, and stays inside the line', () => {
    const visit = { tick: 1000, ticks: 96 };
    expect(tfmxTickOfGridRow(visit, [0, 6, 12, 15], 2)).toBe(1012);
    expect(tfmxTickOfGridRow(visit, [0, 6, 200], 2)).toBe(1095);
    expect(tfmxTickOfGridRow(visit, undefined, 5)).toBe(1000);
  });

  it('runs on from a reported row at the tempo of the song and waits at the next row', () => {
    // a tick of 1/50 s: half a tick after 10 ms, three ticks after 60 ms, and no further than the next row at 6
    expect(tfmxGlideTick(100, 106, 0.01, 0.02)).toBeCloseTo(100.5, 6);
    expect(tfmxGlideTick(100, 106, 0.06, 0.02)).toBeCloseTo(103, 6);
    expect(tfmxGlideTick(100, 106, 5, 0.02)).toBe(106);
    // nothing to run on to, or no time passed
    expect(tfmxGlideTick(100, 100, 1, 0.02)).toBe(100);
    expect(tfmxGlideTick(100, 106, 0, 0.02)).toBe(100);
    expect(tfmxGlideTick(100, 106, 1, 0)).toBe(100);
  });
});
