/**
 * AProSysControls.tsx - AProSys instrument editor.
 *
 * Shows every value the player reads: the instrument's record, then the song's whole envelope table and all its sample
 * records (field table: aProSysInstrument.ts). Which of the points and records an instrument uses follows from their
 * values, so a panel of only the used ones gained and lost knobs while one was turned. Here every control is always
 * there, and a line of text says what this instrument uses. An edit goes to the store; the exporter writes it into the
 * module, which the playing engine is handed (useTrackerStore).
 */
import React, { useCallback, useEffect, useRef } from 'react';
import type { AProSysConfig } from '@/types/instrument';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import { BarChart, ParamKnobCell, ParamSection } from '@components/instruments/shared';
import {
  INSTRUMENT_FIELDS, SAMPLE_RECORD_SIZE, UNREAD_BYTES, envelopeLevelField, envelopePairs, envelopeTicksField,
  reachableSampleRecords, readField, sampleRecordControls, sampleRecordFields, writeField, type AProSysField,
} from '@/lib/import/formats/aProSysInstrument';

type Table = 'record' | 'envelopes' | 'samples';
type SetField = (table: Table, base: number, field: AProSysField, value: number) => void;

const ROLE_TITLES = { sound: 'sound', comb: 'comb filter', leaky: 'leaky filter' };
const HINT = 'text-[10px] text-text-muted';

interface FieldControlProps {
  table: Table;
  base: number;
  field: AProSysField;
  value: number;
  /** The highest value that points inside the song, for a field that counts something */
  limit?: number;
  color: string;
  set: SetField;
}

/** One value. Memoized on the value: a song has up to 500 of them and a turn changes a few. */
const FieldControl = React.memo<FieldControlProps>(({ table, base, field, value, limit, color, set }) => {
  const { label } = field;
  if (field.names) {
    const names = value in field.names ? field.names : { ...field.names, [value]: `Unknown (${value})` };
    return (
      <CustomSelect title={label} prefix={`${label}: `} value={String(value)}
        options={Object.entries(names).map(([v, name]) => ({ value: v, label: name }))}
        onChange={(v) => set(table, base, field, Number(v))} />
    );
  }
  if (field.width === 1) {
    return <Toggle label={label} size="sm" value={value === 1} onChange={(on) => set(table, base, field, on ? 1 : 0)} />;
  }
  const min = field.signed ? -(2 ** (field.width - 1)) : 0;
  const max = Math.min(limit ?? Infinity, 2 ** (field.signed ? field.width - 1 : field.width) - 1);
  return (
    <ParamKnobCell label={label}>
      <Knob value={value} min={min} max={Math.max(max, value)} step={1} size="sm" color={color} bipolar={min < 0}
        onChange={(v) => set(table, base, field, Math.round(v))} formatValue={(v) => Math.round(v).toString()} />
    </ParamKnobCell>
  );
}, (a, b) => a.value === b.value && a.limit === b.limit && a.color === b.color && a.set === b.set
  && a.table === b.table && a.base === b.base && a.field.bit === b.field.bit && a.field.label === b.field.label && a.field.names === b.field.names);
FieldControl.displayName = 'FieldControl';

interface AProSysControlsProps {
  config: AProSysConfig;
  onChange: (updates: Partial<AProSysConfig>) => void;
}

