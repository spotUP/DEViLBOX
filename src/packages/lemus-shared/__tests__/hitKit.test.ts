/**
 * The rendered hits of a drum machine: what a moved control renders, what a song waits for, what is held and what is let go.
 * The pool is played by the test: a job stays open until it is finished here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rendersDone } from '@engine/audio/pendingRenders';
import { HitKit, MAX_KIT_BYTES } from '../hits/HitKit';
import type { PoolJob } from '../hits/renderPool';
import type { HitPlan } from '../hits/plan';
import type { LemusMachine } from '../machine';

const row = (key: string) => ({ key, name: key, section: 'x', min: 0, max: 10, def: 5, continuous: true as const });
const machine: LemusMachine = { id: 'test', params: ['kick', 'snare', 'accent', 'volume'].map(row), presets: [] };
const plan: HitPlan = {
  voices: 2, accentBit: 4, velocities: [90, 127], song: [90, 127], accentControls: ['accent'], fades: {},
  hits: [{ bits: 1, notes: [36], controls: ['kick'], variants: 1, seconds: 1 }, { bits: 2, notes: [38], controls: ['snare'], variants: 3, seconds: 1 }],
};
const files = { js: '', wasm: new ArrayBuffer(0) };

let jobs: PoolJob[] = [];
let posted: Array<{ hit: number; layer: number; generation: number }> = [];
const member = () => ({ post: (m: object) => { posted.push(m as (typeof posted)[number]); } });
const make = (gone?: () => void) => new HitKit('test:1', machine, plan, 48000, (job) => { jobs.push(job); }, gone);
/** Finishes the open jobs, and those that follow, as the pool does */
const work = async (samples = 100) => {
  for (; jobs.length > 0; await Promise.resolve(), await Promise.resolve(), await Promise.resolve()) {
    const job = jobs.shift()!;
    job.done(job.wanted() ? { samples: new Float32Array(samples), gains: [1], loudness: 1 } : null);
  }
};
const heard = () => posted.map((p) => `${p.hit}${p.layer ? '!' : ''}`);

beforeEach(() => { jobs = []; posted = []; vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('the hits of a drum instrument', () => {
  it('is ready when every hit has its first strike, plain and accented; the variants follow', async () => {
    const kit = make();
    let ready = false;
    void kit.join(member(), files, [5, 5, 5, 5]).then(() => { ready = true; });
    expect(jobs.length).toBe(4);
    for (const job of jobs.splice(0, 3)) job.done({ samples: new Float32Array(1), gains: [1], loudness: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(ready).toBe(false);
    await work();
    expect(ready).toBe(true);
    expect(heard().filter((h) => h === '1').length, 'the snare').toBe(3);
    expect(heard().filter((h) => h === '0!').length, 'the kick').toBe(1);
  });

  it('renders only what a moved control changes, once the knob rests', async () => {
    const kit = make();
    void kit.join(member(), files, [5, 5, 5, 5]);
    await work();
    posted = [];
    kit.update([6, 5, 5, 5]); kit.update([7, 5, 5, 5]); kit.update([8, 5, 5, 5]);
    expect(jobs.length, 'before it rests').toBe(0);
    await vi.advanceTimersByTimeAsync(40);
    expect(jobs.map((j) => j.job.values[0])).toEqual([8, 8]);
    await work();
    expect(heard()).toEqual(['0', '0!']);
    posted = [];
    kit.update([8, 5, 9, 5]);
    await vi.advanceTimersByTimeAsync(40);
    await work();
    expect(new Set(heard()), 'the accent').toEqual(new Set(['0!', '1!']));
    posted = [];
    kit.update([8, 5, 9, 1]);
    await vi.advanceTimersByTimeAsync(40);
    expect(jobs.length, 'the volume comes after the hits').toBe(0);
  });

  it('gives every hit its own controls only, the others at their defaults', async () => {
    const kit = make();
    void kit.join(member(), files, [1, 2, 3, 4]);
    expect(jobs.map((j) => j.job.values)).toEqual([[1, 5, 5, 5], [1, 5, 3, 5], [5, 2, 5, 5], [5, 2, 3, 5]]);
  });

  it('never puts an older sound over a newer one, and an export waits for the new one', async () => {
    const kit = make();
    void kit.join(member(), files, [5, 5, 5, 5]);
    await work();
    kit.update([1, 5, 5, 5]);
    await vi.advanceTimersByTimeAsync(40);
    const [old] = jobs.splice(0, 2);
    let done = false;
    void rendersDone().then(() => { done = true; });
    kit.update([2, 5, 5, 5]);
    await vi.advanceTimersByTimeAsync(40);
    expect(done).toBe(false);
    const fresh = [...jobs];
    posted = [];
    for (const job of jobs.splice(0)) job.done({ samples: new Float32Array(1), gains: [1], loudness: 1 });
    const newest = Math.max(...posted.map((p) => p.generation));
    old.done({ samples: new Float32Array(1), gains: [1], loudness: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(fresh.length).toBe(2);
    expect(posted.every((p) => p.generation <= newest)).toBe(true);
    expect(posted.filter((p) => !p.layer).length, 'the old kick came too late').toBe(1);
  });

  it('shares one set between the channels, and lets all go with the last one, also in the middle of a render', async () => {
    const gone = vi.fn();
    const kit = make(gone), a = member(), b = member();
    void kit.join(a, files, [5, 5, 5, 5]);
    await work();
    void kit.join(b, files, [5, 5, 5, 5]);
    expect(jobs.length, 'the second channel renders nothing').toBe(0);
    kit.update([1, 1, 5, 5]);
    await vi.advanceTimersByTimeAsync(40);
    kit.leave(a);
    expect(gone).not.toHaveBeenCalled();
    kit.leave(b);
    expect(gone).toHaveBeenCalledOnce();
    expect(jobs.every((j) => !j.wanted())).toBe(true);
    posted = [];
    for (const job of jobs.splice(0)) job.done({ samples: new Float32Array(1), gains: [1], loudness: 1 });
    expect(posted).toEqual([]);
    expect(kit.bytes).toBe(0);
  });

  it('holds no more than its share of memory: variants are left out, first strikes never', async () => {
    const kit = make();
    void kit.join(member(), files, [5, 5, 5, 5]);
    await work(MAX_KIT_BYTES / 4 / 3);
    expect(heard().sort()).toEqual(['0', '0!', '1', '1!']);
  });

  it('wants a hit from the moment the pool has it: a free worker takes it at once', async () => {
    const kit = new HitKit('test:1', machine, plan, 48000, (job) => { expect(job.wanted()).toBe(true); jobs.push(job); });
    void kit.join(member(), files, [5, 5, 5, 5]);
    expect(jobs.length).toBe(4);
    await work();
    expect(new Set(heard())).toEqual(new Set(['0', '0!', '1', '1!']));
  });

  it('gets over a hit that does not render, and tries again with the next change', async () => {
    const kit = make();
    void kit.join(member(), files, [5, 5, 5, 5]);
    for (const job of jobs.splice(0)) job.done(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(jobs.length, 'no variants of nothing').toBe(0);
    kit.update([5, 5, 5, 5]);
    await vi.advanceTimersByTimeAsync(40);
    await work();
    expect(new Set(heard())).toEqual(new Set(['0', '0!', '1', '1!']));
  });
});
