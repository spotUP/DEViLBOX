/**
 * ADSRModule - Attack Decay Sustain Release Envelope
 *
 * Classic envelope generator triggered by gate signal.
 */

import type { ModuleDescriptor, ModuleInstance, ModulePort } from '../../../types/modular';
import { startModularWorklet, type ModularWorklet } from '../modularWorklets';

export const ADSRDescriptor: ModuleDescriptor = {
  id: 'ADSR',
  name: 'ADSR (Envelope)',
  category: 'envelope',
  voiceMode: 'per-voice',
  color: '#8b5cf6', // violet

  ports: [
    { id: 'gate', name: 'Gate', direction: 'input', signal: 'gate' },
    { id: 'retrigger', name: 'Retrigger', direction: 'input', signal: 'trigger' },
    { id: 'output', name: 'Output', direction: 'output', signal: 'cv' },
  ],

  parameters: [
    { id: 'attack', name: 'Attack', min: 0.001, max: 2, default: 0.01, curve: 'exponential' },
    { id: 'decay', name: 'Decay', min: 0.001, max: 2, default: 0.1, curve: 'exponential' },
    { id: 'sustain', name: 'Sustain', min: 0, max: 1, default: 0.7 },
    { id: 'release', name: 'Release', min: 0.001, max: 5, default: 0.3, curve: 'exponential' },
  ],

  create: (ctx: AudioContext): ModuleInstance => {
    const envelope = ctx.createConstantSource();
    envelope.offset.value = 0;
    envelope.start();

    // The key as a signal, its velocity while held. With a cable in Gate or Retrigger the worklet makes the envelope
    // from the key and those inputs; without one the param automation below does.
    const key = ctx.createConstantSource();
    key.offset.value = 0;
    key.start();
    const gateIn = ctx.createGain();
    const retriggerIn = ctx.createGain();
    let worklet: ModularWorklet | null = null;
    let onWorklet = false;

    const ports = new Map<string, ModulePort>([
      ['gate', { id: 'gate', name: 'Gate', direction: 'input', signal: 'gate', node: gateIn }],
      ['retrigger', { id: 'retrigger', name: 'Retrigger', direction: 'input', signal: 'trigger', node: retriggerIn }],
      ['output', { id: 'output', name: 'Output', direction: 'output', signal: 'cv', node: envelope }],
    ]);

    let attack = 0.01;
    let decay = 0.1;
    let sustain = 0.7;
    let release = 0.3;
    let gateCabled = 0;

    return {
      descriptorId: 'ADSR',
      ports,

      setParam: (paramId: string, value: number) => {
        switch (paramId) {
          case 'attack':
            attack = value;
            break;
          case 'decay':
            decay = value;
            break;
          case 'sustain':
            sustain = value;
            break;
          case 'release':
            release = value;
            break;
          case 'cabled:gate':
            gateCabled = value;
            break;
          case 'cabled:retrigger':
            break;
          default:
            return;
        }
        const state = { attack, decay, sustain, release, gateCabled };
        if (worklet) worklet.set(state);
        else if (paramId.startsWith('cabled:') && value) {
          worklet = startModularWorklet(ctx, 'env', [key, gateIn, retriggerIn], state, (node) => {
            onWorklet = true;
            envelope.offset.cancelScheduledValues(0);
            envelope.offset.value = 0;
            node.connect(envelope.offset);
          });
        }
      },

      getParam: (paramId: string) => {
        switch (paramId) {
          case 'attack':
            return attack;
          case 'decay':
            return decay;
          case 'sustain':
            return sustain;
          case 'release':
            return release;
          default:
            return 0;
        }
      },

      gateOn: (time: number, velocity: number) => {
        const param = envelope.offset;
        const now = time || ctx.currentTime;

        // Down for a moment first, so a key pressed again is a new press
        key.offset.cancelScheduledValues(now);
        key.offset.setValueAtTime(0, now);
        key.offset.setValueAtTime(velocity, now + 2 / ctx.sampleRate);
        if (onWorklet) return;

        // Cancel scheduled values
        param.cancelScheduledValues(now);

        // Attack phase
        param.setValueAtTime(param.value, now);
        param.linearRampToValueAtTime(velocity, now + attack);

        // Decay phase
        param.linearRampToValueAtTime(sustain * velocity, now + attack + decay);
      },

      gateOff: (time: number) => {
        const param = envelope.offset;
        const now = time || ctx.currentTime;

        key.offset.cancelScheduledValues(now);
        key.offset.setValueAtTime(0, now);
        if (onWorklet) return;

        // Cancel scheduled values and ramp to 0
        param.cancelScheduledValues(now);
        param.setValueAtTime(param.value, now);
        param.linearRampToValueAtTime(0, now + release);
      },

      dispose: () => {
        envelope.stop();
        envelope.disconnect();
        worklet?.dispose();
        key.stop();
        key.disconnect();
        gateIn.disconnect();
        retriggerIn.disconnect();
      },
    };
  },
};
