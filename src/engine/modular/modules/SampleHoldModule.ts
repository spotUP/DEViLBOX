/**
 * SampleHoldModule - Sample & Hold
 *
 * Takes a sample of the input on every tick of the clock, or on every key press when no clock is plugged in,
 * and holds the value.
 */

import type { ModuleDescriptor, ModuleInstance, ModulePort } from '../../../types/modular';
import { startModularWorklet, type ModularWorklet } from '../modularWorklets';

export const SampleHoldDescriptor: ModuleDescriptor = {
  id: 'SampleHold',
  name: 'Sample & Hold',
  category: 'utility',
  voiceMode: 'shared',
  color: '#f97316', // orange

  ports: [
    { id: 'input', name: 'Input', direction: 'input', signal: 'cv' },
    { id: 'clock', name: 'Clock', direction: 'input', signal: 'trigger' },
    { id: 'output', name: 'Output', direction: 'output', signal: 'cv' },
  ],

  parameters: [{ id: 'slew', name: 'Slew', min: 0, max: 0.5, default: 0 }], // Glide time

  create: (ctx: AudioContext): ModuleInstance => {
    const output = ctx.createConstantSource();
    output.offset.value = 0;
    output.start();

    const input = ctx.createGain();
    const clock = ctx.createGain();
    const key = ctx.createConstantSource(); // a short pulse at every key press
    key.offset.value = 0;
    key.start();

    const ports = new Map<string, ModulePort>([
      ['input', { id: 'input', name: 'Input', direction: 'input', signal: 'cv', node: input }],
      ['clock', { id: 'clock', name: 'Clock', direction: 'input', signal: 'trigger', node: clock }],
      ['output', { id: 'output', name: 'Output', direction: 'output', signal: 'cv', node: output }],
    ]);

    let slew = 0;
    let clockCabled = 0;
    let worklet: ModularWorklet | null = null;

    return {
      descriptorId: 'SampleHold',
      ports,

      setParam: (paramId: string, value: number) => {
        if (paramId === 'slew') slew = value;
        else if (paramId === 'cabled:clock') clockCabled = value;
        else if (paramId === 'cabled:input' && value && !worklet) {
          worklet = startModularWorklet(ctx, 'hold', [input, clock, key], { slew, clockCabled }, (node) => {
            node.connect(output.offset);
          });
        }
        worklet?.set({ slew, clockCabled });
      },

      getParam: (paramId: string) => (paramId === 'slew' ? slew : 0),

      gateOn: (time: number) => {
        const now = time || ctx.currentTime;
        key.offset.setValueAtTime(1, now);
        key.offset.setValueAtTime(0, now + 0.001);
      },

      dispose: () => {
        worklet?.dispose();
        key.stop();
        key.disconnect();
        input.disconnect();
        clock.disconnect();
        output.stop();
        output.disconnect();
      },
    };
  },
};
