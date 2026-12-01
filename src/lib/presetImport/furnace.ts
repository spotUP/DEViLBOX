/**
 * Furnace instrument files (.fui, .dmp). A .dmp is read by Furnace's own instrumentFromFile (fileops WASM) and
 * arrives as a .fui; the .fui becomes the instrument's FurnaceConfig through FurnaceParser, the reader the Furnace
 * editor's Load Instrument button already uses. The instrument carries the config, so songs and user presets keep it.
 */
import type { SynthType } from '@typedefs/instrument';
import { instrumentsFromFileWasm } from '@lib/import/wasm/FurnaceFileOps';
import { FurnaceParser } from '@lib/import/formats/FurnaceParser';
import { FURNACE_TYPE_MAP } from '@lib/import/formats/FurnaceSongParser';
import type { ParsedPreset, PresetFormat } from './index';

/** The .fui bytes of every instrument in a Furnace instrument file: a .fui as is, any other format through Furnace (WASM). */
export async function furnaceInstrumentFuis(buffer: ArrayBuffer, fileName: string): Promise<ArrayBuffer[]> {
  if (fileName.toLowerCase().endsWith('.fui')) return [buffer];
  return (await instrumentsFromFileWasm(buffer, fileName)).map((ins) => ins.fui.slice().buffer);
}

const isFurnaceSynth = (synthType: SynthType) => synthType.startsWith('Furnace');

export const furnacePresetFormat: PresetFormat = {
  id: 'furnace-instrument',
  label: 'Furnace instrument',
  synthType: 'Furnace',
  // Every Furnace chip synth plays a Furnace instrument
  accepts: isFurnaceSynth,
  extensions: ['.fui', '.dmp'],
  // No other format uses these extensions and .dmp has no magic: FurnaceParser / Furnace's loader reject a wrong file
  sniff: (bytes) => bytes.length > 4,
  parse: async (bytes, fileName) => {
    const base = (fileName.split(/[\\/]/).pop() ?? fileName).replace(/\.(fui|dmp)$/i, '');
    const presets: ParsedPreset[] = [];
    try {
      const fuis = await furnaceInstrumentFuis(bytes.slice().buffer, fileName);
      fuis.forEach((fui, i) => {
        const { name: insName, config } = FurnaceParser.parse(fui);
        const name = insName || (fuis.length > 1 ? `${base} ${i + 1}` : base);
        const chipSynth = FURNACE_TYPE_MAP[config.chipType ?? -1];
        const synthType: SynthType = chipSynth && isFurnaceSynth(chipSynth) ? chipSynth : 'Furnace';
        presets.push({
          name,
          synthType,
          config: { synthType, type: 'synth', name, furnace: config },
          attribution: { originalFile: fileName, format: 'furnace-instrument' },
          notes: [],
        });
      });
    } catch (e) {
      return { presets: [], errors: [`${fileName}: ${e instanceof Error ? e.message : String(e)}`] };
    }
    return { presets, errors: [] };
  },
  apply: async (preset, target) => {
    const furnace = preset.config?.furnace;
    if (!furnace) return `${preset.name}: no instrument data`;
    // The target keeps its chip synthType; a stale raw Furnace blob would override the new config
    target.update({ furnace, name: preset.name, rawBinaryData: undefined });
    return null;
  },
};
