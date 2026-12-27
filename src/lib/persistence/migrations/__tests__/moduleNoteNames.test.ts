import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell } from '@/types/tracker';
import { samplePlaybackRate } from '@engine/samplePlaybackRate';
import { getCellFileOffset, type UADEPatternLayout } from '@engine/uade/UADEPatternEncoder';
import { parseDigiBoosterProFile } from '@/lib/import/formats/DigiBoosterProParser';
import { parseFaceTheMusicFile } from '@/lib/import/formats/FaceTheMusicParser';
import { readDeltaMusic1 } from '@/lib/import/formats/DeltaMusic1Parser';
import { DM1_PERIODS } from '@/lib/import/formats/DeltaMusic1Notes';
import { periodToNote } from '@/lib/amiga/periodNotes';
import { parseDeltaMusic2File } from '@/lib/import/formats/DeltaMusic2Parser';
import { parseSoundControlFile } from '@/lib/import/formats/SoundControlParser';
import { parseGlueMonFile } from '@/lib/import/formats/GlueMonParser';
import { parseVoodooSupremeSynthesizerFile } from '@/lib/import/formats/VoodooSupremeSynthesizerParser';
import { parseFredGrayFile } from '@/lib/import/formats/FredGrayParser';
import { readPumaTracker } from '@/lib/import/formats/PumaTrackerParser';
import { parseSynTrackerFile } from '@/lib/import/formats/SynTrackerParser';
import { parseManiacsOfNoiseFile } from '@/lib/import/formats/ManiacsOfNoiseParser';
import { parseMcmdFile } from '@/lib/import/formats/MCMDParser';
import { decodeSonixStreams } from '@/lib/import/formats/SonixMusicDriverParser';
import { parseMaxTraxFile } from '@/lib/import/formats/MaxTraxParser';
import { decodePTM } from '@/lib/import/formats/PTMParser';
import { decodeTCBTracker } from '@/lib/import/formats/TCBTrackerParser';
import { baselineOf, hashCell } from '@/lib/song/gridBaseline';
import { noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { dm2ByteToNote } from '@/engine/uade/encoders/DeltaMusic2Encoder';
import { playOnNuade } from '@/lib/import/parsers/withNuade';
import { migrateFredGrayNoteNames, migrateModuleNoteNames, type ModuleNoteBytes } from '../moduleNoteNames';

/** The name the code before 2026-12-23 gave a Sound Control 3.x byte. */
const oldSoundControl = (b: number) => (b >> 4 === 0 || b >> 4 > 8 || (b & 15) > 9 ? 0 : Math.min(96, ((b >> 4) - 1) * 12 + Math.round(((b & 15) / 10) * 12) + 13));

/** The name the code before 2026-12-23 gave an MCMD note byte. */
const oldMcmd = (b: number) => ((b & 0x7f) > 1 && (b & 0x7f) < 96 ? (b & 0x7f) + 1 : 0);

/** The name the code before 2026-12-24 gave a Delta Music 1 note byte. */
const oldDm1 = (b: number) => periodToNote(DM1_PERIODS[Math.min(b, 83)]);

const sonix = (b: ArrayBuffer): TrackerSong | null => {
  const song = decodeSonixStreams(new Uint8Array(b), 'x');
  return song && { ...song, sonixFileData: b };
};

/** File, old name (semitones above today's, or a function of the module byte), parser. */
const CASES: [string, number | ((byte: number) => number), (b: ArrayBuffer) => TrackerSong | null][] = [
  ['digibooster-pro/invisibility.dbm', 12, (b) => parseDigiBoosterProFile(new Uint8Array(b), 'x.dbm')],
  ['protracker-iff/rew_vibr.ptm', 12, (b) => decodePTM(b, 'x.ptm')],
  ['tcb-tracker/cannonfodder.tcb', 36, (b) => decodeTCBTracker(b, 'x.tcb')],
  ['tcb-tracker/m-demo3 3.tcb', 36, (b) => decodeTCBTracker(b, 'x.tcb')],
  ['face-the-music/rock.ftm', 36, (b) => parseFaceTheMusicFile(new Uint8Array(b), 'x.ftm')],
  ['delta-music-2/anthrox_intro.dm2', (byte) => Math.min(96, byte), (b) => parseDeltaMusic2File(new Uint8Array(b), 'x.dm2')],
  ['delta-music-2/asperity megademo 3.dm2', (byte) => Math.min(96, byte), (b) => parseDeltaMusic2File(new Uint8Array(b), 'x.dm2')],
  ['soundcontrol/north sea inferno ongame1.sc', oldSoundControl, (b) => parseSoundControlFile(new Uint8Array(b), 'x.sc')],
  ['sonix/snx/Rise Of The Dragon/bar 1.snx', 11, sonix], // numbers 1 to 62: the octave below C-0 too
  ['sonix/tiny/It Came From The Desert/maintitle.tiny', 11, sonix],
  ['gluemon/gnu-song.glue', -24, (b) => parseGlueMonFile(b, 'x.glue')], // the old names reach the octave below C-0
  ['gluemon/memphis.glue', -24, (b) => parseGlueMonFile(b, 'x.glue')],
  ['voodoo/voo8.vss', -24, (b) => parseVoodooSupremeSynthesizerFile(b, 'x.vss')], // every voice loops a 32-byte wave
  ['mcmd/ep-trmonsterbusiness.mcmd', oldMcmd, (b) => parseMcmdFile(b, 'x.mcmd')],
  ['mcmd/Zymox/ep-bbsintro91.mcmd', oldMcmd, (b) => parseMcmdFile(b, 'x.mcmd')],
  ['maxtrax/antmusic.mxtx', 11, (b) => parseMaxTraxFile(b, 'x.mxtx')],
  // The period's name, as the grid showed it for a few hours on 2026-12-23.
  ['delta-music-2/anthrox_intro.dm2', (byte) => dm2ByteToNote(byte), (b) => parseDeltaMusic2File(new Uint8Array(b), 'x.dm2')],
  ['delta-music/crusaders1.dm', oldDm1, (b) => readDeltaMusic1(b, 'x.dm')],
  ['delta-music/triplex1.dm', oldDm1, (b) => readDeltaMusic1(b, 'x.dm')], // bytes under C-0 all showed as C-0
];

function load([file, shift, parse]: (typeof CASES)[number]) {
  const b = readFileSync(`public/data/songs/${file}`);
  const song = parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer)!;
  // The song as the old code saved it: every note `shift` higher, DBM / PTM samplers ProTracker-named.
  const patterns = structuredClone(song.patterns);
  patterns.forEach((p, pi) => p.channels.forEach((ch, ci) => ch.rows.forEach((c, r) => {
    if (typeof shift === 'function') {
      const at = getCellFileOffset(song.uadePatternLayout as UADEPatternLayout, pi, r, ci);
      c.note = at < 0 ? 0 : shift(b[shift === oldDm1 ? at + 1 : at]); // Delta Music 1 stores the instrument first
      return;
    }
    const pitch = noteValueToPitch(c.note);
    if (pitch !== null) c.note = pitch + shift > 0 ? pitch + shift : pitchToNoteValue(pitch + shift);
    for (const e of c.extraNotes ?? []) {
      const extra = noteValueToPitch(e.note ?? 0);
      if (extra !== null) e.note = pitchToNoteValue(extra + shift);
    }
  })));
  const instruments = structuredClone(song.instruments);
  if (shift === 12) for (const i of instruments) if (i.sample && i.metadata?.modPlayback) {
    i.sample.baseNote = 'C3';
    i.metadata.modPlayback.usePeriodPlayback = true;
  }
  return { song, patterns, instruments, baseline: baselineOf(patterns), engine: song as ModuleNoteBytes, shift };
}
const firstNote = (patterns: Pattern[], instrument?: number, above = 0) => {
  for (const [p, pat] of patterns.entries()) for (const [c, ch] of pat.channels.entries()) for (const [r, cell] of ch.rows.entries()) {
    if (cell.note > above && cell.note !== 97 && cell.instrument > 0 && (instrument === undefined || cell.instrument === instrument)) return { p, c, r, cell };
  }
  throw new Error('no note');
};

