/**
 * Owner 2026-12-30: "Common preset row, name only once". Sixteen editors hand their header to the shared one,
 * which keeps it off a phone (ownHeaderOnAPhone.test.tsx). Left over: Synare's knob view and the Jeskola
 * machines draw a header themselves ("SYNARE 3 / Electronic Percussion" under the instrument row that names
 * the synth), and Synare and V2 had the Hardware UI switch in a row of its own under the preset row. On a
 * phone the header is not drawn, and the switch is in Options as for every other synth.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@components/visualization', () => ({
  InstrumentOscilloscope: () => <canvas data-testid="scope" />,
  InstrumentSpectrum: () => <canvas data-testid="spectrum" />,
}));

import { EditorWithMacros } from '../../shared/EditorHeader';
import { SynareHeader, V2Header, type SynthHeaderProps } from '../../editors/InstrumentPresetManager';
import { HardwareUIToggle } from '../../editors/HardwareUIToggle';
import { PhoneSectionTabs } from '../PhoneSectionTabs';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf-8');
const css = read('src/index.css');
const setMode = vi.fn();

const make = (synthType: string) => ({ id: 7, name: 'Tom', type: 'synth', synthType, effects: [], volume: 0, pan: 0, isLive: false, modulators: { sources: [], routes: [] } } as unknown as InstrumentConfig);

const props = (instrument: InstrumentConfig): SynthHeaderProps => ({
  instrument, handleChange: () => {}, vizMode: 'oscilloscope', onVizModeChange: () => {},
  isBaked: false, isBaking: false, onBake: async () => {}, onBakePro: async () => {}, onUnbake: () => {},
});

beforeEach(() => setMode.mockClear());
afterEach(cleanup);

describe('editors that draw their header without the shared one, on a phone', () => {
  it.each([['Synare', SynareHeader], ['V2', V2Header]] as const)('%s: the Hardware UI switch is in Options, and it works', (synthType, Header) => {
    const instrument = make(synthType);
    useInstrumentStore.setState({ instruments: [instrument], currentInstrumentId: 7 });
    render(
      <EditorWithMacros instrument={instrument}>
        <PhoneSectionTabs enabled>
          <div><Header {...props(instrument)} phoneOptionsControls={<HardwareUIToggle uiMode="hardware" setUIMode={setMode} />} /></div>
        </PhoneSectionTabs>
      </EditorWithMacros>,
    );
    expect(document.querySelector('.synth-editor-header')).toBeNull();
    fireEvent.click(screen.getByText('Options'));
    const options = document.querySelector('[data-phone-editor-options]') as HTMLElement;
    const switches = [...options.querySelectorAll('button.toggle-switch')].filter((el) => el.getAttribute('aria-label') === 'Hardware UI');
    expect(switches).toHaveLength(1);
    fireEvent.click(switches[0]);
    expect(setMode).toHaveBeenCalledWith('simple');
  });

  it('a switch row under the header is marked, and the stylesheet takes marked rows off a phone', () => {
    const dispatcher = read('src/components/instruments/editors/SynthTypeDispatcher.tsx').split('\n');
    // Every Hardware UI switch of the dispatcher is handed to a header, or stands in a marked row
    const loose: number[] = [];
    dispatcher.forEach((line, i) => {
      if (!line.includes('<HardwareUIToggle')) return;
      const before = dispatcher.slice(Math.max(0, i - 20), i + 1).join('\n');
      if (!/customHeaderControls=|customHeader=|phoneOptionsControls=|data-hardware-ui-row/.test(before)) loose.push(i + 1);
    });
    expect(loose).toEqual([]);
    expect(dispatcher.filter((line) => line.includes('data-hardware-ui-row=""'))).toHaveLength(2);
    expect(css).toMatch(/\[data-phone-sections-root\] \[data-hardware-ui-row\] \{\s*display: none !important;/);
  });

  it('a header with no control in it is not drawn on a phone; one with a control stays', () => {
    expect(css).toMatch(/\[data-phone-sections-root\] \.synth-editor-header:not\(:has\(button, select, input, \[role='switch'\], \[role='combobox'\]\)\) \{\s*display: none !important;/);
    // The headers this is for hold a picture, a name and a line, nothing to press
    const synare = read('src/components/instruments/controls/SynareControls.tsx');
    const header = /<div className=\{`synth-editor-header[\s\S]*?\n      <\/div>/.exec(synare)?.[0] ?? '';
    expect(header).toContain('SYNARE 3');
    expect(header).not.toMatch(/<Button|<Toggle|<CustomSelect|<input|<select/);
    for (const file of ['FXEditors', 'OscillatorEditors', 'FMEditors', 'DrumEditors']) {
      const text = read(`src/components/instruments/editors/jeskola/${file}.tsx`);
      const headers = text.match(/<div className="synth-editor-header[\s\S]*?\n      <\/div>/g) ?? [];
      expect(headers.length).toBeGreaterThan(0);
      for (const own of headers) expect(own).not.toMatch(/<Button|<Toggle|<CustomSelect|<input|<select/);
    }
  });

  it('no editor hands the shared header its switch twice (the DX7 had two Hardware UI switches in Options)', () => {
    const dispatcher = read('src/components/instruments/editors/SynthTypeDispatcher.tsx');
    // A header of its own that holds the switch, next to the same switch as the header's controls
    const headers = dispatcher.split('<EditorHeader').slice(1).map((text) => text.slice(0, text.indexOf('\n        />') + 1 || 4000));
    const twice = headers.filter((text) => /customHeaderControls=\{[\s\S]{0,200}<HardwareUIToggle/.test(text) && /customHeader=\{[\s\S]*<HardwareUIToggle/.test(text));
    expect(twice).toHaveLength(0);
  });
});
