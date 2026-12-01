/**
 * Monique .mlprog programs through the existing parser parsers/monique.ts (the 120 MoniqueParams keys).
 * TS mapping, not WASM: the Monique WASM reads XML only for its built-in factory default and exposes no program-load
 * command; config.monique is what both the VSTBridge descriptor (configKey 'monique') and createMonique hand the engine.
 */
import type { MoniqueConfig } from '@engine/monique/MoniqueSynth';
import { ParseError } from './types';
import * as mon from './parsers/monique';
import type { PresetFormat } from './index';

export const moniquePresetFormat: PresetFormat = {
  id: 'monique-mlprog',
  label: 'Monique programs',
  synthType: 'Monique',
  extensions: ['.mlprog'],
  sniff: (bytes) => mon.sniff(bytes, '.mlprog'),
  parse: (bytes, fileName) => {
    try {
      return {
        presets: mon.parse(bytes, fileName).map((p) => ({
          name: p.name,
          synthType: 'Monique' as const,
          config: { synthType: 'Monique' as const, type: 'synth' as const, name: p.name, monique: p.config.monique as unknown as MoniqueConfig },
          attribution: { originalFile: fileName, format: 'monique-mlprog' },
          notes: p.warnings,
        })),
        errors: [],
      };
    } catch (e) {
      if (e instanceof ParseError) return { presets: [], errors: [`${fileName}: ${e.message}`] };
      throw e;
    }
  },
  apply: async (preset, target) => {
    const config = preset.config?.monique;
    if (!config) return `${preset.name}: no parameters`;
    const { getToneEngine } = await import('@engine/ToneEngine');
    const synths = getToneEngine().instancesOf(target.instrumentId)
      .filter((v) => v && 'applyConfig' in v) as unknown as { applyConfig: (c: MoniqueConfig) => void }[];
    for (const synth of synths) synth.applyConfig(config);
    target.update({ monique: config });
    return null;
  },
};
