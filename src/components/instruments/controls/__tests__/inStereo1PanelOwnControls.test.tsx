/**
 * The InStereo! 1 panel is the InStereo! 2 panel. It showed knobs an InStereo! 1 file has no field for: they moved,
 * nothing was heard and nothing was saved.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_INSTEREO1, DEFAULT_INSTEREO2 } from '@/types/instrument/defaults';
import { InStereo2Controls } from '../InStereo2Controls';

vi.mock('@/components/tracker/PatternEditorCanvas', () => ({ PatternEditorCanvas: () => null }));
afterEach(cleanup);

/** Every text of the panel, tab by tab. */
function texts(inStereo1: boolean, egMode: number): string[] {
  const config = { ...(inStereo1 ? DEFAULT_INSTEREO1 : DEFAULT_INSTEREO2), egMode };
  const { container, unmount } = render(<InStereo2Controls config={config} onChange={() => {}} instrumentIndex={0} inStereo1={inStereo1} />);
  const all: string[] = [];
  for (const name of ['Synthesis', 'Envelope', 'Modulation', 'Arpeggio']) {
    const tab = screen.queryAllByText(new RegExp(`^${name}$`, 'i')).find((el) => el.closest('button'));
    if (!tab) continue;
    all.push(`tab ${name}`);
    fireEvent.click(tab.closest('button')!);
    const walk = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) all.push(walk.currentNode.textContent!.trim());
  }
  unmount();
  return all;
}

const FOREIGN: Array<[number, string[]]> = [
  [1, ['tab Arpeggio', 'Waveform 2', 'Repeat', 'Sus Point', 'Sus Speed', 'LFO (Pitch Modulation)', 'Stop/Rep', 'Speed Up', 'Speed Dn']],
  [2, ['tab Arpeggio', 'Waveform 2', 'Repeat', 'Sus Point', 'Sus Speed', 'LFO (Pitch Modulation)', 'Stop Rep']],
];
const OWN = ['tab Synthesis', 'tab Envelope', 'tab Modulation', 'Volume', 'Wave Len', 'Waveform 1', 'Length', 'Vibrato', 'Delay', 'Level', 'Portamento'];

it.each(FOREIGN)('envelope mode %i: InStereo! 1 shows its own controls only, InStereo! 2 all of them', (egMode, foreign) => {
  const [one, two] = [texts(true, egMode), texts(false, egMode)];
  expect(two).toEqual(expect.arrayContaining([...OWN, ...foreign]));
  expect(one).toEqual(expect.arrayContaining(OWN));
  expect(foreign.filter((label) => one.includes(label))).toEqual([]);
});
