/**
 * The AProSys panel was read only (owner report 2026-12-20: "pass but read only"). Every value the player reads of an
 * instrument has a control here, each control can be reached by scrolling, and a turn of one changes its own bytes only.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeAProSysInstrument, parseAProSysFile, readSections } from '@/lib/import/formats/AProSysParser';
import {
  INSTRUMENT_FIELDS, INSTRUMENT_SIZE, UNREAD_BYTES, SAMPLE_RECORD_SIZE, envelopeLevelField, envelopeTicksField,
  readField, reachableSampleRecords, sampleRecordControls, sampleRecordFields, writeField, type AProSysField,
} from '@/lib/import/formats/aProSysInstrument';
import { useFormatStore } from '@/stores/useFormatStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { AProSysControls } from '../AProSysControls';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, { get: () => () => {}, set: () => true }) as never);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const file = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/aprosys/Petter A. Urkedal/cliffs.aps')));
const config = decodeAProSysInstrument(file, 3)!; // instrument 4
const envelopes = INSTRUMENT_FIELDS.envelopes;
const recordFields = [
  ...INSTRUMENT_FIELDS.sound, ...INSTRUMENT_FIELDS.pitch, ...INSTRUMENT_FIELDS.volume, ...envelopes.flatMap((e) => [e.speed, e.start, ...e.more]),
];

describe('AProSysControls', () => {
  it('the fields cover every bit of the record but the byte the player does not read', () => {
    const covered = new Set(recordFields.flatMap((f) => Array.from({ length: f.width }, (_, n) => f.bit + n)));
    const missing = Array.from({ length: INSTRUMENT_SIZE * 8 }, (_, b) => b).filter((b) => !covered.has(b));
    expect([...new Set(missing.map((b) => b >> 3))]).toEqual(UNREAD_BYTES);
  });

  it('a field is written without touching any other bit', () => {
    for (const f of recordFields) {
      const value = readField(config.record, 0, f);
      const other = f.signed ? -value - 1 : 2 ** f.width - 1 - value;
      const changed = writeField(config.record, 0, f, other);
      expect(readField(changed, 0, f), f.label).toBe(other);
      expect(writeField(changed, 0, f, value), f.label).toEqual(config.record);
    }
  });

  it('shows a control for every value, inside one scroller', () => {
    render(<AProSysControls config={config} onChange={() => {}} />);
    const records = config.samples.length / SAMPLE_RECORD_SIZE;
    const inRecord = sampleRecordControls(config.samples, 0).filter((f) => !f.names && f.width > 1).length;
    const knobs = screen.getAllByRole('slider');
    expect(knobs).toHaveLength(recordFields.length + config.envelopes.length + records * inRecord);
    for (const knob of knobs) {
      const flow = knob.closest('.synth-controls-flow');
      expect(flow!.parentElement!.className).toContain('overflow-y-auto');
      expect(flow!.className).not.toContain('overflow-y-auto');
    }
  });

  it('a knob sends the edited table', () => {
    const onChange = vi.fn();
    render(<AProSysControls config={config} onChange={onChange} />);
    fireEvent.keyDown(screen.getAllByRole('slider')[0]!, { key: 'ArrowUp' });
    expect(onChange).toHaveBeenCalledWith({ record: [config.record[0]! + 1, ...config.record.slice(1)] });
  });

  it('a field the player reads of a reached record has its control', () => {
    for (const { record, role } of reachableSampleRecords(config)) {
      const shown = sampleRecordControls(config.samples, record).map((f) => `${f.label} ${f.bit}`);
      for (const f of sampleRecordFields(config.samples, record, role)) expect(shown).toContain(`${f.label} ${f.bit}`);
    }
  });

  // Owner 2026-12-20: "when i pull some knobs new ones appear?"
  it('no edit adds, removes or remounts a control', { timeout: 60_000 }, () => {
    const { container, rerender } = render(<AProSysControls config={config} onChange={() => {}} />);
    const controls = () => [...container.querySelectorAll('[role="slider"], button')];
    const before = controls();
    const edits: ['record' | 'envelopes' | 'samples', number, AProSysField][] = [
      ...recordFields.map((f) => ['record', 0, f] as ['record', number, AProSysField]),
      ...[3, 4, 7].flatMap((p) => [envelopeTicksField(p), envelopeLevelField(p)]).map((f) => ['envelopes', 0, f] as ['envelopes', number, AProSysField]),
      ...sampleRecordControls(config.samples, 3).map((f) => ['samples', 3 * SAMPLE_RECORD_SIZE, f] as ['samples', number, AProSysField]),
    ];
    for (const [table, base, f] of edits) {
      for (const value of [0, 1, 2, 3, 2 ** f.width - 1]) {
        rerender(<AProSysControls config={{ ...config, [table]: writeField(config[table], base, f, value) }} onChange={() => {}} />);
        const now = controls();
        expect(now.length, `${table} ${f.label} = ${value}`).toBe(before.length);
        expect(now.every((el, n) => el === before[n]), `${table} ${f.label} = ${value}`).toBe(true);
      }
    }
  });

  it('the tables of the loaded song have controls, and a turn of one writes the module', () => {
    const song = parseAProSysFile(file.slice().buffer as ArrayBuffer, 'cliffs.aps');
    const before = useFormatStore.getState();
    useFormatStore.setState({ uadeEditableFileData: file.slice().buffer as ArrayBuffer, uadePatternLayout: song.uadePatternLayout });
    useTrackerStore.setState({ patterns: song.patterns });
    try {
      render(<AProSysControls config={config} onChange={() => {}} />);
      for (const title of ['Steps of the Song', 'Tracks of the Song', 'Arpeggio Table of the Song', 'Sample Data of the Song']) expect(screen.getByText(title)).toBeTruthy();
      const length = within(screen.getByText('Row Length').parentElement!).getByRole('slider');
      fireEvent.keyDown(length, { key: 'ArrowUp' });
      const at = readSections(file)![1]!.at;
      expect(new Uint8Array(useFormatStore.getState().uadeEditableFileData!)[at]).toBe(file[at]! + 1);
    } finally {
      useFormatStore.setState({ uadeEditableFileData: before.uadeEditableFileData, uadePatternLayout: before.uadePatternLayout });
    }
  });
});
