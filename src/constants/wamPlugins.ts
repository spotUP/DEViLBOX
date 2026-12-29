/**
 * Curated registry of publicly hosted WAM 2.0 plugins.
 * All URLs verified as live and accessible.
 *
 * Instrument plugins generate sound from MIDI notes directly.
 * Effect plugins process audio — when loaded as an instrument, an internal
 * tone generator feeds audio through the effect so you can play and hear it.
 *
 * Sources:
 *   - mainline.i3s.unice.fr/wam2 (WIMMICS / Université Côte d'Azur)
 *   - webaudiomodules.com/community (WAM Community / Sequencer Party)
 *   - github.com/webaudiomodules
 */

import { hostedAmpUrl } from './hostedAmps';

const WAM_HOST = 'https://mainline.i3s.unice.fr/wam2/packages';

export interface WAMPluginEntry {
  name: string;
  url: string;
  type: 'instrument' | 'effect' | 'utility';
  category: string;
  description: string;
}

export const WAM_SYNTH_PLUGINS: WAMPluginEntry[] = [
  // ── INSTRUMENTS / SYNTHESIZERS ────────────────────────────────────────
  {
    name: 'Synth-101',
    url: `${WAM_HOST}/synth101/dist/index.js`,
    type: 'instrument',
    category: 'Synthesizer',
    description: 'Roland SH-101 monophonic synthesizer',
  },
  {
    name: 'TinySynth',
    url: `${WAM_HOST}/tinySynth/src/index.js`,
    type: 'instrument',
    category: 'Synthesizer',
    description: 'GM-mapped multi-timbral synth',
  },
  {
    name: 'Faust Flute',
    url: `${WAM_HOST}/faustFlute/index.js`,
    type: 'instrument',
    category: 'Synthesizer',
    description: 'Physical modelling flute (Faust DSP)',
  },

  // ── EFFECTS: DISTORTION / OVERDRIVE ──────────────────────────────────
  {
    name: 'Disto Machine',
    url: hostedAmpUrl('WAMDistoMachine'),
    type: 'effect',
    category: 'Amp Simulator',
    description: 'Multi-mode distortion with cabinet sim',
  },

  // ── EFFECTS: AMP SIMULATOR ───────────────────────────────────────────
  {
    name: 'Vox Amp 30',
    url: hostedAmpUrl('WAMVoxAmp'),
    type: 'effect',
    category: 'Amp Simulator',
    description: '1960s guitar amp simulator with cabinet',
  },

  // ── EFFECTS: PITCH ───────────────────────────────────────────────────
  {
    name: 'Csound Pitch Shifter',
    url: `${WAM_HOST}/csoundPitchShifter/dist/index.js`,
    type: 'effect',
    category: 'Pitch',
    description: 'Pitch shifter powered by Csound',
  },

];

/**
 * WAM Effect URL map — AudioEffectType → module URL
 * Used by InstrumentFactory.createEffect() and WAMEffectNode
 */
export const WAM_EFFECT_URLS: Record<string, string> = {
  WAMDistoMachine: hostedAmpUrl('WAMDistoMachine'),
  WAMVoxAmp: hostedAmpUrl('WAMVoxAmp'),
  WAMPitchShifter: `${WAM_HOST}/csoundPitchShifter/dist/index.js`,
};

/**
 * WAM Synth URL map — SynthType → module URL
 * Used by InstrumentFactory.createInstrument() for named WAM synths
 */
export const WAM_SYNTH_URLS: Record<string, string> = {
  WAMSynth101: `${WAM_HOST}/synth101/dist/index.js`,
  WAMTinySynth: `${WAM_HOST}/tinySynth/src/index.js`,
  WAMFaustFlute: `${WAM_HOST}/faustFlute/index.js`,
};
