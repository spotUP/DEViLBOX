import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useMixerStore } from '@/stores/useMixerStore';
import { channelNumberAndRole } from '@/lib/dub/channelRoleLabels';
import { useSongAutoRoles } from './useSongAutoRoles';

/**
 * Text for each channel select button: number plus role ("1 Drums"), from the
 * same pair the tracker header chip and the Dub Deck read (the mixer's pick,
 * else the classifier's).
 */
export function useChannelButtonLabels(numChannels: number): string[] {
  const userRoles = useMixerStore(useShallow(s => s.channels.map(ch => ch?.dubRole ?? null)));
  const autoRoles = useSongAutoRoles();
  return useMemo(
    () => Array.from({ length: numChannels }, (_, i) => channelNumberAndRole(i, userRoles[i], autoRoles[i])),
    [numChannels, userRoles, autoRoles],
  );
}
