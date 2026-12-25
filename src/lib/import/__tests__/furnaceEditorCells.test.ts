/**
 * Furnace native rows ↔ the pattern editor (lib/import/furnaceEditorCells.ts).
 *
 * Two bugs, one mapping:
 *  - Import showed every Furnace note one semitone low: Furnace counts C-0 = 0
 *    (C-4 = 48), the editor C-0 = 1 (C-4 = 49), and the conversion passed the
 *    number through unchanged. Anything playing the editor's notes played
 *    them flat, and C-0 came out as an empty cell.
 *  - An edit went to the running sequencer raw — editor note numbers (an A-4
 *    typed in played as C-4), 1-based instruments, XM-scale volumes, the
 *    editor's composite pattern index — and never into the song's native
 *    data, so the next Play re-uploaded the old notes.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import {
  furnaceNoteToXM, xmNoteToFurnace, furnaceRowToTrackerCell, applyEditorCellEdit, furnaceChannelVolMax, upgradeFurnaceEffectNotation,
} from '../furnaceEditorCells';
import { getNoteTable, noteGlyphs } from '@engine/renderer/TrackerGLRenderer';
import type { FurnaceNativeData, FurnaceRow } from '@/types/tracker';
import { installFurnaceFileOpsWasm, readSong } from './furnaceFileOpsWasmHarness';

const row = (r: Partial<FurnaceRow>): FurnaceRow => ({ note: -1, ins: -1, vol: -1, effects: [], ...r });

/** Two channels, two positions: position 1 plays ch0 pattern 0 again and ch1 pattern 5. */
function song(): { native: FurnaceNativeData; songPositions: number[] } {
  const native = {
    activeSubsong: 0,
    subsongs: [{
      name: '', patLen: 4, ordersLen: 2,
      orders: [[0, 0], [2, 5]],
      channels: [
        { name: 'FM1', effectCols: 1, patterns: new Map([[0, { rows: [row({ note: 48, ins: 0, vol: 120, effects: [{ cmd: 0xE5, val: 0x80 }] })] }]]) },
        { name: 'FM2', effectCols: 1, patterns: new Map() },
      ],
      speed1: 6, speed2: 6, hz: 60, virtualTempoN: 150, virtualTempoD: 150,
    }],
  } as unknown as FurnaceNativeData;
  return { native, songPositions: [0, 1] };
}

describe('Furnace notes in the editor', () => {
  it('shows Furnace C-4 as the editor\'s C-4, not B-3', () => {
    expect(furnaceNoteToXM(48)).toBe(49);
    expect(furnaceNoteToXM(0)).toBe(1);        // C-0 is a note, not an empty cell
    expect(furnaceNoteToXM(-1)).toBe(0);
    expect(furnaceNoteToXM(253)).toBe(97);
    expect(furnaceNoteToXM(254)).toBe(255);    // note release shows as ~~~
    expect(furnaceNoteToXM(255)).toBe(97);
  });

  it('turns an editor note back into the same Furnace note', () => {
    for (let n = 1; n <= 96; n++) expect(furnaceNoteToXM(xmNoteToFurnace(n))).toBe(n);
    expect(xmNoteToFurnace(97)).toBe(253);
    expect(xmNoteToFurnace(255)).toBe(254);
    expect(xmNoteToFurnace(0)).toBe(-1);
  });

  it('shows a note above B-7 or below C-0 as itself and gives it back unchanged', () => {
    expect(noteGlyphs(getNoteTable(0), furnaceNoteToXM(103), 0)).toBe('G-8'); // Air Combat, channel 2: showed B-7
    expect(noteGlyphs(getNoteTable(0), furnaceNoteToXM(-12), 0)).toBe('c_1'); // Blue Nebula, first row: showed empty
    expect(noteGlyphs(getNoteTable(0), furnaceNoteToXM(-24), 0)).toBe('c_2'); // Air Combat, channel 6: showed empty
    expect(noteGlyphs(getNoteTable(0), furnaceNoteToXM(-60), 0)).toBe('c_5'); // Furnace's lowest
    for (const n of [96, 103, 119, -2, -12, -13, -60]) expect(xmNoteToFurnace(furnaceNoteToXM(n))).toBe(n);
    const { native, songPositions } = song();
    const writes = applyEditorCellEdit(native, songPositions, 0, 0, 0, { note: furnaceNoteToXM(-12) });
    expect(writes).toContainEqual({ ch: 0, pat: 0, row: 0, col: 0, val: 48 });
  });
});

