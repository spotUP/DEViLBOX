// The Synare 3 had only a knob page (ledger PANEL-SPEAK-SYNARE, owner 2026-12-26). Its drawn panel must carry every
// row of thoughts/shared/research/synare-parameter-audit-2026-12-26.md: each knob and switch lands in
// instrument.synare (the block the engine reads), each knob has a MIDI route, the pad plays and the throw button sends.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';

const played: string[] = [];
const released: string[] = [];
const thrown: number[] = [];
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    ensureInstrumentReady: () => Promise.resolve(),
    triggerNoteAttack: (_id: number, note: string) => { played.push(note); },
    triggerNoteRelease: (_id: number, note: string) => { released.push(note); },
    throwInstrumentToEffect: (_id: number, _effect: string, wet: number) => { thrown.push(wet); },
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

import { HardwareUIWrapper, hasHardwareUI, hardwareUIIsDefault } from '../HardwareUIWrapper';
import { SYNARE_RING, SYNARE_SWITCHES } from '../SynareHardware';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { hasRoute } from '@/midi/performance/parameterRouter';
import { DEFAULT_SYNARE } from '@typedefs/instrument/defaults';
import type { InstrumentConfig, SynareConfig } from '@typedefs/instrument';

// The store writes a knob move on the next animation frame.
const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
const stored = () => ({ ...DEFAULT_SYNARE, ...useInstrumentStore.getState().instruments[0].synare }) as SynareConfig;
const panel = () => render(<HardwareUIWrapper synthType="Synare" parameters={{}} onParamChange={() => undefined} instrumentId={1} />);

beforeEach(() => {
  played.length = 0; released.length = 0; thrown.length = 0;
  useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Synare', type: 'synth', synthType: 'Synare', volume: -12, pan: 0 } as unknown as InstrumentConfig] });
});
afterEach(cleanup);

describe('Synare 3 drawn panel', () => {
  it('is drawn with the realistic parts: saucer, chromed pad rim, sixteen metal-capped knobs, static paint only', () => {
    const { container } = panel();
    expect(container.querySelector('svg[aria-label="Synare 3 front panel"] [data-saucer]')).toBeTruthy();
    expect(container.querySelectorAll('circle[fill="url(#rp-metal)"]').length).toBe(SYNARE_RING.length + 1);
    expect(container.querySelector('filter, [filter]')).toBeNull();
  });

  it('is one drawn front panel and the default view: it carries every control', () => {
    const { container, getAllByRole } = panel();
    expect(container.querySelector('svg[aria-label="Synare 3 front panel"]')).toBeTruthy();
    expect(hasHardwareUI('Synare')).toBe(true);
    expect(hardwareUIIsDefault('Synare')).toBe(true);
    expect(getAllByRole('slider').length).toBe(16);
  });

  it('covers every field of the engine config', () => {
    // Turn or press every control once: each field of SynareConfig must then differ from a second, opposite pass.
    const leaves = (c: SynareConfig) => Object.entries(c).flatMap(([s, o]) => Object.keys(o as object).map((f) => `${s}.${f}`));
    const all = [...SYNARE_RING, ...SYNARE_SWITCHES];
    const low = all.reduce<SynareConfig>((c, s) => ({ ...c, ...s.set(c, s.control.kind === 'knob' ? s.control.min : 0) }), DEFAULT_SYNARE);
    const high = all.reduce<SynareConfig>((c, s) => ({ ...c, ...s.set(c, s.control.kind === 'knob' ? s.control.max : 1) }), DEFAULT_SYNARE);
    const moved = leaves(DEFAULT_SYNARE).filter((leaf) => {
      const [s, f] = leaf.split('.') as [keyof SynareConfig, string];
      return (low[s] as unknown as Record<string, unknown>)[f] !== (high[s] as unknown as Record<string, unknown>)[f];
    });
    expect(moved.sort()).toEqual(leaves(DEFAULT_SYNARE).sort());
  });

  it.each(SYNARE_RING)('knob $control.name: a turn is stored where the engine reads it, and has a MIDI route', async (spot) => {
    const { control } = spot;
    if (control.kind !== 'knob') throw new Error('ring holds knobs only');
    const knob = panel().getByRole('slider', { name: control.name });
    fireEvent.keyDown(knob, { key: 'End' });
    await frame();
    expect(spot.get(stored())).toBeCloseTo(control.max, 5);
    fireEvent.keyDown(knob, { key: 'Home' });
    await frame();
    expect(spot.get(stored())).toBeCloseTo(control.min, 5);
    expect(hasRoute(`synare.${control.key}`), control.key).toBe(true);
  });

  it('Oscillator 2 at zero switches the second oscillator off', async () => {
    const knob = panel().getByRole('slider', { name: 'Oscillator 2 Mix' });
    fireEvent.keyDown(knob, { key: 'End' });
    await frame();
    expect(stored().oscillator2).toMatchObject({ enabled: true, mix: 1 });
    fireEvent.keyDown(knob, { key: 'Home' });
    await frame();
    expect(stored().oscillator2.enabled).toBe(false);
  });

  it.each(SYNARE_SWITCHES)('switch $control.name reaches the config', async (spot) => {
    const { control } = spot;
    const view = panel();
    if (control.kind === 'tablet') {
      const before = spot.get(stored());
      fireEvent.click(view.getByRole('button', { name: control.name }));
      await frame();
      expect(spot.get(stored())).toBe(1 - before);
    } else if (control.kind === 'select') {
      for (const [i, option] of [...control.options.entries()].reverse()) {
        fireEvent.click(view.getByRole('button', { name: `${control.name}: ${option}` }));
        await frame();
        expect(spot.get(stored())).toBe(i);
      }
    } else throw new Error('unexpected switch kind');
  });

  it('stores the switch values in the words the engine knows', async () => {
    const view = panel();
    fireEvent.click(view.getByRole('button', { name: 'Oscillator Wave: Pulse' }));
    await frame();
    fireEvent.click(view.getByRole('button', { name: 'Noise Type: Pink' }));
    await frame();
    fireEvent.click(view.getByRole('button', { name: 'Modulation Target: Both' }));
    await frame();
    fireEvent.click(view.getByRole('button', { name: 'Modulation' }));
    await frame();
    const c = stored();
    expect([c.oscillator.type, c.noise.type, c.lfo.target, c.lfo.enabled]).toEqual(['pulse', 'pink', 'both', true]);
    // One control's write keeps the others': the earlier switches are still set.
    expect(c.oscillator.tune).toBe(DEFAULT_SYNARE.oscillator.tune);
  });

  it('the pad plays the drum while it is held', async () => {
    const pad = panel().getByRole('button', { name: 'Play Pad' });
    fireEvent.pointerDown(pad);
    await Promise.resolve();
    expect(played).toEqual(['C4']);
    fireEvent.pointerUp(pad);
    expect(released).toEqual(['C4']);
  });

  it('Reverb Throw opens the send while held and closes it on release', () => {
    const button = panel().getByRole('button', { name: 'Reverb Throw' });
    fireEvent.pointerDown(button);
    fireEvent.pointerUp(button);
    fireEvent.click(button);
    expect(thrown).toEqual([0.9, 0.3]);
  });
});
