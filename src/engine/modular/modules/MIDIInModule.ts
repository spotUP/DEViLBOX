/**
 * MIDIInModule - MIDI Input
 *
 * Converts MIDI note messages to CV (pitch, gate, velocity).
 * One module for all voices: the gate is high while any key is held, the velocity is that of the last key.
 */

import type { ModuleDescriptor, ModuleInstance, ModulePort } from '../../../types/modular';

export const MIDIInDescriptor: ModuleDescriptor = {
  id: 'MIDIIn',
  name: 'MIDI In',
  category: 'io',
  voiceMode: 'shared',
  color: '#a855f7', // purple

  ports: [
    { id: 'pitch', name: 'Pitch (V/Oct)', direction: 'output', signal: 'cv' },
    { id: 'gate', name: 'Gate', direction: 'output', signal: 'gate' },
    { id: 'velocity', name: 'Velocity', direction: 'output', signal: 'cv' },
  ],

  parameters: [],

  create: (ctx: AudioContext): ModuleInstance => {
    const pitchCV = ctx.createConstantSource();
    const gateCV = ctx.createConstantSource();
    const velocityCV = ctx.createConstantSource();

    pitchCV.offset.value = 0; // V/Oct relative to the played note, which every oscillator already follows
    gateCV.offset.value = 0; // Gate off
    velocityCV.offset.value = 1; // Until the first key
    const held = new Set<number>();

    pitchCV.start();
    gateCV.start();
    velocityCV.start();

    const ports = new Map<string, ModulePort>([
      ['pitch', { id: 'pitch', name: 'Pitch (V/Oct)', direction: 'output', signal: 'cv', node: pitchCV }],
      ['gate', { id: 'gate', name: 'Gate', direction: 'output', signal: 'gate', node: gateCV }],
      ['velocity', { id: 'velocity', name: 'Velocity', direction: 'output', signal: 'cv', node: velocityCV }],
    ]);

    return {
      descriptorId: 'MIDIIn',
      ports,

      setParam: () => {
        // No user parameters
      },

      getParam: () => 0,

      gateOn: (time: number, velocity: number, note?: number) => {
        const now = time || ctx.currentTime;
        held.add(note ?? 0);
        gateCV.offset.setValueAtTime(1, now);
        velocityCV.offset.setValueAtTime(velocity, now);
      },

      gateOff: (time: number, note?: number) => {
        if (note === undefined) held.clear();
        else held.delete(note);
        if (held.size === 0) gateCV.offset.setValueAtTime(0, time || ctx.currentTime);
      },

      dispose: () => {
        pitchCV.stop();
        gateCV.stop();
        velocityCV.stop();
        pitchCV.disconnect();
        gateCV.disconnect();
        velocityCV.disconnect();
      },
    };
  },
};
