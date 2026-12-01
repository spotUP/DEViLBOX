/** Casio CZ single-patch SysEx through the CZ-101's own decoder, decodeCzSysexFile. */
import { CZ101_TONE_NAME_PARAM, CZ101_TONE_PARAM, czToneFromBase64, czToneToBase64, decodeCzSysexFile, decodeCzTone } from '@engine/cz101/cz101Sysex';
import { cz101PatchParameters } from '@engine/cz101/cz101Presets';
import type { PresetFormat } from './index';

/** The instrument config of a CZ-101 sound given as its base64 tone bytes (the instrument holds the tone itself). */
export function cz101ToneConfig(name: string, tone: string) {
  const patch = decodeCzTone(czToneFromBase64(tone), name).patch;
  return { synthType: 'CZ101' as const, type: 'synth' as const, name, parameters: { ...cz101PatchParameters(patch), [CZ101_TONE_NAME_PARAM]: name, [CZ101_TONE_PARAM]: tone } };
}

export const cz101PresetFormat: PresetFormat = {
  id: 'cz-sysex',
  label: 'Casio CZ SysEx',
  synthType: 'CZ101',
  extensions: ['.syx'],
  // Casio manufacturer id; decodeCzSysexFile checks the rest
  sniff: (bytes) => bytes[0] === 0xf0 && bytes[1] === 0x44,
  parse: (bytes, fileName) => {
    const decoded = decodeCzSysexFile(bytes, fileName);
    return {
      presets: decoded.patches.map((entry) => {
        const name = entry.patch.name ?? fileName;
        return {
          name,
          synthType: 'CZ101' as const,
          // The instrument holds the tone itself, so a saved song plays it on any browser
          config: { synthType: 'CZ101' as const, type: 'synth' as const, name, parameters: { ...cz101PatchParameters(entry.patch), [CZ101_TONE_NAME_PARAM]: name, [CZ101_TONE_PARAM]: czToneToBase64(entry.tone) } },
          attribution: { originalFile: fileName, format: 'cz-sysex' },
          notes: entry.ignored.length > 0 ? [`ignored: ${entry.ignored.join(', ')}`] : [],
        };
      }),
      errors: decoded.errors,
    };
  },
  apply: async (preset, target) => {
    const parameters = preset.config?.parameters as Record<string, number | string> | undefined;
    if (!parameters) return `${preset.name}: no tone data`;
    target.update({ parameters });
    const { getToneEngine } = await import('@engine/ToneEngine');
    const engine = getToneEngine();
    // The name first: the synth names the patch when the tone arrives
    await engine.updateMAMEChipTextParam(target.instrumentId, CZ101_TONE_NAME_PARAM, String(parameters[CZ101_TONE_NAME_PARAM]));
    await engine.updateMAMEChipTextParam(target.instrumentId, CZ101_TONE_PARAM, String(parameters[CZ101_TONE_PARAM]));
    for (const [key, value] of Object.entries(parameters)) if (typeof value === 'number') engine.updateMAMEChipParam(target.instrumentId, key, value);
    return null;
  },
};
