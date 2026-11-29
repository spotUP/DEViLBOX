/**
 * Keeps the screen awake while DEViLBOX makes sound.
 *
 * Reported at a gig on 2026-11-28: the macOS screensaver started in the middle
 * of a DJ set. The Screen Wake Lock API blocks display sleep and the
 * screensaver while the tab is visible. The browser drops the lock whenever
 * the tab is hidden, so it is requested again when the tab comes back.
 */

import { useEffect } from 'react';
import { useTransportStore } from '@/stores/useTransportStore';
import { useDJStore } from '@/stores/useDJStore';

export function useScreenWakeLock(): void {
  const trackerPlaying = useTransportStore(s => s.isPlaying);
  const deckPlaying = useDJStore(s => Object.values(s.decks).some(d => d.isPlaying));
  const wanted = trackerPlaying || deckPlaying;

  useEffect(() => {
    if (!wanted || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let disposed = false;
    const acquire = () => {
      if (disposed || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      navigator.wakeLock.request('screen').then(
        l => { if (disposed) void l.release(); else lock = l; },
        () => { /* denied (low battery, policy): playback goes on without it */ },
      );
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release();
    };
  }, [wanted]);
}
