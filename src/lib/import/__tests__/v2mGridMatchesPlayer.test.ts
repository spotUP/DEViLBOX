/**
 * The .v2m grid shows what the player plays, and an export writes it back.
 *
 * PLAYER is what the shipped player (third-party/v2redux/src/v2seq.cpp) sent to its synth for the whole song, recorded with
 * tools/v2m-player-events.cpp: per channel and event kind, the count and the start of a SHA-256 over the lines
 * "time byte byte". Before the fix the importer showed the stored differences as notes and dropped every event whose
 * velocity difference was 0.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getV2MActiveChannels, parseV2M, patchBytesToConfig, type V2MChannel } from '../V2MParser';
import { importV2M } from '../V2MToPattern';
import { encodeV2MChannel, exportV2M } from '../../export/V2MExporter';
import { cellNoteColumns, getColumnField } from '../../tracker/noteColumns';
import { v2ConfigToBytes } from '../../../types/v2Instrument';
import type { Pattern } from '../../../types/tracker';

const PLAYER: Record<number, Record<'notes' | 'programs' | 'controllers' | 'bends', string>> = {
  0: { notes: '432 4a7e29b3e306f525', programs: '3 9c651c9a70760307', controllers: '4 b60b6d9b774c54b9', bends: '2 dae527a081c5fc3f' },
  1: { notes: '300 c908d83c9d1f2f86', programs: '3 1e2d7610f429fc75', controllers: '4 b36ef5eb99315f68', bends: '2 dae527a081c5fc3f' },
  2: { notes: '1440 3f58b71f37cfd030', programs: '3 67e3a53d06fd704c', controllers: '4 cbae15d24779a6ca', bends: '2 dae527a081c5fc3f' },
  3: { notes: '592 289eb28626367550', programs: '3 5c069855070ff1ac', controllers: '4 30a110cde0910e39', bends: '2 dae527a081c5fc3f' },
  4: { notes: '280 61417212ed4d6f99', programs: '3 71b078004cf3be9b', controllers: '4 6e82484eef62ec28', bends: '2 dae527a081c5fc3f' },
  5: { notes: '204 dd7f1a0f66281263', programs: '3 fbbb4b0cf46c0234', controllers: '4 84d3cf8c14ed0ca1', bends: '2 dae527a081c5fc3f' },
  6: { notes: '32 d8a26a116922072c', programs: '3 0464fdebd8a150eb', controllers: '4 209b64a15825eff5', bends: '2 dae527a081c5fc3f' },
  7: { notes: '108 2263b9ae376b1498', programs: '3 cfba7dda645b8408', controllers: '4 8c2c1df8493b9e3b', bends: '2 dae527a081c5fc3f' },
  8: { notes: '36 4b061eb21b575d22', programs: '3 54718976ff8700cf', controllers: '4 0f78262c58bc9fcd', bends: '2 dae527a081c5fc3f' },
  9: { notes: '208 a525d3a62e21a239', programs: '3 264498c8f31f4ffb', controllers: '116 7e68969c2839fe50', bends: '2 dae527a081c5fc3f' },
};

const file = readFileSync('public/data/songs/v2/gamma projection.v2m');
const song = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
const v2m = parseV2M(song);
const TICKS_PER_ROW = v2m.timediv / 4;

const digest = (lines: string[]) => `${lines.length} ${createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16)}`;
const buffer = (data: Uint8Array) => Uint8Array.from(data).buffer as ArrayBuffer;
const events = (c: V2MChannel) => c.notes.map((n) => `${n.time} ${n.note} ${n.velocity}`);

/** Every note the grid shows, as "row note volume instrument", sorted. */
function gridNotes(patterns: Pattern[], ch: number): string[] {
  const out: string[] = [];
  patterns.forEach((p, i) => p.channels[ch].rows.forEach((cell, r) => {
    for (let col = 0; col < cellNoteColumns(cell); col++) {
      const note = getColumnField(cell, col, 'note') ?? 0;
      if (note >= 1 && note <= 96) out.push(`${i * 64 + r} ${note} ${getColumnField(cell, col, 'volume')} ${getColumnField(cell, col, 'instrument')}`);
    }
  }));
  return out.sort();
}

const load = () => importV2M(song, { rowsPerPattern: 64, speed: 6, createInstruments: true });
const save = (r: ReturnType<typeof load>, patterns = r.patterns) => exportV2M(patterns, patterns.map((_, i) => i), r.instruments, song);

/** The first note of a channel's first column that ends in a later row. */
function firstNote(patterns: Pattern[], ch: number): { p: number; r: number } {
  for (let p = 0; p < patterns.length; p++) {
    const r = patterns[p].channels[ch].rows.findIndex((c, i, all) => c.note >= 1 && c.note <= 96 && all[i + 1] && !all[i + 1].note);
    if (r >= 0) return { p, r };
  }
  throw new Error('no note');
}

