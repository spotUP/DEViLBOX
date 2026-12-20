/** The transport row shared by the two TFMX display drafts. */
import React from 'react';
import { Button } from '@components/ui/Button';
import { TabStrip } from '@components/ui/TabStrip';
import { tfmxSecondsPerTick } from '@/lib/tfmx/tfmxSongWalk';
import { TFMX_DRAFT_SONGS, hex2, lastAtTick, type TfmxDraftSong, type TfmxDraftSongId } from './tfmxDraftSong';

export interface TfmxTransportProps {
  songId: TfmxDraftSongId;
  onSong: (id: TfmxDraftSongId) => void;
  song: TfmxDraftSong | null;
  error: string | null;
  tick: number;
  playing: boolean;
  onPlaying: (p: boolean) => void;
  onSeek: (tick: number) => void;
}

export const TfmxTransport: React.FC<TfmxTransportProps> = ({ songId, onSong, song, error, tick, playing, onPlaying, onSeek }) => {
  const visit = song ? song.walk.visits[Math.max(0, lastAtTick(song.walk.visits, tick))] : undefined;
  return (
    <div className="flex items-center gap-3 flex-wrap">
      <TabStrip tabs={TFMX_DRAFT_SONGS} active={songId} onChange={(id) => { onPlaying(false); onSeek(0); onSong(id); }} ariaLabel="Song" className="w-56" />
      <Button variant="primary" size="sm" disabled={!song} onClick={() => onPlaying(!playing)}>{playing ? 'Stop' : 'Play'}</Button>
      {error && <span className="text-[11px] text-accent-error">Song file not found: {error}</span>}
      {!song && !error && <span className="text-[11px] text-text-secondary">Loading the song</span>}
      {song && visit && (
        <span className="text-[11px] text-text-secondary">
          Trackstep line <span className="font-mono text-text-primary">{hex2(visit.step)}</span>
          {' '}row <span className="font-mono text-text-primary">{Math.floor((tick - visit.tick) / song.unit)}</span>
          {' '}of <span className="font-mono text-text-primary">{Math.ceil(visit.ticks / song.unit)}</span>
          {' · '}one row is <span className="font-mono text-text-primary">{song.unit}</span> ticks
          {' · '}<span className="font-mono text-text-primary">{(1 / tfmxSecondsPerTick(song.walk, tick) / song.unit).toFixed(2)}</span> rows per second
          {' · '}song <span className="font-mono text-text-primary">{song.walk.seconds.toFixed(1)}</span> seconds, <span className="font-mono text-text-primary">{song.walk.visits.length}</span> trackstep lines played
        </span>
      )}
    </div>
  );
};
