/** Calf Monosynth presets.xml through the existing parser parsers/calfMono.ts; applied with applyConfig as the editor does. */
import { calfMonoConfigFromNativeValues, type CalfMonoConfig } from '@engine/calf-mono/CalfMonoSynth';
import { ParseError } from './types';
import * as calf from './parsers/calfMono';
import type { PresetFormat } from './index';

export const calfMonoPresetFormat: PresetFormat = {
  id: 'calf-mono-presets',
  label: 'Calf Monosynth presets',
  synthType: 'CalfMono',
  extensions: ['.xml'],
  sniff: (bytes) => calf.sniff(bytes, ''),
  parse: (bytes, fileName) => {
    try {
      return {
        presets: calf.parse(bytes, fileName).map((p) => {
          // From the full engine-order values, so every key is set (upstream defaults where the file is silent)
          const config: CalfMonoConfig = calfMonoConfigFromNativeValues(p.native?.values ?? []);
          return {
            name: p.name,
            synthType: 'CalfMono' as const,
            config: { synthType: 'CalfMono' as const, type: 'synth' as const, name: p.name, calfMono: config },
            attribution: { originalFile: fileName, format: 'calf-mono-presets' },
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
    const config = preset.config?.calfMono;
    if (!config) return `${preset.name}: no parameters`;
    const { getToneEngine } = await import('@engine/ToneEngine');
    const synths = getToneEngine().instancesOf(target.instrumentId)
      .filter((v) => v && 'applyConfig' in v) as unknown as { applyConfig: (c: Partial<CalfMonoConfig>) => void }[];
    for (const synth of synths) synth.applyConfig(config);
    target.update({ calfMono: config });
    return null;
  },
};
