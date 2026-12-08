/**
 * The format-replayer instruments (*WasmSynth) that synthesise are offered by the synth-type picker:
 * SynthTypeSelector and EditInstrumentModal list ALL_SYNTH_TYPES, built from SYNTH_INFO.
 * The plain-PCM ones (a sample with volume/finetune/loop and nothing else in the replayer's
 * instrument struct) are not: a Sampler does the same. Their songs still import and play.
 */
import { describe, it, expect } from 'vitest';
import { ALL_SYNTH_TYPES, getCategoryForSynth, getSynthInfo } from '../synthCategories';
import type { SynthType } from '@typedefs/instrument';
import { getEditorMode } from '@components/instruments/editors/UnifiedInstrumentEditor';
import { isWholeSongSynth } from '@/engine/wholeSongSynths';
import { hasWholeSongKeyboard } from '@/engine/wholeSongKeyboard/WholeSongKeyboardSynth';

const TYPES = [
  'Actionamics', 'ActivisionPro', 'Axs', 'BeRoTracker', 'Buz', 'DavidWhittaker', 'FaceTheMusic',
  'FutureComposer', 'InStereo1', 'Jxs', 'Monotone', 'Piece',
  'RonKlaren', 'SoundControl', 'SoundFactory2', 'SoundMon', 'Synthesis', 'T0ast', 'Voodoo',
].map((t) => `${t}WasmSynth` as SynthType);
const SAMPLE_ONLY = ['Dss', 'Gmc', 'Kdm', 'Oktalyzer', 'QuadraComposer', 'SoundFx', 'Voices8'].map((t) => `${t}WasmSynth` as SynthType);

describe('format replayer instruments in the synth-type picker', () => {
  it('lists the 19 synthesising types, each in a picker category, and none of the plain-PCM ones', () => {
    expect(TYPES).toHaveLength(19);
    expect(SAMPLE_ONLY.filter((t) => ALL_SYNTH_TYPES.includes(t))).toEqual([]);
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

  it('leaves out Kontakt, which plays only through the native bridge', () => {
    expect(ALL_SYNTH_TYPES.includes('Kontakt')).toBe(false);
    expect(getSynthInfo('Kontakt').name).not.toBe('Unknown');
  });

  it('leaves out the song-only players (Sc68, Eupmini) but keeps their names for loaded songs', () => {
    const songOnly: SynthType[] = ['Sc68Synth', 'EupminiSynth'];
    expect(songOnly.filter((t) => ALL_SYNTH_TYPES.includes(t) || getCategoryForSynth(t))).toEqual([]);
    expect(songOnly.map((t) => getSynthInfo(t).name).filter((n) => n === 'Unknown')).toEqual([]);
  });
});
