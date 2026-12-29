/**
 * Factory Presets - 36+ ready-to-use instrument presets
 * Organized by category: Bass, Leads, Pads, Drums, FX
 * Includes all TB-303 presets from tb303Presets.ts
 */

import type { InstrumentPreset, WobbleBassConfig } from '../../types/instrument';
import { TB303_PRESETS } from '../tb303Presets';
import { ODIN2_PRESETS, type Odin2PresetEntry } from '../odin2PresetIndex';
import { byName, type PresetGroupKey } from '@lib/presets/presetGroups';
import { ODIN2_PRESET_PARAM_KEY } from '@engine/vstbridge/odin2Preset';
import { FURNACE_PRESETS } from '../furnacePresets';
import { DUB_SIREN_PRESETS } from '../dubSirenPresets';
import { SPACE_LASER_PRESETS } from '../spaceLaserPresets';
import { V2_PRESETS } from '../v2Presets';
import { SYNARE_PRESETS } from '../synarePresets';
import { DRUMNIBUS_PRESETS as DRUMNIBUS_KIT_PRESETS } from '../drumnibusPresets';
import {
  V2_FACTORY_PRESETS, V2_SPEECH_PRESETS, V2_KEYS_PRESETS, V2_BASS_PRESETS, V2_BRASS_PRESETS, V2_DRUMS_PRESETS,
  V2_EFFECTS_PRESETS, V2_LEADS_PRESETS, V2_PADS_PRESETS, V2_STRINGS_PRESETS, V2_SYNTHS_PRESETS, V2_INITPATCHES_PRESETS,
} from '../v2FactoryPresets';
import { SAM_PRESETS } from '../samPresets';
import { PINK_TROMBONE_FACTORY_PRESETS } from '../pinkTrombonePresets';
import { DECTALK_PRESETS } from '../dectalkPresets';
import { MAME_CHIP_PRESETS } from '../mameChipPresets';
import { NO_ENGINE_SYNTH_TYPES } from '../synthCategories';
import { DX7_FACTORY_PRESETS, OBXD_FACTORY_PRESETS } from '../jucePresets';
import { FURNACE_CHIP_PRESETS } from '../furnaceChipPresets';
import { SAMPLE_PACK_PRESETS, WAVETABLE_PACK_PRESETS } from '../samplePresets';
import { AMI_PRESETS } from '../amiPresets';
import { BUZZMACHINE_FACTORY_PRESETS, BUZZMACHINE_GENERIC_PRESETS } from '../buzzmachineFactoryPresets';
import { MAKK_FACTORY_PRESETS } from '../makkPresets';
import { HARMONIC_PRESETS } from '../harmonicPresets';
import { GOLDEN_ERA_KIT } from '../synthPresets/upRoughSoftsynth';
import { WOBBLE_BASS_PRESETS } from '../synthPresets/wobbleBass';
import { DJ_ONE_SHOT_PRESETS } from '../djOneShotPresets';
import { NOSTALGICPLAYER_BANKS } from '../nostalgicPlayerPresets';
import { ZYNTHIAN_PRESETS } from '../zynthianPresets';
import { HIVELY_PRESETS } from '../hivelyPresets';
import { KLYS_FACTORY_PRESETS } from '../klysPresets';
import { PLAITS_PRESETS } from '@engine/plaits/plaitsPresets';
import { ELEMENTS_PRESETS } from '@engine/elements/elementsPresets';
import { D50_PRESETS, d50PresetParameters } from '@engine/d50/d50Presets';
import { D50_BANKS } from '@engine/d50/d50BankPresets';
import { D50_INIT_PATCH } from '@engine/d50/d50Patch';
import { D50_NAMES, d50NameOf } from '@engine/d50/d50Params';
import { RINGS_PRESETS } from '@engine/rings/ringsPresets';
import { getPresetsForSynthType } from '../synthPresets/allPresets';
import { LEMUS_TYPES, lemusTableOf } from '@engine/lemus/lemusMachines';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import { synthPresetToInstrumentFields } from '@lib/presets/synthPresetFields';

