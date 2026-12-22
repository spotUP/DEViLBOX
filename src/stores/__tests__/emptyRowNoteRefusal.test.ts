/**
 * A note typed on a row where the module stores none looked written, then was gone after export and reload. The grid now
 * refuses it with a notice; a row with a stored note still takes an edit.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readdirSync } from 'node:fs';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

import { useTrackerStore } from '../useTrackerStore';
import { useFormatStore } from '../useFormatStore';
import { notify } from '../useNotificationStore';
import { importSong } from '@/engine/__tests__/helpers/liveSwapCheck';

const first = (dir: string): string => `public/data/songs/${dir}/${readdirSync(`public/data/songs/${dir}`).filter((f) => !f.startsWith('.')).sort()[0]}`;

const SONGS: Array<[string, string]> = [
  ['lme', first('leggless-music-editor')], ['fredGray', first('fred-gray')], ['maximumEffect', 'public/data/songs/maximum-effect/MAX.DinosaurDetective gamedat'],
  ['steveBarrett', first('steve-barrett')], ['specialFX', 'public/data/songs/special-fx-st/wildwheels_ingame.jd'], ['jasonBrooke', first('jason-brooke')],
  ['paulShields', first('paul-shields')], ['infogrames', first('infogrames')], ['coreDesign', first('core-design')],
  ['pierreAdane', first('pierre-adane-packer')], ['seanConran', first('sean-conran')], ['paulSummers', first('paul-summers')],
  ['markCooksey', 'public/data/songs/mark-cooksey/mighty bombjack.mc'],
  ['seanConnolly', 'public/data/songs/sean-connolly/surf ninjas.scn'],
  ['mikeDavies', 'public/data/songs/mike-davies/strider.md'],
  ['ashleyHogg', 'public/data/songs/ashley-hogg/ash.nobby the aardvark'],
  ['pmd', 'public/data/songs/pmd/ah01.m'],
];

afterEach(() => { vi.restoreAllMocks(); });

describe('a note on a row the module stores none on', () => {
  it.each(SONGS)('%s refuses it with a notice, and still takes a changed note', async (formatId, file) => {
    await importSong(file);
    const { uadePatternLayout: fixed, uadeVariableLayout: variable } = useFormatStore.getState();
    expect([fixed?.formatId, variable?.formatId]).toContain(formatId);
    const stored = new Set(variable?.noteBytes?.map((n) => `${n.pattern}:${n.channel}:${n.row}`));
    const has = (p: number, c: number, r: number): boolean => variable?.noteBytes ? stored.has(`${p}:${c}:${r}`) : fixed!.getCellFileOffset!(p, r, c) >= 0;
    const cells = useTrackerStore.getState().patterns.flatMap((pat, p) => pat.channels.flatMap((ch, c) => ch.rows.map((cell, r) => ({ p, c, r, cell }))));
    const at = (x: { p: number; c: number; r: number }) => useTrackerStore.getState().patterns[x.p].channels[x.c].rows[x.r];
    const notes = cells.filter((x) => x.cell.note > 2 && x.cell.note < 90 && has(x.p, x.c, x.r));
    // A Paul Summers instrument plays its own span of notes, so the changed note is one the same instrument plays elsewhere.
    const partner = (x: typeof notes[number], sameInstrument: boolean) => notes.find((y) =>
      y.c === x.c && y.cell.note !== x.cell.note && (!sameInstrument || y.cell.instrument === x.cell.instrument));
    // Mike Davies' period table has gaps: a note known to play under the same transpose is one the player has.
    const transpose = (x: typeof notes[number]) => variable?.playTranspose?.(x.p, x.r, x.c) ?? 0;
    const alike = (x: typeof notes[number]) => notes.find((y) => y.c === x.c && y.cell.note !== x.cell.note && y.cell.instrument === x.cell.instrument && transpose(y) === transpose(x));
    const note = notes.find((x) => alike(x)) ?? notes.find((x) => partner(x, true)) ?? notes[0];
    const other = alike(note) ?? partner(note, true) ?? partner(note, false) ?? note;
    const blank = cells.find((x) => x.cell.note === 0 && !has(x.p, x.c, x.r))!;
    const warn = vi.spyOn(notify, 'warning');
    const { setCell } = useTrackerStore.getState();

    setCell(blank.c, blank.r, { note: note.cell.note }, blank.p);
    expect(warn.mock.calls.at(-1)?.[0]).toMatch(/no (note stored|event) on this row: the edit was not written\.$/);
    expect(at(blank)).toEqual(blank.cell);

    warn.mockClear();
    setCell(note.c, note.r, { note: other.cell.note }, note.p);
    expect(warn).not.toHaveBeenCalled();
    expect(at(note).note).toBe(other.cell.note);
  }, 60_000);

  it('Paul Summers refuses a note the instrument has no stored byte for, instead of losing it on the next play', async () => {
    await importSong(first('paul-summers'));
    const at = useTrackerStore.getState().patterns[0].channels[0].rows.findIndex((cell) => cell.note > 0 && cell.note < 97);
    const cell = useTrackerStore.getState().patterns[0].channels[0].rows[at];
    const warn = vi.spyOn(notify, 'warning');
    useTrackerStore.getState().setCell(0, at, { note: cell.note + 2 }, 0);
    expect(warn.mock.calls.at(-1)?.[0]).toMatch(/does not play this note on instrument \d+: the edit was not written\.$/);
    expect(useTrackerStore.getState().patterns[0].channels[0].rows[at]).toEqual(cell);
  }, 60_000);
});
