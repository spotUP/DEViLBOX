/** setBfree .pgm programme files through the existing parser parsers/setBfree.ts; applied with applyConfig as the editor does. */
import { DEFAULT_SETBFREE, type SetBfreeConfig } from '@engine/setbfree/SetBfreeSynth';
import { ParseError } from './types';
import * as pgm from './parsers/setBfree';
import type { PresetFormat } from './index';

export const setBfreePresetFormat: PresetFormat = {
  id: 'setbfree-pgm',
  label: 'setBfree programmes',
  synthType: 'SetBfree',
  extensions: ['.pgm'],
  sniff: (bytes) => pgm.sniff(bytes, ''),
  parse: (bytes, fileName) => {
    try {
      return {
        presets: pgm.parse(bytes, fileName).map((p) => {
          // A programme sets only what it names; the rest comes from the app default so a saved preset is complete
          const config: SetBfreeConfig = { ...DEFAULT_SETBFREE, ...(p.config.setbfree as SetBfreeConfig) };
          return {
            name: p.name,
            synthType: 'SetBfree' as const,
            config: { synthType: 'SetBfree' as const, type: 'synth' as const, name: p.name, setbfree: config },
            attribution: { originalFile: fileName, format: 'setbfree-pgm' },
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
    const config = preset.config?.setbfree;
    if (!config) return `${preset.name}: no parameters`;
    const { getToneEngine } = await import('@engine/ToneEngine');
    const synths = getToneEngine().instancesOf(target.instrumentId)
      .filter((v) => v && 'applyConfig' in v) as unknown as { applyConfig: (c: Partial<SetBfreeConfig>) => void }[];
    for (const synth of synths) synth.applyConfig(config);
    target.update({ setbfree: config });
    return null;
  },
};
