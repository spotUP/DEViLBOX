/**
 * Demoscene synth registrations (lazy-loaded)
 *
 * WaveSabre (Falcon/Slaughter/Adultery), Oidos (additive), Tunefish 4 (subtractive)
 * These are standalone WASM synths extracted from demoscene Renoise (.xrns) projects.
 */

import { SynthRegistry } from '../SynthRegistry';
import type { SynthDescriptor } from '../SynthDescriptor';
import { createOidos, createWaveSabre } from '../../demosceneSynths';
import { TunefishSynth } from '../../tunefish/TunefishSynth';

function applyVolumeAfterInit(synth: { ensureInitialized: () => Promise<void>; output?: { gain: { value: number } } }, volDb: number): void {
  synth.ensureInitialized().then(() => {
    if (synth.output) synth.output.gain.value = Math.pow(10, volDb / 20);
  }).catch((err: unknown) => {
    console.error('[demoscene-sdk] Init failed:', err);
  });
}

const descs: SynthDescriptor[] = [
  {
    id: 'WaveSabreSynth',
    name: 'WaveSabre Falcon',
    category: 'wasm',
    loadMode: 'lazy',
    useSynthBus: true,
    create: (config) => {
      const synth = createWaveSabre(config);
      applyVolumeAfterInit(synth, config.volume ?? -12);
      return synth;
    },
  },
  {
    id: 'OidosSynth',
    name: 'Oidos Additive',
    category: 'wasm',
    loadMode: 'lazy',
    useSynthBus: true,
    create: (config) => {
      const synth = createOidos(config);
      applyVolumeAfterInit(synth, config.volume ?? -12);
      return synth;
    },
  },
  {
    id: 'TunefishSynth',
    name: 'Tunefish 4',
    category: 'wasm',
    loadMode: 'lazy',
    useSynthBus: true,
    create: (config) => {
      const synth = new TunefishSynth(config.tunefish);
      if (config.xrns?.parameters) {
        synth.setParameters(config.xrns.parameters);
      }
      applyVolumeAfterInit(synth, config.volume ?? -12);
      return synth;
    },
  },
];

for (const desc of descs) SynthRegistry.register(desc);
