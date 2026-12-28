/**
 * A WAM editor keeps its height when the engine replaces the plugin node.
 *
 * Owner, 2026-12-16: "when i turn vox amp on/off the panel grows downwards".
 * Every master chain rebuild (the on/off toggle included) creates a new WAM
 * node, and the editor remounts the plugin GUI on it. The remount kept the
 * container height the previous fit wrote, so a GUI that fills its container
 * measured that height as its natural one and the fit scaled it up again.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';

vi.mock('@engine/wam/WAMEffectNode', () => {
  class WAMEffectNode {
    async ensureInitialized(): Promise<void> {}
    // A node the engine already replaced (disposed plugin) gives no GUI.
    noGui = false;
    async createGui(): Promise<HTMLElement | null> {
      if (this.noGui) return null;
      const gui = document.createElement('div');
      gui.className = 'fake-wam-gui';
      // Fills its container (height 100%), 400 px wide.
      Object.defineProperty(gui, 'offsetHeight', {
        get: () => parseFloat(gui.parentElement?.style.height ?? '') || 300,
      });
      Object.defineProperty(gui, 'offsetWidth', { get: () => 400 });
      return gui;
    }
    onGuiParamChange(): () => void { return () => {}; }
  }
  return { WAMEffectNode };
});
let liveNode: unknown = null;
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ getEffectNodes: () => (liveNode ? [liveNode] : []) }),
}));
vi.mock('@components/controls/Knob', () => ({ Knob: () => null }));
vi.mock('@hooks/useEffectAnalyser', () => ({ useEffectAnalyser: () => ({ pre: null, post: null }) }));
vi.mock('../../EffectVisualizer', () => ({ EffectOscilloscope: () => null }));
vi.mock('@constants/unifiedEffects', () => ({ effectDisplayName: () => 'Vox Amp 30' }));
vi.mock('../shared', () => ({ SectionHeader: () => null }));

import { WAMEffectNode } from '@engine/wam/WAMEffectNode';
import { WAMEffectEditor } from '../WAMEffectEditor';
import { usePluginPermissionStore } from '@stores/usePluginPermissionStore';
import { WAM_EFFECT_URLS } from '@constants/wamPlugins';
import type { VisualEffectEditorProps } from '../shared';

const FakeNode = WAMEffectNode as unknown as new () => object;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

usePluginPermissionStore.setState({ allowed: Object.values(WAM_EFFECT_URLS) });

describe('WAM editor when the engine replaces the node (effect toggled off and on)', () => {
  it('keeps one GUI and the same container height', async () => {
    vi.useFakeTimers();
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 600 });
    liveNode = new FakeNode();
    const effect = { id: 'fx1', type: 'WAMVoxAmp', parameters: {}, wet: 100 } as unknown as VisualEffectEditorProps['effect'];
    const { container } = render(
      <WAMEffectEditor effect={effect} onUpdateParameter={() => {}} onUpdateWet={() => {}} />,
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    const guiContainer = () => container.querySelector('.fake-wam-gui')?.parentElement as HTMLElement;
    const firstHeight = guiContainer().style.height;
    expect(firstHeight).not.toBe('');

    for (let toggle = 0; toggle < 3; toggle++) {
      liveNode = new FakeNode();
      // First act: the node watch sees the new node (remount runs as act flushes); second: the remount's fit.
      await act(async () => { await vi.advanceTimersByTimeAsync(600); });
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(container.querySelectorAll('.fake-wam-gui').length).toBe(1);
      expect(guiContainer().style.height).toBe(firstHeight);
    }
  });

  // Owner, 2026-12-16, after the height fix: "plugin did not provide a native ui". A mount that
  // ended without a GUI (node replaced mid-mount, or no node yet) never watched for the live node.
  it('mounts the GUI when the node it first got gave none and the engine then replaces it', async () => {
    vi.useFakeTimers();
    const stale = new FakeNode() as { noGui: boolean };
    stale.noGui = true;
    liveNode = stale;
    const effect = { id: 'fx2', type: 'WAMVoxAmp', parameters: {}, wet: 100 } as unknown as VisualEffectEditorProps['effect'];
    const { container, queryByText } = render(
      <WAMEffectEditor effect={effect} onUpdateParameter={() => {}} onUpdateWet={() => {}} />,
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(queryByText('Plugin did not provide a native GUI.')).not.toBeNull();

    liveNode = new FakeNode();
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(container.querySelectorAll('.fake-wam-gui').length).toBe(1);
    expect(queryByText('Plugin did not provide a native GUI.')).toBeNull();
  });

  it('mounts the GUI when the node appears after the editor gave up waiting', async () => {
    vi.useFakeTimers();
    liveNode = null;
    const effect = { id: 'fx3', type: 'WAMVoxAmp', parameters: {}, wet: 100 } as unknown as VisualEffectEditorProps['effect'];
    const { container } = render(
      <WAMEffectEditor effect={effect} onUpdateParameter={() => {}} onUpdateWet={() => {}} />,
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
    expect(container.querySelector('.fake-wam-gui')).toBeNull();

    liveNode = new FakeNode();
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(container.querySelectorAll('.fake-wam-gui').length).toBe(1);
  });
});
