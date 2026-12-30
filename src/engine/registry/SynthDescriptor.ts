/**
 * SynthDescriptor - Type definitions for the Synth Registry
 *
 * Each synth in DEViLBOX is described by a SynthDescriptor object.
 * This replaces the giant switch statements in InstrumentFactory and ToneEngine.
 */

import type { ToneAudioNode } from 'tone';
import type { FunctionComponent } from 'react';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { PackageSynthTypes } from '@typedefs/instrument/base';
import type { DevilboxSynth } from '@typedefs/synth';
import type { NKSSection } from '@/midi/performance/types';
import type { NKSTypeMapping } from '@/midi/performance/nksTaxonomy';
import type { SynthInfo } from '@constants/synthCategories/types';
import type { SynthHelp } from '@constants/synthHelp';

export type SynthCategory = 'tone' | 'wasm' | 'wam' | 'native';
export type LoadMode = 'eager' | 'lazy';

export interface TriggerOptions {
  accent?: boolean;
  slide?: boolean;
  hammer?: boolean;
  period?: number;
  channelIndex?: number;
  config: InstrumentConfig;
}

export interface ParameterDef {
  key: string;
  label: string;
  group?: string;
  type: 'knob' | 'select' | 'toggle' | 'text';
  min?: number;
  max?: number;
  default: number;
  options?: { value: number; label: string }[];
}

export interface RomConfig {
  required?: boolean;
  extensions?: string[];
  description?: string;
}

export interface SynthDescriptor {
  /** SynthType string — must match the SynthType union */
  id: string;
  /** Display name for UI */
  name: string;
  /** Category: tone (Tone.js), wasm, wam, native */
  category: SynthCategory;
  /** 'eager' = register at startup, 'lazy' = on first use */
  loadMode: LoadMode;

  // Factory — how to create an instance
  create: (config: InstrumentConfig) => ToneAudioNode | DevilboxSynth;

  // Audio
  /** Volume normalization offset in dB (replaces VOLUME_NORMALIZATION_OFFSETS) */
  volumeOffsetDb?: number;
  /** true = bypass AmigaFilter (native synths route to synthBus) — determined by isDevilboxSynth at runtime */
  useSynthBus?: boolean;
  /** true = one instance shared across channels (Furnace, TB-303, etc.) */
  sharedInstance?: boolean;

  // Trigger hooks — replace ToneEngine instanceof checks
  onTriggerAttack?: (synth: any, note: string, time: number, velocity: number, opts: TriggerOptions) => boolean;
  onTriggerRelease?: (synth: any, note: string | undefined, time: number, opts: TriggerOptions) => boolean;
  /**
   * true = a new attack on a channel restarts that channel's voice by itself, so a new note must not be preceded by
   * a separate release or cut of the old one. Furnace chips work this way: Furnace's own playback sends a lone
   * NOTE_ON for a new note (playback.cpp), and many chips latch keyOn/keyOff until the next tick, so a NOTE_OFF sent
   * in the same tick as the NOTE_ON wins and the new note never sounds.
   */
  attackRestartsVoice?: boolean;

  // UI
  controlsComponent?: string;
  hardwareComponent?: string;

  // Metadata
  parameters?: ParameterDef[];
  presetIds?: string[];
  commands?: string[];
  romConfig?: RomConfig;
}

/** One control of a packaged synth: the source of its stored value, knob page, MIDI route and lane. */
export interface PackageParam {
  key: string;
  name: string;
  /** Panel section the control sits in */
  section: string;
  min: number;
  max: number;
  def: number;
  /** A knob or wheel. Absent: whole steps, named by `choices`. */
  continuous?: true;
  choices?: readonly string[];
  /** The MIDI controller number a keyboard sends for it */
  cc?: number;
  /** Only the CPU of the machine reads it: without the user's ROM it does nothing */
  needsRom?: true;
  /** A panel button: on while it is held down */
  button?: true;
  /** The MIDI note a panel key plays while the ROM is not there; with it the CPU reads the key */
  note?: number;
  /** A plain sentence for the editor */
  hint?: string;
}

/** What an instrument stores for a packaged synth, under the package's `configKey` */
export interface PackageConfig {
  /** One value per row of `params`, in its order and units. So a row is only ever added at the end: elsewhere it shifts every value of every saved song. */
  params: number[];
  /** Memory of the machine itself, e.g. a recorded sequence */
  state?: number[];
}

export interface PackageControlsProps {
  config: Partial<PackageConfig>;
  onChange: (config: PackageConfig) => void;
  /** The instrument whose live voice reports lamps and memory */
  instrumentId?: number;
}

export interface PackagePanelProps {
  instrumentId?: number;
}

export interface PackageRom {
  /** Where MAMEROMStore keeps the image */
  key: string;
  /** The files, for the dialog */
  files: string;
  /** What the synth does without them, and that they stay in this browser */
  note: string;
  /** The synth plays without it: nothing asks for it until the user does */
  optional?: boolean;
  /** The image `loadROM(0, image)` of the synth takes, from an uploaded .zip or ROM file; throws with the reason when it is not usable */
  read: (fileName: string, bytes: ArrayBuffer) => Promise<Uint8Array>;
}

/**
 * A synth that lives in one folder under src/packages: the core asks this descriptor (SynthRegistry.packageOf) and names
 * the synth nowhere. The older synths are not packages yet; their wiring is spread over the core.
 *
 * Every package synth has an engine of its own: one instance per tracker channel, one more for the keys, which handles
 * held keys itself (with `sharedInstance` one instance for all of them); a changed setting goes to the running instances through `applyConfig`, never a new instance.
 */
export interface SynthPackage extends SynthDescriptor {
  /** The type songs store. Never renamed. */
  id: keyof PackageSynthTypes;
  /** The instrument field with the settings (PackageConfig), and the prefix of the knob ids: `<configKey>.<param key>`. Never renamed. */
  configKey: keyof InstrumentConfig & string;
  params: readonly PackageParam[];
  /** Knob page section of a panel section; the rest is synthesis */
  knobSections: Readonly<Record<string, NKSSection>>;
  nks: NKSTypeMapping;
  /** Its entry in the synth browser */
  catalog: Omit<SynthInfo, 'type'>;
  help: SynthHelp;
  /** The editor and the drawn front panel, fetched when they are first shown */
  loadControls: () => Promise<{ default: FunctionComponent<PackageControlsProps> }>;
  /** Absent only for a synth that never was a device with a front: then `noPanelReason` says so */
  noPanelReason?: string;
  loadPanel?: () => Promise<{ default: FunctionComponent<PackagePanelProps> }>;
  /** Its sounds for the common preset menu: a name and the settings stored under `configKey` */
  factoryPresets?: ReadonlyArray<{ name: string; config: object }>;
  /** ROM files the user has to bring, for the common upload dialog (showRomDialogForInstrument) */
  rom?: PackageRom;
  /** What is stored when `update` (a preset, an editor write) goes over the settings `current`. Absent: `update` as it is. */
  mergeConfig?: (current: unknown, update: unknown) => object;
}
