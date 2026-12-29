/**
 * What every machine of the lemus project (AGPL-3.0, https://github.com/lemus-dev/lemus) shares: the shape of its table,
 * its stored settings and the reading of them.
 *
 * Each machine is its own wasm module, public/lemus/<id>.js + .wasm, built from lemus-wasm/ behind one C interface.
 */
import { NKSSection } from '@/midi/performance/types';
import type { PackageConfig, PackageParam } from '@engine/registry/SynthDescriptor';

export interface LemusPreset {
  name: string;
  /** Only what differs from the defaults */
  values: Readonly<Record<string, number>>;
}

export interface LemusMachine {
  /** File name of the module in public/lemus */
  id: string;
  params: readonly PackageParam[];
  presets: readonly LemusPreset[];
}

/** `state` is the machine's battery-backed memory (the Pro-One's two recorded sequences) */
export type LemusConfig = PackageConfig;

declare module '@typedefs/instrument/defaults' {
  interface InstrumentConfig {
    /** Every lemus machine; which one follows from the synth type */
    lemus?: LemusConfig;
  }
}

/** The section of the knob pages a panel section belongs to; the rest is synthesis */
export const LEMUS_KNOB_SECTIONS: Readonly<Record<string, NKSSection>> = {
  Mixer: NKSSection.MIXER, Filter: NKSSection.FILTER, 'Filter Envelope': NKSSection.ENVELOPE, 'Amplifier Envelope': NKSSection.ENVELOPE,
  LFO: NKSSection.LFO, Modulation: NKSSection.MODULATION, 'Sequencer and Arpeggiator': NKSSection.SEQUENCER, Output: NKSSection.OUTPUT,
};

/** Full vector: defaults where the instrument stores nothing, the rest inside the control's range */
export const lemusValues = (machine: LemusMachine, params: readonly (number | null | undefined)[] = []): number[] =>
  machine.params.map((d, i) => {
    const v = params[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) return d.def;
    const inRange = Math.min(d.max, Math.max(d.min, v));
    return d.continuous ? inRange : Math.round(inRange);
  });

export const lemusPresetValues = (machine: LemusMachine, preset: LemusPreset): number[] =>
  machine.params.map((d) => preset.values[d.key] ?? d.def);
