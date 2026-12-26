/**
 * TB303-HW-PANEL: the drawn TB-303 unit (TB303DevilFishPanel) has every control of the panel it replaces outside the
 * Silver themes (JC303StyledKnobPanel), each once, and each writes the same config. The Silver themes keep their panel.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => {
  const engine = { instruments: new Map(), getInstrumentAnalyser: () => null, rebuildInstrumentEffects: () => Promise.resolve() };
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});

import { DEFAULT_TB303 } from '@typedefs/instrument';
import type { TB303Config } from '@typedefs/instrument';
import { useThemeStore } from '@stores/useThemeStore';
import { SILVER_THEME_ID } from '@components/mobile-mock/mobileMockFlag';
import { JC303StyledKnobPanel } from '../../controls/JC303StyledKnobPanel';
import { TB303Controls } from '../../controls/TB303Controls';
import { BUZZ3O3_PARAMS } from '@engine/buzzmachines/buzz3o3Params';
import { TB303DevilFishPanel } from '../TB303DevilFishPanel';
import type { DB303PanelProps } from '../../controls/useDB303Panel';

type Panel = React.ComponentType<DB303PanelProps>;
const withKorg = (on: boolean): TB303Config => ({ ...DEFAULT_TB303, devilFish: { ...DEFAULT_TB303.devilFish, korgEnabled: on } as TB303Config['devilFish'] });
const label = (el: Element) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim();

interface Walk { params: string[]; switches: string[]; options: string[]; writes: string[]; sliders: number; twice: string[]; disabled: number; tabs: string[] }
/** Every tab opened in turn: the controls seen on any of them, and what a click on each switch and option button writes. */
function walk(PanelUnderTest: Panel, props: Partial<DB303PanelProps> & { config: TB303Config }): Walk {
  const params = new Set<string>(), switches = new Set<string>(), options = new Set<string>(), writes = new Set<string>(), twice = new Set<string>();
  let disabled = 0;
  const { container, getAllByRole } = render(<PanelUnderTest {...props} onChange={(u) => writes.add(JSON.stringify(u))} />);
  const tabs = getAllByRole('tab').map((t) => (t.textContent ?? '').trim());
  for (let i = 0; i < tabs.length; i++) {
    fireEvent.click(getAllByRole('tab')[i]);
    const onPage = [...container.querySelectorAll('[data-param]')].map((el) => el.getAttribute('data-param') ?? '');
    onPage.forEach((key, n) => { if (onPage.indexOf(key) !== n) twice.add(key); params.add(key); });
    for (const el of container.querySelectorAll('[role="switch"]')) { switches.add(label(el)); fireEvent.click(el); }
    // The present panel draws a switch as a pressed button; the drawn unit draws it as a switch and a short list as a
    // rotary selector with one printed name per position. All of them count as option keys.
    for (const el of container.querySelectorAll('button[aria-pressed], [role="switch"], [role="radio"]')) { options.add(label(el)); fireEvent.click(el); }
    disabled += container.querySelectorAll('[data-disabled], button:disabled').length;
  }
  cleanup();
  return { params: [...params].sort(), switches: [...switches].sort(), options: [...options].sort(), writes: [...writes].sort(), sliders: params.size, twice: [...twice], disabled, tabs };
}

afterEach(() => { cleanup(); useThemeStore.setState({ currentThemeId: 'modern' }); });

describe('drawn TB-303 unit', () => {
  it('has every knob, switch and option button of the present panel, and each writes the same config', () => {
    const present = walk(JC303StyledKnobPanel, { config: withKorg(true) });
    const drawn = walk(TB303DevilFishPanel, { config: withKorg(true) });
    expect(present.params.length).toBeGreaterThanOrEqual(50);
    expect(drawn.params).toEqual(present.params);
    expect(drawn.switches.length).toBeGreaterThan(0);
    for (const name of drawn.switches) expect(present.options, name).toContain(name);
    // The option keys carry full words here (the phone panel's table) where the present panel abbreviates them
    // and a short list is a rotary selector with a key per position where the present panel has a menu: more keys, never fewer
    expect(drawn.options.length).toBeGreaterThanOrEqual(present.options.length);
    for (const write of present.writes) expect(drawn.writes, write).toContain(write);
    expect(drawn.tabs).toEqual(present.tabs);
    expect(drawn.twice, 'no parameter on two controls').toEqual([]);
    expect(drawn.disabled, 'nothing disabled').toBe(0);
  });

  it('keeps every knob drawn and usable while the Korg filter is off', () => {
    const on = walk(TB303DevilFishPanel, { config: withKorg(true) });
    const off = walk(TB303DevilFishPanel, { config: withKorg(false) });
    expect(off.params).toEqual(on.params);
    expect(off.disabled).toBe(0);
  });

  it('shows the same controls as the present panel for the Aggressor 3o3 parameter set', () => {
    const props = { config: { ...DEFAULT_TB303 }, enabledParams: BUZZ3O3_PARAMS, waveformSwitch: true };
    const present = walk(JC303StyledKnobPanel, props);
    const drawn = walk(TB303DevilFishPanel, props);
    expect(drawn.tabs).toEqual(present.tabs);
    for (const name of drawn.switches) expect(present.options, name).toContain(name);
    for (const write of present.writes) expect(drawn.writes, write).toContain(write);
    for (const key of present.params) expect(drawn.params, key).toContain(key);
  });

  it('is the desktop panel in every theme except the Silver themes, which keep theirs', () => {
    const open = () => render(<TB303Controls config={{ ...DEFAULT_TB303 }} onChange={() => {}} isJC303 />).container;
    const modern = open();
    expect(modern.querySelector('.db303-editor[data-tb303-hardware]')).not.toBeNull();
    expect(modern.querySelectorAll('.db303-editor')).toHaveLength(1);
    cleanup();
    useThemeStore.setState({ currentThemeId: `${SILVER_THEME_ID}a` });
    const silver = open();
    expect(silver.querySelector('[data-tb303-hardware]')).toBeNull();
    expect(silver.querySelector('.db303-editor')).not.toBeNull();
  });
});
