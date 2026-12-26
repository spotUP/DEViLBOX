/**
 * SynareHardware.tsx - drawn panel for the Synare 3 drum synthesizer (synthType Synare, engine src/engine/SynareSynth).
 * Original drawing in the manner of the Star Instruments Synare 3: the round rubber pad on a black saucer, the knobs in
 * a ring around it. Not a copy of the maker's artwork. The controls are those of the DEViLBOX engine (SynareConfig),
 * every one of them: thoughts/shared/research/synare-parameter-audit-2026-12-26.md.
 *
 * The panel edits the instrument through the store, as the TR-909 panel does: the editor, the pop-out window and the
 * tracker hand a drawn panel instrument.parameters, and the Synare keeps its settings in instrument.synare.
 */
import React, { useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { getToneEngine } from '@engine/ToneEngine';
import { DEFAULT_SYNARE } from '@typedefs/instrument/defaults';
import type { SynareConfig } from '@typedefs/instrument';
import { MODULE_PANEL_HOST, ModulePanel, PanelLabel, PushButton } from './eurorack/ModulePanel';
import { PanelControlView, PanelRow, type PanelControl, type PanelGroup } from './keyboardPanelParts';

type Section = keyof SynareConfig;
const SECTIONS = Object.keys(DEFAULT_SYNARE) as Section[];
/** The stored config over the defaults: a new instrument stores nothing. */
const whole = (stored?: Partial<SynareConfig>): SynareConfig =>
  Object.fromEntries(SECTIONS.map((s) => [s, { ...DEFAULT_SYNARE[s], ...stored?.[s] }])) as unknown as SynareConfig;
const read = (c: SynareConfig, s: Section, field: string): unknown => (c[s] as unknown as Record<string, unknown>)[field];
const write = (c: SynareConfig, s: Section, field: string, value: unknown): Partial<SynareConfig> =>
  ({ [s]: { ...c[s], [field]: value } }) as Partial<SynareConfig>;

/** A panel control and how its number maps to the config. `control.key` is the MIDI route name after `synare.`. */
export interface SynareSpot {
  control: PanelControl;
  get: (c: SynareConfig) => number;
  set: (c: SynareConfig, value: number) => Partial<SynareConfig>;
}

type WithoutDefault<T> = T extends unknown ? Omit<T, 'default'> : never; // each kind on its own: Omit on a union drops their own fields
const spot = (control: WithoutDefault<PanelControl>, get: SynareSpot['get'], set: SynareSpot['set']): SynareSpot =>
  ({ control: { ...control, default: get(DEFAULT_SYNARE) } as PanelControl, get, set });

const knob = (key: string, name: string, label: string, s: Section, field: string, min: number, max: number, unit: string, scale = 1): SynareSpot =>
  spot({ kind: 'knob', key, name, label, min, max, format: (v: number) => `${Math.round(v * scale)}${unit}` },
    (c) => read(c, s, field) as number, (c, v) => write(c, s, field, v));
/** A frequency knob turns in octaves, as the editor's knob does: the control's number is the natural logarithm of the hertz. */
const hertz = (key: string, name: string, label: string, s: Section, field: string, low: number, high: number): SynareSpot =>
  spot({ kind: 'knob', key, name, label, min: Math.log(low), max: Math.log(high), format: (v: number) => `${Math.round(Math.exp(v))} Hz` },
    (c) => Math.log(read(c, s, field) as number), (c, v) => write(c, s, field, Math.exp(v)));
const rocker = (key: string, name: string, label: string, s: Section): SynareSpot =>
  spot({ kind: 'tablet', key, name, label, states: ['Off', 'On'] },
    (c) => (read(c, s, 'enabled') ? 1 : 0), (c, v) => write(c, s, 'enabled', v >= 0.5));
const choice = (key: string, name: string, label: string, s: Section, field: string, values: readonly string[], options: readonly string[]): SynareSpot =>
  spot({ kind: 'select', key, name, label, options },
    (c) => Math.max(0, values.indexOf(read(c, s, field) as string)), (c, v) => write(c, s, field, values[Math.round(v)]));

/** The sixteen knobs of the ring, clockwise from the top. */
// eslint-disable-next-line react-refresh/only-export-components
export const SYNARE_RING: SynareSpot[] = [
  hertz('tune', 'Tune', 'Tune', 'oscillator', 'tune', 40, 1000),
  knob('fine', 'Fine Tune', 'Fine', 'oscillator', 'fine', -100, 100, ' cents'),
  // One knob, as in the editor: at zero the second oscillator is off.
  spot({ kind: 'knob', key: 'osc2Mix', name: 'Oscillator 2 Mix', label: 'Oscillator 2', min: 0, max: 1, format: (v: number) => `${Math.round(v * 100)}%` },
    (c) => (c.oscillator2.enabled ? c.oscillator2.mix : 0),
    (c, v) => ({ oscillator2: { ...c.oscillator2, enabled: v > 0, mix: v } })),
  knob('osc2Detune', 'Oscillator 2 Detune', 'Detune', 'oscillator2', 'detune', -24, 24, ' semitones'),
  knob('sweepAmount', 'Sweep Range', 'Sweep\nRange', 'sweep', 'amount', 0, 48, ' semitones'),
  knob('sweepTime', 'Sweep Time', 'Sweep\nTime', 'sweep', 'time', 10, 1000, ' ms'),
  knob('noiseMix', 'Noise Mix', 'Noise\nMix', 'noise', 'mix', 0, 1, '%', 100),
  knob('noiseColor', 'Noise Color', 'Noise\nColor', 'noise', 'color', 0, 100, ''),
  hertz('filterCutoff', 'Filter Cutoff', 'Cutoff', 'filter', 'cutoff', 20, 10000),
  knob('filterReso', 'Filter Resonance', 'Resonance', 'filter', 'resonance', 0, 100, '%'),
  knob('filterEnvMod', 'Filter Envelope Amount', 'Envelope', 'filter', 'envMod', 0, 100, '%'),
  knob('filterDecay', 'Filter Decay', 'Filter\nDecay', 'filter', 'decay', 10, 2000, ' ms'),
  knob('decay', 'Decay', 'Decay', 'envelope', 'decay', 10, 2000, ' ms'),
  knob('sustain', 'Sustain', 'Sustain', 'envelope', 'sustain', 0, 1, '%', 100),
  knob('lfoRate', 'Modulation Rate', 'Modulation\nRate', 'lfo', 'rate', 0.1, 20, ' Hz'),
  knob('lfoDepth', 'Modulation Depth', 'Modulation\nDepth', 'lfo', 'depth', 0, 100, '%'),
];

const WAVE = choice('wave', 'Oscillator Wave', 'Wave', 'oscillator', 'type', ['square', 'pulse'], ['Square', 'Pulse']);
const SWEEP_ON = rocker('sweepOn', 'Pitch Sweep', 'Sweep', 'sweep');
const LFO_ON = rocker('lfoOn', 'Modulation', 'On', 'lfo');
const NOISE_ON = rocker('noiseOn', 'Noise', 'Noise', 'noise');
const NOISE_TYPE = choice('noiseType', 'Noise Type', 'Type', 'noise', 'type', ['white', 'pink'], ['White', 'Pink']);
const LFO_TARGET = choice('lfoTarget', 'Modulation Target', 'Target', 'lfo', 'target', ['pitch', 'filter', 'both'], ['Pitch', 'Filter', 'Both']);
/** The switches beside the saucer. */
// eslint-disable-next-line react-refresh/only-export-components
export const SYNARE_SWITCHES: SynareSpot[] = [WAVE, SWEEP_ON, LFO_ON, NOISE_ON, NOISE_TYPE, LFO_TARGET];

const group = (title: string, ...spots: SynareSpot[]): PanelGroup => ({ title, controls: spots.map((s) => s.control) });
const ALL = [...SYNARE_RING, ...SYNARE_SWITCHES];

const WIDTH = 1000;
const HEIGHT = 640;
const CX = 500;
const CY = 312;
const RING = 215;
/** The note the pad plays: the tracker's untransposed note. */
const PAD_NOTE = 'C4';

export const SynareHardware: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.synare);
  const config = whole(stored);
  // The store writes once per frame and keeps the last write only: each write carries the whole config as it stands here.
  const configRef = useRef(config);
  useEffect(() => { configRef.current = whole(stored); }, [stored]);
  const [struck, setStruck] = useState(false);

  const parameters = Object.fromEntries(ALL.map((s) => [s.control.key, s.get(config)]));
  const onParamChange = (key: string, value: number) => {
    const target = ALL.find((s) => s.control.key === key);
    if (!target || instrumentId === undefined) return;
    configRef.current = { ...configRef.current, ...target.set(configRef.current, value) };
    useInstrumentStore.getState().updateInstrumentRealtime(instrumentId, { synare: configRef.current });
  };

  const instrument = () => useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
  // Through the engine, the way the instrument list auditions: it makes the voice on first use.
  const hit = () => {
    const inst = instrument();
    if (!inst || struck) return;
    setStruck(true);
    const engine = getToneEngine();
    void engine.ensureInstrumentReady(inst).then(() => engine.triggerNoteAttack(inst.id, PAD_NOTE, Tone.now(), 1, inst));
  };
  const lift = () => {
    const inst = instrument();
    if (!inst || !struck) return;
    setStruck(false);
    getToneEngine().triggerNoteRelease(inst.id, PAD_NOTE, Tone.now(), inst);
  };
  // The editor's reverb throw: 0.3 is the send the instrument starts with.
  const throwTo = (on: boolean) => {
    if (instrumentId !== undefined) getToneEngine().throwInstrumentToEffect(instrumentId, 'Reverb', on ? 0.9 : 0.3);
  };
  const isKey = (e: React.KeyboardEvent) => e.key === 'Enter' || e.key === ' ';
  // A pointer press already held the throw: the click that follows it adds nothing. A key press has no hold.
  const heldByPointer = useRef(false);

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel width={WIDTH} height={HEIGHT} title="Synare 3" subtitle="Drum synthesizer: hit the pad">
        {/* The saucer, its bright rim and the rubber pad. */}
        <circle cx={CX} cy={CY} r={272} fill="#1b1c1f" stroke="#b9bbc0" strokeWidth={4} />
        <g
          role="button" tabIndex={0} aria-label="Play Pad" aria-pressed={struck}
          onPointerDown={hit} onPointerUp={lift} onPointerLeave={lift}
          onKeyDown={(e) => { if (isKey(e)) { e.preventDefault(); hit(); } }}
          onKeyUp={(e) => { if (isKey(e)) lift(); }}
          className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
        >
          <title>Play Pad</title>
          <circle cx={CX} cy={CY} r={150} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
          <circle cx={CX} cy={CY} r={144} fill="#b9bbc0" />
          <circle cx={CX} cy={CY} r={136} fill={struck ? '#3c3d42' : '#2c2d31'} />
          <circle cx={CX} cy={CY} r={96} fill="none" stroke="#44464c" />
          <circle cx={CX} cy={CY} r={52} fill="none" stroke="#44464c" />
        </g>

        {SYNARE_RING.map((s, i) => {
          const angle = ((i + 0.5) / SYNARE_RING.length) * 2 * Math.PI - Math.PI / 2;
          return (
            <PanelControlView
              key={s.control.key} control={s.control} prefix="synare" inverse
              x={Math.round(CX + RING * Math.cos(angle))} y={Math.round(CY + RING * Math.sin(angle)) - 8}
              parameters={parameters} onParamChange={onParamChange}
            />
          );
        })}

        <PanelRow groups={[group('Oscillator', WAVE)]} x={40} y={190} prefix="synare" parameters={parameters} onParamChange={onParamChange} />
        <PanelRow groups={[group('Sweep', SWEEP_ON), group('Modulation', LFO_ON)]} x={40} y={430} titleRise={58} prefix="synare" parameters={parameters} onParamChange={onParamChange} />
        <PanelRow groups={[group('Noise', NOISE_ON, NOISE_TYPE)]} x={800} y={190} titleRise={58} prefix="synare" parameters={parameters} onParamChange={onParamChange} />
        <PanelRow groups={[group('Modulation', LFO_TARGET)]} x={808} y={430} titleRise={58} prefix="synare" parameters={parameters} onParamChange={onParamChange} />

        {/* Held: the reverb send opens. A key press or click gives a half-second throw. */}
        <PushButton
          cx={105} cy={566} label="Reverb Throw" detail="Reverb Throw: hold to send the drum into the reverb"
          onPress={() => { heldByPointer.current = true; throwTo(true); }} onRelease={() => throwTo(false)}
          onClick={() => {
            if (heldByPointer.current) { heldByPointer.current = false; return; }
            throwTo(true);
            window.setTimeout(() => throwTo(false), 500);
          }}
        />
        <PanelLabel x={105} y={596} text="Reverb Throw" />
      </ModulePanel>
    </div>
  );
};
