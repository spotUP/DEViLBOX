/**
 * ZynAddSubFX instruments (.xiz, gzipped XML) through the existing parser parsers/zynaddsubfx.ts.
 * Nothing is mapped to the app's flat ZynAddSubFXConfig: the whole instrument document rides in config.zynaddsubfxXml and the
 * WASM engine loads it with Zyn's own XML parser (zasfx_load_preset_xml), on create (CommunitySynthFactory) and on apply here.
 */
import type { ZynAddSubFXSynthImpl } from '@engine/zynaddsubfx/ZynAddSubFXSynth';
import { ParseError } from './types';
import * as zyn from './parsers/zynaddsubfx';
import type { PresetFormat } from './index';

export const zynAddSubFXPresetFormat: PresetFormat = {
  id: 'zynaddsubfx-xiz',
  label: 'ZynAddSubFX instruments',
  synthType: 'ZynAddSubFX',
  // .xmz master files and plain .xml work too: the parser cuts each <INSTRUMENT> into its own document, the only kind the WASM loads
  extensions: ['.xiz', '.xmz', '.xml'],
  sniff: (bytes) => zyn.sniff(bytes, 'x.xiz'),
  parse: (bytes, fileName) => {
    try {
      return {
        presets: zyn.parse(bytes, fileName).map((p) => ({
          name: p.name,
          synthType: 'ZynAddSubFX' as const,
          config: { synthType: 'ZynAddSubFX' as const, type: 'synth' as const, name: p.name, zynaddsubfxXml: p.config.zynaddsubfxXml as string },
          attribution: { originalFile: fileName, format: 'zynaddsubfx-xiz' },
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
    const xml = preset.config?.zynaddsubfxXml;
    if (!xml) return `${preset.name}: no instrument data`;
    const { getToneEngine } = await import('@engine/ToneEngine');
    const synths = getToneEngine().instancesOf(target.instrumentId)
      .filter((v) => v && 'loadXmlText' in v) as unknown as ZynAddSubFXSynthImpl[];
    // The engine reads every mapped parameter back after the load; the knobs take those values instead of keeping the old ones.
    const loaded = await Promise.all(synths.map((synth) => synth.loadXmlText(xml)));
    const config = loaded.find((c) => c !== null);
    target.update(config ? { zynaddsubfxXml: xml, zynaddsubfx: config } : { zynaddsubfxXml: xml });
    return null;
  },
};