describe('a saved DBM / PTM / TCB / Face The Music / Delta Music 2 / Sound Control 3.x / Sonix / GlueMon / MCMD song opens with the notes its module plays', () => {
  for (const test of CASES) describe(test[0], () => {
    it('grid, baseline and samplers equal a fresh load, and a second run changes nothing', () => {
      const s = load(test);
      expect(firstNote(s.patterns).cell.note).not.toBe(firstNote(s.song.patterns).cell.note);
      for (let run = 0; run < 2; run++) {
        migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
        expect(s.patterns).toEqual(s.song.patterns);
        expect(s.baseline).toEqual(baselineOf(s.song.patterns));
        expect(s.instruments.map((i) => [i.sample?.baseNote, i.metadata?.modPlayback?.usePeriodPlayback]))
          .toEqual(s.song.instruments.map((i) => [i.sample?.baseNote, i.metadata?.modPlayback?.usePeriodPlayback]));
      }
    });

    it('an edited note stays an edit and moves with the rest', () => {
      const s = load(test);
      // Delta Music 1 showed every byte under C-0 as C-0 (1); a step from there says nothing about the byte's own pitch.
      const { p, c, r, cell } = firstNote(s.patterns, undefined, test[1] === oldDm1 ? 1 : 0);
      const step = test[1] === oldSoundControl ? 12 : 1; // the old Sound Control names had no even semitones
      cell.note += step;
      migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
      expect(cell.note).toBe(s.song.patterns[p].channels[c].rows[r].note + step);
      const flat = s.patterns[p].channels.slice(0, c).reduce((n, ch) => n + ch.rows.length, 0) + r;
      expect(s.baseline[p][flat]).not.toBe(hashCell(cell));
    });

    it('the notes of an instrument swapped for a synth keep the pitch the synth plays', () => {
      const s = load(test);
      const { p, c, r, cell } = firstNote(s.patterns);
      const saved = cell.note;
      s.instruments.find((i) => i.id === cell.instrument)!.synthType = 'TB303';
      migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
      expect(s.patterns[p].channels[c].rows[r].note).toBe(saved);
    });
  });

  it('a song of another format is left alone', () => {
    const s = load(CASES[1]);
    const before = structuredClone(s.patterns);
    migrateModuleNoteNames(s.patterns, s.instruments, {}, s.baseline);
    expect(s.patterns).toEqual(before);
  });
});

