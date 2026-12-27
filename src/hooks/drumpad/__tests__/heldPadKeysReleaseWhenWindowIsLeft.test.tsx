/** A drum pad held with a key hung when the key came up in another window or tab. A latched pad stays on. */
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sounding = vi.hoisted(() => new Set<string>());
vi.mock('@/engine/drumpad/DjFxActions', async (original) => ({
  ...(await original<object>()),
  fireDjFx: (id: string) => { sounding.add(id); return true; },
  releaseDjFx: (id: string) => { sounding.delete(id); },
}));
vi.mock('@/engine/dj/DJQuantizedFX', async (original) => ({ ...(await original<object>()), getQuantizeMode: () => 'off' }));
vi.mock('@/engine/drumpad/DrumPadEngine', () => ({
  DrumPadEngine: class { constructor() { return new Proxy(this, { get: () => () => undefined }); } },
}));
vi.mock('@/engine/drumpad/NoteRepeatEngine', () => ({
  NoteRepeatEngine: class { constructor() { return new Proxy(this, { get: () => () => undefined }); } },
}));
vi.mock('@/audio/AudioContextSingleton', () => ({ getAudioContext: () => ({ state: 'running', destination: {} }) }));
vi.mock('@/components/dub/DubBusPanel', () => ({ DubBusPanel: () => null }));

import { PadGrid } from '@/components/drumpad/PadGrid';
import { destroyKeyboardRouter, initKeyboardRouter } from '@/engine/keyboard/KeyboardRouter';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { useUIStore } from '@/stores/useUIStore';
import { createEmptyProgram, type DrumPad } from '@/types/drumpad';
import { useDrumPadKeyboard } from '../useDrumPadKeyboard';

const View = () => { useDrumPadKeyboard(); return <PadGrid onPadSelect={() => {}} selectedPadId={null} />; };
const show = (playMode: DrumPad['playMode']) => {
  const program = createEmptyProgram('one', 'one');
  program.pads[0] = { ...program.pads[0], djFxAction: 'fx_stutter_8' as DrumPad['djFxAction'], playMode };
  useDrumPadStore.setState({ programs: new Map([['one', program]]), currentProgramId: 'one', currentBank: 'A', controllerPadCount: 16, noteRepeatEnabled: false });
  render(<View />);
};
const leave: [string, () => void][] = [
  ['the window loses focus', () => act(() => { window.dispatchEvent(new Event('blur')); })],
  ['the tab is hidden', () => act(() => { document.dispatchEvent(new Event('visibilitychange')); })],
];

beforeEach(() => {
  sounding.clear();
  useUIStore.setState({ activeView: 'drumpad', modalOpen: null, openModalCount: 0 });
  initKeyboardRouter();
});
afterEach(() => { cleanup(); destroyKeyboardRouter(); });

// Q presses pad 1; Enter presses the focused pad, which is pad 1 at the start.
describe.each([['q'], ['Enter']])('a pad held with %s', (key) => {
  it('sounds until the key comes up', () => {
    show('sustain');
    fireEvent.keyDown(document.body, { key });
    expect(sounding.size).toBe(1);
    fireEvent.keyUp(document.body, { key });
    expect(sounding.size).toBe(0);
  });

  it.each(leave)('ends when %s', (_name, go) => {
    show('sustain');
    fireEvent.keyDown(document.body, { key });
    expect(sounding.size).toBe(1);
    go();
    expect(sounding.size).toBe(0);
  });

  it.each(leave)('stays on when latched and %s, and the next press ends it', (_name, go) => {
    show('toggle');
    fireEvent.keyDown(document.body, { key });
    go();
    expect(sounding.size).toBe(1);
    fireEvent.keyDown(document.body, { key });
    expect(sounding.size).toBe(0);
  });
});

it('ends the pad Enter pressed, also when the arrows moved the focus before the key came up', () => {
  show('sustain');
  fireEvent.keyDown(document.body, { key: 'Enter' });
  fireEvent.keyDown(document.body, { key: 'ArrowRight' });
  fireEvent.keyUp(document.body, { key: 'Enter' });
  expect(sounding.size).toBe(0);
});

it.each([['A', 'q', 1], ['A', 'i', 16], ['B', 'q', 17], ['B', 'i', 32], ['H', 'q', 113]] as const)('in bank %s the %s key plays pad %i, which the grid shows', (bank, key, padId) => {
  show('sustain');
  act(() => {
    const program = useDrumPadStore.getState().programs.get('one')!;
    const pads = program.pads.map((pad) => ({ ...pad, djFxAction: (pad.id === padId ? 'fx_stutter_8' : undefined) as DrumPad['djFxAction'], playMode: 'sustain' as const }));
    useDrumPadStore.setState({ programs: new Map([['one', { ...program, pads }]]), currentBank: bank });
  });
  fireEvent.keyDown(document.body, { key });
  expect(sounding.size).toBe(1);
  fireEvent.keyUp(document.body, { key });
  expect(sounding.size).toBe(0);
});
