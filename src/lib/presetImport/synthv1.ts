/** synthv1 .synthv1 preset through the existing parser parsers/synthv1.ts; applied with SynthV1Engine.applyConfig as the editor does. */
import { DEFAULT_SYNTHV1, type SynthV1Config } from '@engine/synthv1/SynthV1Synth';
import { ParseError } from './types';
import * as synthv1 from './parsers/synthv1';
import type { PresetFormat } from './index';

export const synthv1PresetFormat: PresetFormat = {
  id: 'synthv1-preset',
  label: 'synthv1 preset',
  synthType: 'SynthV1',
  extensions: ['.synthv1'],
  sniff: (bytes) => synthv1.sniff(bytes, ''),
  parse: (bytes, fileName) => {
    try {
      return {
        presets: synthv1.parse(bytes, fileName).map((p) => {
          // Every key set, so a saved instrument restores the whole sound and not the previous one
          const config: SynthV1Config = { ...DEFAULT_SYNTHV1, ...(p.config.synthv1 as Partial<SynthV1Config>) };
          return {
            name: p.name,
            synthType: 'SynthV1' as const,
            config: { synthType: 'SynthV1' as const, type: 'synth' as const, name: p.name, synthv1: config },
            attribution: { originalFile: fileName, format: 'synthv1-preset' },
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
    const config = preset.config?.synthv1;
    if (!config) return `${preset.name}: no parameters`;
    const { getToneEngine } = await import('@engine/ToneEngine');
    const synths = getToneEngine().instancesOf(target.instrumentId)
      .filter((v) => v && 'applyConfig' in v) as unknown as { applyConfig: (c: Partial<SynthV1Config>) => void }[];
    for (const synth of synths) synth.applyConfig(config);
    target.update({ synthv1: config });
    return null;
  },
};
