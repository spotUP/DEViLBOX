import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEditorStore } from '@stores/useEditorStore';
import { MobilePatternInput } from '../MobilePatternInput';
import { MobileTransportBar } from '../MobileTransportBar';

/**
 * Owner decision 2026-12-25 (tracker-a): the phone tracker has an input dock under the grid with
 * Notes, Values and Edit. Before, a piano was fixed over the page: it covered the fullscreen button
 * and the Dub Deck header, its black keys covered the white ones, and the bar above the grid had
 * 24 to 32 px targets.
 */
vi.mock('tone', async (original) => ({ ...(await original<object>()), start: vi.fn(async () => {}) }));

const source = (path: string) => readFileSync(resolve(__dirname, '../../../..', path), 'utf8');
const noop = () => {};
const dock = (onNoteInput: (note: number) => void = noop, onHexInput: (value: number) => void = noop, side = false) =>
  render(<MobilePatternInput onNoteInput={onNoteInput} onHexInput={onHexInput} onDelete={noop} onCopy={noop} onCut={noop} onPaste={noop} side={side} />);
const everyButtonIsATouchTarget = () => {
  for (const button of screen.getAllByRole('button')) expect(button.className, button.getAttribute('aria-label') ?? button.textContent ?? '').toMatch(/min-h-\[44px\]|h-11/);
};

afterEach(cleanup);

it('the dock lies in the page flow, so it cannot cover the grid or the controls under it', () => {
  const { container } = dock();
  const root = container.firstElementChild as HTMLElement;
  expect(root.dataset.inputDock).toBe('bottom');
  expect(root.className).not.toMatch(/\bfixed\b|mobile-pattern-input/);
});

it('held sideways the dock is a column at the right, and the tracker keeps that width free', () => {
  const { container } = dock(noop, noop, true);
  expect((container.firstElementChild as HTMLElement).dataset.inputDock).toBe('side');
  expect((container.firstElementChild as HTMLElement).className).toContain('w-[330px]');
  expect(source('components/tracker/TrackerView.tsx')).toContain("inputDockAtSide ? 'relative pr-[330px]' : ''");
});

it('Notes has twelve keys that enter the note of the current octave', () => {
  useEditorStore.setState({ currentOctave: 4 });
  const entered: number[] = [];
  dock((note) => entered.push(note));
  fireEvent.click(screen.getByRole('button', { name: 'C4' }));
  fireEvent.click(screen.getByRole('button', { name: 'B4' }));
  expect(entered).toEqual([49, 60]);
  expect(screen.getAllByRole('button', { name: /^[A-G]#?4$/ })).toHaveLength(12);
  everyButtonIsATouchTarget();
});

it('Values has the sixteen hex keys and Edit has the row and clipboard keys', () => {
  const entered: number[] = [];
  dock(noop, (value) => entered.push(value));
  fireEvent.click(screen.getByRole('tab', { name: 'Values' }));
  fireEvent.click(screen.getByRole('button', { name: 'Hex F' }));
  expect(entered).toEqual([15]);
  expect(screen.getAllByRole('button', { name: /^Hex [0-9A-F]$/ })).toHaveLength(16);
  everyButtonIsATouchTarget();
  fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
  for (const name of ['Copy', 'Cut', 'Paste', 'Insert row', 'Delete row', 'Transpose up', 'Transpose down', 'Undo', 'Clear cell']) {
    expect(screen.getByRole('button', { name })).toBeTruthy();
  }
  everyButtonIsATouchTarget();
});

it('every button of the bar above the grid is a 44 px target with a name in full words', () => {
  render(<MobileTransportBar />);
  for (const name of ['Record', 'Play Song', 'BPM down', 'BPM up', 'Pattern down', 'Pattern up']) {
    expect(screen.getByRole('button', { name }).className).toMatch(/h-11/);
  }
  expect(screen.queryByText('PAT')).toBeNull();
});

it('the channel is stepped in one place, the grid header, with 44 px targets there', () => {
  expect(screen.queryByRole('button', { name: 'Next channel' })).toBeNull();
  const canvas = source('components/tracker/PatternEditorCanvas.tsx');
  expect(canvas).toMatch(/aria-label="Next channel"\s+className=\{`min-w-\[44px\] min-h-\[44px\]/);
  // A phone held sideways and a tablet are touch screens: they get the touch header, not the desktop one at 20 px.
  expect(canvas).toContain('const isMobile = isNarrow || isCoarsePointer;');
});

it('the panel buttons are 44 px and the open one is a solid fill, not a bright outline over a see-through fill', () => {
  const bar = source('components/layout/responsive/MobilePanelBar.tsx');
  expect(bar).toContain('min-h-[44px]');
  expect(bar).not.toMatch(/bg-accent-primary\/20[^'"`]*border-accent-primary/);
});
