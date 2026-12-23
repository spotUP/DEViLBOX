/**
 * Records the hand on the X/Y pad. While the pad is down every row gets its state, so a take overwrites the one
 * under it and follows the song into the next pattern. One row is the finest step.
 */
import { useAutomationStore } from '@/stores/useAutomationStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { useXyPadStore } from '@/stores/useXyPadStore';
import { PAD_ON_LANE, PAD_X_LANE, PAD_Y_LANE, padLaneChannel } from '@/lib/automation/padLanes';
import { padHandDown } from './padLanePlayback';

type Write = (patternId: string, channelIndex: number, parameter: string, row: number, value: number) => void;

/** The row display is throttled: up to this many rows can be missing between two reports. */
const MAX_SKIPPED_ROWS = 4;

export function startPadLaneRecorder(write: Write): { lift(): void; stop(): void } {
  /** The take in progress; `first` is the row of the down in this pattern, -1 when it began in an earlier one. */
  let take: { patternId: string; length: number; channel: number; first: number; row: number } | null = null;

  const lift = (): void => {
    if (!take) return;
    const { patternId, length, channel, first, row } = take;
    take = null;
    // A tap within one row still lasts that row.
    const up = row > first ? row : row + 1;
    if (up < length) write(patternId, channel, PAD_ON_LANE, up, 0);
  };

  const step = (): void => {
    const pad = useXyPadStore.getState();
    const { isPlaying, currentRow: row } = useTransportStore.getState();
    const { patterns, currentPatternIndex } = useTrackerStore.getState();
    const pattern = patterns[currentPatternIndex];
    const channel = padLaneChannel(pad.target);
    if (!isPlaying || !pattern || !pad.touch || !padHandDown(pad) || channel === null || channel >= pattern.channels.length) {
      lift();
      return;
    }
    let from = row;
    if (take && take.patternId === pattern.id && row >= take.row) {
      if (row - take.row <= MAX_SKIPPED_ROWS) from = Math.min(row, take.row + 1);
    } else if (take) {
      // Stop sets the row back to the one on screen: that is no loop.
      const back = take.patternId === pattern.id ? take.row - row : Infinity;
      if (back <= MAX_SKIPPED_ROWS && pattern.length > 2 * MAX_SKIPPED_ROWS) return;
      if (row <= MAX_SKIPPED_ROWS) from = 0;
    }
    const first = !take ? row : take.patternId === pattern.id && row >= take.row ? take.first : -1;
    const auto = useAutomationStore.getState();
    const on = auto.curves.find((c) => c.patternId === pattern.id && c.channelIndex === channel && c.parameter === PAD_ON_LANE);
    // A lane holds its first point backwards to the pattern start: the pad is up there.
    if (from > 0 && !on?.points.some((p) => p.row < from)) write(pattern.id, channel, PAD_ON_LANE, 0, 0);
    for (let r = from; r <= row; r++) {
      write(pattern.id, channel, PAD_ON_LANE, r, 1);
      write(pattern.id, channel, PAD_X_LANE, r, pad.touch.x);
      write(pattern.id, channel, PAD_Y_LANE, r, pad.touch.y);
    }
    take = { patternId: pattern.id, length: pattern.length, channel, first, row };
    if (auto.padSetup?.slots !== pad.slots || auto.padSetup.space !== pad.space) auto.setPadSetup({ slots: pad.slots, space: pad.space });
  };

  const unsubPad = useXyPadStore.subscribe((s, p) => { if (s.touch !== p.touch) step(); });
  const unsubRow = useTransportStore.subscribe((s, p) => { if (s.currentRow !== p.currentRow || s.isPlaying !== p.isPlaying) step(); });
  return { lift, stop: () => { unsubPad(); unsubRow(); } };
}
