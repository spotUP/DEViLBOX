/**
 * Draft "lanes-look": how automation lanes look in the pattern view. Today's look next to three
 * directions, an editable one-bar-per-row look and its folded form E (LaneBarsLook.tsx), on one real 64-row pattern, with rest, hover, editing and playing states.
 * Plan: thoughts/shared/plans/2026-12-22-automation-lanes-look.md. A mock: the real grid is a
 * WebGL worker renderer that needs a loaded song.
 */
import React, { useState } from 'react';
import { TabStrip } from '@components/ui/TabStrip';
import { DraftNotes, DraftSection, useDemoTick } from './draftParts';
import { CHANNELS, LaneChannel, ROWS, RowNumbers, type LaneState, type Look } from './lanesLookParts';
import { LaneBarsLook } from './LaneBarsLook';

const STATES: { id: LaneState; label: string; title: string }[] = [
  { id: 'rest', label: 'At rest', title: 'Nothing touched, nothing playing' },
  { id: 'hover', label: 'Pointer over a lane', title: 'The pointer rests on row 44 of the TB-303 channel' },
  { id: 'edit', label: 'Editing', title: 'The Cutoff lane of the TB-303 channel is being edited' },
  { id: 'play', label: 'Playing', title: 'The play row moves; the header shows the value at it' },
];

const LOOKS: { id: Look; title: string; text: string; recommended?: boolean }[] = [
  {
    id: 'today', title: 'Today',
    text: 'Seven lanes share a 56 pixel slot, so each is 6 pixels wide and every curve reads as a straight line. No value, names written sideways, a lane held at one value looks like a moving one.',
  },
  {
    id: 'behind', title: 'A. Behind the notes', recommended: true,
    text: 'The whole channel width is the value scale. The chosen lane is a soft fill behind the text, the other moving lanes are thin lines, lanes held at one value are not drawn. Name and value sit in the channel header. No width is reserved. Editing needs an edit mode, because a click in the channel otherwise moves the cursor.',
  },
  {
    id: 'rail', title: 'B. One lane in a rail',
    text: 'A 40 pixel rail beside the notes shows the chosen lane at a readable size; each other moving lane is a 3 pixel stripe that is stronger where the value is higher. Editing works at once in the rail, with no mode. Every automated channel still gets wider.',
  },
  {
    id: 'stripes', title: 'C. Stripes that open',
    text: 'Every moving lane is a 4 pixel stripe; nothing else at rest. Pointing at a stripe opens its curve over the next channel, and that is where it is edited. The most discreet, but no shape can be read without the pointer.',
  },
];

const AutomationLanesLookDraft: React.FC = () => {
  const [state, setState] = useState<LaneState>('rest');
  const playRow = useDemoTick(state === 'play', 160) % ROWS;
  return (
    <>
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-text-secondary">State</span>
        <TabStrip tabs={STATES} active={state} onChange={setState} ariaLabel="Lane state" className="w-[520px]" />
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <LaneBarsLook fold state={state} playRow={playRow} />
        {LOOKS.map((look) => (
          <DraftSection key={look.id} title={look.title} recommended={look.recommended}>
            <div className="inline-flex rounded border border-dark-border bg-dark-bg font-mono text-[11px] select-none">
              <RowNumbers />
              {CHANNELS.map((channel, i) => (
                <LaneChannel key={channel.name} channel={channel} look={look.id} active={i === 0} state={state} playRow={playRow} />
              ))}
            </div>
            <p className="mt-2 w-0 min-w-full text-[11px] text-text-secondary">{look.text}</p>
          </DraftSection>
        ))}
        <LaneBarsLook state={state} playRow={playRow} />
      </div>
      <DraftNotes
        exists={[
          'Lanes in a fixed 56 pixel slot at the right edge of the channel, drawn over the pattern as a page layer.',
          'Drawing, deleting and the right-click menu of a lane (kept in every direction).',
          'The TB-303 notes and its seven lanes here are pattern 0 of "Daft Punk - Da Funk (Alt)". The Hats lane is invented: the song has none on a drum channel.',
          'In the 48 songs of that folder 12119 of 15018 lanes hold one value from start to end.',
        ]}
        questions={[
          'E (stripes of bars that open), or still A, B, C or D?',
          'E: is a click the right way to open a lane, or should resting the pointer on a stripe open it?',
          'E: 8 pixel stripes (seven fill today\'s slot), or narrower and less readable?',
          'D: are bars in 24 pixel lanes worth the width, or must they fit today\'s 56 pixel slot?',
          'D: is painting row by row and the Ramp tool enough, or do you miss the curve handles of the lines?',
          'A lane that holds one value: a number in the header only (as drawn), or still a line?',
          'In A, how do you start editing: click the lane name in the header, or hold a key and drag?',
          'Colour: one per parameter as drawn, or one colour per channel with only the chosen lane coloured?',
        ]}
      />
    </>
  );
};

export default AutomationLanesLookDraft;
