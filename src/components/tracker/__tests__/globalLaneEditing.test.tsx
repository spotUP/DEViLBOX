/**
 * Editing a lane in the pattern: started from its name in the channel header, written on the
 * channel's own width - the value scale the grid renderer draws the lane on - for a channel
 * and for the song lane (channel -1) alike.
 *
 * History: MasterDubLane was a 48 px column drawn on top of the GLOBAL lane ("the Mas menu draws
 * in the wrong location / it looks broken when i click it", 2026-09-28); then a 56 px strip per
 * channel. Both are gone: lanes are drawn behind the notes (plan 2026-12-22-automation-lanes-look).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, cleanup, act } from '@testing-library/react';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { useAutomationStore } from '@stores';
import { LANE_INSET } from '@engine/renderer/laneRects';
import { LaneEditLayer, laneAtPointer } from '../LaneEditLayer';
import { ChannelLaneReadout } from '../ChannelLaneReadout';

const ROW_H = 10;
const WIDTH = 109; // value span = 109 - 2 * 4 - 1 = 100 px
const LEFT = 40;

beforeEach(() => {
  useAutomationStore.setState({ curves: [], channelLanes: new Map(), editingLane: null } as never);
});
afterEach(cleanup);

function seed(channelIndex: number, parameter: string, points: [number, number][]) {
  const id = useAutomationStore.getState().addCurve('p1', channelIndex, parameter);
  for (const [row, value] of points) useAutomationStore.getState().addPoint(id, row, value);
  return id;
}

function mountLayer(channelIndex: number, parameter: string) {
  const view = render(
    <LaneEditLayer patternId="p1" patternLength={16} rowHeight={ROW_H} channelIndex={channelIndex} parameter={parameter} left={LEFT} width={WIDTH} />,
  );
  const layer = view.container.querySelector('[data-lane-edit]') as HTMLDivElement;
  layer.getBoundingClientRect = () => ({ left: LEFT, top: 100, right: LEFT + WIDTH, bottom: 260, width: WIDTH, height: 160, x: LEFT, y: 100, toJSON: () => ({}) });
  return { ...view, layer };
}

describe('the edited lane', () => {
  for (const channelIndex of [-1, 2]) {
    it(`writes a point where it is pressed, on the renderer's value scale (channel ${channelIndex})`, () => {
      const id = seed(channelIndex, 'dub.echoIntensity', [[0, 1]]);
      const { layer } = mountLayer(channelIndex, 'dub.echoIntensity');
      // Row 5, a quarter across the value span.
      fireEvent.pointerDown(layer, { button: 0, clientX: LEFT + LANE_INSET + 25, clientY: 100 + 5 * ROW_H + 2 });
      const p = useAutomationStore.getState().curves.find((c) => c.id === id)!.points.find((pt) => pt.row === 5);
      expect(p?.value).toBeCloseTo(0.25, 5);
    });
  }

  it('puts a handle on each point: its value across the channel, its row at the cell middle', () => {
    seed(0, 'tb303.cutoff', [[0, 0], [4, 0.5]]);
    const { layer } = mountLayer(0, 'tb303.cutoff');
    const handles = [...layer.querySelectorAll('[data-lane-handle]')] as HTMLDivElement[];
    expect(handles).toHaveLength(2);
    expect(parseFloat(handles[1].style.left) + 2).toBeCloseTo(LANE_INSET + 50, 5);
    expect(parseFloat(handles[1].style.top) + 2.5).toBeCloseTo(4.5 * ROW_H, 5);
  });

  it('ends on Escape, and when its curve is removed', () => {
    const id = seed(0, 'tb303.cutoff', [[0, 0], [4, 0.5]]);
    const edit = () => act(() => useAutomationStore.getState().setEditingLane({ channelIndex: 0, parameter: 'tb303.cutoff' }));
    edit();
    mountLayer(0, 'tb303.cutoff');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(useAutomationStore.getState().editingLane).toBeNull();
    edit();
    act(() => useAutomationStore.getState().removeCurve(id));
    expect(useAutomationStore.getState().editingLane).toBeNull();
  });
});

describe('the pointer over a lane', () => {
  it('names the lane whose line is under it, held or moving, never one held at rest', () => {
    seed(0, 'tb303.cutoff', [[0, 0.2], [15, 0.2001]]);
    seed(0, 'mixer.filterPosition', [[0, 0.8], [15, 0.8]]);
    seed(0, 'mixer.volume', [[0, 1], [15, 1]]); // held at rest: not drawn, so nothing to point at
    seed(0, 'tb303.resonance', [[0, 0.5], [15, 0.6]]);
    expect(laneAtPointer('p1', 16, 0, 0, LANE_INSET + 50, WIDTH)?.parameter).toBe('tb303.resonance');
    expect(laneAtPointer('p1', 16, 0, 0, LANE_INSET + 80, WIDTH)?.parameter).toBe('mixer.filterPosition');
    expect(laneAtPointer('p1', 16, 0, 0, LANE_INSET + 100, WIDTH)).toBeNull();
    expect(laneAtPointer('p1', 16, 0, 0, LANE_INSET + 35, WIDTH)).toBeNull();
  });
});

describe('the lanes in the channel header', () => {
  it('shows a held lane by name and value, and a click on the name starts and ends editing it', () => {
    seed(1, 'tb303.decay', [[0, 0.43], [15, 0.43]]);
    const { container } = render(<ChannelLaneReadout channelIndex={1} patternId="p1" patternLength={16} />);
    const name = container.querySelector('[data-lane-readout] button') as HTMLButtonElement;
    expect(name.textContent).toMatch(/43$/);
    fireEvent.click(name);
    expect(useAutomationStore.getState().editingLane).toEqual({ channelIndex: 1, parameter: 'tb303.decay' });
    fireEvent.click(container.querySelector('[data-lane-readout] button') as HTMLButtonElement);
    expect(useAutomationStore.getState().editingLane).toBeNull();
  });

  it('shows nothing for a channel without lanes', () => {
    const { container } = render(<ChannelLaneReadout channelIndex={3} patternId="p1" patternLength={16} />);
    expect(container.querySelector('[data-lane-readout]')).toBeNull();
  });
});

describe('the lane DOM that is gone', () => {
  it('leaves one global column header and no lane strip', () => {
    const root = resolve(__dirname, '..');
    for (const gone of ['MasterDubLane', 'AutomationLanes', 'GlobalLaneCurves', 'LaneCurvePaths', 'AutomationLane', 'GlobalAutomationLane', 'AutomationColumns', 'AutomationColumn']) {
      expect(existsSync(resolve(root, `${gone}.tsx`))).toBe(false);
    }
    const canvas = readFileSync(resolve(root, 'PatternEditorCanvas.tsx'), 'utf8');
    expect(canvas).not.toMatch(/MasterDubLane|masterDubLane|laneReserveWidth|AUTOMATION_LANE_WIDTH/);
    // One header component for both header rows, holding the channels' picker for -1.
    expect(canvas.match(/<GlobalLaneHeader /g)?.length).toBe(2);
    const header = readFileSync(resolve(root, 'GlobalLaneHeader.tsx'), 'utf8');
    expect(header).toMatch(/<AutomationParameterPicker inline channelIndex=\{-1\}/);
    expect(header).toMatch(/<ChannelLaneReadout\s+channelIndex=\{-1\}/);
  });
});
