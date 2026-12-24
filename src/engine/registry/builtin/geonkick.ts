/**
 * Geonkick — Quamplex percussion synthesizer (WASM port).
 *
 * One synth and one engine per instrument, shared by every channel that
 * plays the instrument. The kernel is built for a single kick
 * (GEONKICK_SINGLE), so two instruments must not share an engine.
 */

import { SynthRegistry } from '../SynthRegistry';
import type { SynthDescriptor } from '../SynthDescriptor';
import { GeonkickSynth } from '../../geonkick/GeonkickSynth';

const geonkickDesc: SynthDescriptor = {
  id: 'Geonkick',
  name: 'Geonkick',
  category: 'wasm',
  loadMode: 'eager',
  sharedInstance: true,
  useSynthBus: true,
  controlsComponent: 'GeonkickControls',
  create: (config) => {
    return new GeonkickSynth(config.geonkick, config.id);
  },
  onTriggerAttack: (synth, note, time, velocity) => {
    (synth as GeonkickSynth).triggerAttack(note, time, velocity);
    return true;
  },
  onTriggerRelease: (synth, note, time) => {
    (synth as GeonkickSynth).triggerRelease(note, time);
    return true;
  },
};

SynthRegistry.register(geonkickDesc);