it('MaxTrax: a note the old grid hid behind the key-off of the note before it comes back unedited', () => {
  const s = load(CASES.find(([file]) => file.startsWith('maxtrax/'))!);
  const { p, c, r, cell } = firstNote(s.patterns);
  Object.assign(cell, { note: 97, instrument: 0, volume: 0 });
  const flat = s.patterns[p].channels.slice(0, c).reduce((n, ch) => n + ch.rows.length, 0) + r;
  s.baseline[p][flat] = hashCell(cell);
  migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
  expect(s.patterns).toEqual(s.song.patterns);
  expect(s.baseline).toEqual(baselineOf(s.song.patterns));
});

// nuade player ids of the CASES formats it can play.
const ON_NUADE: Record<string, string> = {
  'delta-music-2': 'deltamusic2', 'delta-music': 'deltamusic1', sonix: 'sonix', soundcontrol: 'soundcontrol', gluemon: 'gluemon',
  mcmd: 'mcmd', voodoo: 'voodoo',
};
describe('a song saved while nuade played it (module only in nuadeFileData) is renamed too', () => {
  const cases = CASES.flatMap((test) => {
    const playerId = ON_NUADE[test[0].split('/')[0]];
    return playerId ? [{ test, playerId }] : [];
  });
  it('covers all seven formats', () => expect(new Set(cases.map((c) => c.playerId)).size).toBe(7));
  for (const { test, playerId } of cases) it(test[0], () => {
    const s = load(test);
    const file = readFileSync(`public/data/songs/${test[0]}`);
    const module = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    const saved = playOnNuade({ ...s.song, instruments: s.instruments }, playerId, module, 'x');
    const engine = { nuadeFileData: saved.nuadeFileData, nuadePlayerId: saved.nuadePlayerId, sonixSidecarFiles: s.engine.sonixSidecarFiles };
    migrateModuleNoteNames(s.patterns, s.instruments, engine, s.baseline);
    expect(s.patterns).toEqual(s.song.patterns);
    expect(s.baseline).toEqual(baselineOf(s.song.patterns));
  });
});

