/** The Pads page on a phone held upright (owner 2026-12-29, "A: eight big pads, knobs below"). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const stopAll = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/drumpad/useMIDIPadRouting', async (original) => ({
  ...(await original<object>()), getDrumPadEngine: () => ({ stopAll }),
}));
vi.mock('../../dub/DubBusPanel', () => ({ DubBusPanel: () => <div>dub bus controls</div> }));

import { useAudioStore } from '@/stores/useAudioStore';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { useMIDIStore } from '@/stores/useMIDIStore';
import { useMobilePanelStore } from '@/stores/useMobilePanelStore';
import { useUIStore } from '@/stores/useUIStore';
import { KnobStrip } from '../../layout/KnobRow';
import { SidewaysPadsBar } from '../SidewaysPadsBar';

const noop = () => {};
const source = (path: string) => readFileSync(resolve(__dirname, '../../..', path), 'utf8');
const bar = (more = {}) => render(<SidewaysPadsBar upright volume={0.25} onVolume={noop} formatVolume={String} onKillEffects={noop}
  onLoadPreset={noop} editing={false} onEditing={noop} {...more} />);
const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const knobs = (labels: string[]) => useMIDIStore.setState({ nksActiveSynthType: 'Sampler', nksKnobTotalPages: 1, nksKnobPage: 0,
  nksKnobAssignments: labels.map((label, i) => ({ cc: 70 + i, param: `sampler.p${i}`, label })) } as never);

beforeEach(() => { stopAll.mockClear(); useDrumPadStore.getState().setBank('A'); useUIStore.setState({ activeView: 'drumpad' }); useAudioStore.setState({ masterEffects: [] }); });
afterEach(() => { cleanup(); useMobilePanelStore.setState({ panels: [], openPanelId: null }); });

describe('the row above the pads', () => {
  it('is the program, Bank A, Bank B, Stop and the rest behind one button, each 44 px high', () => {
    const { container } = bar();
    const row = container.querySelector('[data-upright-pads-bar]') as HTMLElement;
    expect(row.firstElementChild?.getAttribute('title') ?? row.firstElementChild?.textContent).toBeTruthy();
    expect(within(row).getAllByRole('button').map((b) => b.getAttribute('aria-label')).filter(Boolean)).toEqual(['Bank A', 'Bank B', 'Stop all', 'More']);
    expect(screen.getByRole('button', { name: 'Bank A' }).textContent).toBe('Bank A');
    tap('Bank B');
    expect(useDrumPadStore.getState().currentBank).toBe('B');
    tap('Stop all');
    expect(stopAll).toHaveBeenCalledTimes(1);
    for (const b of within(row).getAllByRole('button')) expect(b.className).toMatch(/\bh-11\b/);
  });

  it('keeps what the old rows and the status line had: Perform, the name of the program, the loudness meter', () => {
    const onPerform = vi.fn(), loudness = vi.fn();
    useMobilePanelStore.getState().registerPanel({ id: 'loudness', title: 'Loudness meter', order: 90, onPress: loudness });
    bar({ onPerform });
    tap('More');
    for (const name of ['Edit pads', 'Dub Bus', 'Learn pads', 'Export', 'Import', 'Kill effects']) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.getByText('Load a preset')).toBeTruthy();
    tap('Perform');
    expect(onPerform).toHaveBeenCalledTimes(1);
    tap('More'); tap('Loudness meter');
    expect(loudness).toHaveBeenCalledTimes(1);

    tap('More');
    const id = useDrumPadStore.getState().currentProgramId, before = useDrumPadStore.getState().programs.get(id)!.name;
    const field = screen.getByLabelText('Program name');
    fireEvent.change(field, { target: { value: 'Night kit' } });
    fireEvent.blur(field);
    expect(useDrumPadStore.getState().programs.get(id)!.name).toBe('Night kit');
    useDrumPadStore.getState().renameProgram(id, before);
  });

  it('shows what is going on in a row of its own, so the first row stays whole', () => {
    const onEditing = vi.fn();
    bar({ editing: true, onEditing });
    tap('Done editing');
    expect(onEditing).toHaveBeenCalledWith(false);
  });
});

describe('the knobs under the pads', () => {
  it('are four at a time: the other four of the bank are one press away', () => {
    knobs(['Attack', 'Decay', 'Sustain', 'Release', 'Cutoff', 'Resonance', 'Drive', 'Level']);
    const { container } = render(<KnobStrip />);
    const names = () => Array.from(container.querySelectorAll('.knob-label')).map((l) => l.textContent);
    expect(names()).toEqual(['Attack', 'Decay', 'Sustain', 'Release']);
    tap('Next knobs');
    expect(names()).toEqual(['Cutoff', 'Resonance', 'Drive', 'Level']);
    tap('Previous knobs');
    expect(names()).toEqual(['Attack', 'Decay', 'Sustain', 'Release']);
    for (const b of screen.getAllByRole('button')) expect(b.className).toMatch(/\bh-11\b/);
  });

  it('take no room when there is nothing to turn', () => {
    knobs(['Attack']);
    const { container, unmount } = render(<KnobStrip />);
    expect(container.textContent).toContain('Attack');
    unmount();
    useMIDIStore.setState({ nksKnobAssignments: [], nksActiveSynthType: null } as never);
    expect(render(<KnobStrip />).container.innerHTML).toBe('');
  });
});

describe('the view', () => {
  const view = source('components/drumpad/DrumPadManager.tsx');
  it('held upright is the row, the pads alone and the knob strip; Perform keeps its own screen', () => {
    expect(view).toMatch(/const upright = isPhone && width <= height && !performanceMode && !onClose;/);
    expect(view).toMatch(/data-upright-pads[\s\S]{0,200}<PadGrid sideways[\s\S]{0,200}<KnobStrip \/>/);
  });
  it('has no status line under it, and no second knob bank', () => {
    const status = source('components/layout/StatusBar.tsx');
    expect(status).toMatch(/PHONE_VIEWS_WITHOUT_LINE: readonly string\[\] = \[[^\]]*'drumpad'/);
    expect(status).toContain("!(upright && activeView === 'drumpad')");
  });
});
