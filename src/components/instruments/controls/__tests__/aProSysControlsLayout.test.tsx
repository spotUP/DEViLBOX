/**
 * The AProSys panel was read only (owner report 2026-12-20: "pass but read only"). Every value the player reads of an
 * instrument has a control here, each control can be reached by scrolling, and a turn of one changes its own bytes only.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeAProSysInstrument } from '@/lib/import/formats/AProSysParser';
import {
  INSTRUMENT_FIELDS, INSTRUMENT_SIZE, UNREAD_BYTES, envelopePairs, reachableSampleRecords, readField, sampleRecordFields, writeField,
} from '@/lib/import/formats/aProSysInstrument';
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
    const points = envelopes.reduce((n, e) => n + envelopePairs(config.envelopes, readField(config.record, 0, e.start)).length * 2, 0);
    const inRecords = reachableSampleRecords(config).flatMap(({ record, role }) => sampleRecordFields(config.samples, record, role));
    const knobs = screen.getAllByRole('slider');
    expect(inRecords.length).toBeGreaterThan(0);
    expect(knobs).toHaveLength(recordFields.length + points + inRecords.filter((f) => !f.names && f.width > 1).length);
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
});
