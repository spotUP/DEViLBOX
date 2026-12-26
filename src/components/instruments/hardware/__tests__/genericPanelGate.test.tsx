/**
 * Gate of the shared drawn panel (owner 2026-12-26: "build a realistic generic hw ui that all synths without any hw
 * ui can use"): every synth type without a panel of its own, whose controls are described (a chip definition or a
 * synth layout), draws every described control, and a moved control writes the value the plain view would write.
 *
 * PANEL_INVENTORY=<file> writes the inventory of all synth types (drawn panel, editor, where the controls come from).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { writeFileSync } from 'node:fs';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import { SYNTH_INFO } from '@constants/synthCategories/synthInfo';
import { getSynthLayout } from '@constants/synthLayouts';
import { getEditorMode } from '@components/instruments/editors/UnifiedInstrumentEditor';
import { hasHardwareUI } from '../HardwareUIWrapper';
import { GenericChipHardware, GenericLayoutHardware, chipSections, layoutSections, hasGenericPanel, finishOf } from '../GenericHardware';

vi.mock('@engine/ToneEngine', async (original) => ({
  ...(await original<object>()),
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));

afterEach(cleanup);

const ALL = Object.keys(SYNTH_INFO) as SynthType[];
const modeOf = (synthType: SynthType) => getEditorMode({ synthType } as InstrumentConfig);
/** The editors that show the shared panel: the chip editor and the layout editor */
const CHIPS = ALL.filter((t) => hasGenericPanel(t) && modeOf(t) === 'mamechip');
const LAYOUTS = ALL.filter((t) => hasGenericPanel(t) && modeOf(t) === 'layout');
const drawnKeys = (container: HTMLElement) => [...container.querySelectorAll('[data-panel-control]')].map((el) => el.getAttribute('data-panel-control')).sort();
const keysOf = (sections: ReturnType<typeof chipSections>) => sections.flatMap((s) => s.controls.map((c) => c.key)).sort();

describe('the shared drawn panel', () => {
  it('covers chips and layout synths, and the inventory names the rest', () => {
    expect(CHIPS).toContain('MAMETIA');
    expect(CHIPS.length).toBeGreaterThanOrEqual(23);
    expect(LAYOUTS.length).toBeGreaterThan(0);
    if (process.env.PANEL_INVENTORY) {
      writeFileSync(process.env.PANEL_INVENTORY, JSON.stringify(ALL.map((t) => ({
        synthType: t, editor: modeOf(t), ownPanel: hasHardwareUI(t),
        described: chipSections(t).length ? 'chipParameters' : layoutSections(getSynthLayout(t)).length ? 'synthLayouts' : 'none',
        genericPanel: CHIPS.includes(t) || LAYOUTS.includes(t),
        controls: keysOf(chipSections(t).length ? chipSections(t) : layoutSections(getSynthLayout(t))).length,
        finish: finishOf(t),
      })), null, 1));
    }
  });

  it.each(CHIPS)('chip %s: every described control is drawn once', (synthType) => {
    const { container } = render(<GenericChipHardware synthType={synthType} parameters={{}} onParamChange={() => undefined} />);
    expect(drawnKeys(container)).toEqual(keysOf(chipSections(synthType)));
    expect(drawnKeys(container).length).toBeGreaterThan(0);
  });

  it.each(LAYOUTS)('layout synth %s: every described control is drawn', (synthType) => {
    const layout = getSynthLayout(synthType)!;
    const { container } = render(<GenericLayoutHardware synthType={synthType} layout={layout} config={{}} onChange={() => undefined} />);
    expect(drawnKeys(container)).toEqual(keysOf(layoutSections(layout)));
  });

  // Owner 2026-12-26, instrument 24 MAMETIA: "it has no controls at all"
  it('the Atari TIA shows its six controls and each writes its value', () => {
    const wrote = vi.fn();
    const { container } = render(<GenericChipHardware synthType="MAMETIA" parameters={{}} onParamChange={wrote} />);
    expect(drawnKeys(container)).toEqual(['audc_mode', 'audf_fine', 'detune', 'poly_reset', 'stereo_width', 'volume']);

    fireEvent.keyDown(screen.getByRole('slider', { name: 'Detune' }), { key: 'End' });
    expect(wrote).toHaveBeenLastCalledWith('detune', 1);
    fireEvent.click(screen.getByRole('switch', { name: 'Poly Reset' }));
    expect(wrote).toHaveBeenLastCalledWith('poly_reset', 0); // on by default
    // The display names the control last moved
    expect(container.querySelector('[data-panel-readout]')!.textContent).toContain('Poly Reset');
  });

  it('a layout synth writes through the same config path as its plain panel', () => {
    const synthType = LAYOUTS[0];
    const layout = getSynthLayout(synthType)!;
    const knob = layoutSections(layout).flatMap((s) => s.controls).find((c) => c.kind === 'knob')!;
    const wrote = vi.fn();
    render(<GenericLayoutHardware synthType={synthType} layout={layout} config={{}} onChange={wrote} />);
    fireEvent.keyDown(screen.getAllByRole('slider', { name: knob.label })[0], { key: 'End' });
    const root = (layout.configKey ? `${layout.configKey}.${knob.key}` : knob.key).replace(/^.*~/, '').split('.')[0];
    expect(Object.keys(wrote.mock.lastCall![0])).toEqual([root]);
  });
});
