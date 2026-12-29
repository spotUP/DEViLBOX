/**
 * A3630Faceplate.tsx - drawn front of the Alesis 3630: a one-unit rack front with two channels, and under it the two rear
 * controls of each channel. Across, positions follow the measurement in the lemus project (machines/a3630/docs/panel.json,
 * millimetres), S units a millimetre, with narrower rack ears. Down, the front is taller than the unit, and every other lamp
 * number is printed, so that all print can be read. The knobs' scales have the unit's ticks; the first, middle and last are named.
 * Original drawing: no brand marks. Not affiliated with Alesis.
 *
 * One control per row of thoughts/shared/research/lemus-a3630-parameter-audit-2026-12-28.md.
 */
import React from 'react';
import { Jack, ModulePanel, PANEL_TEXT, PanelLabel } from '@components/instruments/hardware/eurorack/ModulePanel';
import { RealDefs, RealGlass, RealRocker, RealSeam, RealSlide, RealSurface } from '@components/instruments/hardware/realParts';
import {
  A3630_CHANNELS, A3630_KNOBS, A3630_LEVEL_DB, A3630_LINK, A3630_PARAMS, A3630_POWER, A3630_REDUCTION_DB, A3630_SWITCHES, a3630Lamps,
  a3630Text, type A3630Channel, type A3630Knob, type A3630ParamKey, type A3630Switch,
} from '@engine/lemus/a3630';
import type { FaceplateProps } from './MutableFaceplates';
import { PLATE_HOST, PLATE_PRINT, PlateKnob, PlateLamp, PlateState, PlateSwitch, plateKnob } from './lemusPlate';
import { useLemusEffectLevels } from './useLemusEffectLamps';

const S = 2.75;
/** Cut off each rack ear, which is empty */
const EAR = 15.65;
const x = (mm: number): number => (mm - EAR) * S;
const WIDTH = (482.6 - 2 * EAR) * S;
const CHANNEL_B = 210.3;
const FRONT = 192;
const REAR = 78;

const PRINT = '#e4e4e8';
const FACE = '#343642';
const RED = '#ff3a34';
const LAMP_COLORS = [...Array<string>(6).fill('#b8e63a'), ...Array<string>(3).fill('#ece23a'), ...Array<string>(3).fill(RED)];

const KNOB_Y = 84, LAMP_Y = 146;
const KNOB_X: Record<A3630Knob, number> = { threshold: 57.66, ratio: 81.71, attack: 105.74, release: 129.7, output: 153.71, gate: 204.86, rate: 228.88 };
/** Name over the knob, and what its scale prints at the left end, on top and at the right end */
const PRINTED: Record<A3630Knob, [name: string, left: string, top: string, right: string]> = {
  threshold: ['Threshold', '-40', '-10', '+20'], ratio: ['Ratio', '1:1', '4:1', '\u221e:1'], attack: ['Attack ms', '0.1', '50', '200'],
  release: ['Release s', '0.05', '0.5', '3'], output: ['Output', '-20', '0', '+20'], gate: ['Threshold', 'Off', '', '-10'], rate: ['Rate s', '0.02', '0.3', '2'],
};
const FRONT_SWITCHES = { peak: [173, 78], knee: [187.03, 78], meter: [173, LAMP_Y], bypass: [187.03, LAMP_Y] } as const;
const LOOK = plateKnob(0, 24);

const find = (key: A3630ParamKey) => A3630_PARAMS.find((p) => p.key === key)!;
type Controls = Pick<FaceplateProps<A3630ParamKey>, 'get' | 'set'>;

const Legend: React.FC<{ cx: number; y: number; text: string; dim?: boolean }> = ({ cx, y, text, dim = false }) => (
  <text x={cx} y={y} fontSize={PANEL_TEXT.label} textAnchor="middle" fill={PRINT} opacity={dim ? 0.5 : 1} style={{ pointerEvents: 'none' }}>{text}</text>
);

