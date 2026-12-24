/**
 * Helper functions and utilities for synth categories
 */

import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import type { SynthInfo, SynthCategory } from './types';
import { SYNTH_INFO } from './synthInfo';
import { SYNTH_CATEGORIES } from './categories';

/** Whole-song players with no note entry in their WASM (sc68: a 68000 song driver; eupmini: the EUP
 *  sequencer). A key on them cannot sound without a loaded song, so the picker leaves them out; a loaded song still shows them. */
export const SONG_ONLY_SYNTH_TYPES: ReadonlySet<SynthType> = new Set<SynthType>(['Sc68Synth', 'EupminiSynth']);

/** Kontakt plays only through the native bridge app, so the picker leaves it out (owner 2026-12-08);
 *  an NKS preset load still creates one. */
const BRIDGE_ONLY_SYNTH_TYPES: ReadonlySet<SynthType> = new Set<SynthType>(['Kontakt']);

/** MAME chips whose emulator was never built: no source in the project, no file in public/mame, so a key is silent.
 *  The picker and the preset lists leave them out; a saved song still opens with them. */
export const NO_ENGINE_SYNTH_TYPES: ReadonlySet<SynthType> = new Set<SynthType>(['MAMEPS1SPU', 'MAMESWP20', 'MAMERolandGP']);

// Get all pickable synth types as a flat list (sorted A-Z by short name)
export const ALL_SYNTH_TYPES: SynthType[] = (Object.keys(SYNTH_INFO) as SynthType[]).filter((t) => !SONG_ONLY_SYNTH_TYPES.has(t) && !BRIDGE_ONLY_SYNTH_TYPES.has(t) && !NO_ENGINE_SYNTH_TYPES.has(t)).sort((a, b) =>
  SYNTH_INFO[a].shortName.localeCompare(SYNTH_INFO[b].shortName)
);

// Helper to get category for a synth type (returns primary category)
export function getCategoryForSynth(synthType: SynthType): SynthCategory | undefined {
  return SYNTH_CATEGORIES.find((cat) => cat.synths.some((s) => s.type === synthType));
}

/**
 * Types without a catalog entry: only a loaded song or a preset makes one. They are shown under their format's name.
 * Why each stays out of the synth browser (checked 2026-12-20 against InstrumentFactory and the engine registry):
 * - Oidos: legacy alias; the browser lists OidosSynth. WaveSabreSynth: the browser lists its variants (WaveSabreSlaughter
 *   ...), whose key is not the type, so a loaded WaveSabre instrument needs this name. VFX: alias of MAMEVFX (listed).
 *   AUPlugin: a native Audio Unit through the bridge, picked in the AU plugin picker.
 * - UADEEditableSynth, NuadeSynth, EaglePlayerSynth: whole-song emulators of an Amiga player; no instrument of their own.
 * - DeltaMusic1Wasm, DeltaMusic2Wasm, DigMugWasm, InStereo2Wasm, SonicArrangerWasm: preset-bank keys of the listed
 *   DeltaMusic1/DeltaMusic2/DigMug/InStereo2/SonicArranger synths (same keyboard voice). JxsSynth: the voice of the listed
 *   JxsWasmSynth.
 * - QuadraComposerWasm, Voices8Wasm, DssWasm, GmcWasm, OktalyzerWasm, SoundFxWasm, KdmWasm: plain PCM (sample with
 *   volume/finetune/loop); a Sampler does the same.
 * - StoneTracker, MusicMaker V8, Ron Klaren, Art of Noise, Music Assembler, Ben Daglish, PumaTracker, Jochen Hippel,
 *   Fred Editor (FredReplayerWasm2), TFMXModule: whole-song replayers (WHOLE_SONG_SYNTH_TYPES) with no keyboard voice in
 *   InstrumentFactory; a key would fall to the default Tone synth. The browser lists RonKlarenWasm, Fred, TFMX, HippelCoSo
 *   and HippelSt for keys.
 * - PxTone, Ixalance, Psycle, V2M, ZXTune, Aylet, Psgplay, GME, S98, TFM, QSF, GSF, ASAP, FMP, MDX, PMD:
 *   whole-song players of a song file (WHOLE_SONG_SYNTH_TYPES); no per-instrument key entry.
 * - PiyoPiyo, Organya, Amiga Hybrid, Rob Hubbard ST: the same, but a key plays the open song's instrument (WHOLE_SONG_KEYBOARD_ENGINES).
 * - MAMEMultiPCM: no emulator source in mame-wasm, so silent; the browser lists FurnaceMULTIPCM, the same chip.
 */