describe('Delta Music 2 and Sound Control 3.x', () => {
  const DM2 = CASES[5], SC = CASES[7];

  it('Sound Control: a note the old grid did not show comes back, unless the user had cleared the cell', () => {
    const s = load(SC);
    const hidden: TrackerCell[] = [];
    s.patterns.forEach((p, pi) => p.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      if (cell.note === 0 && s.song.patterns[pi].channels[c].rows[r].note !== 0) hidden.push(cell);
    })));
    expect(hidden.length).toBeGreaterThan(10);
    hidden[0].instrument = 0;
    migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
    expect(hidden[0].note).toBe(0);
    expect(hidden.slice(1).every((c) => c.note !== 0)).toBe(true);
  });

  it('a deleted note stays deleted', () => {
    for (const test of [DM2, SC]) {
      const s = load(test);
      const { cell } = firstNote(s.patterns);
      cell.note = 0;
      migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
      expect(cell.note).toBe(0);
    }
  });

  it('Delta Music 2: a saved speed command moves to the ticks a row lasts, once, and an edited one stays an edit', () => {
    const s = load(CASES[6]);
    const speeds = s.patterns.flatMap((p) => p.channels.flatMap((ch) => ch.rows.filter((c) => c.effTyp === 0x0f)));
    expect(speeds.length).toBeGreaterThan(10);
    for (const c of speeds) c.eff--; // the old code showed the file's speed
    const baseline = baselineOf(s.patterns);
    speeds[0].eff = 9;
    s.song.patterns.flatMap((p) => p.channels.flatMap((ch) => ch.rows.filter((c) => c.effTyp === 0x0f)))[0].eff = 10;
    for (let run = 0; run < 2; run++) {
      migrateModuleNoteNames(s.patterns, s.instruments, s.engine, baseline);
      expect(s.patterns).toEqual(s.song.patterns);
    }
    expect(baselineOf(s.patterns).flat().filter((h, i) => h !== baseline.flat()[i])).toHaveLength(1);
  });

  it('Delta Music 2: a grid of period names, and instruments saved without a wave length', () => {
    const s = load(['delta-music-2/asperity megademo 3.dm2', (byte) => dm2ByteToNote(byte), DM2[2]]);
    expect(s.patterns).not.toEqual(s.song.patterns);
    for (const i of s.instruments) delete i.deltaMusic2?.waveLength;
    migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
    expect(s.patterns).toEqual(s.song.patterns);
    expect(s.instruments.map((i) => i.deltaMusic2?.waveLength)).toEqual(s.song.instruments.map((i) => i.deltaMusic2?.waveLength));
  });

  it('Delta Music 2: synth instruments saved without a table delay get the one of the file, an edited one stays', () => {
    const s = load(['delta-music-2/asperity megademo 3.dm2', (byte) => dm2ByteToNote(byte), DM2[2]]);
    const delays = s.song.instruments.map((i) => i.deltaMusic2?.tableDelay);
    expect(delays.slice(0, 5)).toContain(6);
    s.instruments.forEach((i) => { delete i.deltaMusic2?.tableDelay; });
    const edited = delays.findIndex((d) => d === 1);
    s.instruments[edited].deltaMusic2!.tableDelay = 9;
    migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
    expect(s.instruments.map((i) => i.deltaMusic2?.tableDelay)).toEqual(delays.map((d, n) => (n === edited ? 9 : d)));
  });

  it('Delta Music 2: synth instruments saved without the waves of their sound table get those of the file', () => {
    const s = load(['delta-music-2/asperity megademo 3.dm2', (byte) => dm2ByteToNote(byte), DM2[2]]);
    const waves = s.song.instruments.map((i) => i.deltaMusic2?.waves);
    expect(Math.max(...waves.map((w) => Object.keys(w ?? {}).length))).toBeGreaterThan(1);
    s.instruments.forEach((i) => { delete i.deltaMusic2?.waves; });
    migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
    expect(s.instruments.map((i) => i.deltaMusic2?.waves)).toEqual(waves);
  });

  it('Delta Music 1: instruments saved without a wave length get it, with the tuning of their sampler copy', () => {
    const s = load(CASES.find(([file]) => file.endsWith('crusaders1.dm'))!);
    for (const i of s.instruments) { delete i.deltaMusic1?.waveLength; if (i.deltaMusic1 && i.metadata?.modPlayback) i.metadata.modPlayback.relativeNote = 0; }
    migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
    const kept = (all: typeof s.instruments) => all.map((i) => [i.deltaMusic1?.waveLength || 0, i.deltaMusic1?.waveLength ? i.metadata?.modPlayback?.relativeNote : 0]);
    expect(kept(s.instruments)).toEqual(kept(s.song.instruments));
    expect(kept(s.instruments)).toContainEqual([32, -24]);
  });

  it('Delta Music 2 waveforms get the rate of a fresh load', () => {
    const s = load(DM2);
    const synths = s.instruments.filter((i) => i.synthType === 'DeltaMusic2Synth' && i.sample);
    expect(synths.length).toBeGreaterThan(0);
    for (const i of synths) i.sample!.sampleRate = 2072;
    migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
    expect(s.instruments.map((i) => i.sample?.sampleRate)).toEqual(s.song.instruments.map((i) => i.sample?.sampleRate));
  });
});

