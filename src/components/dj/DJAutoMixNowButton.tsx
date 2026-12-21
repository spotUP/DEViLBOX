import React, { useCallback, useState } from 'react';
import { Button } from '@components/ui/Button';
import { SkipForward } from 'lucide-react';
import { useDJStore } from '@/stores/useDJStore';
import { useDJPlaylistStore } from '@/stores/useDJPlaylistStore';
import { skipAutoDJ } from '@/engine/dj/DJActions';

export const DJAutoMixNowButton: React.FC = () => {
  const status = useDJStore((s) => s.autoDJStatus);
  const nextIdx = useDJStore((s) => s.autoDJNextTrackIndex);
  const activePlaylistId = useDJPlaylistStore((s) => s.activePlaylistId);
  const playlists = useDJPlaylistStore((s) => s.playlists);
  const activePlaylist = playlists.find((p) => p.id === activePlaylistId);
  const nextTrack = activePlaylist?.tracks[nextIdx];

  const [mixing, setMixing] = useState(false);

  const isTransitioning = status === 'transitioning';
  const disabled = isTransitioning || mixing;

  const handleMixNow = useCallback(async () => {
    setMixing(true);
    try {
      await skipAutoDJ();
    } finally {
      setMixing(false);
    }
  }, []);

  return (
    <Button
      variant="primary"
      size="md"
      className={isTransitioning || mixing ? 'animate-pulse cursor-wait' : ''}
      onClick={handleMixNow}
      disabled={disabled}
      icon={<SkipForward size={14} />}
      title={nextTrack ? `Mix now into: ${nextTrack.trackName}` : 'Mix to next track'}
    >
      {isTransitioning ? 'Mixing...' : 'Mix Now'}
    </Button>
  );
};
