/** V2 Speech was SAM under a wrong name. It is the V2's own speech synth: one syllable a note, held as long as the note. */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => context,
}));
import { cents, colour, colourDistance, context, installRig, now, pitchOf, RATE, render, rms } from './ronanRig';
import { V2RonanSynth, createV2SpeechSynth } from '../V2RonanSynth';
import { V2SpeechSynth } from '../V2SpeechSynth';
import { NEW_V2_SPEECH, DEFAULT_V2_SPEECH } from '@/types/instrument/defaults';
import { applySynthTypeDefaults } from '@/stores/instrument/synthTypeDefaults';
import { routeEngineUpdate } from '@/stores/useInstrumentStore';
import type { InstrumentConfig } from '@/types/instrument';
import { noteToMidi } from '@/utils/audio-context';

const hz = (note: string): number => 440 * 2 ** ((noteToMidi(note) - 69) / 12);
let synth: V2RonanSynth;
const sing = async (config: Partial<typeof NEW_V2_SPEECH>): Promise<void> => {
  synth = createV2SpeechSynth({ ...NEW_V2_SPEECH, ...config }) as V2RonanSynth;
  await synth.ready();
};
const part = (x: Float32Array, from: number, length: number): Float32Array => x.subarray(Math.round(from * RATE), Math.round((from + length) * RATE));

beforeAll(installRig);
afterEach(() => synth?.dispose());

describe('V2 Speech sings', () => {
  it.each(['C3', 'G3', 'C4'])('a held %s holds its vowel for 2 seconds at the played pitch', async (note) => {
    await sing({ text: 'la' });
    synth.triggerAttack(note, now());
    const x = await render(2.6);
    const start = part(x, 0.6, 0.2);
    expect(rms(start)).toBeGreaterThan(0.005);
    for (const at of [0.6, 1.2, 1.8, 2.35]) {
      const piece = part(x, at, 0.2);
      expect(Math.abs(cents(pitchOf(piece, hz(note)), hz(note)))).toBeLessThan(40);
      expect(colourDistance(colour(piece), colour(start))).toBeLessThan(0.15);
      expect(rms(piece) / rms(start)).toBeGreaterThan(0.8);
    }
  });

  it('joined notes sing the next syllable each, and the text starts again after the last', async () => {
    await sing({ text: '!AA_ !IY_ !UW_ ' });
    const at = now();
    const heard: number[][] = [];
    for (let i = 0; i < 6; i++) {
      synth.triggerAttack('C3', at + i * 0.6);
      synth.triggerRelease(at + (i + 1) * 0.6);
    }
    const x = await render(3.6);
    for (let i = 0; i < 6; i++) heard.push(colour(part(x, i * 0.6 + 0.38, 0.2)));
    for (let i = 0; i < 3; i++) {
      expect(colourDistance(heard[i], heard[i + 1])).toBeGreaterThan(0.4);
      expect(colourDistance(heard[i], heard[i + 3])).toBeLessThan(0.15);
    }
  });

  it('joined notes each sound at their own pitch alone', async () => {
    await sing({ text: '!AA_ ' });
    const at = now();
    const notes = ['C3', 'E3', 'G3', 'D3'];
    notes.forEach((note, i) => {
      synth.triggerAttack(note, at + i * 0.6);
      synth.triggerRelease(at + (i + 1) * 0.6);
    });
    const x = await render(2.4);
    await sing({ text: '!AA_ ' });
    synth.triggerAttack('D3', now());
    const alone = rms(part(await render(0.6), 0.35, 0.2));
    notes.forEach((note, i) => expect(Math.abs(cents(pitchOf(part(x, i * 0.6 + 0.35, 0.2), hz(note)), hz(note)))).toBeLessThan(10));
    // The note before must not ring on inside the next one
    expect(rms(part(x, 3 * 0.6 + 0.35, 0.2)) / alone).toBeCloseTo(1, 1);
  });

  it('a note off ends the sound', async () => {
    await sing({ text: 'la' });
    synth.triggerAttack('C3', now());
    const held = rms(part(await render(0.8), 0.6, 0.2));
    synth.triggerRelease(now());
    const after = await render(2);
    expect(held).toBeGreaterThan(0.005);
    expect(rms(part(after, 1.5, 0.4))).toBeLessThan(held / 1000);
  });

  it('Stop is silent, drops the notes still to come, and the next play starts at the first syllable', async () => {
    await sing({ text: '!AA_ !IY_ ' });
    synth.triggerAttack('C3', now());
    const first = colour(part(await render(0.8), 0.5, 0.2));
    synth.triggerAttack('C3', now() + 0.3);
    synth.releaseAll();
    await render(0.05);
    expect(rms(await render(0.8))).toBeLessThan(1e-4);
    synth.triggerAttack('C3', now());
    expect(colourDistance(colour(part(await render(0.8), 0.5, 0.2)), first)).toBeLessThan(0.15);
  });

  it('the text, the voice colour and the speed move the sound', async () => {
    await sing({ text: '!AA_ ' });
    const hear = async (): Promise<number[]> => {
      synth.triggerAttack('C3', now());
      const x = await render(1.2);
      synth.triggerRelease(now());
      await render(1);
      return colour(part(x, 0.9, 0.2));
    };
    const plain = await hear();
    synth.applyConfig({ formantShift: 110 });
    expect(colourDistance(await hear(), plain)).toBeGreaterThan(0.3);
    synth.applyConfig({ formantShift: 64, text: '!IY_ ' });
    expect(colourDistance(await hear(), plain)).toBeGreaterThan(0.4);
    synth.applyConfig({ text: '!IY_\n!AA_ ', textNumber: 1 });
    expect(colourDistance(await hear(), plain)).toBeLessThan(0.15);
    // Slow speech is still on its way from "ee" to "ah" when fast speech has arrived
    synth.applyConfig({ text: '!IYAA_ ', textNumber: 0 });
    expect(colourDistance(await hear(), plain)).toBeLessThan(0.15);
    synth.applyConfig({ speed: 127 });
    expect(colourDistance(await hear(), plain)).toBeGreaterThan(0.3);
  });
});

