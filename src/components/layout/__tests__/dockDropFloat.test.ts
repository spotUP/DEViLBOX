import { describe, it, expect, beforeEach } from 'vitest';
import type { DragEndEvent } from '@dnd-kit/core';
import { useDockLayoutStore } from '@stores/useDockLayoutStore';
import { applyDockDrop, defaultFloatSize, gripId } from '@components/layout/dock/dockDrag';
import type { DockPanelId } from '@/lib/layout/dockPanels';

/** Plan thoughts/shared/plans/2026-12-15-panel-docking.md, phase 3: a drop over open space floats the panel. */
function drop(id: DockPanelId, dx: number, dy: number, over: string | null, at = { left: 100, top: 50 }): DragEndEvent {
  const translated = { left: at.left + dx, top: at.top + dy, width: 20, height: 20, right: 0, bottom: 0 };
  return {
    active: { id: gripId(id), data: { current: { panelId: id } }, rect: { current: { initial: null, translated } } },
    over: over ? { id: over, rect: translated, data: { current: undefined }, disabled: false } : null,
    delta: { x: dx, y: dy },
    collisions: null,
    activatorEvent: null,
  } as unknown as DragEndEvent;
}

const panels = () => useDockLayoutStore.getState().layouts.tracker?.panels ?? {};

describe('applyDockDrop over open space', () => {
  beforeEach(() => useDockLayoutStore.setState({ layouts: {} }));

  it('floats a home panel at the drop point with its measured size', () => {
    applyDockDrop('tracker', drop('pattern-order', 200, 100, null), () => ({ w: 260, h: 180 }));
    expect(panels()['pattern-order']).toEqual({ kind: 'float', x: 300, y: 150, w: 260, h: 180, z: 1 });
  });

  it('falls back to the default float size when the panel cannot be measured', () => {
    applyDockDrop('tracker', drop('pattern-order', 200, 100, null), () => null);
    const p = panels()['pattern-order'];
    expect(p?.kind === 'float' && { w: p.w, h: p.h }).toEqual(defaultFloatSize('pattern-order'));
  });

  it('a click-sized wiggle at home does nothing', () => {
    applyDockDrop('tracker', drop('pattern-order', 3, 2, null));
    expect(panels()['pattern-order']).toBeUndefined();
  });

  it('a floating panel moves by the drag distance, keeps its size and z', () => {
    const s = useDockLayoutStore.getState();
    s.movePanel('tracker', 'pattern-order', { kind: 'float', x: 100, y: 100, w: 300, h: 200, z: 4 });
    applyDockDrop('tracker', drop('pattern-order', 40, -20, null));
    expect(panels()['pattern-order']).toEqual({ kind: 'float', x: 140, y: 80, w: 300, h: 200, z: 4 });
  });

  it('a new float goes on top of the others', () => {
    useDockLayoutStore.getState().movePanel('tracker', 'scopes', { kind: 'float', x: 0, y: 0, w: 300, h: 100, z: 7 });
    applyDockDrop('tracker', drop('pattern-order', 200, 100, null), () => ({ w: 260, h: 180 }));
    const p = panels()['pattern-order'];
    expect(p?.kind === 'float' && p.z).toBe(8);
  });

  it('a floating panel docks into a zone and goes home on its home target', () => {
    useDockLayoutStore.getState().movePanel('tracker', 'pattern-order', { kind: 'float', x: 100, y: 100, w: 300, h: 200, z: 1 });
    applyDockDrop('tracker', drop('pattern-order', 10, 10, 'zone:left'));
    expect(panels()['pattern-order']).toEqual({ kind: 'dock', zone: 'left', index: 0 });
    applyDockDrop('tracker', drop('pattern-order', 10, 10, 'home:pattern-order'));
    expect(panels()['pattern-order']).toBeUndefined();
  });
});
