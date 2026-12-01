/** DX7 SysEx (32-voice bulk dump or single voice) through the DX7's own parser, inspectDX7Sysex. */
import { dx7SysexFromBase64, dx7SysexToBase64, inspectDX7Sysex } from '@engine/dx7/dx7sysex';
import type { DX7Synth } from '@engine/dx7/DX7Synth';
import type { PresetFormat } from './index';

export const dx7PresetFormat: PresetFormat = {
  id: 'dx7-sysex',
  label: 'Yamaha DX7 SysEx',
  synthType: 'DX7',
  extensions: ['.syx'],
  // Yamaha manufacturer id; inspectDX7Sysex checks the rest of the framing
  sniff: (bytes) => bytes[0] === 0xf0 && bytes[1] === 0x43,
  parse: (bytes, fileName) => {
    const found = inspectDX7Sysex(bytes);
    if (found.kind === 'unknown') return { presets: [], errors: [`${fileName}: not a DX7 voice or 32-voice bank (${bytes.length} bytes)`] };
    const payload = found.kind === 'bulk32' ? found.bulkSysex : found.vced;
    if (!payload) return { presets: [], errors: [`${fileName}: no voice data`] };
    const notes = [!found.checksumOk && 'checksum was wrong', found.repairs > 0 && `${found.repairs} out-of-range values clamped`].filter((n): n is string => !!n);
    const name = found.kind === 'bulk32' ? fileName.replace(/\.syx$/i, '') : (found.patches[0]?.name ?? fileName);
    return {
      presets: [{
        name,
        synthType: 'DX7',
        // The instrument holds the voice bytes, so a saved song or user preset plays it on any browser
        config: { synthType: 'DX7', type: 'synth', name, dx7: { sysex: dx7SysexToBase64(payload) } },
        attribution: { originalFile: fileName, format: 'dx7-sysex' },
        notes: found.kind === 'bulk32' ? [`${found.patches.length} voices`, ...notes] : ['single voice', ...notes],
      }],
      errors: [],
    };
  },
  apply: async (preset, target) => {
    const sysex = preset.config?.dx7?.sysex;
    if (!sysex) return `${preset.name}: no voice data`;
    const { getToneEngine } = await import('@engine/ToneEngine');
    // Every instance of the instrument (shared plus one per tracker channel) gets the voice
    const synths = getToneEngine().instancesOf(target.instrumentId).filter((v) => v && 'loadSysex' in v) as unknown as DX7Synth[];
    if (synths.length === 0) return 'Synth not ready yet, try again in a moment';
    const bytes = dx7SysexFromBase64(sysex);
    for (const synth of synths) synth.loadVoiceSysex(bytes);
    // The file replaces whichever library, bank or preset voice was set, and the knob edits made on it
    target.update({ dx7: { sysex, libraryBank: undefined, bank: undefined, vcedPreset: undefined, vced: undefined } });
    return null;
  },
};
