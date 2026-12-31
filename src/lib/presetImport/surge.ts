/** Surge XT .fxp patch: the file bytes go to the Surge WASM unparsed (SurgeWASM.cpp 'loadPatch' strips the VST2 header). */
import { dx7SysexToBase64 as bytesToBase64 } from '@engine/dx7/dx7sysex';
import { loadSurgePatch, SURGE_PATCH_LIBRARY, SURGE_PATCH_PARAM_KEY } from '@engine/vstbridge/surgePreset';
import type { VSTBridgeSynth } from '@engine/vstbridge/VSTBridgeSynth';
import type { PresetFormat } from './index';

// shortcut: the patch lives as base64 in localStorage (instrument + user preset); move large blobs to IndexedDB when needed
// 640 KB: the largest factory patch (Polysynths/Korg Triton) is 537 KB
const MAX_FXP_BYTES = 640 * 1024;

const tagAt = (bytes: Uint8Array, offset: number, tag: string) =>
  bytes.length >= offset + 4 && String.fromCharCode(...bytes.subarray(offset, offset + 4)) === tag;

export const surgePresetFormat: PresetFormat = {
  id: 'surge-fxp',
  label: 'Surge XT patch',
  synthType: 'Surge',
  extensions: ['.fxp'],
  // The 639 factory patches, packed by tools/surge-skins.py
  library: SURGE_PATCH_LIBRARY,
  // VST2 opaque-chunk program with Surge's plugin id; other .fxp (OB-Xf, Dexed) carry another id
  sniff: (bytes) => tagAt(bytes, 0, 'CcnK') && tagAt(bytes, 8, 'FPCh') && tagAt(bytes, 16, 'cjs3'),
  parse: (bytes, fileName) => {
    if (bytes.length > MAX_FXP_BYTES) {
      return { presets: [], errors: [`${fileName}: ${Math.round(bytes.length / 1024)} KB is over the ${MAX_FXP_BYTES / 1024} KB patch limit`] };
    }
    const name = (fileName.split(/[\\/]/).pop() ?? fileName).replace(/\.fxp$/i, '');
    return {
      presets: [{
        name,
        synthType: 'Surge',
        // The instrument holds the file, so a saved song or user preset plays it on any browser
        config: { synthType: 'Surge', type: 'synth', name, parameters: { [SURGE_PATCH_PARAM_KEY]: bytesToBase64(bytes) } },
        attribution: { originalFile: fileName, format: 'surge-fxp' },
        notes: [],
      }],
      errors: [],
    };
  },
  apply: async (preset, target) => {
    const patch = preset.config?.parameters?.[SURGE_PATCH_PARAM_KEY];
    if (typeof patch !== 'string') return `${preset.name}: no patch data`;
    const { getToneEngine } = await import('@engine/ToneEngine');
    // Every instance of the instrument (shared plus one per tracker channel) gets the patch
    const synths = getToneEngine().instancesOf(target.instrumentId).filter((v) => v && 'sendCommand' in v) as unknown as VSTBridgeSynth[];
    if (synths.length === 0) return 'Synth not ready yet, try again in a moment';
    const loaded = await Promise.all(synths.map((s) => loadSurgePatch(s, patch)));
    if (loaded.includes(false)) return `${preset.name}: the Surge engine did not take the patch`;
    target.update({ parameters: { [SURGE_PATCH_PARAM_KEY]: patch } });
    return null;
  },
};
