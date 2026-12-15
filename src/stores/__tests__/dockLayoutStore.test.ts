import { describe, it, expect, beforeEach } from 'vitest';
import { clampFloatRect, snapFloatRect, useDockLayoutStore, validateLayouts } from '@stores/useDockLayoutStore';
import { DOCK_PANELS, dockPanelsOfView } from '@/lib/layout/dockPanels';
import { MAIN_VIEWS } from '@stores/uiViews';

/** Plan thoughts/shared/plans/2026-12-15-panel-docking.md, phase 1. */
describe('useDockLayoutStore', () => {
  beforeEach(() => useDockLayoutStore.setState({ layouts: {} }));

  it('an absent panel is home: the empty store is today\'s layout', () => {
    expect(useDockLayoutStore.getState().layouts.tracker?.panels.minimap).toBeUndefined();
  });

  it('every main view has panels in the table', () => {
    for (const view of MAIN_VIEWS) expect(dockPanelsOfView(view).length, view).toBeGreaterThan(0);
  });

  it('moves a panel to an allowed zone and back home', () => {
    const { movePanel } = useDockLayoutStore.getState();
    movePanel('tracker', 'minimap', { kind: 'dock', zone: 'left', index: 0 });
    expect(useDockLayoutStore.getState().layouts.tracker?.panels.minimap).toEqual({ kind: 'dock', zone: 'left', index: 0 });
    movePanel('tracker', 'minimap', null);
    expect(useDockLayoutStore.getState().layouts.tracker?.panels.minimap).toBeUndefined();
  });

  it('a disallowed zone or a panel of another view falls back to home', () => {
    const { movePanel } = useDockLayoutStore.getState();
    movePanel('tracker', 'minimap', { kind: 'dock', zone: 'top', index: 0 });
    movePanel('dj', 'minimap', { kind: 'dock', zone: 'left', index: 0 });
    const { layouts } = useDockLayoutStore.getState();
    expect(layouts.tracker?.panels.minimap).toBeUndefined();
    expect(layouts.dj?.panels.minimap).toBeUndefined();
  });

  it('persisted unknown ids, views and zones are dropped at load', () => {
    const out = validateLayouts({
      tracker: { panels: { nope: { kind: 'dock', zone: 'left', index: 0 }, scopes: { kind: 'dock', zone: 'left', index: 0 }, pitch: { kind: 'dock', zone: 'right', index: 2 } }, zoneSizes: { left: 1, middle: 300 } },
      mixer: { panels: {} },
    });
    expect(out.tracker?.panels).toEqual({ pitch: { kind: 'dock', zone: 'right', index: 2 } });
    expect(Object.keys(out)).toEqual(['tracker']);
    // clamped up to the largest minimum among panels allowed on the left
    expect(out.tracker?.zoneSizes.left).toBeGreaterThan(1);
    expect(out.tracker?.zoneSizes).not.toHaveProperty('middle');
  });

  it('a float rect is clamped into the viewport at load', () => {
    const vp = { width: 800, height: 600 };
    const out = validateLayouts({ tracker: { panels: { 'dub-deck': { kind: 'float', x: 2000, y: -50, w: 5000, h: 10, z: 3 } } } }, vp);
    const p = out.tracker?.panels['dub-deck'];
    expect(p).toEqual({ kind: 'float', x: 0, y: 0, w: 800, h: DOCK_PANELS['dub-deck'].minHeight, z: 3 });
    expect(clampFloatRect('scopes', { x: 790, y: 590, w: 200, h: 100 }, vp)).toEqual({ x: 600, y: 500, w: 200, h: 100 });
  });

  it('migrates from empty storage to an empty layout', () => {
    expect(validateLayouts(undefined)).toEqual({});
    expect(validateLayouts(null)).toEqual({});
    expect(validateLayouts('garbage')).toEqual({});
  });

  it('raise puts a float on top; resetView sends the whole view home', () => {
    const s = useDockLayoutStore.getState();
    s.movePanel('tracker', 'scopes', { kind: 'float', x: 0, y: 0, w: 300, h: 100, z: 1 });
    s.movePanel('tracker', 'chop', { kind: 'float', x: 0, y: 0, w: 300, h: 100, z: 2 });
    s.raise('tracker', 'scopes');
    const panels = useDockLayoutStore.getState().layouts.tracker?.panels;
    expect(panels?.scopes?.kind === 'float' && panels.scopes.z).toBe(3);
    s.resetView('tracker');
    expect(useDockLayoutStore.getState().layouts.tracker).toBeUndefined();
  });

  it('stack sizes are clamped to the panel minimum and cleared by null', () => {
    const s = useDockLayoutStore.getState();
    s.setStackSize('tracker', 'minimap', 1);
    expect(useDockLayoutStore.getState().layouts.tracker?.stackSizes.minimap).toBe(DOCK_PANELS.minimap.minHeight);
    s.setStackSize('tracker', 'minimap', 240.4);
    expect(useDockLayoutStore.getState().layouts.tracker?.stackSizes.minimap).toBe(240);
    s.setStackSize('tracker', 'minimap', null);
    expect(useDockLayoutStore.getState().layouts.tracker?.stackSizes.minimap).toBeUndefined();
  });

  it('reclampFloats pulls a float back inside a smaller window and leaves docked panels alone', () => {
    const s = useDockLayoutStore.getState();
    s.movePanel('tracker', 'scopes', { kind: 'float', x: 900, y: 700, w: 300, h: 100, z: 1 });
    s.movePanel('tracker', 'minimap', { kind: 'dock', zone: 'left', index: 0 });
    s.reclampFloats('tracker', { width: 800, height: 600 });
    const panels = useDockLayoutStore.getState().layouts.tracker?.panels;
    const f = panels?.scopes;
    expect(f?.kind).toBe('float');
    if (f?.kind === 'float') {
      expect(f.x + f.w).toBeLessThanOrEqual(800);
      expect(f.y + f.h).toBeLessThanOrEqual(600);
      expect(f.w).toBe(300);
    }
    expect(panels?.minimap).toEqual({ kind: 'dock', zone: 'left', index: 0 });
  });

  it('each main view keeps its own layout', () => {
    const s = useDockLayoutStore.getState();
    s.movePanel('tracker', 'minimap', { kind: 'dock', zone: 'left', index: 0 });
    s.movePanel('dj', 'dj-waveforms', { kind: 'dock', zone: 'bottom', index: 0 });
    s.setZoneSize('dj', 'bottom', 300);
    s.resetView('tracker');
    const { layouts } = useDockLayoutStore.getState();
    expect(layouts.tracker).toBeUndefined();
    expect(layouts.dj?.panels['dj-waveforms']).toEqual({ kind: 'dock', zone: 'bottom', index: 0 });
    expect(layouts.dj?.zoneSizes.bottom).toBe(300);
  });
});