describe('.v2m import decodes what the player plays', () => {
  it('reads every note, program, controller and bend event as the player sends it', () => {
    expect(getV2MActiveChannels(v2m)).toEqual(Object.keys(PLAYER).map(Number));
    for (const [ch, want] of Object.entries(PLAYER)) {
      const c = v2m.channels[Number(ch)];
      expect({
        notes: digest(events(c)),
        programs: digest(c.programChanges.map((p) => `${p.time} ${p.program}`)),
        controllers: digest(c.controlChanges.flat().map((e) => `${e.time} ${e.controller} ${e.value}`)),
        bends: digest(c.pitchBends.map((b) => `${b.time} ${b.value & 0x7f} ${b.value >> 7}`)),
      }, `channel ${ch}`).toEqual(want);
    }
  });

  it('shows every note the player starts, in its row and in the octave it sounds', () => {
    const { patterns } = load();
    getV2MActiveChannels(v2m).forEach((slot, ch) => {
      const c = v2m.channels[slot];
      const want = c.notes.filter((n) => n.velocity > 0).map((n) => {
        let program = 0;
        for (const p of c.programChanges) if (p.time <= n.time) program = p.program;
        const volume = n.velocity < 127 ? 0x10 + Math.round((n.velocity / 127) * 0x40) : 0;
        // Byte 60 sounds at 130.8 Hz, C-3, which is grid note 37
        return `${Math.floor(n.time / TICKS_PER_ROW)} ${n.note - 60 + 37} ${volume} ${program + 1}`;
      }).sort();
      expect(gridNotes(patterns, ch), `channel ${slot}`).toEqual(want);
    });
  });

  it('takes the tempo from the file', () => {
    expect(load().bpm).toBeCloseTo(60e6 / 371519, 6);
  });
});

describe('.v2m export', () => {
  it('gives the source bytes for an unchanged grid, and encodes every channel to its own bytes', () => {
    const { data, warnings } = save(load());
    expect(Buffer.compare(data, file)).toBe(0);
    expect(warnings).toEqual([]);
    for (const c of v2m.channels) expect(Buffer.compare(encodeV2MChannel(c), c.bytes)).toBe(0);
  });

  it('changes only the edited note', () => {
    const r = load();
    const { p, r: row } = firstNote(r.patterns, 1);
    const cell = r.patterns[p].channels[1].rows[row];
    cell.note += 2;
    const out = parseV2M(buffer(save(r).data));
    const before = events(v2m.channels[1]), after = events(out.channels[1]);
    expect(after).toHaveLength(before.length);
    const changed = after.filter((e, i) => e !== before[i]);
    expect(changed).toHaveLength(2); // the note and its note off
    expect(changed.map((e) => Number(e.split(' ')[1]))).toEqual([cell.note + 23, cell.note + 23]);
    out.channels.forEach((c, i) => { if (i !== 1) expect(Buffer.compare(c.bytes, v2m.channels[i].bytes)).toBe(0); });
    expect(out.channels[1].controlChanges).toEqual(v2m.channels[1].controlChanges);
    expect(gridNotes(importV2M(buffer(save(r).data)).patterns, 1)).toEqual(gridNotes(r.patterns, 1));
  });

  it('writes a removed note, a new note, a new volume and a new instrument so they load again', () => {
    const r = load();
    const rows = r.patterns.flatMap((q) => q.channels[1].rows);
    const ons = rows.flatMap((c, i) => (c.note >= 1 && c.note <= 96 ? [i] : []));
    Object.assign(rows[ons[0]], { note: 0, instrument: 0, volume: 0 });
    rows[ons[4]].volume = 0x20;
    rows[ons[6]].instrument = 3;
    const free = rows.findIndex((c, i) => i > ons[8] && !c.note);
    Object.assign(rows[free], { note: 40, instrument: rows[ons[8]].instrument, volume: 0x30 });
    const out = buffer(save(r).data);
    expect(gridNotes(importV2M(out).patterns, 1)).toEqual(gridNotes(r.patterns, 1));
    // No note is left sounding: as many note offs as notes
    const notes = parseV2M(out).channels[1].notes;
    expect(notes.filter((n) => n.velocity === 0)).toHaveLength(notes.filter((n) => n.velocity > 0).length);
    expect(parseV2M(out).maxTime).toBe(v2m.maxTime);
  });

  it('moves the end of a note when a note off is typed', () => {
    const r = load();
    const { p, r: row } = firstNote(r.patterns, 1);
    r.patterns[p].channels[1].rows[row + 1].note = 97;
    const at = (p * 64 + row + 1) * TICKS_PER_ROW;
    const note = r.patterns[p].channels[1].rows[row].note + 23;
    const out = parseV2M(buffer(save(r).data)).channels[1];
    expect(events(out)).toContain(`${at} ${note} 0`);
    expect(out.notes).toHaveLength(v2m.channels[1].notes.length);
  });

  it('writes a changed instrument into its patch, and says so when the file is too old to hold it', () => {
    // The song with its patches in the present layout, as a new V2 writes them
    const patches = v2m.patches.map((p) => v2ConfigToBytes(patchBytesToConfig(p)));
    const sizes = new Uint32Array(patches.length + 1);
    sizes[1] = 4 * patches.length;
    for (let i = 1; i < patches.length; i++) sizes[i + 1] = sizes[i] + patches[i - 1].length;
    sizes[0] = sizes[patches.length] + patches[patches.length - 1].length;
    const newer = Buffer.concat([
      file.subarray(0, v2m.channelsEnd + 4 + v2m.globals.length), new Uint8Array(sizes.buffer), ...patches, new Uint8Array(4),
    ]);
    for (const [source, written] of [[buffer(newer), true], [song, false]] as const) {
      const r = importV2M(source);
      (r.instruments[2].v2 as unknown as { voice: { panning: number } }).voice.panning = 5;
      const { data, warnings } = exportV2M(r.patterns, r.patterns.map((_, i) => i), r.instruments, source);
      const before = parseV2M(source).patches, after = parseV2M(buffer(data)).patches;
      if (written) before[2][0] = 5;
      expect(after.map(String)).toEqual(before.map(String));
      expect(data).toHaveLength(source.byteLength);
      expect(warnings).toHaveLength(written ? 0 : 1);
    }
  });
});
