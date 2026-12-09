import { useEffect, useState } from 'react';
import { channelRoleTargets, onSongChange, resolveDrumKeyChannel } from '@engine/tone/sidechainKey';

/**
 * What the channel classifier picked for the loaded song, for display: the
 * channels a 'nonDrums' effect processes and the "Drums (auto)" key channel.
 * Same resolvers the engine wires with; re-read when a new song loads.
 * Each is null while not asked for or not yet resolved.
 */
export function useDetectedDrumChannels(wantNonDrums: boolean, wantDrumKey: boolean): {
  nonDrumChannels: number[] | null;
  drumKey: number | null;
} {
  const [nonDrumChannels, setNonDrumChannels] = useState<number[] | null>(null);
  const [drumKey, setDrumKey] = useState<number | null>(null);

  useEffect(() => {
    if (!wantNonDrums && !wantDrumKey) return;
    let live = true;
    const refresh = () => {
      if (wantNonDrums) void channelRoleTargets({ channelRole: 'nonDrums' }).then((c) => { if (live) setNonDrumChannels(c); });
      if (wantDrumKey) void resolveDrumKeyChannel().then((c) => { if (live) setDrumKey(c); });
    };
    refresh();
    const stop = onSongChange(refresh);
    return () => { live = false; stop(); };
  }, [wantNonDrums, wantDrumKey]);

  return { nonDrumChannels: wantNonDrums ? nonDrumChannels : null, drumKey: wantDrumKey ? drumKey : null };
}