describe('an edit in the editor', () => {
  it('reaches the song\'s native data and the sequencer in Furnace\'s units', () => {
    const { native, songPositions } = song();
    const writes = applyEditorCellEdit(native, songPositions, 0, 0, 0, { note: 58 }); // A-4
    const nat = native.subsongs[0].channels[0].patterns.get(0)!.rows[0];
    expect(nat.note).toBe(57);
    expect(writes).toEqual([{ ch: 0, pat: 0, row: 0, col: 0, val: 117 }]); // sequencer's A-4
  });

  it('leaves every field it did not change at its native value', () => {
    const { native, songPositions } = song();
    const shown = furnaceRowToTrackerCell(native.subsongs[0].channels[0].patterns.get(0)!.rows[0]);
    applyEditorCellEdit(native, songPositions, 0, 0, 0, { ...shown, note: 50 });
    const nat = native.subsongs[0].channels[0].patterns.get(0)!.rows[0];
    expect(nat.vol).toBe(120);                             // not rescaled through the XM column
    expect(nat.effects[0]).toEqual({ cmd: 0xE5, val: 0x80 }); // fine pitch not cut to E5 00
  });

  it('lands in the channel\'s own Furnace pattern, not the editor\'s pattern index', () => {
    const { native, songPositions } = song();
    const writes = applyEditorCellEdit(native, songPositions, 1, 1, 2, { note: 49, instrument: 3 });
    expect(native.subsongs[0].channels[1].patterns.get(5)!.rows[2]).toMatchObject({ note: 48, ins: 2 });
    expect(writes.map((w) => w.pat)).toEqual([5, 5]);
  });

  it('empties a cleared cell', () => {
    const { native, songPositions } = song();
    applyEditorCellEdit(native, songPositions, 0, 0, 0, { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0 });
    expect(native.subsongs[0].channels[0].patterns.get(0)!.rows[0]).toMatchObject({
      note: -1, ins: -1, vol: -1, effects: [{ cmd: -1, val: -1 }],
    });
  });

  it('opens the channel\'s second effect column when an edit puts an effect there', () => {
    const { native, songPositions } = song();
    const chan = native.subsongs[0].channels[0];
    applyEditorCellEdit(native, songPositions, 0, 0, 0, { effTyp: 0x91, eff: 20 });
    expect(chan.effectCols).toBe(1);
    const writes = applyEditorCellEdit(native, songPositions, 0, 0, 0, { effTyp: 0x91, eff: 20, effTyp2: 0x0C, eff2: 3 });
    expect(chan.effectCols).toBe(2);
    expect(chan.patterns.get(0)!.rows[0].effects.slice(0, 2)).toEqual([{ cmd: 0x91, val: 20 }, { cmd: 0x0C, val: 3 }]);
    expect(writes).toEqual(expect.arrayContaining([{ ch: 0, pat: 0, row: 0, col: 5, val: 0x0C }, { ch: 0, pat: 0, row: 0, col: 6, val: 3 }]));
  });
});

describe('Neo Geo extended-FM volume scale per channel', () => {
  it('maps the 17-channel layout onto the chip channels', () => {
    const native = { activeSubsong: 0, chipIds: [58], systemChans: [17], subsongs: [] } as unknown as FurnaceNativeData;
    expect([0, 4, 6, 7, 9, 10, 15, 16].map(ch => furnaceChannelVolMax(native, ch)))
      .toEqual([127, 127, 127, 15, 15, 31, 31, 255]);
  });
});

describe('AY volume is 0-15, not 0-127', () => {
  it('shows AY volume 15 as full and writes the edit back as 15', () => {
    const native = {
      activeSubsong: 0, chipIds: [17], systemChans: [3],
      subsongs: [{ patLen: 1, ordersLen: 1, orders: [[0], [0], [0]],
        channels: [0, 1, 2].map(() => ({ name: 'AY', effectCols: 1, patterns: new Map([[0, { rows: [row({ note: 48, vol: 15 })] }]]) })) }],
    } as unknown as FurnaceNativeData;
    expect(furnaceChannelVolMax(native, 2)).toBe(15);
    expect(furnaceRowToTrackerCell(row({ vol: 15 }), 15).volume).toBe(0x50);
    applyEditorCellEdit(native, [0], 0, 1, 0, { volume: 0x10 + 32 });
    expect(native.subsongs[0].channels[1].patterns.get(0)!.rows[0].vol).toBe(8); // half of 15, rounded
  });
});

