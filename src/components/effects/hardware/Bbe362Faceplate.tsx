/**
 * Bbe362Faceplate.tsx - drawn front panel of the BBE 362 effect: a black one-unit rack front, 482.6 x 43.66 mm.
 * Positions follow the measurement in the lemus project (machines/bbe362/plugin/PanelData.h, millimetres), here S units a
 * millimetre. Legends are larger than on the unit so that they can be read, and Out and In stand beside their signs.
 * Original drawing: no brand marks, no maker artwork, plain end caps. Not affiliated with BBE Sound.
 *
 * Input is no control of the unit: lemus puts a gain in front of it. It has its own strip under the front.
 * One control per row of thoughts/shared/research/lemus-bbe362-parameter-audit-2026-12-28.md.
 */
import React, { useLayoutEffect, useRef } from 'react';
import { EurorackKnob } from '@components/instruments/hardware/eurorack/EurorackKnob';
import { MODULE_PANEL_HOST, ModulePanel, PANEL_TEXT, PanelLabel } from '@components/instruments/hardware/eurorack/ModulePanel';
import { RealDefs, RealLamp, RealRocker, RealScrew, RealSurface, realKnob, type KnobLook } from '@components/instruments/hardware/realParts';
import { fromNormalized, type MutableParam } from '@constants/cloudsWarps';
import { BBE362_FUNCTION, BBE362_PARAMS, BBE362_POWER, type Bbe362ParamKey } from '@engine/lemus/lemusEffects';
import type { FaceplateProps } from './MutableFaceplates';
import { useBbe362Lamps } from './useBbe362Lamps';

/** Units a millimetre: the panel shrinks to 960 px before it scrolls */
const S = 2.5;
const WIDTH = 482.6 * S;
const FRONT = 44 * S;
const STRIP = 52;
const HEIGHT = FRONT + STRIP;
/** Where the first control stands: a narrow window opens the panel here, not at the empty end cap */
const FIRST_CONTROL = 104 * S;

const PRINT = '#f3f1ec';
const PLATE = '#1f2022';
const CAP = '#2c4a72';
const RED = '#ff3a2a';
const GREEN = '#4be35a';
const BUTTON = '#cf2a22';

/** The knobs' printed scale: nine dots over 240 degrees */
const SWEEP = 240;
const DOTS = 9;
/** Finger size: a control answers this far from its centre, in units */
const REACH = 26;

const find = (key: Bbe362ParamKey): MutableParam => BBE362_PARAMS.find((p) => p.key === key)!;
const FOCUS = 'opacity-0 group-focus-visible:opacity-100';
const isPress = (e: React.KeyboardEvent): boolean => e.key === 'Enter' || e.key === ' ';

const plain = realKnob();
const reach = <circle r={REACH} fill="transparent" />;
/** The fluted black knob: the flutes turn with the white bar */
const FLUTED: KnobLook = (radius) => {
  const { body, pointer } = plain(radius);
  return {
    body: <>{reach}{body}</>,
    pointer: (
      <>
        {Array.from({ length: 20 }, (_, i) => (
          <line key={i} y1={-radius * 0.82} y2={-radius * 0.98} stroke="#4a4b50" transform={`rotate(${i * 18})`} />
        ))}
        {pointer}
      </>
    ),
  };
};
const PLAIN: KnobLook = (radius) => {
  const { body, pointer } = plain(radius);
  return { body: <>{reach}{body}</>, pointer };
};

