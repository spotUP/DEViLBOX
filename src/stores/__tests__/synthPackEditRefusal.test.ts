/**
 * A SynthPack note list has one event per row it names, and the player only steps past an event on that row
 * (sp_longs.c sp_long_column_row). Taking an event out or putting one in is refused with a notice and the cell keeps its
 * old value; before, a cleared cell looked empty while the stored note still played.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseSynthPackFile } from '@lib/import/formats/SynthPackParser';
import { useTrackerStore } from '../useTrackerStore';
import { useFormatStore } from '../useFormatStore';
import { notify } from '../useNotificationStore';

const FILE = join(__dirname, '../../../public/data/songs/synth-pack/centerbase soft.osp');

describe('SynthPack edits the note list cannot hold', () => {
  it('refuses a cleared event and a note on a row without one, and writes a changed note and a note off', () => {
    const raw = readFileSync(FILE);
    const song = parseSynthPackFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, 'centerbase soft.osp');
    const layout = song.uadePatternLayout!;
    useFormatStore.setState({ uadePatternLayout: layout });
    useTrackerStore.setState({ patterns: song.patterns, currentPatternIndex: 0 });
    const cells = song.patterns.flatMap((p, pattern) => p.channels.flatMap((ch, channel) => ch.rows.map((cell, row) => ({ pattern, channel, row, cell }))));
    const at = (c: { pattern: number; channel: number; row: number }) => useTrackerStore.getState().patterns[c.pattern].channels[c.channel].rows[c.row];
    const event = cells.find((c) => c.cell.note > 0 && c.cell.note < 60)!;
    const blank = cells.find((c) => layout.getCellFileOffset!(c.pattern, c.row, c.channel) < 0)!;
    const warn = vi.spyOn(notify, 'warning');

    useTrackerStore.setState({ currentPatternIndex: event.pattern });
    useTrackerStore.getState().clearCell(event.channel, event.row);
    expect(warn.mock.calls.at(-1)?.[0]).toMatch(/^An event cannot be removed.*the edit was not written\.$/);
    expect(at(event)).toEqual(event.cell);

    useTrackerStore.getState().setCell(blank.channel, blank.row, { note: 25, instrument: 1 }, blank.pattern);
    expect(warn.mock.calls.at(-1)?.[0]).toMatch(/^The note list has no event on this row: the edit was not written\.$/);
    expect(at(blank)).toEqual(blank.cell);

    warn.mockClear();
    useTrackerStore.getState().setCell(event.channel, event.row, { note: event.cell.note + 1 }, event.pattern);
    expect(at(event).note).toBe(event.cell.note + 1);
    useTrackerStore.getState().setCell(event.channel, event.row, { note: 97 }, event.pattern);
    expect(at(event).note).toBe(97);
    expect(warn).not.toHaveBeenCalled();
  });
});