describe('VRC7 volume is 0-15, not 0-127', () => {
  const vrc7 = (vol: number) => ({
    activeSubsong: 0, chipIds: [48], systemChans: [6],
    subsongs: [{ patLen: 1, ordersLen: 1, orders: Array.from({ length: 6 }, () => [0]),
      channels: Array.from({ length: 6 }, () => ({ name: 'FM', effectCols: 1, patterns: new Map([[0, { rows: [row({ note: 48, vol })] }]]) })) }],
  }) as unknown as FurnaceNativeData;

  it('writes an edited volume into the four bits of the chip', () => {
    const native = vrc7(3);
    const edited = [0x50, 0x30, 0x20].map((volume) => {
      applyEditorCellEdit(native, [0], 0, 0, 0, { volume });
      return native.subsongs[0].channels[0].patterns.get(0)!.rows[0].vol;
    });
    expect(edited).toEqual([15, 8, 4]); // were 127, 64, 32: all past the chip's maximum
  });

  it('shows a song saved with the old scale on the chip\'s scale, once', () => {
    const native = vrc7(15);
    const cell = { ...furnaceRowToTrackerCell(row({ note: 48, vol: 15 })) };
    expect(cell.volume).toBe(0x18);
    const patterns = [{ channels: [{ rows: [cell], channelMeta: { importedFromMOD: false, effectNotation: 'furnace' as const } }] }];
    upgradeFurnaceEffectNotation(patterns, [0], native);
    expect(cell.volume).toBe(0x50);
    upgradeFurnaceEffectNotation(patterns, [0], native);
    expect(cell.volume).toBe(0x50);
    expect(applyEditorCellEdit(native, [0], 0, 0, 0, cell)).toEqual([]);
  });

  it('keeps a half volume typed on the old scale, and the next edit of its cell writes it right', () => {
    const native = vrc7(64);
    const cell = { ...furnaceRowToTrackerCell(row({ note: 48, vol: 64 })) };
    upgradeFurnaceEffectNotation([{ channels: [{ rows: [cell] }] }], [0], native);
    expect(cell.volume).toBe(0x30);
    applyEditorCellEdit(native, [0], 0, 0, 0, cell);
    expect(native.subsongs[0].channels[0].patterns.get(0)!.rows[0].vol).toBe(8);
  });
});

describe('through the real loader and replayer', { timeout: 60000 }, () => {
  beforeAll(async () => {
    installFurnaceFileOpsWasm();
    // Cold import of the replayer graph takes 20-70 s on a busy machine; pay it here, not inside the test's timeout.
    await Promise.all([import('../parsers/FurnaceToSong'), import('@/engine/TrackerReplayer')]);
  }, 300_000);

  it('opens a DefleMask song with its first note as C-4 and keeps an edit for the next Play', async () => {
    const { parseFurnaceFile } = await import('../parsers/FurnaceToSong');
    const s = await parseFurnaceFile(readSong('deflemask/220hertz/Andrew_haggles.dmf'), 'Andrew_haggles.dmf');
    expect(s.patterns[0].channels[0].rows[0].note).toBe(49);   // C-4, as Furnace shows it

    // The edit is made before any Play: no replayer holds the song yet, and the stored
    // native is immer-frozen. It must still land in the native that Play uploads
    // (2026-11-17: edits before the first Play were dropped, Play played the old notes).
    const { useFormatStore } = await import('@/stores/useFormatStore');
    const { useTrackerStore } = await import('@/stores/useTrackerStore');
    const { peekTrackerReplayer } = await import('@/engine/TrackerReplayer');
    expect(peekTrackerReplayer()).toBeNull();
    useFormatStore.getState().setFurnaceNative(s.furnaceNative!);
    useTrackerStore.setState({ patterns: s.patterns, patternOrder: s.songPositions, currentPatternIndex: 0 });
    expect(Object.isFrozen(useFormatStore.getState().furnaceNative)).toBe(true);
    useTrackerStore.getState().setCell(0, 0, { note: 58 }, 0);
    const native = useFormatStore.getState().furnaceNative!;
    const first = native.subsongs[0].orders[0][0];
    expect(native.subsongs[0].channels[0].patterns.get(first)!.rows[0].note).toBe(57);
  });

  it('shows the VRC7 of Byte-Sized Bop at its real volumes and gives every volume back', async () => {
    const { parseFurnaceFile } = await import('../parsers/FurnaceToSong');
    const s = await parseFurnaceFile(readSong('furnace/nes/Byte-Sized Bop.fur'), 'Byte-Sized Bop.fur');
    const native = s.furnaceNative!;
    const volumes = () => native.subsongs[0].channels.map((c) => [...c.patterns].map(([p, d]) => [p, ...d.rows.map((r) => r?.vol ?? -1)]));
    const before = JSON.stringify(volumes());
    const shown = new Set<number>();
    s.patterns.forEach((p, pi) => p.channels.forEach((c, ch) => c.rows.forEach((cell, r) => {
      if (ch >= 5 && cell.volume) shown.add(cell.volume);
      applyEditorCellEdit(native, s.songPositions, pi, ch, r, { volume: cell.volume });
    })));
    console.log(`[vrc7] volumes shown: ${[...shown].sort((x, y) => x - y).map((v) => v - 0x10).join(' ')} of 64`);
    expect(Math.max(...shown)).toBeGreaterThan(0x40); // the old scale ended at 0x18
    expect(JSON.stringify(volumes())).toBe(before);
  });
});
