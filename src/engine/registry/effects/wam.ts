/**
 * WAM 2.0 effect registrations — lazy loaded
 *
 * Web Audio Module 2.0 effects: two amps from our own site, and what still comes from another server.
 */

import type { EffectConfig } from '@typedefs/instrument';
import type { EffectDescriptor } from '../EffectDescriptor';
import { EffectRegistry } from '../EffectRegistry';
import { HOSTED_AMPS, type HostedAmp } from '@constants/hostedAmps';

/** Helper: create a WAM effect descriptor */
function wamEffect(id: string, name: string, group: string, amp?: HostedAmp): EffectDescriptor {
  const defaults = Object.fromEntries((amp?.params ?? []).map((p) => [p.key, p.def]));
  return {
    id, name, category: 'wam', group, loadMode: 'lazy',
    create: async (c: EffectConfig) => {
      const { WAM_EFFECT_URLS } = await import('@/constants/wamPlugins');
      const { WAMEffectNode } = await import('@engine/wam/WAMEffectNode');
      const wamUrl = WAM_EFFECT_URLS[c.type];
      if (!wamUrl) {
        const Tone = await import('tone');
        console.warn(`[EffectRegistry] No WAM URL for effect: ${c.type}`);
        return new Tone.Gain(1);
      }
      const wamNode = new WAMEffectNode({ moduleUrl: wamUrl, wet: c.wet / 100 });
      await wamNode.ensureInitialized();
      // Apply stored parameters (persisted user settings override defaults)
      for (const [key, value] of Object.entries(c.parameters)) {
        await wamNode.setParameter(key, Number(value));
      }
      return wamNode;
    },
    getDefaultParameters: () => ({ ...defaults }),
    ...(amp && {
      parameters: amp.params.map((p) => ({ key: p.key, label: p.label, type: 'knob' as const, min: p.min, max: p.max, default: p.def })),
      presets: [...amp.presets],
    }),
  };
}

EffectRegistry.register([
  // Distortion
  wamEffect('WAMDistoMachine', 'Disto Machine', 'Distortion', HOSTED_AMPS.WAMDistoMachine),
  wamEffect('WAMVoxAmp', 'Vox Amp 30', 'Distortion', HOSTED_AMPS.WAMVoxAmp),
  // Reverb & Delay
  // Pitch
  wamEffect('WAMPitchShifter', 'Csound Pitch Shifter', 'Pitch'),
  // EQ & Stereo
  // Multi-FX
]);
