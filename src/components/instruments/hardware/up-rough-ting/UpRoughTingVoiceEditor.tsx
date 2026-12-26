/**
 * UpRoughTingVoiceEditor.tsx - what the voice section holds that the drawn microphone has no control for: the chain
 * of effects with its values, where handle, shake and the LFO go, the LFO, and the settings of the chosen sample
 * slot. On the box a pack file sets these. Preset, sample, play, level, handle and shake are on the drawing only.
 */
import React from 'react';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import type { UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import {
  TING_VOICE_EFFECTS, TING_VOICE_LFO_PARAMS, TING_VOICE_MOVERS, TING_VOICE_ONE, TING_VOICE_ROWS, TING_VOICE_SILENT, TING_VOICE_SLOT_KEYS,
  tingVoiceDepthRange, tingVoiceParam, tingVoiceRows, tingVoiceRowValue, tingVoiceValue, withTingVoiceBus, withTingVoiceEffect, withTingVoiceRowMoved,
  withTingVoiceRowValue, withTingVoiceTarget, withTingVoiceValue, withoutTingVoiceRow, type TingVoiceMover,
} from '@engine/upRoughTing/upRoughTingVoice';

const SECTION = 'bg-dark-bgSecondary border border-dark-border rounded p-2 flex flex-wrap items-end gap-3';
const TITLE = 'w-full text-[11px] font-medium text-text-secondary';
const LABEL = 'text-[10px] text-text-muted';
const SELECT = 'min-w-[7rem]';
const MOVER_NAMES: Record<TingVoiceMover, string> = { handle: 'Handle', shake: 'Shake', lfo: 'LFO' };
/** The core's numbers are the pack's numbers times 10000. */
const shown = (value: number): string => String(Math.round(value / (TING_VOICE_ONE / 1000)) / 1000);
const EFFECT_OPTIONS = TING_VOICE_EFFECTS.map((e, i) => ({ value: String(i), label: e.label })).slice(1);
const BUS_OPTIONS = [{ value: '0', label: 'Series' }, { value: '1', label: 'Bus 1' }, { value: '2', label: 'Bus 2' }];
const LFO_ROW = 'lfo';

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="flex flex-col gap-1"><span className={LABEL}>{label}</span>{children}</label>
);

export interface UpRoughTingVoiceEditorProps {
  config: UpRoughTingConfig;
  /** Every change starts from what the store holds now. */
  change: (edit: (now: UpRoughTingConfig) => UpRoughTingConfig) => void;
}

