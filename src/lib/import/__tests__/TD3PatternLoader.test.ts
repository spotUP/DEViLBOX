/**
 * TD-3 .seq import and export against the hardware record layout (sources: TD3PatternLoader header).
 * Ground truth: the published step sheet of "Armando - Downfall", and the .seq files in
 * public/data/songs/behringer-td-3 (50 from SynthTribe, 5 written by tools/build-acidmachine-303.ts).
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { parseTD3File, TD3_FILE_BASE_OCTAVE } from '../TD3PatternLoader';
import { exportTD3PatternToSeq } from '@/lib/export/TD3PatternExporter';
import { td3StepsToTrackerCells, trackerPatternToTD3Steps } from '@/midi/sysex/TD3PatternTranslator';
import { encodePattern } from '@/midi/sysex/TD3SysExEncoder';
import { decodePattern } from '@/midi/sysex/TD3SysExDecoder';
import { xmNoteToString } from '@/lib/xmConversions';
import { noteToMidi } from '@/utils/audio-context';
import { xmNoteToNoteName } from '@engine/replayer/PeriodTables';
import { cellHasTd3Flag } from '@engine/td3Step';

const DIR = join(__dirname, '../../../../public/data/songs/behringer-td-3');
const FILES = readdirSync(DIR).filter((f) => f.endsWith('.seq')).sort();
const load = async (name: string) => {
  const bytes = new Uint8Array(readFileSync(join(DIR, name)));
  const { patterns } = await parseTD3File(bytes.slice().buffer);
  const [pattern] = patterns;
  const cells = td3StepsToTrackerCells(pattern.steps, TD3_FILE_BASE_OCTAVE);
  return { bytes, patterns, pattern, cells };
};
const byteAt = (b: Uint8Array, o: number) => (b[o] << 4) | b[o + 1];

describe('TD-3 .seq loader', () => {
  it('reads Armando - Downfall as the published step sheet', async () => {
    const { pattern, cells } = await load('Armando - Downfall.seq');
    // Sheet: note, octave switch (D down / U up), A accent, S slide. Down = tracker octave 1, up = 3, up C hi = C-4.
    const sheet = [
      'E-1 S', 'C-4 A', 'A-3 A', 'E-1 S', 'C-1', 'C-4 S', 'A-3 A', 'G#3 S',
      'G#1', '', 'D#1 AS', 'E-3 S', 'G#3 S', 'A-3', 'F#3', 'F-3',
    ];
    expect(pattern.length).toBe(16);
    expect(cells.map((c) => {
      if (!c.note) return '';
      const flags = (cellHasTd3Flag(c, 1) ? 'A' : '') + (cellHasTd3Flag(c, 2) ? 'S' : '');
      return xmNoteToString(c.note) + (flags ? ` ${flags}` : '');
    })).toEqual(sheet);
  });

  it('has 55 files', () => expect(FILES.length).toBe(55));

  // The replayer names the row with xmNoteToNoteName and DB303Synth.triggerAttack turns that name into noteToMidi.
  it('puts every note at the MIDI pitch the TD-3 plays: stored pitch + 12', async () => {
    for (const name of FILES) {
      const { bytes, pattern, cells } = await load(name);
      let slot = 0;
      pattern.steps.forEach((step, i) => {
        if (!step.note || step.tie) return;
        const pitch = byteAt(bytes, 36 + slot++ * 2) & 0x7F;
        expect(noteToMidi(xmNoteToNoteName(cells[i].note)), `${name} step ${i + 1}`).toBe(pitch + 12);
      });
    }
  });

  it('leaves the rows after the step count empty and holds a tie as an empty row after a row with the tie command (5)', async () => {
    let ties = 0;
    for (const name of FILES) {
      const { pattern, cells } = await load(name);
      for (let i = pattern.length; i < 16; i++) expect(cells[i].note, `${name} row ${i + 1}`).toBe(0);
      pattern.steps.forEach((step, i) => {
        const tied = !!step.note && step.tie;
        if (tied) ties++;
        if (tied) expect(cells[i].note, `${name} step ${i + 1}`).toBe(0);
        if (i > 0) expect(cellHasTd3Flag(cells[i - 1], 5), `${name} step ${i}`).toBe(tied);
      });
    }
    expect(ties).toBeGreaterThan(0);
  });

  it('refuses a .sqs file instead of guessing its layout', async () => {
    const sqs = new Uint8Array(64);
    sqs.set([0x87, 0x43, 0x91, 0x02]);
    await expect(parseTD3File(sqs.buffer)).rejects.toThrow(/\.sqs/);
  });
});

describe('TD-3 .seq export', () => {
  it('writes every file of the folder back byte for byte, from the steps and from the tracker grid', async () => {
    const bad: string[] = [];
    for (const name of FILES) {
      const { bytes, patterns } = await load(name);
      expect(bytes.length, name).toBe(32 + patterns.length * 114);
      for (const pattern of patterns) {
        const at = 32 + pattern.index * 114;
        const want = Buffer.concat([bytes.subarray(0, 32), bytes.subarray(at, at + 114)]);
        const head = { group: 0, pattern: 0, triplet: pattern.triplet, activeSteps: pattern.length };
        const fromSteps = exportTD3PatternToSeq({ ...head, steps: pattern.steps });
        const { steps } = trackerPatternToTD3Steps(td3StepsToTrackerCells(pattern.steps, TD3_FILE_BASE_OCTAVE), TD3_FILE_BASE_OCTAVE);
        const fromGrid = exportTD3PatternToSeq({ ...head, steps });
        if (Buffer.compare(fromSteps, want) !== 0) bad.push(`${name} ${pattern.name} (steps)`);
        if (Buffer.compare(fromGrid, want) !== 0) bad.push(`${name} ${pattern.name} (grid)`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('sends the same record over SysEx and reads it back', async () => {
    const { bytes, pattern } = await load('Armando - Downfall.seq');
    const data = { group: 1, pattern: 5, steps: pattern.steps, triplet: pattern.triplet, activeSteps: pattern.length };
    const message = encodePattern(data);
    expect(Array.from(message.subarray(0, 12))).toEqual([0xF0, 0x00, 0x20, 0x32, 0x00, 0x01, 0x0A, 0x78, 1, 5, 0, 0]);
    expect(Array.from(message.subarray(12, 122))).toEqual(Array.from(bytes.subarray(36, 146)));
    expect(message[122]).toBe(0xF7);
    expect(decodePattern(message)).toEqual(data);
  });
});
