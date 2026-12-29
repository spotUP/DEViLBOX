/**
 * Panel.tsx - drawn front panel of the Pro-One, the Pro-One circuit emulation of the lemus project.
 * Laid out from the upstream measurement of the real unit (lemus machines/proone/docs/panel.json, millimetres, here
 * two units a millimetre): black plate with white keylines round each section, wooden cheeks, the wheels left of
 * the 37 keys. The rear of the unit (POWER and the seven jacks) is drawn as a strip along the top.
 * Original drawing, no maker artwork and no brand marks. Not affiliated with Sequential.
 *
 * One control per row of thoughts/shared/research/lemus-proone-parameter-audit-2026-12-28.md. Names, ranges and
 * choices come from machine.ts, as those of Controls.tsx, the other view of the same config. The panel writes the instrument through the
 * store itself: the config is an array (`instrument.lemus.params`), not the flat record the wrapper hands a panel.
 */
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { PackagePanelProps, PackageParam } from '@engine/registry/SynthDescriptor';
import { MODULE_PANEL_HOST, ModulePanel, PanelLabel, Jack, PANEL_TEXT } from '@components/instruments/hardware/eurorack/ModulePanel';
import { EurorackKnob } from '@components/instruments/hardware/eurorack/EurorackKnob';
import { usePanelDrag } from '@components/instruments/hardware/eurorack/usePanelDrag';
import { RealDefs, RealSurface, RealRocker, RealScrew, RealSlide, RealLamp, realKnob } from '@components/instruments/hardware/realParts';
import { KeyBed } from '@components/instruments/hardware/keyboardPanelParts';
import { lemusValues } from '../lemus-shared/machine';
import { useLemusLive } from '../lemus-shared/useLemusLive';
import { PRO_ONE as MACHINE } from './machine';

const PARAMS = new Map<string, PackageParam>(MACHINE.params.map((p) => [p.key, p]));
const INDEX = new Map<string, number>(MACHINE.params.map((p, i) => [p.key, i]));

/** Units a millimetre, and the height of the rear strip above the panel */
const S = 2;
const REAR = 96;
const WIDTH = 653 * S;
const HEIGHT = 417 * S + REAR;
const X = (mm: number): number => mm * S;
const Y = (mm: number): number => mm * S + REAR;
const PRINT = '#f3f1ec';
const PLATE = '#161719';
const KNOB = realKnob({ cap: 'metal' });
const LINE = PANEL_TEXT.label + 1;

type Place = [key: string, x: number, y: number, label: string, below?: boolean];

