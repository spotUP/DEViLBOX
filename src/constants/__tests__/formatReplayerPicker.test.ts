/**
 * The 26 format-replayer instruments (*WasmSynth) are offered by the synth-type picker:
 * SynthTypeSelector and EditInstrumentModal list ALL_SYNTH_TYPES, built from SYNTH_INFO.
 */
import { describe, it, expect } from 'vitest';
import { ALL_SYNTH_TYPES, getCategoryForSynth } from '../synthCategories';
import type { SynthType } from '@typedefs/instrument';
import { getEditorMode } from '@components/instruments/editors/UnifiedInstrumentEditor';
import { isWholeSongSynth } from '@/engine/wholeSongSynths';
import { hasWholeSongKeyboard } from '@/engine/wholeSongKeyboard/WholeSongKeyboardSynth';

const TYPES = [
  'Actionamics', 'ActivisionPro', 'Axs', 'BeRoTracker', 'Buz', 'DavidWhittaker', 'Dss', 'FaceTheMusic',
  'FutureComposer', 'Gmc', 'InStereo1', 'Jxs', 'Kdm', 'Monotone', 'Oktalyzer', 'Piece', 'QuadraComposer',
  'RonKlaren', 'SoundControl', 'SoundFactory2', 'SoundFx', 'SoundMon', 'Synthesis', 'T0ast', 'Voices8', 'Voodoo',
].map((t) => `${t}WasmSynth` as SynthType);

describe('format replayer instruments in the synth-type picker', () => {
  it('lists all 26 types, each in a picker category', () => {
    expect(TYPES).toHaveLength(26);
    expect(TYPES.filter((t) => !ALL_SYNTH_TYPES.includes(t))).toEqual([]);
    expect(TYPES.filter((t) => !getCategoryForSynth(t))).toEqual([]);
  });

  it('never reaches the Unsupported synth type error in ToneEngine', () => {
    // ToneEngine default branch: keyboard engine -> WholeSongKeyboardSynth, whole-song -> null, else error dialog.
    const rows = TYPES.map((t) => ({
      type: t,
      created: hasWholeSongKeyboard(t) ? 'WholeSongKeyboardSynth' : isWholeSongSynth(t) ? 'null (silent)' : 'UNSUPPORTED',
      editor: getEditorMode({ synthType: t }),
    }));
    console.log(JSON.stringify(rows));
    expect(rows.filter((r) => r.created === 'UNSUPPORTED').map((r) => r.type)).toEqual([]);
  });
});
