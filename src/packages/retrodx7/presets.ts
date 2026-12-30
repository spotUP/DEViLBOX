/**
 * presets.ts - the sounds of the common preset menu: the voices made for DEViLBOX's first DX7 (src/engine/dx7/dx7presets.ts,
 * own designs, no factory data). The factory voices of the unit are in its ROM cartridges, which are not part of DEViLBOX;
 * the library of free voice banks and a user's own .syx files load in the editor.
 */
import { DX7_VCED_PRESETS } from '@engine/dx7/dx7presets';
import { paramsToVoice, dx7Values, voiceNameOf, voiceToParams } from './machine';

const INIT = paramsToVoice(dx7Values());

export const DX7_PRESETS: ReadonlyArray<{ name: string; config: { params: (number | null)[]; state: number[] } }> = [
  { name: 'Init Voice', data: INIT }, ...DX7_VCED_PRESETS,
].map(({ name, data }) => ({ name, config: { params: voiceToParams(data), state: voiceNameOf(data) } }));
