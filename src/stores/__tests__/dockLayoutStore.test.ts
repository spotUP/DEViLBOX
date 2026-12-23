import { describe, it, expect, beforeEach } from 'vitest';
import {
  clampFloatRect, isPanelPoppedOut, setPanelPoppedOut, settlePopouts, snapFloatRect, useDockLayoutStore, validateLayouts,
} from '@stores/useDockLayoutStore';
import { DOCK_PANELS, dockPanelsOfView } from '@/lib/layout/dockPanels';
import { MAIN_VIEWS } from '@stores/uiViews';
import { useUIStore } from '@stores/useUIStore';

/** Plan thoughts/shared/plans/2026-12-15-panel-docking.md, phase 1. */
describe('useDockLayoutStore', () => {
  beforeEach(() => useDockLayoutStore.setState({ layouts: {} }));

  it('an absent panel is home: the empty store is today\'s layout', () => {
    expect(useDockLayoutStore.getState().layouts.tracker?.panels['pattern-order']).toBeUndefined();
  });

  it('every main view has panels in the table', () => {
    for (const view of MAIN_VIEWS) expect(dockPanelsOfView(view).length, view).toBeGreaterThan(0);
  });

  it('moves a panel to an allowed zone and back home', () => {
    const { movePanel } = useDockLayoutStore.getState();
    movePanel('tracker', 'pattern-order', { kind: 'dock', zone: 'left', index: 0 });
    expect(useDockLayoutStore.getState().layouts.tracker?.panels['pattern-order']).toEqual({ kind: 'dock', zone: 'left', index: 0 });
    movePanel('tracker', 'pattern-order', null);
    expect(useDockLayoutStore.getState().layouts.tracker?.panels['pattern-order']).toBeUndefined();
  });

  it('a disallowed zone or a panel of another view falls back to home', () => {
    const { movePanel } = useDockLayoutStore.getState();
    movePanel('tracker', 'pattern-order', { kind: 'dock', zone: 'top', index: 0 });
    movePanel('dj', 'pattern-order', { kind: 'dock', zone: 'left', index: 0 });
    const { layouts } = useDockLayoutStore.getState();
    expect(layouts.tracker?.panels['pattern-order']).toBeUndefined();
    expect(layouts.dj?.panels['pattern-order']).toBeUndefined();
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
    s.setStackSize('tracker', 'pattern-order', 1);
    expect(useDockLayoutStore.getState().layouts.tracker?.stackSizes['pattern-order']).toBe(DOCK_PANELS['pattern-order'].minHeight);
    s.setStackSize('tracker', 'pattern-order', 240.4);
    expect(useDockLayoutStore.getState().layouts.tracker?.stackSizes['pattern-order']).toBe(240);
    s.setStackSize('tracker', 'pattern-order', null);
    expect(useDockLayoutStore.getState().layouts.tracker?.stackSizes['pattern-order']).toBeUndefined();
  });

  it('reclampFloats pulls a float back inside a smaller window and leaves docked panels alone', () => {
    const s = useDockLayoutStore.getState();
    s.movePanel('tracker', 'scopes', { kind: 'float', x: 900, y: 700, w: 300, h: 100, z: 1 });
    s.movePanel('tracker', 'pattern-order', { kind: 'dock', zone: 'left', index: 0 });
    s.reclampFloats('tracker', { width: 800, height: 600 });
    const panels = useDockLayoutStore.getState().layouts.tracker?.panels;
    const f = panels?.scopes;
    expect(f?.kind).toBe('float');
    if (f?.kind === 'float') {
      expect(f.x + f.w).toBeLessThanOrEqual(800);
      expect(f.y + f.h).toBeLessThanOrEqual(600);
      expect(f.w).toBe(300);
    }
    expect(panels?.['pattern-order']).toEqual({ kind: 'dock', zone: 'left', index: 0 });
  });

  it('each main view keeps its own layout', () => {
    const s = useDockLayoutStore.getState();
    s.movePanel('tracker', 'pattern-order', { kind: 'dock', zone: 'left', index: 0 });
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

/** Plan phase 5 (presets + reset) and owner request DOCK-HIDE-PANELS. */
describe('hidden panels, reset and layout presets', () => {
  beforeEach(() => {
    useDockLayoutStore.setState({ layouts: {} });
    useUIStore.setState({ activeView: 'tracker', layoutPresets: [null, null, null, null], activeLayoutPreset: null });
  });

  it('hides and shows a panel without losing its placement', () => {
    const s = useDockLayoutStore.getState();
    s.movePanel('tracker', 'pattern-order', { kind: 'dock', zone: 'left', index: 0 });
    s.setPanelHidden('tracker', 'pattern-order', true);
    s.setPanelHidden('tracker', 'scopes', true);
    expect(useDockLayoutStore.getState().layouts.tracker?.hidden).toEqual({ 'pattern-order': true, scopes: true });
    s.setPanelHidden('tracker', 'pattern-order', false);
    const t = useDockLayoutStore.getState().layouts.tracker;
    expect(t?.hidden).toEqual({ scopes: true });
    expect(t?.panels['pattern-order']).toEqual({ kind: 'dock', zone: 'left', index: 0 });
  });

  it('a panel of another view cannot be hidden; reset shows every panel again', () => {
    const s = useDockLayoutStore.getState();
    s.setPanelHidden('dj', 'pattern-order', true);
    expect(useDockLayoutStore.getState().layouts.dj?.hidden['pattern-order']).toBeUndefined();
    s.setPanelHidden('tracker', 'scopes', true);
    s.resetView('tracker');
    expect(useDockLayoutStore.getState().layouts.tracker).toBeUndefined();
  });

  it('persisted hidden entries are validated; old layouts without hidden load with none', () => {
    const out = validateLayouts({ tracker: { panels: {}, hidden: { scopes: true, bogus: true, 'dj-crate': true, pitch: 'yes' } }, dj: { panels: {} } });
    expect(out.tracker?.hidden).toEqual({ scopes: true });
    expect(out.dj?.hidden).toEqual({});
  });

  it('a preset restores placements and hidden panels; an old preset without dock resets the view', () => {
    const d = useDockLayoutStore.getState();
    const ui = useUIStore.getState();
    d.movePanel('tracker', 'pattern-order', { kind: 'dock', zone: 'left', index: 0 });
    d.setPanelHidden('tracker', 'scopes', true);
    ui.saveLayoutPreset(0);
    d.resetView('tracker');
    d.movePanel('tracker', 'pitch', { kind: 'dock', zone: 'right', index: 0 });
    useUIStore.getState().loadLayoutPreset(0);
    const t = useDockLayoutStore.getState().layouts.tracker;
    expect(t?.panels).toEqual({ 'pattern-order': { kind: 'dock', zone: 'left', index: 0 } });
    expect(t?.hidden).toEqual({ scopes: true });

    const old = useUIStore.getState().layoutPresets[0];
    if (!old) throw new Error('preset missing');
    const { dock: _dock, ...withoutDock } = old;
    useUIStore.setState({ layoutPresets: [withoutDock, null, null, null] });
    useUIStore.getState().loadLayoutPreset(0);
    expect(useDockLayoutStore.getState().layouts.tracker).toBeUndefined();
  });

  // Phase 6: the seven useUIStore *PoppedOut flags are now dock popout placements.
  it('pop out remembers where the panel was; closing the popup puts it back there', () => {
    const float = { kind: 'float', x: 10, y: 20, w: 300, h: 200, z: 1 } as const;
    useDockLayoutStore.getState().movePanel('tracker', 'dub-deck', float);
    setPanelPoppedOut('dub-deck', true, { w: 640.4, h: 480.6 });
    expect(useDockLayoutStore.getState().layouts.tracker?.panels['dub-deck']).toEqual({ kind: 'popout', w: 640, h: 481, from: float });
    expect(isPanelPoppedOut('dub-deck')).toBe(true);
    setPanelPoppedOut('dub-deck', false);
    expect(useDockLayoutStore.getState().layouts.tracker?.panels['dub-deck']).toEqual(float);
  });

  it('a popout-only window (ex flag) pops out and closes back to home', () => {
    setPanelPoppedOut('vj-output', true, { w: 1280, h: 720 });
    expect(isPanelPoppedOut('vj-output')).toBe(true);
    expect(useDockLayoutStore.getState().layouts.vj?.panels['vj-output']).toEqual({ kind: 'popout', w: 1280, h: 720 });
    setPanelPoppedOut('vj-output', false);
    expect(isPanelPoppedOut('vj-output')).toBe(false);
    expect(useDockLayoutStore.getState().layouts.vj?.panels['vj-output']).toBeUndefined();
  });

  it('validation keeps a valid popout origin and drops a nested popout origin', () => {
    const from = { kind: 'dock', zone: 'right', index: 0 } as const;
    const out = validateLayouts({ tracker: { panels: {
      'pattern-order': { kind: 'popout', w: 600, h: 400, from },
      'dub-deck': { kind: 'popout', w: 600, h: 400, from: { kind: 'popout', w: 1, h: 1 } },
    } } });
    expect(out.tracker?.panels['pattern-order']).toEqual({ kind: 'popout', w: 600, h: 400, from });
    expect(out.tracker?.panels['dub-deck']).toEqual({ kind: 'popout', w: 600, h: 400 });
  });

  it('on reload a popout settles to its origin (a browser blocks reopening the window without a click)', () => {
    const from = { kind: 'dock', zone: 'right', index: 0 } as const;
    const out = settlePopouts({ tracker: { panels: {
      'pattern-order': { kind: 'popout', w: 600, h: 400, from },
      'instrument-editor': { kind: 'popout', w: 1000, h: 800 },
    }, zoneSizes: {}, stackSizes: {}, hidden: {} } });
    expect(out.tracker?.panels['pattern-order']).toEqual(from);
    expect(out.tracker?.panels['instrument-editor']).toBeUndefined();
  });
});
