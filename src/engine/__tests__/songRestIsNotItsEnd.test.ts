/**
 * A rest the song itself has is not the song's end. bostonbombclub.mok rests about 9.5 s and loops; the silence
 * detector took 5 s of silence as the end and stopped playback at about 11.5 s (2026-12-23).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { SilenceDetector } from '../replayer/SilenceDetector';
import { longestRestSeconds } from '../replayer/longestRest';
import type { TickGridSong } from '../replayer/tickGridFollow';
import { parseSilmarilsFile } from '@/lib/import/formats/SilmarilsParser';
import { songFile } from '@/lib/import/__tests__/helpers/playerInstruments';

function fakeContext(level: { v: number }) {
  const analyser = {
    fftSize: 2048, context: { state: 'running' },
    getFloatTimeDomainData(buf: Float32Array) { buf.fill(level.v); }, disconnect() {},
  };
  const context = { sampleRate: 48000, createAnalyser: () => analyser, state: 'running', currentTime: 0 };
  const source = { connect() {} } as unknown as AudioNode;
  const gain = { context, gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} } } as unknown as GainNode;
  return { context: context as unknown as AudioContext, source, gain };
}

/** One channel, `length` rows at speed 6 and tempo 125 (0.12 s a row), notes on `noteRows`. */
function plainSong(length: number, noteRows: number[]): TickGridSong {
  const rows = Array.from({ length }, (_, r) => ({ note: noteRows.includes(r) ? 37 : 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }));
  return { initialSpeed: 6, initialBPM: 125, songPositions: [0], restartPosition: 0, patterns: [{ id: 'p', name: 'p', length, channels: [{ rows }] }] } as unknown as TickGridSong;
}

describe('a rest the song has', () => {
  afterEach(() => vi.useRealTimers());

  it('is measured on the grid, over the loop too', () => {
    expect(longestRestSeconds(plainSong(64, [0, 4, 24]))).toBeCloseTo(40 * 0.12, 6);
    expect(longestRestSeconds(plainSong(64, [10, 20]))).toBeCloseTo(54 * 0.12, 6);
    expect(longestRestSeconds(plainSong(64, []))).toBe(0);
    // Loops to position 1: the first note there is on row 30, the last one before the end on row 30 too.
    const looped = plainSong(64, [30]);
    expect(longestRestSeconds({ ...looped, songPositions: [0, 0], restartPosition: 1 })).toBeCloseTo(64 * 0.12, 6);
  });

  it('does not stop bostonbombclub.mok before its loop, over three passes; a longer silence does', () => {
    const rest = longestRestSeconds(parseSilmarilsFile(songFile('silmarils/bostonbombclub.mok').buffer as ArrayBuffer, 'bostonbombclub.mok'));
    expect(rest).toBeGreaterThan(9);
    expect(rest).toBeLessThan(10.5);

    vi.useFakeTimers();
    const level = { v: 0.1 };
    const { context, source, gain } = fakeContext(level);
    const onSilence = vi.fn();
    new SilenceDetector(context, rest).start(source, gain, onSilence);
    for (let pass = 0; pass < 3; pass++) {
      level.v = 0.1;
      vi.advanceTimersByTime(3_600);
      level.v = 0;
      vi.advanceTimersByTime(9_500);
    }
    expect(onSilence).not.toHaveBeenCalled();
    vi.advanceTimersByTime(6_000);
    expect(onSilence).toHaveBeenCalledTimes(1);
  });
});
