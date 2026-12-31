/**
 * Preset file import: one entry point for every synth preset file the app reads.
 *
 * Each format is an entry keyed by synthType: its file extensions, a sniff on the bytes and a parse that calls the
 * parser the synth already has (never a second copy). The preset picker, the global file drop and the synth editors'
 * load buttons all go through importPresetFiles, so a format added here works in each of them.
 * Plan: thoughts/shared/research/2026-10-15_synth-preset-import-census.md section 4.
 */
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import type { PresetAttribution } from '@stores/usePresetStore';
import { dx7PresetFormat } from './dx7';
import { cz101PresetFormat } from './cz101';
import { d50PresetFormat } from './d50';
import { surgePresetFormat } from './surge';
import { furnacePresetFormat } from './furnace';
import { soundFontPresetFormat } from './soundFont';
import { sfzPresetFormat } from './sfz';
import { geonkickPresetFormat } from './geonkick';
import { helmPresetFormat } from './helm';
import { vitalPresetFormat } from './vital';
import { amsynthPresetFormat } from './amsynth';
import { synthv1PresetFormat } from './synthv1';
import { calfMonoPresetFormat } from './calfMono';
import { setBfreePresetFormat } from './setBfree';
import { tunefishPresetFormat } from './tunefish';
import { zynAddSubFXPresetFormat } from './zynaddsubfx';
import { moniquePresetFormat } from './monique';
import { obxfPresetFormat } from './obxf';

export type PresetConfig = Partial<Omit<InstrumentConfig, 'id'>>;

export interface ParsedPreset {
  name: string;
  synthType: SynthType;
  /** The instrument config the preset sets; a preset with one can be saved to the user presets. */
  config?: PresetConfig;
  attribution: PresetAttribution;
  /** What the parser repaired or ignored, for the status line. */
  notes: string[];
}

export interface ApplyTarget {
  instrumentId: number;
  /** Writes instrument config; the editors pass their onChange so an edit modal keeps Save/Cancel. */
  update: (updates: PresetConfig) => void;
}

type ParseResult = { presets: ParsedPreset[]; errors: string[] };

export interface PresetFormat {
  id: string;
  label: string;
  synthType: SynthType;
  /** The synth types the format loads into, when more than synthType (every Furnace chip takes a Furnace instrument). */
  accepts?: (synthType: SynthType) => boolean;
  extensions: string[];
  sniff: (bytes: Uint8Array) => boolean;
  /** Async when the parser is WASM. drop: the file and the rest of its drop or folder pick (an .sfz needs its samples). */
  parse: (bytes: Uint8Array, fileName: string, drop?: { file: File; others: File[] }) => ParseResult | Promise<ParseResult>;
  /** The synth's own patches shipped with the page: the URL of their index.json (lib/presets/patchLibrary). */
  library?: string;
  /** Makes the preset the instrument's sound; returns an error message, or null when it loaded. */
  apply: (preset: ParsedPreset, target: ApplyTarget) => Promise<string | null>;
}

export const PRESET_FORMATS: PresetFormat[] = [dx7PresetFormat, cz101PresetFormat, d50PresetFormat, surgePresetFormat, furnacePresetFormat, soundFontPresetFormat, sfzPresetFormat, geonkickPresetFormat, helmPresetFormat, vitalPresetFormat, amsynthPresetFormat, synthv1PresetFormat, calfMonoPresetFormat, setBfreePresetFormat, tunefishPresetFormat, zynAddSubFXPresetFormat, moniquePresetFormat, obxfPresetFormat];

const takes = (f: PresetFormat, synthType: SynthType) => f.accepts?.(synthType) ?? f.synthType === synthType;

/** The format whose shipped patch library the preset lists of a synth show, if it has one. */
export const patchLibraryFormat = (synthType: SynthType): PresetFormat | undefined =>
  PRESET_FORMATS.find((f) => f.library !== undefined && takes(f, synthType));

/** Reads the file of a shipped patch with its format, under the name it has in the list. Throws what the format says is wrong with it. */
export async function parseLibraryPatch(format: PresetFormat, bytes: Uint8Array, name: string): Promise<ParsedPreset> {
  const parsed = await format.parse(bytes, `${name}${format.extensions[0]}`);
  const preset = parsed.presets[0];
  if (!preset) throw new Error(parsed.errors[0] ?? `${name}: no patch data`);
  return { ...preset, name, ...(preset.config ? { config: { ...preset.config, name } } : {}) };
}