// Re-export all per-category preset arrays
export { BASS_PRESETS } from './bass';
export { LEAD_PRESETS } from './lead';
export { PAD_PRESETS } from './pad';
export { DRUM_PRESETS } from './drum';
export { CHIP_PRESETS } from './chip';
export { TR909_PRESETS } from './tr909';
export { TR808_PRESETS } from './tr808';
export { FX_PRESETS } from './fx';
export { WAM_PRESETS } from './wam';
export { TR505_PRESETS } from './tr505';
export { TR707_PRESETS } from './tr707';
export { DRUMNIBUS_PRESETS } from './drumnibus';
export { MAME_PRESETS } from './mame';
export { ORGAN_PRESETS } from './organ';
export { MODULE_PRESETS } from './module';

// Import them for use in aggregation below
import { BASS_PRESETS } from './bass';
import { SID_BANK_PRESETS, sidPresetGroup } from './sidPresets';
import { LEAD_PRESETS } from './lead';
import { PAD_PRESETS } from './pad';
import { DRUM_PRESETS } from './drum';
import { CHIP_PRESETS } from './chip';
import { TR909_PRESETS } from './tr909';
import { TR808_PRESETS } from './tr808';
import { FX_PRESETS } from './fx';
import { WAM_PRESETS } from './wam';
import { TR505_PRESETS } from './tr505';
import { TR707_PRESETS } from './tr707';
import { DRUMNIBUS_PRESETS } from './drumnibus';
import { MAME_PRESETS } from './mame';
import { ORGAN_PRESETS } from './organ';
import { MODULE_PRESETS } from './module';
import { CINTER_PRESETS } from '@generated/cinterPresets';
import { SONIX_PRESETS } from '@generated/sonixPresets';

// ============================================================================
// COMBINED FACTORY PRESETS
// ============================================================================

// The Up Rough Softsynth Golden Era kit as instrument presets, shared by the dropdown and the Presets tab
const UPROUGH_SOFTSYNTH_FACTORY_PRESETS: InstrumentPreset['config'][] = GOLDEN_ERA_KIT.map((p) => ({
  type: 'synth' as const,
  name: p.name,
  synthType: 'UpRoughSoftsynth' as const,
  volume: -8,
  pan: 0,
  effects: [],
  upRoughSoftsynth: p.config,
}));

// ============================================================================
// PRESET GROUPS (category > subcategory in the preset dropdowns)
// ============================================================================

// Kept beside the configs, not in them: a picked preset's config is spread into the instrument.
const PRESET_GROUP_KEYS = new WeakMap<object, PresetGroupKey>();
function tagPresetGroup(presets: readonly object[], key: PresetGroupKey): void {
  for (const p of presets) PRESET_GROUP_KEYS.set(p, key);
}

/** Category > subcategory of a factory preset, when its source carries one; undefined otherwise. */
export function getFactoryPresetGroupKey(preset: object): PresetGroupKey | undefined {
  return PRESET_GROUP_KEYS.get(preset);
}

/** Odin2 folder layout: Factory > <category>; the community packs are one folder each. */
export function odin2PresetGroupKey(p: Odin2PresetEntry): PresetGroupKey {
  return p.pack === 'factory' ? { category: 'Factory', subcategory: p.category } : { category: p.category };
}

// V2 factory banks, one source file each.
for (const [category, bank] of [
  ['Speech', V2_SPEECH_PRESETS], ['Keys', V2_KEYS_PRESETS], ['Bass', V2_BASS_PRESETS], ['Brass', V2_BRASS_PRESETS],
  ['Drums', V2_DRUMS_PRESETS], ['Effects', V2_EFFECTS_PRESETS], ['Leads', V2_LEADS_PRESETS], ['Pads', V2_PADS_PRESETS],
  ['Strings', V2_STRINGS_PRESETS], ['Synths', V2_SYNTHS_PRESETS], ['Init Patches', V2_INITPATCHES_PRESETS],
] as const) tagPresetGroup(bank, { category });