/** [key, x mm, y mm, legend] */
const KNOBS: Place[] = [
  ['mod_fenv', 52.1, 52.9, 'Filter\nEnvelope'], ['mod_oscb', 52.2, 110.1, 'Oscillator B'], ['mod_lfo', 52.1, 167.3, 'LFO'],
  ['osca_freq', 147.5, 53.2, 'Frequency'], ['osca_pw', 261.5, 53.2, 'Pulse Width'],
  ['mix_a', 325.2, 53.3, 'Oscillator A'], ['mix_b', 363.2, 53.2, 'Oscillator B'], ['mix_noise', 401.3, 53.2, 'Noise /\nExternal'],
  ['cutoff', 447.3, 53.1, 'Cutoff'], ['resonance', 485.4, 53.0, 'Resonance'], ['filt_env', 523.5, 53.1, 'Envelope\nAmount'], ['filt_kbd', 561.5, 53.0, 'Keyboard\nAmount'],
  ['filt_a', 447.4, 110.4, 'Attack'], ['filt_d', 485.3, 110.3, 'Decay'], ['filt_s', 523.5, 110.2, 'Sustain'], ['filt_r', 561.8, 110.2, 'Release'],
  ['oscb_freq', 147.4, 110.2, 'Frequency'], ['oscb_pw', 280.4, 110.3, 'Pulse Width'], ['glide', 372.6, 110.2, 'Rate'],
  ['lfo_freq', 147.5, 167.4, 'Frequency'],
  ['amp_a', 447.4, 167.4, 'Attack'], ['amp_d', 485.4, 167.4, 'Decay'], ['amp_s', 523.6, 167.3, 'Sustain'], ['amp_r', 561.8, 167.4, 'Release'],
  ['tune', 607.8, 110.2, 'Master Tune'], ['volume', 607.8, 167.2, 'Volume'],
];
const ROTARIES: Place[] = [['osca_octave', 185.4, 53.0, 'Octave'], ['oscb_octave', 185.4, 110.0, 'Octave']];
/** [key, x mm, y mm, legend, legend under the switch]. The legends of neighbours alternate over and under, as the switches stand 18 mm apart. */
const SLIDES: Place[] = [
  ['route_fenv', 80.8, 53.1, ''], ['route_oscb', 80.8, 110.3, ''], ['route_lfo', 80.8, 167.4, ''],
  ['dest_osca_freq', 106.2, 43.6, 'Oscillator A\nFrequency'], ['dest_osca_pw', 106.1, 77.0, 'Oscillator A\nPulse Width'],
  ['dest_oscb_freq', 106.2, 110.3, 'Oscillator B\nFrequency'], ['dest_oscb_pw', 106.1, 143.7, 'Oscillator B\nPulse Width'], ['dest_filter', 106.2, 176.8, 'Filter'],
  ['osca_saw', 214.4, 53.2, 'Sawtooth'], ['osca_pulse', 233.0, 53.2, 'Pulse', true], ['osca_sync', 290.1, 53.2, 'Sync'],
  ['oscb_saw', 214.7, 110.3, 'Sawtooth'], ['oscb_tri', 233.2, 110.3, 'Triangle', true], ['oscb_pulse', 252.1, 110.4, 'Pulse'],
  ['oscb_lofreq', 309.5, 110.3, 'Low\nFrequency'], ['oscb_kybd', 328.0, 110.3, 'Keyboard', true], ['glide_auto', 401.4, 110.3, 'Auto'],
  ['lfo_saw', 176.1, 167.4, 'Sawtooth'], ['lfo_tri', 195.2, 167.4, 'Triangle', true], ['lfo_square', 214.2, 167.4, 'Square'],
  ['seq', 249.5, 167.3, ''], ['record', 274.8, 167.3, 'Record'], ['arp', 312.8, 167.3, ''],
  ['retrig', 350.6, 167.3, 'Retrigger'], ['repeat', 376.1, 167.3, 'Repeat /\nExternal', true], ['drone', 401.5, 167.3, 'Drone'],
];
/** Switches whose two outer positions are printed over and under them in place of one legend */
const ENDS: Record<string, [string, string]> = {
  route_fenv: ['Wheel', 'Direct'], route_oscb: ['Wheel', 'Direct'], route_lfo: ['Wheel', 'Direct'], seq: ['1', '2'], arp: ['Up', 'Up-Down'],
};
/** The white keylines: [name, centre x mm, centre y mm, width mm, height mm] */
const BOXES: Array<[string, number, number, number, number]> = [
  ['Modulation', 76.2, 110.3, 91.7, 176.9], ['Oscillator A', 212.9, 54.3, 172.3, 50.2], ['Mixer', 362.9, 54.4, 116.7, 50.0],
  ['Filter', 504.8, 83.3, 155.7, 107.1], ['Oscillator B', 232.0, 111.4, 210.3, 49.7], ['Glide', 382.2, 111.5, 61.7, 49.7],
  ['LFO', 174.5, 168.5, 94.6, 50.3], ['Sequencer', 263.0, 168.6, 45.3, 50.3], ['Arpeggiator', 311.3, 168.7, 40.4, 50.3],
  ['Mode', 379.2, 168.8, 84.1, 50.5], ['Amplifier', 505.0, 169.3, 155.8, 50.8],
];
/** The seven calibration trimmers behind their holes: factory settings, not modelled upstream, drawn without function. */
const TRIMMERS: Array<[number, number]> = [[118.3, 69.7], [124.4, 94.6], [160.4, 76.9], [118.9, 127.2], [124.4, 152.3], [160.8, 134.2], [309.7, 39.1]];
/** The rear jacks, left to right as seen from the front. None is connected upstream, so none can be patched. */
const JACKS: Array<[label: string, x: number, legend: string]> = [
  ['Control Voltage In', 146.75, 'Control\nVoltage In'], ['Gate / Clock In', 184.75, 'Gate /\nClock In'], ['Control Voltage Out', 234.25, 'Control\nVoltage Out'],
  ['Gate Out', 271.75, 'Gate Out'], ['Filter Control Voltage In', 321.25, 'Filter Control\nVoltage In'], ['Audio In', 371.25, 'Audio In'], ['Audio Out', 422.25, 'Audio Out'],
];

