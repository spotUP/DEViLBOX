/**
 * AProSysControls.tsx - AProSys instrument editor.
 *
 * Shows every value the player reads of an instrument: its record, the points of its envelopes and the sample records
 * it reaches (field table: aProSysInstrument.ts). An edit goes to the store; the exporter writes it into the module,
 * which the playing engine is handed (useTrackerStore).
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
  reachableSampleRecords, readField, sampleRecordFields, writeField, type AProSysField,
} from '@/lib/import/formats/aProSysInstrument';

type Table = 'record' | 'envelopes' | 'samples';

const ROLE_TITLES = { sound: 'Sound', comb: 'Comb Filter', leaky: 'Leaky Filter' };

interface AProSysControlsProps {
  config: AProSysConfig;
  onChange: (updates: Partial<AProSysConfig>) => void;
}

export const AProSysControls: React.FC<AProSysControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);
  const { accent, knob } = useInstrumentColors('#ff8844', { knob: '#ffaa66', dim: '#331a00' });

  const set = useCallback((table: Table, base: number, field: AProSysField, value: number) => {
    const bytes = writeField(configRef.current[table], base, field, value);
    configRef.current = { ...configRef.current, [table]: bytes };
    onChange({ [table]: bytes });
  }, [onChange]);

  const control = (table: Table, base: number, field: AProSysField, label = field.label) => {
    const value = readField(config[table], base, field);
    const key = `${table}-${base}-${field.bit}-${label}`;
    if (field.names) {
      const names = value in field.names ? field.names : { ...field.names, [value]: `Unknown (${value})` };
      return (
        <CustomSelect key={key} title={label} prefix={`${label}: `} value={String(value)}
          options={Object.entries(names).map(([v, name]) => ({ value: v, label: name }))}
          onChange={(v) => set(table, base, field, Number(v))} />
      );
    }
    if (field.width === 1) {
      return <Toggle key={key} label={label} size="sm" value={value === 1} onChange={(on) => set(table, base, field, on ? 1 : 0)} />;
    }
    const min = field.signed ? -(2 ** (field.width - 1)) : 0;
    const limit = field.counts === 'envelopePairs' ? (config.envelopes.length >> 1) - 1
      : field.counts === 'sampleWords' ? Math.min(config.sampleWords, 2 ** field.width - 1)
        : 2 ** (field.signed ? field.width - 1 : field.width) - 1;
    return (
      <ParamKnobCell key={key} label={label}>
        <Knob value={value} min={min} max={Math.max(limit, value)} step={1} size="sm" color={knob} bipolar={min < 0}
          onChange={(v) => set(table, base, field, Math.round(v))} formatValue={(v) => Math.round(v).toString()} />
      </ParamKnobCell>
    );
  };
  const row = (children: React.ReactNode) => <div className="flex flex-wrap items-start gap-3">{children}</div>;

  return (
    // The scroller is outside the column flow: columns inside a height-limited box spill sideways.
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="synth-controls-flow flex flex-col gap-3 p-3">
        <ParamSection title="Sound">{row(INSTRUMENT_FIELDS.sound.map((f) => control('record', 0, f)))}</ParamSection>
        <ParamSection title="Volume">{row(INSTRUMENT_FIELDS.volume.map((f) => control('record', 0, f)))}</ParamSection>
        <ParamSection title="Pitch">{row(INSTRUMENT_FIELDS.pitch.map((f) => control('record', 0, f)))}</ParamSection>
        {INSTRUMENT_FIELDS.envelopes.map((e) => {
          const pairs = envelopePairs(config.envelopes, readField(config.record, 0, e.start));
          const levels = pairs.filter((p) => config.envelopes[p * 2] !== 0).map((p) => readField(config.envelopes, 0, envelopeLevelField(p)));
          return (
            <ParamSection key={e.title} title={e.title}>
              <BarChart data={levels} width={320} height={56} color={accent} signed maxValues={Math.max(1, levels.length)} />
              {row([e.speed, e.start, ...e.more].map((f) => control('record', 0, f)))}
              {row(pairs.flatMap((p) => [
                control('envelopes', 0, envelopeTicksField(p), `Point ${p} Ticks`),
                control('envelopes', 0, envelopeLevelField(p), config.envelopes[p * 2] === 0 ? `Point ${p} Jump` : `Point ${p} Level`),
              ]))}
            </ParamSection>
          );
        })}
        {reachableSampleRecords(config).map(({ record, role }) => (
          <ParamSection key={`${record}-${role}`} title={`Record ${record}: ${ROLE_TITLES[role]}`}>
            {row(sampleRecordFields(config.samples, record, role).map((f) => control('samples', record * SAMPLE_RECORD_SIZE, f)))}
          </ParamSection>
        ))}
        <div className="text-[10px] text-text-muted">
          Envelope points and records belong to the song: instruments that use the same ones change together. A point with 0 ticks jumps.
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
