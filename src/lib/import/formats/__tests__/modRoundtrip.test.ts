/**
 * Regression: plain ProTracker MOD had a two-octave note-naming mismatch between
 * the parser's display grid and the pattern codec. parseMODFile derived each grid
 * note via periodToNote() (ProTracker "C-1=856" naming) → noteNameToIndex, giving
 * XM 13 for period 856, but encodeMODCell/decodeMODCell use the app-wide XM
 * convention (XM 37 = C-3 = period 856). So editing a MOD note wrote the period
 * back two octaves off, and the encoderRoundtrip harness measured only ~55% of
 * cells byte-exact (encode-parsed method — the mod layout has no decodeCell, so it
 * encodes the parsed grid cell directly).
 *
 * Fix (root cause, not a carrier): the parser's PERIOD_TABLE now uses XM octave
 * labels (856 = 'C-3'), so noteNameToIndex(periodToNote(period)) matches
 * encodeMODCell(note) exactly and every table period round-trips byte-for-byte.
 *
 * On revert (PERIOD_TABLE two octaves low) the grid note re-encodes to the wrong
 * period and this fails.
 *
 * Fixture: public/data/songs/audio-sculpture/Forni/m.mod (real 4-channel M.K. module).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseMODFile, isMODFormat } from '../MODParser';
import { getCellFileOffset } from '@/engine/uade/UADEPatternEncoder';
import { exportSongToMOD } from '@lib/export/modExport';
import { parseStartrekkerAMFile } from '../StartrekkerAMParser';
import { patternDataBytes } from '@lib/export/Cinter4ModSave';
import { samplePlaybackRate } from '@/engine/samplePlaybackRate';
import { noteToPeriod } from '@/lib/amiga/periodNotes';
import type { InstrumentConfig } from '@typedefs/instrument';

const FIXTURE = join(process.cwd(), 'public/data/songs/audio-sculpture/Forni/m.mod');

describe('MOD pattern grid round-trip', () => {
  it('encodeMODCell(parsed grid cell) is byte-exact over every pattern cell', async () => {
    const b = readFileSync(FIXTURE);
    const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const raw = new Uint8Array(ab);
    const song = await parseMODFile(ab, 'm.mod');
    const layout = song.uadePatternLayout;
    expect(layout, 'layout present').toBeTruthy();
    if (!layout || !layout.encodeCell) throw new Error('layout incomplete');
    expect(layout.formatId).toBe('mod');
    // encode-parsed: the mod layout has no decodeCell — it encodes the parsed grid.
    expect(layout.decodeCell).toBeUndefined();
    expect(layout.bytesPerCell).toBe(4);

    let checked = 0;
    let sawNote = false; // a real note cell — the two-octave bug rewrote these periods
    for (let p = 0; p < layout.numPatterns; p++) {
      for (let r = 0; r < layout.rowsPerPattern; r++) {
        for (let c = 0; c < layout.numChannels; c++) {
          const off = getCellFileOffset(layout, p, r, c);
          if (off < 0 || off + layout.bytesPerCell > raw.length) continue;
          const orig = raw.subarray(off, off + layout.bytesPerCell);
          const cell = song.patterns[p]?.channels[c]?.rows[r];
          if (!cell) continue;
          if ((cell.note ?? 0) > 0) sawNote = true;
          const re = layout.encodeCell(cell);
          expect([...re], `cell p${p} r${r} c${c} @${off}`).toEqual([...orig]);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(sawNote, 'fixture exercises real note cells').toBe(true);
  });

  // Parse with MODParser, check every grid cell against the file bytes at its layout offset, then export byte-exact.
  async function expectCellsAndExportExact(rel: string, channels: number) {
    const b = readFileSync(join(process.cwd(), rel));
    const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const raw = new Uint8Array(ab);
    const song = await parseMODFile(ab, rel.split('/').pop()!);
    expect(song.numChannels).toBe(channels);
    const layout = song.uadePatternLayout;
    if (!layout?.encodeCell) throw new Error('layout incomplete');
    for (let p = 0; p < layout.numPatterns; p++) for (let r = 0; r < 64; r++) for (let c = 0; c < channels; c++) {
      const off = getCellFileOffset(layout, p, r, c);
      const cell = song.patterns[p].channels[c].rows[r];
      if (!cell) continue; // row past a pattern break (trimmed from the grid); the export check still covers its bytes
      expect([...layout.encodeCell(cell)], `cell p${p} r${r} c${c} @${off}`).toEqual([...raw.subarray(off, off + 4)]);
    }
    const out = new Uint8Array(await (await exportSongToMOD(song)).blob.arrayBuffer());
    expect(out.length).toBe(raw.length);
    expect(out.findIndex((v, i) => v !== raw[i])).toBe(-1);
  }

  // FLT8 stores each 8-channel pattern as two 4-channel halves and counts orders in halves; cells carry all 8 instrument bits.
  // On revert (contiguous 8-channel read, unhalved orders, or a 0x1F instrument mask) the cell or export check fails.
  it('FLT8 (gidion graveland): grid cells and the export are byte-exact', async () => {
    await expectCellsAndExportExact('public/data/songs/startrekker-flt8/gidion graveland.mod', 8);
  });

  // MODParser owns FA08: pattern data starts at 1088 (4 Digital Tracker bytes after the tag), kept in modData.rawTagExtra.
  // On revert (FA08 not a MOD tag, 1084 offset, or the 4 bytes dropped) isMODFormat, the cell or the export check fails.
  it('FA08 (essai_18): MODParser opens it, grid cells and the export are byte-exact', async () => {
    const b = readFileSync(join(process.cwd(), 'public/data/songs/digital-tracker-mod/essai_18.mod'));
    expect(isMODFormat(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer)).toBe(true);
    await expectCellsAndExportExact('public/data/songs/digital-tracker-mod/essai_18.mod', 8);
  });

  // MODParser owns M&K! (His Master's Noise): plain 4-channel layout, the tag written back as read.
  it("M&K! (the funny farm): MODParser opens it, grid cells and the export are byte-exact", async () => {
    const b = readFileSync(join(process.cwd(), 'public/data/songs/his-masters-noise/the funny farm.mod'));
    expect(isMODFormat(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer)).toBe(true);
    await expectCellsAndExportExact('public/data/songs/his-masters-noise/the funny farm.mod', 4);
  });

  // StarTrekker AM EXO8 (and FLT8) store 8-channel patterns as two 4-channel halves with half-counted orders, as FLT8 does.
  // No EXO8 fixture exists: gidion graveland with its tag set to EXO8 must give the MODParser FLT8 grid and order.
  // On revert (4 channels, contiguous halves, raw orders) the channel count, order or cell check fails.
  it('StarTrekker AM EXO8: grid and order match the FLT8 half layout', async () => {
    const b = readFileSync(join(process.cwd(), 'public/data/songs/startrekker-flt8/gidion graveland.mod'));
    const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const ref = await parseMODFile(ab.slice(0), 'gidion graveland.mod');
    const exo = ab.slice(0);
    new Uint8Array(exo).set([0x45, 0x58, 0x4F, 0x38], 1080); // 'EXO8'
    const am = parseStartrekkerAMFile(exo, 'gidion graveland.mod', undefined);
    expect(am.numChannels).toBe(8);
    expect(am.songPositions).toEqual(ref.songPositions);
    expect(am.patterns.length).toBe(ref.uadePatternLayout!.numPatterns);
    for (let p = 0; p < am.patterns.length; p++) for (let c = 0; c < 8; c++) for (let r = 0; r < 64; r++) {
      const a = am.patterns[p].channels[c].rows[r];
      const m = ref.patterns[p].channels[c].rows[r];
      expect([a.note, a.instrument, a.effTyp, a.eff], `p${p} c${c} r${r}`).toEqual([m.note, m.instrument, m.effTyp, m.eff]);
    }
  });

  // Cinter's patcher finds the sample data after the pattern data; FLT8 counts halves (2048 bytes per 8-channel pattern).
  // On revert ((max + 1) * 1024 or (max + 1) * 8 * 256) the header + patterns + samples sum misses the file size.
  it('Cinter patternDataBytes: header + patterns + samples is the FLT8 file size', () => {
    const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/startrekker-flt8/gidion graveland.mod')));
    let sampleBytes = 0;
    for (let i = 0; i < 31; i++) sampleBytes += ((raw[20 + i * 30 + 22] << 8) | raw[20 + i * 30 + 23]) * 2;
    expect(1084 + patternDataBytes(raw) + sampleBytes).toBe(raw.length);
  });

  // libopenmpt-opened MODs write each sample's WAV at its c5Speed (finetune already in it) and set sampleRate to the
  // same value, while modPlayback.finetune picks the finetuned period. Rate x sampleRate is the Hz the sample plays at:
  // it must be clock / finetuned period, so finetune counts once. On a double count (period and rate both tuned) it fails.
  it('finetune on the libopenmpt path tunes playback once (clock / finetuned period)', () => {
    const clock = 3546895;
    for (const finetune of [-8, -3, 0, 3, 7]) {
      const c5Speed = Math.round(8363 * 2 ** (finetune / 96));
      const inst = {
        sample: { sampleRate: c5Speed, baseNote: 'C4' },
        metadata: { modPlayback: { usePeriodPlayback: true, periodMultiplier: clock, finetune, defaultVolume: 64 } },
      } as unknown as InstrumentConfig;
      for (const note of [13, 25, 37]) {
        const hz = samplePlaybackRate(inst, note, undefined, 'MOD') * c5Speed;
        expect(hz).toBeCloseTo(clock / noteToPeriod(note, finetune), 6);
      }
    }
    // Finetune +7 is about 7/8 of a semitone above 0 at C-2 (period 428 vs 404); never two finetunes' worth.
    const ratio = noteToPeriod(25, 0) / noteToPeriod(25, 7);
    expect(12 * Math.log2(ratio)).toBeGreaterThan(0.8);
    expect(12 * Math.log2(ratio)).toBeLessThan(1);
  });
});