// Elements and Rings: one preset per resonator model (engine/elements, engine/rings)
const ELEMENTS_FACTORY_PRESETS: InstrumentPreset['config'][] = ELEMENTS_PRESETS.map((p) => ({
  type: 'synth' as const, name: p.name, synthType: 'Elements' as const, volume: -8, pan: 0, effects: [], elements: { ...p.config },
}));
const RINGS_FACTORY_PRESETS: InstrumentPreset['config'][] = RINGS_PRESETS.map((p) => ({
  type: 'synth' as const, name: p.name, synthType: 'Rings' as const, volume: -8, pan: 0, effects: [], rings: { ...p.config },
}));

// Roland D-50: the starting patch, our own bank (engine/d50/d50Presets.ts), then the three supplied banks
// (engine/d50/d50BankPresets.ts, third-party patches under their own names). Every preset carries every patch byte.
const D50_NEEDS_ROM = ' (needs wave ROM)';
const d50FactoryPreset = (name: string, bytes: Uint8Array, group: PresetGroupKey): InstrumentPreset['config'] => {
  const preset = { type: 'synth' as const, name, synthType: 'D50' as const, volume: -8, pan: 0, effects: [], parameters: d50PresetParameters(bytes) };
  PRESET_GROUP_KEYS.set(preset, group);
  return preset;
};
const D50_FACTORY_PRESETS: InstrumentPreset['config'][] = [
  d50FactoryPreset('D50 Init', D50_INIT_PATCH, { category: 'DEViLBOX', subcategory: 'Init' }),
  ...D50_PRESETS.map((p) => d50FactoryPreset(p.name + (p.needsRom ? D50_NEEDS_ROM : ''), p.bytes, { category: 'DEViLBOX', subcategory: p.group })),
  ...D50_BANKS.flatMap((bank) => bank.patches.map((patch, place) => {
    const bytes = Uint8Array.from(atob(patch), (c) => c.charCodeAt(0));
    const name = d50NameOf(D50_NAMES[0], (p) => bytes[p]).trim();
    return d50FactoryPreset(name + (bank.needsRom.includes(place) ? D50_NEEDS_ROM : ''), bytes, { category: bank.group });
  })),
];

// Plaits: one preset per upstream engine (engine/plaits/plaitsPresets.ts)
const PLAITS_FACTORY_PRESETS: InstrumentPreset['config'][] = PLAITS_PRESETS.map((p) => ({
  type: 'synth' as const,
  name: p.name,
  synthType: 'Plaits' as const,
  volume: -8,
  pan: 0,
  effects: [],
  plaits: { ...p.config },
}));

// Odin2 bundled banks (factory GPL bank + community packs): each entry names a .odin file that the
// synth restores whole through its 'loadPreset' command (see engine/vstbridge/odin2Preset.ts).
const ODIN2_FACTORY_PRESETS: InstrumentPreset['config'][] = ODIN2_PRESETS.map((p) => {
  const preset: InstrumentPreset['config'] = {
    type: 'synth' as const,
    name: p.name,
    synthType: 'Odin2' as const,
    volume: -12,
    pan: 0,
    effects: [],
    parameters: { [ODIN2_PRESET_PARAM_KEY]: p.id },
  };
  PRESET_GROUP_KEYS.set(preset, odin2PresetGroupKey(p));
  return preset;
});

// SID banks: one submenu per group
for (const p of SID_BANK_PRESETS) tagPresetGroup([p], { category: sidPresetGroup(p) ?? 'Lead' });

