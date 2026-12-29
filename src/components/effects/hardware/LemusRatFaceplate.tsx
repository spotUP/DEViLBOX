/**
 * LemusRatFaceplate.tsx - drawn top of the ProCo RAT of 1984: a black pedal 93 mm wide, three knobs, no lamp. The pedal is
 * 104.4 mm long; the drawing ends under the print block, because the footswitch below it (a true bypass) is not drawn: the
 * effect list has the switch (owner, 29 December 2026).
 * Positions follow the measurement in the lemus project (machines/rat/plugin/PanelData.h, millimetres), here S units a millimetre.
 * Original drawing: the white block holds our own print, no brand marks. Not affiliated with Pro Co Sound.
 *
 * Input is no control of the pedal: lemus puts a gain in front of it. It has its own strip under the pedal.
 * One control per row of thoughts/shared/research/lemus-rat-parameter-audit-2026-12-28.md.
 */
import React from 'react';
import { ModulePanel, PANEL_TEXT, PanelLabel } from '@components/instruments/hardware/eurorack/ModulePanel';
import { RealDefs, RealSurface } from '@components/instruments/hardware/realParts';
import type { MutableParam } from '@constants/cloudsWarps';
import { RAT_PARAMS, type RatParamKey } from '@engine/lemus/lemusEffects';
import type { FaceplateProps } from './MutableFaceplates';
import { PLATE_HOST, PLATE_PRINT, PlateKnob, plateKnob } from './lemusPlate';

const S = 4.4;
const WIDTH = 93 * S;
/** The print block ends at 68.13 mm; the same 6.2 mm of plate under it as beside the name boxes above */
const TOP = 76.7 * S;
const STRIP = 66;
const PRINT = '#c5c6c0';
const PLATE = '#121110';
/** The printed scale: an arc over 270 degrees with seven ticks; the knobs turn 300 */
const ARC = 135;
const SCALE_R = 12.69 * S;

const KNOBS = [['distortion', 19.99, 30.48], ['filter', 46.95, 30.54], ['volume', 73.81, 30.5]] as const;
const KNURLED = plateKnob(40, SCALE_R);
const PLAIN = plateKnob();

const find = (key: RatParamKey): MutableParam => RAT_PARAMS.find((p) => p.key === key)!;

// eslint-disable-next-line react-refresh/only-export-components
export const ratText: Record<RatParamKey, (value: number) => string> = {
  distortion: (v) => v.toFixed(2),
  filter: (v) => v.toFixed(2),
  volume: (v) => v.toFixed(2),
  input: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`,
};

const at = (degrees: number, r: number): [number, number] => [Math.sin((degrees * Math.PI) / 180) * r, -Math.cos((degrees * Math.PI) / 180) * r];
const [ARC_X, ARC_Y] = at(ARC, SCALE_R);

/** What is printed or pressed into the steel, and never changes. */
const Top: React.FC = () => (
  <>
    <RealDefs />
    <RealSurface width={WIDTH} height={TOP + STRIP} rx={6} color="#33353a" />
    <RealSurface width={WIDTH} height={TOP} rx={6} color="#1a1919" />
    <RealSurface x={3.62 * S} y={2.33 * S} width={85.49 * S} height={TOP - 4.66 * S} rx={2} color={PLATE} />
    <g aria-hidden="true" stroke={PRINT} strokeWidth={0.48 * S} fill="none">
      <rect x={6.73 * S} y={6.17 * S} width={79.79 * S} height={9.93 * S} />
      {[33.19, 59.98].map((x) => <line key={x} x1={x * S} x2={x * S} y1={6.17 * S} y2={16.1 * S} />)}
      {KNOBS.map(([key, x, y]) => (
        <g key={key} transform={`translate(${x * S} ${y * S})`}>
          <path d={`M${-ARC_X} ${ARC_Y} A${SCALE_R} ${SCALE_R} 0 1 1 ${ARC_X} ${ARC_Y}`} />
          {[-135, -90, -45, 0, 45, 90, 135].map((d) => {
            const [x1, y1] = at(d, 9.03 * S), [x2, y2] = at(d, SCALE_R);
            return <line key={d} x1={x1} y1={y1} x2={x2} y2={y2} />;
          })}
        </g>
      ))}
      <rect x={14.05 * S} y={51.34 * S} width={66.28 * S} height={16.79 * S} />
    </g>
    <rect x={15.61 * S} y={52.88 * S} width={63.24 * S} height={13.59 * S} fill={PRINT} aria-hidden="true" />
    <g fontSize={PANEL_TEXT.section} fontWeight={500} textAnchor="middle" style={{ pointerEvents: 'none' }}>
      {KNOBS.map(([key], i) => (
        <text key={key} x={[20, 46.6, 73.3][i] * S} y={12.4 * S} fill={PRINT}>{find(key).label}</text>
      ))}
      <text x={47.2 * S} y={59 * S} fill={PLATE}>Distortion circuit of 1984</text>
      <text x={47.2 * S} y={63.2 * S} fill={PLATE} fontSize={PANEL_TEXT.label} fontWeight={400}>by the lemus project, AGPL-3.0</text>
    </g>
    <g fontSize={PANEL_TEXT.label} fill="#f3f1ec" style={{ pointerEvents: 'none' }}>
      <text x={92} y={TOP + 25}>Gain in front of the pedal, not on the real one</text>
      <text x={92} y={TOP + 43} opacity={0.75}>Original drawing. Not affiliated with Pro Co Sound.</text>
    </g>
  </>
);

export const LemusRatFaceplate: React.FC<Pick<FaceplateProps<RatParamKey>, 'get' | 'set'>> = ({ get, set }) => {
  const control = (key: RatParamKey) => ({ param: find(key), value: get(key), onSet: (value: number) => set(key, value) });
  const knob = (key: RatParamKey) => ({ ...control(key), route: 'lemusRat', text: ratText[key] });
  return (
    <>
      <div className={PLATE_HOST} {...PLATE_PRINT}>
        <ModulePanel bare width={WIDTH} height={TOP + STRIP} title="ProCo RAT 1984">
          <Top />
          {KNOBS.map(([key, cx, cy]) => <PlateKnob key={key} {...knob(key)} cx={cx * S} cy={cy * S} radius={9.02 * S} look={KNURLED} />)}
  
          <PlateKnob {...knob('input')} cx={36} cy={TOP + STRIP / 2 - 6} radius={13} look={PLAIN} />
          <PanelLabel x={36} y={TOP + STRIP - 8} text="Input" inverse />
        </ModulePanel>
      </div>
    </>
  );
};
