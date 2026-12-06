/**
 * FC export must write the instruments' freq macros (arpeggios, wave steps) back into the module:
 * an unedited round trip keeps every macro byte-identical, and an edited arp cell survives export.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseFCFile } from '@/lib/import/formats/FCParser';
import { exportFC } from '@/lib/export/FCExporter';
import { fcEditTables, fcStepCellChange, fcStepRows, makeArpeggioCellChange } from '@/components/fc/fcAdapter';
import type { FCConfig } from '@/types/instrument';

const load = (buf: ArrayBuffer, f: string) => parseFCFile(buf, f);
const macrosOf = (song: ReturnType<typeof load>) => song.instruments.map((i) => i.fc?.freqMacros);

for (const f of ['public/data/songs/future-composer-1.3/adept.smod', 'public/data/songs/future-composer-1.4/anthrox.fc']) {
  describe(`${f}: FC export keeps the freq macros`, () => {
    const b = readFileSync(f);
    const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

    it('round trip keeps every instrument freq macro byte-identical', () => {
      const song = load(buf, f);
      const again = load(exportFC(song), f);
      expect(macrosOf(again)).toEqual(macrosOf(song));
    });

    it('an edited arp cell survives export and re-import', () => {
      const song = load(buf, f);
      const idx = song.instruments.findIndex((i) => i.fc?.freqMacros && fcEditTables(i.fc).arpTable.length > 1);
      expect(idx).toBeGreaterThanOrEqual(0);
      const fc = song.instruments[idx].fc as FCConfig;
      const old = fcEditTables(fc).arpTable[1];
      const value = old === 5 ? 9 : 5;
      let update: Partial<FCConfig> = {};
      makeArpeggioCellChange(fc, (u) => { update = u; })(0, 1, 'semitone', value);
      song.instruments[idx] = { ...song.instruments[idx], fc: { ...fc, ...update } };

      const again = load(exportFC(song), f);
      expect(fcEditTables(again.instruments[idx].fc as FCConfig).arpTable[1]).toBe(value);
    });
  });
}

// Instrument (vol macro) edits must reach the exported module: Play rebuilds from the exporter once an instrument is edited.
describe('anthrox.fc: FC export writes the vol macros', () => {
  const f = 'public/data/songs/future-composer-1.4/anthrox.fc';
  const b = readFileSync(f);
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

  it('unedited export is byte-identical to the loaded file', () => {
    expect(new Uint8Array(exportFC(load(buf, f)))).toEqual(new Uint8Array(buf));
  });

  it('an edited vibrato speed and volume byte survive export and re-import', () => {
    const song = load(buf, f);
    const idx = song.instruments.findIndex((i) => (i.fc?.volMacroData?.length ?? 0) > 1);
    expect(idx).toBeGreaterThanOrEqual(0);
    const fc = song.instruments[idx].fc as FCConfig;
    const vib = (fc.vibSpeed ?? 0) === 7 ? 9 : 7;
    const vol = [...(fc.volMacroData ?? [])];
    vol[0] = vol[0] === 0x20 ? 0x10 : 0x20;
    song.instruments[idx] = { ...song.instruments[idx], fc: { ...fc, vibSpeed: vib, volMacroData: vol } };
    const again = load(exportFC(song), f).instruments[idx].fc as FCConfig;
    expect(again.vibSpeed).toBe(vib);
    expect(again.volMacroData?.[0]).toBe(vol[0]);
  });
});

describe('FC steps: Delete leaves the cell alone', () => {
  it('the empty value (-1) writes nothing', () => {
    const rows = fcStepRows([0x0A, 0xE1], [0x30, 0xE1]);
    const calls: unknown[] = [];
    const change = fcStepCellChange(rows, {} as FCConfig, (u) => calls.push(u), (p, v) => calls.push([p, v]));
    const row = rows.findIndex((r) => r.kind === 'step');
    for (const key of ['wave', 'arp', 'vol']) change(0, row, key, -1);
    expect(calls).toEqual([]);
    change(0, row, 'vol', 0x20);
    expect(calls.length).toBe(1);
  });
});
