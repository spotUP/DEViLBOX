/**
 * Custom Made and AProSys name a short looped wave by the pitch heard, not by its period (owner 2026-12-23: "the grid shows
 * the note a musician hears, and a key plays the same pitch as the cell with that name").
 * The names against the real replayers: customMadeTickExactUade, aProSysGridFollowsPlayer. Here: the keyboard, a typed note,
 * the unedited file and songs saved under the old names.
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { samplePlaybackRate } from '@/engine/samplePlaybackRate';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { AProSysSynth } from '@/engine/aprosys/AProSysSynth';
import { NuadeEngine } from '@/engine/nuade/NuadeEngine';
import { noteToPeriod } from '@/lib/amiga/periodNotes';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { migrateModuleNoteNames, type ModuleNoteBytes } from '@/lib/persistence/migrations/moduleNoteNames';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { isPitchedNote, noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { decodeCustomMadeGrid, readCustomMade } from '../formats/CustomMadeParser';
import { parseAProSysFile } from '../formats/AProSysParser';
import { useInstrumentStore } from '@/stores/useInstrumentStore';

const DIR = 'public/data/songs/';
const read = (f: string) => new Uint8Array(readFileSync(DIR + f));
const custom = (b: Uint8Array) => readCustomMade(b.slice().buffer, 'x.cm', 0);
const aps = (b: Uint8Array) => parseAProSysFile(b.slice().buffer, 'x.aps');
const CUSTOM = readdirSync(`${DIR}custommade`).map((f) => `custommade/${f}`);
const APS = readdirSync(`${DIR}aprosys/Petter A. Urkedal`).filter((f) => f.endsWith('.aps')).map((f) => `aprosys/Petter A. Urkedal/${f}`);

type Cell = TrackerSong['patterns'][0]['channels'][0]['rows'][0];
const cells = (song: TrackerSong) => song.patterns.flatMap((p, pi) => p.channels.flatMap((ch, c) => ch.rows.map((cell, r) => ({ p: pi, c, r, cell }))));
const heardHz = (period: number, loop: number) => 3546895 / (period * loop);
const pitchHz = (pitch: number) => 440 * 2 ** ((pitch + 11 - 69) / 12);
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

/** The cell name the code before 2026-12-23 gave: Custom Made from its byte and transpose, AProSys from its bytes. */
function oldNames(song: TrackerSong, bytes: Uint8Array): (p: number, c: number, r: number) => number {
  if (song.uadePatternLayout!.formatId === 'customMade') {
    const grid = decodeCustomMadeGrid(bytes)!;
    return (p, c, r) => { const ev = grid.channels[c].events.get(p * 64 + r); return ev ? pitchToNoteValue(ev.byte + ev.transpose - 23) : 0; };
  }
  const old = parseAProSysFile(bytes.slice().buffer, 'x.aps', false);
  return (p, c, r) => old.patterns[p].channels[c].rows[r].note;
}

afterEach(() => setGridBaseline(null));

