/**
 * OB-Xf .fxp patch. The OB-Xf WASM has no program loader (OBXfWASM.cpp sets params only), so the VST2 chunk
 * (JUCE binary XML "VC2!") is read here with the shared xml.ts; attribute names map 1:1 to OBXF_PARAMETER_ORDER.
 */
import { OBXF_PARAM_ID } from '@engine/vstbridge/obxfParams';
import { parseXml } from './xml';
import type { PresetFormat } from './index';

const MAX_FXP_BYTES = 256 * 1024;

const tagAt = (bytes: Uint8Array, offset: number, tag: string) =>
  bytes.length >= offset + 4 && String.fromCharCode(...bytes.subarray(offset, offset + 4)) === tag;

/** Name to value for every OB-Xf parameter the WASM knows; unknown attributes (PanVoice1-8 etc.) come back as notes. */
function readFxp(bytes: Uint8Array): { name: string; parameters: Record<string, number>; notes: string[] } {
  if (bytes.length > MAX_FXP_BYTES) throw new Error(`${Math.round(bytes.length / 1024)} KB is over the patch limit`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 68) throw new Error('file too short for a VST2 program chunk');
  const chunkSize = view.getUint32(56, false);
  if (!tagAt(bytes, 60, 'VC2!')) throw new Error('chunk is not JUCE binary XML (no VC2!)');
  const xmlSize = view.getUint32(64, true);
  if (68 + xmlSize > bytes.length || xmlSize + 8 > chunkSize) throw new Error('chunk size runs past the end of the file');
  const text = new TextDecoder().decode(bytes.subarray(68, 68 + xmlSize)).replace(/\0+$/, '');
  const root = parseXml(text, 'OB-Xf patch');
  if (root.name !== 'OB-Xf') throw new Error(`root element <${root.name}> is not <OB-Xf>`);
  const progName = new TextDecoder().decode(bytes.subarray(28, 56)).replace(/\0.*$/s, '').trim();
  const parameters: Record<string, number> = {};
  const skipped: string[] = [];
  for (const [key, raw] of Object.entries(root.attrs)) {
    const value = Number(raw);
    if (key in OBXF_PARAM_ID && Number.isFinite(value)) parameters[key] = value;
    else if (Number.isFinite(value) && key !== 'ob-xf_version') skipped.push(key);
  }
  if (Object.keys(parameters).length === 0) throw new Error('no OB-Xf parameters in the patch');
  return { name: progName, parameters, notes: skipped.length ? [`Not in this OB-Xf engine: ${skipped.join(', ')}`] : [] };
}

export const obxfPresetFormat: PresetFormat = {
  id: 'obxf-fxp',
  label: 'OB-Xf patch',
  synthType: 'OBXf',
  extensions: ['.fxp'],
  // VST2 opaque-chunk program with OB-Xf's plugin id; Surge .fxp carry 'cjs3'
  sniff: (bytes) => tagAt(bytes, 0, 'CcnK') && tagAt(bytes, 8, 'FPCh') && tagAt(bytes, 16, 'OBXf'),
  parse: (bytes, fileName) => {
    try {
      const { name: progName, parameters, notes } = readFxp(bytes);
      const name = progName || (fileName.split(/[\\/]/).pop() ?? fileName).replace(/\.fxp$/i, '');
      return {
        presets: [{
          name,
          synthType: 'OBXf' as const,
          // The instrument holds the parameters; the OB-Xf descriptor (configKey 'parameters') re-applies them on load
          config: { synthType: 'OBXf' as const, type: 'synth' as const, name, parameters },
          attribution: { originalFile: fileName, format: 'obxf-fxp' },
          notes,
        }],
        errors: [],
      };
    } catch (e) {
      return { presets: [], errors: [`${fileName}: ${e instanceof Error ? e.message : String(e)}`] };
    }
  },
  apply: async (preset, target) => {
    const parameters = preset.config?.parameters as Record<string, number> | undefined;
    if (!parameters) return `${preset.name}: no parameters`;
    const { getToneEngine } = await import('@engine/ToneEngine');
    // Every instance of the instrument (shared plus one per tracker channel) gets the values
    const synths = getToneEngine().instancesOf(target.instrumentId)
      .filter((v) => v && 'setParameter' in v) as unknown as { setParameter: (id: number, value: number) => void }[];
    for (const synth of synths) {
      for (const [key, value] of Object.entries(parameters)) if (key in OBXF_PARAM_ID) synth.setParameter(OBXF_PARAM_ID[key], value);
    }
    target.update({ parameters });
    return null;
  },
};