// Wobble Bass: the synth's one preset list, one submenu per genre. The first three live in bass.ts.
const WOBBLE_BASS_FACTORY_PRESETS: InstrumentPreset['config'][] = WOBBLE_BASS_PRESETS.map((p) => {
  const preset: InstrumentPreset['config'] = {
    type: 'synth' as const, name: p.name, synthType: 'WobbleBass' as const, volume: -10, pan: 0, effects: [], wobbleBass: p.config as unknown as WobbleBassConfig,
  };
  tagPresetGroup([preset], { category: p.genre });
  return preset;
});
for (const p of BASS_PRESETS) {
  if (p.synthType === 'WobbleBass') tagPresetGroup([p], { category: p.wobbleBass?.mode === 'reese' ? 'Drum and Bass' : 'Dubstep' });
}

/**
 * The synths whose own preset list (synthPresets/) joins the preset dropdown: before 2026-12-25 only the drum pads
 * listed it, and the instrument header showed one to four sounds. A name the hand-written lists already hold keeps
 * that entry (songs and the new-instrument default use it); the rest follow, one folder per kind of sound.
 */
export const SOFT_SYNTH_PRESET_TYPES = ['SuperSaw', 'StringMachine', 'PWMSynth', 'PolySynth', 'FormantSynth', 'Organ', 'FMSynth', 'MonoSynth', 'Wavetable', 'HarmonicSynth'] as const;
const SOFT_PRESET_FOLDER = { bass: 'Bass', lead: 'Lead', pad: 'Pad', key: 'Keys', fx: 'Effects', drum: 'Drums', pluck: 'Pluck', string: 'Strings' } as const;
const SOFT_SYNTH_FACTORY_PRESETS: InstrumentPreset['config'][] = SOFT_SYNTH_PRESET_TYPES.flatMap((synthType) => {
  const written = new Set([...BASS_PRESETS, ...LEAD_PRESETS, ...PAD_PRESETS, ...ORGAN_PRESETS, ...FX_PRESETS, ...WAVETABLE_PACK_PRESETS, ...HARMONIC_PRESETS]
    .filter((p) => p.synthType === synthType).map((p) => p.name));
  return getPresetsForSynthType(synthType).filter((p) => !written.has(p.name)).map((p) => {
    const preset: InstrumentPreset['config'] = {
      type: 'synth' as const, name: p.name, synthType, effects: [], volume: p.volume ?? -10,
      ...synthPresetToInstrumentFields(synthType, p.config), pan: 0,
    };
    tagPresetGroup([preset], { category: SOFT_PRESET_FOLDER[p.category] });
    return preset;
  });
});

/** The MAME chip presets whose chip has an engine. */
export const PLAYABLE_MAME_CHIP_PRESETS = MAME_CHIP_PRESETS.filter((p) => !p.synthType || !NO_ENGINE_SYNTH_TYPES.has(p.synthType));

/** The packaged synths, and the lemus machines that are not packages yet, bring their sounds themselves */
const tableOf = (synthType: string) => SynthRegistry.packageOf(synthType) ?? lemusTableOf(synthType);
const PACKAGE_PRESETS = [...LEMUS_TYPES, ...SynthRegistry.packages().map((p) => p.id)].flatMap((synthType) => {
  const { configKey = '', factoryPresets = [] } = tableOf(synthType) ?? {};
  return factoryPresets.map((preset) => ({ type: 'synth', synthType, name: preset.name, [configKey]: preset.config }) as InstrumentPreset['config']);
});

