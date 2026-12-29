/**
 * The instrument editor on a phone is one view (owner 2026-12-29: "The instrument editor sucks is split in two
 * views"; pick "A: preset row, tabs"): tabs, one preset row, then the controls. The macros and the scope are tabs,
 * the synth type, Monophonic and Live mode are in the Options sheet. A desktop keeps its header as it was.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, fireEvent, cleanup, screen, within } from '@testing-library/react';

vi.mock('@components/visualization', () => ({
  InstrumentOscilloscope: () => <div data-testid="scope" />, InstrumentSpectrum: () => null,
  InstrumentSpectrogram: () => null, InstrumentLissajous: () => null,
}));

import { EditorHeader, EditorWithMacros } from '../../shared/EditorHeader';
import { PhoneSectionTabs } from '../PhoneSectionTabs';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useModulationAssign } from '../../modulation/modulationAssign';
import type { InstrumentConfig } from '@typedefs/instrument';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const instrument = { id: 5, name: 'My bass', type: 'synth', synthType: 'TB303', effects: [], volume: 0, pan: 0, modulators: { sources: [], routes: [] } } as unknown as InstrumentConfig;
const onChange = vi.fn();

function Editor({ phone, sections = false }: { phone: boolean; sections?: boolean }) {
  return (
    <EditorWithMacros instrument={instrument}>
      <PhoneSectionTabs enabled={phone}>
        <div>
          <EditorHeader instrument={instrument} onChange={onChange} vizMode="oscilloscope" onVizModeChange={() => {}}
            customHeaderControls={<button>Own button</button>} />
          {sections
            ? <div data-editor-sections><div data-testid="osc"><h3>Oscillator</h3></div><div data-testid="filter"><h3>Filter</h3></div></div>
            : <div data-testid="controls">Knobs</div>}
        </div>
      </PhoneSectionTabs>
    </EditorWithMacros>
  );
}
const tabs = () => within(screen.getByRole('tablist', { name: 'Section' })).getAllByRole('tab');
const panel = (title: string) => document.querySelector<HTMLElement>(`[data-phone-tab="${title}"]`)!;

beforeEach(() => { onChange.mockClear(); useInstrumentStore.setState({ instruments: [instrument], currentInstrumentId: 5 }); });
afterEach(cleanup);

describe('the instrument editor on a phone is one view', () => {
  it('an editor of one page gets the tabs Sound, Modulators and Scope, and opens on its controls', () => {
    render(<Editor phone />);
    expect(tabs().map((t) => t.textContent)).toEqual(['Sound', 'Modulators', 'Scope']);
    expect(panel('Modulators').hidden).toBe(true);
    expect(panel('Scope').hidden).toBe(true);
    // a hidden scope would cost frames
    expect(screen.queryByTestId('scope')).toBeNull();
  });

  it('Scope and Modulators replace the controls, and Sound brings them back', () => {
    render(<Editor phone />);
    const root = document.querySelector('[data-phone-sections-root]')!;
    fireEvent.click(tabs()[2]);
    expect(panel('Scope').hidden).toBe(false);
    expect(screen.getByTestId('scope')).toBeTruthy();
    expect(root.hasAttribute('data-phone-extra')).toBe(true);
    fireEvent.click(tabs()[1]);
    expect(panel('Modulators').hidden).toBe(false);
    expect(within(panel('Modulators')).getByText('Add LFO')).toBeTruthy();
    fireEvent.click(tabs()[0]);
    expect(root.hasAttribute('data-phone-extra')).toBe(false);
    expect(panel('Modulators').hidden).toBe(true);
  });

  it('Assign says where the knobs are, and is still on when the controls are back', () => {
    render(<Editor phone />);
    fireEvent.click(tabs()[1]);
    expect(within(panel('Modulators')).getByText(/on the sound tabs|no knob/)).toBeTruthy();
    fireEvent.click(within(panel('Modulators')).getByText('Add LFO'));
    const assigning = useModulationAssign.getState().assigning;
    expect(assigning?.instrumentId).toBe(5);
    fireEvent.click(tabs()[0]);
    expect(useModulationAssign.getState().assigning).toEqual(assigning);
  });

  it("an editor's own sections come first, one at a time", () => {
    render(<Editor phone sections />);
    expect(tabs().map((t) => t.textContent)).toEqual(['Oscillator', 'Filter', 'Modulators', 'Scope']);
    expect(screen.getByTestId('filter').hidden).toBe(true);
    fireEvent.click(tabs()[3]);
    expect(screen.getByTestId('osc').hidden).toBe(true);
    expect(screen.getByTestId('filter').hidden).toBe(true);
  });

  it('nothing of the header is lost: Options has the synth type, Monophonic, Live mode and the own buttons', () => {
    render(<Editor phone />);
    expect(screen.queryByText('Own button')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Options' }));
    const options = within(document.querySelector<HTMLElement>('[data-phone-editor-options]')!);
    expect(options.getByText('Own button')).toBeTruthy();
    expect(options.getByTitle('Switch synth type')).toBeTruthy();
    fireEvent.click(options.getByRole('button', { name: 'Monophonic' }));
    expect(onChange).toHaveBeenLastCalledWith({ monophonic: true });
    fireEvent.click(options.getByRole('button', { name: 'Live mode' }));
    expect(onChange).toHaveBeenLastCalledWith({ isLive: true });
  });

  it('a preset is chosen from the sheet, and the sheet closes', () => {
    render(<Editor phone />);
    fireEvent.click(document.querySelector('button[data-phone-preset]')!);
    const list = document.querySelector<HTMLElement>('[data-phone-preset-list]')!;
    fireEvent.click(list.querySelector('button')!); // the first group opens
    fireEvent.click(list.querySelector('[data-selected]')!);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-phone-preset-list]')).toBeNull();
  });

  it('a desktop keeps the header: no tabs, no preset row, the scope and the buttons in place', () => {
    render(<Editor phone={false} />);
    expect(screen.queryByRole('tablist', { name: 'Section' })).toBeNull();
    expect(document.querySelector('[data-phone-preset-row]')).toBeNull();
    expect(screen.getByTestId('scope')).toBeTruthy();
    expect(screen.getByText('Own button')).toBeTruthy();
  });
});
