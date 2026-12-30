/**
 * What every machine of the lemus project (AGPL-3.0, https://github.com/lemus-dev/lemus) shares: the shape of its table,
 * its stored settings and the reading of them.
 *
 * Each machine is its own wasm module, public/lemus/<id>.js + .wasm, built from lemus-wasm/ behind one C interface.
 */
import { NKSSection } from '@/midi/performance/types';
import type { PackageConfig, PackageParam, PackageRom, SynthPackage } from '@engine/registry/SynthDescriptor';
import { packageValues } from '@engine/registry/packageValues';

export interface LemusPreset {
  name: string;
  /** Only what differs from the defaults */
  values: Readonly<Record<string, number>>;
}

/** Programs and sounds the user brings, from dumps of a unit. Never shipped and never fetched. */
export interface LemusRoms {
  /** Where the browser keeps them (MAMEROMStore). Never renamed. */
  store: string;
  /** Recognised by their SHA-1, whatever the files are called; the image has them one after the other */
  files: ReadonlyArray<{
    file: string; size: number; sha1: string; what: string;
    /** Other versions of it that work, by their SHA-1 */
    others?: readonly string[];
    /** The machine is whole without it: the note does not ask for it, `extras` does */
    extra?: true;
  }>;
  /** With optional files: the button that loads them, and the control it stands beside while one is missing */
  extras?: { beside: string; label: string };
  /** How many of the first files are the CPU's program; one when left out */
  program?: number;
  /** What works without them and what does not */
  missing: string;
}

export interface LemusMachine {
  /** Its name in public/lemus, unless `module` says another */
  id: string;
  /** The module of a machine that shares one */
  module?: string;
  params: readonly PackageParam[];
  presets: readonly LemusPreset[];
  roms?: LemusRoms;
  /** Settings that turn others with them: parameter key -> per value */
  alongWith?: Readonly<Record<string, ReadonlyArray<Readonly<Record<string, number>>>>>;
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
export const lemusValues = (machine: LemusMachine, params?: readonly (number | null | undefined)[]): number[] => packageValues(machine.params, params);

export const lemusPresetValues = (machine: LemusMachine, preset: LemusPreset): number[] =>
  machine.params.map((d) => preset.values[d.key] ?? d.def);

/** `params` with one control set, and the controls that turn with it */
export const lemusWithValue = (machine: LemusMachine, params: readonly number[], index: number, value: number): number[] => {
  const next = [...params];
  next[index] = value;
  const along = machine.alongWith?.[machine.params[index].key]?.[value];
  if (along) machine.params.forEach((p, i) => { if (p.key in along) next[i] = along[p.key]; });
  return next;
};

/** A preset for the common preset menu. `null`: this row is no part of the sound (only the CPU reads it). */
const lemusPresetSound = (machine: LemusMachine, preset: LemusPreset): { params: (number | null)[] } =>
  ({ params: lemusPresetValues(machine, preset).map((v, i) => (machine.params[i].needsRom || machine.params[i].button ? null : v)) });

/**
 * What an instrument stores when `update` (a preset, an editor write) goes over `current`: a preset has no memory of the
 * machine, so the recorded sequence stays, and the rows it leaves open keep their values.
 */
export function lemusWithSound(machine: LemusMachine, current: Partial<LemusConfig> | undefined, update: { params?: readonly (number | null)[]; state?: number[] }): LemusConfig {
  const params = (update.params ?? current?.params ?? []).map((v, i) => v ?? current?.params?.[i] ?? machine.params[i].def);
  const state = update.state ?? current?.state;
  return { ...update, params, ...(state && { state }) };
}

/** The presets of a machine in the common preset menu, and what choosing one stores */
export const lemusSounds = (machine: LemusMachine): Required<Pick<SynthPackage, 'factoryPresets' | 'mergeConfig'>> => ({
  factoryPresets: machine.presets.map((preset) => ({ name: preset.name, config: lemusPresetSound(machine, preset) })),
  mergeConfig: (current, update) => lemusWithSound(machine, current as LemusConfig | undefined, update as LemusConfig),
});

/** The ROMs of a machine for the common upload dialog. With more than one file, each may come alone: it goes beside those stored. */
export const lemusRom = ({ store, files, missing }: LemusRoms): PackageRom => ({
  key: store,
  files: `${files.map((f) => `${f.file} (${f.size} bytes, ${f.what})`).join(', ')}, as ${files.length === 1 ? 'it is' : 'they are'} or in a .zip`,
  note: `${missing} The ${files.length === 1 ? 'file stays' : 'files stay'} in this browser and ${files.length === 1 ? 'is' : 'are'} not saved in the song.`,
  optional: true,
  read: async (fileName, bytes) => {
    let offset = 0;
    // Fetched when it is used: the loader knows every package, so a plain import would go round in a circle
    const { romBySha1 } = await import('@engine/mame/MAMEROMLoader');
    return romBySha1({
      chipName: store, basePath: '', exact: true,
      files: files.flatMap(({ file, size, sha1, others = [] }) => {
        offset += size;
        return [sha1, ...others].map((digest) => ({ name: file, offset: offset - size, size, sha1: digest, required: files.length === 1 }));
      }),
    }, fileName, bytes);
  },
});
