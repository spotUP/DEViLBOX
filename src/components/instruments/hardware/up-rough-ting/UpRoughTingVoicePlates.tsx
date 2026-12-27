/**
 * UpRoughTingVoicePlates.tsx - the voice section of the desktop view, drawn in the plates, knobs, keys and print of that
 * view (tingParts.tsx): the microphone in a well of the same case, the input and the four sample slots, the LFO with
 * what handle, shake and LFO move, and the chain of effects. Every change goes through the helpers of upRoughTingVoice.ts,
 * as in UpRoughTingVoiceEditor.tsx, which stays the editor under the hardware view.
 */
import React from 'react';
import { EurorackKnob } from '../eurorack/EurorackKnob';
import { RealGlass, RealLamp, type KnobLook } from '../realParts';
import { KNOB_WHITE } from './upRoughTingKnobs';
import { UpRoughTingVoiceFront, type UpRoughTingVoiceFrontProps } from './UpRoughTingFront';
import { KeyCap, Plate, Ring, TING_ACCENT, TING_CASE, TING_DARK, TING_GLASS, TING_INK, TING_WELL, clamp01, print, wrap } from './tingParts';
import type { UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import {
  TING_VOICE_EFFECTS, TING_VOICE_LFO_PARAMS, TING_VOICE_MOVERS, TING_VOICE_ONE, TING_VOICE_ROWS, TING_VOICE_SILENT, TING_VOICE_SLOTS, TING_VOICE_VALUES,
  tingVoiceDepthRange, tingVoiceParam, tingVoiceRows, tingVoiceRowValue, tingVoiceValue, withTingVoiceBus, withTingVoiceEffect, withTingVoiceRowMoved,
  withTingVoiceRowValue, withTingVoiceTarget, withTingVoiceValue, withoutTingVoiceRow, type TingVoiceMover,
} from '@engine/upRoughTing/upRoughTingVoice';

const MOVER_NAMES: Record<TingVoiceMover, string> = { handle: 'Handle', shake: 'Shake', lfo: 'LFO' };
const BUSES = ['Series', 'Bus 1', 'Bus 2'];
/** The core's numbers are the pack's numbers times 10000. */
const shown = (value: number): string => String(Math.round(value / (TING_VOICE_ONE / 1000)) / 1000);
const cut = (text: string, width: number): string => { const max = Math.floor(width / 5.6); return text.length > max ? `${text.slice(0, max - 1)}.` : text; };

/** The microphone drawing is 250 wide; its well has 6 around. */
const WELL = 262, HEIGHT = 172, INPUT = 130, LFO = 258, ROW = 58, ROWS_FROM = 64, PARAMS_FROM = 300, ROW_KEYS = 180;
const ADD_FROM = 84;

/** Where the parts stand for an outer width of the tray. The desk is never drawn narrower than 1110. */
// eslint-disable-next-line react-refresh/only-export-components
export const tingVoiceLayout = (width: number): { inner: number; right: number; slot: number; mover: number; add: number; param: number } => {
  const inner = width - 28, right = inner - WELL - 8;
  return {
    inner, right, slot: (right - INPUT - 10) / TING_VOICE_SLOTS, mover: (right - LFO - 10) / TING_VOICE_MOVERS.length,
    add: (inner - ADD_FROM - 10) / (TING_VOICE_EFFECTS.length - 1), param: Math.min(72, (inner - PARAMS_FROM - ROW_KEYS) / TING_VOICE_VALUES),
  };
};

interface VoiceDialProps {
  /** the key of the control: `data-voice` */
  id: string; cx: number; cy: number; r?: number;
  /** the whole name, for the tooltip and assistive technology */
  name: string;
  /** the short print under the knob; the group head says the rest */
  legend: string;
  value: number; min: number; max: number; def?: number;
  /** a control with named steps */
  steps?: number;
  say: (value: number) => string;
  /** `upRoughTing.voice.<route>` */
  route?: string; quiet?: boolean; look?: KnobLook;
  onChange: (value: number) => void;
}
/** A knob of the voice plates: the knob and print of the desk's Dial, fed with a value instead of a table row of the desk. */
const VoiceDial: React.FC<VoiceDialProps> = ({ id, cx, cy, r = 10, name, legend, value, min, max, def = min, steps, say, route, quiet, look = KNOB_WHITE, onChange }) => {
  const span = max - min, at = (v: number) => (span > 0 ? clamp01((v - min) / span) : 0);
  return (
    <g data-voice={id}>
      <EurorackKnob cx={cx} cy={cy} radius={r} value={at(value)} defaultValue={at(def)} label={name} look={look} steps={steps} paramKey={route && `upRoughTing.voice.${route}`}
        formatValue={(n) => say(Math.round(min + n * span))} onChange={(n) => onChange(Math.round(min + n * span))} />
      {wrap(legend).map((line, i) => <React.Fragment key={i}>{print(cx, cy + r + 12 + i * 11, line, { anchor: 'middle' })}</React.Fragment>)}
      {quiet && <Ring x={cx + r + 3} y={cy - r + 2} />}
    </g>
  );
};

/** What a stepped knob stands at, under glass: one or two lines. */
const Readout: React.FC<{ x: number; y: number; width: number; lines: string[] }> = ({ x, y, width, lines }) => (
  <RealGlass x={x} y={y} width={width} height={lines.length * 14 + 4} tint={TING_GLASS}>
    {lines.map((line, i) => <React.Fragment key={i}>{print(x + 6, y + 13 + i * 14, cut(line, width - 12), { color: TING_INK, weight: i ? undefined : 500 })}</React.Fragment>)}
  </RealGlass>
);

export interface UpRoughTingVoicePlatesProps {
  config: UpRoughTingConfig;
  /** Every change starts from what the store holds now. */
  change: (edit: (now: UpRoughTingConfig) => UpRoughTingConfig) => void;
  /** the drawn microphone: preset, sample, play, level, handle, shake and the microphone key are on it only */
  voice: UpRoughTingVoiceFrontProps;
  /** the outer width of the tray: the width of the case above it */
  width: number;
}

export const UpRoughTingVoicePlates: React.FC<UpRoughTingVoicePlatesProps> = ({ config, change, voice, width }) => {
  const L = tingVoiceLayout(width);
  const rows = tingVoiceRows(config), slot = tingVoiceValue(config, 'slot');
  const rowName = (i: number): string => `${i + 1} ${TING_VOICE_EFFECTS[rows[i].effect].label}`;

  /** A knob of a control that is one number (TING_VOICE_PARAMS). */
  const dial = (key: string, cx: number, cy: number, legend: string, route?: string, r = 10) => {
    const p = tingVoiceParam(key)!;
    return (
      <VoiceDial key={key} id={key} cx={cx} cy={cy} r={r} name={p.label} legend={legend} value={tingVoiceValue(config, key)} min={p.min} max={p.max} def={p.def}
        steps={p.options?.length} say={(v) => p.options?.[v - p.min] ?? (p.max > 255 ? shown(v) : String(v))} route={route} quiet={TING_VOICE_SILENT.has(key)}
        onChange={(v) => change((now) => withTingVoiceValue(now, key, v))} />
    );
  };

  const sounds = [{ number: 0, name: 'Empty' }, ...(config.sounds ?? [])];
  const sample = (n: number) => {
    const x = INPUT + (n - 1) * L.slot, at = (k: number) => x + L.slot * (k + 0.5) / 4, chosen = n === slot;
    const number = tingVoiceValue(config, `sound${n}`), found = sounds.findIndex((s) => s.number === number), mode = tingVoiceParam(`playMode${n}`)!, loop = tingVoiceValue(config, `loop${n}`) === 1;
    return (
      <g key={n} data-voice-slot={n}>
        <RealLamp cx={x + 10} cy={36} r={3} color={TING_ACCENT} lit={chosen} />
        {print(x + 19, 40, `Sample ${n}`, { weight: chosen ? 500 : undefined, color: chosen ? TING_ACCENT : TING_DARK })}
        <Readout x={x + 4} y={48} width={L.slot - 12} lines={[found > 0 ? `${number} ${sounds[found].name}` : found === 0 ? 'Empty' : `Sound ${number}`, mode.options![tingVoiceValue(config, `playMode${n}`)]]} />
        {/* the knob steps through the sounds of the instrument; the number it stores is the sound's own */}
        <VoiceDial id={`sound${n}`} cx={at(0)} cy={108} name={tingVoiceParam(`sound${n}`)!.label} legend="Sound" value={Math.max(0, found)} min={0} max={sounds.length - 1} steps={sounds.length}
          say={(i) => (i ? `${sounds[i].number} ${sounds[i].name}` : 'Empty')} onChange={(i) => change((now) => withTingVoiceValue(now, `sound${n}`, sounds[i].number))} />
        {dial(`playMode${n}`, at(1), 108, 'Play Mode')}
        {/* MIDI turns the controls of the chosen slot */}
        {dial(`duck${n}`, at(2), 108, 'Duck', chosen ? 'duck' : undefined)}
        <g data-voice={`loop${n}`}>
          <KeyCap x={x + L.slot * 3 / 4 + 1} y={97} width={L.slot / 4 - 9} height={22} text="Loop" label={tingVoiceParam(`loop${n}`)!.label} on={loop} onPress={() => change((now) => withTingVoiceValue(now, `loop${n}`, loop ? 0 : 1))} />
        </g>
      </g>
    );
  };

  const shape = tingVoiceParam('lfoShape')!, shapeNow = tingVoiceValue(config, 'lfoShape');
  const mover = (name: TingVoiceMover, m: number) => {
    const x = LFO + m * L.mover, at = (k: number) => x + L.mover * (k + 0.5) / 3, who = MOVER_NAMES[name];
    const now = config.voice?.[name];
    const targets = [{ value: '', label: 'Nothing' }, ...(name === 'lfo' ? [] : [{ value: 'lfo', label: 'LFO' }]), ...rows.map((_, i) => ({ value: String(i), label: rowName(i) }))];
    const here = now ? (now.lfo ? 'lfo' : String(now.row)) : '';
    const params = now?.lfo ? TING_VOICE_LFO_PARAMS.map((key) => key[0].toUpperCase() + key.slice(1)) : TING_VOICE_EFFECTS[rows[now?.row ?? -1]?.effect ?? 0].params.map((p) => p.label);
    const range = (now ? tingVoiceDepthRange(config, now) : 0) || 1;
    const aim = (row: string, param: number, depth: number) => change((c) => withTingVoiceTarget(c, name, row === '' ? undefined : { row: row === 'lfo' ? 0 : Number(row), param, depth, lfo: row === 'lfo' }));
    const target = Math.max(0, targets.findIndex((t) => t.value === here));
    return (
      <g key={name} data-voice-mover={name}>
        {print(x + 6, 40, `${who} moves`, { opacity: 0.7 })}
        <Readout x={x + 4} y={48} width={L.mover - 12} lines={[now ? `${targets[target].label}: ${params[now.param] ?? ''}` : 'Nothing']} />
        <VoiceDial id={`${name}.target`} cx={at(0)} cy={102} name={`${who} moves`} legend="Target" value={target} min={0} max={targets.length - 1} steps={targets.length}
          say={(i) => targets[i].label} onChange={(i) => aim(targets[i].value, 0, 0)} />
        {/* never hidden: with no target these two stand still and turn nothing */}
        <VoiceDial id={`${name}.parameter`} cx={at(1)} cy={102} name={`Parameter ${who} moves`} legend="Parameter" value={now?.param ?? 0} min={0} max={Math.max(0, params.length - 1)} steps={Math.max(1, params.length)}
          say={(i) => params[i] ?? 'None'} onChange={(i) => { if (now && i !== now.param) aim(here, i, 0); }} />
        <VoiceDial id={`${name}.depth`} cx={at(2)} cy={102} name={`${who} Depth`} legend="Depth" value={now?.depth ?? 0} min={-range} max={range} def={0} say={shown}
          onChange={(v) => { if (now) aim(here, now.param, v); }} />
      </g>
    );
  };

  const full = rows.length >= TING_VOICE_ROWS;
  const chainTitle = `${config.voice?.name ? `Effect chain: ${config.voice.name}` : 'Effect chain'}${rows.length ? '' : ' (empty: the voice section is silent)'}${full ? ' (full)' : ''}`;

  return (
    // shortcut: the case's shadow is spelled as in UpRoughTingDesktop.tsx, move both to one name in tingParts.tsx when that file is free
    <div data-voice-plates className="flex flex-col gap-2 p-3.5 rounded-lg" style={{ width, background: TING_CASE, boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.7), inset 0 -3px 0 rgba(0,0,0,0.14), 0 2px 6px rgba(0,0,0,0.45)' }}>
      <div className="flex gap-2">
        {/* the microphone lies in a dark well of the case, as the display does */}
        <div className="shrink-0 rounded flex items-center justify-center" style={{ width: WELL, background: TING_WELL, boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.6)' }}>
          <UpRoughTingVoiceFront {...voice} />
        </div>
        <div className="flex flex-col gap-2">
          <Plate width={L.right} height={HEIGHT} title="Voice samples">
            {print(10, 40, 'Input', { opacity: 0.7 })}
            {dial('inputGain', 38, 104, 'Gain', 'inputGain', 12)}
            {dial('inputSend', 94, 104, 'Send', 'inputSend', 12)}
            {Array.from({ length: TING_VOICE_SLOTS }, (_, i) => sample(i + 1))}
          </Plate>
          <Plate width={L.right} height={HEIGHT} title="LFO, handle and shake">
            {print(10, 40, 'Shape', { opacity: 0.7 })}
            <g data-voice="lfoShape">
              {shape.options!.map((name, i) => (
                <KeyCap key={name} x={10 + (i % 2) * 68} y={48 + Math.floor(i / 2) * 30} width={62} height={22} text={name} label={`LFO Shape ${name}`} on={shapeNow === i}
                  onPress={() => change((now) => withTingVoiceValue(now, 'lfoShape', i))} />
              ))}
            </g>
            {dial('lfoSpeed', 174, 76, 'Speed', 'lfoSpeed', 12)}
            {dial('lfoPhase', 224, 76, 'Phase', 'lfoPhase', 12)}
            {TING_VOICE_MOVERS.map(mover)}
          </Plate>
        </div>
      </div>
      <Plate width={L.inner} height={ROWS_FROM + rows.length * ROW + 4} title={chainTitle}>
        {print(10, 46, 'Add effect', { opacity: 0.7 })}
        {/* never disabled: with the chain full a press adds nothing, and the title says full */}
        {TING_VOICE_EFFECTS.slice(1).map((e, i) => (
          <KeyCap key={e.name} x={ADD_FROM + i * L.add} y={32} width={L.add - 5} height={20} text={e.label} label={`Add effect ${e.label}`}
            onPress={() => change((c) => withTingVoiceEffect(c, tingVoiceRows(c).length, i + 1))} />
        ))}
        {rows.map((r, i) => {
          const y = ROWS_FROM + i * ROW;
          return (
            <g key={i} data-voice-row={i}>
              <line x1={10} y1={y - 3} x2={L.inner - 10} y2={y - 3} stroke={TING_DARK} strokeOpacity={0.18} />
              <Readout x={12} y={y + 8} width={150} lines={[rowName(i), BUSES[r.bus ?? 0]]} />
              <VoiceDial id={`${i}.effect`} cx={198} cy={y + 18} name={`Effect of row ${i + 1}`} legend="Effect" value={r.effect} min={1} max={TING_VOICE_EFFECTS.length - 1} steps={TING_VOICE_EFFECTS.length - 1}
                say={(v) => TING_VOICE_EFFECTS[v].label} onChange={(v) => change((c) => withTingVoiceEffect(c, i, v))} />
              <VoiceDial id={`${i}.bus`} cx={252} cy={y + 18} name={`Bus of row ${i + 1}`} legend="Bus" value={r.bus ?? 0} min={0} max={2} steps={3} say={(v) => BUSES[v]} onChange={(v) => change((c) => withTingVoiceBus(c, i, v))} />
              {TING_VOICE_EFFECTS[r.effect].params.map((p, k) => (
                <VoiceDial key={`${r.effect}-${p.key}`} id={`${i}.${p.key}`} cx={PARAMS_FROM + L.param * (k + 0.5)} cy={y + 18} name={p.label} legend={p.label} value={tingVoiceRowValue(config, i, k)}
                  min={p.low} max={p.high} def={p.start} say={shown} route={`${i}.${p.key}`} onChange={(v) => change((c) => withTingVoiceRowValue(c, i, k, v))} />
              ))}
              {/* never disabled: Up on the first row and Down on the last move nothing */}
              <KeyCap x={L.inner - 172} y={y + 8} width={40} height={22} text="Up" label={`Move row ${i + 1} up`} onPress={() => { if (i > 0) change((c) => withTingVoiceRowMoved(c, i, i - 1)); }} />
              <KeyCap x={L.inner - 124} y={y + 8} width={48} height={22} text="Down" label={`Move row ${i + 1} down`} onPress={() => { if (i < rows.length - 1) change((c) => withTingVoiceRowMoved(c, i, i + 1)); }} />
              <KeyCap x={L.inner - 68} y={y + 8} width={58} height={22} text="Remove" label={`Remove row ${i + 1}`} onPress={() => change((c) => withoutTingVoiceRow(c, i))} />
            </g>
          );
        })}
      </Plate>
    </div>
  );
};
