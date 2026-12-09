/**
 * The one list of formats whose playback engine can be chosen: every row of the nuade table, plus each format of ours
 * that the registry marks uadeFallback with a preference key and whose import route honours 'uade' (Our Engine / UADE).
 * Settings > Playback Engines, the instrument panel, switchFormatEngine and the MCP set_format_engine all read it.
 */
import { FORMAT_REGISTRY } from '@lib/import/formatRegistryData';
import { detectFormat } from '@lib/import/formatFilenameMatcher';
import type { FormatEngineChoice } from '@/types/formatEngine';
import { NUADE_FORMAT_LIST, type NuadeFormat } from './nuadeFormats';

/**
 * uadeFallback keys outside the nuade table that get no row, with why (audit ENGINE-CHOICE-NON-NUADE, 2026-12-09).
 */
export const NO_ENGINE_CHOICE: Readonly<Record<string, string>> = {
  // UADE 3.05 has no player for the format (eagleplayer.conf), so a 'uade' choice could not play.
  hvl: 'UADE has no AHX / HivelyTracker player',
  symphoniePro: 'UADE has no Symphonie player',
  sawteeth: 'UADE reads .st as SynTracker, not Sawteeth',
  monotone: 'UADE reads .mon as Maniacs of Noise, not MONOTONE',
  ams: 'PC format (Extreme\'s Tracker / Velvet Studio)',
  digiBoosterPro: 'UADE has no DigiBooster Pro player',
  digitalSymphony: 'UADE has no Digital Symphony player',
  // UADE already plays the audio under our grid (injectUADE, or no route of ours): there is nothing to switch.
  adpcmMono: 'UADE plays the audio', alcatrazPacker: 'UADE plays the audio', artOfNoise: 'UADE plays the audio',
  bladePacker: 'UADE plays the audio', customMade: 'UADE plays the audio', forgottenWorlds: 'UADE plays the audio',
  futurePlayer: 'our Future Player engine always plays', graoumfTracker2: 'UADE plays the audio',
  imagesMusicSystem: 'UADE plays the audio', janneSalmijarvi: 'UADE plays the audio',
  magneticFieldsPacker: 'UADE plays the audio', martinWalker: 'UADE plays the audio', midiLoriciel: 'UADE plays the audio',
  moshPacker: 'UADE plays the audio', multiMediaSound: 'UADE plays the audio', musicMaker4V: 'UADE plays the audio',
  musicMaker8V: 'UADE plays the audio', nickPellingPacker: 'UADE plays the audio', novoTradePacker: 'UADE plays the audio',
  paulTonge: 'UADE plays the audio', tcbTracker: 'UADE plays the audio', titanicsPacker: 'UADE plays the audio',
  soprol: 'UADE plays the audio',
};

/** Keys whose route plays UADE when nothing is stored (it picks our parser only on 'native'). */
const UADE_WHEN_UNSET = new Set<string>(['xTracker', 'kris']);

const nuadeKeys = new Set<string>(NUADE_FORMAT_LIST.map((f) => f.prefKey));

const ownRows: NuadeFormat[] = [];
for (const f of FORMAT_REGISTRY) {
  const key = f.prefKey;
  if (!f.uadeFallback || !key || nuadeKeys.has(key) || key in NO_ENGINE_CHOICE) continue;
  const known = ownRows.find((r) => r.prefKey === key);
  if (known) { known.registryKeys.push(f.key); continue; }
  const engine: FormatEngineChoice = UADE_WHEN_UNSET.has(key) ? 'uade' : 'native';
  ownRows.push({
    id: key, label: f.label, prefKey: key, extensions: [], registryKeys: [f.key], role: 'own', corpus: [],
    uadeEnvelopeCorrelation: null, endAgrees: null, legacyEngine: engine, defaultEngine: engine, followBy: 'orderRow',
  });
}

export const ENGINE_PICKER_FORMATS: readonly NuadeFormat[] = [...NUADE_FORMAT_LIST, ...ownRows];

/** Every picker row of one preference key. */
export function enginePickerRowsByPrefKey(prefKey: string): NuadeFormat[] {
  return ENGINE_PICKER_FORMATS.filter((f) => f.prefKey === prefKey);
}

/** The 'own' row a file name belongs to, by the registry's file name match; null when none. */
export function ownEngineRowForFile(name: string | null | undefined): NuadeFormat | null {
  const key = name ? detectFormat(name)?.key : undefined;
  return key ? ownRows.find((r) => r.registryKeys.includes(key)) ?? null : null;
}
