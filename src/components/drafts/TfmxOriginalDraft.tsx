/**
 * Draft tfmx-b: the model of the TFMX editor itself. The trackstep table on top, and below it one command
 * list per track, each list at its own position. True to the file byte for byte, but nothing moves at a
 * constant rate: a list steps when its track reads a command, the table steps when a pattern ends.
 * Real song data, simulated clock, no audio.
 */
import React, { useState } from 'react';
import { tfmxPatternCommandText, tfmxTrackstepCellText } from '@components/tfmx/tfmxAdapter';
import { DraftNotes, DraftSection } from './draftParts';
import { TfmxTransport } from './tfmxDraftParts';
import { PT_FONT, hex2, lastAtTick, useTfmxDraftClock, useTfmxDraftSong, type TfmxDraftSong, type TfmxDraftSongId } from './tfmxDraftSong';

const AROUND = 6, ROW = 16;
const rowClass = (current: boolean) => `whitespace-pre px-1 ${current ? 'bg-accent-primary text-text-inverse' : ''}`;

const TrackstepTable: React.FC<{ song: TfmxDraftSong; step: number }> = ({ song, step }) => {
  const steps = song.native.tracksteps;
  const at = Math.max(0, steps.findIndex((s) => s.stepIndex === step));
  const rows = [];
  for (let i = at - 3; i <= at + 3; i++) {
    const s = steps[i];
    rows.push(
      <div key={i} className={rowClass(i === at)} style={{ height: ROW, lineHeight: `${ROW}px` }}>
        {s ? `${hex2(s.stepIndex)}  ${Array.from({ length: 8 }, (_, t) => { const c = tfmxTrackstepCellText(s, t); return `${c.pat}${c.trans}`; }).join('  ')}` : ' '}
      </div>,
    );
  }
  return <div className="inline-block rounded border border-dark-border bg-dark-bg text-[12px] text-text-primary" style={PT_FONT}>{rows}</div>;
};

const TrackList: React.FC<{ song: TfmxDraftSong; track: number; tick: number }> = ({ song, track, tick }) => {
  const events = song.eventsByTrack.get(track) ?? [];
  const event = events[lastAtTick(events, tick)];
  const block = event ? song.walk.blocks[event.block] : undefined;
  const running = block && tick < block.tick + block.ticks ? block : undefined;
  const commands = running ? song.native.patterns[running.pattern] ?? [] : [];
  const at = running && event ? commands.findIndex((c) => c.fileOffset === event.offset) : -1;
  const rows = [];
  for (let i = at - AROUND; i <= at + AROUND; i++) {
    const c = running ? commands[i] : undefined;
    rows.push(
      <div key={i} className={rowClass(i === at && at >= 0)} style={{ height: ROW, lineHeight: `${ROW}px` }}>
        {c ? `${hex2(i)} ${tfmxPatternCommandText(c)}` : ' '}
      </div>,
    );
  }
  return (
    <div className="w-52 shrink-0 rounded border border-dark-border bg-dark-bg overflow-hidden">
      <div className="px-1 py-0.5 border-b border-dark-border bg-dark-bgSecondary text-[10px] text-text-secondary">
        Track {track + 1}{' '}
        <span className="font-mono text-text-primary">{running ? `pattern ${hex2(running.pattern)} transpose ${running.transpose}` : 'no pattern'}</span>
      </div>
      <div className="text-[12px] text-text-primary" style={PT_FONT}>{rows}</div>
    </div>
  );
};

const TfmxOriginalDraft: React.FC = () => {
  const [songId, setSongId] = useState<TfmxDraftSongId>('monkey');
  const { song, error } = useTfmxDraftSong(songId);
  const clock = useTfmxDraftClock(song?.walk);
  const visit = song?.walk.visits[Math.max(0, lastAtTick(song.walk.visits, clock.tick))];
  return (
    <div className="flex flex-col gap-3">
      <TfmxTransport songId={songId} onSong={setSongId} song={song} error={error} tick={clock.tick} playing={clock.playing} onPlaying={clock.setPlaying} onSeek={clock.seek} />
      <DraftSection title="As the TFMX editor: trackstep table and a command list per track" tradeOff="Byte for byte what the file holds. Each list steps at its own pace, with pauses; waits are numbers on the commands.">
        {song && visit && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-text-secondary">Trackstep table: steps when the first track reaches its end command.</span>
              <TrackstepTable song={song} step={visit.step} />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-text-secondary">Command lists: the marked row is the command the track read last.</span>
              <div className="flex gap-2">{song.tracks.map((t) => <TrackList key={t} song={song} track={t} tick={clock.tick} />)}</div>
            </div>
          </div>
        )}
      </DraftSection>
      <DraftNotes
        exists={[
          'The trackstep matrix and the pattern pool with command text (the TFMX view).',
          'The command text and the trackstep cell text used here are the ones of the app.',
        ]}
        questions={[
          'This is the layout with pauses and wait numbers that you turned down before. Keep it as a second, raw view for exact byte edits, or drop it?',
        ]}
      />
    </div>
  );
};

export default TfmxOriginalDraft;