describe('snapFloatRect', () => {
  const vp = { width: 1000, height: 800 };
  it('snaps a moved float to the viewport edges within the threshold', () => {
    expect(snapFloatRect({ x: 7, y: 5, w: 200, h: 100 }, [], 'move', vp)).toEqual({ x: 0, y: 0, w: 200, h: 100 });
    expect(snapFloatRect({ x: 795, y: 697, w: 200, h: 100 }, [], 'move', vp)).toEqual({ x: 800, y: 700, w: 200, h: 100 });
  });
  it('snaps to a neighbouring float edge', () => {
    const other = { x: 100, y: 100, w: 200, h: 100 };
    expect(snapFloatRect({ x: 305, y: 400, w: 50, h: 50 }, [other], 'move', vp)).toEqual({ x: 300, y: 400, w: 50, h: 50 });
  });
  it('leaves a float alone outside the threshold', () => {
    const r = { x: 100, y: 100, w: 200, h: 100 };
    expect(snapFloatRect(r, [], 'move', vp)).toEqual(r);
  });
  it('size mode moves only the right and bottom edges', () => {
    expect(snapFloatRect({ x: 5, y: 5, w: 990, h: 790 }, [], 'size', vp)).toEqual({ x: 5, y: 5, w: 995, h: 795 });
  });
});
