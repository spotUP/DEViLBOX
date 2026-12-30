/**
 * Phone, 30 December 2026: in the Automation Editor "Saw" and "Sine" were 38 px wide and "Clear" 43, all 44 px high.
 * happy-dom has no layout, so the test holds the class that makes the width for every button of the editor.
 */
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { AutomationBarEditor } from '../AutomationCurve';
import type { AutomationCurve } from '@typedefs/automation';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

afterEach(cleanup);

const lane = { id: 'c', patternId: 'p', channelIndex: 0, parameter: 'channel.volume', mode: 'curve', interpolation: 'linear', enabled: true,
  points: [{ row: 0, value: 0.1 }, { row: 8, value: 0.8 }] } as unknown as AutomationCurve;

it('every button of the editor is at least 44 px wide for a finger', () => {
  render(<AutomationBarEditor curve={lane} parameter={lane.parameter} patternLength={32} onChange={() => {}} />);
  const frame = document.querySelector('[data-bar-editor-frame]') as HTMLElement;
  expect(frame.className.split(/\s+/)).toContain('[@media(pointer:coarse)]:[&_button]:min-w-[44px]');
  for (const name of ['Saw', 'Sine', 'Clear', 'Paint']) expect(frame.contains(screen.getByText(name)), name).toBe(true);
});

it('the header of the automation panel wraps, so Paste stays on a 390 px screen', () => {
  const panel = readFileSync(join(process.cwd(), 'src/components/automation/AutomationPanel.tsx'), 'utf-8');
  expect(/data-automation-header className="([^"]*)"/.exec(panel)?.[1].split(' ')).toContain('flex-wrap');
});

it('the buttons that add a song lane are 44 px wide for a finger', () => {
  const lanes = readFileSync(join(process.cwd(), 'src/components/automation/LaneList.tsx'), 'utf-8');
  const title = lanes.slice(lanes.indexOf('Song lanes: run over the whole song'), lanes.indexOf('Pattern lanes'));
  expect(title.match(/\[@media\(pointer:coarse\)\]:\[&_button\]:min-w-\[44px\]/g)).toHaveLength(2);
});
