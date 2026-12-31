// Owner, 31 December 2026: on the phone Odin2 opens with its knobs in section tabs, not with the drawn panel and not
// as one list. Before: one tab "Sound" with 98 knobs, 5609 px tall, and a second "Select Preset" row under the
// common preset row. The list below is the knob view as it was before the split (98 knobs, 16 switches, 5 type
// lists), written out by hand so that a control dropped from a tab fails here.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { Odin2Controls } from '../Odin2Controls';
import { ODIN2_TABS, odin2ViewParams, odin2ViewSelectors } from '../odin2Sections';
import { PhoneEditorTabsContext } from '../../mobile/phoneEditorTabs';
import { PhoneSectionTabs } from '../../mobile/PhoneSectionTabs';
import type { InstrumentConfig } from '@typedefs/instrument';

const osc = (n: number) => ['vol', 'oct', 'semi', 'fine', 'position', 'pulsewidth', 'detune', 'spread', 'fm', 'drift', 'reset'].map((s) => `osc${n}_${s}`);
const VIEW_BEFORE = [
  'master', 'amp_gain', 'amp_pan', 'amp_velocity', 'glide', 'unison_detune', 'unison_width', 'dist_boost', 'dist_drywet',
  ...osc(1), ...osc(2), 'osc2_sync', ...osc(3), 'osc3_sync',
  ...[1, 2].flatMap((n) => ['freq', 'res', 'gain', 'env', 'kbd', 'vel', 'saturation'].map((s) => `fil${n}_${s}`)),
  ...[1, 2, 3, 4].flatMap((n) => ['attack', 'decay', 'sustain', 'release', 'loop'].map((s) => `env${n}_${s}`)),
  'lfo1_freq', 'lfo2_freq', 'lfo3_freq', 'lfo4_freq', 'arp_on', 'arp_one_shot',
  'delay_on', 'delay_time', 'delay_feedback', 'delay_hp', 'delay_ducking', 'delay_dry', 'delay_wet',
  'reverb_on', 'rev_delay', 'rev_mid_hall', 'rev_hf_damp', 'rev_eqgain', 'rev_eqfreq', 'rev_drywet',
  'phaser_on', 'phaser_freq', 'phaser_feedback', 'phaser_rate', 'phaser_mod', 'phaser_drywet',
  'flanger_on', 'flanger_rate', 'flanger_feedback', 'flanger_amount', 'flanger_drywet',
  'chorus_on', 'chorus_rate', 'chorus_amount', 'chorus_feedback', 'chorus_drywet',
];
const SELECTORS_BEFORE = ['osc.osc1_type', 'osc.osc2_type', 'osc.osc3_type', 'misc.fil1_type', 'misc.fil2_type'];

const params = VIEW_BEFORE.map((name, id) => ({ id, name, min: 0, max: 1, defaultValue: 0.5 }));
vi.mock('../usePatchKnobs', () => ({
  usePatchKnobs: () => ({
    synthReady: true, load: {}, allParams: params, paramByName: new Map(params.map((p) => [p.name, p])),
    paramValues: new Map(), selectors: {}, setParam: () => undefined, setSelector: () => undefined, patchBusy: false,
    loadPatch: async () => undefined, patchValuesKnown: true,
  }),
}));
vi.mock('../PatchLoadButton', () => ({ PatchLoadButton: ({ label }: { label: string }) => <button>{label}</button> }));

afterEach(cleanup);
const panel = <Odin2Controls instrument={{ id: 1, name: 'New', synthType: 'Odin2' } as InstrumentConfig} onChange={() => undefined} />;

describe('the Odin2 knob view in tabs', () => {
  it('holds every control the one list had, each once', () => {
    expect(VIEW_BEFORE).toHaveLength(98 + 16);
    expect([...odin2ViewParams()].sort()).toEqual([...VIEW_BEFORE].sort());
    expect(new Set(odin2ViewParams()).size).toBe(VIEW_BEFORE.length);
    expect(odin2ViewSelectors()).toEqual(SELECTORS_BEFORE);
  });

  it('is split by kind, and no tab is an endless list', () => {
    expect(ODIN2_TABS.map((t) => t.tab)).toEqual(['Master', 'Oscillators', 'Filters', 'Envelopes', 'Modulation', 'Effects']);
    for (const t of ODIN2_TABS) expect(t.cards.reduce((n, c) => n + c.knobs.length, 0), t.tab).toBeLessThanOrEqual(30);
  });

  it('on a phone the tabs are the section tabs, every knob is drawn, and there is no second preset list', () => {
    const { container } = render(<PhoneSectionTabs enabled><PhoneEditorTabsContext.Provider value={{ tab: '' }}>{panel}</PhoneEditorTabsContext.Provider></PhoneSectionTabs>);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Master', 'Oscillators', 'Filters', 'Envelopes', 'Modulation', 'Effects']);
    expect(container.querySelectorAll('[role=slider]')).toHaveLength(98);
    expect(container.querySelectorAll('button.toggle-switch')).toHaveLength(16);
    expect(container.textContent).not.toContain('Select Preset');
    // The file import stays, in the first tab
    const first = container.querySelector('[data-odin2-tab="Master"]')!;
    expect(first.querySelector('[data-odin2-preset-file]')!.textContent).toContain('Import Preset File');
    // Each tab's wrapper holds its own cards only
    for (const t of ODIN2_TABS) {
      const knobs = container.querySelector(`[data-odin2-tab="${t.tab}"]`)!.querySelectorAll('[role=slider]');
      expect(knobs, t.tab).toHaveLength(t.cards.reduce((n, c) => n + c.knobs.length, 0));
    }
  });

  it('on a desk the cards stay one grid, with the preset list and the import above', () => {
    const { container } = render(panel);
    expect(container.textContent).toContain('Import Preset File');
    expect(container.querySelector('[data-odin2-preset-file]')).toBeNull();
    expect(container.querySelectorAll('[role=slider]')).toHaveLength(98);
    for (const wrapper of container.querySelectorAll<HTMLElement>('[data-odin2-tab]')) expect(wrapper.className).toBe('contents');
  });
});
