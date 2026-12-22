/**
 * A lane on a channel reaches the channel's own instrument on rows with no note. Empty cells carry instrument 0;
 * read as an instrument id, the lane found no synth, so a DUB-1 song's fm1dub.<param> lanes moved only on note rows.
 */
import { describe, it, expect, vi } from 'vitest';
import { AutomationPlayer } from '../AutomationPlayer';

describe('AutomationPlayer: lanes on rows without a note', () => {
  it('applies the curve to the channel instrument when the cell has none', () => {
    const player = new AutomationPlayer();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const apply = vi.spyOn(player as any, 'applyParameter').mockImplementation(() => {});
    const points = [{ row: 0, value: 0.25 }, { row: 4, value: 0.75 }];
    player.setAutomationData({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      p0: { 0: { 'fm1dub.236': { id: 'c', patternId: 'p0', channelIndex: 0, parameter: 'fm1dub.236', mode: 'steps', interpolation: 'linear', points, enabled: true } as any } },
    });
    const cell = (instrument: number) => ({ note: 0, instrument, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
    player.setPattern({
      id: 'p0', name: 'Test', length: 8,
      channels: [{ id: 'ch0', name: 'Chord', instrumentId: 7, rows: [cell(7), cell(0), cell(0), cell(0), cell(0), cell(3), cell(0), cell(0)] }],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    player.processPatternRow(4);
    expect(apply).toHaveBeenCalledWith(7, 'fm1dub.236', expect.any(Number), 0, false);
    apply.mockClear();
    player.processPatternRow(5); // a cell's own instrument still wins
    expect(apply).toHaveBeenCalledWith(3, 'fm1dub.236', expect.any(Number), 0, false);
  });
});
