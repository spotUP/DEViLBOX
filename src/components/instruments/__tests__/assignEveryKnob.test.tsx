import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import React from 'react';

interface Dial { label?: string; paramKey?: string; modulationLane?: string; value: number; min: number; max: number; logarithmic?: boolean; disabled?: boolean; onChange: (v: number) => void }
const { dials } = vi.hoisted(() => ({ dials: new Map<object, { props: Dial; lane: string | null }>() }));
vi.mock('@components/controls/Knob', async (original) => {
  const { Knob: Real } = await original<{ Knob: React.FC<Dial> }>();
  const { KnobChooserContext } = await import('@components/controls/knobChoice');
  const { useContext, useEffect, useRef, createElement } = await import('react');
  return { Knob: (props: Dial) => {
    const key = useRef({}).current;
    const name = props.modulationLane ?? props.paramKey;
    dials.set(key, { props, lane: (name && useContext(KnobChooserContext)?.find(name)?.parameter) || null });
    useEffect(() => () => { dials.delete(key); }, [key]);
    return createElement(Real, props);
  } };
});
vi.mock('@/components/tracker/PatternEditorCanvas', () => ({ PatternEditorCanvas: () => null }));
vi.mock('@/engine/ToneEngine', () => {
  const anything: unknown = new Proxy(() => anything, { get: (_t, key) => (key === 'instruments' ? new Map() : key === 'instancesOf' ? () => [] : key === 'then' || typeof key === 'symbol' ? undefined : () => null) });
  return { getToneEngine: () => anything };
});

import { UnifiedInstrumentEditor } from '@/components/instruments/editors/UnifiedInstrumentEditor';
import { useModulationAssign } from '@/components/instruments/modulation/modulationAssign';
import { storedKnob } from '@engine/modulation/modulationState';
import { modulationTargets } from '@/hooks/useInstrumentModulators';
import { applySynthTypeDefaults } from '@stores/instrument/synthTypeDefaults';
import { buildInstrumentConfig, useInstrumentStore } from '@stores/useInstrumentStore';
import { useUIStore } from '@stores/useUIStore';
import type { SynthType } from '@typedefs/instrument';

const stored = () => useInstrumentStore.getState().instruments[0];
beforeEach(() => { vi.stubGlobal('fetch', () => new Promise(() => {})); vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); useModulationAssign.setState({ assigning: null, shown: {} }); useUIStore.getState().setModulationPanelOpen(true); });
afterEach(() => { cleanup(); dials.clear(); vi.unstubAllGlobals(); });
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

const TYPES: SynthType[] = [
  'Buzz3o3', 'Buzz3o3DF', 'V2', 'SpaceLaser', 'Synare', 'Synth', 'Organ', 'DubSiren', 'Sam', 'GranularSynth',
  // Panels drawn from a layout, for a synth whose values are not Tone parameters.
  'OPL3', 'OpenWurli', 'Wavetable',
  // Furnace chip panels: FM operators, the ESFM detune, the C64 filter and duty.
  'Furnace', 'FurnaceESFM', 'FurnaceSID6581',
  // Generic chip controls, and a machine from each Buzz editor file that has an assignable value.
  'MAMECMI', 'MAMEHC55516', 'Buzz4FM2F', 'BuzzDynamite6', 'BuzzFreqBomb',
  'Sfizz', 'SoundMonSynth', 'SidMon1Synth', 'FredSynth', 'RobHubbardSynth', 'DavidWhittakerSynth', 'JamCrackerSynth',
  'HivelySynth', 'PinkTrombone', 'DECtalk', 'GTUltraSynth',
  'BuzzM3', 'BuzzM4', 'PieceWasmSynth', 'Narrator', 'D50', 'WaveSabreSynth', 'WaveSabreFalcon' as SynthType, 'OidosSynth',
  'UpRoughSoftsynth', 'Sid303' as SynthType, 'VL1', 'V2Speech', 'BuzzTrilok',
];

it.each(TYPES)('Assign marks every knob of %s that turns an assignable value', { timeout: 120_000 }, async (type) => {
  const built = buildInstrumentConfig(0, { synthType: type });
  applySynthTypeDefaults(built, type, false);
  // Effect sections that are off hide their knobs.
  if (built.spaceLaser) { built.spaceLaser.delay.enabled = true; built.spaceLaser.reverb.enabled = true; }
  if (built.furnace?.c64) built.furnace.c64.toFilter = true;
  if (built.jamCracker) built.jamCracker.isAM = true;
  useInstrumentStore.setState({ instruments: [] });
  useInstrumentStore.getState().createInstrument(built);
  const targets = modulationTargets(stored());
  const Editor = () => <UnifiedInstrumentEditor instrument={useInstrumentStore((s) => s.instruments[0])} onChange={(u) => useInstrumentStore.getState().updateInstrument(stored().id, u)} />;
  await act(async () => { render(<Editor />); });
  // A drawn front panel that opens by default holds faders of its own: this test turns the knob view.
  const toKnobs = document.querySelector('[title="Switch to Simple Controls"]');
  if (toKnobs) fireEvent.click(toKnobs.querySelector('button') ?? toKnobs);
  const isMacro = (d: { props: Dial }) => !!d.props.paramKey?.startsWith('macro.');
  await vi.waitFor(() => { expect([...dials.values()].some((d) => !isMacro(d))).toBe(true); }, { timeout: 20_000 });
  await wait(100);
  fireEvent.click(screen.getByText('Add LFO'));
  act(() => { useModulationAssign.getState().assign(stored().id, 'lfo1'); });

  const rest = stored();
  const unmarked: string[] = [];
  const wrong: string[] = [];
  const seen = new Set<object>();
  let checked = 0;
  const tabs = [...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent);
  for (const tab of tabs.length ? tabs : [null]) {
    const button = [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === tab);
    if (button) { fireEvent.click(button); await wait(50); }
    for (const key of [...dials.keys()]) {
      const dial = dials.get(key);
      if (!dial || seen.has(key) || isMacro(dial) || dial.props.disabled) continue;
      seen.add(key);
      const moved = new Set<string>();
      // The first turn of a panel also stores its defaults: compare with the state after a turn to the same value.
      act(() => { dials.get(key)?.props.onChange(dial.props.value); });
      await wait(20);
      const base = stored();
      for (const v of [dial.props.min, (dial.props.min + dial.props.max) / 2, dial.props.max]) {
        act(() => { dials.get(key)?.props.onChange(v); });
        await wait(20);
        for (const t of targets) if (storedKnob(t.parameter, base) !== storedKnob(t.parameter, stored())) moved.add(t.parameter);
        act(() => { useInstrumentStore.setState({ instruments: [base] }); });
      }
      act(() => { useInstrumentStore.setState({ instruments: [rest] }); });
      if (!moved.size) continue;
      checked++;
      const what = `${dial.props.label} turns ${[...moved].join(', ')}`;
      if (!dial.lane) unmarked.push(what);
      else if (!moved.has(dial.lane)) wrong.push(`${what}, marked as ${dial.lane}`);
    }
  }
  expect({ unmarked, wrong }).toEqual({ unmarked: [], wrong: [] });
  expect(checked).toBeGreaterThan(0);
});