export const FACTORY_PRESETS: InstrumentPreset['config'][] = [
  ...PACKAGE_PRESETS,
  ...BASS_PRESETS,
  ...LEAD_PRESETS,
  ...PAD_PRESETS,
  ...DRUM_PRESETS,
  ...MAME_PRESETS,
  ...PLAYABLE_MAME_CHIP_PRESETS,
  ...ORGAN_PRESETS,
  ...MODULE_PRESETS,
  ...TR808_PRESETS,
  ...TR909_PRESETS,
  ...TR707_PRESETS,
  ...TR505_PRESETS,
  ...CHIP_PRESETS,
  ...FURNACE_PRESETS,
  ...FURNACE_CHIP_PRESETS,
  ...FX_PRESETS,
  ...WAM_PRESETS,
  // DUB_SIREN_PRESETS already included via BASS_PRESETS
  ...SPACE_LASER_PRESETS,
  ...V2_PRESETS,
  ...V2_FACTORY_PRESETS,
  ...SAM_PRESETS,
  ...PINK_TROMBONE_FACTORY_PRESETS,
  ...DECTALK_PRESETS,
  ...DRUMNIBUS_PRESETS,
  ...DRUMNIBUS_KIT_PRESETS,
  ...DX7_FACTORY_PRESETS,
  ...OBXD_FACTORY_PRESETS,
  ...SAMPLE_PACK_PRESETS,
  ...WAVETABLE_PACK_PRESETS,
  ...BUZZMACHINE_FACTORY_PRESETS,
  // The same presets under the generic 'Buzzmachine' type (any Buzz machine
  // instrument); the header dropdown filters them by machine. Not in the 'Buzz'
  // category below, which lists each generator preset once.
  ...BUZZMACHINE_GENERIC_PRESETS,
  ...MAKK_FACTORY_PRESETS,
  ...DJ_ONE_SHOT_PRESETS,
  ...ZYNTHIAN_PRESETS,
  ...HIVELY_PRESETS,
  // Klystrack instruments (a whole MusInstrument each; chosen through applyKlysPreset)
  ...KLYS_FACTORY_PRESETS,
  // Cinter4 voices ripped from bundled Cinter songs (generated)
  ...CINTER_PRESETS,
  // Sonix synth voices ripped from .instr files (generated)
  ...SONIX_PRESETS,
  // Up Rough Softsynth Golden Era kit, derived from its one preset list
  ...UPROUGH_SOFTSYNTH_FACTORY_PRESETS,
  ...WOBBLE_BASS_FACTORY_PRESETS,
  // The additive synth's hand-written sounds: until 2026-12-26 only the browser category held them, the dropdown none
  ...HARMONIC_PRESETS,
  ...SOFT_SYNTH_FACTORY_PRESETS,
  ...SID_BANK_PRESETS,
  // Odin2 bundled banks, derived from the one preset index
  ...ODIN2_FACTORY_PRESETS,
  ...PLAITS_FACTORY_PRESETS,
  ...ELEMENTS_FACTORY_PRESETS,
  ...RINGS_FACTORY_PRESETS,
  // Player Init
  {
    type: 'synth' as const,
    name: 'Sample Player',
    synthType: 'Player' as const,
    volume: -6,
    pan: 0,
    effects: [],
  },
  // === Init presets for synths without dedicated presets ===
  { type: 'synth' as const, name: 'Tonewheel Organ Init', synthType: 'TonewheelOrgan' as const, volume: -8, pan: 0, effects: [] },
  { type: 'synth' as const, name: 'Melodica Init', synthType: 'Melodica' as const, volume: -8, pan: 0, effects: [] },
  { type: 'synth' as const, name: 'Modular Synth Init', synthType: 'ModularSynth' as const, volume: -8, pan: 0, effects: [] },
  { type: 'synth' as const, name: 'SunVox Init', synthType: 'SunVoxSynth' as const, volume: -8, pan: 0, effects: [] },
  // WAM plugins
  { type: 'synth' as const, name: 'WAM Synth101 Init', synthType: 'WAMSynth101' as const, volume: -8, pan: 0, effects: [] },
  { type: 'synth' as const, name: 'WAM OBXd Init', synthType: 'WAMOBXd' as const, volume: -8, pan: 0, effects: [] },
  { type: 'synth' as const, name: 'WAM TinySynth Init', synthType: 'WAMTinySynth' as const, volume: -8, pan: 0, effects: [] },
  { type: 'synth' as const, name: 'WAM Faust Flute Init', synthType: 'WAMFaustFlute' as const, volume: -8, pan: 0, effects: [] },
  // External plugin bridges
  { type: 'synth' as const, name: 'DX7 Init', synthType: 'DX7' as const, volume: -8, pan: 0, effects: [] },
  { type: 'synth' as const, name: 'OBXf Init', synthType: 'OBXf' as const, volume: -8, pan: 0, effects: [] },
  ...D50_FACTORY_PRESETS,
  { type: 'synth' as const, name: 'Surge Init', synthType: 'Surge' as const, volume: -8, pan: 0, effects: [] },
  { type: 'synth' as const, name: 'Vital Init', synthType: 'Vital' as const, volume: -8, pan: 0, effects: [] },
  { type: 'synth' as const, name: 'Helm Init', synthType: 'Helm' as const, volume: -8, pan: 0, effects: [] },
  { type: 'synth' as const, name: 'Amsynth Init', synthType: 'Amsynth' as const, volume: -8, pan: 0, effects: [] },
  { type: 'synth' as const, name: 'Monique Init', synthType: 'Monique' as const, volume: -8, pan: 0, effects: [] },
  { type: 'synth' as const, name: 'VL-1 Piano', synthType: 'VL1' as const, volume: -6, pan: 0, effects: [] },
  { type: 'synth' as const, name: 'Sorcer Init', synthType: 'Sorcer' as const, volume: -8, pan: 0, effects: [] },
  { type: 'synth' as const, name: 'SuperCollider Init', synthType: 'SuperCollider' as const, volume: -8, pan: 0, effects: [] },
];

