/**
 * Drafts tfmx-c and tfmx-d: TFMX pattern rows whose text is never squeezed (owner 2026-12-20, "some note text
 * are squished"). Measured over the 148 songs in public/data/songs/tfmx: a column has commands one tick apart
 * in 116 of them, so no row size puts every command on a full row of its own at a constant, normal speed.
 * Both drafts keep full-height rows on the ruler and one constant speed, and differ in where the text of
 * commands closer than one row goes. Real song data, simulated clock, no audio.
 */
import React, { useState } from 'react';
import { DraftNotes, DraftSection } from './draftParts';
import { TfmxTransport } from './tfmxDraftParts';
import { PatternLanes } from './TfmxTimeDraft';
import { useTfmxDraftClock, useTfmxDraftSong, type TfmxDraftSongId } from './tfmxDraftSong';

const MODES = {
  lanes: {
    title: 'Every command at its own height, a second text column where two are closer than a row',
    tradeOff: 'The text itself stands at the exact tick. A track gets wider in songs with close commands, and text can stand between two ruler rows.',
    questions: [
      'Text between two ruler rows: is that readable, or must text always stand on a row?',
      'The cursor would move from command to command and to the empty ruler rows. Right?',
    ],
  },
  rows: {
    title: 'Every command in its ruler row, side by side, with a mark at its exact height',
    tradeOff: 'All text stands on full rows like any tracker. The exact tick of a command off the ruler is read from the mark at the left edge, not from the text.',
    questions: [
      'Is the mark at the left edge enough to show a command that plays a few ticks after its row starts?',
      'Two commands in one row: side by side as here, or the row split in two rows of full height at that place only (the column then stops for a moment)?',
    ],
  },
} as const;

const TfmxRowsDraft: React.FC<{ mode: keyof typeof MODES }> = ({ mode }) => {
  const [songId, setSongId] = useState<TfmxDraftSongId>('monkey');
  const { song, error } = useTfmxDraftSong(songId);
  const clock = useTfmxDraftClock(song?.walk);
  return (
    <div className="flex flex-col gap-3">
      <TfmxTransport songId={songId} onSong={setSongId} song={song} error={error} tick={clock.tick} playing={clock.playing} onPlaying={clock.setPlaying} onSeek={clock.seek} />
      <DraftSection title={MODES[mode].title} recommended={mode === 'lanes'} tradeOff={MODES[mode].tradeOff}>
        {song && <PatternLanes song={song} tick={clock.tick} onSeek={clock.seek} zoom={1} mode={mode} />}
      </DraftSection>
      <DraftNotes
        exists={[
          'The ruler: one row is the most used wait of the song, the same in every column.',
          'Rows as high as they last, down to half a row: this is what squeezes the text today.',
        ]}
        questions={[...MODES[mode].questions, 'Columns here are the tracks of the song, as planned for the next step.']}
      />
    </div>
  );
};

export const TfmxSideLanesDraft: React.FC = () => <TfmxRowsDraft mode="lanes" />;
export const TfmxRulerRowsDraft: React.FC = () => <TfmxRowsDraft mode="rows" />;
