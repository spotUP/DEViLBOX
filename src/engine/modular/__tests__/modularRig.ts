/** Offline render rig for the modular engine tests: real Web Audio, no device is opened. */
import { setDevilboxAudioContext } from '@/utils/audio-context';
import { MODULAR_INIT_PATCH } from '@/constants/modularPresets';
import type { ModuleInstance, ModularPatchConfig } from '@/types/modular';
import type { ModularSynth } from '../ModularSynth';
import type { ModularVoice } from '../ModularVoice';

export const RATE = 48000;

/** Init patch with a sine oscillator, edited. */
export function patch(edit: (p: ModularPatchConfig) => void = () => {}): ModularPatchConfig {
  const p = structuredClone(MODULAR_INIT_PATCH);
  p.modules.find((m) => m.id === 'vco1')!.parameters.waveform = 0;
  edit(p);
  return p;
}

export const cable = (from: string, to: string, amount = 1): ModularPatchConfig['connections'][number] => {
  const [source, target] = [from, to].map((end) => {
    const [moduleId, portId] = end.split('.');
    return { moduleId, portId };
  });
  return { id: `${from}-${to}`, source, target, amount };
};

/** A patch of exactly these modules ([id, descriptor, parameters]) and cables. */
export const only = (
  modules: [string, string, Record<string, number>?][],
  connections: ModularPatchConfig['connections'],
  polyphony = 1,
): ModularPatchConfig => patch((p) => {
  p.polyphony = polyphony;
  p.modules = modules.map(([id, descriptorId, parameters = {}]) => ({ id, descriptorId, parameters }));
  p.connections = connections;
});

export const moduleOf = (synth: ModularSynth, id: string, voice = 0): ModuleInstance =>
  (synth as unknown as { graph: { wake(): { voices: ModularVoice[] } } }).graph.wake().voices[voice].getModule(id)!;

export interface Rig { synth: ModularSynth; ctx: OfflineAudioContext; render: () => Promise<Float32Array> }

/** The synth on an offline context; `listenTo` renders the output port of one module of voice 1 instead of the mix. */
export async function build(config: ModularPatchConfig, seconds = 1, listenTo?: string): Promise<Rig> {
  const ctx = new OfflineAudioContext(1, RATE * seconds, RATE);
  setDevilboxAudioContext(ctx as unknown as AudioContext);
  const { ModularSynth } = await import('../ModularSynth');
  const synth = new ModularSynth(config);
  if (listenTo) {
    const [id, port] = listenTo.split('.');
    moduleOf(synth, id).ports.get(port)!.node!.connect(ctx.destination);
  } else synth.output.connect(ctx.destination);
  return { synth, ctx, render: async () => (await ctx.startRendering()).getChannelData(0) };
}

export const peak = (samples: Float32Array, from = 0, to = samples.length / RATE): number =>
  samples.subarray(from * RATE, to * RATE).reduce((max, v) => Math.max(max, Math.abs(v)), 0);

/** Upward zero crossings per second: the pitch in Hz between two times (default the last half second). */
export function pitch(samples: Float32Array, from = samples.length / RATE - 0.5, to = samples.length / RATE): number {
  let count = 0;
  for (let i = Math.max(1, Math.round(from * RATE)); i < to * RATE; i++) if (samples[i - 1] < 0 && samples[i] >= 0) count++;
  return count / (to - from);
}

/** Level of one frequency between two times. */
export function level(samples: Float32Array, hz: number, from = samples.length / RATE - 0.5, to = samples.length / RATE): number {
  const [a, b] = [Math.round(from * RATE), Math.round(to * RATE)];
  let re = 0, im = 0, sum = 0;
  for (let i = a; i < b; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - a)) / (b - a));
    re += samples[i] * w * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += samples[i] * w * Math.sin((2 * Math.PI * hz * i) / RATE);
    sum += w;
  }
  return (2 * Math.hypot(re, im)) / sum;
}
