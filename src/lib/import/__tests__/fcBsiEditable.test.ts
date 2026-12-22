/**
 * Future Composer BSI (newtek.bsi) is editable: the grid holds the note bytes nuade's replayer starts, an unedited export is
 * byte-identical, an edited note changes only its pattern byte and reloads as the new note.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseFCBSIFile } from '@/lib/import/formats/FCBSIParser';
import { exportFCBSI } from '@/lib/export/FCBSIExporter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import { encodeStoredCell } from '@/engine/uade/UADEPatternEncoder';
import { fcBsiWalk } from '@/engine/nuade/nuadeFcBsiWalk';
import { populatePatternsFromChipRAM } from '@/engine/uade/UADEChipRAMPatternReader';
import type { UADEChipEditor } from '@/engine/uade/UADEChipEditor';
import { useTrackerStore } from '@/stores/useTrackerStore';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const NAME = 'newtek.bsi';
const raw = readFileSync(`public/data/songs/future-composer-bsi/${NAME}`);
const bytes = new Uint8Array(raw);
const load = async () => (await parseFCBSIFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, NAME))!;
const diffAt = (a: Uint8Array, b: Uint8Array) => a.reduce<number[]>((l, v, k) => (v !== b[k] ? [...l, k] : l), []);

describe('Future Composer BSI grid and export', () => {
  it('grid time is audio time: row = 6 ticks, no Fxx, each note on its tick row with EDx for its offset', async () => {
    const song = await load();
    const w = (await fcBsiWalk(bytes))!;
    const first = w.steps[0].tick;
    const last = w.steps[w.steps.length - 1];
    const speed = song.initialSpeed;
    expect(speed).toBe(6); // owner rule 2026-12-12: fixed 6 ticks a row, EDx for notes between rows
    const fxx = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.effTyp === 0x0f || r.effTyp2 === 0x0f)));
    expect(fxx).toEqual([]);
    expect(song.patterns.length * 64 * speed).toBeGreaterThanOrEqual(last.tick + last.ticks - first);
    expect((song.patterns.length - 1) * 64 * speed).toBeLessThan(last.tick + last.ticks - first);
    const seen = new Set<string>();
    // A cell with several notes of a voice holds the first one the replayer starts: a note on an empty instrument is silent.
    const heardFirst = [...w.notes.filter((n) => w.samples[n.instrument]), ...w.notes.filter((n) => !w.samples[n.instrument])];
    for (const n of heardFirst) {
      const r = Math.floor((n.tick - first) / speed), offset = (n.tick - first) % speed;
      if (seen.has(`${r}:${n.voice}`)) continue;
      seen.add(`${r}:${n.voice}`);
      const cell = song.patterns[Math.floor(r / 64)].channels[n.voice].rows[r % 64];
      expect(cell.note).not.toBe(0);
      expect([cell.effTyp, cell.eff]).toEqual(offset > 0 ? [0x0e, 0xd0 | offset] : [0, 0]);
    }
    const edx = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.effTyp === 0x0e && r.eff >> 4 === 0xd)));
    expect(edx.length).toBeGreaterThan(0);
    expect(edx.every((r) => (r.eff & 0x0f) >= 1 && (r.eff & 0x0f) < 6)).toBe(true);
  });

  it('every cell with a place encodes back to its file byte, and the grid has notes', async () => {
    const song = await load();
    const layout = song.uadePatternLayout!;
    expect(layout.formatId).toBe('fcBsi');
    let notes = 0;
    song.patterns.forEach((p, pat) => p.channels.forEach((c, ch) => c.rows.forEach((cell, row) => {
      const at = layout.getCellFileOffset!(pat, row, ch);
      if (at < 0) return;
      expect(encodeStoredCell(layout, pat, row, ch, cell, bytes.subarray(at, at + 1))?.[0]).toBe(bytes[at]);
      if (cell.note !== 0) notes++;
    })));
    expect(notes).toBeGreaterThan(0);
  });

  it('an unedited song exports byte-identical', async () => {
    const song = await load();
    setGridBaseline(baselineOf(song.patterns));
    const r = await exportFCBSI(song);
    expect(diffAt(r.data, bytes)).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it('an edited note changes only its byte and reloads', async () => {
    const song = await load();
    setGridBaseline(baselineOf(song.patterns));
    const layout = song.uadePatternLayout!;
    let hit: { pat: number; ch: number; row: number; at: number; note: number } | null = null;
    song.patterns.forEach((p, pat) => p.channels.forEach((c, ch) => c.rows.forEach((cell, row) => {
      // A note byte with room one semitone up (byte + transpose stays inside the period table).
      const at = layout.getCellFileOffset!(pat, row, ch);
      if (hit || cell.note === 0 || at < 0 || bytes[at] >= 0x20) return;
      hit = { pat, ch, row, at: layout.getCellFileOffset!(pat, row, ch), note: cell.note };
    })));
    expect(hit).not.toBeNull();
    const x = hit!;
    song.patterns[x.pat].channels[x.ch].rows[x.row].note = x.note + 1;
    const r = await exportFCBSI(song);
    expect(diffAt(r.data, bytes)).toEqual([x.at]);
    const re = (await parseFCBSIFile(r.data.slice().buffer as ArrayBuffer, NAME))!;
    expect(re.patterns[x.pat].channels[x.ch].rows[x.row].note).toBe(x.note + 1);
  });

  it('an unedited export reloads with the same cells', async () => {
    const song = await load();
    setGridBaseline(baselineOf(song.patterns));
    const r = await exportFCBSI(song);
    const re = (await parseFCBSIFile(r.data.slice().buffer as ArrayBuffer, NAME))!;
    expect(re.patterns).toEqual(song.patterns);
  });
});

// The chip RAM read on play start decodes only the note byte; it must not wipe the instrument the parser put in the cell.
describe('Future Composer BSI chip RAM read keeps the grid', () => {
  it('every cell keeps its note and instrument after populatePatternsFromChipRAM', async () => {
    const song = await load();
    useTrackerStore.getState().loadPatterns(song.patterns);
    const grid = () => useTrackerStore.getState().patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument, r.effTyp, r.eff])));
    const before = grid();
    const base = 0x1000;
    const editor = {
      getModuleBase: async () => base,
      readBytes: async (addr: number, len: number) => {
        const out = new Uint8Array(len);
        out.set(bytes.subarray(addr - base, Math.min(bytes.length, addr - base + len)));
        return out;
      },
    } as unknown as UADEChipEditor;
    const r = await populatePatternsFromChipRAM(editor, song.uadePatternLayout!, song.instruments.length);
    expect(r.nonEmptyCells).toBeGreaterThan(0);
    expect(before.flat(2).filter(([, ins]) => ins > 0).length).toBeGreaterThan(0);
    expect(grid()).toEqual(before);
  });
});

// Slide state (fcbsi.c: 0x30..0x6F set the slide amount or direction) in force before pattern byte `pos`.
const slideBefore = (buf: Uint8Array, base: number, pos: number) => {
  let dir = 'carried', amount = -1;
  for (let k = 0; k < pos; k++) {
    const b = buf[base + k];
    if (b === 0x3d) dir = 'up'; else if (b === 0x3e) dir = 'none'; else if (b === 0x3f) dir = 'down';
    else if (b >= 0x30 && b < 0x70) amount = (b - 0x30) * 2;
  }
  return `${dir}:${amount}`;
};

describe.each(['newtek.bsi', 'song.bsi'])('Future Composer BSI note on an empty row (%s)', (NAME) => {
  const raw = readFileSync(`public/data/songs/future-composer-bsi/${NAME}`);
  const bytes = new Uint8Array(raw);
  const load = async () => (await parseFCBSIFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, NAME))!;
  type Hit = { pat: number; ch: number; row: number; note: number; instrument: number; filePat: number };
  // Empty rows that follow a note in the same channel: the voice holds that note there, so the insert can split it.
  const candidates = (song: TrackerSong): Hit[] => {
    const layout = song.uadePatternLayout!;
    const out: Hit[] = [];
    song.patterns.forEach((p, pat) => p.channels.forEach((c, ch) => {
      let above: { note: number; instrument: number; at: number } | null = null;
      c.rows.forEach((cell, row) => {
        const at = layout.getCellFileOffset!(pat, row, ch);
        if (cell.note !== 0 && at >= 0) above = { note: cell.note, instrument: cell.instrument, at };
        else if (cell.note === 0 && above) out.push({ pat, ch, row, note: above.note, instrument: above.instrument, filePat: (above.at - 1028) >> 8 });
      });
    }));
    return out;
  };
  const notesOf = (song: TrackerSong) => song.patterns.flatMap((p, pat) => p.channels.flatMap((c, ch) =>
    c.rows.flatMap((cell, row) => (cell.note !== 0 ? [`${pat}:${ch}:${row}:${cell.note}:${cell.effTyp}:${cell.eff}`] : []))));

  it('saves the note, reloads it on its row and keeps every other note and its timing', async () => {
    const song = await load();
    setGridBaseline(baselineOf(song.patterns));
    const before = notesOf(song);
    let saved: { hit: Hit; data: Uint8Array } | null = null;
    for (const hit of candidates(song).slice(0, 40)) {
      const cell = song.patterns[hit.pat].channels[hit.ch].rows[hit.row];
      Object.assign(cell, { note: hit.note, instrument: hit.instrument });
      const r = await exportFCBSI(song);
      Object.assign(cell, { note: 0, instrument: 0 });
      if (r.warnings.length === 0) { saved = { hit, data: r.data }; break; }
    }
    expect(saved).not.toBeNull();
    const { hit, data } = saved!;
    expect(data.length).toBe(bytes.length);
    // Only the held note's pattern changes.
    expect(diffAt(data, bytes).every((k) => k >= 1028 + hit.filePat * 256 && k < 1028 + (hit.filePat + 1) * 256)).toBe(true);
    const back = (await parseFCBSIFile(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, NAME))!;
    expect(back.patterns[hit.pat].channels[hit.ch].rows[hit.row].note).toBe(hit.note);
    const after = new Set(notesOf(back));
    expect(before.filter((n) => !after.has(n))).toEqual([]);
    // The inserted note plays with the slide state the held note had: no slide byte is added, so notes after keep theirs.
    const base = 1028 + hit.filePat * 256;
    const slides = (buf: Uint8Array) => [...buf.subarray(base, base + 256)].filter((b) => b >= 0x30 && b < 0x70);
    expect(slides(data)).toEqual(slides(bytes));
    const added = diffAt(data, bytes)[0] - base; // first changed byte = the 0x80|k in front of the held note
    expect(slideBefore(data, base, added + 3)).toBe(slideBefore(bytes, base, added));
  });

  it('a pattern with no room for the insert is refused with a warning and left unchanged', async () => {
    // Fill the free tail of the held note's pattern with its last duration byte (a no-op the replayer reads),
    // so the 4 bytes the insert needs are not there.
    const probe = await load();
    setGridBaseline(baselineOf(probe.patterns));
    let hit: Hit | undefined;
    for (const h of candidates(probe).slice(0, 40)) {
      const p = bytes.subarray(1028 + h.filePat * 256, 1028 + (h.filePat + 1) * 256);
      if (!(p.indexOf(0xff) > 0 && p.subarray(0, p.indexOf(0xff)).some((b) => b >= 0x80 && b < 0xc0))) continue;
      // Only a cell the unfilled module accepts proves the refusal comes from the missing room.
      const cell = probe.patterns[h.pat].channels[h.ch].rows[h.row];
      Object.assign(cell, { note: h.note, instrument: h.instrument });
      const ok = (await exportFCBSI(probe)).warnings.length === 0;
      Object.assign(cell, { note: 0, instrument: 0 });
      if (ok) { hit = h; break; }
    }
    expect(hit).toBeDefined();
    if (!hit) return;
    const full = bytes.slice();
    const base = 1028 + hit.filePat * 256;
    const end = full.subarray(base, base + 256).indexOf(0xff);
    const lastD = [...full.subarray(base, base + end)].reverse().find((b) => b >= 0x80 && b < 0xc0)!;
    full.fill(lastD, base + end, base + 0xfe);
    full[base + 0xfe] = 0xff;
    const song = (await parseFCBSIFile(full.buffer.slice(0) as ArrayBuffer, NAME))!;
    expect(notesOf(song)).toEqual(notesOf(probe));
    setGridBaseline(baselineOf(song.patterns));
    Object.assign(song.patterns[hit.pat].channels[hit.ch].rows[hit.row], { note: hit.note, instrument: hit.instrument });
    const r = await exportFCBSI(song);
    expect(r.warnings.join(' ')).toMatch(/not saved/);
    expect(diffAt(r.data, full)).toEqual([]);
  });
});