describe('the migrated grid still writes the module bytes that play', () => {
  it('TCB: every note byte of the file', () => {
    const s = load(CASES[2]);
    migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
    const layout = s.song.uadePatternLayout as UADEPatternLayout;
    const file = new Uint8Array(s.engine.uadeEditableFileData as ArrayBuffer);
    let notes = 0;
    s.patterns.forEach((p, pi) => p.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const off = getCellFileOffset(layout, pi, r, c);
      if (off < 0 || !cell.note) return;
      expect(layout.encodeCell(cell, file.subarray(off, off + layout.bytesPerCell))[0]).toBe(file[off]);
      notes++;
    })));
    expect(notes).toBeGreaterThan(50);
  });

  it('PTM and Face The Music and DBM: the packed patterns equal those of a fresh load', () => {
    for (const i of [0, 1, 4]) {
      const s = load(CASES[i]);
      migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
      const encode = s.song.uadeVariableLayout!.encoder.encodePattern;
      s.patterns.forEach((p, pi) => p.channels.forEach((ch, c) =>
        expect(encode(ch.rows, c)).toEqual(encode(s.song.patterns[pi].channels[c].rows, c))));
    }
  });
});

it('Voodoo Supreme: only the notes of wave voices move, a voice that plays a sample keeps its names', () => {
  const s = load(['voodoo-supreme/silkworm.vss', 0, (b) => parseVoodooSupremeSynthesizerFile(b, 'x.vss')]);
  let waves = 0, samples = 0;
  for (const n of s.song.uadeVariableLayout!.noteBytes!) {
    if (n.cut) continue;
    if (!n.transpose) { samples++; continue; }
    waves++;
    const cell = s.patterns[n.pattern].channels[n.channel].rows[n.row];
    const old = pitchToNoteValue(noteValueToPitch(n.note)! - n.transpose);
    if (n.col) cell.extraNotes![n.col - 1].note = old; else cell.note = old;
  }
  expect(Math.min(waves, samples)).toBeGreaterThan(100);
  expect(s.patterns).not.toEqual(s.song.patterns);
  for (let run = 0; run < 2; run++) {
    migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
    expect(s.patterns).toEqual(s.song.patterns);
  }
});

