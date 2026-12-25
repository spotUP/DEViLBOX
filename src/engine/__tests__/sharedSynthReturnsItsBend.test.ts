/**
 * Regression, RdPiano and OPL3: one bend serves every channel. A slide one channel left behind detuned the next note
 * of another channel, and a slide was counted from whichever channel had played last.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({ getDevilboxAudioContext: () => ({}), noteToMidi: (n: number) => n }));

import { OPL3Synth } from '../opl3/OPL3Synth';
import { RdPianoSynth } from '../rdpiano/RdPianoSynth';

const hz = (note: number) => 440 * Math.pow(2, (note - 69) / 12);

describe.each([
  ['RdPiano', RdPianoSynth, 0, 1],
  ['OPL3', OPL3Synth, 0, 1],
] as const)('%s', (_name, Synth, centre, oneUp) => {
  function rig() {
    const synth = Object.create(Synth.prototype) as {
      triggerAttack(note: number): void;
      setFrequency(hz: number, ramp?: number, noteHz?: number): void;
      pitchBend(value: number): void;
    };
    const bend = vi.fn();
    // Without a rom the piano stops after its pitch handling; the chip gets a silent port
    Object.assign(synth, { pitchBend: bend, romLoadError: 'none', askForRom: () => {}, send: () => {}, _unmuted: true,
      _worklet: { port: { postMessage: (m: { type: string; semitones: number }) => { if (m.type === 'slide') bend(m.semitones); } } } });
    return { synth, bend };
  }

  it('returns the bend once when the next note starts', () => {
    const { synth, bend } = rig();
    synth.triggerAttack(60);
    synth.setFrequency(hz(61));
    synth.triggerAttack(72);
    expect(bend.mock.calls.at(-1)![0]).toBeCloseTo(centre, 6);
    const sent = bend.mock.calls.length;
    synth.triggerAttack(74);
    expect(bend.mock.calls.length).toBe(sent);
  });

  it('counts a slide from the note of its own channel', () => {
    const { synth, bend } = rig();
    synth.triggerAttack(60);
    synth.triggerAttack(48);
    synth.setFrequency(hz(61), 0, hz(60));
    expect(Math.abs(bend.mock.calls.at(-1)![0] - oneUp)).toBeLessThan(1);
  });
});
