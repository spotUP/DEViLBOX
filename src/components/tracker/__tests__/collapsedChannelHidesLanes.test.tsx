import { describe, it, expect, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import { AutomationLanes } from '../AutomationLanes';
import { useAutomationStore } from '@stores/useAutomationStore';
import { AUTOMATION_LANE_WIDTH, laneReserveWidth } from '@hooks/views/automationLaneReserve';
import type { AutomationCurve } from '@typedefs/automation';

const curve = (id: string, patternId: string): AutomationCurve => ({
  id, patternId, channelIndex: 0, parameter: 'cutoff',
  mode: 'curve', interpolation: 'linear', enabled: true,
  points: [{ row: 0, value: 0.2 }, { row: 7, value: 0.8 }],
} as AutomationCurve);

const renderLanes = (collapsed: boolean) => render(
  <AutomationLanes
    patternId="cur" patternLength={16} rowHeight={16} channelCount={1}
    channelOffsets={[40]} channelWidths={[300]} rowNumWidth={40}
    prevPatternId="prev" prevPatternLength={16}
    collapsedChannels={[collapsed]}
  />,
);

describe('collapsed channel hides its automation lanes', () => {
  beforeEach(() => {
    useAutomationStore.setState({
      curves: [curve('cur', 'cur'), curve('ghost', 'prev')],
      channelLanes: new Map([[0, { activeParameter: 'cutoff', activeParameters: ['cutoff'] }]]) as never,
    });
  });

  it('reserves lane width only for expanded channels with lanes shown', () => {
    expect(laneReserveWidth(true, false)).toBe(AUTOMATION_LANE_WIDTH);
    expect(laneReserveWidth(true, true)).toBe(0);
    expect(laneReserveWidth(false, false)).toBe(0);
  });

  it('draws current and ghost curves on an expanded channel', () => {
    const { container } = renderLanes(false);
    expect(container.querySelectorAll('[title^="CH 01"]').length).toBeGreaterThan(1);
  });

  it('draws no current or ghost curve on a collapsed channel', () => {
    const { container } = renderLanes(true);
    expect(container.querySelectorAll('[title^="CH 01"]').length).toBe(0);
  });
});