/** What is printed or cut out for one channel. */
const ChannelPrint: React.FC<{ channel: A3630Channel }> = ({ channel }) => {
  const b = channel === 'b' ? CHANNEL_B : 0;
  return (
    <>
      {[45.76, 69.56, 93.86, 117.61, 141.8, 165.63, 192.82, 216.9, 240.87].map((mm) => <RealSeam key={mm} x1={x(mm + b)} x2={x(mm + b)} y1={32} y2={122} />)}
      <PanelLabel x={x(179.3 + b)} y={24} text={`Channel ${channel.toUpperCase()}`} inverse />
      <PanelLabel x={x(216.9 + b)} y={24} text="Gate" inverse />
      {A3630_KNOBS.map(({ name, marks }) => {
        const cx = x(KNOB_X[name] + b);
        const [title, left, top, right] = PRINTED[name];
        return (
          <g key={name}>
            <rect x={cx - 31} y={30} width={62} height={15} fill="#8f8fa0" aria-hidden="true" />
            <text x={cx} y={41.5} fontSize={PANEL_TEXT.label} textAnchor="middle" fill="#1b1a28" style={{ pointerEvents: 'none' }}>{title}</text>
            <g stroke={PRINT} strokeWidth={0.9} aria-hidden="true">
              {marks.map(([degrees]) => {
                const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
                return <line key={degrees} x1={cx + sin * 17.5} y1={KNOB_Y - cos * 17.5} x2={cx + sin * 21.5} y2={KNOB_Y - cos * 21.5} />;
              })}
            </g>
            <Legend cx={cx} y={KNOB_Y - 25} text={top} />
            <Legend cx={cx - 17} y={KNOB_Y + 32} text={left} />
            <Legend cx={cx + 17} y={KNOB_Y + 32} text={right} />
          </g>
        );
      })}
      {([['Gain reduction dB', 51.38, [...A3630_REDUCTION_DB].reverse()], ['Input or output dB', 110.08, A3630_LEVEL_DB]] as const).map(([title, first, numbers]) => (
        <g key={title}>
          <RealGlass x={x(first + b) - 8} y={LAMP_Y - 8} width={11 * 4.52 * S + 16} height={16} tint="#1c1e21" />
          {numbers.map((n, i) => i % 2 === 0 && <Legend key={n} cx={x(first + 4.52 * i + b)} y={LAMP_Y + 21} text={n > 0 ? `+${n}` : String(n)} />)}
          <Legend cx={x(first + 5.5 * 4.52 + b)} y={LAMP_Y + 37} text={title} />
        </g>
      ))}
      <RealGlass x={x(200.58 + b) - 8} y={LAMP_Y - 8} width={8.89 * S + 16} height={16} tint="#1c1e21" />
      <Legend cx={x(200.58 + b) - 6} y={LAMP_Y + 21} text="Open" />
      <Legend cx={x(209.47 + b) + 6} y={LAMP_Y + 21} text="Close" />
    </>
  );
};

/** Print of the case: it never changes. */
const Front: React.FC = () => (
  <>
    <RealDefs />
    <RealSurface width={WIDTH} height={FRONT + REAR} rx={3} color="#1f2025" />
    <RealSurface width={WIDTH} height={FRONT} rx={2} color={FACE} />
    {[0, WIDTH - x(25.65)].map((left) => <RealSurface key={left} x={left} width={x(25.65)} height={FRONT} rx={2} color="#17171b" />)}
    <g aria-hidden="true">
      {[13, WIDTH - 13].map((cx) => [36, FRONT - 36].map((cy) => <rect key={`${cx}-${cy}`} x={cx - 9} y={cy - 12} width={18} height={24} rx={9} fill="#0b0b0d" />))}
    </g>
    <PanelLabel x={x(34.8)} y={52} text="Power" inverse />
    <text x={x(45.76)} y={24} fontSize={PANEL_TEXT.label} fill={PRINT} style={{ pointerEvents: 'none' }}>Dual channel compressor, limiter and gate</text>
    {A3630_CHANNELS.map((channel) => <ChannelPrint key={channel} channel={channel} />)}
    <g fontSize={PANEL_TEXT.label} fill={PRINT} style={{ pointerEvents: 'none' }}>
      <text x={x(25.65)} y={FRONT + 34}>Rear</text>
      <text x={WIDTH - 24} y={FRONT + 28} textAnchor="end">3630 circuit</text>
      <text x={WIDTH - 24} y={FRONT + 43} textAnchor="end">by lemus, AGPL-3.0</text>
      <text x={x(176)} y={FRONT + 34} opacity={0.75}>Original drawing. Not affiliated with Alesis.</text>
    </g>
  </>
);

