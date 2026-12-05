/**
 * One role per channel: the performer's pick (mixer `dubRole`) or, with none,
 * the classifier's. Picking a role from the tracker header chip or the Dub Deck
 * dropdown goes through here so the channel name follows the pick.
 */
import { useMixerStore } from '@/stores/useMixerStore';
import { useTrackerStore } from '@/stores/useTrackerStore';

export function setChannelRole(ch: number, role: string | null): void {
  useMixerStore.getState().setChannelDubRole(ch, role);
  useTrackerStore.getState().autoNameChannels({ followRoles: true });
}
