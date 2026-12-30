/**
 * Owner 2026-12-30, of two drawn layouts: "Common preset row, name only once". Sixteen editors pass the header a
 * header of their own (a picture, the synth's name in large capitals, a line under it, then buttons, a Live button
 * and a preset list). On a phone that header stood under the instrument row, which names the synth already, and
 * ran off the right edge. It is not drawn there now: the editor has the preset row every other synth has, and what
 * its header held besides the name is in Options. Nothing is lost: the last tests list every control of the sixteen
 * headers and say where each is on the phone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Radio } from 'lucide-react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@components/visualization', () => ({
  InstrumentOscilloscope: () => <canvas data-testid="scope" />,
  InstrumentSpectrum: () => <canvas data-testid="spectrum" />,
}));

import { EditorHeader, EditorWithMacros } from '../../shared/EditorHeader';
import { PresetDropdown } from '../../presets/PresetDropdown';
import { SynthTypeTile, SynthTypeTitle } from '../../shared/SynthTypeTile';
import { PhoneSectionTabs } from '../PhoneSectionTabs';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const instrument = { id: 5, name: 'My organ', type: 'synth', synthType: 'TonewheelOrgan', effects: [], volume: 0, pan: 0, isLive: false, modulators: { sources: [], routes: [] } } as unknown as InstrumentConfig;
const onChange = vi.fn();
const onMode = vi.fn();

/** A header in the shape the sixteen have (the Tonewheel Organ's, which has the most in it). */
const ownHeader = (
  <div className="synth-editor-header px-4 py-3">
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-3">
        <SynthTypeTile synthType={instrument.synthType}><span>icon</span></SynthTypeTile>
        <div>
          <SynthTypeTitle synthType={instrument.synthType} className="text-xl font-black tracking-tight">TONEWHEEL ORGAN</SynthTypeTitle>
          <p className="text-[10px] uppercase tracking-widest">Hammond-Style Drawbar Organ</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button onClick={onMode}>Hardware</button>
        <button onClick={onMode}><span>Generic</span></button>
        <button data-testid="live" onClick={() => onChange({ isLive: true })}><Radio size={14} /><span>LIVE</span></button>
        <PresetDropdown synthType={instrument.synthType} currentPresetName={instrument.name} onChange={onChange} />
      </div>
    </div>
  </div>
);

const Editor = ({ phone }: { phone: boolean }) => (
  <EditorWithMacros instrument={instrument}>
    <PhoneSectionTabs enabled={phone}>
      <div>
        <EditorHeader instrument={instrument} onChange={onChange} vizMode="oscilloscope" onVizModeChange={() => {}} customHeader={ownHeader} />
        <div data-testid="controls">Drawbars</div>
      </div>
    </PhoneSectionTabs>
  </EditorWithMacros>
);

beforeEach(() => { onChange.mockClear(); onMode.mockClear(); useInstrumentStore.setState({ instruments: [instrument], currentInstrumentId: 5 }); });
afterEach(cleanup);

