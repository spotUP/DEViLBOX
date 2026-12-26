import { describe, expect, it } from 'vitest';
import { tingEnvelope, tingPlots, tingTrim } from '../upRoughTingCurves';

// 4 frames, 16 bit, mono: high bytes 0, 64, -128, 127
const pcm = btoa(String.fromCharCode(0, 0, 0, 64, 0, 128, 0, 127));
const sounds = [{ number: 1, name: 'one', rate: 2, channels: 1 as const, pcm }];

describe('Up Rough Ting plots', () => {
  it('trims as ur_key_on does: no length, or one past the end, runs to the end', () => {
    expect(tingTrim({}, 0, 100)).toEqual([0, 100]);
    expect(tingTrim({ pad: { 0: { trimStart: 10, trimLength: 20 } } }, 0, 100)).toEqual([10, 30]);
    expect(tingTrim({ pad: { 0: { trimStart: 90, trimLength: 20 } } }, 0, 100)).toEqual([90, 100]);
  });

  it('adds the attack of the group and caps the release at the group\'s, as make_patch does', () => {
    expect(tingEnvelope({ pad: { 13: { attack: 200, release: 90 } }, group: { 1: { attack: 100, release: 40 } } }, 13)).toEqual({ attack: 255, release: 40 });
    expect(tingEnvelope({}, 0)).toEqual({ attack: 0, release: 255 });
  });

  it('draws the sound of the pad with both trim points, and the envelope', () => {
    const [wave, envelope] = tingPlots({ pad: { 0: { sound: 1, trimStart: 1, trimLength: 2 } }, sounds }, 0, ['a', 'b']);
    expect(wave.curve.xDomain).toEqual([0, 2]);
    expect(wave.series[0].points.map((p) => p[1])).toEqual([0, 0, 0.5, 0.5, -1, -1, 127 / 128, 127 / 128]);
    expect(wave.series.slice(1).map((s) => s.points[0][0])).toEqual([0.5, 1.5]);
    expect(envelope.series[0].points[0]).toEqual([0, 0]);
    const slow = tingPlots({ pad: { 0: { sound: 1, attack: 200 } }, sounds }, 0, ['a'])[1];
    expect(slow.series[0].points[1][0]).toBeGreaterThan(envelope.series[0].points[1][0]);
    // Oneshot falls from the note on, Key holds first, 255 and Loop do not fall
    const shape = (pad: Record<string, number>) => tingPlots({ pad: { 0: pad } }, 0, ['a'])[1];
    expect(shape({ release: 64 }).series[0].points).toHaveLength(3);
    expect(shape({ release: 64, playMode: 1 }).series[0].points).toHaveLength(5);
    expect([shape({}), shape({ release: 64, playMode: 3 })].map((p) => p.series[0].points.at(-1)![1])).toEqual([1, 1]);
    expect(shape({ playMode: 1 }).readout).toMatch(/no fall$/);
    expect(tingPlots({}, 0, ['a'])[0].readout).toBe('No sound on this pad');
  });
});
