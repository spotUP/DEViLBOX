/**
 * Helm `.helm` patch (JSON). Format: third-party/helm-master/src/common/load_save.cpp (stateToJson / varToState:
 * `synth_version`, `patch_name`, `author`, `settings{name: value}`, `settings.modulations[{source,destination,amount}]`).
 * Parameter table and ranges: helm_common.cpp ValueDetailsLookup (tables/helmParams.ts).
 *
 * config = { parameters: { [helm parameter name]: value, "mod:<source>><destination>": amount } }, the names HELM_PARAM_ID
 * (src/lib/helmPresetLoader.ts) maps to engine ids. Every control is there: Helm sets what a patch leaves out to its default.
 */
import { HELM_PARAMETER_ORDER, HELM_PARAM_ID, helmModulationKey } from '../../helmPresetLoader';
import { HELM_PARAM_RANGES } from '../tables/helmParams';
import {
  ParseError, baseNameOf, bytesToText, clampReported, extensionOf, isRecord, parseJsonObject, textToBytes,
  tryJsonObject, type ParsedPreset,
} from '../types';

const FORMAT = 'Helm preset';

/** Same ordering rule as load_save.cpp compareVersionStrings: numeric dotted components. */
function versionAtMost(version: string, limit: string): boolean {
  const a = version.split('.').map((s) => parseInt(s, 10) || 0);
  const b = limit.split('.').map((s) => parseInt(s, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x < y;
  }
  return true;
}

export function sniff(bytes: Uint8Array, fileName: string): boolean {
  const data = tryJsonObject(bytes);
  if (!data) return false;
  const named = extensionOf(fileName) === '.helm';
  if ('preset_name' in data) return false; // Vital
  return ('patch_name' in data && isRecord(data.settings)) || (named && (isRecord(data.settings) || 'osc_1_waveform' in data));
}

interface Modulation { source: string; destination: string; amount: number }

const isModulation = (m: unknown): m is Modulation =>
  isRecord(m) && typeof m.source === 'string' && typeof m.destination === 'string' && typeof m.amount === 'number';

/** varToState: what each later Helm changes in the settings of a patch saved by an older one. A missing value counts as 0. */
function migrate(settings: Record<string, unknown>, modulations: Modulation[], version: string): Modulation[] {
  const num = (key: string) => Number(settings[key]) || 0;

  if (versionAtMost(version, '0.5.0')) {
    if ('osc_mix' in settings) {
      const mix = Math.min(1, Math.max(0, num('osc_mix')));
      settings.osc_1_volume = Math.sqrt(1 - mix);
      settings.osc_2_volume = Math.sqrt(mix);
    }
    modulations = modulations.flatMap((m) => m.destination !== 'osc_mix' ? [m] : [
      { ...m, destination: 'osc_1_volume', amount: -m.amount },
      { ...m, destination: 'osc_2_volume' },
    ]);
  }

  if (versionAtMost(version, '0.7.2') && num('stutter_on')) {
    settings.stutter_resample_sync = 0;
    settings.stutter_sync = 0;
  }

  if (versionAtMost(version, '0.8.6')) {
    for (const osc of [1, 2]) {
      const ratio = (num(`osc_${osc}_unison_voices`) + 1) / 2;
      settings[`osc_${osc}_volume`] = Math.sqrt(num(`osc_${osc}_volume`) ** 2 * Math.sqrt(0.5 / ratio));
    }
    settings.sub_volume = Math.sqrt(0.5) * num('sub_volume');

    if (versionAtMost(version, '0.5.0')) {
      settings.sub_octave = 1;
      settings.cutoff = num('cutoff') - num('keytrack') * 12;
    }

    // The one filter type became on/off, style, shelf and blend
    const type = num('filter_type');
    settings.filter_on = type >= 6 ? 0 : 1;
    if (type < 3) {
      settings.filter_style = 0;
      if (type >= 1) settings.filter_blend = type >= 2 ? 1 : 2;
    } else if (type < 6) {
      settings.filter_style = 2;
      settings.filter_shelf = type >= 5 ? 1 : type >= 4 ? 2 : 0;
    }

    // The saturation of the filter became the distortion
    settings.distortion_on = 1;
    settings.distortion_type = 0;
    settings.distortion_mix = 1;
    settings.distortion_drive = num('filter_saturation') + (type >= 6 ? 0 : 12);
    if (type < 6) settings.filter_drive = -12;
    modulations = modulations.map((m) => m.destination === 'filter_saturation' ? { ...m, destination: 'distortion_drive' } : m);

    // Equal-power mixing of delay and reverb: the volume makes up for it
    let volume = num('volume');
    for (const effect of ['delay', 'reverb']) {
      const wet = num(`${effect}_dry_wet`);
      if (!num(`${effect}_on`) || wet === 0 || wet === 1) continue;
      const newWet = 1 - 1 / (1 + (wet / (1 - wet)) ** 2);
      settings[`${effect}_dry_wet`] = newWet;
      volume *= Math.sqrt(wet / Math.sqrt(newWet));
    }
    settings.volume = volume;
    settings.beats_per_minute = num('beats_per_minute') / 60;
  }
  return modulations;
}

/** Everything a Helm instrument stores for this patch file. */
export function helmPatchParameters(data: Record<string, unknown>): { parameters: Record<string, number>; warnings: string[] } {
  const warnings: string[] = [];
  const version = typeof data.synth_version === 'string' ? data.synth_version : '0.4.1';

  // load_save.cpp: files up to 0.4.1 hold the settings at the top level.
  let settings: Record<string, unknown>;
  if (versionAtMost(version, '0.4.1') && !isRecord(data.settings)) settings = { ...data };
  else if (isRecord(data.settings)) settings = { ...data.settings };
  else throw new ParseError(FORMAT, 'no "settings" object');

  // Only names of Helm itself, some of them of an older Helm; loadControls passes over the ones it has no control for
  for (const key of Object.keys(settings)) {
    if (key === 'modulations') continue;
    if (!HELM_PARAM_RANGES[key]) warnings.push(`${key}: unknown Helm parameter ignored`);
    else if (typeof settings[key] !== 'number') warnings.push(`${key}: non-numeric value ignored`);
    else continue;
    delete settings[key];
  }
  if (Object.keys(settings).every((key) => key === 'modulations')) throw new ParseError(FORMAT, 'no known parameters in "settings"');

  const listed = Array.isArray(settings.modulations) ? settings.modulations as unknown[] : [];
  const readable = listed.filter(isModulation);
  if (readable.length < listed.length) warnings.push(`${listed.length - readable.length} unreadable modulation(s) ignored`);
  const modulations = migrate(settings, readable, version);

  const parameters: Record<string, number> = {};
  for (const key of HELM_PARAMETER_ORDER) {
    const [min, max, def] = HELM_PARAM_RANGES[key];
    // Helm plays a value beyond the end of the knob as it is, and some of its own patches hold one. A modulation can
    // move a control by its whole range, so the engine takes that much; more than that is no patch of Helm.
    const over = max - min;
    parameters[key] = key in settings ? clampReported(key, settings[key] as number, min - over, max + over, warnings) ?? def : def;
  }
  for (const { source, destination, amount } of modulations) {
    const key = helmModulationKey(source, destination);
    if (!(key in HELM_PARAM_ID)) warnings.push(`${source} to ${destination}: Helm has no such modulation, ignored`);
    else if (Number.isFinite(amount) && amount !== 0) parameters[key] = amount;
  }
  return { parameters, warnings };
}

export function parse(bytes: Uint8Array, fileName: string): ParsedPreset[] {
  const data = parseJsonObject(bytesToText(bytes, FORMAT), FORMAT);
  const { parameters, warnings } = helmPatchParameters(data);
  // LoadSave::loadFromFile names the patch after its file: the field inside is often the one of the patch it was made from
  const name = baseNameOf(fileName) || (typeof data.patch_name === 'string' ? data.patch_name : '');
  return [{ name, synthType: 'Helm', config: { parameters }, warnings }];
}

export function serialize(config: Record<string, unknown>, name = 'Init'): Uint8Array {
  const parameters = (config.parameters ?? {}) as Record<string, number>;
  const known = Object.entries(parameters).filter(([key, value]) => key in HELM_PARAM_ID && Number.isFinite(value));
  const connection = ([key, amount]: [string, number]): Modulation => {
    const [source, destination] = key.slice('mod:'.length).split('>');
    return { source, destination, amount };
  };
  const settings = {
    ...Object.fromEntries(known.filter(([key]) => !key.startsWith('mod:'))),
    modulations: known.filter(([key, amount]) => key.startsWith('mod:') && amount !== 0).map(connection),
  };
  return textToBytes(JSON.stringify({
    synth_version: '0.9.0', patch_name: name, folder_name: '', author: '', settings,
  }, null, 2));
}
