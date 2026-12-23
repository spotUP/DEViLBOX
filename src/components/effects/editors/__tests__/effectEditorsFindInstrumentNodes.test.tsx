/**
 * Effect editors that drive the live node find it wherever the effect runs.
 *
 * A Fil4 EQ on an instrument stayed at "Initialising EQ": the editor asked for
 * master effect nodes only. An instrument effect also has one node per playing
 * instance, so a band edit must reach every copy.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';

vi.mock('@engine/effects/Fil4EqEffect', () => ({
  Fil4EqEffect: class {
    gain = 1;
    listeners = new Set<(p: { gain: number }) => void>();
    getParams() { return { gain: this.gain }; }
    setParams(p: { gain: number }) { this.gain = p.gain; this.listeners.forEach((l) => l(p)); }
    on(_e: string, l: (p: { gain: number }) => void) { this.listeners.add(l); }
    off(_e: string, l: (p: { gain: number }) => void) { this.listeners.delete(l); }
  },
}));
const live = vi.hoisted(() => ({ nodes: [] as unknown[] }));
vi.mock('@engine/ToneEngine', () => ({
  // No master effect holds this id.
  getToneEngine: () => ({ getMasterEffectNode: () => null, getEffectNodes: () => live.nodes }),
}));
const panel = vi.hoisted(() => ({ effect: null as unknown }));
vi.mock('../../Fil4EqPanel', () => ({
  Fil4EqPanel: ({ effect }: { effect: unknown }) => { panel.effect = effect; return <div>panel</div>; },
}));

import { Fil4EqEffect } from '@engine/effects/Fil4EqEffect';
import { Fil4EqEditor } from '../Fil4EqEditor';
import { usePreviewWhileOpen } from '../usePreviewWhileOpen';
import type { VisualEffectEditorProps } from '../shared';

type FakeEq = { gain: number; listeners: Set<unknown>; setParams(p: { gain: number }): void };
const newEq = (gain = 1) => Object.assign(new (Fil4EqEffect as unknown as new () => FakeEq)(), { gain });
const effect = { id: 'fx1', type: 'Fil4EQ', parameters: {}, wet: 100 } as unknown as VisualEffectEditorProps['effect'];
const mount = () => render(<Fil4EqEditor effect={effect} onUpdateParameter={() => {}} onUpdateWet={() => {}} />);

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('Fil4 EQ editor on an instrument effect', () => {
  it('opens the panel instead of staying at "Initialising EQ"', () => {
    live.nodes = [newEq()];
    mount();
    expect(screen.queryByText(/Initialising EQ/)).toBeNull();
    expect(screen.getByText('panel')).toBeTruthy();
  });

  it('edits every playing copy, and a copy that appears later keeps the edit', async () => {
    vi.useFakeTimers();
    const [a, b, late] = [newEq(), newEq(), newEq()];
    live.nodes = [a, b];
    const { unmount } = mount();
    act(() => a.setParams({ gain: 3 }));
    expect(b.gain).toBe(3);
    // The newcomer is listed first; the copy being edited stays the one shown.
    live.nodes = [late, a, b];
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(panel.effect).toBe(a);
    expect(late.gain).toBe(3);
    unmount();
    expect(a.listeners.size).toBe(0);
  });

  it('still waits while the effect has no live node', () => {
    live.nodes = [];
    mount();
    expect(screen.getByText(/Initialising EQ/)).toBeTruthy();
  });
});

describe('noise preview while an editor is open', () => {
  it('opens on one copy of an instrument effect and closes on all', () => {
    const calls: string[] = [];
    live.nodes = ['a', 'b'].map((n) => ({ setEditorOpen: (o: boolean) => calls.push(`${n}:${o}`) }));
    const Editor = () => { usePreviewWhileOpen('fx1'); return null; };
    render(<Editor />).unmount();
    expect(calls).toEqual(['a:true', 'a:false', 'b:false']);
  });
});