/** Apart from the panel: the lamps change 30 times a second, and only a lamp that changed is drawn again. */
const Lamps: React.FC<{ effectId: string }> = ({ effectId }) => {
  const levels = useLemusEffectLevels(effectId);
  return (
    <>
      {A3630_CHANNELS.map((channel) => {
        const lamps = a3630Lamps(levels, channel);
        const b = channel === 'b' ? CHANNEL_B : 0, side = channel.toUpperCase();
        return (
          <React.Fragment key={channel}>
            {A3630_REDUCTION_DB.map((db, i) => (
              <PlateLamp key={db} id={`${channel}_reduction${db}`} cx={x(51.38 + 4.52 * (11 - i) + b)} cy={LAMP_Y} color={RED} level={lamps.reduction[i]} label={`${side} Gain Reduction ${db} dB`} />
            ))}
            {A3630_LEVEL_DB.map((db, i) => (
              <PlateLamp key={db} id={`${channel}_level${db}`} cx={x(110.08 + 4.52 * i + b)} cy={LAMP_Y} color={LAMP_COLORS[i]} level={lamps.level[i]} label={`${side} Input or Output ${db} dB`} />
            ))}
            <PlateLamp id={`${channel}_open`} cx={x(200.58 + b)} cy={LAMP_Y} color={LAMP_COLORS[0]} level={lamps.open} label={`${side} Gate Open`} />
            <PlateLamp id={`${channel}_close`} cx={x(209.47 + b)} cy={LAMP_Y} color={RED} level={lamps.close} label={`${side} Gate Close`} />
          </React.Fragment>
        );
      })}
    </>
  );
};

/** The cap of a push switch: proud with a shadow when out, flush and darker when pressed in. */
const Cap: React.FC<{ cx: number; cy: number; pressed: boolean }> = ({ cx, cy, pressed }) => (
  <g>
    {!pressed && <rect x={cx - 11} y={cy - 2} width={24} height={11} rx={1} fill="#000" opacity={0.55} />}
    <rect x={cx - 12} y={cy - (pressed ? 4 : 6)} width={24} height={11} rx={1} fill="#060607" />
    <rect x={cx - 10} y={cy - (pressed ? 2.5 : 4.5)} width={20} height={3} fill={pressed ? '#6c6e78' : '#d8dbe6'} />
    <rect x={cx - 10} y={cy + (pressed ? 2 : 0)} width={20} height={2.5} fill={pressed ? '#2c2d33' : '#5a5c64'} />
  </g>
);