describe('a short wave carries the name of the pitch heard', () => {
  it.each([...CUSTOM.map((f) => [f, custom] as const), ...APS.map((f) => [f, aps] as const)])('%s: no note is lost, none leaves the grid, and an unedited song keeps its bytes', (file, parse) => {
    const bytes = read(file);
    const song = parse(bytes);
    const was = oldNames(song, bytes);
    const lost = cells(song).filter(({ p, c, r, cell }) => was(p, c, r) !== 0 && !isPitchedNote(cell.note)).map(({ p, c, r, cell }) => `${p}:${c}:${r} ${was(p, c, r)} -> ${cell.note} ins ${cell.instrument}`);
    expect(lost.slice(0, 5)).toEqual([]);
    setGridBaseline([]); // every cell counts as edited, so every cell is written
    expect(Array.from(patchModuleByLayout(bytes, song.uadePatternLayout as UADEPatternLayout, song.patterns).bytes)).toEqual(Array.from(bytes));
  });

  it('a Custom Made key sounds the pitch of its name on every wave', () => {
    const lengths = new Set<number>();
    for (const file of CUSTOM) for (const inst of custom(read(file)).instruments) {
      const play = inst.metadata?.modPlayback, loop = inst.sample?.loop ? inst.sample.loopEnd! : 0;
      if (!play || !loop || loop > 64 || !play.relativeNote) continue;
      lengths.add(loop);
      for (const pitch of [37, 49]) {
        const rate = samplePlaybackRate(inst, pitch);
        const hz = (inst.sample!.sampleRate! * rate) / loop;
        expect(Math.abs(cents(hz, pitchHz(pitch))), `${file} ${inst.id} pitch ${pitch}: ${hz}`).toBeLessThan(25);
      }
    }
    expect([...lengths].sort((a, b) => a - b)).toEqual([8, 16, 32]);
  });

  it('an AProSys key sounds the pitch of its name on every wave', () => {
    const keyOn = vi.fn();
    vi.spyOn(NuadeEngine, 'getInstance').mockReturnValue({ keyOn } as unknown as NuadeEngine);
    for (const [file, words] of [['tragic.aps', [8, 64, 32, 32, 32, 16, 4, 64, 16, 16]]] as const) {
      const bytes = read(`aprosys/Petter A. Urkedal/${file}`);
      const seen: number[] = [];
      const song = aps(bytes);
      // As an opened song: an instrument the store does not hold plays a template record instead of its own.
      useInstrumentStore.setState({ instruments: song.instruments });
      for (const inst of song.instruments) {
        keyOn.mockClear();
        const key = Object.assign(Object.create(AProSysSynth.prototype), { instrumentNumber: inst.id });
        key.startKey(bytes.slice().buffer, 60 + 11); // B-4: high enough for every wave
        const index = keyOn.mock.calls[0]![1] as number;
        const loop = inst.aProSys!.samples[inst.aProSys!.record[0] * 6 + 3] * 2;
        seen.push(loop / 2);
        expect(Math.abs(cents(heardHz(noteToPeriod(index + 1), loop), pitchHz(60))), `${file} ${inst.id}`).toBeLessThan(25);
      }
      expect(seen).toEqual(words);
    }
    vi.restoreAllMocks();
  });

  it('an AProSys note typed with another instrument is saved at the pitch of its name', () => {
    const bytes = read('aprosys/Petter A. Urkedal/cliffs.aps');
    const song = aps(bytes);
    const layout = song.uadePatternLayout as UADEPatternLayout;
    const { p, c, r, cell } = cells(song).find((x) => {
      if (!(x.cell.note > 30)) return false;
      const other = x.cell.instrument === 1 ? 3 : 1; // waves of 32 and 128 bytes
      return layout.playedNote!(x.p, x.r, x.c, { note: 1 }, other) !== layout.playedNote!(x.p, x.r, x.c, { note: 1 });
    })!;
    const typed: Cell = { ...cell, note: 40, instrument: cell.instrument === 1 ? 3 : 1 };
    setGridBaseline(baselineOf(song.patterns)); // as applySong does; the layout writer saves only edited cells
    song.patterns[p].channels[c].rows[r] = typed;
    const back = aps(patchModuleByLayout(bytes, song.uadePatternLayout as UADEPatternLayout, song.patterns).bytes).patterns[p].channels[c].rows[r];
    expect([back.note, back.instrument]).toEqual([typed.note, typed.instrument]);
  });
});

describe('a song saved under the period names opens with the heard ones', () => {
  it.each([['custommade/viking_child.cm', custom], ['custommade/the_plague_game_end.cm', custom], ['aprosys/action.aps', aps], ['aprosys/Petter A. Urkedal/cliffs.aps', aps]] as const)('%s', (file, parse) => {
    const bytes = read(file);
    const song = parse(bytes);
    const was = oldNames(song, bytes);
    const patterns = structuredClone(song.patterns);
    cells({ ...song, patterns }).forEach(({ p, c, r, cell }) => { cell.note = was(p, c, r); });
    const instruments = structuredClone(song.instruments);
    for (const i of instruments) if (i.metadata?.modPlayback) delete i.metadata.modPlayback.relativeNote;
    const edit = cells({ ...song, patterns }).find(({ p, c, r, cell }) => cell.note > 0 && cell.note !== song.patterns[p].channels[c].rows[r].note)!;
    const baseline = baselineOf(patterns);
    edit.cell.note += 1;
    for (let run = 0; run < 2; run++) {
      migrateModuleNoteNames(patterns, instruments, song as ModuleNoteBytes, baseline);
      const want = structuredClone(song.patterns);
      const cell = want[edit.p].channels[edit.c].rows[edit.r];
      cell.note = pitchToNoteValue(noteValueToPitch(cell.note)! + 1);
      expect(patterns).toEqual(want);
      expect(instruments.map((i) => i.metadata?.modPlayback?.relativeNote)).toEqual(song.instruments.map((i) => i.metadata?.modPlayback?.relativeNote));
    }
  });
});