const isPress = (e: React.KeyboardEvent): boolean => e.key === 'Enter' || e.key === ' ';
const FOCUS = 'opacity-0 group-focus-visible:opacity-100';

/** A slide switch of two or three positions. On is the upper position; other choices read downward in table order. */
const Slide: React.FC<{ cx: number; cy: number; param: PackageParam; value: number; onChange: (value: number) => void }> = ({ cx, cy, param, value, onChange }) => {
  const choices = param.choices ?? [];
  const last = choices.length - 1;
  const onOff = choices[1] === 'On' && last === 1;
  const height = last === 2 ? 38 : 25;
  const move = (down: number) => onChange(Math.min(last, Math.max(0, value + (onOff ? -down : down))));
  return (
    <g
      role="slider" tabIndex={0} aria-label={param.name} aria-orientation="vertical"
      aria-valuemin={0} aria-valuemax={last} aria-valuenow={value} aria-valuetext={choices[value]}
      data-param={param.key}
      onClick={() => onChange((value + 1) % choices.length)}
      onKeyDown={(e) => {
        if (isPress(e)) onChange((value + 1) % choices.length);
        else if (e.key === 'ArrowDown') move(1);
        else if (e.key === 'ArrowUp') move(-1);
        else return;
        e.preventDefault();
      }}
      className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
    >
      <title>{`${param.name}: ${choices[value]}`}</title>
      <rect x={cx - 12} y={cy - height / 2 - 5} width={24} height={height + 10} rx={3} fill="none" stroke="currentColor" strokeWidth={2} className={FOCUS} />
      <RealSlide x={cx - 7.5} y={cy - height / 2} width={15} height={height} position={onOff ? 1 - value : value / last} />
    </g>
  );
};

/** A performance wheel in its slot: up is more. The pitch wheel springs back to its centre when let go. */
const Wheel: React.FC<{ cx: number; cy: number; param: PackageParam; value: number; onChange: (value: number) => void; spring?: boolean }> = ({ cx, cy, param, value, onChange, spring = false }) => {
  const span = param.max - param.min;
  const rest = (param.def - param.min) / span;
  const { shown, handlers } = usePanelDrag({
    turn: (value - param.min) / span, onTurn: (turn) => onChange(param.min + turn * span), defaultTurn: rest,
    keyStep: 0.02, shiftStep: 0.1, paramKey: `lemus.${param.key}`, travel: (element) => element.getBoundingClientRect().height,
  });
  const release = (e: React.PointerEvent) => { handlers.onPointerUp(e); if (spring) onChange(param.def); };
  const width = 17, height = 124;
  const text = (param.min + shown * span).toFixed(2);
  return (
    <g
      role="slider" tabIndex={0} aria-label={param.name} aria-orientation="vertical"
      aria-valuemin={param.min} aria-valuemax={param.max} aria-valuenow={param.min + shown * span} aria-valuetext={text}
      data-param={param.key}
      {...handlers} onPointerUp={release}
      className="group text-accent-primary focus:outline-none" style={{ cursor: 'ns-resize', touchAction: 'none' }}
    >
      <title>{`${param.name}: ${text}`}</title>
      <rect x={cx - width / 2 - 5} y={cy - height / 2 - 5} width={width + 10} height={height + 10} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className={FOCUS} />
      <RealSlide x={cx - width / 2} y={cy - height / 2} width={width} height={height} position={1 - shown} color="#3a3b3e" />
    </g>
  );
};

const legendY = (text: string, cy: number, half: number, below: boolean): number =>
  below ? cy + half + 15 : cy - half - 7 - (text.split('\n').length - 1) * LINE;

