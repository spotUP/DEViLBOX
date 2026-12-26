// The Rhodes, Wurlitzer 200A and Hammond panels (owner 2026-12-26): every control the engine has is on the
// drawn panel, turning it reaches the stored config, and it has a MIDI route. The panel's control list is its
// inventory, so it is compared with the engine's own parameter list. Audits:
// thoughts/shared/research/{mda-epiano,openwurli,setbfree,tonewheel-organ}-parameter-audit-2026-12-26.md.
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { HardwareUIWrapper, ConfigHardwareUI } from '../HardwareUIWrapper';
import { RHODES_GROUPS } from '../RhodesHardware';
import { WURLITZER_GROUPS } from '../WurlitzerHardware';
import { SETBFREE_CONSOLE, TONEWHEEL_CONSOLE, consoleControls } from '../HammondConsole';
import type { PanelControl } from '../keyboardPanelParts';
import { DEFAULT_MDA_EPIANO, EPIANO_PARAM_NAMES } from '@engine/mda-epiano/MdaEPianoSynth';
import { OPENWURLI_PARAM_IDS } from '@engine/openwurli/OpenWurliSynth';
import { CONFIG_KEYS } from '@engine/setbfree/SetBfreeSynth';
import { TONEWHEEL_PARAMETER_ORDER } from '@engine/vstbridge/reedAndOrganParams';
import { storedPathOfLane } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

afterEach(cleanup);

/** setBfree config keys the engine has no parameter for (WASM_PARAM_INDEX): not on the panel, by the audit. */
const SETBFREE_NOT_APPLICABLE = ['tuning', 'reverbWet'];

interface Panel {
  synthType: SynthType;
  title: string;
  prefix: string;
  /** Where the editor stores the values: a config block, or instrument.parameters. */
  configKey: string;
  controls: PanelControl[];
  engineKeys: string[];
}

const PANELS: Panel[] = [
  { synthType: 'MdaEPiano', title: 'Electric Piano', prefix: 'mdaEPiano', configKey: 'mdaEPiano', controls: RHODES_GROUPS.flatMap((g) => g.controls), engineKeys: Object.keys(DEFAULT_MDA_EPIANO) },
  { synthType: 'OpenWurli', title: '200A', prefix: 'openwurli', configKey: 'openWurli', controls: WURLITZER_GROUPS.flatMap((g) => g.controls), engineKeys: Object.keys(OPENWURLI_PARAM_IDS) },
  { synthType: 'SetBfree', title: 'B-3', prefix: 'setBfree', configKey: 'setbfree', controls: consoleControls(SETBFREE_CONSOLE), engineKeys: CONFIG_KEYS.filter((k) => !SETBFREE_NOT_APPLICABLE.includes(k)) },
  { synthType: 'TonewheelOrgan', title: 'Tonewheel Organ', prefix: 'tonewheel', configKey: 'parameters', controls: consoleControls(TONEWHEEL_CONSOLE), engineKeys: [...TONEWHEEL_PARAMETER_ORDER] },
];

describe.each(PANELS)('$synthType drawn panel', ({ synthType, title, prefix, configKey, controls, engineKeys }) => {
  /** The panel as the editor mounts it, on an empty stored config; `stored()` is the config after the last edit. */
  function panel() {
    let config: Record<string, unknown> = {};
    const view = configKey === 'parameters'
      ? render(<HardwareUIWrapper synthType={synthType} parameters={{}} instrumentId={1} onParamChange={(key, value) => { config = { ...config, [key]: value }; }} />)
      : render(<ConfigHardwareUI synthType={synthType} config={{}} instrumentId={1} onConfigChange={(next) => { config = next; }} />);
    return { ...view, stored: () => config };
  }

  it('is one drawn front panel', () => {
    const { container } = panel();
    expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
    expect(container.querySelector(`svg[aria-label="${title} front panel"]`)).toBeTruthy();
  });

  // Owner 2026-12-26: the panels look like the real machines. The parts that make the likeness are on the panel,
  // the keys are the playable ones, and the paint is static (no filter).
  it('is drawn as the real machine, with static paint only', () => {
    const { container, getAllByRole } = panel();
    const parts: Record<string, string[]> = {
      MdaEPiano: ['[data-harp-cover]', '[data-name-rail]'],
      OpenWurli: ['[data-speaker-grille]', '[data-control-plate]'],
      SetBfree: ['[data-wood-case]', '[data-drawbar]'],
      TonewheelOrgan: ['[data-wood-case]', '[data-drawbar]'],
    };
    for (const part of [...parts[synthType], '[data-key-bed]']) expect(container.querySelector(part), part).toBeTruthy();
    expect(getAllByRole('button', { name: /^Key (?!Click)/ }).length).toBe(synthType === 'MdaEPiano' ? 73 : synthType === 'OpenWurli' ? 64 : 61);
    expect(container.querySelectorAll('[data-drawbar]').length).toBe(controls.filter((c) => c.kind === 'drawbar').length);
    expect(container.querySelector('filter, [filter]')).toBeNull();
  });

  it('holds every engine control, once', () => {
    expect(controls.map((c) => c.key).sort()).toEqual([...engineKeys].sort());
  });

  it.each(controls.map((c) => [c.key, c] as const))('%s: the control stores its value', (key, c) => {
    const { getByRole, stored } = panel();
    if (c.kind === 'knob' || c.kind === 'drawbar') {
      const [min, max] = c.kind === 'knob' ? [c.min, c.max] : [0, 8];
      const slider = getByRole('slider', { name: c.name });
      fireEvent.keyDown(slider, { key: 'End' });
      expect(stored()[key]).toBeCloseTo(max, 6);
      fireEvent.keyDown(slider, { key: 'Home' });
      expect(stored()[key]).toBeCloseTo(min, 6);
    } else if (c.kind === 'tablet') {
      fireEvent.click(getByRole('button', { name: c.name }));
      expect(stored()[key]).toBe(c.default >= 0.5 ? 0 : 1);
    } else {
      c.options.forEach((option, i) => {
        fireEvent.click(getByRole('button', { name: `${c.name}: ${option}` }));
        expect(stored()[key]).toBe(i);
      });
    }
  });

  it.each(controls.map((c) => c.key))('%s: has a MIDI route to the stored value', (key) => {
    const instrument = { id: 1, name: 'Test', synthType, [configKey]: {} } as unknown as InstrumentConfig;
    expect(storedPathOfLane(`${prefix}.${key}`, instrument)).toBe(`${configKey}.${key}`);
  });
});

describe('keyboard panels: engine facts the inventories rest on', () => {
  it('the MDA electric piano has 12 parameters', () => {
    expect(Object.keys(EPIANO_PARAM_NAMES).length).toBe(12);
    expect(Object.keys(DEFAULT_MDA_EPIANO).length).toBe(12);
  });

  it('a stored boolean stays a boolean (Wurlitzer reed correction)', () => {
    let config: Record<string, unknown> = { mlpEnabled: true };
    const { getByRole } = render(<ConfigHardwareUI synthType="OpenWurli" config={config} instrumentId={1} onConfigChange={(next) => { config = next; }} />);
    fireEvent.click(getByRole('button', { name: 'Reed Model Correction' }));
    expect(config.mlpEnabled).toBe(false);
  });
});
