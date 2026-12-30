// Port gate (owner 2026-12-17: "i need to be able to trust you doing full complete ports").
// Every module-view synth must show a drawn faceplate, never a knob grid: the Faceplate view
// is the machine's own GUI (OWN_GUI: one canvas, and its wasm must hold every row of the parameter table), or
// renders a front-panel <svg> (ModulePanel: aria-label "... front panel"); icon SVGs do not count. The per-control inventory lives in
// thoughts/shared/research/<name>-parameter-audit-<date>.md (skill synth-port, step 0 and 9).
import { beforeAll, describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { HardwareUIWrapper } from '../HardwareUIWrapper';
import { MINIMOOG } from '@/packages/lemus-minimoog/machine';
import { PRO_ONE } from '@/packages/lemus-proone/machine';
import { TR808 } from '@/packages/lemus-tr808/machine';
import { TR909 } from '@/packages/lemus-tr909/machine';
import { TR606 } from '@/packages/lemus-tr606/machine';
import { TR707 } from '@/packages/lemus-tr707/machine';
import { DRUMULATOR } from '@/packages/lemus-drumulator/machine';
import { SP12 } from '@/packages/lemus-sp12/machine';
import { HR16, HR16B } from '@/packages/lemus-hr16/machine';
import { RY30 } from '@/packages/lemus-ry30/machine';
import { R100 } from '@/packages/lemus-r100/machine';
import { MODULE_VIEW_SYNTHS, setVibeView } from '../vibeView';
import { preloadPackagePanels } from './preloadPackagePanels';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { CloudsEditor, WarpsEditor } from '@components/effects/editors/CloudsWarpsEditors';
import { Bbe362Editor } from '@components/effects/editors/Bbe362Editor';
import { LemusRatEditor } from '@components/effects/editors/LemusRatEditor';
import { A3630Editor } from '@components/effects/editors/A3630Editor';
import { A3630_PARAMS } from '@engine/lemus/a3630';
import { BBE362_PARAMS, RAT_PARAMS } from '@engine/lemus/lemusEffects';
import { CLOUDS_PARAMS, WARPS_PARAMS, type MutableParam } from '@constants/cloudsWarps';
import { LEMUS_MACHINES } from '@engine/lemus/lemusMachines';
import { LEMUS_EFFECTS } from '@engine/lemus/lemusEffects';
import { readFileSync } from 'node:fs';
import { hasRoute } from '@/midi/performance/parameterRouter';
import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';

beforeAll(preloadPackagePanels, 120_000);
afterEach(() => { cleanup(); setVibeView('editor'); });

/** Synths and effects that show the machine's own GUI from a wasm build instead of a drawing: build, factory, the table it must cover. */
const OWN_GUI = {
  LemusProOne: { build: 'lemus-ui/proone', factory: 'createLemusProOneUI', params: PRO_ONE.params },
  LemusMinimoog: { build: 'lemus-ui/minimoog', factory: 'createLemusMinimoogUI', params: MINIMOOG.params },
  LemusTR808: { build: 'lemus-ui/tr808', factory: 'createLemusTr808UI', params: TR808.params },
  LemusTR909: { build: 'lemus-ui/tr909', factory: 'createLemusTr909UI', params: TR909.params },
  LemusTR606: { build: 'lemus-ui/tr606', factory: 'createLemusTr606UI', params: TR606.params },
  LemusTR707: { build: 'lemus-ui/tr707', factory: 'createLemusTr707UI', params: TR707.params },
  LemusDrumulator: { build: 'lemus-ui/drumulator', factory: 'createLemusDrumulatorUI', params: DRUMULATOR.params },
  LemusSH101: { build: 'lemus-ui/sh101', factory: 'createLemusSh101UI', params: LEMUS_MACHINES.LemusSH101.params },
  LemusTB303: { build: 'lemus-ui/tb303', factory: 'createLemusTb303UI', params: LEMUS_MACHINES.LemusTB303.params },
  LemusMs20: { build: 'lemus-ui/ms20', factory: 'createLemusMs20UI', params: LEMUS_MACHINES.LemusMs20.params },
  LemusBbe362: { build: 'lemus-ui/bbe362', factory: 'createLemusBbe362UI', params: LEMUS_EFFECTS.LemusBbe362.machine },
  LemusRat: { build: 'lemus-ui/rat', factory: 'createLemusRatUI', params: LEMUS_EFFECTS.LemusRat.machine },
  LemusA3630: { build: 'lemus-ui/a3630', factory: 'createLemusA3630UI', params: LEMUS_EFFECTS.LemusA3630.machine },
  LemusSP12: { build: 'lemus-ui/sp12', factory: 'createLemusSp12UI', params: SP12.params },
  LemusHR16: { build: 'lemus-ui/hr16', factory: 'createLemusHr16UI', params: HR16.params },
  LemusHR16B: { build: 'lemus-ui/hr16', factory: 'createLemusHr16UI', params: HR16B.params },
  LemusRY30: { build: 'lemus-ui/ry30', factory: 'createLemusRy30UI', params: RY30.params },
  LemusR100: { build: 'lemus-ui/r100', factory: 'createLemusR100UI', params: R100.params },
} as const;
const ownGui = (synthType: string) => (synthType in OWN_GUI ? OWN_GUI[synthType as keyof typeof OWN_GUI] : undefined);

describe('module-view port gate', () => {
  for (const [synthType, { build, factory, params }] of Object.entries(OWN_GUI)) {
    it(`${synthType}: its own GUI has a control for every row of the parameter table`, async () => {
      Object.assign(process, { type: 'renderer' }); // see pluginViewsRestWhenIdle.test.ts
      const create = new Function('process', `${readFileSync(`public/${build}.js`, 'utf8')}\nreturn ${factory};`)() as (o: object) => Promise<Record<string, () => number>>;
      const m = await create({ wasmBinary: readFileSync(`public/${build}.wasm`), print: () => {}, printErr: () => {} });
      m._lemus_ui_init();
      expect(m._lemus_ui_get_param_count()).toBe(params.length);
      expect(m._lemus_ui_unmapped_controls()).toBe(0);
    }, 60000);
  }

  // These have a drawn panel too, without the module views
  for (const synthType of [...MODULE_VIEW_SYNTHS, 'MAMEPS1SPU' as const, 'MAMEFZPCM' as const, 'MAMERolandGP' as const,
    'Aeolus' as const, 'MdaEPiano' as const, 'MdaJX10' as const, 'Matrix1000' as const, 'RetroDX7' as const, 'Melodica' as const, 'OpenWurli' as const, 'SetBfree' as const, 'TonewheelOrgan' as const, 'Synare' as const, 'MAMETMS5220' as const]) {
    it(`${synthType}: the Faceplate view is a front panel (drawn <svg>, or the machine's own GUI)`, () => {
      setVibeView('full');
      useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType } as InstrumentConfig] });
      const { container } = render(
        <HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={1} />,
      );
      const panel = ownGui(synthType) ? 'canvas' : 'svg';
      expect(container.querySelectorAll(`${panel}[aria-label$="front panel"]`).length).toBe(1);
    });
  }
});

