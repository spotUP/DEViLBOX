/**
 * The Web Audio Modules the app knows by name: the two amps on our own site. Nothing here names another server
 * (noForeignContactAtStart.test.ts). Any other plugin is an address the user types, and the app asks before it loads one.
 *
 * An effect plugin loaded as an instrument is fed by an internal tone generator, so it can be played.
 */

import { hostedAmpUrl } from './hostedAmps';

export interface WAMPluginEntry {
  name: string;
  url: string;
  type: 'instrument' | 'effect' | 'utility';
  category: string;
  description: string;
}

export const WAM_SYNTH_PLUGINS: WAMPluginEntry[] = [
  {
    name: 'Disto Machine',
    url: hostedAmpUrl('WAMDistoMachine'),
    type: 'effect',
    category: 'Amp Simulator',
    description: 'Multi-mode distortion with cabinet sim',
  },
  {
    name: 'Vox Amp 30',
    url: hostedAmpUrl('WAMVoxAmp'),
    type: 'effect',
    category: 'Amp Simulator',
    description: '1960s guitar amp simulator with cabinet',
  },
];

/**
 * WAM Effect URL map — AudioEffectType → module URL
 * Used by InstrumentFactory.createEffect() and WAMEffectNode
 */
export const WAM_EFFECT_URLS: Record<string, string> = {
  WAMDistoMachine: hostedAmpUrl('WAMDistoMachine'),
  WAMVoxAmp: hostedAmpUrl('WAMVoxAmp'),
};
