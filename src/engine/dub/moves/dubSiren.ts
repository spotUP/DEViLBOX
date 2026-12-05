/**
 * dubSiren — fires the dedicated DubSirenSynth (pitch-swept square osc with
 * LFO, the Rasta-box voice) into the bus input so echo + spring process it.
 * Held for as long as the caller keeps the move alive; release triggers the
 * synth's release envelope.
 *
 * Global move (channelId ignored). The old implementation drove echo feedback
 * into self-oscillation — that produced a drone, not a siren. Replaced 2026-04-20.
 */

import type { DubMove } from './_types';
import { useDubStore } from '@/stores/useDubStore';
import { getPersona } from '../AutoDubPersonas';
import { DEFAULT_SIREN_TASTE } from '../sirenVoice';

export const dubSiren: DubMove = {
  id: 'dubSiren',
  kind: 'hold',
  defaults: {},

  execute({ bus, origin }) {
    // Auto Dub plays the persona's siren, a new voice each fire; a player's own
    // fire keeps the siren they set up.
    const taste = origin === 'ai'
      ? getPersona(useDubStore.getState().autoDubPersona).siren ?? DEFAULT_SIREN_TASTE
      : undefined;
    const release = bus.startSiren(taste);
    return { dispose: release };
  },
};
