/**
 * The formats that export through layoutPatch.patchModuleByLayout (Ems, Tomy, Fashion, David Hanney, StoneTracker): a note edit, an
 * instrument edit and an effect edit made in the grid on a real song's non-empty cell must be in the exported file, shown again when
 * the exported file is parsed. The carrier-byte bug class (GlueMon 8d9c49ca8): an encoder that returns stored bytes loses the edit.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerCell } from '@/types';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseEMSFile } from '@/lib/import/formats/EMSParser';
import { parseTomyTrackerFile } from '@/lib/import/formats/TomyTrackerParser';
import { parseFashionTrackerFile } from '@/lib/import/formats/FashionTrackerParser';
import { parseDavidHanneyFile } from '@/lib/import/formats/DavidHanneyParser';
import { parsePSAFile } from '@/lib/import/formats/PSAParser';
import { parseThomasHermannFile } from '@/lib/import/formats/ThomasHermannParser';
import { exportPSA } from '@/lib/export/PSAExporter';
import { exportThomasHermann } from '@/lib/export/ThomasHermannExporter';
import { parseStoneTrackerFile } from '@/lib/import/formats/StoneTrackerParser';
import { exportEms } from '@/lib/export/EmsExporter';
import { exportTomyTracker } from '@/lib/export/TomyTrackerExporter';
import { exportFashionTracker } from '@/lib/export/FashionTrackerExporter';
import { exportDavidHanney } from '@/lib/export/DavidHanneyExporter';
import { exportStoneTracker } from '@/lib/export/StoneTrackerExporter';
import { parseRonKlarenFile } from '@/lib/import/formats/RonKlarenParser';
import { parseSoundPlayerFile } from '@/lib/import/formats/SoundPlayerParser';
import { exportRonKlaren } from '@/lib/export/RonKlarenExporter';
import { exportSoundPlayer } from '@/lib/export/SoundPlayerExporter';
import { getCellFileOffset } from '@/engine/uade/UADEPatternEncoder';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';

const SONGS = join(process.cwd(), 'public/data/songs');
const read = (dir: string, name: string): Uint8Array => new Uint8Array(readFileSync(join(SONGS, dir, name)));
const ab = (u: Uint8Array): ArrayBuffer => u.slice().buffer as ArrayBuffer;

interface Case {
  format: string;
  parse: () => TrackerSong | Promise<TrackerSong>;
  parseBytes: (b: Uint8Array) => TrackerSong | Promise<TrackerSong>;
  exp: (s: TrackerSong) => Promise<{ data: Uint8Array }>;
}

const stoneBank = read('stonetracker', 'hypnosphere.sps');
const CASES: Case[] = [
  { format: 'Ems (je taime.ems)', parse: () => parseEMSFile(ab(read('ems', 'je taime.ems')), 'je taime.ems'), parseBytes: (b) => parseEMSFile(ab(b), 'je taime.ems'), exp: exportEms },
  { format: 'Tomy (irrepressible intro.sg)', parse: () => parseTomyTrackerFile(ab(read('tomy-tracker', 'irrepressible intro.sg')), 'irrepressible intro.sg'), parseBytes: (b) => parseTomyTrackerFile(ab(b), 'irrepressible intro.sg'), exp: exportTomyTracker },
  { format: 'Fashion (ivory tover ii.ex)', parse: () => parseFashionTrackerFile(ab(read('fashion-tracker', 'ivory tover ii.ex')), 'ivory tover ii.ex'), parseBytes: (b) => parseFashionTrackerFile(ab(b), 'ivory tover ii.ex'), exp: exportFashionTracker },
  { format: 'David Hanney (tearaway_thomas.dh)', parse: () => parseDavidHanneyFile(ab(read('david-hanney', 'tearaway_thomas.dh')), 'tearaway_thomas.dh'), parseBytes: (b) => parseDavidHanneyFile(ab(b), 'tearaway_thomas.dh'), exp: exportDavidHanney },
  { format: 'StoneTracker (hypnosphere.spm)', parse: () => parseStoneTrackerFile(read('stonetracker', 'hypnosphere.spm'), 'hypnosphere.spm', stoneBank), parseBytes: (b) => parseStoneTrackerFile(b, 'hypnosphere.spm', stoneBank), exp: exportStoneTracker },
  { format: 'David Hanney (tearaway thomas unused.dh)', parse: () => parseDavidHanneyFile(ab(read('david-hanney', 'tearaway thomas unused.dh')), 'tearaway thomas unused.dh'), parseBytes: (b) => parseDavidHanneyFile(ab(b), 'tearaway thomas unused.dh'), exp: exportDavidHanney },
  { format: 'PSA (the punisher - title.psa)', parse: () => parsePSAFile(ab(read('professional-sound-artists', 'the punisher - title.psa')), 'the punisher - title.psa'), parseBytes: (b) => parsePSAFile(ab(b), 'the punisher - title.psa'), exp: exportPSA },
  { format: 'Thomas Hermann (thm.blueangel69)', parse: () => parseThomasHermannFile(ab(read('thomas-hermann', 'thm.blueangel69')), 'thm.blueangel69'), parseBytes: (b) => parseThomasHermannFile(ab(b), 'thm.blueangel69'), exp: exportThomasHermann },
  // RonKlaren and SoundPlayer import layoutPatch; their layouts have no writeCell (the grep hits are comments), so encodeCell is the writer.
  { format: 'Ron Klaren (astra 2.rk)', parse: () => parseRonKlarenFile(read('ron-klaren', 'astra 2.rk'), 'astra 2.rk')!, parseBytes: (b) => parseRonKlarenFile(b, 'astra 2.rk')!, exp: exportRonKlaren },
  { format: 'Sound Player (sjs.awesome)', parse: () => parseSoundPlayerFile(ab(read('scott-johnston', 'sjs.awesome')), 'sjs.awesome'), parseBytes: (b) => parseSoundPlayerFile(ab(b), 'sjs.awesome'), exp: exportSoundPlayer },
];

type Pos = { p: number; c: number; r: number };
/** The first cell that passes `want` and that the layout has a file place for. */
function findCell(song: TrackerSong, want: (cell: TrackerCell) => boolean): Pos | null {
  const layout = song.uadePatternLayout!;
  for (let p = 0; p < song.patterns.length; p++) {
    for (let c = 0; c < song.patterns[p].channels.length; c++) {
      const rows = song.patterns[p].channels[c].rows;
      for (let r = 0; r < rows.length; r++) {
        if (want(rows[r]) && getCellFileOffset(layout, p, r, c) >= 0) return { p, c, r };
      }
    }
  }
  return null;
}

