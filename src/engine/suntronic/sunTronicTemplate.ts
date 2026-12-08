/**
 * The shipped SunTronic tune a standalone SunTronicSynth (no `.src` song loaded, empty config) takes
 * its synth record from: synth instrument 0 of mule.src, decoded by the same parser the importer uses.
 * The voice keys it, and the editor seeds the store with it so every edit lands in a real record.
 */
import type { SunTronicConfig } from '@typedefs/sunTronicInstrument';
import { parseSunTronicV13Score, sunSynthToConfig } from '@/lib/import/formats/SunTronicV13';

export const SUNTRONIC_TEMPLATE_URL = '/data/songs/suntronic/mule.src';

/** Synth record 0 of the template tune, from its raw bytes. */
export function sunTronicTemplateConfigFrom(bytes: Uint8Array): SunTronicConfig {
  const synth = parseSunTronicV13Score(bytes).synthInstruments[0];
  if (!synth) throw new Error('SunTronic template has no synth instrument');
  return sunSynthToConfig(synth);
}

let cached: Promise<SunTronicConfig> | null = null;

/** Fetch + decode the template once per page; each caller gets its own copy to edit. */
export async function loadSunTronicTemplateConfig(): Promise<SunTronicConfig> {
  cached ??= fetch(SUNTRONIC_TEMPLATE_URL)
    .then((r) => {
      if (!r.ok) throw new Error(`SunTronic template fetch failed: ${r.status}`);
      return r.arrayBuffer();
    })
    .then((buf) => sunTronicTemplateConfigFrom(new Uint8Array(buf)));
  cached.catch(() => { cached = null; });
  return structuredClone(await cached);
}
