/**
 * The generic drawn panel (one grid of drawn knobs for every plugin synth) is gone.
 * Its synths open in their normal controls, and those controls reach every setting of the synth.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import type { SynthType } from '@typedefs/instrument';
import { TONEWHEEL_PARAMETER_ORDER } from '@engine/vstbridge/reedAndOrganParams';
import { DEFAULT_MDA_EPIANO } from '@engine/mda-epiano/MdaEPianoSynth';
import { DEFAULT_MDA_JX10 } from '@engine/mda-jx10/MdaJX10Synth';
import { DEFAULT_MDA_DX10 } from '@engine/mda-dx10/MdaDX10Synth';
import { DEFAULT_RAFFO } from '@engine/raffo/RaffoSynth';
import { DEFAULT_CALF_MONO } from '@engine/calf-mono/CalfMonoSynth';
import { DEFAULT_SETBFREE } from '@engine/setbfree/SetBfreeSynth';
import { DEFAULT_SYNTHV1 } from '@engine/synthv1/SynthV1Synth';
import { DEFAULT_TAL_NOIZEMAKER } from '@engine/tal-noizemaker/TalNoizeMakerSynth';
import { DEFAULT_AEOLUS } from '@engine/aeolus/AeolusSynth';
import { DEFAULT_FLUIDSYNTH } from '@engine/fluidsynth/FluidSynthSynth';
import { DEFAULT_SFIZZ } from '@engine/sfizz/SfizzSynth';
import { getSynthLayout } from '@constants/synthLayouts';
import { flattenNumeric } from '@components/instruments/controls/configPath';
import { hasHardwareUI } from '../HardwareUIWrapper';

/** Synth, and its default config (all of its settings) */
const SYNTHS: Array<[SynthType, object]> = [
  ['MdaEPiano', DEFAULT_MDA_EPIANO],
  ['MdaJX10', DEFAULT_MDA_JX10],
  ['MdaDX10', DEFAULT_MDA_DX10],
  ['RaffoSynth', DEFAULT_RAFFO],
  ['CalfMono', DEFAULT_CALF_MONO],
  ['SetBfree', DEFAULT_SETBFREE],
  ['SynthV1', DEFAULT_SYNTHV1],
  ['TalNoizeMaker', DEFAULT_TAL_NOIZEMAKER],
  ['Aeolus', DEFAULT_AEOLUS],
  ['FluidSynth', DEFAULT_FLUIDSYNTH],
  ['Sfizz', DEFAULT_SFIZZ],
];

/** Settings their engines have no parameter for (WASM_PARAM_INDEX in SynthV1Synth.ts and SetBfreeSynth.ts): a knob would do nothing */
const NOT_IN_ENGINE: Partial<Record<SynthType, string[]>> = {
  SynthV1: ['dcf1KeyFollow', 'dcf1Velocity', 'dca1Velocity', 'dcf2KeyFollow', 'dcf2Velocity', 'dca2Velocity'],
  SetBfree: ['reverbWet'],
};

describe('the synths of the removed generic panel', () => {
  // RaffoSynth has its own drawn Minimoog panel since 2026-12-26 (minimoogPanelReachesConfig.test.tsx);
  // MdaEPiano (Rhodes) and SetBfree (Hammond console) theirs too (keyboardPanelsReachConfig.test.tsx)
  it.each([...SYNTHS.map(([type]) => type).filter((type) => !['Aeolus', 'RaffoSynth', 'MdaEPiano', 'MdaJX10', 'SetBfree'].includes(type)), 'Vital', 'Sorcer', 'Open303', 'ToneAM', 'Buzzmachine', 'BuzzDTMF', 'BuzzFreqBomb', 'BuzzKick',
    'BuzzKickXP', 'BuzzNoise', 'BuzzTrilok', 'Buzz4FM2F', 'BuzzDynamite6', 'BuzzM3', 'Buzz3o3', 'Buzz3o3DF', 'BuzzM4'] as SynthType[])(
    '%s has no Hardware UI, so it opens in its normal controls', (type) => {
      expect(hasHardwareUI(type)).toBe(false);
    });

  it.each(['D50', 'Surge', 'Odin2', 'Helm', 'DX7', 'Monique', 'Amsynth', 'OBXf', 'RaffoSynth', 'MdaEPiano', 'MdaJX10', 'Melodica', 'SetBfree', 'Aeolus'] as SynthType[])('%s keeps its own drawn panel', (type) => {
    expect(hasHardwareUI(type)).toBe(true);
  });

  it.each(SYNTHS)('%s has a control for every setting', (type, config) => {
    const layout = getSynthLayout(type);
    const controls = new Set([...(layout?.sections ?? []), ...(layout?.tabs?.flatMap((tab) => tab.sections) ?? [])]
      .flatMap((section) => section.controls).map((control) => control.key));
    expect(controls.size).toBeGreaterThan(0);
    expect(Object.keys(flattenNumeric(config as Record<string, unknown>)).filter((key) => !controls.has(key))).toEqual(NOT_IN_ENGINE[type] ?? []);
  });

  it('TonewheelOrgan has a control for every engine parameter', () => {
    const source = readFileSync('src/components/instruments/controls/TonewheelOrganControls.tsx', 'utf8');
    const own = [...source.split('} as const;')[0].matchAll(/^ {2}([A-Z]\w*): +\d+,/gm)].map((m) => m[1]);
    expect(own).toHaveLength(TONEWHEEL_PARAMETER_ORDER.length);
    // The nine drawbars are drawn in a loop over DRAWBAR_LABELS
    expect(source).toContain('DRAWBAR_LABELS.map(');
    expect(own.filter((name) => !name.startsWith('DRAWBAR_') && !new RegExp(`P\\.${name}\\b`).test(source))).toEqual([]);
  });

  it('is not shipped any more', () => {
    expect(['public/vstbridge/VSTBridgeGeneric.js', 'public/vstbridge/VSTBridgeGeneric.wasm', 'public/mame-generic'].filter((f) => existsSync(f))).toEqual([]);
  });
});
