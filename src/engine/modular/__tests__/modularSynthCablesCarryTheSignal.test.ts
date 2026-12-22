/**
 * Modular cables and knobs that were drawn in the editor but did nothing in the sound:
 * the amount knob of a cable and cables into ports without a scale node, and the
 * octave knob while a note is held. Rendered with real Web Audio offline (no device is opened).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { setDevilboxAudioContext } from '@/utils/audio-context';
import { MODULAR_INIT_PATCH } from '@/constants/modularPresets';
import type { ModuleInstance, ModularPatchConfig } from '@/types/modular';
import type { ModularSynth } from '../ModularSynth';
import type { ModularVoice } from '../ModularVoice';

const RATE = 48000;
let ctx: OfflineAudioContext;

beforeAll(() => { installRealWebAudio(); });

const moduleOf = (synth: ModularSynth, id: string): ModuleInstance =>
  (synth as unknown as { graph: { wake(): { voices: ModularVoice[] } } }).graph.wake().voices[0].getModule(id)!;

/** Init patch with a sine oscillator, edited. */
function patch(edit: (p: ModularPatchConfig) => void = () => {}): ModularPatchConfig {
  const p = structuredClone(MODULAR_INIT_PATCH);
  p.modules.find((m) => m.id === 'vco1')!.parameters.waveform = 0;
  edit(p);
  return p;
}

const cable = (from: string, to: string, amount: number): ModularPatchConfig['connections'][number] => {
  const [source, target] = [from, to].map((end) => {
    const [moduleId, portId] = end.split('.');
    return { moduleId, portId };
  });
  return { id: `${from}-${to}`, source, target, amount };
};

async function build(config: ModularPatchConfig, seconds = 1): Promise<ModularSynth> {
  ctx = new OfflineAudioContext(1, RATE * seconds, RATE);
  setDevilboxAudioContext(ctx as unknown as AudioContext);
  const { ModularSynth } = await import('../ModularSynth');
  const synth = new ModularSynth(config);
  synth.output.connect(ctx.destination);
  return synth;
}

const render = async (): Promise<Float32Array> => (await ctx.startRendering()).getChannelData(0);
const peak = (samples: Float32Array): number => samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
/** Upward zero crossings: the pitch in Hz over the last half second. */
const pitch = (samples: Float32Array): number => {
  let count = 0;
  for (let i = samples.length - RATE / 2; i < samples.length; i++) if (samples[i - 1] < 0 && samples[i] >= 0) count++;
  return count * 2;
};

/** Loudest sample of the init patch with this amount on the oscillator cable, optionally edited live. */
async function levelAt(amount: number, editedTo?: number): Promise<number> {
  const withAmount = (value: number) => patch((p) => { p.connections.find((c) => c.id === 'conn1')!.amount = value; });
  const synth = await build(withAmount(amount));
  synth.triggerAttack(60, 0);
  if (editedTo !== undefined) synth.applyConfig(withAmount(editedTo));
  return peak(await render());
}

describe('the amount knob of a cable', () => {
  it('scales the signal of the cable', async () => {
    const full = await levelAt(1);
    expect(full).toBeGreaterThan(0.01);
    expect(await levelAt(0.5) / full).toBeCloseTo(0.5, 2);
    expect(await levelAt(0)).toBe(0);
  });

  it('is heard when it is turned on a sounding patch, without rewiring', async () => {
    expect(await levelAt(1, 0)).toBe(0);
    expect(await levelAt(0, 1)).toBeCloseTo(await levelAt(1), 5);
  });

  it('counts once between two shared modules, whatever the number of voices', async () => {
    const heard = async (polyphony: number): Promise<number> => {
      const synth = await build(patch((p) => {
        p.polyphony = polyphony;
        p.modules.push({ id: 'midi', descriptorId: 'MIDIIn', parameters: {} });
        p.modules.push({ id: 'lfo1', descriptorId: 'LFO', parameters: { rate: 20 } });
        p.connections.push(cable('midi.velocity', 'lfo1.rate', 1));
      }), 4);
      synth.output.disconnect();
      moduleOf(synth, 'lfo1').ports.get('output')!.node!.connect(ctx.destination);
      const samples = await render();
      return samples.reduce((n, v, i) => n + (i > 0 && samples[i - 1] < 0 && v >= 0 ? 1 : 0), 0) / 4;
    };
    // 20 Hz + 1 from the cable
    expect(await heard(1)).toBeCloseTo(21, 0);
    expect(await heard(4)).toBeCloseTo(21, 0);
  });
});

describe('cables into the pitch inputs of the oscillator', () => {
  it.each(['pitch', 'fm'])('a control signal of 1 on %s raises the note one octave', async (port) => {
    const sounding = async (amount: number): Promise<number> => {
      const synth = await build(patch((p) => {
        p.modules.push({ id: 'midi', descriptorId: 'MIDIIn', parameters: {} });
        p.connections.push(cable('midi.velocity', `vco1.${port}`, amount));
      }));
      synth.triggerAttack(60, 0);
      return pitch(await render());
    };
    const plain = await sounding(0);
    expect(await sounding(1) / plain).toBeCloseTo(2, 1);
    expect(await sounding(0.5) / plain).toBeCloseTo(Math.SQRT2, 1);
  });

  it('MIDI In pitch leaves the note alone: the oscillator already follows the key', async () => {
    const sounding = async (wired: boolean): Promise<number> => {
      const synth = await build(patch((p) => {
        p.modules.push({ id: 'midi', descriptorId: 'MIDIIn', parameters: {} });
        if (wired) p.connections.push(cable('midi.pitch', 'vco1.pitch', 1));
      }));
      synth.triggerAttack(60, 0);
      return pitch(await render());
    };
    expect(await sounding(true)).toBe(await sounding(false));
  });
});

describe('the octave knob', () => {
  it('moves a held note at once, to the pitch a new note would have', async () => {
    const held = await build(patch());
    held.triggerAttack(60, 0);
    held.set('vco1.octave', 1);
    const moved = pitch(await render());
    const fresh = await build(patch());
    fresh.set('vco1.octave', 1);
    fresh.triggerAttack(60, 0);
    expect(moved).toBe(pitch(await render()));
  });
});
