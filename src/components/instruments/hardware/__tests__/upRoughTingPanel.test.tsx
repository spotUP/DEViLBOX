/** The front on a stored instrument: every control reaches the store, by hand and by MIDI, and a pad plays its note. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const engine = vi.hoisted(() => ({ attack: vi.fn(), release: vi.fn() }));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({
    ensureInstrumentReady: async () => {}, triggerNoteAttack: engine.attack, triggerNoteRelease: engine.release,
    getInstrument: () => undefined, instruments: new Map(), invalidateInstrument: () => {},
  }),
}));

import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useUpRoughTingStore } from '@stores/useUpRoughTingStore';
import { UP_ROUGH_TING_PARAMS } from '@engine/upRoughTing/upRoughTingParams';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig } from '@typedefs/instrument';
import { UpRoughTingPanel } from '../up-rough-ting/UpRoughTingPanel';

const ID = 1;
const SOUND = { number: 1, name: 'one', rate: 22050, channels: 1 as const, pcm: btoa('\0'.repeat(300)) };
const stored = () => useInstrumentStore.getState().instruments.find((i) => i.id === ID)!.upRoughTing!;
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const slider = (name: RegExp) => screen.getByRole('slider', { name });

beforeEach(() => {
  const instrument = { id: ID, name: 'Ting', type: 'synth', synthType: 'UpRoughTing', effects: [], volume: 0, pan: 0, upRoughTing: { pad: { 0: { sound: 1 } }, sounds: [SOUND] } };
  useInstrumentStore.setState({ instruments: [instrument as unknown as InstrumentConfig], currentInstrumentId: ID });
  useUpRoughTingStore.setState({ pads: {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Up Rough Ting panel', () => {
  it('turns all 54 pad, group and master controls from the front', () => {
    render(<UpRoughTingPanel instrumentId={ID} />);
    const turned = new Set<string>();
    const move = (name: RegExp): void => {
      const before = stored();
      for (const key of ['ArrowUp', 'ArrowDown', 'Home', 'End']) {
        fireEvent.keyDown(slider(name), { key });
        const now = stored();
        for (const block of ['pad', 'group', 'master'] as const) for (const { key: k } of UP_ROUGH_TING_PARAMS[block]) {
          if (now[block]?.[0]?.[k] !== before[block]?.[0]?.[k]) turned.add(`${block}.${k}`);
        }
      }
    };
    const pages = (mode: string, count: number): void => {
      press(mode);
      for (let i = 0; i < count; i++) { move(/^Knob X/); move(/^Knob Y/); press('Plus'); }
    };
    move(/Volume/);
    pages('Edit', 6); pages('Chop', 1); pages('Tempo', 1); pages('Output', 4); pages('Effect', 8);
    press('Sound'); move(/^Knob X/); move(/^Knob Y/);
    if (stored().master?.[0]?.effect) turned.add('master.effect');
    for (const pad of ['7', '8', '9', '4', '5', '6', '1', '2', '3', 'Dot', '0', 'Enter']) {
      press('Fader');
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Pad ${pad}: fader moves`) }));
      move(/^Fader/);
    }
    if (stored().group?.[0]?.faderTarget) turned.add('group.faderTarget');
    press('Minus');
    if (stored().pad?.[0]?.sound === 0) turned.add('pad.sound');
    const all = (['pad', 'group', 'master'] as const).flatMap((b) => UP_ROUGH_TING_PARAMS[b].map((p) => `${b}.${p.key}`));
    expect(all.filter((k) => !turned.has(k))).toEqual([]);
    expect(all).toHaveLength(54);
  });

  it('a pad plays its own note in the chosen group and lets it go', async () => {
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Group Bass');
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Pad Dot' }));
    // Bass starts at note 48, and the dot is the lowest pad
    await waitFor(() => expect(engine.attack).toHaveBeenCalledWith(ID, 'C3', expect.anything(), 0.8, expect.anything()));
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Pad Dot' }));
    expect(engine.release).toHaveBeenCalledWith(ID, 'C3', expect.anything(), expect.anything());
    expect(useUpRoughTingStore.getState().pads[ID]).toBe(12);
  });

  it('a MIDI knob turns the chosen pad, its group and the master', async () => {
    useUpRoughTingStore.getState().choosePad(ID, 14);
    routeParameterToEngine('upRoughTing.pad.attack', 1, ID);
    routeParameterToEngine('upRoughTing.group.level', 0, ID);
    routeParameterToEngine('upRoughTing.master.volume', 0, ID);
    await waitFor(() => {
      expect(stored().pad?.[14]?.attack).toBe(255);
      expect(stored().group?.[1]?.level).toBe(0);
      expect(stored().master?.[0]?.volume).toBe(0);
    });
    expect(stored().sounds).toHaveLength(1);
  });
});
