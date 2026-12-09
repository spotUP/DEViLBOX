/**
 * DECK-C-HOLD-REPEAT (owner 2026-12-10): a held scratch pad repeats its stroke end to end until release; the
 * stroke already on the bus plays out whole. A one-shot caller (Auto DJ, MCP: no `hold`) places one stroke.
 */
import { describe, it, expect, vi } from 'vitest';
import { ScratchVoicePool } from '../scratchVoicePool';
import { getGesture } from '../scratchGestureCatalog';
import type { ScratchRecord } from '../scratchCatalogue';
import type { DeckCBus } from '../scratchDeckC';
import { getDeckCMotion, resetDeckCMotion } from '../deckCMotion';

const N = 2205; // 0.1 s at the demo's 22,050 Hz

function rig() {
  resetDeckCMotion();
  const ctx = { currentTime: 0 };
  const strokes: number[] = [];
  const pool = new ScratchVoicePool(ctx as BaseAudioContext, {} as AudioNode);
  vi.spyOn(pool, 'resolveRecord').mockReturnValue({} as ScratchRecord);
  vi.spyOn(pool, 'renderStrokeViz').mockResolvedValue({ out: new Float64Array(N), viz: null });
  vi.spyOn(pool, 'deckCBus').mockResolvedValue({ stroke: (at: number) => { strokes.push(at); } } as unknown as DeckCBus);
  return { ctx, strokes, pool };
}

describe('a held pad repeats its stroke', () => {
  it('lays the stroke end to end while held and stops repeating at release', async () => {
    vi.useFakeTimers();
    const { ctx, strokes, pool } = rig();
    const h = pool.perform(getGesture('baby'), { bpm: 120, hold: true })!;
    await h.started;
    // laid just ahead of the clock: strokes at 0 and N now, back to back
    expect(strokes).toEqual([0, N]);
    ctx.currentTime = 1;
    vi.advanceTimersByTime(40);
    const held = strokes.length;
    expect(held).toBeGreaterThan(10);
    strokes.forEach((at, i) => expect(at).toBe(i * N));
    // Deck C's platter follows every repeat (the same motion timeline the turntable reads)
    expect(getDeckCMotion().busyFrom((held - 1) * N)).toBe(true);
    h.release();
    ctx.currentTime = 3;
    vi.advanceTimersByTime(500);
    expect(strokes.length).toBe(held);
    vi.useRealTimers();
  });

  it('a one-shot stroke (no hold) is placed once', async () => {
    vi.useFakeTimers();
    const { ctx, strokes, pool } = rig();
    await pool.perform(getGesture('baby'), { bpm: 120 })!.started;
    ctx.currentTime = 2;
    vi.advanceTimersByTime(500);
    expect(strokes).toEqual([0]);
    vi.useRealTimers();
  });

  it('releaseAll stops a held pad', async () => {
    vi.useFakeTimers();
    const { ctx, strokes, pool } = rig();
    await pool.perform(getGesture('baby'), { bpm: 120, hold: true })!.started;
    pool.releaseAll();
    const n = strokes.length;
    ctx.currentTime = 2;
    vi.advanceTimersByTime(500);
    expect(strokes.length).toBe(n);
    vi.useRealTimers();
  });
});
