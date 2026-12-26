// The TR-707 panel was "not correct or realistic and it's cut off" (owner 2026-12-26, ledger TR707-REAL-PANEL). Measured
// in Chrome at a 1716 px window: the editor flows in two columns, the panel got 828 px of 1684, its fixed-width slider
// row needed 882, and the root's overflow-hidden cut the rest. Its keys and step cells did nothing, and a slider at 0
// showed 0.8. The drawn panel fills the editor, every engine parameter has a control that reaches the engine, and every
// key plays.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { useState } from 'react';
import { render, cleanup, fireEvent, act } from '@testing-library/react';

const played: string[] = [];
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    ensureInstrumentReady: () => Promise.resolve(),
    triggerNoteAttack: (_id: number, note: string) => { played.push(note); },
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));
vi.mock('@engine/mame/MAMEROMLoader', () => ({ loadTR707ROMs: async () => new Uint8Array(0x20000) }));

import { HardwareUIWrapper, hasBuiltInInput } from '../HardwareUIWrapper';
import { TR707_SLIDERS, TR707_KEYS, TR707_LEGENDS } from '../TR707Hardware';
import { TR707Synth } from '@engine/tr707/TR707Synth';
import { TR707_SOUND_BANKS } from '@engine/tr707/soundBanks';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useFT2ToolbarActions } from '@stores/useFT2ToolbarActions';
import type { InstrumentConfig } from '@typedefs/instrument';

type Message = { type: string; paramId: number; value: number };
const PARAMETERS = CHIP_SYNTH_DEFS.MAMETR707.parameters;
const frame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));

/** The panel as the editor mounts it: a change goes to the engine and into the stored parameters, which come back as props. */
function panel(start: Record<string, number> = {}) {
  const sent: Message[] = [];
  const stored = { ...start };
  const synth = Object.assign(Object.create(TR707Synth.prototype) as object, {
    _isReady: true, _disposed: false, workletNode: { port: { postMessage: (m: Message) => { sent.push(m); } } },
  }) as unknown as TR707Synth;
  const Editor: React.FC = () => {
    const [parameters, setParameters] = useState(start);
    return (
      <HardwareUIWrapper
        synthType="MAMETR707" parameters={parameters} instrumentId={1}
        onParamChange={(key, value) => { stored[key] = value; synth.setParam(key, value); setParameters((p) => ({ ...p, [key]: value })); }}
      />
    );
  };
  return { ...render(<Editor />), sent, stored };
}

beforeEach(() => {
  played.length = 0;
  useInstrumentStore.setState({ instruments: [{ id: 1, name: '707', type: 'synth', synthType: 'MAMETR707', volume: -12, pan: 0 } as unknown as InstrumentConfig] });
});
afterEach(cleanup);

