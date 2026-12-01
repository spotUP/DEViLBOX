/** Geonkick .gkick percussion preset (JSON) through the existing parser parsers/geonkick.ts; applied the way GeonkickControls loads a bundled preset. */
import type { GeonkickConfig } from '@typedefs/instrument';
import { ParseError } from './types';
import * as gkick from './parsers/geonkick';
import type { PresetFormat } from './index';

export const geonkickPresetFormat: PresetFormat = {
  id: 'geonkick-gkick',
  label: 'Geonkick preset',
  synthType: 'Geonkick',
  extensions: ['.gkick'],
  sniff: (bytes) => gkick.sniff(bytes, ''),
  parse: (bytes, fileName) => {
    try {
      return {
        presets: gkick.parse(bytes, fileName).map((p) => {
          const geonkick = p.config.geonkick as GeonkickConfig;
          return {
            name: p.name,
            synthType: 'Geonkick' as const,
            // The instrument holds the whole preset; GeonkickSynth applies it when it is created
            config: { synthType: 'Geonkick' as const, type: 'synth' as const, name: p.name, geonkick },
            attribution: { originalFile: fileName, format: 'geonkick-gkick' },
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
    const geonkick = preset.config?.geonkick;
    if (!geonkick?.preset) return `${preset.name}: no kick data`;
    const [{ GeonkickEngine }, { applyGeonkickPreset }] = await Promise.all([
      import('@engine/geonkick/GeonkickEngine'),
      import('@engine/geonkick/GeonkickPresetLoader'),
    ]);
    // One shared engine for every Geonkick instrument, as in GeonkickControls.loadPreset
    const engine = GeonkickEngine.getInstance();
    await engine.ready();
    applyGeonkickPreset(engine, geonkick.preset as Parameters<typeof applyGeonkickPreset>[1]);
    target.update({ geonkick });
    return null;
  },
};
