/**
 * Holding a drum pad and moving the joystick must change the sound.
 *
 * A synth's set() ignores a name it does not know, so a wrong name in the X/Y map is a dead joystick
 * with no error. Most of the synths below had such a name, or got 0-1 where they take Hz or steps.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const heard = new Map<string, number>();
const live = new Map<number, { set(key: string, value: number): void }>();
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ instruments: live }, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined),
  }),
}));

import { useInstrumentStore } from '@/stores';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { routeDrumPadModulation } from '../parameterRouter';
import { getDrumPadXYMapping } from '../../drumpadXYMap';

/** The file whose set() (or whose parameter list, which set() looks names up in) decides the names. */
const NAMES_FROM: Partial<Record<SynthType, string>> = {
  DX7: 'src/engine/dx7/DX7Synth.ts',
  OPL3: 'src/types/instrument/defaults.ts',
  Geonkick: 'src/engine/geonkick/GeonkickSynth.ts',
  VL1: 'src/engine/vl1/VL1Synth.ts',
  PinkTrombone: 'src/engine/pinktrombone/PinkTromboneSynth.ts',
  DECtalk: 'src/engine/dectalk/DECtalkSynth.ts',
  Oidos: 'src/engine/oidos/OidosSynth.ts',
  OidosSynth: 'src/engine/oidos/OidosSynth.ts',
  TunefishSynth: 'src/types/tunefishInstrument.ts',
  HarmonicSynth: 'src/engine/harmonic/HarmonicSynth.ts',
  TonewheelOrgan: 'juce-wasm/tonewheel/TonewheelOrganSynth.cpp',
  Melodica: 'juce-wasm/melodica/MelodicaSynth.cpp',
  SetBfree: 'src/engine/setbfree/SetBfreeSynth.ts',
  Aeolus: 'src/engine/aeolus/AeolusSynth.ts',
  OpenWurli: 'src/engine/openwurli/OpenWurliSynth.ts',
  RaffoSynth: 'src/engine/raffo/RaffoSynth.ts',
  SynthV1: 'src/engine/synthv1/SynthV1Synth.ts',
  Amsynth: 'src/engine/amsynth/AMSynthSynth.ts',
  Vital: 'src/lib/presetImport/tables/vitalParams.ts',
  Odin2: 'third-party/odin2-master/Source/AudioValueTree.h',
  Helm: 'juce-wasm/helm/HelmWASM.cpp',
  Sorcer: 'juce-wasm/sorcer/SorcerWASM.cpp',
  OBXf: 'juce-wasm/obxf/OBXfWASM.cpp',
  Monique: 'src/engine/monique/MoniqueSynth.ts',
  MAMEUPD933: 'src/engine/upd933/UPD933Synth.ts',
  CEM3394: 'src/engine/cem3394/CEM3394Synth.ts',
  MAMECMI: 'src/engine/cmi/CMISynth.ts',
  MAMEVFX: 'src/engine/vfx/VFXSynth.ts',
  MAMEMEA8000: 'src/engine/mea8000/MEA8000Synth.ts',
  MAMESP0250: 'src/engine/sp0250/SP0250Synth.ts',
  MAMEVotrax: 'src/engine/votrax/VotraxSynth.ts',
  MAMETMS5220: 'src/engine/tms5220/TMS5220Synth.ts',
  MAMEUPD931: 'src/engine/upd931/UPD931Synth.ts',
  MAMETMS36XX: 'src/engine/tms36xx/TMS36XXSynth.ts',
};

/** No set(), or none that takes a filter or performance control: the joystick turns the pad's own filter. */
const PAD_FILTER: SynthType[] = [
  'TR909', 'Sam', 'V2', 'V2Speech', 'WaveSabreSynth', 'GranularSynth', 'CalfMono', 'Surge', 'WAMOBXd',
  'WAMSynth101', 'FluidSynth', 'Sfizz', 'SCSP', 'MAMEDOC', 'SawteethSynth', 'MAMESN76477',
];

let frames: FrameRequestCallback[] = [];
beforeEach(() => {
  frames = [];
  heard.clear();
  live.clear();
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
});

/** Hold a pad of this synth with the joystick at x, y (0-1) and return what the synth was told. */
function push(synthType: SynthType, x: number, y: number): Record<string, number> {
  live.set(1 << 16, { set: (k, v) => { heard.set(k, v); } });
  useInstrumentStore.setState({
    instruments: [{ id: 1, name: 'x', type: 'synth', synthType, volume: -12, pan: 0, effects: [], parameters: {} } as unknown as InstrumentConfig],
    currentInstrumentId: 1,
  });
  const state = useDrumPadStore.getState();
  const program = state.programs.get(state.currentProgramId)!;
  const pad = { ...program.pads[0], instrumentId: 1, synthConfig: undefined };
  useDrumPadStore.setState({ programs: new Map([[state.currentProgramId, { ...program, pads: [pad] }]]) });
  routeDrumPadModulation(x, y, [pad.id]);
  frames.forEach((f) => f(0));
  return Object.fromEntries(heard);
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('drum pad joystick', () => {
  it.each(Object.entries(NAMES_FROM) as Array<[SynthType, string]>)('%s: both axes reach a name the synth knows', (synthType, file) => {
    const source = readFileSync(file, 'utf8');
    const names = Object.keys(push(synthType, 0.5, 0.5));
    expect(names).toHaveLength(2);
    for (const name of names) {
      if (name === 'volume') continue; // every chip synth takes it, in MAMEBaseSynth.set()
      expect(source, name).toMatch(new RegExp(`['"]${escaped(name)}['"]|^\\s*${escaped(name)}\\??:|[{,;]\\s*${escaped(name)}\\??:`, 'm'));
    }
  });

  it.each(PAD_FILTER)('%s: turns the filter of the pad', (synthType) => {
    const { x, y } = getDrumPadXYMapping(synthType);
    expect([x.target, x.param, y.target, y.param]).toEqual(['pad', 'cutoff', 'pad', 'resonance']);
  });

  it.each<[SynthType, Record<string, number>, Record<string, number>]>([
    ['DX7', { algorithm: 0, feedback: 0 }, { algorithm: 31, feedback: 7 }],
    ['OPL3', { feedback: 0, op1Level: 0 }, { feedback: 7, op1Level: 63 }],
    ['RaffoSynth', { filterCutoff: 500, filterResonance: 0 }, { filterCutoff: 10000, filterResonance: 10 }],
    ['CEM3394', { cutoff: 20, resonance: 0 }, { cutoff: 20000, resonance: 1 }],
    ['DECtalk', { pitch: 0, rate: 75 }, { pitch: 1, rate: 600 }],
    ['Monique', { filter1Cutoff: 0, filter1Resonance: 0 }, { filter1Cutoff: 1, filter1Resonance: 1 }],
  ])('%s: the ends of the joystick are the ends of the control, in its own unit', (synthType, low, high) => {
    expect(push(synthType, 0, 0)).toEqual(low);
    const top = push(synthType, 1, 1);
    for (const [name, value] of Object.entries(high)) expect(top[name]).toBeCloseTo(value, 6);
  });
});