export const A3630Faceplate: React.FC<Controls & { effectId: string }> = ({ get, set, effectId }) => {
  const control = (key: A3630ParamKey) => ({ param: find(key), value: get(key), onSet: (value: number) => set(key, value) });
  const on = (key: A3630ParamKey) => get(key) > 0.5;
  const linked = on('link');
  const names = (name: A3630Switch) => A3630_SWITCHES.find((s) => s.name === name)!.names;
  const pushSwitch = (channel: A3630Channel, name: keyof typeof FRONT_SWITCHES) => {
    const [mm, cy] = FRONT_SWITCHES[name];
    const cx = x(mm + (channel === 'b' ? CHANNEL_B : 0)), pressed = on(`${channel}_${name}`);
    return (
      <React.Fragment key={name}>
        <Legend cx={cx} y={cy - 27} text={names(name)[1]} dim={!pressed} />
        <Legend cx={cx} y={cy - 14} text={names(name)[0]} dim={pressed} />
        <PlateSwitch {...control(`${channel}_${name}`)} names={names(name)} x={cx - 18} y={cy - 12} width={36} height={24}><Cap cx={cx} cy={cy} pressed={pressed} /></PlateSwitch>
      </React.Fragment>
    );
  };
  return (
    <>
      <div className={PLATE_HOST} {...PLATE_PRINT}>
        <ModulePanel bare width={WIDTH} height={FRONT + REAR} title="Alesis 3630">
          <Front />
          <Lamps effectId={effectId} />
          {A3630_CHANNELS.map((channel) => {
            const b = channel === 'b' ? CHANNEL_B : 0;
            return (
              <React.Fragment key={channel}>
                {/* linked, channel A sets both: B's own do nothing, but for what its display shows */}
                <g opacity={channel === 'b' && linked ? 0.5 : 1} data-channel={channel}>
                  {A3630_KNOBS.map(({ name }) => (
                    <PlateKnob key={name} {...control(`${channel}_${name}`)} route="a3630" text={(v) => a3630Text(name, v)} cx={x(KNOB_X[name] + b)} cy={KNOB_Y} radius={15} look={LOOK} />
                  ))}
                  {(['peak', 'knee', 'bypass'] as const).map((name) => pushSwitch(channel, name))}
                </g>
                {pushSwitch(channel, 'meter')}
                <PlateSwitch {...control(`${channel}_level`)} names={names('level')} x={x(66 + b)} y={FRONT + 14} width={52} height={34}>
                  <RealSlide x={x(66 + b) + 11} y={FRONT + 23} width={30} height={14} position={on(`${channel}_level`) ? 0 : 1} color="#6c6c72" />
                </PlateSwitch>
                <Legend cx={x(66 + b) - 26} y={FRONT + 34} text="-10 dBV" dim={!on(`${channel}_level`)} />
                <Legend cx={x(66 + b) + 74} y={FRONT + 34} text="+4 dBu" dim={on(`${channel}_level`)} />
                <Legend cx={x(66 + b) + 26} y={FRONT + 58} text={`${channel.toUpperCase()} In/out level`} />
                <g data-param={`${channel}_sidechain`}>
                  <Jack
                    cx={x(150 + b)} cy={FRONT + 30} label={find(`${channel}_sidechain`).label} patched={on(`${channel}_sidechain`)}
                    detail={on(`${channel}_sidechain`) ? 'plug in, detector and gate hear the key' : 'no plug, detector and gate hear the input'}
                    onClick={() => set(`${channel}_sidechain`, on(`${channel}_sidechain`) ? 0 : 1)}
                  />
                </g>
                <Legend cx={x(150 + b)} y={FRONT + 58} text={`${channel.toUpperCase()} Side chain`} />
              </React.Fragment>
            );
          })}
  
          <Legend cx={x(248.4)} y={49} text="Stereo" dim={!linked} />
          <Legend cx={x(248.4)} y={62} text="link" dim={!linked} />
          <PlateSwitch {...control('link')} names={A3630_LINK} x={x(248.4) - 18} y={66} width={36} height={24}><Cap cx={x(248.4)} cy={78} pressed={linked} /></PlateSwitch>
          <Legend cx={x(248.4)} y={103} text="Dual" dim={linked} />
          <Legend cx={x(248.4)} y={116} text="mono" dim={linked} />
  
          <PlateSwitch {...control('power')} names={A3630_POWER} x={x(34.8) - 16} y={60} width={32} height={60}>
            <RealRocker x={x(34.8) - 9} y={67} width={18} height={46} on={on('power')} color="#101012" />
          </PlateSwitch>
        </ModulePanel>
      </div>
      <PlateState label="Power" name={A3630_POWER[on('power') ? 1 : 0]} on={on('power')} />
    </>
  );
};
