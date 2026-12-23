/**
 * ChannelLaneReadout - the automation lanes of one channel, in its header: the chosen lane's name
 * and its value at the play row (the cursor row when stopped), and one small square per other
 * lane. A lane held at its resting value is not drawn in the pattern; its name and value stand here only.
 * A click on the name starts or ends editing that lane in the pattern (LaneEditLayer).
 * Channel -1 is the song lane. Plan: thoughts/shared/plans/2026-12-22-automation-lanes-look.md.
 */
import React, { useMemo } from 'react';
import { useAutomationStore, useCursorStore, useTransportStore } from '@stores';
import { useChannelAutomationParams } from '@hooks/useChannelAutomationParams';
import { channelLaneInfo, laneValueAtRow, type LaneInfo } from '@/lib/automation/laneSnapshot';
import { laneLabel, laneValueText } from '@/lib/automation/laneNames';

export interface ChannelLaneReadoutProps {
  /** Channel index in the automation store; -1 = the song lane. */
  channelIndex: number;
  patternId: string | undefined;
  patternLength: number;
  /** Shown when the channel has no lane (the song lane's "Global"). */
  empty?: React.ReactNode;
}

export const ChannelLaneReadout: React.FC<ChannelLaneReadoutProps> = React.memo(({ channelIndex, patternId, patternLength, empty = null }) => {
  const curves = useAutomationStore((s) => s.curves);
  const channelLanes = useAutomationStore((s) => s.channelLanes);
  const editing = useAutomationStore((s) => (s.editingLane?.channelIndex === channelIndex ? s.editingLane.parameter : null));
  const { params } = useChannelAutomationParams(channelIndex);
  const info = useMemo(
    () => (patternId ? channelLaneInfo(curves, channelLanes, patternId, channelIndex, patternLength) : null),
    [curves, channelLanes, patternId, channelIndex, patternLength],
  );
  // Only a channel with a moving lane follows the row; the others never re-render for it.
  const moving = !!info?.chosen;
  const playRow = useTransportStore((s) => (moving && s.isPlaying ? s.currentRow : -1));
  const cursorRow = useCursorStore((s) => (moving ? s.cursor.rowIndex : 0));
  if (!info || info.lanes.length === 0) return <>{empty}</>;

  const row = playRow >= 0 ? playRow : cursorRow;
  const shown = info.lanes.find((l) => l.parameter === (editing ?? info.chosen)) ?? info.lanes[0];
  const name = (l: LaneInfo) => params.find((p) => p.key === l.parameter)?.name ?? laneLabel(l.parameter);
  const value = (l: LaneInfo) => laneValueText(laneValueAtRow(l, row), l.parameter);
  const store = useAutomationStore.getState();
  const pick = (l: LaneInfo) => {
    // A held lane cannot be the chosen, filled one (at most a thin line): its square opens it for editing.
    if (l.held || editing) store.setEditingLane({ channelIndex, parameter: l.parameter });
    if (!l.held) store.setActiveParameter(channelIndex, l.parameter);
  };

  return (
    <div data-lane-readout className="flex items-center gap-1 min-w-0 overflow-hidden">
      <button
        data-ui="button"
        onClick={() => store.setEditingLane(editing ? null : { channelIndex, parameter: shown.parameter })}
        className={`flex items-center gap-1 min-w-0 text-[10px] font-normal leading-none ${editing ? 'text-accent-primary' : 'text-text-secondary hover:text-text-primary'}`}
        title={editing ? `Editing ${name(shown)}: draw in the channel, click here or press Escape to finish` : `${name(shown)} ${value(shown)}: click to edit this lane`}
      >
        <span className="w-1.5 h-1.5 flex-shrink-0" style={{ backgroundColor: shown.color }} />
        <span className="truncate">{editing ? `Editing ${name(shown)}` : name(shown)}</span>
        <span className="font-mono flex-shrink-0">{value(shown)}</span>
      </button>
      {info.lanes.filter((l) => l !== shown).map((l) => (
        <button
          key={l.parameter}
          data-ui="button"
          onClick={() => pick(l)}
          className="w-1.5 h-1.5 flex-shrink-0"
          style={{ backgroundColor: l.color, opacity: l.held ? 0.45 : 1 }}
          title={`${name(l)} ${value(l)}${l.held ? ' (held): click to edit' : ': click to show'}`}
          aria-label={`${name(l)} ${value(l)}`}
        />
      ))}
    </div>
  );
});
