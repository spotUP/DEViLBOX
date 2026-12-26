// The TR-909 had only a knob page (ledger PANEL-TR909, owner 2026-12-26). Its drawn panel must carry every control of
// the engine: each knob of the page (the rows of thoughts/shared/research/tr909-parameter-audit-2026-12-26.md) is a
// knob on the panel, a turn lands in instrument.tr909 (the block the engine reads on each hit), it has a MIDI route,
// and each of the eleven drums has a key that plays it.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent, act } from '@testing-library/react';

const played: Array<{ note: string; velocity: number }> = [];
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    ensureInstrumentReady: () => Promise.resolve(),
    triggerNoteAttack: (_id: number, note: string, _time: number, velocity: number) => { played.push({ note, velocity }); },
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

import { HardwareUIWrapper, hasHardwareUI } from '../HardwareUIWrapper';
import { TR909_SECTIONS, TR909_LEGENDS, TR909_TEMPO } from '../TR909Hardware';
import { useTransportStore } from '@stores/useTransportStore';
import { useFT2ToolbarActions } from '@stores/useFT2ToolbarActions';
import { TR909_LAYOUT } from '@/constants/synthLayouts/tr909';
import { TR909_KIT, resolveTR909Note } from '@engine/drumNoteMap';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { storedPathOfLane } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig } from '@typedefs/instrument';

const PAGE_KNOBS = TR909_LAYOUT.tabs!.flatMap((t) => t.sections).flatMap((s) => s.controls).flatMap((c) => (c.type === 'knob' ? [c] : []));
const PANEL_KNOBS = TR909_SECTIONS.flatMap((s) => s.knobs.map(([drum, param, , , print, name]) => ({
  key: `tr909.${drum}.${param}`, drum, param, label: name ?? `${s.title} ${print}`,
})));

// The store writes a knob move on the next animation frame.
const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
const stored = () => useInstrumentStore.getState().instruments[0];
const panel = () => render(<HardwareUIWrapper synthType="TR909" parameters={{}} onParamChange={() => undefined} instrumentId={1} />);

beforeEach(() => {
  played.length = 0;
  useInstrumentStore.setState({ instruments: [{ id: 1, name: '909', type: 'synth', synthType: 'TR909', volume: -12, pan: 0 } as unknown as InstrumentConfig] });
});
afterEach(cleanup);

