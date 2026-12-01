/**
 * Tunefish 4 programs (tf4programs/programN.txt) through the existing parser parsers/tunefish.ts.
 * config.tunefish holds the 54 parameters the editor shows; the full 112 engine values (envelopes, LFOs, modulation matrix)
 * ride in xrns.parameters, the carrier InstrumentFactory already hands to TunefishSynth.setParameters on create.
 */
import { DEFAULT_TUNEFISH, type TunefishInstrumentConfig } from '@/types/tunefishInstrument';
import { ParseError } from './types';
import * as tf from './parsers/tunefish';
import type { PresetFormat } from './index';

export const tunefishPresetFormat: PresetFormat = {
  id: 'tunefish-program',
  label: 'Tunefish 4 programs',
  synthType: 'TunefishSynth',
  extensions: ['.txt'],
  sniff: (bytes) => tf.sniff(bytes, ''),
  parse: (bytes, fileName) => {
    try {
      return {
        presets: tf.parse(bytes, fileName).map((p) => {
          const tunefish: TunefishInstrumentConfig = { ...DEFAULT_TUNEFISH, ...(p.config.tunefish as Partial<TunefishInstrumentConfig>) };
          return {
            name: p.name,
            synthType: 'TunefishSynth' as const,
            config: {
              synthType: 'TunefishSynth' as const, type: 'synth' as const, name: p.name, tunefish,
              xrns: { synthType: 'tunefish', parameters: p.native?.values ?? [] },
            },
            attribution: { originalFile: fileName, format: 'tunefish-program' },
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
    const tunefish = preset.config?.tunefish;
    const xrns = preset.config?.xrns;
    if (!tunefish || !xrns?.parameters) return `${preset.name}: no parameters`;
    const { getToneEngine } = await import('@engine/ToneEngine');
    type Live = { setParameters: (v: number[]) => void; applyConfig: (c: TunefishInstrumentConfig) => void };
    const synths = getToneEngine().instancesOf(target.instrumentId)
      .filter((v) => v && 'setParameters' in v && 'applyConfig' in v) as unknown as Live[];
    for (const synth of synths) {
      synth.setParameters(xrns.parameters);
      synth.applyConfig(tunefish);
    }
    target.update({ tunefish, xrns });
    return null;
  },
};