describe('which V2 Speech instruments sing', () => {
  it('a new one is the V2 voice, a saved one stays SAM', () => {
    const made = { id: 1, name: 'Robot', type: 'synth', synthType: 'Synth', effects: [], volume: -12, pan: 0 } as InstrumentConfig;
    applySynthTypeDefaults(made, 'V2Speech', false);
    // The first factory preset of the type gives the text
    expect(made.v2Speech).toEqual({ ...NEW_V2_SPEECH, text: 'Ready' });
    expect(DEFAULT_V2_SPEECH.engine).toBeUndefined();
  });

  it('a change of voice on a live instrument builds the other synth, a change of text does not', () => {
    const calls: string[] = [];
    const engine = { invalidateInstrument: () => calls.push('rebuild'), updateComplexSynthParameters: () => calls.push('setting') };
    const inst = (v2Speech?: InstrumentConfig['v2Speech']): InstrumentConfig =>
      ({ id: 1, name: 'Robot', type: 'synth', synthType: 'V2', effects: [], volume: -12, pan: 0, v2Speech });
    const go = (before: InstrumentConfig, after: InstrumentConfig): void => {
      routeEngineUpdate(engine as unknown as Parameters<typeof routeEngineUpdate>[0], 1, after, { v2Speech: after.v2Speech }, before);
    };
    go(inst(), inst(NEW_V2_SPEECH));
    go(inst(DEFAULT_V2_SPEECH), inst(NEW_V2_SPEECH));
    go(inst(NEW_V2_SPEECH), inst({ ...NEW_V2_SPEECH, text: 'la' }));
    expect(calls).toEqual(['rebuild', 'rebuild', 'setting']);
  });

  it('a saved one renders the same SAM wave as before', async () => {
    const made: Float32Array[] = [];
    const spy = Object.assign(context, {
      createBuffer: (_c: number, length: number) => { const data = new Float32Array(length); made.push(data); return { length, getChannelData: () => data }; },
    });
    expect(spy).toBe(context);
    const saved = createV2SpeechSynth({ ...DEFAULT_V2_SPEECH, text: 'robot' });
    await saved.ready();
    expect(saved).toBeInstanceOf(V2SpeechSynth);
    // @ts-expect-error -- SamJs is a JavaScript library without types
    const SamJs = (await import('../../sam/samjs')).default;
    const sam = new SamJs({ pitch: 129, speed: 129, mouth: 128, throat: 128, singmode: true, phonetic: false }) as { buf32(t: string, p: boolean): Float32Array };
    expect(made[0].length).toBeGreaterThan(1000);
    expect(made[0]).toEqual(new Float32Array(sam.buf32('robot', false)));
    saved.dispose();
  });
});