describe('TR-707 drawn panel', () => {
  it('is one drawn front panel that fills the editor: no fixed width, no cap, nothing that clips', () => {
    const { container } = panel();
    const svg = container.querySelector<SVGSVGElement>('svg[aria-label="TR-707 front panel"]')!;
    expect(svg).toBeTruthy();
    expect(svg.style.width).toBe('100%');
    expect(svg.style.height).toBe('auto');
    expect(svg.style.maxWidth).toBe('');
    // Out of the editor's two columns, and it scrolls visibly when the editor is narrower than readable print allows.
    expect([...svg.parentElement!.classList]).toEqual(expect.arrayContaining(['overflow-auto', 'scrollbar-always', '[column-span:all]']));
    expect(container.querySelector('.overflow-hidden')).toBeNull();
    const [, , width] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    const print = [...svg.querySelectorAll('text')].map((t) => Number(t.getAttribute('font-size')));
    expect((Math.min(...print) * parseFloat(svg.style.minWidth)) / width).toBeGreaterThanOrEqual(8.75);
    expect(parseFloat(svg.style.minWidth)).toBeLessThanOrEqual(1098);
    // Realistic parts are static paint.
    expect(svg.querySelector('#rp-knob-side')).toBeTruthy();
    expect(container.querySelector('filter, [filter]')).toBeNull();
  });

  it('has a control for every parameter of the engine, and no control without one', () => {
    const { getAllByRole } = panel();
    expect([...TR707_SLIDERS.map(([key]) => key), 'decay', 'sound_bank'].sort()).toEqual(PARAMETERS.map((p) => p.key).sort());
    expect(getAllByRole('slider').length).toBe(13);
    // Sixteen voice keys, Start / Stop, Edit, Voice, Back and Forward; the rest of the machine's keys are print.
    expect(getAllByRole('button').length).toBe(21);
    // One lamp line per sound bank, named as soundBanks.ts names it.
    expect(getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual(TR707_SOUND_BANKS.map((b) => b.label));
    expect(hasBuiltInInput('MAMETR707')).toBe(true);
  });

  it.each(TR707_SLIDERS)('%s slider: a pull with the pointer reaches the engine and the stored settings', async (key, _print, name) => {
    const { getByRole, sent, stored } = panel({ [key]: 0 });
    const slider = getByRole('slider', { name });
    // A stored 0 is shown as 0 (the old panel showed 0.8).
    expect(slider.getAttribute('aria-valuenow')).toBe('0');
    fireEvent.pointerDown(slider, { pointerId: 1, clientX: 50, clientY: 300 });
    fireEvent.pointerMove(slider, { pointerId: 1, clientX: 50, clientY: 251 });
    await frame();
    fireEvent.pointerUp(slider, { pointerId: 1 });
    await frame(); await frame();
    expect(stored[key]).toBe(0.5);
    expect(sent[sent.length - 1]).toEqual({ type: 'setParameter', paramId: PARAMETERS.findIndex((p) => p.key === key), value: 0.5 });
    expect(slider.getAttribute('aria-valuenow')).toBe('0.5');
  });

  it('the Decay knob sends its full range, and rests at the default of the engine', async () => {
    const { getByRole, sent, stored } = panel();
    const knob = getByRole('slider', { name: 'Decay' });
    expect(knob.getAttribute('aria-valuenow')).toBe(String(PARAMETERS.find((p) => p.key === 'decay')!.default));
    fireEvent.keyDown(knob, { key: 'End' });
    expect(stored.decay).toBe(1);
    fireEvent.keyDown(knob, { key: 'Home' });
    expect(stored.decay).toBe(0);
    expect(sent[sent.length - 1]).toEqual({ type: 'setParameter', paramId: 12, value: 0 });
  });

  it('the Sound Bank list chooses each bank in the engine, lights its lamp and names it in the display', () => {
    const setSoundBank = vi.spyOn(TR707Synth.prototype, 'setSoundBank').mockImplementation(() => undefined);
    const { getByRole, getAllByRole, stored } = panel();
    expect(getByRole('radio', { checked: true }).getAttribute('aria-label')).toBe('TR-707');
    for (const index of [2, 1, 0]) {
      const { label } = TR707_SOUND_BANKS[index];
      fireEvent.pointerDown(getByRole('radio', { name: label }));
      expect(stored.sound_bank).toBe(index);
      expect(setSoundBank).toHaveBeenLastCalledWith(index);
      expect(getAllByRole('radio').map((r) => r.getAttribute('aria-checked') === 'true')).toEqual(TR707_SOUND_BANKS.map((_, i) => i === index));
      expect(getByRole('img', { name: new RegExp(`sound bank ${label}`) })).toBeTruthy();
    }
    // Arrow keys step through the list and wrap.
    fireEvent.keyDown(getByRole('radio', { name: 'TR-707' }), { key: 'ArrowUp' });
    expect(stored.sound_bank).toBe(TR707_SOUND_BANKS.length - 1);
    setSoundBank.mockRestore();
  });

  it('each of the sixteen keys plays its voice and shows in the display', async () => {
    const { getByRole, container } = panel();
    for (const [voice] of TR707_KEYS) {
      fireEvent.pointerDown(getByRole('button', { name: `Play ${voice}` }));
      await act(async () => { await Promise.resolve(); });
      expect(container.querySelectorAll('[data-lcd-dot]').length).toBe(1);
      expect(getByRole('img', { name: new RegExp(`${voice}$`) })).toBeTruthy();
    }
    // Bass 1 36, Bass 2 35, Snare 38 and 40, toms 41 47 50, Rimshot 37, Cowbell 56, Clap 39, Tambourine 54, hats 42 42 46, Crash 49, Ride 51.
    expect(played).toEqual(['C2', 'B1', 'D2', 'E2', 'F2', 'B2', 'D3', 'C#2', 'G#3', 'D#2', 'F#3', 'F#2', 'F#2', 'A#2', 'C#3', 'D#3']);
  });

  it('Start / Stop is the Play Song of the app, and the keys without a function are print', () => {
    const playSong = vi.fn();
    useFT2ToolbarActions.setState({ playSong });
    const { getByRole, container } = panel();
    fireEvent.pointerDown(getByRole('button', { name: 'Start / Stop' }));
    expect(playSong).toHaveBeenCalledTimes(1);
    const print = [...container.querySelectorAll('text')].map((t) => t.textContent);
    for (const legend of TR707_LEGENDS) expect(print, legend).toContain(legend);
    useFT2ToolbarActions.setState({ playSong: null });
  });
});
