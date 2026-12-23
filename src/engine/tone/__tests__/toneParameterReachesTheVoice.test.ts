/**
 * A lane, a MIDI knob and the drum pad stick on a Tone.js synth changed nothing: they called Tone's `set(name, value)`,
 * which takes an options object and ignores a name.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@typedefs/instrument';

let engine: import('../../ToneEngine').ToneEngine;
let path: typeof import('../toneParameterPath');
let live: typeof import('../SynthParameterUpdates');
let probe: typeof import('../toneVoiceProbe');
let maps: typeof import('@/midi/performance/synthParameterMaps');
let pads: typeof import('@/midi/drumpadXYMap');

beforeAll(async () => {
  installRealWebAudio();
  engine = (await import('../../ToneEngine')).getToneEngine();
  path = await import('../toneParameterPath');
  live = await import('../SynthParameterUpdates');
  probe = await import('../toneVoiceProbe');
  maps = await import('@/midi/performance/synthParameterMaps');
  pads = await import('@/midi/drumpadXYMap');
}, 120000);

// The engine loads stores and presets by itself; the file must not end while they are on their way.
afterAll(() => vi.dynamicImportSettled(), 120000);

const config = (id: number, synthType: string, extra: Partial<InstrumentConfig> = {}): InstrumentConfig => ({
  id, name: synthType, type: 'synth', synthType, effects: [], volume: -12, pan: 0,
  oscillator: { type: 'sawtooth', detune: 0, octave: 0 },
  envelope: { attack: 10, decay: 200, sustain: 50, release: 300 }, ...extra,
} as unknown as InstrumentConfig);

const TYPES = ['Synth', 'PolySynth', 'MonoSynth', 'DuoSynth', 'FMSynth', 'ToneAM', 'MembraneSynth', 'MetalSynth', 'NoiseSynth',
  'PluckSynth', 'SuperSaw', 'Organ', 'ChipSynth', 'PWMSynth', 'WobbleBass', 'StringMachine', 'FormantSynth'];

describe('a named parameter on a Tone.js synth', () => {
  it('writes the unit the config stores', () => {
    const edit = (type: string, name: string, v: number) => path.toneParameterEdit(config(1, type), name, v);
    expect(edit('MonoSynth', 'monosynth.filter.frequency', 1)).toMatchObject({ filterEnvelope: { baseFrequency: 20000 } });
    expect(edit('Synth', 'envelope.sustain', 0.25)).toEqual({ envelope: { attack: 10, decay: 200, sustain: 25, release: 300 } });
    expect(edit('SuperSaw', 'supersaw.filter.resonance', 0.5)).toMatchObject({ superSaw: { filter: { resonance: 50 } } });
    expect(edit('Organ', 'organ.drawbar3', 0.5)?.organ?.drawbars[2]).toBe(4);
    expect(edit('Synth', 'volume', 0.5)).toEqual({ volume: -20 });
    expect(path.toneParameterEdit(config(1, 'TB303'), 'tb303.cutoff', 0.5)).toBeNull();
  });

  it('gives back the lane value a knob edit stands for', () => {
    const before = config(1, 'Synth');
    const after = { ...before, ...path.toneParameterEdit(before, 'polysynth.envelope.decay', 0.4) } as InstrumentConfig;
    const moves = path.toneParameterMoves(before, after);
    expect(moves).toHaveLength(1);
    expect(moves[0].value).toBeCloseTo(0.4, 4);
  });

  it('names the lanes that have no live parameter', () => {
    const missing = TYPES.flatMap((type) => maps.getNKSParametersForSynth(type as never)
      .filter((p) => !path.toneParameterEdit(config(1, type), p.id, 0.5)).map((p) => `${type}:${p.id}`));
    expect([...new Set(missing.map((m) => m.split(':')[0]))].sort())
      .toEqual(['ChipSynth', 'FormantSynth', 'MetalSynth', 'PWMSynth', 'PolySynth', 'StringMachine', 'Synth']);
  });

  it('every pad stick axis of a Tone.js synth names a parameter it has', () => {
    const missing = TYPES.flatMap((type) => {
      const m = pads.getDrumPadXYMapping(type as never);
      return [m.x, m.y].filter((axis) => !path.toneParameterEdit(config(1, type), axis.param, axis.min, 'lane')).map((axis) => `${type}:${axis.param}`);
    });
    expect(missing).toEqual([]);
  });

  it('reaches a live voice and lets go again', () => {
    const c = config(901, 'MonoSynth', { filterEnvelope: { baseFrequency: 800, octaves: 2, attack: 1, decay: 1, sustain: 50, release: 1 } as never });
    const made = engine.getInstrument(901, c, 0) as object;
    const cutoff = (): number => {
      const voice = probe.voiceSourceOf(made) as { options?: unknown; get: () => unknown };
      return ((voice.options ?? voice.get()) as { filterEnvelope: { baseFrequency: number } }).filterEnvelope.baseFrequency;
    };
    expect(cutoff()).toBe(800);
    expect(live.holdToneParameter(made, c, 'monosynth.filter.frequency', 0)).toBe(true);
    expect(cutoff()).toBe(20);
    live.releaseToneParameters(made, c);
    expect(cutoff()).toBe(800);
  });
});
