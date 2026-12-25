// Regression: MASTER-FX-CHIPS-OVERLAP. In the tracker synth panel the effect tabs were squashed until their text
// spilled over, the card buttons lay on the pedal title, and a low 303 panel cut the rest off without a scroll bar.
// jsdom has no layout, so this checks the layout rules; the pixels were measured in headless Chrome.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { TabbedFxPane } from '@components/tracker/InstrumentKnobPanel';
import { InstrumentEffectsPanel } from '@components/effects/InstrumentEffectsPanel';
import { MasterEffectsPanel } from '@components/effects/MasterEffectsPanel';
import { useAudioStore } from '@stores/useAudioStore';
import type { EffectConfig } from '@typedefs/instrument';

vi.mock('@components/effects/VisualEffectEditors', () => ({ VisualEffectEditorWrapper: () => <div /> }));

const fx = (id: string, type: EffectConfig['type']): EffectConfig =>
  ({ id, type, category: 'tonejs', enabled: true, wet: 50, parameters: {} });
const CHAIN = [fx('a', 'SpaceEcho'), fx('b', 'Compressor'), fx('c', 'Reverb')];

const pane = (effects: EffectConfig[]) => (
  <TabbedFxPane effects={effects}>
    <div data-fx-chain>{effects.map((e) => <div key={e.id} data-testid={e.id} />)}</div>
  </TabbedFxPane>
);

afterEach(() => { cleanup(); useAudioStore.getState().setMasterEffects([], 0); });

describe('effect chips in the tracker synth panel', () => {
  it('wraps the tabs and never makes one narrower than its text', () => {
    render(pane(CHAIN));
    const tabs = screen.getAllByRole('button');
    expect(tabs).toHaveLength(3);
    for (const tab of tabs) {
      expect(tab.classList.contains('shrink-0')).toBe(true);
      expect(tab.className).not.toMatch(/font-(bold|semibold)|uppercase/);
    }
    expect(tabs[0].parentElement?.classList.contains('flex-wrap')).toBe(true);
  });

  it.each([1, 3])('scrolls the cards inside the column with %i effects', (count) => {
    render(pane(CHAIN.slice(0, count)));
    const scroller = screen.getByTestId('a').closest('.overflow-auto');
    expect(scroller?.classList.contains('min-h-0')).toBe(true);
  });

  it('shows the effect that is left after the selected one is removed', () => {
    const { rerender } = render(pane(CHAIN.slice(0, 2)));
    expect(screen.getByTestId('b').style.display).toBe('none');
    rerender(pane(CHAIN.slice(1, 2)));
    expect(screen.getByTestId('b').style.display).toBe('');
  });

  it.each(['master', 'instrument'])('keeps the %s card buttons in a row, not on top of the pedal', (kind) => {
    if (kind === 'master') {
      useAudioStore.getState().setMasterEffects([CHAIN[0]], 0);
      render(<MasterEffectsPanel hideHeader />);
    } else {
      render(<InstrumentEffectsPanel instrumentId={1} instrumentName="01: probe" effects={[CHAIN[0]]} hideHeader />);
    }
    const remove = screen.getByTitle('Remove effect');
    const toggle = screen.getByTitle('Disable');
    expect(remove.parentElement).toBe(toggle.parentElement);
    for (const button of [remove, toggle]) expect(button.classList.contains('absolute')).toBe(false);
  });
});
