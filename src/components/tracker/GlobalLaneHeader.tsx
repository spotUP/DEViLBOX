/**
 * Header of the GLOBAL lane (channelIndex -1: bus-wide dub params and
 * song-level globals), with the "+" that adds a parameter to it - the same
 * picker the channel lanes use, inline - and the song lanes' names and values
 * (ChannelLaneReadout; a click on a name edits that lane). Used by both header
 * rows of PatternEditorCanvas.
 */
import React from 'react';
import { AutomationParameterPicker } from '@components/automation/AutomationParameterPicker';
import { ChannelLaneReadout } from './ChannelLaneReadout';

export interface GlobalLaneHeaderProps {
  width: number;
  patternId?: string;
  patternLength: number;
}

export const GlobalLaneHeader: React.FC<GlobalLaneHeaderProps> = ({ width, patternId, patternLength }) => (
  <div
    className="flex-shrink-0 flex flex-nowrap items-center justify-center gap-0.5 px-1 overflow-hidden border-r border-accent-highlight/40 bg-accent-highlight/10"
    style={{ width }}
    title="Global lane: bus-wide dub parameters, song tempo and master volume"
  >
    <ChannelLaneReadout
      channelIndex={-1}
      patternId={patternId}
      patternLength={patternLength}
      empty={<span className="min-w-0 truncate whitespace-nowrap text-[9px] text-accent-highlight">Global</span>}
    />
    <AutomationParameterPicker inline channelIndex={-1} patternId={patternId} />
  </div>
);
