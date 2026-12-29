import { describe, it, expect } from 'vitest';
import {
  workletRates, threadLoad, threadLoadMeasurable, songLoad, songLoadTone, songLoadTitle, SONG_LOAD_WARNING, SONG_LOAD_ERROR, type ThreadTimes,
} from '../songLoad';

/**
 * Plays the thread: the device asks for `size` frames at a time, quantum n
 * costs `cost(n)` ms, a fifth of it ahead of the start node, and times are read
 * off a clock of whole milliseconds, as public/worklets/worklet-profiler.js does.
 */
function run(cost: number | ((n: number) => number), size: number, { sampleRate = 48000, seconds = 3, offset = 0, messageMs = 0 } = {}): [ThreadTimes, ThreadTimes] {
  const quanta = new Array<number>(size * 3).fill(0);
  let free = 0; let last = -1;
  for (let frame = offset; frame < offset + seconds * sampleRate; frame += 128) {
    const request = Math.floor((frame - offset) / size);
    const begin = Math.max(free, (request * size * 1000) / sampleRate);
    const costMs = typeof cost === 'number' ? cost : cost(frame / 128);
    free = begin + costMs;
    // No request wakes the thread at an even beat with the clock: spread its phase (golden ratio, repeatable).
    const phase = (request * 0.618034) % 1;
    const start = Math.floor(begin + costMs / 5 + phase); const end = Math.floor(free + phase);
    if (last >= 0) {
      const slot = (frame % size) * 3;
      quanta[slot] += end - start; quanta[slot + 1] += start - last; quanta[slot + 2] += 1;
    }
    last = end;
  }
  const at = { sampleRate, callbackFrames: size };
  return [
    { ...at, atMs: 0, quanta: quanta.map(() => 0), messageMs: 0 },
    { ...at, atMs: seconds * 1000, quanta, messageMs },
  ];
}
const QUANTUM_MS = 128 / 48;

describe('sound load', () => {
  it('turns running totals into milliseconds per second', () => {
    expect(workletRates({ atMs: 1000, ms: [100, 5] }, { atMs: 3000, ms: [1100, 5, 40] })).toEqual([500, 0, 20]);
    expect(workletRates({ atMs: 1000, ms: [1] }, { atMs: 1000, ms: [2] })).toBeNull();
  });

  it('does not read low for a song with cheap worklets and costly browser nodes', () => {
    const percent = threadLoad(...run(0.9 * QUANTUM_MS, 256));
    const load = songLoad(percent!, [60], ['engine']); // the worklets alone: 6 %
    expect(load.percent).toBeGreaterThan(85);
    expect(songLoadTone(load.percent)).not.toBe('normal');
    expect(load.top).toEqual({ processor: 'engine', percent: 6 });
  });

  it.each([256, 480, 512, 1024])('measures the thread when the device asks for %i frames, wherever the requests start', (size) => {
    for (const share of [0.1, 0.35, 0.7, 0.95]) {
      for (const offset of [0, 128, 1280]) {
        const percent = threadLoad(...run(share * QUANTUM_MS, size, { offset }))!;
        expect(Math.abs(percent - share * 100)).toBeLessThan(6);
      }
    }
  });

  it.each([0, 1])('sees engines that do all their work in every second quantum (%i)', (busy) => {
    const percent = threadLoad(...run((n) => (n % 2 === busy ? QUANTUM_MS : 0.1), 256))!;
    expect(Math.abs(percent - 52)).toBeLessThan(12); // only the fifth ahead of the start node is judged by one of the two
  });

  it('passes 100 when the thread falls behind', () => {
    expect(threadLoad(...run(1.3 * QUANTUM_MS, 256))).toBeGreaterThan(120);
  });

  it('adds the message handlers, which run between the quanta', () => {
    const quiet = threadLoad(...run(0.5, 256))!;
    expect(threadLoad(...run(0.5, 256, { messageMs: 300 }))! - quiet).toBeCloseTo(10);
  });

  it('claims nothing it cannot measure', () => {
    expect(threadLoad(...run(1, 128))).toBeNull(); // one quantum per request: every pause holds sleep
    expect(threadLoadMeasurable({ callbackFrames: 236, sampleRate: 44100 })).toBe(false); // 235.2, resampled
    expect(threadLoadMeasurable({ callbackFrames: 441, sampleRate: 44100 })).toBe(true); // 10 ms, a real size
    const [from] = run(1, 256); const [, to] = run(1, 512);
    expect(threadLoad(from, to)).toBeNull(); // the device changed in between
    expect(songLoadTitle(null, false)).toContain('cannot be measured');
  });

  it('warns and errors at the limits', () => {
    expect(songLoadTone(SONG_LOAD_WARNING - 1)).toBe('normal');
    expect(songLoadTone(SONG_LOAD_WARNING)).toBe('warning');
    expect(songLoadTone(SONG_LOAD_ERROR)).toBe('error');
    expect(songLoadTone(140)).toBe('error');
  });

  it('names the costliest engine and does not call it CPU', () => {
    const title = songLoadTitle(songLoad(80, [570, 30], ['engine', 'mixer']));
    expect(title).toContain('80 %');
    expect(title).toContain('engine (57 %)');
    expect(title + songLoadTitle(null)).not.toMatch(/cpu/i);
    expect(songLoad(20, [0], ['a']).top).toBeNull();
  });
});