export const ProOnePanel: React.FC<PackagePanelProps> = ({ instrumentId }) => {
  const stored = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.lemus);
  const values = lemusValues(MACHINE, stored?.params);
  // The store writes once per frame and keeps the last write only: each write carries the whole config as it stands here.
  const configRef = useRef({ ...stored, params: values });
  useEffect(() => { configRef.current = { ...stored, params: lemusValues(MACHINE, stored?.params) }; }, [stored]);
  const lamps = useLemusLive(MACHINE, instrumentId);

  const value = (key: string): number => values[INDEX.get(key) ?? -1] ?? 0;
  const param = (key: string): PackageParam => {
    const p = PARAMS.get(key);
    if (!p) throw new Error(`Pro-One panel: no "${key}" in its table`);
    return p;
  };
  const set = (key: string, next: number) => {
    const index = INDEX.get(key);
    if (index === undefined || instrumentId === undefined) return;
    const params = [...configRef.current.params];
    params[index] = next;
    configRef.current = { ...configRef.current, params };
    useInstrumentStore.getState().updateInstrumentRealtime(instrumentId, { lemus: configRef.current });
  };

  const power = value('power') > 0.5;

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="Pro-One">
        <RealDefs />
        <RealSurface width={WIDTH} height={HEIGHT} rx={6} color="#1d1e20" />

        {/* the rear of the unit, drawn along the top: jacks and POWER */}
        <RealSurface x={X(12.7)} y={6} width={WIDTH - X(25.4)} height={REAR - 10} rx={2} color="#232426" raised={false} />
        <PanelLabel x={X(60)} y={40} text="Rear" size="section" inverse />
        <PanelLabel x={X(60)} y={58} text={'Jacks drawn,\nnot connected'} inverse />
        <rect x={X(131.75)} y={12} width={X(438 - 131.75)} height={REAR - 22} rx={8} fill="none" stroke={PRINT} strokeOpacity={0.7} />
        {JACKS.map(([label, x, legend]) => (
          <g key={label}>
            <Jack cx={X(x)} cy={34} label={`${label} Jack`} patched={false} detail="not connected in the emulation" />
            <PanelLabel x={X(x)} y={legend.includes('\n') ? 62 : 68} text={legend} inverse />
          </g>
        ))}
        <g
          role="switch" tabIndex={0} aria-checked={power} aria-label="Power" data-param="power"
          onClick={() => set('power', power ? 0 : 1)}
          onKeyDown={(e) => { if (isPress(e)) { e.preventDefault(); set('power', power ? 0 : 1); } }}
          className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
        >
          <title>{`Power: ${power ? 'On' : 'Off'}`}</title>
          <rect x={X(605.5) - 5} y={13} width={40} height={54} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className={FOCUS} />
          <RealRocker x={X(605.5)} y={18} width={30} height={44} on={power} />
        </g>
        <PanelLabel x={X(613)} y={80} text="Power" inverse />

        {/* wooden cheeks and the black plate */}
        <RealSurface x={0} y={REAR} width={X(12.7)} height={HEIGHT - REAR} rx={3} material="wood" />
        <RealSurface x={WIDTH - X(12.7)} y={REAR} width={X(12.7)} height={HEIGHT - REAR} rx={3} material="wood" />
        <RealSurface x={X(17)} y={Y(18.5)} width={X(619)} height={X(185)} rx={2} color={PLATE} raised={false} />
        {[[22, 23], [631, 23], [22, 199], [631, 199]].map(([x, y], i) => <RealScrew key={i} cx={X(x)} cy={Y(y)} r={4} turn={25 + i * 40} cross />)}

        {BOXES.map(([name, cx, cy, w, h]) => (
          <g key={name} style={{ pointerEvents: 'none' }}>
            <rect x={X(cx - w / 2)} y={Y(cy - h / 2)} width={X(w)} height={X(h)} rx={6} fill="none" stroke={PRINT} strokeOpacity={0.8} />
            {/* the name sits on the keyline and breaks it */}
            <text x={X(cx - w / 2) + 12} y={Y(cy - h / 2) + 4} fontSize={PANEL_TEXT.section} fontWeight={500} fill={PRINT} stroke={PLATE} strokeWidth={8} paintOrder="stroke">{name}</text>
          </g>
        ))}
        {TRIMMERS.map(([x, y], i) => <circle key={i} cx={X(x)} cy={Y(y)} r={3.5} fill="#050506" stroke="#3a3b3e" aria-hidden="true" />)}

        {KNOBS.map(([key, x, y, label]) => {
          const p = param(key);
          const span = p.max - p.min;
          return (
            <g key={key} data-param={key}>
              <EurorackKnob
                cx={X(x)} cy={Y(y)} radius={16.5} look={KNOB} label={p.name} paramKey={`lemus.${key}`}
                value={(value(key) - p.min) / span} defaultValue={(p.def - p.min) / span}
                onChange={(turn) => set(key, p.min + turn * span)}
                /* MASTER TUNE is printed from its centre, as the real dial is */
                formatValue={(turn) => (p.min + turn * span - (key === 'tune' ? 5 : 0)).toFixed(1)}
              />
              <PanelLabel x={X(x)} y={Y(y) + 33} text={label} inverse />
            </g>
          );
        })}

        {ROTARIES.map(([key, x, y, label]) => {
          const p = param(key);
          const choices = p.choices ?? [];
          const last = choices.length - 1;
          return (
            <g key={key} data-param={key}>
              {choices.map((choice, i) => {
                const angle = ((i / last) * 300 - 150 - 90) * (Math.PI / 180);
                return <text key={choice} x={X(x) + Math.cos(angle) * 25} y={Y(y) + Math.sin(angle) * 25 + 4} fontSize={PANEL_TEXT.label} textAnchor="middle" fill={PRINT} style={{ pointerEvents: 'none' }}>{choice}</text>;
              })}
              <EurorackKnob
                cx={X(x)} cy={Y(y)} radius={13} look={KNOB} label={p.name} paramKey={`lemus.${key}`} steps={choices.length}
                value={value(key) / last} defaultValue={p.def / last}
                onChange={(turn) => set(key, Math.round(turn * last))}
                formatValue={(turn) => choices[Math.round(turn * last)] ?? ''}
              />
              <PanelLabel x={X(x)} y={Y(y) + 40} text={label} inverse />
            </g>
          );
        })}

        {SLIDES.map(([key, x, y, label, below = false]) => {
          const p = param(key);
          const half = (p.choices?.length === 3 ? 38 : 25) / 2;
          const ends = ENDS[key];
          return (
            <g key={key}>
              <Slide cx={X(x)} cy={Y(y)} param={p} value={value(key)} onChange={(next) => set(key, next)} />
              {label && <PanelLabel x={X(x)} y={legendY(label, Y(y), half, below)} text={label} inverse />}
              {ends && <>
                <PanelLabel x={X(x)} y={legendY(ends[0], Y(y), half, false)} text={ends[0]} inverse />
                <PanelLabel x={X(x)} y={legendY(ends[1], Y(y), half, true)} text={ends[1]} inverse />
              </>}
            </g>
          );
        })}

        <g data-param="gate" data-lit={(lamps & 1) === 1}>
          <RealLamp cx={X(413.6)} cy={Y(167.4)} r={5} lit={(lamps & 1) === 1} />
          <PanelLabel x={X(413.6)} y={Y(167.4) + 22} text="Gate" inverse />
        </g>

        <PanelLabel x={X(528.4)} y={Y(224)} text="Pro-One circuit emulation by the lemus project, AGPL-3.0" size="section" inverse />
        <PanelLabel x={X(528.4)} y={Y(233)} text="Original drawing. Not affiliated with Sequential." inverse />

        <Wheel cx={X(51.3)} cy={Y(305.4)} param={param('pitch_wheel')} value={value('pitch_wheel')} onChange={(next) => set('pitch_wheel', next)} spring />
        <Wheel cx={X(86.3)} cy={Y(305.4)} param={param('mod_wheel')} value={value('mod_wheel')} onChange={(next) => set('mod_wheel', next)} />
        <PanelLabel x={X(51.3)} y={Y(305.4) + 84} text="Pitch" inverse />
        <PanelLabel x={X(86.3)} y={Y(305.4) + 84} text="Modulation" inverse />

        <KeyBed x={X(106)} y={Y(254)} width={X(534.3)} height={X(163) - 8} firstKey={36} lastKey={72} instrumentId={instrumentId} />
      </ModulePanel>
    </div>
  );
};
