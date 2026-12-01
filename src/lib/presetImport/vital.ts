/**
 * Vital .vital preset (JSON). parsers/vital.ts checks it and gives the name; the file itself goes to the Vital WASM
 * ('loadPreset', VitalWASM.cpp loadPresetJson), which loads controls, modulations, wavetables, LFOs and the sample.
 */
import { loadVitalPatchText, VITAL_PATCH_PARAM_KEY } from '@engine/vstbridge/vitalPreset';
import type { VSTBridgeSynth } from '@engine/vstbridge/VSTBridgeSynth';
import { ParseError } from './types';
import * as vital from './parsers/vital';
import type { PresetFormat } from './index';

// shortcut: the file lives as text in localStorage (instrument + user preset); move large blobs to IndexedDB when needed
const MAX_VITAL_BYTES = 1024 * 1024;

export const vitalPresetFormat: PresetFormat = {
  id: 'vital-preset',
  label: 'Vital preset',
  synthType: 'Vital',
  extensions: ['.vital'],
  sniff: (bytes) => vital.sniff(bytes, '.vital'),
  parse: (bytes, fileName) => {
    if (bytes.length > MAX_VITAL_BYTES) {
      return { presets: [], errors: [`${fileName}: ${Math.round(bytes.length / 1024)} KB is over the ${MAX_VITAL_BYTES / 1024} KB preset limit`] };
    }
    try {
      const [p] = vital.parse(bytes, fileName);
      const text = new TextDecoder().decode(bytes);
      return {
        presets: [{
          name: p.name,
          synthType: 'Vital' as const,
          // The instrument holds the file, so a saved song or user preset plays it on any browser (VSTBridgeSynth init)
          config: { synthType: 'Vital' as const, type: 'synth' as const, name: p.name, parameters: { [VITAL_PATCH_PARAM_KEY]: text } },
          attribution: { originalFile: fileName, format: 'vital-preset' },
          // The parser's "not imported" notes are about its own control mapping; the WASM loads the whole file
          notes: [],
        }],
        errors: [],
      };
    } catch (e) {
      if (e instanceof ParseError) return { presets: [], errors: [`${fileName}: ${e.message}`] };
      throw e;
    }
  },
  apply: async (preset, target) => {
    const text = preset.config?.parameters?.[VITAL_PATCH_PARAM_KEY];
    if (typeof text !== 'string') return `${preset.name}: no preset data`;
    const { getToneEngine } = await import('@engine/ToneEngine');
    // Every instance of the instrument (shared plus one per tracker channel) gets the preset
    const synths = getToneEngine().instancesOf(target.instrumentId).filter((v) => v && 'sendCommand' in v) as unknown as VSTBridgeSynth[];
    if (synths.length === 0) return 'Synth not ready yet, try again in a moment';
    const loaded = await Promise.all(synths.map((s) => loadVitalPatchText(s, text)));
    if (loaded.includes(false)) return `${preset.name}: the Vital engine did not take the preset (needs Vital 1.0 or newer)`;
    target.update({ parameters: { [VITAL_PATCH_PARAM_KEY]: text } });
    return null;
  },
};
