import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  getChannelIsolationSnapshot,
  refreshChannelIsolation,
  subscribeChannelIsolation,
} from '@engine/tone/ChannelRoutedEffects';
import { FILE_DATA_FIELDS } from '@engine/formatFileDataFields';
import { loadedSongEngine } from '@/lib/mixer/loadedSongEngine';
import { useFormatStore } from '@stores/useFormatStore';

/** Changes when a song of another engine is loaded: two songs of one editor mode can play on different ones. */
const useSongRoute = (): string => useFormatStore((s) => {
  const held = s as unknown as Record<string, unknown>;
  return `${s.editorMode} ${FILE_DATA_FIELDS.filter((f) => held[f]).join(' ')}`;
});

/**
 * Whether an effect can be aimed at channels with the song that is playing, or
 * that Play will start, and if not, the reason to show beside the disabled
 * channel buttons.
 *
 * Asks the engine layer (the same answer the master chain routes by), not the
 * editor mode: classic mode alone says nothing about whether the playing
 * engine can take a channel out of the mix.
 */
export function useChannelIsolation(): { usable: boolean; reason: string | null } {
  const route = useSongRoute();
  const status = useSyncExternalStore(subscribeChannelIsolation, getChannelIsolationSnapshot, getChannelIsolationSnapshot);
  useEffect(() => { void refreshChannelIsolation(); }, [route]);
  return { usable: status.engine !== null || status.switches === true, reason: status.reason };
}

/** Whether a channel fader reaches the samples of the loaded song. */
export function useFaderReachesSamples(): boolean {
  const route = useSongRoute();
  const [reaches, setReaches] = useState(true);
  useEffect(() => {
    let current = true;
    void loadedSongEngine().then((e) => { if (current) setReaches(e.fader); });
    return () => { current = false; };
  }, [route]);
  return reaches;
}