// Preset categories for browsing
export const PRESET_CATEGORIES = {
  Bass: BASS_PRESETS,
  Leads: LEAD_PRESETS,
  Pads: PAD_PRESETS,
  Drums: DRUM_PRESETS,
  MAME: [...MAME_PRESETS, ...PLAYABLE_MAME_CHIP_PRESETS],
  Keys: ORGAN_PRESETS,
  Module: MODULE_PRESETS,
  'TR-808': TR808_PRESETS,
  'TR-909': TR909_PRESETS,
  'TR-707': TR707_PRESETS,
  'TR-505': TR505_PRESETS,
  Chip: CHIP_PRESETS,
  Furnace: [...FURNACE_PRESETS, ...FURNACE_CHIP_PRESETS],
  FX: FX_PRESETS,
  WAM: WAM_PRESETS,
  Dub: [...DUB_SIREN_PRESETS, ...SPACE_LASER_PRESETS, ...V2_PRESETS, ...V2_FACTORY_PRESETS, ...SYNARE_PRESETS],
  DubSiren: DUB_SIREN_PRESETS,
  SpaceLaser: SPACE_LASER_PRESETS,
  V2: [...V2_PRESETS, ...V2_FACTORY_PRESETS],
  Sam: SAM_PRESETS,
  Synare: SYNARE_PRESETS,
  Drumnibus: [...DRUMNIBUS_KIT_PRESETS, ...DRUMNIBUS_PRESETS],
  DX7: DX7_FACTORY_PRESETS,
  OBXd: OBXD_FACTORY_PRESETS,
  Samples: SAMPLE_PACK_PRESETS,
  Wavetables: WAVETABLE_PACK_PRESETS,
  Amiga: AMI_PRESETS,
  Buzz: BUZZMACHINE_FACTORY_PRESETS,
  Makk: MAKK_FACTORY_PRESETS,
  Harmonic: HARMONIC_PRESETS,
  'DJ FX': DJ_ONE_SHOT_PRESETS,
  'Up Rough': UPROUGH_SOFTSYNTH_FACTORY_PRESETS,
  'Wobble Bass': WOBBLE_BASS_FACTORY_PRESETS,
  'Soft Synths': [...SOFT_SYNTH_FACTORY_PRESETS, ...PACKAGE_PRESETS],
  Odin2: ODIN2_FACTORY_PRESETS,
  'Roland D-50': D50_FACTORY_PRESETS,
  Plaits: PLAITS_FACTORY_PRESETS,
  Elements: ELEMENTS_FACTORY_PRESETS,
  Rings: RINGS_FACTORY_PRESETS,
  ...NOSTALGICPLAYER_BANKS,
};

