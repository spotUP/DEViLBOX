/**
 * Plug-in synths that keep a whole patch plus the edits made on it: `parameters` holds the bundled preset id or the
 * imported file, `parameters.knobs` the turned knobs by engine parameter name, `parameters.selectors` the changed
 * ValueTree selectors ("osc.osc1_type"). The panel, MIDI and lanes all write there.
 */
import { VITAL_PATCH_PARAM_KEY, VITAL_PRESET_PARAM_KEY, fetchBundledVitalPreset, findVitalPreset, vitalPresetControlValues } from './vitalPreset';
import { ODIN2_PATCH_PARAM_KEY, ODIN2_PRESET_PARAM_KEY, fetchBundledOdin2Preset, findOdin2Preset } from './odin2Preset';
import { SURGE_PATCH_PARAM_KEY } from './surgePreset';
import { odinPresetValues } from './odinState';
import { dx7SysexFromBase64 as base64ToBytes } from '@engine/dx7/dx7sysex';

export const PATCH_KNOB_SYNTHS: ReadonlySet<string> = new Set(['Vital', 'Odin2', 'Surge']);

export const PATCH_KEYS = [
  VITAL_PATCH_PARAM_KEY, VITAL_PRESET_PARAM_KEY, ODIN2_PATCH_PARAM_KEY, ODIN2_PRESET_PARAM_KEY, SURGE_PATCH_PARAM_KEY,
] as const;

export interface PatchEdits {
  knobs?: Record<string, number>;
  selectors?: Record<string, number>;
}

export interface PatchValues {
  params: Record<string, number>;
  selectors: Record<string, number>;
}

/** An update that names a patch replaces the old one: the other patch keys and the edits it does not carry are cleared. */
export function withPatchReplaced(parameters: Record<string, unknown>): Record<string, unknown> {
  if (!PATCH_KEYS.some((key) => typeof parameters[key] === 'string')) return parameters;
  return { ...Object.fromEntries([...PATCH_KEYS, 'knobs', 'selectors'].map((key) => [key, undefined])), ...parameters };
}

/** The file behind the stored patch, null when there is none. An imported file wins over a bundled id, as in the synth. */
export async function storedPatchBytes(synthType: string, parameters: Record<string, unknown>): Promise<Uint8Array | null> {
  if (synthType === 'Vital') {
    const text = parameters[VITAL_PATCH_PARAM_KEY];
    if (typeof text === 'string') return new TextEncoder().encode(text);
    const entry = findVitalPreset(String(parameters[VITAL_PRESET_PARAM_KEY] ?? ''));
    return entry ? fetchBundledVitalPreset(entry) : null;
  }
  if (synthType === 'Odin2') {
    const file = parameters[ODIN2_PATCH_PARAM_KEY];
    if (typeof file === 'string') return base64ToBytes(file);
    const entry = findOdin2Preset(String(parameters[ODIN2_PRESET_PARAM_KEY] ?? ''));
    return entry ? fetchBundledOdin2Preset(entry) : null;
  }
  return null;
}

/** The control values a patch file holds, for display. Throws when the file is not a patch of this synth. */
export function patchFileValues(synthType: string, bytes: Uint8Array): PatchValues {
  return synthType === 'Odin2' ? odinPresetValues(bytes) : { params: vitalPresetControlValues(bytes), selectors: {} };
}
