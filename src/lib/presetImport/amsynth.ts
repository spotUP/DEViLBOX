/** amsynth .bank / .amSynthPreset through the existing parser parsers/amsynth.ts; applied with AMSynthSynth.applyConfig as the editor does. */
import type { AMSynthConfig } from '@engine/amsynth/AMSynthSynth';
import { ParseError } from './types';
import * as amsynth from './parsers/amsynth';
import { AMSYNTH_PARAMS } from './tables/amsynthParams';
import type { PresetFormat } from './index';

/** amsynth's own Preset() values: a file without an entry (older banks) leaves that parameter at these. */
const UPSTREAM_DEFAULTS = Object.fromEntries(AMSYNTH_PARAMS.map((p) => [p[1], p[5]])) as AMSynthConfig;

export const amsynthPresetFormat: PresetFormat = {
  id: 'amsynth-bank',
  label: 'amsynth bank or preset',
  synthType: 'Amsynth',
  extensions: ['.bank', '.amsynthpreset'],
  sniff: (bytes) => amsynth.sniff(bytes, ''),
  parse: (bytes, fileName) => {
    try {
      return {
        presets: amsynth.parse(bytes, fileName).map((p) => {
          // Every key set, so a saved instrument restores the whole sound and not the DEViLBOX defaults
          const config: AMSynthConfig = { ...UPSTREAM_DEFAULTS, ...(p.config.amsynth as AMSynthConfig) };
          return {
            name: p.name,
            synthType: 'Amsynth' as const,
            config: { synthType: 'Amsynth' as const, type: 'synth' as const, name: p.name, amsynth: config },
            attribution: { originalFile: fileName, format: 'amsynth-bank' },
            notes: p.warnings,
          };
        }),
        errors: [],
      };
    } catch (e) {
      if (e instanceof ParseError) return { presets: [], errors: [`${fileName}: ${e.message}`] };
      throw e;
    }
  },
  apply: async (preset, target) => {
    const config = preset.config?.amsynth;
    if (!config) return `${preset.name}: no parameters`;
    const { getToneEngine } = await import('@engine/ToneEngine');
    // Every instance of the instrument gets the values; an edit-modal draft is not in the store's update path
    const synths = getToneEngine().instancesOf(target.instrumentId)
      .filter((v) => v && 'applyConfig' in v) as unknown as { applyConfig: (c: AMSynthConfig) => void }[];
    for (const synth of synths) synth.applyConfig(config);
    target.update({ amsynth: config });
    return null;
  },
};