export const UNCATALOGED_NAMES: Partial<Record<SynthType, string>> = {
  Oidos: 'Oidos', WaveSabreSynth: 'WaveSabre', VFX: 'Ensoniq VFX', AUPlugin: 'AU Plugin',
  UADEEditableSynth: 'UADE', NuadeSynth: 'nuade', EaglePlayerSynth: 'Eagleplayer',
  StoneTrackerSynth: 'StoneTracker', AmigaHybridSynth: 'Amiga Hybrid', MusicMakerSynth: 'MusicMaker V8', RonKlarenSynth: 'Ron Klaren',
  QuadraComposerWasmSynth: 'Quadra Composer', ArtOfNoiseSynth: 'Art of Noise', MusicAssemblerSynth: 'Music Assembler', BenDaglishSynth: 'Ben Daglish', Voices8WasmSynth: '8 Voices', PumaTrackerSynth: 'PumaTracker', HippelSynth: 'Jochen Hippel',
  DeltaMusic1WasmSynth: 'Delta Music 1', DeltaMusic2WasmSynth: 'Delta Music 2', DigMugWasmSynth: 'Digital Mugician', DssWasmSynth: 'Digital Sound Studio', FredReplayerWasmSynth2: 'Fred Editor', GmcWasmSynth: 'Game Music Creator',
  InStereo2WasmSynth: 'InStereo! 2.0', OktalyzerWasmSynth: 'Oktalyzer', SonicArrangerWasmSynth: 'Sonic Arranger', SoundFxWasmSynth: 'SoundFX', TFMXModuleSynth: 'TFMX',
  JxsSynth: 'JayTrax', KdmWasmSynth: 'Ken Silverman KDM', PiyoPiyoSynth: 'PiyoPiyo', PxtoneSynth: 'PxTone', OrganyaSynth: 'Organya', IxalanceSynth: 'Ixalance', CpsycleSynth: 'Psycle', V2MSynth: 'Farbrausch V2M',
  ZxtuneSynth: 'ZXTune', AyletSynth: 'ZX Spectrum AY', PsgplaySynth: 'Atari ST SNDH', GmeSynth: 'Game Music Emu', S98Synth: 'S98', TFMSynth: 'TFM Music Maker', QsfSynth: 'Capcom QSound', GsfSynth: 'Game Boy Advance', AsapSynth: 'Atari POKEY',
  FmplayerSynth: 'FMP / PLAY6', MdxminiSynth: 'MDX', PmdminiSynth: 'PMD',
  RobHubbardSTSynth: 'Rob Hubbard ST',
  MAMEMultiPCM: 'MultiPCM',
};

const UNKNOWN_SYNTH_INFO: SynthInfo = { type: 'Synth' as any, categories: [], name: 'Unknown', shortName: '???', description: '', bestFor: [], icon: 'Music2', color: 'text-text-secondary' };

/** The synth info of a type: its catalog entry, else its format's name, else the unknown entry. */
export function getSynthInfo(synthType: SynthType): SynthInfo {
  const name = UNCATALOGED_NAMES[synthType];
  return SYNTH_INFO[synthType] ?? (name ? { ...UNKNOWN_SYNTH_INFO, type: synthType, name, shortName: name, description: `${name} instrument` } : UNKNOWN_SYNTH_INFO);
}

/** An Audio Sculpture AM instrument: the StarTrekker AM engine and editor, under its own name. */
const AUDIO_SCULPTURE_INFO: Pick<SynthInfo, 'name' | 'shortName' | 'description' | 'bestFor'> = {
  name: 'Audio Sculpture',
  shortName: 'ADSC',
  description: 'Audio Sculpture AM synthesis (the StarTrekker AM engine): 4 waveforms with envelopes, vibrato and period shifting',
  bestFor: ['Amiga', 'AM synthesis', 'Audio Sculpture'],
};

/** An AHX instrument: the HivelyTracker engine and editor, under the AHX name. */
const AHX_INFO: Pick<SynthInfo, 'name' | 'shortName' | 'description'> = {
  name: 'AHX',
  shortName: 'AHX',
  description: 'Amiga AHX chip synth with 4 waveforms, filter sweeps, and performance lists',
};

/** A slot of a song's synth bank that plays through a generic engine (SynTracker's looped start wave, or a record without sound). */
const SYNTH_BANK_INFO: Pick<SynthInfo, 'name' | 'shortName' | 'description' | 'icon' | 'color'> = {
  name: 'Synth',
  shortName: 'Synth',
  description: "Synth instrument from the song's synth bank",
  icon: 'Music2',
  color: 'text-purple-400',
};

/**
 * The synth info an instrument is shown with: its synthType's, or its variant's (Audio Sculpture on the StarTrekker AM
 * engine, AHX on the HivelyTracker engine). Sampler and Synth only say which engine plays the slot, so in a format with
 * two banks the bank the file put the slot in names it.
 */