describe('TR-909 drawn panel', () => {
  it('is one drawn front panel, offered beside the knob page', () => {
    const { container } = panel();
    expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
    expect(container.querySelector('svg[aria-label="TR-909 front panel"]')).toBeTruthy();
    // Realistic parts (realParts.tsx) are static paint: a filter would repaint on every knob move.
    expect(container.querySelector('svg[aria-label="TR-909 front panel"] #rp-knob-side')).toBeTruthy();
    expect(container.querySelector('filter, [filter]')).toBeNull();
    expect(hasHardwareUI('TR909')).toBe(true);
    expect(TR909_LAYOUT.hardwareEditsStore).toBe(true);
  });

  it('has a knob for every knob of the page, and no other', () => {
    expect(PAGE_KNOBS.length).toBe(27);
    expect(PANEL_KNOBS.map((k) => k.key).sort()).toEqual(PAGE_KNOBS.map((k) => k.key).sort());
    // Beside them the two knobs of the middle band: Tempo and Volume.
    expect(panel().getAllByRole('slider').length).toBe(29);
  });

  it.each(PANEL_KNOBS)('$label: a turn is stored at $key, where the engine reads it, and has a MIDI route', async ({ key, drum, param, label }) => {
    const knob = panel().getByRole('slider', { name: label });
    fireEvent.keyDown(knob, { key: 'End' });
    await frame();
    expect(stored().tr909?.[drum]?.[param]).toBe(100);
    fireEvent.keyDown(knob, { key: 'Home' });
    await frame();
    expect(stored().tr909?.[drum]?.[param]).toBe(0);
    expect(storedPathOfLane(key, stored())).toBe(key);
  });

  it('a knob opens on the default of the page and a second knob in the same frame keeps the first', async () => {
    const { getByRole } = panel();
    for (const { key, label } of PANEL_KNOBS) {
      const def = PAGE_KNOBS.find((k) => k.key === key)!;
      expect(Number(getByRole('slider', { name: label }).getAttribute('aria-valuenow')), key).toBe(def.defaultValue! / 100);
    }
    fireEvent.keyDown(getByRole('slider', { name: 'Bass Drum Tune' }), { key: 'End' });
    fireEvent.keyDown(getByRole('slider', { name: 'Bass Drum Decay' }), { key: 'Home' });
    fireEvent.keyDown(getByRole('slider', { name: 'Snare Drum Snappy' }), { key: 'Home' });
    await frame();
    expect(stored().tr909).toEqual({ kick: { tune: 100, decay: 0 }, snare: { snappy: 0 } });
  });

  it('sixteen keys, and every drum of the engine plays from one', async () => {
    const { getAllByRole } = panel();
    const keys = getAllByRole('button').filter((k) => k.getAttribute('aria-label')!.startsWith('Play '));
    expect(keys.length).toBe(16);
    for (const key of keys) fireEvent.pointerDown(key);
    await Promise.resolve();
    expect(played.length).toBe(16);
    const drums = played.map((p) => resolveTR909Note(p.note, 'kit', 'kick').drumType);
    expect(new Set(drums)).toEqual(new Set(TR909_KIT));
    expect(played.every((p) => resolveTR909Note(p.note, 'kit', 'kick').pitchMultiplier === 1)).toBe(true);
    expect(played.slice(0, 2)).toEqual([{ note: 'C4', velocity: 0.5 }, { note: 'C4', velocity: 1 }]);
  });

  // Owner 2026-12-26: "Draw it and wire it". The middle band drives the app's own transport, tempo and volume.
  describe('middle band', () => {
    /** A drag of the knob straight up by `up` px, a frame per step, as a hand does it. */
    const pull = async (knob: Element, up: number) => {
      fireEvent.pointerDown(knob, { pointerId: 1, clientX: 100, clientY: 300 });
      for (let i = 1; i <= 10; i++) { fireEvent.pointerMove(knob, { pointerId: 1, clientX: 100, clientY: 300 - (up * i) / 10 }); await frame(); }
      fireEvent.pointerUp(knob, { pointerId: 1 });
      await frame();
    };
    const now = (el: Element) => Number(el.getAttribute('aria-valuenow'));
    const lamp = (key: Element) => key.querySelector('[fill="#ff3b2f"]');

    it('Start plays the song through the app\'s Play Song, Stop / Continue stops it, and the lamp follows the transport', async () => {
      // The toolbar's Play Song toggles the transport; here its effect on the store stands in for it.
      const playSong = vi.fn(() => useTransportStore.setState({ isPlaying: !useTransportStore.getState().isPlaying }));
      useTransportStore.setState({ isPlaying: false });
      useFT2ToolbarActions.setState({ playSong });
      const { getByRole, findByRole } = panel();
      const start = getByRole('button', { name: 'Start' });
      expect(start.getAttribute('aria-pressed')).toBe('false');
      const dark = lamp(start)!.outerHTML;

      fireEvent.pointerDown(start);
      expect(playSong).toHaveBeenCalledTimes(1);
      expect(useTransportStore.getState().isPlaying).toBe(true);
      expect((await findByRole('button', { name: 'Start', pressed: true }))).toBeTruthy();
      expect(lamp(getByRole('button', { name: 'Start' }))!.outerHTML).not.toBe(dark);
      // Start while the song plays leaves it playing.
      fireEvent.pointerDown(getByRole('button', { name: 'Start' }));
      expect(playSong).toHaveBeenCalledTimes(1);

      fireEvent.pointerDown(getByRole('button', { name: 'Stop / Continue' }));
      expect(useTransportStore.getState().isPlaying).toBe(false);
      expect((await findByRole('button', { name: 'Start', pressed: false }))).toBeTruthy();
      // Continue.
      fireEvent.pointerDown(getByRole('button', { name: 'Stop / Continue' }));
      expect(useTransportStore.getState().isPlaying).toBe(true);
      useTransportStore.setState({ isPlaying: false });
      useFT2ToolbarActions.getState().unregister();
    });

    it('the display and the Tempo knob show the song tempo, and a pull on the knob sets it', async () => {
      useTransportStore.setState({ bpm: 125 });
      const { getByRole, findByRole } = panel();
      const knob = getByRole('slider', { name: 'Tempo' });
      expect(getByRole('img', { name: 'Tempo display 125 BPM' })).toBeTruthy();
      expect(now(knob)).toBeCloseTo((125 - TR909_TEMPO[0]) / (TR909_TEMPO[1] - TR909_TEMPO[0]), 5);
      await pull(knob, 40);
      const bpm = useTransportStore.getState().bpm;
      expect(bpm).toBeGreaterThan(125);
      expect(Number.isInteger(bpm)).toBe(true);
      expect(await findByRole('img', { name: `Tempo display ${bpm} BPM` })).toBeTruthy();
      // The song's tempo changed elsewhere: display and knob follow.
      act(() => useTransportStore.setState({ bpm: 90 }));
      expect(await findByRole('img', { name: 'Tempo display 90 BPM' })).toBeTruthy();
      expect(now(getByRole('slider', { name: 'Tempo' }))).toBeCloseTo((90 - TR909_TEMPO[0]) / (TR909_TEMPO[1] - TR909_TEMPO[0]), 5);
      useTransportStore.setState({ bpm: 125 });
    });

    it('Volume shows the instrument volume, a pull stores it, and it has the MIDI route of the volume', async () => {
      const { getByRole } = panel();
      const knob = getByRole('slider', { name: 'Volume' });
      expect(now(knob)).toBeCloseTo(0.8, 5);
      await pull(knob, -40);
      const volume = stored().volume;
      expect(volume).toBeLessThan(-12);
      expect(volume).toBeGreaterThanOrEqual(-60);
      expect(now(getByRole('slider', { name: 'Volume' }))).toBeCloseTo((volume + 60) / 60, 2);
      expect(storedPathOfLane('mixer.volume', stored())).toBe('volume');
    });

    it('what the engine has no counterpart for is print: no control carries its name', () => {
      const { container, queryByRole } = panel();
      for (const legend of TR909_LEGENDS) {
        expect(container.textContent, legend).toContain(legend);
        expect(queryByRole('button', { name: legend })).toBeNull();
        expect(queryByRole('slider', { name: legend })).toBeNull();
      }
      const [, , width, height] = container.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number);
      expect(width / height).toBeCloseTo(1.72, 2);
    });
  });
});