const EDITS: Array<{ kind: string; want: (x: TrackerCell) => boolean; edit: (x: TrackerCell) => Partial<TrackerCell>; field: keyof TrackerCell }> = [
  { kind: 'note', want: (x) => x.note > 24 && x.note < 60, edit: (x) => ({ note: x.note + 1 }), field: 'note' },
  // Not instrument 1: in astra 2.rk it has no envelope, and the grid leaves silent notes out.
  { kind: 'instrument', want: (x) => x.instrument > 0 && x.instrument < 15 && x.note > 24 && x.note < 60, edit: (x) => ({ instrument: x.instrument === 2 ? 3 : 2 }), field: 'instrument' },
  { kind: 'effect', want: (x) => x.effTyp > 0 && x.eff > 0, edit: (x) => ({ eff: x.eff ^ 1 }), field: 'eff' },
];

const PARSED = await Promise.all(CASES.map((c) => c.parse()));

describe('layoutPatch callers: a grid edit reaches the exported file', () => {
  for (const [ci, cs] of CASES.entries()) {
    for (const e of EDITS) {
      const has = findCell(PARSED[ci], e.want) !== null;
      // A real song with no non-empty cell of this kind cannot show the edit: recorded as skipped (unverified), never faked.
      (has ? it : it.skip)(`${cs.format}: ${e.kind} edit survives export and re-parse${has ? '' : ' (no such cell in the real song: unverified)'}`, async () => {
        const song = await cs.parse();
        const pos = findCell(song, e.want);
        const { p, c, r } = pos!;
        setGridBaseline(baselineOf(song.patterns));
        const cell = song.patterns[p].channels[c].rows[r];
        const next = { ...cell, ...e.edit(cell) };
        song.patterns[p].channels[c].rows[r] = next;
        const out = (await cs.exp(song)).data;
        setGridBaseline(null);
        const back = (await cs.parseBytes(out)).patterns[p].channels[c].rows[r];
        expect(back[e.field]).toBe(next[e.field]);
        expect(back[e.field]).not.toBe(cell[e.field]);
      });
    }
  }
});