export const AProSysControls: React.FC<AProSysControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);
  const { accent, knob } = useInstrumentColors('#ff8844', { knob: '#ffaa66', dim: '#331a00' });

  const set = useCallback<SetField>((table, base, field, value) => {
    const bytes = writeField(configRef.current[table], base, field, value);
    configRef.current = { ...configRef.current, [table]: bytes };
    onChange({ [table]: bytes });
  }, [onChange]);

  const limits = { envelopePairs: (config.envelopes.length >> 1) - 1, sampleWords: config.sampleWords };
  const control = (table: Table, base: number, field: AProSysField) => (
    <FieldControl key={`${table}-${base}-${field.bit}-${field.label}`} table={table} base={base} field={field}
      value={readField(config[table], base, field)} limit={field.counts && limits[field.counts]} color={knob} set={set} />
  );
  const row = (children: React.ReactNode) => <div className="flex flex-wrap items-start gap-3">{children}</div>;
  const pointsOf = (start: AProSysField) => envelopePairs(config.envelopes, readField(config.record, 0, start));
  const reached = reachableSampleRecords(config);
  const count = (length: number, size: number) => Array.from({ length: Math.floor(length / size) }, (_, n) => n);

  return (
    // The scroller is outside the column flow: columns inside a height-limited box spill sideways.
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="synth-controls-flow flex flex-col gap-3 p-3">
        <ParamSection title="Sound">{row(INSTRUMENT_FIELDS.sound.map((f) => control('record', 0, f)))}</ParamSection>
        <ParamSection title="Volume">{row(INSTRUMENT_FIELDS.volume.map((f) => control('record', 0, f)))}</ParamSection>
        <ParamSection title="Pitch">{row(INSTRUMENT_FIELDS.pitch.map((f) => control('record', 0, f)))}</ParamSection>
        {INSTRUMENT_FIELDS.envelopes.map((e) => {
          const pairs = pointsOf(e.start);
          const levels = pairs.filter((p) => config.envelopes[p * 2] !== 0).map((p) => readField(config.envelopes, 0, envelopeLevelField(p)));
          return (
            <ParamSection key={e.title} title={e.title}>
              <BarChart data={levels} width={320} height={56} color={accent} signed maxValues={Math.max(1, levels.length)} />
              {row([e.speed, e.start, ...e.more].map((f) => control('record', 0, f)))}
              <div className={HINT}>
                Uses points {pairs[0] ?? '-'} to {pairs.at(-1) ?? '-'} of the song's table.{readField(config.record, 0, e.speed) === 0 && ' Speed 0: it stands still.'}
              </div>
            </ParamSection>
          );
        })}
        <ParamSection title="Envelope Points of the Song">
          <div className={HINT}>
            A point with 0 ticks ends its envelope: the player jumps by its Level, counted in points. Instruments that use the same points change together.
          </div>
          {row(count(config.envelopes.length, 2).map((p) => (
            <div key={p} className="flex flex-col gap-1">
              <span className={HINT}>Point {p}</span>
              <div className="flex">{[envelopeTicksField(p), envelopeLevelField(p)].map((f) => control('envelopes', 0, f))}</div>
            </div>
          )))}
        </ParamSection>
        {count(config.samples.length, SAMPLE_RECORD_SIZE).map((record) => {
          const roles = reached.filter((r) => r.record === record).map((r) => r.role);
          const read = new Set(roles.flatMap((role) => sampleRecordFields(config.samples, record, role).map((f) => f.label)));
          return (
            <ParamSection key={record} title={`Sample Record ${record} of the Song`}>
              <div className={HINT}>
                {roles.length > 0
                  ? `This instrument uses it as ${roles.map((r) => ROLE_TITLES[r]).join(' and ')} and reads: ${[...read].join(', ')}.`
                  : 'This instrument does not use it.'}
              </div>
              {row(sampleRecordControls(config.samples, record).map((f) => control('samples', record * SAMPLE_RECORD_SIZE, f)))}
            </ParamSection>
          );
        })}
        <div className={HINT}>
          A record holds 6 bytes that a sample, a wave and a filter read in different ways, so some of its controls move together.
        </div>
        <ParamSection title="Unknown bytes (the player does not read them)">
          <div className="flex flex-wrap gap-3 text-[10px] text-text-muted">
            {UNREAD_BYTES.map((at) => (
              <span key={at}>Byte {at} <span className="font-mono">${config.record[at]!.toString(16).toUpperCase().padStart(2, '0')}</span></span>
            ))}
          </div>
        </ParamSection>
      </div>
    </div>
  );
};
