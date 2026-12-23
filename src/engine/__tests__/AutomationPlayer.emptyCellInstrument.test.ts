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

  it('keeps moving the instrument of the held note when the channel has none of its own', () => {
    const player = new AutomationPlayer();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const apply = vi.spyOn(player as any, 'applyParameter').mockImplementation(() => {});
    const lane = (patternId: string) => ({ 0: { 'wobblebass.filter.drive': {
      id: patternId, patternId, channelIndex: 0, parameter: 'wobblebass.filter.drive', mode: 'curve', interpolation: 'linear',
      points: [{ row: 0, value: 0 }, { row: 3, value: 1 }], enabled: true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any } });
    player.setAutomationData({ p0: lane('p0'), p1: lane('p1') });
    const cell = (instrument: number) => ({ note: 0, instrument, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
    const pattern = (id: string, first: number) => ({
      id, name: id, length: 4, channels: [{ id: 'ch0', name: 'Bass', instrumentId: null, rows: [cell(first), cell(0), cell(0), cell(0)] }],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    player.setPattern(pattern('p0', 2));
    for (let row = 0; row < 4; row++) player.processPatternRow(row);
    player.setPattern(pattern('p1', 0)); // the note is held into the next pattern
    player.processPatternRow(1);
    expect(apply.mock.calls.map((c) => c[0])).toEqual([2, 2, 2, 2, 2]);
    apply.mockClear();
    player.releaseLanes(); // stop: nothing sounds any more
    player.processPatternRow(1);
    expect(apply).toHaveBeenCalledWith(0, 'wobblebass.filter.drive', expect.any(Number), 0, false);
  });
});
