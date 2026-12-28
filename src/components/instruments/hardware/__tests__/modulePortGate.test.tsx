// Port gate (owner 2026-12-17: "i need to be able to trust you doing full complete ports").
// Every module-view synth must show a drawn faceplate, never a knob grid: the Faceplate view
// renders a front-panel <svg> (ModulePanel: aria-label "... front panel"); icon SVGs do not count. The per-control inventory lives in
// thoughts/shared/research/<name>-parameter-audit-<date>.md (skill synth-port, step 0 and 9).
import { beforeAll, describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { HardwareUIWrapper } from '../HardwareUIWrapper';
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
import { hasRoute } from '@/midi/performance/parameterRouter';
import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';

beforeAll(preloadPackagePanels, 120_000);
afterEach(() => { cleanup(); setVibeView('editor'); });

describe('module-view port gate', () => {
  // The PlayStation SPU has a drawn panel too, without the module views
  for (const synthType of [...MODULE_VIEW_SYNTHS, 'MAMEPS1SPU' as const, 'MAMEFZPCM' as const, 'MAMERolandGP' as const,
    'Aeolus' as const, 'MdaEPiano' as const, 'MdaJX10' as const, 'Melodica' as const, 'OpenWurli' as const, 'SetBfree' as const, 'TonewheelOrgan' as const, 'Synare' as const, 'MAMETMS5220' as const]) {
    it(`${synthType}: the Faceplate view is a drawn panel (front-panel <svg>)`, () => {
      setVibeView('full');
      useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType } as InstrumentConfig] });
      const { container } = render(
        <HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={1} />,
      );
      expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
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
    it(`${type}: a drawn panel, every parameter named in both views, a MIDI route for each`, () => {
      const effect = { id: `${type}-1`, category: 'wasm', type, enabled: true, wet: 100, parameters: {} } as EffectConfig;
      const { container, getByText } = render(
        <Editor effect={effect} onUpdateParameter={() => undefined} onUpdateWet={() => undefined} />,
      );
      expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
      const shown = () => container.innerHTML;
      const inBlend = ['dryWet', 'stereoSpread', 'feedback', 'reverb']; // one knob, chosen by the Mode button
      for (const p of params) if (!inBlend.includes(p.key)) expect(shown(), `faceplate ${p.key}`).toContain(p.label);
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
