/**
 * AProSysControls.tsx - AProSys instrument editor.
 *
 * Shows every value the player reads: the instrument's record, then the song's whole envelope table and all its sample
 * records (field table: aProSysInstrument.ts). Which of the points and records an instrument uses follows from their
 * values, so a panel of only the used ones gained and lost knobs while one was turned. Here every control is always
 * there, and a line of text says what this instrument uses. An edit goes to the store; the exporter writes it into the
 * module, which the playing engine is handed (useTrackerStore).
 *
 * The song's steps, tracks, arpeggios and sample data follow, one entry at a time: they are the module's (aProSysTables.ts),
 * so they show only while an AProSys song is loaded.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AProSysConfig } from '@/types/instrument';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import { BarChart, ParamKnobCell, ParamSection } from '@components/instruments/shared';
import { WavetableEditor } from '@components/instruments/editors/WavetableEditor';
import { toSynTrackerWave } from '@components/instruments/controls/SynTrackerControls';
import { useFormatStore } from '@stores/useFormatStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { aProSysTable, currentAProSysBytes, loadedAProSysModule, setAProSysField, writeAProSysTable, type AProSysSongTable } from '@/lib/song/aProSysTables';
import {
  ARPEGGIO_JUMP, INSTRUMENT_FIELDS, SAMPLE_RECORD_SIZE, STEP_FIELDS, STEP_SIZE, STEP_VOICE_FIELDS, TRACK_ENTRY_SIZE, TRACK_FIELDS,
  UNREAD_BYTES, arpeggioValueField, envelopeLevelField, envelopePairs,
  envelopeTicksField,
  reachableSampleRecords, readField, sampleRecordControls, sampleRecordFields, writeField, type AProSysField,
} from '@/lib/import/formats/aProSysInstrument';

type ConfigTable = 'record' | 'envelopes' | 'samples';
type Table = ConfigTable | AProSysSongTable;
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
  const min = field.signed ? -(2 ** (field.width - 1)) : Math.min(field.min ?? 0, value);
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

/** Samples of the sample data shown at once */
const WINDOW = 32;

/** The tables of the loaded song that belong to no instrument. */
const SongTables: React.FC<{ config: AProSysConfig; accent: string; knob: string }> = ({ config, accent, knob }) => {
  const module = useFormatStore(loadedAProSysModule);
  const patterns = useTrackerStore((s) => s.patterns);
  // Read again when the module, the grid or this instrument changes: the controls keep their identity otherwise.
  const bytes = useMemo(() => (module && patterns && config ? currentAProSysBytes() : null), [module, patterns, config]);
  const [step, setStep] = useState(0);
  const [entry, setEntry] = useState(0);
  const [part, setPart] = useState(0);
  if (!bytes) return null;

  const steps = [...aProSysTable(bytes, 'steps')];
  const tracks = [...aProSysTable(bytes, 'tracks')];
  const arpeggios = [...aProSysTable(bytes, 'arpeggios')];
  const pcm = aProSysTable(bytes, 'sampleData');
  const last = (length: number, size: number) => Math.max(0, Math.ceil(length / size) - 1);
  const limits: Partial<Record<string, number>> = { trackEntries: last(tracks.length, TRACK_ENTRY_SIZE) };
  const picker = (label: string, value: number, max: number, set: (v: number) => void) => (
    <ParamKnobCell label={label}>
      <Knob value={Math.min(value, max)} min={0} max={Math.max(1, max)} step={1} size="sm" color={accent}
        onChange={(v) => set(Math.min(max, Math.round(v)))} formatValue={(v) => Math.round(v).toString()} />
    </ParamKnobCell>
  );
  const control = (table: AProSysSongTable, data: number[], base: number, field: AProSysField) => (
    <FieldControl key={`${table}-${field.bit}`} table={table} base={base} field={field} value={readField(data, base, field)}
      limit={field.counts && limits[field.counts]} color={knob} set={setAProSysField as SetField} />
  );
  const row = (children: React.ReactNode) => <div className="flex flex-wrap items-start gap-3">{children}</div>;
  const stepAt = Math.min(step, last(steps.length, STEP_SIZE)) * STEP_SIZE;
  const entryAt = Math.min(entry, last(tracks.length, TRACK_ENTRY_SIZE)) * TRACK_ENTRY_SIZE;
  const from = Math.max(0, Math.min(part * WINDOW, pcm.length - WINDOW));
  const wave = Array.from({ length: WINDOW }, (_, n) => (pcm[from + n] ?? 0) ^ 0x80);

  return (
    <>
      <ParamSection title="Steps of the Song">
        {row(<>{picker('Step', step, last(steps.length, STEP_SIZE), setStep)}{STEP_FIELDS.map((f) => control('steps', steps, stepAt, f))}</>)}
        {STEP_VOICE_FIELDS.map((fields, voice) => (
          <div key={voice} className="flex flex-col gap-1">
            <span className={HINT}>Channel {voice + 1}</span>
            {row(fields.map((f) => control('steps', steps, stepAt, f)))}
          </div>
        ))}
        <div className={HINT}>A new row count or first track entry lays the grid out again and empties the undo list.</div>
      </ParamSection>
      <ParamSection title="Tracks of the Song">
        {row(<>{picker('Track Entry', entry, last(tracks.length, TRACK_ENTRY_SIZE), setEntry)}{TRACK_FIELDS.map((f) => control('tracks', tracks, entryAt, f))}</>)}
      </ParamSection>
      <ParamSection title="Arpeggio Table of the Song">
        {row(arpeggios.map((_, n) => (
          <div key={n} className="flex flex-col gap-1">
            <span className={HINT}>Entry {n}</span>
            {[ARPEGGIO_JUMP, arpeggioValueField(readField(arpeggios, n, ARPEGGIO_JUMP) === 1)].map((f) => control('arpeggios', arpeggios, n, f))}
          </div>
        )))}
      </ParamSection>
      {pcm.length > 0 && (
        <ParamSection title="Sample Data of the Song">
          {row(picker('Part', part, last(pcm.length, WINDOW), setPart))}
          <div className={HINT}>Samples {from} to {Math.min(pcm.length, from + WINDOW) - 1} of {pcm.length}.</div>
          <WavetableEditor wavetable={{ id: 0, data: wave, len: WINDOW, max: 255 }} height={160} color={accent}
            onChange={(w) => writeAProSysTable('sampleData', from, toSynTrackerWave(w))} />
        </ParamSection>
      )}
    </>
  );
};

interface AProSysControlsProps {
  config: AProSysConfig;
  onChange: (updates: Partial<AProSysConfig>) => void;
}

export const AProSysControls: React.FC<AProSysControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);
  const { accent, knob } = useInstrumentColors('#ff8844', { knob: '#ffaa66', dim: '#331a00' });

  const set = useCallback<SetField>((name, base, field, value) => {
    const table = name as ConfigTable; // this set is only given the config's tables
    const bytes = writeField(configRef.current[table], base, field, value);
    configRef.current = { ...configRef.current, [table]: bytes };
    onChange({ [table]: bytes });
  }, [onChange]);

  const limits: Partial<Record<string, number>> = { envelopePairs: (config.envelopes.length >> 1) - 1, sampleWords: config.sampleWords };
  const control = (table: ConfigTable, base: number, field: AProSysField) => (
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
        <SongTables config={config} accent={accent} knob={knob} />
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