describe('effect module port gate', () => {
  const effects = [
    ['Clouds', 'clouds', CloudsEditor, CLOUDS_PARAMS as readonly MutableParam[]],
    ['Warps', 'warps', WarpsEditor, WARPS_PARAMS as readonly MutableParam[]],
    ['LemusBbe362', 'bbe362', Bbe362Editor, BBE362_PARAMS as readonly MutableParam[]],
    ['LemusRat', 'lemusRat', LemusRatEditor, RAT_PARAMS as readonly MutableParam[]],
    ['LemusA3630', 'a3630', A3630Editor, A3630_PARAMS as readonly MutableParam[]],
  ] as const;
  for (const [type, route, Editor, params] of effects) {
    it(`${type}: a front panel (drawn, or the unit's own GUI), every parameter named, a MIDI route for each`, () => {
      const effect = { id: `${type}-1`, category: 'wasm', type, enabled: true, wet: 100, parameters: {} } as EffectConfig;
      const { container, getByText } = render(
        <Editor effect={effect} onUpdateParameter={() => undefined} onUpdateWet={() => undefined} />,
      );
      // The unit's own GUI is a picture: the test above proves it has a control for every row.
      const own = ownGui(type);
      expect(container.querySelectorAll(`${own ? 'canvas' : 'svg'}[aria-label$="front panel"]`).length).toBe(1);
      const shown = () => container.innerHTML;
      const inBlend = ['dryWet', 'stereoSpread', 'feedback', 'reverb']; // one knob, chosen by the Mode button
      for (const p of params) if (!own && !inBlend.includes(p.key)) expect(shown(), `faceplate ${p.key}`).toContain(p.label);
      fireEvent.click(getByText('Show Knobs'));
      for (const p of params) expect(shown(), `editor ${p.key}`).toContain(p.label);
      for (const p of params) expect(hasRoute(`${route}.${p.key}`), p.key).toBe(true);
    });
  }

  it('Clouds: the Mode button steps the Blend knob through its four functions', () => {
    const effect = { id: 'c', category: 'wasm', type: 'Clouds', enabled: true, wet: 100, parameters: {} } as EffectConfig;
    const { getByRole } = render(<CloudsEditor effect={effect} onUpdateParameter={() => undefined} onUpdateWet={() => undefined} />);
    for (const label of ['Dry/Wet', 'Stereo Spread', 'Feedback', 'Reverb', 'Dry/Wet']) {
      expect(getByRole('slider', { name: `Blend: ${label}` })).toBeTruthy();
      fireEvent.click(getByRole('button', { name: 'Mode' }));
    }
  });
});
