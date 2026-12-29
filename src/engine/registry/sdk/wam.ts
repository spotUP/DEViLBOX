/**
 * WAM (Web Audio Module) synth registrations (lazy-loaded)
 */

import * as Tone from 'tone';
import { SynthRegistry } from '../SynthRegistry';
import type { SynthDescriptor } from '../SynthDescriptor';
import { WAMSynth } from '../../wam/WAMSynth';

const wamDescs: SynthDescriptor[] = [
  {
    id: 'WAM',
    name: 'Web Audio Module',
    category: 'wam',
    loadMode: 'lazy',
    useSynthBus: true,
    create: (config) => {
      const wamConfig = config.wam || { moduleUrl: '', pluginState: null };
      const synth = new WAMSynth(wamConfig);
      synth.output.gain.value = Tone.dbToGain(config.volume ?? -12);
      return synth;
    },
  },
];

SynthRegistry.register(wamDescs);