export type PresetCategory = keyof typeof PRESET_CATEGORIES;

/** A category as the browsers show it: by name, Wobble Bass by genre first. The arrays keep their own order (defaults read it). */
export function factoryPresetsByName(category: PresetCategory): InstrumentPreset['config'][] {
  const genre = (p: object) => ({ name: category === 'Wobble Bass' ? getFactoryPresetGroupKey(p)?.category : '' });
  return [...((PRESET_CATEGORIES[category] ?? []) as InstrumentPreset['config'][])].sort((a, b) => byName(genre(a), genre(b)) || byName(a, b));
}

// Curated "showcase" presets — the most impressive sound for each synth type.
// These are picked to immediately demonstrate each synth's character when browsed.
const SHOWCASE_PRESETS: Record<string, string> = {
  Synth: 'Supersaw Lead',
  MonoSynth: 'Acid Lead',
  FMSynth: 'FM Electric Piano',
  DuoSynth: 'Duo Saw Lead',
  PluckSynth: 'Trance Pluck',
  NoiseSynth: 'Riser',
  HarmonicSynth: 'Spectral Bell',
  UpRoughSoftsynth: 'Golden Era 808 Bass',
  SpaceLaser: 'Cosmic Burst',
  DubSiren: 'Code Red',
  PolySynth: 'Poly Brass',
  SuperSaw: 'Supersaw Lead',
  PWMSynth: 'PWM Solo Lead',
  StringMachine: 'Solina Ensemble',
  GranularSynth: 'Granular Cloud',
  FormantSynth: 'Robot Talk',
  Wavetable: 'Wavetable Evolving Pad',
  FurnaceOPN: 'Genesis Lead',
  FurnaceOPM: 'OPM Synth Lead',
  FurnaceNES: 'NES Pulse Lead',
  FurnaceSID6581: '6581 Pulse Lead',
  FurnaceGB: 'GB Pulse',
  FurnaceOPLL: 'OPLL Organ',
  ChipSynth: 'C64 Minor Arp',
  Odin2: 'Odin2 Bass - Growly FM Bass',
};

/**
 * Get the first available factory preset for a given synth type.
 * Used to auto-initialize new instruments with musically useful settings
 * so they produce sound immediately (e.g. V2 needs patch data, MAME chips need _program).
 */
export function getFirstPresetForSynthType(synthType: string): InstrumentPreset['config'] | null {
  // Check curated showcase presets first — hand-picked to make each synth shine
  const showcaseName = SHOWCASE_PRESETS[synthType];
  if (showcaseName) {
    const showcase = FACTORY_PRESETS.find(p => p.synthType === synthType && p.name === showcaseName);
    if (showcase) return showcase;
  }

  // Search category-specific collections (preferred: sustaining/melodic presets)
  const categoryPresets = PRESET_CATEGORIES[synthType as keyof typeof PRESET_CATEGORIES];
  if (categoryPresets && categoryPresets.length > 0) {
    return categoryPresets[0];
  }

  // Fall back to main factory presets array
  const fromFactory = FACTORY_PRESETS.find(p => p.synthType === synthType);
  if (fromFactory) {
    // A new instrument has no value for what the preset leaves open
    const table = tableOf(synthType);
    return table?.mergeConfig ? { ...fromFactory, [table.configKey]: table.mergeConfig(undefined, (fromFactory as Record<string, unknown>)[table.configKey]) } : fromFactory;
  }

  // Check collections not included in FACTORY_PRESETS
  const fromTB303 = TB303_PRESETS.find(p => p.synthType === synthType);
  if (fromTB303) return fromTB303 as InstrumentPreset['config'];

  const fromSynare = SYNARE_PRESETS.find(p => p.synthType === synthType);
  if (fromSynare) return fromSynare as InstrumentPreset['config'];

  return null;
}