/**
 * Makes a shipped patch the instrument's sound, the way an imported file becomes it (format.apply), and names the
 * instrument after it in the same update. Throws when the synth did not take it; nothing is changed then.
 */
export async function applyLibraryPatch(format: PresetFormat, preset: ParsedPreset, target: ApplyTarget): Promise<void> {
  const [{ useInstrumentStore }, { getToneEngine }] = await Promise.all([import('@stores/useInstrumentStore'), import('@engine/ToneEngine')]);
  // An instrument not played yet has no synth to load the patch into
  const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === target.instrumentId);
  if (instrument) await getToneEngine().ensureInstrumentReady(instrument);
  const error = await format.apply(preset, { instrumentId: target.instrumentId, update: (updates) => target.update({ ...updates, name: preset.name }) });
  if (error) throw new Error(error);
}

const extensionOf = (name: string) => name.slice(name.lastIndexOf('.')).toLowerCase();

/** The extensions the importer reads, for one synth or for all. */
export function presetFileExtensions(synthType?: SynthType): string[] {
  const formats = synthType ? PRESET_FORMATS.filter((f) => takes(f, synthType)) : PRESET_FORMATS;
  return [...new Set(formats.flatMap((f) => f.extensions))];
}

export function isPresetFile(name: string): boolean {
  return presetFileExtensions().includes(extensionOf(name));
}

/** The format of a file: extension first, then the sniff (.syx is shared by the DX7 and the CZ). */
export function presetFormatFor(bytes: Uint8Array, fileName: string, synthType?: SynthType): PresetFormat | undefined {
  const ext = extensionOf(fileName);
  const candidates = PRESET_FORMATS.filter((f) => f.extensions.includes(ext) && (!synthType || takes(f, synthType)));
  return candidates.find((f) => f.sniff(bytes));
}

export interface PresetImportOptions {
  /** Only formats of this synth are tried (an editor's own load button). */
  synthType?: SynthType;
  /** The last preset is applied to this instrument when its synthType matches. */
  instrumentId?: number;
  update?: ApplyTarget['update'];
  /** Save presets that carry a config to the user presets (default true). */
  save?: boolean;
}

export interface PresetImportResult {
  presets: ParsedPreset[];
  errors: string[];
  savedIds: string[];
  /** The preset that became the instrument's sound. */
  applied?: ParsedPreset;
}

export async function importPresetFiles(files: File[], options: PresetImportOptions = {}): Promise<PresetImportResult> {
  const result: PresetImportResult = { presets: [], errors: [], savedIds: [] };
  // An .sfz comes with its samples and headers: those files are its companions, not presets that failed
  const sfzDrop = files.some((f) => extensionOf(f.name) === '.sfz');
  for (const file of files) {
    if (sfzDrop && !isPresetFile(file.name)) continue;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const format = presetFormatFor(bytes, file.name, options.synthType);
    if (!format) {
      result.errors.push(`${file.name}: not a ${options.synthType ?? 'known'} preset file (${bytes.length} bytes)`);
      continue;
    }
    const parsed = await format.parse(bytes, file.name, { file, others: files.filter((f) => f !== file) });
    result.presets.push(...parsed.presets);
    result.errors.push(...parsed.errors);
  }

  const savable = result.presets.filter((p) => p.config);
  if (options.save !== false && savable.length > 0) {
    const { usePresetStore } = await import('@stores/usePresetStore');
    result.savedIds = usePresetStore.getState().addImportedPresets(savable.map((p) => ({ name: p.name, synthType: p.synthType, config: p.config!, attribution: p.attribution })));
  }

  const last = result.presets[result.presets.length - 1];
  if (last && options.instrumentId !== undefined) {
    const instrumentId = options.instrumentId;
    let update = options.update;
    let targetType = options.synthType;
    // An editor passing its own update and synthType owns the target: its instrument may be an edit-modal draft not in the store
    if (!update || !targetType) {
      const { useInstrumentStore } = await import('@stores/useInstrumentStore');
      const store = useInstrumentStore.getState();
      targetType = store.instruments.find((i) => i.id === instrumentId)?.synthType;
      update ??= (updates: PresetConfig) => store.updateInstrument(instrumentId, updates);
    }
    const format = targetType && PRESET_FORMATS.find((f) => takes(f, last.synthType) && takes(f, targetType));
    if (!format) {
      result.errors.push(`Select a ${last.synthType} instrument to load ${last.name}`);
    } else {
      const error = await format.apply(last, { instrumentId, update });
      if (error) result.errors.push(error);
      else result.applied = last;
    }
  }
  return result;
}