// eslint-disable-next-line react-refresh/only-export-components
export const bbe362Text: Record<'lo' | 'process' | 'input', (value: number) => string> = {
  lo: (v) => v.toFixed(2),
  process: (v) => v.toFixed(2),
  input: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`,
};

type Controls = Pick<FaceplateProps<Bbe362ParamKey>, 'get' | 'set'>;

const PlateKnob: React.FC<Controls & { param: 'lo' | 'process' | 'input'; cx: number; cy: number; radius: number; look: KnobLook; sweep?: number }> = ({
  get, set, param, cx, cy, radius, look, sweep,
}) => {
  const p = find(param);
  const turn = (v: number) => (v - p.min) / (p.max - p.min);
  return (
    <g data-param={param}>
      <EurorackKnob
        cx={cx} cy={cy} radius={radius} look={look} sweep={sweep} label={p.label} paramKey={`bbe362.${param}`}
        value={turn(get(param))} defaultValue={turn(p.def)} onChange={(n) => set(param, fromNormalized(p, n))}
        formatValue={(n) => bbe362Text[param](fromNormalized(p, n))}
      />
    </g>
  );
};

/** A two-position switch around its drawing; the ring and the finger area share one box. */
const PlateSwitch: React.FC<Controls & {
  param: 'function' | 'power'; names: readonly [string, string]; x: number; y: number; width: number; height: number; children: React.ReactNode;
}> = ({ get, set, param, names, x, y, width, height, children }) => {
  const on = get(param) > 0.5;
  const flip = () => set(param, on ? 0 : 1);
  const { label } = find(param);
  return (
    <g
      role="switch" tabIndex={0} aria-checked={on} aria-label={label} data-param={param}
      onClick={flip} onKeyDown={(e) => { if (isPress(e)) { e.preventDefault(); flip(); } }}
      className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
    >
      <title>{`${label}: ${names[on ? 1 : 0]}`}</title>
      <rect x={x} y={y} width={width} height={height} fill="transparent" />
      {children}
      <rect x={x} y={y} width={width} height={height} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className={FOCUS} />
    </g>
  );
};

/** A lamp that glows by `level` 0..1. */
const PlateLamp: React.FC<{ id: string; cx: number; cy: number; color: string; level: number; label: string }> = ({ id, cx, cy, color, level, label }) => (
  <g role="img" aria-label={label} data-param={id} data-level={level}>
    <title>{label}</title>
    <RealLamp cx={cx} cy={cy} r={4} color={color} lit={false} />
    {level > 0 && <g opacity={level}><RealLamp cx={cx} cy={cy} r={4} color={color} lit /></g>}
  </g>
);

/** Apart from the panel, so that a flickering Clip lamp draws nothing else. */
const Lamps: React.FC<{ effectId: string }> = ({ effectId }) => {
  const lamps = useBbe362Lamps(effectId);
  const clip = (level: number) => (level > 0 ? 'Lit' : 'Off');
  const lit = lamps.functionIn || lamps.functionOut;
  return (
    <>
      <PlateLamp id="clipA" cx={113.3 * S} cy={25.8 * S} color={RED} level={lamps.clipA} label={`Clip A: ${clip(lamps.clipA)}`} />
      <PlateLamp id="clipB" cx={230.2 * S} cy={25.8 * S} color={RED} level={lamps.clipB} label={`Clip B: ${clip(lamps.clipB)}`} />
      <PlateLamp
        id="functionLamp" cx={268.4 * S} cy={24.9 * S} color={lamps.functionIn ? GREEN : RED} level={lit ? 1 : 0}
        label={`Function Lamp: ${lamps.functionIn ? 'Green, In' : lamps.functionOut ? 'Red, Out' : 'Off'}`}
      />
    </>
  );
};

/** What is printed or screwed on, and never changes. */
const Front: React.FC = () => (
  <>
    <RealDefs />
    <RealSurface width={WIDTH} height={HEIGHT} rx={3} color="#33353a" />
    <RealSurface width={WIDTH} height={FRONT} rx={2} color={PLATE} />
    <RealSurface width={42 * S} height={FRONT} rx={2} color={CAP} />
    <RealSurface x={WIDTH - 42 * S} width={42 * S} height={FRONT} rx={2} color={CAP} />
    <g aria-hidden="true">
      {[8.75, 473.85].map((x) => [5.96, 37.7].map((y) => (
        <rect key={`${x}-${y}`} x={(x - 6.2) * S} y={(y - 3.6) * S} width={12.4 * S} height={7.2 * S} rx={3.6 * S} fill="#0b0b0c" />
      )))}
      {[[35.4, 7.3], [35.4, 37.3], [449.4, 7.3], [449.4, 37.3], [249.7, 5.1], [249.7, 38.9]].map(([x, y], i) => (
        <RealScrew key={`${x}-${y}`} cx={x * S} cy={y * S} r={5.5} turn={15 + i * 35} cross />
      ))}
      <g stroke={PRINT} fill="none" strokeWidth={0.9}>
        {/* the rule under the controls, from the Clip A lamp to Function, with a tick at each control */}
        <path d={`M${113.3 * S} ${34.6 * S} V${35.7 * S} H${281.4 * S} V${34.4 * S}`} />
        {[145.8, 197.8, 230.2].map((x) => <line key={x} x1={x * S} x2={x * S} y1={34.5 * S} y2={35.7 * S} />)}
      </g>
      <g fill={PRINT}>
        {[145.8, 197.8].map((x) => Array.from({ length: DOTS }, (_, i) => {
          const angle = ((i / (DOTS - 1) - 0.5) * SWEEP * Math.PI) / 180;
          return <circle key={`${x}-${i}`} cx={x * S + Math.sin(angle) * REACH} cy={23.2 * S - Math.cos(angle) * REACH} r={1.4} />;
        }))}
        {/* the Function signs: the button standing out, and pushed in */}
        <path d={`M${279.1 * S} ${17 * S} h${3.6 * S} v${2.6 * S} h${1.2 * S} v1.5 h${-6 * S} v-1.5 h${1.2 * S} z`} />
        <path d={`M${279.1 * S} ${24 * S} h${3.6 * S} v${0.8 * S} h${1.2 * S} v1.5 h${-6 * S} v-1.5 h${1.2 * S} z`} />
        {/* the arrows of Power */}
        <path d="M1047 81.5 l6 -3.5 v7 z M1066 81.5 l-6 -3.5 v7 z" />
      </g>
    </g>
    {[113.3, 230.2].map((x) => <PanelLabel key={x} x={x * S} y={21.4 * S} text="Clip" inverse />)}
    <PanelLabel x={113.3 * S} y={33.2 * S} text="A" inverse />
    <PanelLabel x={230.2 * S} y={33.2 * S} text="B" inverse />
    {[145.8, 197.8].map((x) => (
      <React.Fragment key={x}>
        <PanelLabel x={(x - 8.6) * S} y={33.6 * S} text="Min" inverse />
        <PanelLabel x={(x + 8.8) * S} y={33.6 * S} text="Max" inverse />
      </React.Fragment>
    ))}
    <PanelLabel x={145.8 * S} y={40.6 * S} text="Lo Contour" inverse />
    <PanelLabel x={197.8 * S} y={40.6 * S} text="Process" inverse />
    <PanelLabel x={281.4 * S} y={40.6 * S} text="Function" inverse />
    <PanelLabel x={290 * S} y={20.3 * S} text="Out" inverse />
    <PanelLabel x={288.8 * S} y={26 * S} text="In" inverse />
    <PanelLabel x={423.6 * S} y={12.2 * S} text="Power" inverse />
    <PanelLabel x={414.6 * S} y={34 * S} text="On" inverse />
    <PanelLabel x={431 * S} y={34 * S} text="Off" inverse />
    <g fontSize={PANEL_TEXT.label} fill={PRINT} style={{ pointerEvents: 'none' }}>
      <text x={173 * S} y={FRONT + 30} opacity={0.75}>Gain in front of the unit, not on the real panel</text>
      <text x={WIDTH - 24} y={FRONT + 22} textAnchor="end">BBE 362 circuit emulation by the lemus project, AGPL-3.0</text>
      <text x={WIDTH - 24} y={FRONT + 38} textAnchor="end" opacity={0.75}>Original drawing. Not affiliated with BBE Sound.</text>
    </g>
  </>
);

export const Bbe362Faceplate: React.FC<Controls & { effectId: string }> = ({ get, set, effectId }) => {
  const host = useRef<HTMLDivElement>(null);
  // The end cap has no control: a window too narrow for the panel starts at the first one. Once, then the hand scrolls.
  useLayoutEffect(() => {
    const el = host.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === 0) return;
      observer.disconnect();
      if (el.scrollWidth > el.clientWidth) el.scrollLeft = (FIRST_CONTROL / WIDTH) * el.scrollWidth;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const pushed = get('function') > 0.5;
  const size = (pushed ? 5 : 5.4) * S;
  const [bx, by] = [281.4 * S, 30.4 * S];
  return (
    <div ref={host} className={`${MODULE_PANEL_HOST} w-full min-w-0 [&>svg]:mx-auto`}>
      <ModulePanel bare width={WIDTH} height={HEIGHT} title="BBE 362">
        <Front />
        <Lamps effectId={effectId} />
        <PlateKnob get={get} set={set} param="lo" cx={145.8 * S} cy={23.2 * S} radius={6.25 * S} look={FLUTED} sweep={SWEEP} />
        <PlateKnob get={get} set={set} param="process" cx={197.8 * S} cy={23.2 * S} radius={6.25 * S} look={FLUTED} sweep={SWEEP} />

        <PlateSwitch get={get} set={set} param="function" names={BBE362_FUNCTION} x={bx - 20} y={by - 22} width={40} height={42}>
          <rect x={bx - 8.5} y={by - 8.5} width={17} height={17} rx={1.5} fill="#08080a" />
          {/* out, the cap stands proud and throws a shadow; in, it is smaller and darker */}
          {!pushed && <rect x={bx - size / 2 + 1.5} y={by - size / 2 + 2} width={size} height={size} rx={1} fill="#000" opacity={0.6} />}
          <rect x={bx - size / 2} y={by - size / 2} width={size} height={size} rx={1} fill={BUTTON} />
          <rect x={bx - size / 2} y={by - size / 2} width={size} height={size} rx={1} fill="url(#rp-sheen)" />
          {pushed && <rect x={bx - size / 2} y={by - size / 2} width={size} height={size} rx={1} fill="#000" opacity={0.35} />}
        </PlateSwitch>

        <PlateSwitch get={get} set={set} param="power" names={BBE362_POWER} x={423.6 * S - 28} y={13.6 * S} width={56} height={40}>
          {/* the rocker lies on its side, On to the left */}
          <g transform={`rotate(90 ${423.6 * S} ${21.6 * S})`}>
            <RealRocker x={423.6 * S - 14} y={21.6 * S - 19} width={28} height={38} on={get('power') > 0.5} color="#2a2b2e" />
          </g>
        </PlateSwitch>

        <PlateKnob get={get} set={set} param="input" cx={145.8 * S} cy={FRONT + STRIP / 2} radius={12} look={PLAIN} />
        <text x={155 * S} y={FRONT + 30} fontSize={PANEL_TEXT.label} fill={PRINT} fontWeight={500} style={{ pointerEvents: 'none' }}>Input</text>
      </ModulePanel>
    </div>
  );
};