export const UpRoughTingVoiceEditor: React.FC<UpRoughTingVoiceEditorProps> = ({ config, change }) => {
  const rows = tingVoiceRows(config), slot = tingVoiceValue(config, 'slot');
  const rowOptions = rows.map((r, i) => ({ value: String(i), label: `${i + 1} ${TING_VOICE_EFFECTS[r.effect].label}` }));

  /** A control that is one number: a select where it has names, else a knob. */
  const control = (key: string, label: string, route = key) => {
    const p = tingVoiceParam(key)!, value = tingVoiceValue(config, key), set = (v: number) => change((now) => withTingVoiceValue(now, key, v));
    if (key.startsWith('sound')) {
      const sounds = [{ value: '0', label: 'Empty' }, ...(config.sounds ?? []).map((s) => ({ value: String(s.number), label: `${s.number} ${s.name}` }))];
      return <Field key={key} label={label}><CustomSelect className={SELECT} value={String(value)} options={sounds} onChange={(v) => set(Number(v))} /></Field>;
    }
    if (p.options) {
      return (
        <Field key={key} label={label}>
          <CustomSelect className={SELECT} value={String(value)} options={p.options.map((o, i) => ({ value: String(p.min + i), label: o }))} onChange={(v) => set(Number(v))} />
        </Field>
      );
    }
    return (
      <Knob key={key} size="sm" label={TING_VOICE_SILENT.has(key) ? `${label} (no sound yet)` : label} value={value} min={p.min} max={p.max} defaultValue={p.def}
        paramKey={`upRoughTing.voice.${route}`} formatValue={p.max > 255 ? shown : undefined} onChange={set} />
    );
  };

  const target = (mover: TingVoiceMover) => {
    const now = config.voice?.[mover], at = now ? (now.lfo ? LFO_ROW : String(now.row)) : '';
    const params = now?.lfo ? TING_VOICE_LFO_PARAMS.map((key) => ({ key, label: key[0].toUpperCase() + key.slice(1) })) : TING_VOICE_EFFECTS[rows[now?.row ?? -1]?.effect ?? 0].params;
    const range = now ? tingVoiceDepthRange(config, now) : 0;
    const aim = (row: string, param = 0, depth = now?.depth ?? 0) => change((c) => withTingVoiceTarget(c, mover, row === '' ? undefined : { row: row === LFO_ROW ? 0 : Number(row), param, depth, lfo: row === LFO_ROW }));
    return (
      <div key={mover} className="flex items-end gap-2">
        <Field label={`${MOVER_NAMES[mover]} moves`}>
          <CustomSelect className={SELECT} value={at} onChange={(v) => aim(v, 0, 0)}
            options={[{ value: '', label: 'Nothing' }, ...(mover === 'lfo' ? [] : [{ value: LFO_ROW, label: 'LFO' }]), ...rowOptions]} />
        </Field>
        <Field label="Parameter">
          <CustomSelect className={SELECT} value={now ? String(now.param) : ''} disabled={!now} placeholder="None"
            options={params.map((p, i) => ({ value: String(i), label: p.label }))} onChange={(v) => aim(at, Number(v), 0)} />
        </Field>
        {/* never hidden: with no target it stands at 0 and turns nothing */}
        <Knob size="sm" label={`${MOVER_NAMES[mover]} Depth`} value={now?.depth ?? 0} min={-(range || 1)} max={range || 1} defaultValue={0} bipolar formatValue={shown}
          onChange={(v) => { if (now) aim(at, now.param, v); }} />
      </div>
    );
  };

  return (
    <div className="w-full max-w-3xl flex flex-col gap-2" data-voice-editor>
      <div className={SECTION}>
        <div className={TITLE}>Voice sample {slot}</div>
        {/* the whole names: Sound and Loop alone are keys of the box */}
        {TING_VOICE_SLOT_KEYS.map((key) => control(`${key}${slot}`, tingVoiceParam(`${key}${slot}`)!.label, key))}
      </div>
      <div className={SECTION}>
        <div className={TITLE}>LFO, handle and shake</div>
        {control('lfoShape', 'Shape')}{control('lfoSpeed', 'Speed')}{control('lfoPhase', 'Phase')}
        {TING_VOICE_MOVERS.map(target)}
      </div>
      <div className={SECTION}>
        <div className={TITLE}>{config.voice?.name ? `Effect chain: ${config.voice.name}` : 'Effect chain'}{rows.length ? '' : ' (empty: the voice section is silent)'}</div>
        {rows.map((r, i) => (
          <div key={i} className="w-full flex flex-wrap items-end gap-2 border-t border-dark-border pt-2" data-voice-row={i}>
            <Field label={`Row ${i + 1}`}>
              <CustomSelect className={SELECT} value={String(r.effect)} options={EFFECT_OPTIONS} onChange={(v) => change((c) => withTingVoiceEffect(c, i, Number(v)))} />
            </Field>
            <Field label="Bus">
              <CustomSelect className="min-w-[5rem]" value={String(r.bus ?? 0)} options={BUS_OPTIONS} onChange={(v) => change((c) => withTingVoiceBus(c, i, Number(v)))} />
            </Field>
            {TING_VOICE_EFFECTS[r.effect].params.map((p, k) => (
              <Knob key={`${r.effect}-${p.key}`} size="sm" label={p.label} value={tingVoiceRowValue(config, i, k)} min={p.low} max={p.high} defaultValue={p.start}
                bipolar={p.low < 0} paramKey={`upRoughTing.voice.${i}.${p.key}`} formatValue={shown} onChange={(v) => change((c) => withTingVoiceRowValue(c, i, k, v))} />
            ))}
            <div className="ml-auto flex gap-1">
              <Button variant="ghost" size="sm" disabled={i === 0} onClick={() => change((c) => withTingVoiceRowMoved(c, i, i - 1))}>Up</Button>
              <Button variant="ghost" size="sm" disabled={i === rows.length - 1} onClick={() => change((c) => withTingVoiceRowMoved(c, i, i + 1))}>Down</Button>
              <Button variant="ghost" size="sm" onClick={() => change((c) => withoutTingVoiceRow(c, i))}>Remove</Button>
            </div>
          </div>
        ))}
        <Field label="Add effect">
          <CustomSelect className={SELECT} value="" placeholder={rows.length < TING_VOICE_ROWS ? 'Choose' : 'Full'} disabled={rows.length >= TING_VOICE_ROWS} options={EFFECT_OPTIONS}
            onChange={(v) => change((c) => withTingVoiceEffect(c, tingVoiceRows(c).length, Number(v)))} />
        </Field>
      </div>
    </div>
  );
};
