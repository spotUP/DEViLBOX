/**
 * A song with vocal samples behind reverbs "is too heavy to play" (owner, 2026-12-23): each sampler effect chain
 * processed silence at full cost, during its rests and after stop.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../connectAudio', () => ({ connectAudio: (a: { connect(b: unknown): void }, b: unknown) => a.connect(b) }));

import { createSlotSleeper, NEAR_ROWS, notesNear } from '../slotSleep';

type Cell = { note?: number; instrument?: number; effTyp?: number; eff?: number };
const pattern = (cells: Record<number, Cell> = {}, length = 64) =>
  ({ channels: [{ rows: Array.from({ length }, () => ({})) }, { rows: Array.from({ length }, (_, r) => cells[r] ?? {}) }] });
const voice = { ids: [7], channelMask: 0b10 };

describe('rows that keep a slot awake', () => {
  const near = (cells: Record<number, Cell>, row: number) => notesNear([pattern(cells)], [0], 0, row, voice);

  it('wakes before the note and sleeps after it', () => {
    const cells = { 40: { note: 49, instrument: 7 } };
    expect(near(cells, 40 - NEAR_ROWS)).toBe(false);
    for (let row = 41 - NEAR_ROWS; row <= 40 + NEAR_ROWS; row++) expect(near(cells, row)).toBe(true);
    expect(near(cells, 41 + NEAR_ROWS)).toBe(false);
  });
  it('ignores the other instruments, but not a note that keeps the channel\'s last one', () => {
    expect(near({ 30: { note: 49, instrument: 3 } }, 30)).toBe(false);
    expect(near({ 30: { note: 49 } }, 30)).toBe(true);
  });
  it('sees the first rows of the next pattern, and of this one when it loops', () => {
    const start = pattern({ 2: { note: 49, instrument: 7 } });
    expect(notesNear([pattern(), start], [0, 1], 0, 60, voice)).toBe(true);
    expect(notesNear([start, pattern()], [0, 1], 0, 60, voice)).toBe(true);
    expect(notesNear([pattern(), pattern()], [0, 1], 0, 60, voice)).toBe(false);
  });
  it('stays awake where the song can jump', () => {
    for (const cell of [{ effTyp: 0x0b }, { effTyp: 0x0d }, { effTyp: 0x0e, eff: 0x62 }]) expect(near({ 30: cell }, 30)).toBe(true);
    expect(near({ 30: { effTyp: 0x0e, eff: 0x93 } }, 30)).toBe(false);
  });
});

describe('an instrument slot', () => {
  class Node { out = new Set<unknown>(); connect(n: unknown) { this.out.add(n); } disconnect(n?: unknown) { if (n) this.out.delete(n); else this.out.clear(); } }
  let presence: Node & { port: { onmessage: ((e: unknown) => void) | null; postMessage(): void } };
  beforeEach(() => {
    vi.stubGlobal('AudioWorkletNode', class extends Node { port = { onmessage: null, postMessage() {} }; constructor() { super(); presence = this as never; } });
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  const make = (ctx = {}) => {
    const source = new Node(), exit = new Node(), destination = new Node();
    return { source, exit, destination, slot: createSlotSleeper(ctx as never, source as never, 1, exit as never, destination as never) };
  };
  const sounding = (on: boolean) => presence.port.onmessage!({ data: { sounding: on } });

  it('leaves the graph only when no note is near and its tail has rung out', () => {
    const { slot, exit, destination, source } = make();
    expect(exit.out.has(destination)).toBe(true);
    sounding(true);
    slot.setNear(false);
    expect(exit.out.has(destination)).toBe(true);
    sounding(false);
    expect(exit.out.size).toBe(0);
    expect(source.out.has(presence)).toBe(true); // still listening: an unmuted held sample wakes it
    sounding(true);
    expect(exit.out.has(destination)).toBe(true);
    sounding(false);
    slot.setNear(true);
    expect(exit.out.has(destination)).toBe(true);
  });
  it('never sleeps in an offline render', () => {
    const { slot, exit, destination } = make({ startRendering() {} });
    slot.setNear(false);
    expect(exit.out.has(destination)).toBe(true);
  });
});
