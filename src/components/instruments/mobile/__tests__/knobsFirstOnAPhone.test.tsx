/**
 * Owner, 31 December 2026: on the phone Odin2, DX7, Helm, OB-Xf and Surge open with knobs in section tabs. They opened
 * with the drawn panel of the synth, far too small for a finger at 390 px. The drawn panel stays under Options.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ParamSection } from '@/components/instruments/shared/ParamSection';
import { PhoneSectionTabs } from '../PhoneSectionTabs';
import { DEDICATED_UI_MAP, hardwareUIIsDefault, panelIsPluginWindow } from '../../hardware/HardwareUIWrapper';
import type { SynthType } from '@typedefs/instrument';
import { openingUIMode } from '../knobsFirstOnAPhone';

afterEach(cleanup);
const src = (p: string) => readFileSync(resolve(__dirname, '../../../..', p), 'utf8');

describe('what the editor of a synth with a drawn panel opens with', () => {
  const types = Object.keys(DEDICATED_UI_MAP) as SynthType[];
  const opens = (type: SynthType, phone: boolean) => openingUIMode(hardwareUIIsDefault(type), panelIsPluginWindow(type), phone);

  it('on a phone the five open with their knobs, on a desk as before', () => {
    const five = types.filter(panelIsPluginWindow);
    expect([...five].sort()).toEqual(['DX7', 'Helm', 'OBXf', 'Odin2', 'Surge']);
    for (const type of five) expect([opens(type, true), opens(type, false)], type).toEqual(['simple', 'hardware']);
  });

  it('every other synth opens on a phone as on a desk', () => {
    for (const type of types.filter((t) => !panelIsPluginWindow(t))) expect(opens(type, true), type).toBe(opens(type, false));
    expect(opens('TB303', true)).toBe('hardware');
  });

  it('the editor asks this one rule, and draws the panel only in hardware mode', () => {
    const editor = src('components/instruments/editors/UnifiedInstrumentEditor.tsx');
    expect(editor).toMatch(/useState<'simple' \| 'hardware'>\(\s*\(\) => openingUIMode\(/);
    expect(editor).toContain("useContext(PhoneEditorTabsContext) !== null");
  });
});

describe('the chosen section tab when the tabs change under it', () => {
  const knobs = (
    <div className="synth-controls-flow">
      <ParamSection title="Master"><button>Volume</button></ParamSection>
      <ParamSection title="Filters"><button>Cutoff</button></ParamSection>
      <ParamSection title="Effects"><button>Delay</button></ParamSection>
    </div>
  );
  const chosen = () => screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.textContent;

  it('is followed by its name, and falls to the first when it is gone', async () => {
    const { rerender } = render(<PhoneSectionTabs enabled>{knobs}</PhoneSectionTabs>);
    screen.getByRole('tab', { name: 'Filters' }).click();
    await screen.findByRole('tab', { name: 'Filters', selected: true });
    // A section is put in before it: the same section stays chosen
    rerender(
      <PhoneSectionTabs enabled>
        <div className="synth-controls-flow">
          <ParamSection title="Master"><button>Volume</button></ParamSection>
          <ParamSection title="Oscillators"><button>Wave</button></ParamSection>
          <ParamSection title="Filters"><button>Cutoff</button></ParamSection>
          <ParamSection title="Effects"><button>Delay</button></ParamSection>
        </div>
      </PhoneSectionTabs>,
    );
    await screen.findByRole('tab', { name: 'Oscillators' });
    await screen.findByRole('tab', { name: 'Filters', selected: true });
    // The knobs go and the drawn panel comes ("Filters" was place 2, where the panel's own second tab stood)
    rerender(
      <PhoneSectionTabs enabled>
        <div><canvas /></div>
        <div data-phone-tab="Modulators" hidden><span>m</span></div>
        <div data-phone-tab="Scope" hidden><span>s</span></div>
      </PhoneSectionTabs>,
    );
    await screen.findByRole('tab', { name: 'Scope' });
    await screen.findByRole('tab', { name: 'Sound', selected: true });
    expect(chosen()).toBe('Sound');
  });
});

describe('knob names in equal columns on a finger screen', () => {
  it('go on two lines instead of running into the next name (Helm sideways: "Feedback Transpose")', () => {
    expect(src('components/instruments/controls/VSTBridgePanel.tsx')).toContain('data-knob-grid=""');
    const css = src('index.css');
    const rule = css.slice(css.indexOf('.instrument-touch [data-knob-grid] .knob-label {'));
    expect(rule.slice(0, rule.indexOf('}'))).toMatch(/white-space: normal;/);
    expect(css).toMatch(/\.instrument-touch \[data-knob-grid\] \.knob-container \{[^}]*min-width: 0 !important;/);
  });
});