it.each([
  ['syntracker/autumn melodies.synmod', (b: ArrayBuffer, waves: boolean) => parseSynTrackerFile(b, 'x.synmod', waves)],
  ['maniacs-of-noise/gyroscope.mon', (b: ArrayBuffer, waves: boolean) => parseManiacsOfNoiseFile(b, 'x.mon', undefined, waves)],
  ['pumatracker/st-castle.puma', (b: ArrayBuffer, waves: boolean) => readPumaTracker(b, 'x.puma', waves)],
  ['pumatracker/liquid kids - lv1a.puma', (b: ArrayBuffer, waves: boolean) => readPumaTracker(b, 'x.puma', waves)],
  ['fred-gray/eco.gray', async (b: ArrayBuffer, waves: boolean) => (await parseFredGrayFile(b, 'x.gray', waves))!],
  ['fred-gray/victoryroad.gray', async (b: ArrayBuffer, waves: boolean) => (await parseFredGrayFile(b, 'x.gray', waves))!],
] as const)('%s: a song saved under the names of the periods opens as a fresh load does, and an edited note moves along', async (file, parse) => {
  const f = readFileSync(`public/data/songs/${file}`);
  const bytes = () => new Uint8Array(f).slice().buffer;
  const [song, old] = [await parse(bytes(), true), await parse(bytes(), false)];
  const patterns = structuredClone(old.patterns), instruments = structuredClone(old.instruments), baseline = baselineOf(patterns);
  expect(patterns).not.toEqual(song.patterns);
  // An edit of the owner, a semitone up on the first note of a wave.
  const want = structuredClone(song.patterns);
  let edited = '';
  patterns.forEach((p, pi) => p.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
    const now = want[pi].channels[c].rows[r];
    if (edited || cell.note === now.note || cell.note < 1 || cell.instrument < 1) return;
    cell.note++; now.note++; edited = `${pi} ${p.channels.slice(0, c).reduce((n, x) => n + x.rows.length, 0) + r}`;
  })));
  expect(edited).not.toBe('');
  // The edited cell keeps its old hash, so it still counts as an edit.
  const others = (b: number[][]) => b.map((hashes, pi) => hashes.map((h, i) => (`${pi} ${i}` === edited ? 0 : h)));
  for (let run = 0; run < 2; run++) {
    migrateModuleNoteNames(patterns, instruments, song as ModuleNoteBytes, baseline);
    await migrateFredGrayNoteNames(patterns, instruments, song as ModuleNoteBytes, baseline);
    expect(patterns.map((p) => p.channels)).toEqual(want.map((p) => p.channels));
    expect(others(baseline)).toEqual(others(baselineOf(song.patterns)));
    expect(instruments.map((i) => i.metadata?.modPlayback)).toEqual(song.instruments.map((i) => i.metadata?.modPlayback));
  }
});

/** DBM is the one format of the four that plays from the grid, so its saved songs do change: this is by how much. */
it('DBM: the old samplers played far above the sample rate, the migrated ones play what OpenMPT plays', () => {
  const s = load(CASES[0]);
  // Old names above B-5 (72) had no period at all; this takes one the period table still held.
  const cell = s.patterns.flatMap((p) => p.channels.flatMap((ch) => ch.rows)).find((c) => c.note > 0 && c.note <= 72 && c.instrument > 0)!;
  const inst = s.instruments.find((i) => i.id === cell.instrument)!;
  const before = samplePlaybackRate(inst, cell.note, undefined, 'MOD');
  const openMptRate = 2 ** ((cell.note - 61) / 12); // OpenMPT's note number: 61 = the sample at its own rate
  migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
  const after = samplePlaybackRate(inst, cell.note, undefined, 'DBM');
  console.log(`[dbm] note ${cell.note}: before ${before.toFixed(3)}, after ${after.toFixed(3)}, OpenMPT ${openMptRate.toFixed(3)}`);
  expect(after).toBeCloseTo(openMptRate, 6);
  expect(before / after).toBeGreaterThan(2);
});