const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf-8');
/** What the stylesheet takes out of a header that stands in Options. */
const HIDDEN = /\[data-phone-own-header\] :is\(([^{]*)\) \{\s*display: none !important;/.exec(css)?.[1] ?? '';

describe("an editor's own header on a phone", () => {
  it('is not drawn in the editor: the common preset row stands there, and the name is written once', () => {
    render(<Editor phone />);
    const row = document.querySelector('[data-phone-preset-row]') as HTMLElement;
    expect(row).not.toBeNull();
    expect(within(row).getByText('Options')).toBeTruthy();
    expect(row.querySelector('[data-phone-preset]')).not.toBeNull();
    expect(screen.queryByText('TONEWHEEL ORGAN')).toBeNull();
    expect(screen.queryByText('Hammond-Style Drawbar Organ')).toBeNull();
    expect(document.querySelector('.synth-editor-header')).toBeNull();
  });

  it('Options holds every button of the header, and they work', () => {
    render(<Editor phone />);
    fireEvent.click(screen.getByText('Options'));
    const own = document.querySelector('[data-phone-own-header]') as HTMLElement;
    expect(own.closest('[data-phone-editor-options]')).not.toBeNull();
    expect(own.hidden).toBe(false);
    for (const name of ['Hardware', 'Generic']) {
      const button = within(own).getByText(name).closest('button')!;
      expect(button.matches(`:is(${HIDDEN.replace(/, button:has\([^)]*\)/, '')})`), `${name} is shown`).toBe(false);
      fireEvent.click(button);
    }
    expect(onMode).toHaveBeenCalledTimes(2);
    expect(own.className).toContain('[&_button:not(.toggle-switch)]:min-h-[44px]');
  });

  it('the name, the picture, the line under the name and the preset list of the header are taken out there', () => {
    render(<Editor phone />);
    fireEvent.click(screen.getByText('Options'));
    const own = document.querySelector('[data-phone-own-header]') as HTMLElement;
    expect(HIDDEN.split(',').map((s) => s.trim())).toEqual(['[data-lamp-tile]', '[data-lamp-print]', 'h2', 'p', '[data-preset-dropdown]', 'button:has(> .lucide-radio)']);
    for (const sel of ['[data-lamp-tile]', '[data-lamp-print]', 'p', '[data-preset-dropdown]']) expect(own.querySelector(sel), sel).not.toBeNull();
    // The Live button is the one with the radio icon; the Live mode switch of Options is the same setting.
    expect(within(own).getByTestId('live').querySelector(':scope > .lucide-radio')).not.toBeNull();
    const options = document.querySelector('[data-phone-editor-options]') as HTMLElement;
    fireEvent.click(within(options).getByRole('button', { name: 'Live mode' }));
    expect(onChange).toHaveBeenCalledWith({ isLive: true });
  });

  it('a header that holds only the name, the Live button and the preset list leaves no block in Options', () => {
    const bare = (
      <div className="synth-editor-header">
        <SynthTypeTitle synthType={instrument.synthType} className="text-xl">SAM</SynthTypeTitle>
        <button onClick={() => onChange({ isLive: true })}><Radio size={14} /><span>LIVE</span></button>
        <PresetDropdown synthType={instrument.synthType} currentPresetName={instrument.name} onChange={onChange} />
      </div>
    );
    render(
      <EditorWithMacros instrument={instrument}>
        <PhoneSectionTabs enabled>
          <div><EditorHeader instrument={instrument} onChange={onChange} vizMode="oscilloscope" onVizModeChange={() => {}} customHeader={bare} /></div>
        </PhoneSectionTabs>
      </EditorWithMacros>,
    );
    fireEvent.click(screen.getByText('Options'));
    expect((document.querySelector('[data-phone-own-header]') as HTMLElement).hidden).toBe(true);
    expect(css).toMatch(/\[data-phone-own-header\]\[hidden\] \{\s*display: none;/);
  });

  it('a desktop draws the header as before', () => {
    render(<Editor phone={false} />);
    expect(screen.getByText('TONEWHEEL ORGAN')).toBeTruthy();
    expect(document.querySelector('[data-phone-own-header]')).toBeNull();
    expect(document.querySelector('[data-phone-preset-row]')).toBeNull();
  });
});

/** The JSX of every `customHeader={...}` in a file. */
function ownHeaders(file: string): Array<{ line: number; jsx: string }> {
  const text = readFileSync(join(process.cwd(), 'src/components/instruments', file), 'utf-8');
  return [...text.matchAll(/customHeader=\{/g)].map((m) => {
    let depth = 1; let at = m.index + m[0].length;
    for (; depth > 0; at++) depth += text[at] === '{' ? 1 : text[at] === '}' ? -1 : 0;
    return { line: text.slice(0, m.index).split('\n').length, jsx: text.slice(m.index + m[0].length, at - 1) };
  });
}
/** Every element of a header that can be pressed or chosen, by its tag. */
const controls = (jsx: string) => [...jsx.matchAll(/<(Button|button|input|select|Toggle|CustomSelect|PresetDropdown|[A-Z]\w*(?:Button|Toggle|Select|Switch)\w*)\b/g)].map((m) => m[1]);
const buttons = (jsx: string) => [...jsx.matchAll(/<Button\b[\s\S]*?<\/Button>/g)].map((m) => m[0]);

describe('the sixteen headers of the editors', () => {
  const all = [...ownHeaders('editors/SynthTypeDispatcher.tsx'), ...ownHeaders('editors/InstrumentPresetManager.tsx')];

  it('are sixteen, and no editor draws one past the shared header', () => {
    expect(all).toHaveLength(16);
    const others = ['editors/UnifiedInstrumentEditor.tsx', 'controls/DOMSynthPanel.tsx'].flatMap(ownHeaders);
    expect(others).toEqual([]);
  });

  it('every control of every header has its place on the phone', () => {
    const seen = new Set<string>();
    for (const { line, jsx } of all) {
      for (const tag of controls(jsx)) {
        seen.add(tag);
        // The preset list is the preset row; everything else is drawn in Options with the header.
        if (tag === 'PresetDropdown') expect(jsx, `line ${line}`).toMatch(/<PresetDropdown\s+synthType=\{instrument\.synthType\}\s+currentPresetName=\{instrument\.name\}\s+onChange=\{handleChange\}\s*\/>/);
      }
      for (const button of buttons(jsx)) {
        // A button with the radio icon is the Live button and nothing else; it is the one button taken out.
        if (/<Radio\b/.test(button)) {
          expect(button, `line ${line}`).toMatch(/handleChange\(\{ isLive: !instrument\.isLive \}\)/);
          expect(button, `line ${line}`).toMatch(/>LIVE</);
        } else expect(button, `line ${line}: stays in Options`).not.toMatch(/lucide-radio/);
      }
      // Nothing that can be pressed is a heading or a paragraph, which are taken out.
      for (const text of jsx.matchAll(/<(h2|p)\b[\s\S]*?<\/\1>/g)) expect(controls(text[0]), `line ${line}`).toEqual([]);
      for (const text of jsx.matchAll(/<SynthTypeTi(?:tle|le)\b[\s\S]*?<\/SynthTypeTi(?:tle|le)>/g)) expect(controls(text[0]), `line ${line}`).toEqual([]);
    }
    // The whole list, so a new kind of control in a header is seen here.
    expect([...seen].sort()).toEqual(['Button', 'HardwareUIToggle', 'PresetDropdown', 'SurgeLookSelect']);
  });

  it('the preset row of the phone is the same preset list as the header: same synth, same name, same change', () => {
    const header = readFileSync(join(process.cwd(), 'src/components/instruments/shared/EditorHeader.tsx'), 'utf-8');
    const row = header.slice(header.indexOf('data-phone-preset-row'), header.indexOf('Options', header.indexOf('data-phone-preset-row')));
    expect(row).toMatch(/<PresetDropdown\s+synthType=\{instrument\.synthType\}[\s\S]*currentPresetName=\{instrument\.name\}\s+onChange=\{onChange\}/);
  });
});
