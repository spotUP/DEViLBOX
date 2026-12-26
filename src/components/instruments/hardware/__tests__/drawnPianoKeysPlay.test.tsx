// Regression PANEL-KEYS-PLAY (owner 2026-12-26, Rhodes panel: "it has a keyboard that isnt clickable"). The keys were a
// picture. They play the instrument through the engine, over the range of the real pianos.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { HardwareUIWrapper } from '../HardwareUIWrapper';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const engine = vi.hoisted(() => ({ ensureInstrumentReady: vi.fn(async () => undefined), triggerNoteAttack: vi.fn(), triggerNoteRelease: vi.fn() }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => engine }));
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const played = () => engine.triggerNoteAttack.mock.calls.map((c) => (c as unknown[])[1]);
const released = () => engine.triggerNoteRelease.mock.calls.map((c) => (c as unknown[])[1]);

describe.each([['MdaEPiano', 73, 'E1', 'E7'], ['OpenWurli', 64, 'A1', 'C7']] as Array<[SynthType, number, string, string]>)('%s keys', (synthType, count, first, last) => {
  const panel = () => {
    useInstrumentStore.setState({ instruments: [{ id: 7, name: 'Test', synthType } as InstrumentConfig] });
    return render(<HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={7} />);
  };
  it(`has ${count} keys, ${first} to ${last}`, () => {
    const view = panel();
    expect(view.getAllByRole('button', { name: /^Key / }).length).toBe(count);
    expect(view.getByRole('button', { name: `Key ${first}` })).toBeTruthy();
    expect(view.getByRole('button', { name: `Key ${last}` })).toBeTruthy();
  });
  it('plays while pressed, slides to the next key, and is silent when the pointer is lost or the panel closes', async () => {
    const view = panel();
    const c = view.getByRole('button', { name: 'Key C4' });
    const cSharp = view.getByRole('button', { name: 'Key C#4' });
    await act(async () => { fireEvent.pointerDown(c); });
    expect(played()).toEqual(['C4']);
    expect(c.getAttribute('aria-pressed')).toBe('true');
    fireEvent.pointerLeave(c);
    await act(async () => { fireEvent.pointerEnter(cSharp, { buttons: 1 }); });
    expect(released()).toEqual(['C4']);
    expect(played()).toEqual(['C4', 'C#4']);
    fireEvent.pointerCancel(cSharp);
    expect(released()).toEqual(['C4', 'C#4']);
    expect(cSharp.getAttribute('aria-pressed')).toBe('false');
    await act(async () => { fireEvent.pointerEnter(c, { buttons: 0 }); });
    expect(played().length).toBe(2);
    await act(async () => { fireEvent.pointerDown(c); });
    view.unmount();
    expect(released()).toEqual(['C4', 'C#4', 'C4']);
  });
});
