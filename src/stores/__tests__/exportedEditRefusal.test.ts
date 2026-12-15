/**
 * Riff Raff, Howie Davies, Sound Programming Language and Beathoven refuse a grid edit per cell, through the same store path
 * as CustomMade (layoutEditRefusal): the exporter's own check runs before the store writes, so a refused edit (the volume
 * column, which none of them stores per row) keeps the old cell with one warning, and an edit the exporter writes is stored.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { useTrackerStore } from '../useTrackerStore';
import { useFormatStore } from '../useFormatStore';
import { notify } from '../useNotificationStore';

const FILES = [
  { formatId: 'riffRaff', path: 'public/data/songs/riff-raff/riffraff_smallest.riff' },
  { formatId: 'howieDavies', path: 'public/data/songs/howie-davies/blazing_thunder.hd' },
  { formatId: 'soundProgrammingLanguage', path: 'public/data/songs/sound-programming-language/boulderdash.spl' },
  { formatId: 'beathoven', path: 'public/data/songs/beathoven-synthesizer/beathoven_smallest.bss' },
];

describe.each(FILES)('exporter refusal per cell: $formatId', ({ formatId, path }) => {
  it('keeps the old cell with one warning on a refused edit, writes an allowed one', async () => {
    const { parseModuleToSong } = await import('@lib/import/parseModuleToSong');
    const raw = readFileSync(join(process.cwd(), path));
    const song: TrackerSong = await parseModuleToSong(new File([new Uint8Array(raw)], path.split('/').pop()!));
    expect(song.uadeVariableLayout?.formatId).toBe(formatId);
    useFormatStore.setState({
      uadePatternLayout: null, uadeVariableLayout: song.uadeVariableLayout!, uadeEditableFileData: song.uadeEditableFileData ?? null,
      nuadeFileData: song.nuadeFileData ?? null, nuadeModuleFields: song.nuadeModuleFields ?? null,
    });
    useTrackerStore.setState({ patterns: song.patterns, currentPatternIndex: 0 });
    const cellOf = (pi: number, ch: number, row: number) => useTrackerStore.getState().patterns[pi].channels[ch].rows[row];
    const warn = vi.spyOn(notify, 'warning').mockClear();

    // Played notes, in grid order.
    const played: Array<{ pi: number; ch: number; row: number; note: number }> = [];
    song.patterns.forEach((p, pi) => p.channels.forEach((c, ch) => c.rows.forEach((cell, row) => {
      if (cell.note >= 1 && cell.note <= 96) played.push({ pi, ch, row, note: cell.note });
    })));
    expect(played.length).toBeGreaterThan(0);

    // Refused: the volume column on a played note.
    const v = played[0];
    const before = { ...cellOf(v.pi, v.ch, v.row) };
    useTrackerStore.getState().setCell(v.ch, v.row, { volume: before.volume === 0x30 ? 0x20 : 0x30 }, v.pi);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/the edit was not written\.$/);
    expect(cellOf(v.pi, v.ch, v.row)).toEqual(before);

    // Allowed: a played note moved a semitone, which the exporter writes with no warning.
    const { exportNativeSong } = await import('@lib/export/nativeExportRouter');
    let written = false;
    for (const p of played.slice(0, 40)) {
      for (const note of [p.note + 1, p.note - 1]) {
        useTrackerStore.getState().setCell(p.ch, p.row, { note }, p.pi);
        if (cellOf(p.pi, p.ch, p.row).note !== note) continue;
        const out = await exportNativeSong({ ...song, patterns: useTrackerStore.getState().patterns } as TrackerSong, {});
        expect(out?.warnings ?? []).toEqual([]);
        written = true;
        break;
      }
      if (written) break;
    }
    expect(written).toBe(true);
  });
});
