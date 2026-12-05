import { useEffect, useState } from 'react';
import { readSongChannelIdentity } from '@/engine/dub/songChannelIdentity';

/**
 * The classifier's role per channel, from the identity Auto Dub targets,
 * polled at 500 ms (the identity has no store to subscribe to). The tracker
 * header chip and the Dub Deck dropdown both read this, so they agree.
 */
export function useSongAutoRoles(): readonly string[] {
  const [autoRoles, setAutoRoles] = useState<readonly string[]>([]);
  useEffect(() => {
    const read = () => {
      const next = readSongChannelIdentity().autoRoles;
      setAutoRoles(prev => (prev.join() === next.join() ? prev : next));
    };
    read();
    const t = setInterval(() => {
      if (document.hidden) return; // no UI to update in a hidden tab
      read();
    }, 500);
    return () => clearInterval(t);
  }, []);
  return autoRoles;
}
