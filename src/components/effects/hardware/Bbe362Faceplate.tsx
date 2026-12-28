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
import { MODULE_PANEL_HOST, ModulePanel, PANEL_TEXT, PanelLabel } from '@components/instruments/hardware/eurorack/ModulePanel';
import { RealDefs, RealRocker, RealScrew, RealSurface } from '@components/instruments/hardware/realParts';
import type { MutableParam } from '@constants/cloudsWarps';
import { BBE362_FUNCTION, BBE362_PARAMS, BBE362_POWER, type Bbe362ParamKey } from '@engine/lemus/lemusEffects';
import type { FaceplateProps } from './MutableFaceplates';
import { PlateKnob, PlateLamp, PlateSwitch, REACH, plateKnob } from './lemusPlate';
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

const find = (key: Bbe362ParamKey): MutableParam => BBE362_PARAMS.find((p) => p.key === key)!;
/** The knob with flutes, and the one of the strip under the front */
const FLUTED = plateKnob(20);
const PLAIN = plateKnob();

// eslint-disable-next-line react-refresh/only-export-components
export const bbe362Text: Record<'lo' | 'process' | 'input', (value: number) => string> = {
  lo: (v) => v.toFixed(2),
  process: (v) => v.toFixed(2),
  input: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`,
};

type Controls = Pick<FaceplateProps<Bbe362ParamKey>, 'get' | 'set'>;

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

  const control = (key: Bbe362ParamKey) => ({ param: find(key), value: get(key), onSet: (value: number) => set(key, value) });
  const knob = (key: 'lo' | 'process' | 'input') => ({ ...control(key), route: 'bbe362', text: bbe362Text[key] });
  const pushed = get('function') > 0.5;
  const size = (pushed ? 5 : 5.4) * S;
  const [bx, by] = [281.4 * S, 30.4 * S];
  return (
    <div ref={host} className={`${MODULE_PANEL_HOST} w-full min-w-0 [&>svg]:mx-auto`}>
      <ModulePanel bare width={WIDTH} height={HEIGHT} title="BBE 362">
        <Front />
        <Lamps effectId={effectId} />
        <PlateKnob {...knob('lo')} cx={145.8 * S} cy={23.2 * S} radius={6.25 * S} look={FLUTED} sweep={SWEEP} />
        <PlateKnob {...knob('process')} cx={197.8 * S} cy={23.2 * S} radius={6.25 * S} look={FLUTED} sweep={SWEEP} />

        <PlateSwitch {...control('function')} names={BBE362_FUNCTION} x={bx - 20} y={by - 22} width={40} height={42}>
          <rect x={bx - 8.5} y={by - 8.5} width={17} height={17} rx={1.5} fill="#08080a" />
          {/* out, the cap stands proud and throws a shadow; in, it is smaller and darker */}
          {!pushed && <rect x={bx - size / 2 + 1.5} y={by - size / 2 + 2} width={size} height={size} rx={1} fill="#000" opacity={0.6} />}
          <rect x={bx - size / 2} y={by - size / 2} width={size} height={size} rx={1} fill={BUTTON} />
          <rect x={bx - size / 2} y={by - size / 2} width={size} height={size} rx={1} fill="url(#rp-sheen)" />
          {pushed && <rect x={bx - size / 2} y={by - size / 2} width={size} height={size} rx={1} fill="#000" opacity={0.35} />}
        </PlateSwitch>

        <PlateSwitch {...control('power')} names={BBE362_POWER} x={423.6 * S - 28} y={13.6 * S} width={56} height={40}>
          {/* the rocker lies on its side, On to the left */}
          <g transform={`rotate(90 ${423.6 * S} ${21.6 * S})`}>
            <RealRocker x={423.6 * S - 14} y={21.6 * S - 19} width={28} height={38} on={get('power') > 0.5} color="#2a2b2e" />
          </g>
        </PlateSwitch>

        <PlateKnob {...knob('input')} cx={145.8 * S} cy={FRONT + STRIP / 2} radius={12} look={PLAIN} />
        <text x={155 * S} y={FRONT + 30} fontSize={PANEL_TEXT.label} fill={PRINT} fontWeight={500} style={{ pointerEvents: 'none' }}>Input</text>
      </ModulePanel>
    </div>
  );
};
