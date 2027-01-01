/** Helm .helm patch (JSON) through the existing parser parsers/helm.ts; applied the way HelmHardwareUI applies a preset. */
import { buildHelmParameterUpdates } from '@lib/helmPresetLoader';
import { wholePatchParameters } from '@lib/presets/replacePreset';
import { ParseError } from './types';
import * as helm from './parsers/helm';
import type { PresetFormat } from './index';

export const helmPresetFormat: PresetFormat = {
  id: 'helm-patch',
  label: 'Helm patch',
  synthType: 'Helm',
  extensions: ['.helm'],
  library: '/helm/patches/index.json',
  sniff: (bytes) => helm.sniff(bytes, '.helm'),
  parse: (bytes, fileName) => {
    try {
      return {
        presets: helm.parse(bytes, fileName).map((p) => {
          const parameters = p.config.parameters as Record<string, number>;
          return {
            name: p.name,
            synthType: 'Helm' as const,
            // The instrument holds the parameters; the Helm descriptor (configKey 'parameters') re-applies them on load
            config: { synthType: 'Helm' as const, type: 'synth' as const, name: p.name, parameters },
            attribution: { originalFile: fileName, format: 'helm-patch' },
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
    const parameters = preset.config?.parameters as Record<string, number> | undefined;
    if (!parameters) return `${preset.name}: no parameters`;
    const updates = buildHelmParameterUpdates({ settings: parameters });
    const { getToneEngine } = await import('@engine/ToneEngine');
    // Every instance of the instrument (shared plus one per tracker channel) gets the values
    const synths = getToneEngine().instancesOf(target.instrumentId)
      .filter((v) => v && 'setParameter' in v) as unknown as { setParameter: (id: number, value: number) => void }[];
    for (const synth of synths) for (const { paramId, value } of updates) synth.setParameter(paramId, value);
    // The modulations of the patch before go away with it
    target.update({ parameters: wholePatchParameters(target.instrumentId, parameters) });
    return null;
  },
};
