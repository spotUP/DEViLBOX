/**
 * INSTEREO-PATTERN-SCROLL-NOT-SMOOTH: the effect panels beside the pattern slowed its scroll. Every section blurred
 * what lies behind an opaque panel, and the editors behind the other tabs kept drawing their scopes 30 times a second.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { readFileSync, readdirSync } from 'node:fs';
import { VisualEffectEditorWrapper } from '../editors';
import { TabbedFxPane } from '@components/tracker/InstrumentKnobPanel';
import { _setSoundingForTest } from '@engine/audio/signalPresence';
import { useAudioStore } from '@stores/useAudioStore';
import { hardcoreThemes, modernTheme } from '@stores/useThemeStore';
import { formatThemeRegistry, resolveTheme, themeInMode } from '@stores/formatTheme';
import type { EffectConfig } from '@typedefs/instrument';

let frames: FrameRequestCallback[] = [];
let now = 0;
const run = (count: number) => {
  for (let i = 0; i < count; i++) {
    now += 1000 / 30 + 1;
    const due = frames;
    frames = [];
    act(() => due.forEach((cb) => cb(now)));
  }
};

const fx = (id: string): EffectConfig =>
  ({ id, type: 'Distortion', category: 'tonejs', enabled: true, wet: 50, parameters: {} });
const editor = (effect: EffectConfig) => (
  <VisualEffectEditorWrapper key={effect.id} effect={effect} onUpdateParameter={() => {}} onUpdateParameters={() => {}} onUpdateWet={() => {}} />
);

/** The effects whose scopes read the sound. */
let read: string[] = [];
const engineBefore = useAudioStore.getState().toneEngineInstance;
beforeEach(() => {
  frames = [];
  read = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const node = { frequencyBinCount: 8, getFloatTimeDomainData: () => {}, getFloatFrequencyData: () => {} };
  useAudioStore.setState({
    toneEngineInstance: { getMasterEffectAnalysers: (id: string) => { read.push(id); return { pre: node, post: node }; } } as never,
  });
  _setSoundingForTest(true);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  _setSoundingForTest(false);
  useAudioStore.setState({ toneEngineInstance: engineBefore });
});

describe('effect panels beside a scrolling pattern', () => {
  it('only the editor of the open tab draws; a click on another tab moves the drawing there', () => {
    const chain = [fx('a'), fx('b'), fx('c')];
    const { getAllByRole, container } = render(
      <TabbedFxPane effects={chain}><div data-fx-chain>{chain.map(editor)}</div></TabbedFxPane>,
    );
    run(3); // the frame a loop draws as it stops
    read = [];
    run(10);
    expect(new Set(read)).toEqual(new Set(['a']));

    const tabs = container.querySelectorAll<HTMLElement>('[data-fx-tabs] button');
    expect(getAllByRole('button').length).toBeGreaterThanOrEqual(3);
    act(() => tabs[1].click());
    run(3);
    read = [];
    run(10);
    expect(new Set(read)).toEqual(new Set(['b']));
  });

  it('outside a tabbed pane every editor draws', () => {
    render(<>{[fx('a'), fx('b')].map(editor)}</>);
    run(10);
    expect(new Set(read)).toEqual(new Set(['a', 'b']));
  });

  it('no effect section blurs its backdrop, and its background is opaque in every theme, so none could show', () => {
    const dir = 'src/components/effects/editors/';
    const files = [...readdirSync(dir).filter((f) => f.endsWith('.tsx')).map((f) => dir + f), 'src/components/effects/EffectParameterEditor.tsx'];
    expect(files.filter((f) => readFileSync(f, 'utf8').includes('backdrop-blur'))).toEqual([]);

    const themes = [modernTheme, ...hardcoreThemes, ...Object.keys(formatThemeRegistry.formats).map((key) =>
      resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }))];
    for (const theme of themes) for (const mode of ['original', 'dark', 'light'] as const) {
      expect(themeInMode(theme, mode).colors.bgSecondary, `${theme.name} ${mode}`).toMatch(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    }
  });
});
