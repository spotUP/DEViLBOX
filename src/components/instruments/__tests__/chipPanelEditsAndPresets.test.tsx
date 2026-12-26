/**
 * Apple Sound Chip, "fail and there are no preset instruments": in the add-instrument dialog each knob turn threw away
 * the other knobs and the preset, and in the synth strip the Chip Presets buttons stored a key nothing reads. Later: "we still have two preset selectors".
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const { engine, panel, strip } = vi.hoisted(() => ({
  engine: new Proxy({} as Record<string, unknown>, { get: (made, key: string) => (made[key] ??= vi.fn()) }),
  panel: {} as { instrument?: InstrumentConfig; onChange?: (u: Partial<InstrumentConfig>) => void },
  strip: {} as { onLoadPreset?: (program: number) => void; onParamChange?: (key: string, value: number) => void },
}));
vi.mock('@components/instruments/editors', async (original) => ({
  ...(await original<object>()),
  UnifiedInstrumentEditor: (props: typeof panel) => { Object.assign(panel, props); return null; },
}));
vi.mock('@components/instruments/controls/ChipSynthControls', () => ({
  ChipSynthControls: (props: typeof strip) => { Object.assign(strip, props); return <div>chip panel</div>; },
}));

vi.mock('@engine/ToneEngine', async (original) => ({ ...(await original<object>()), getToneEngine: () => engine }));
vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<object>()),
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
vi.mock('@components/instruments/shared', async (original) => ({ ...(await original<object>()), TestKeyboard: () => null }));

import { EditInstrumentModal } from '@components/instruments/EditInstrumentModal';
import { SynthControlsRouter } from '@components/tracker/SynthControlsRouter';
import { SynthTypeDispatcher } from '@components/instruments/editors/SynthTypeDispatcher';
import { PresetDropdown } from '@components/instruments/presets/PresetDropdown';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { ToneEngine } from '@engine/ToneEngine';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { ASCSynth } from '@engine/asc/ASCSynth';
import { FACTORY_PRESETS } from '@constants/factoryPresets';
import { MAME_CHIP_PRESETS } from '@constants/mameChipPresets';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { ASC_PRESETS } from '@engine/asc/ascPresets';
import { CMI_PRESETS } from '@constants/cmiPresets';
import { applyChipParameters } from '@engine/registry/sdk/mame';
import { InstrumentKnobPanel } from '@components/tracker/InstrumentKnobPanel';

const asc = (parameters: Record<string, unknown>) =>
  ({ id: 1, name: 'x', type: 'synth', synthType: 'MAMEASC', volume: -12, pan: 0, effects: [], parameters }) as unknown as InstrumentConfig;
beforeEach(() => {
  vi.spyOn(ToneEngine, 'getInstance').mockReturnValue(engine as unknown as ToneEngine);
  vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('a new Apple Sound Chip instrument', () => {
  it('keeps every knob turned in the add dialog, and its preset', async () => {
    render(<EditInstrumentModal isOpen onClose={() => {}} createMode />);
    await waitFor(() => expect(panel.instrument).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: 'Apple Sound' } });
    fireEvent.click(screen.getAllByRole('button').find((b) => /ASC|Apple Sound/.test(b.textContent ?? ''))!);
    await waitFor(() => expect(panel.instrument!.synthType).toBe('MAMEASC'));
    for (const [key, value] of [['attack', 1], ['release', 1.5], ['waveform', 3]] as const) {
      act(() => panel.onChange!({ parameters: { [key]: value } }));
    }
    expect(panel.instrument!.parameters).toMatchObject({ _program: ASC_PRESETS[0].parameters!._program, attack: 1, release: 1.5, waveform: 3 });
  });
});

describe('the synth strip', () => {
  const show = async (parameters: Record<string, unknown>) => {
    useInstrumentStore.setState({ instruments: [asc(parameters)] });
    const { updateInstrumentRealtime } = useInstrumentStore.getState();
    render(<SynthControlsRouter instrument={useInstrumentStore.getState().instruments[0]} onUpdate={(u) => updateInstrumentRealtime(1, u)} fallback={null} />);
    await screen.findByText('chip panel');
  };
  const stored = () => useInstrumentStore.getState().instruments[0].parameters as Record<string, unknown>;

  it('a chip preset is stored, moves the knobs and reaches the chip', async () => {
    await show({ _program: 0, waveform: 0, attack: 1 });
    strip.onLoadPreset!(3);
    await waitFor(() => expect(stored()).toMatchObject({ _program: 3, waveform: 3 }));
    expect(stored().attack).toBeLessThan(0.001);
    expect(engine.loadMAMEChipPreset).toHaveBeenCalledWith(1, 3);
  });

  it('two knobs turned within one frame are both stored', async () => {
    await show({ _program: 0 });
    strip.onParamChange!('attack', 1);
    strip.onParamChange!('release', 1.5);
    await waitFor(() => expect(stored()).toMatchObject({ _program: 0, attack: 1, release: 1.5 }));
  });
});

describe('the instrument editor', () => {
  it('sends an edited knob after the program when it is opened again', () => {
    const load = engine.loadMAMEChipPreset as Mock;
    const send = engine.updateMAMEChipParam as Mock;
    load.mockClear();
    send.mockClear();
    const nothing = () => undefined;
    const later = async () => undefined;
    render(<SynthTypeDispatcher
      editorMode={'generic'} instrument={asc({ _program: 3, attack: 1 })} handleChange={nothing} onChange={nothing}
      vizMode="oscilloscope" setVizMode={nothing} uiMode="simple" setUIMode={nothing} vstUiMode="custom" setVstUiMode={nothing}
      isBaked={false} isBaking={false} handleBake={later} handleBakePro={later} handleUnbake={nothing}
    />);
    const last = send.mock.calls.map((c) => c[1] === 'attack' && c[2] === 1).lastIndexOf(true);
    expect(load).toHaveBeenCalledWith(1, 3);
    expect(send.mock.invocationCallOrder[last]).toBeGreaterThan(load.mock.invocationCallOrder.at(-1)!);
  });
});

describe('chip presets in the preset list', () => {
  it('every chip synth lists all of its presets, except the one no engine plays', () => {
    const count = (list: Array<{ synthType?: string }>) => list.reduce<Record<string, number>>((n, p) => ({ ...n, [p.synthType!]: (n[p.synthType!] ?? 0) + 1 }), {});
    const listed = count(FACTORY_PRESETS as Array<{ synthType?: string }>);
    const missing = Object.entries(count(MAME_CHIP_PRESETS as Array<{ synthType?: string }>)).filter(([type, n]) => (listed[type] ?? 0) < n).map(([type]) => type);
    expect(missing).toEqual(['MAMESWP20']);
  });

  it('the header list of the Apple Sound Chip shows its sounds', async () => {
    render(<PresetDropdown synthType="MAMEASC" onChange={() => {}} />);
    fireEvent.click(screen.getAllByRole('button')[0]);
    expect(await screen.findByText('ASC Bell')).toBeTruthy();
    expect(screen.getByText('ASC Click Percussion')).toBeTruthy();
  });

  it('every program built into a chip is in the normal list, under a name of its own', () => {
    const lost = Object.values(CHIP_SYNTH_DEFS).filter((d) => !['MAMEASC', 'CZ101', 'MAMETMS5220', 'MAMESWP20'].includes(d.synthType))
      .flatMap((d) => Array.from({ length: d.presetCount }, (_, program) => ({ d, program })))
      .filter(({ d, program }) => !FACTORY_PRESETS.some((p) => p.synthType === d.synthType
        && JSON.stringify(Object.entries(p.parameters ?? {}).sort()) === JSON.stringify(Object.entries({ _program: program, ...d.presetParameters?.(program) }).sort())))
      .map(({ d, program }) => `${d.synthType} ${program}`);
    expect(lost).toEqual([]);
    const names = FACTORY_PRESETS.filter((p) => p.synthType! in CHIP_SYNTH_DEFS).map((p) => `${p.synthType} ${p.name}`);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });

  // "a chosen preset wins over an earlier knob turn": the choice stored only its program, and the old knob was sent after it
  it.each([
    ['MAMEAstrocade', { noise_am: 0, noise_vol: 3, vibrato_depth: 60, volume: 0.3 }, { _program: 7, noise_am: 1, noise_vol: 255, vibrato_depth: 0, volume: 0.3 }],
    ['MAMEMSM5232', { attack_rate: 0, noise_enable: 1, arm_mode: 1 }, { _program: 4, attack_rate: 7, decay_rate: 2, noise_enable: 0, arm_mode: 0 }],
    ['MAMEYMOPQ', { algorithm: 7, op1_multiple: 1 }, { _program: 7, algorithm: 1, op1_multiple: 5, op4_total_level: 0 }],
  ] as const)('%s: a preset chosen after a knob turn is what the panel shows and the chip plays', (synthType, turned, expected) => {
    const program = expected._program;
    const wanted = FACTORY_PRESETS.find((p) => p.synthType === synthType && p.parameters?._program === program)!;
    useInstrumentStore.setState({ instruments: [{ ...asc({ _program: 0, ...turned }), synthType: synthType as SynthType }] });
    render(<PresetDropdown synthType={synthType as SynthType} onChange={(u) => useInstrumentStore.getState().updateInstrument(1, u)} />);
    fireEvent.click(screen.getAllByRole('button')[0]);
    fireEvent.click(screen.getByText(wanted.name!));
    const chosen = useInstrumentStore.getState().instruments[0];
    expect(chosen.parameters).toMatchObject(expected);
    const sent: Record<string, number> = {};
    applyChipParameters({ setParam: (key, value) => { sent[key] = value; }, loadPreset: () => {} }, chosen);
    const { _program, ...knobs } = expected;
    expect(sent).toMatchObject(knobs);
  });

  it('every knob value of a built-in program fits a knob of its chip, and all programs of a chip set the same knobs', () => {
    const wrong: string[] = [];
    for (const def of Object.values(CHIP_SYNTH_DEFS)) {
      if (!def.presetParameters) continue;
      const knobs = new Map([
        ...def.parameters.map((k) => [k.key, k] as const),
        ...Array.from({ length: def.operatorCount ?? 0 }, (_, op) => (def.operatorParams ?? []).map((k) => [`op${op + 1}_${k.key}`, k] as const)).flat(),
      ]);
      const first = Object.keys(def.presetParameters(0)).sort().join();
      for (let program = 0; program < def.presetCount; program++) {
        const values = def.presetParameters(program);
        if (Object.keys(values).sort().join() !== first) wrong.push(`${def.synthType} ${program}: other knobs`);
        for (const [key, value] of Object.entries(values).filter(([k]) => k !== '_program')) {
          const knob = knobs.get(key);
          if (!knob || !(value >= (knob.min ?? 0) && value <= (knob.max ?? 1))) wrong.push(`${def.synthType} ${program}: ${key} ${value}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('every Fairlight patch the panel listed is in the normal list', () => {
    expect(CMI_PRESETS.filter((c) => !FACTORY_PRESETS.some((p) => p.synthType === 'MAMECMI'
      && Object.entries(c.params).every(([key, value]) => (p.parameters as Record<string, unknown>)[key] === value))).map((c) => c.name)).toEqual([]);
  });

  it('every voice of the Roland SA pianos is in the normal list', () => {
    const voices = CHIP_SYNTH_DEFS.MAMERSA.parameters.find((p) => p.key === 'preset')!.options!;
    expect(voices.filter((v) => !FACTORY_PRESETS.some((p) => p.synthType === 'MAMERSA' && p.name === v.label && (p.parameters as Record<string, unknown>).preset === v.value))).toEqual([]);
  });

  it('no chip panel has a preset selector of its own', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]')));
    const { ChipSynthControls } = await vi.importActual<typeof import('@components/instruments/controls/ChipSynthControls')>('@components/instruments/controls/ChipSynthControls');
    const { CMIControls } = await import('@components/instruments/controls/CMIControls');
    const own: string[] = [];
    for (const type of Object.keys(CHIP_SYNTH_DEFS) as SynthType[]) {
      useInstrumentStore.setState({ instruments: [{ ...asc({}), synthType: type }], currentInstrumentId: 1 });
      const Panel = type === 'MAMECMI' ? CMIControls : ChipSynthControls;
      const { container, unmount } = render(<Panel synthType={type} parameters={{}} instrumentId={1} onParamChange={() => {}} onLoadPreset={() => {}} />);
      if (/preset/i.test(container.textContent ?? '')) own.push(type);
      unmount();
    }
    vi.unstubAllGlobals();
    expect(own).toEqual([]);
  });

  it('the strip has the normal list in its header, and a choice reaches the instrument', async () => {
    useInstrumentStore.setState({ instruments: [asc({ _program: 0, attack: 1 })], currentInstrumentId: 1 });
    const { container } = render(<InstrumentKnobPanel />);
    await waitFor(() => expect(container.querySelector('.lucide-music')).toBeTruthy());
    fireEvent.click(container.querySelector('.lucide-music')!.closest('button')!);
    fireEvent.click(await screen.findByText('ASC Bell'));
    await waitFor(() => expect(useInstrumentStore.getState().instruments[0].parameters).toMatchObject({ _program: 6, waveform: 6, octave: 2, attack: 0.0005 }));
  });
});

it('a key-off without a config (Polyphonic off) reaches the chip with its note and a real time', () => {
  const offs: Array<{ note: number; time: number }> = [];
  const synth = Object.assign(new ASCSynth(), {
    _isReady: true, romLoaded: true, workletNode: { port: { postMessage: (m: { type: string; note: number; time: number }) => { if (m.type === 'noteOff') offs.push(m); } } },
  });
  synth.triggerAttack('C-4', 0);
  synth.triggerAttack('E-4', 0);
  const played = {
    getInstrumentKey: () => 1, instrumentSynthTypes: new Map([[1, 'MAMEASC']]), instruments: new Map([[1, synth]]),
    releaseAfterRetry: () => false, getSafeTime: () => 2,
  };
  ToneEngine.prototype.releaseNote.call(played as unknown as ToneEngine, 1, 'C-4');
  expect(offs).toEqual([{ type: 'noteOff', note: 60, time: 2 }]);
});