export function getInstrumentSynthInfo(instrument: Pick<InstrumentConfig, 'synthType' | 'startrekkerAM' | 'hively' | 'gtUltra' | 'metadata'>): SynthInfo {
  const info = getSynthInfo(instrument.synthType);
  if (instrument.synthType === 'Sampler' || instrument.synthType === 'Synth') {
    if (instrument.metadata?.bank === 'synth') return { ...info, ...SYNTH_BANK_INFO };
    if (instrument.metadata?.bank === 'sample') return SYNTH_INFO.Sampler;
  }
  if (instrument.synthType === 'GTUltraSynth' && instrument.gtUltra?.sid303) return SYNTH_INFO.Sid303 ?? info;
  if (instrument.synthType === 'StartrekkerAMSynth' && instrument.startrekkerAM?.variant === 'audioSculpture') return { ...info, ...AUDIO_SCULPTURE_INFO };
  if (instrument.synthType === 'HivelySynth' && instrument.hively?.format === 'AHX') return { ...info, ...AHX_INFO };
  return info;
}

/**
 * The instrument fields a pick from the synth catalog sets. Most catalog keys are
 * the engine synthType itself; a variant key (WaveSabreSlaughter) names its engine
 * type in `info.type` and selects the variant through `info.defaultConfig`.
 */
export function catalogSynthConfig(key: SynthType): Partial<InstrumentConfig> & { synthType: SynthType } {
  const info = SYNTH_INFO[key];
  if (!info) return { synthType: key };
  return { ...info.defaultConfig, synthType: info.type };
}

/** True when `instrument` is what picking catalog `key` produces (variant marker included). */
export function catalogKeyMatches(key: SynthType, instrument: Pick<InstrumentConfig, 'synthType' | 'xrns' | 'gtUltra'>): boolean {
  if (catalogSynthConfig(key).synthType !== instrument.synthType) return false;
  if (SYNTH_INFO[key]?.defaultConfig?.gtUltra?.sid303 && !instrument.gtUltra?.sid303) return false;
  const variant = SYNTH_INFO[key]?.defaultConfig?.xrns?.synthType;
  return !variant || instrument.xrns?.synthType === variant;
}

// Map Tailwind color classes to CSS hex values
const TAILWIND_HEX: Record<string, string> = {
  'text-accent-primary': '#ef4444',
  'text-red-300': '#fca5a5', 'text-red-400': '#f87171', 'text-red-500': '#ef4444', 'text-red-600': '#dc2626',
  'text-orange-300': '#fdba74', 'text-orange-400': '#fb923c', 'text-orange-500': '#f97316', 'text-orange-600': '#ea580c',
  'text-amber-300': '#fcd34d', 'text-amber-400': '#fbbf24', 'text-amber-500': '#f59e0b', 'text-amber-600': '#d97706',
  'text-yellow-300': '#fde047', 'text-yellow-400': '#facc15', 'text-yellow-500': '#eab308',
  'text-lime-400': '#a3e635', 'text-lime-500': '#84cc16',
  'text-green-300': '#86efac', 'text-green-400': '#4ade80', 'text-green-500': '#22c55e',
  'text-emerald-400': '#34d399', 'text-emerald-500': '#10b981',
  'text-teal-300': '#5eead4', 'text-teal-400': '#2dd4bf', 'text-teal-500': '#14b8a6',
  'text-cyan-300': '#67e8f9', 'text-cyan-400': '#22d3ee', 'text-cyan-500': '#06b6d4',
  'text-sky-400': '#38bdf8', 'text-sky-500': '#0ea5e9',
  'text-blue-300': '#93c5fd', 'text-blue-400': '#60a5fa', 'text-blue-500': '#3b82f6',
  'text-indigo-400': '#818cf8', 'text-indigo-500': '#6366f1',
  'text-violet-400': '#a78bfa', 'text-violet-500': '#8b5cf6', 'text-violet-600': '#7c3aed',
  'text-purple-300': '#d8b4fe', 'text-purple-400': '#c084fc', 'text-purple-500': '#a855f7',
  'text-fuchsia-400': '#e879f9', 'text-fuchsia-500': '#d946ef',
  'text-pink-300': '#f9a8d4', 'text-pink-400': '#f472b6', 'text-pink-500': '#ec4899',
  'text-rose-400': '#fb7185', 'text-rose-500': '#f43f5e',
  'text-gray-300': '#d1d5db', 'text-gray-400': '#9ca3af', 'text-gray-500': '#6b7280',
  'text-slate-300': '#cbd5e1', 'text-slate-400': '#94a3b8',
  'text-stone-300': '#d6d3d1', 'text-stone-400': '#a8a29e',
  'text-white': '#ffffff',
  // Design system token aliases
  'text-text-primary': '#f2f0f0', 'text-text-secondary': '#a8a0a0', 'text-text-muted': '#686060',
  'text-accent-highlight': '#22d3ee',
};

export function tailwindToHex(twClass: string): string {
  return TAILWIND_HEX[twClass] ?? '#ef4444';
}
