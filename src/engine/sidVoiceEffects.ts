/**
 * Effects aimed at single SID voices. USBSID-Player only gives out the whole mix, so a .sid with such an
 * effect plays on WebSID (C64SIDEngine.switchForIsolation): from its start when the effect is there
 * already, from where it is when the user adds one.
 */
import { useAudioStore } from '@stores/useAudioStore';
import { useMixerStore } from '@stores/useMixerStore';
import { targetsChannels } from '@engine/tone/sidechainKey';
import { getActiveC64SidEngine } from '@engine/replayer/NativeEngineRouting';

/** A master effect aimed at channels, or an insert on a channel strip, is on. */
export function voiceEffectsWanted(): boolean {
  return useAudioStore.getState().masterEffects.some((fx) => fx.enabled && targetsChannels(fx))
    || useMixerStore.getState().channels.some((channel) => channel.insertEffects.some((fx) => fx.enabled));
}

/** Subscribe once at app start; returns the unsubscribe. */
export function followVoiceEffects(): () => void {
  const check = () => { if (voiceEffectsWanted()) getActiveC64SidEngine()?.switchForIsolation(); };
  const stops = [
    useAudioStore.subscribe((s, prev) => { if (s.masterEffects !== prev.masterEffects) check(); }),
    useMixerStore.subscribe((s, prev) => { if (s.channels !== prev.channels) check(); }),
  ];
  return () => { for (const stop of stops) stop(); };
}
