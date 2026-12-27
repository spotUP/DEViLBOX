/**
 * DigiBooster Pro, PTM, TCB Tracker and Face The Music grids saved before 2026-12-23 name every note 12
 * (DBM, PTM) or 36 (TCB, FTM) semitones above the note the module plays; Delta Music 2 grids show the file's
 * period index (24 above the period's name), then the period's name where a short wave sounds up to 48 higher, and Sound Control 3.x grids a guess that also dropped two notes of every octave;
 * Delta Music 1 grids name the period of its 32-byte waves too, 24 below the pitch heard, and every note under C-0 as C-0;
 * Sonix SNX and TINY grids and MaxTrax grids show the file's note number (11 above the pitch); GlueMon grids name the period, 24 below
 * the pitch its 32-byte waves sound; MCMD grids did the same for its 16- and 32-byte waves, and
 * Voodoo Supreme grids for its 32-byte synthesis voices, and Custom Made, AProSys, SynTracker, PumaTracker and Maniacs of Noise grids for their 8- to 64-byte waves. A saved song keeps its module
 * bytes, so the old grid is told from a new one by comparing it with today's decode of those bytes: that
 * makes the step idempotent, and a grid that fits neither is left alone.
 */
import { isDigiBoosterProFormat, parseDigiBoosterProFile } from '@/lib/import/formats/DigiBoosterProParser';
import { isPTMFormat, decodePTM } from '@/lib/import/formats/PTMParser';
import { isTCBTrackerFormat, decodeTCBTracker } from '@/lib/import/formats/TCBTrackerParser';
import { isFaceTheMusicFormat, parseFaceTheMusicFile } from '@/lib/import/formats/FaceTheMusicParser';
import { parseDeltaMusic2File } from '@/lib/import/formats/DeltaMusic2Parser';
import { readDeltaMusic1 } from '@/lib/import/formats/DeltaMusic1Parser';
import { DM1_PERIODS, dm1IndexToNote, dm1WaveShift, noteToDM1Index } from '@/lib/import/formats/DeltaMusic1Notes';
import { parseSoundControlFile } from '@/lib/import/formats/SoundControlParser';
import { isGlueMonFormat, parseGlueMonFile } from '@/lib/import/formats/GlueMonParser';
import { isMcmdFormat, parseMcmdFile } from '@/lib/import/formats/MCMDParser';
import { isAProSysModule, parseAProSysFile } from '@/lib/import/formats/AProSysParser';
import { readPumaTracker } from '@/lib/import/formats/PumaTrackerParser';
import { pumaGridToNote, pumaNoteToGrid } from '@/lib/import/formats/pumaTrackerTrack';
import { isSynTrackerFormat, parseSynTrackerFile } from '@/lib/import/formats/SynTrackerParser';
import { parseManiacsOfNoiseFile } from '@/lib/import/formats/ManiacsOfNoiseParser';
import { detectManiacsOfNoise } from '@/lib/import/formats/maniacsOfNoiseGrid';
import { isCustomMadeFormat, readCustomMade } from '@/lib/import/formats/CustomMadeParser';
import { parseVoodooSupremeSynthesizerFile } from '@/lib/import/formats/VoodooSupremeSynthesizerParser';
import { decodeSonixStreams } from '@/lib/import/formats/SonixMusicDriverParser';
import { parseMaxTraxFile } from '@/lib/import/formats/MaxTraxParser';
import { dm2ByteToNote, dm2WaveShift, noteToDm2Byte } from '@/engine/uade/encoders/DeltaMusic2Encoder';
import { encodeSoundControl3xCell, sc3xNoteToXm } from '@/engine/uade/encoders/SoundControlEncoder';
import { GLUE_NOTE_SHIFT } from '@/engine/uade/encoders/GlueMonEncoder';
import { gridToSonixNumber, sonixNumberToGrid } from '@/engine/uade/encoders/SonixMusicDriverEncoder';
import { getCellFileOffset, playedNoteOf, storedNoteFields, type UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { hashCell } from '@/lib/song/gridBaseline';
import { UADE_SYNTHS } from '@/lib/import/parsers/withNuade';
import { periodToNote } from '@/lib/amiga/periodNotes';
import { isPitchedNote, noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import type { FileSubsongs } from '@/lib/import/fileSubsongs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types/instrument';
import type { Pattern, TrackerCell } from '@/types/tracker';

type Bytes = ArrayBuffer | Uint8Array | null | undefined;
export interface ModuleNoteBytes {
  digiBoosterProFileData?: Bytes;
  libopenmptFileData?: Bytes;
  uadeEditableFileData?: Bytes;
  faceTheMusicFileData?: Bytes;
  deltaMusic1FileData?: Bytes;
  deltaMusic2FileData?: Bytes;
  soundControlFileData?: Bytes;
  sonixFileData?: Bytes;
  sonixSidecarFiles?: Array<{ path: string; data: ArrayBuffer }> | null;
  maxTraxFileData?: Bytes;
  pumaTrackerFileData?: Bytes;
  /** A song nuade plays holds its module here and in none of the fields above (playOnNuade). */
  nuadeFileData?: Bytes;
  nuadePlayerId?: string | null;
  /** The tune the saved grid shows. */
  fileSubsongs?: FileSubsongs | null;
}

interface SavedModule {
  /** Today's decode of the saved module. */
  song: TrackerSong;
  /** The name the old code gave the module's note in this cell; 0 where it showed none. */
  oldNote: (pattern: number, channel: number, row: number) => number;
  /** Today's name of a note the user typed under an old name in this cell. */
  move: (oldNote: number, cell: { instrument?: number }, pattern: number, channel: number, row: number) => number;
  /** DBM / PTM: the samplers were built for ProTracker names and Amiga periods. */
  oldSamplers?: boolean;
  /** The old grid used the octave below C-0 (negative note values). */
  lowOctave?: boolean;
  /** The saved samplers hold the pitch that fitted the old names: they take the one of today's import. */
  retune?: boolean;
}

const noteAt = (song: TrackerSong, p: number, c: number, r: number): number => song.patterns[p]?.channels[c]?.rows[r]?.note ?? 0;

/** The old names were all `shift` semitones too high (negative: too low). */
function shifted(song: TrackerSong, shift: number): SavedModule {
  return {
    song,
    oldNote: (p, c, r) => {
      const pitch = noteValueToPitch(noteAt(song, p, c, r));
      if (pitch === null) return 0;
      return pitch + shift > 0 ? pitch + shift : pitchToNoteValue(pitch + shift);
    },
    move: (n) => pitchToNoteValue((n < 0 ? noteValueToPitch(n) ?? n : n) - shift),
    oldSamplers: shift === 12,
    lowOctave: shift < 0,
  };
}

/** The old names were a function of the module's note byte. */
function byByte(song: TrackerSong, bytes: Uint8Array, name: (byte: number) => number, move: (oldNote: number) => number): SavedModule {
  const layout = song.uadePatternLayout as UADEPatternLayout;
  return {
    song,
    oldNote: (p, c, r) => {
      const at = getCellFileOffset(layout, p, r, c);
      return at < 0 ? 0 : name(bytes[at]);
    },
    move,
  };
}

/** MCMD before 2026-12-23: the note byte's period named every note. Today's name depends on the sound the cell plays. */
function savedMcmd(bytes: Uint8Array): SavedModule {
  const parse = (b: Uint8Array) => parseMcmdFile(b.slice().buffer as ArrayBuffer, 'saved.mcmd');
  const song = parse(bytes);
  const oldName = (byte: number) => { const index = byte & 0x7f; return index > 1 && index < 96 ? index + 1 : 0; };
  return {
    ...byByte(song, bytes, oldName, (n) => n),
    // The old code stored a typed note as the byte below its name: today's import names that byte.
    move: (n, cell, p, c, r) => {
      const at = getCellFileOffset(song.uadePatternLayout as UADEPatternLayout, p, r, c);
      if (at < 0 || n < 1 || n > 96) return n;
      const edited = bytes.slice();
      edited[at] = (edited[at] & 0x80) | (n - 1);
      edited[at + 1] = (edited[at + 1] & 0xc0) | ((Math.max(1, cell.instrument ?? 1) - 1) & 0x3f);
      return noteAt(parse(edited), p, c, r) || n;
    },
    retune: true,
  };
}

/** Custom Made: the old grid named the period of a wave, today's names what is heard (relativeNote of its sampler). */
function savedCustomMade(bytes: Uint8Array): SavedModule | null {
  // shortcut: compares with the first tune; a song saved on another tune fits neither grid and is left alone.
  const song = readCustomMade(bytes.slice().buffer, 'saved.cm', 0);
  if (song.gridUnmatchedReason) return null;
  const shiftOf = new Map(song.instruments.map((i) => [i.id, -(i.metadata?.modPlayback?.relativeNote ?? 0)]));
  const by = (note: number, semitones: number) => {
    const pitch = noteValueToPitch(note);
    return pitch === null ? note : pitchToNoteValue(pitch + semitones);
  };
  const shiftAt = (p: number, c: number, r: number) => shiftOf.get(song.patterns[p]?.channels[c]?.rows[r]?.instrument ?? 0) ?? 0;
  return {
    song,
    oldNote: (p, c, r) => by(noteAt(song, p, c, r), -shiftAt(p, c, r)),
    move: (note, cell, p, c, r) => by(note, noteAt(song, p, c, r) ? shiftAt(p, c, r) : shiftOf.get(cell.instrument ?? 0) ?? 0),
    lowOctave: true,
    retune: true,
  };
}
/** AProSys and SynTracker: the old grid named the period of a wave, which `parse(false)` still does. */
function savedPeriodNames(parse: (waveNames: boolean) => TrackerSong): SavedModule {
  return periodNames(parse(true), parse(false));
}
function periodNames(song: TrackerSong, old: TrackerSong): SavedModule {
  const [layout, oldLayout] = [song, old].map((s) => s.uadePatternLayout as UADEPatternLayout);
  return {
    song,
    oldNote: (p, c, r) => noteAt(old, p, c, r),
    move: (note, cell, p, c, r) => {
      const stored = storedNoteFields(oldLayout, p, r, c, note, cell.instrument || undefined);
      return (stored && playedNoteOf(layout, p, r, c, stored, cell.instrument || undefined)) ?? note;
    },
    retune: true,
    lowOctave: true,
  };
}
/** PumaTracker before 2026-12-24: the period's name for waves too. */
function savedPuma(bytes: Uint8Array): SavedModule {
  const [song, old] = [true, false].map((waveNames) => readPumaTracker(bytes.slice().buffer, 'saved.puma', waveNames));
  return {
    song,
    oldNote: (p, c, r) => noteAt(old, p, c, r),
    move: (note, cell, p, c, r) => pumaNoteToGrid(pumaGridToNote(note) ?? 0, song.uadeVariableLayout?.waveShift?.(p, r, c, cell.instrument ?? 0)) || note,
    retune: true,
    lowOctave: true,
  };
}

/** Voodoo Supreme before 2026-12-23, Maniacs of Noise before 2026-12-24: the period's name, without the wave the voice loops (`transpose` of the note's record). */
function savedNoteBytes(song: TrackerSong): SavedModule | null {
  if (song.gridUnmatchedReason) return null;
  const shiftName = (note: number, by: number) => {
    const pitch = isPitchedNote(note) ? noteValueToPitch(note) : null;
    return pitch === null ? note : pitchToNoteValue(pitch + by);
  };
  const at = new Map<string, { note: number; transpose: number }>();
  for (const n of song.uadeVariableLayout?.noteBytes ?? []) if (!n.col) at.set(`${n.pattern}:${n.channel}:${n.row}`, { note: n.note, transpose: n.transpose ?? 0 });
  const waves = new Map(song.instruments.map((i) => [i.id, -(i.metadata?.modPlayback?.relativeNote ?? 0)]));
  return {
    song,
    oldNote: (p, c, r) => { const n = at.get(`${p}:${c}:${r}`); return n ? shiftName(n.note, -n.transpose) : noteAt(song, p, c, r); },
    // shortcut: a second note column takes the first column's voice sound; split it when a row holds a wave and a sample.
    move: (note, cell, p, c, r) => shiftName(note, at.get(`${p}:${c}:${r}`)?.transpose ?? waves.get(cell.instrument ?? 0) ?? 0),
    lowOctave: true,
    retune: true,
  };
}

/** Delta Music 2: the grid showed the file's period index, then the name of its period; today's names are the pitch heard. */
function savedDm2(bytes: Uint8Array, patterns: Pattern[]): SavedModule | null {
  const song = parseDeltaMusic2File(bytes, 'saved.dm2');
  if (!song) return null;
  const waves = new Map(song.instruments.map((i) => [i.id, dm2WaveShift(i.deltaMusic2)]));
  const saved = (name: (byte: number) => number, toByte: (note: number) => number, lowOctave: boolean): SavedModule => ({
    ...byByte(song, bytes, name, (n) => n),
    move: (n, cell) => dm2ByteToNote(toByte(n), waves.get(cell.instrument || 1)) || n,
    lowOctave,
  });
  const fits = (s: SavedModule) => patterns.reduce((sum, p, pi) => sum + p.channels.reduce((n, ch, c) => n + ch.rows.filter((cell, r) =>
    cell.note !== 0 && cell.note === s.oldNote(pi, c, r) && cell.note !== noteAt(song, pi, c, r)).length, 0), 0);
  const index = saved((b) => Math.min(96, b), (n) => n, false);
  const period = saved((b) => dm2ByteToNote(b), (n) => noteToDm2Byte(n), true);
  return fits(index) > fits(period) ? index : period;
}

/** Delta Music 1 before 2026-12-24: the period's name for waves too, and C-0 for every period under it. */
function savedDm1(bytes: Uint8Array): SavedModule {
  const song = readDeltaMusic1(bytes.slice().buffer as ArrayBuffer, 'saved.dm');
  const layout = song.uadePatternLayout as UADEPatternLayout;
  const waves = new Map(song.instruments.map((i) => [i.id, dm1WaveShift(i.deltaMusic1)]));
  return {
    song,
    oldNote: (p, c, r) => {
      const at = getCellFileOffset(layout, p, r, c);
      return at < 0 ? 0 : periodToNote(DM1_PERIODS[Math.min(bytes[at + 1], DM1_PERIODS.length - 1)]);
    },
    // The old code stored a typed note as the byte of that period: today's name of the byte is what was heard.
    move: (n, cell) => dm1IndexToNote(noteToDM1Index(n), waves.get(cell.instrument || 1)) || n,
  };
}

/** Sound Control 3.x before 2026-12-23: ten slots spread over twelve semitones, slots 10 and 11 shown as no note. */
function oldSc3xName(byte: number): number {
  const octave = byte >> 4, slot = byte & 0x0f;
  if (octave === 0 || octave > 8 || slot > 9) return 0;
  return Math.min(96, (octave - 1) * 12 + Math.round((slot / 10) * 12) + 13);
}
/** The byte that code wrote for a typed note: the sound the user heard. 0 under its range. */
function oldSc3xByte(note: number): number {
  const raw = note - 13;
  return raw < 0 ? 0 : ((Math.floor(raw / 12) + 1) << 4) | Math.round(((raw % 12) * 10) / 12);
}

/** nuade players whose format has a module field of its own; every other one kept its module in uadeEditableFileData. */
const NUADE_MODULE_FIELD: Record<string, keyof ModuleNoteBytes> = {
  pumatracker: 'pumaTrackerFileData', deltamusic1: 'deltaMusic1FileData', deltamusic2: 'deltaMusic2FileData',
  soundcontrol: 'soundControlFileData', sonix: 'sonixFileData',
};

/** The song's engine fields with a module that nuade plays back in its format's own field. */
function withOwnModuleField(engine: ModuleNoteBytes): ModuleNoteBytes {
  if (!engine.nuadeFileData) return engine;
  return { ...engine, [NUADE_MODULE_FIELD[engine.nuadePlayerId ?? ''] ?? 'uadeEditableFileData']: engine.nuadeFileData };
}

/** The saved module and its old names; null for every other song. */
function decodeSaved(engine: ModuleNoteBytes, patterns: Pattern[]): SavedModule | null {
  try {
    if (engine.pumaTrackerFileData) return savedPuma(new Uint8Array(engine.pumaTrackerFileData).slice());
    if (engine.deltaMusic1FileData) return savedDm1(new Uint8Array(engine.deltaMusic1FileData).slice());
    if (engine.deltaMusic2FileData) {
      return savedDm2(new Uint8Array(engine.deltaMusic2FileData).slice(), patterns);
    }
    if (engine.soundControlFileData) {
      const bytes = new Uint8Array(engine.soundControlFileData).slice();
      const song = parseSoundControlFile(bytes, 'saved.sc');
      // 4.0 and later always had the right names.
      if (!song || (song.uadePatternLayout as UADEPatternLayout).encodeCell !== encodeSoundControl3xCell) return null;
      return byByte(song, bytes, oldSc3xName, (n) => sc3xNoteToXm(oldSc3xByte(n)));
    }
    if (engine.sonixFileData) {
      // The instrument files decide which slots are samplers, so without them every sampler would count as swapped.
      const files = new Map(engine.sonixSidecarFiles?.map((f) => [f.path, f.data]));
      const song = decodeSonixStreams(new Uint8Array(engine.sonixFileData).slice(), 'saved.snx', files);
      // SMUS always had the right names.
      return song && {
        song,
        oldNote: (p, c, r) => Math.min(96, gridToSonixNumber(noteAt(song, p, c, r))),
        move: sonixNumberToGrid,
      };
    }
    if (engine.maxTraxFileData) {
      const song = parseMaxTraxFile(new Uint8Array(engine.maxTraxFileData).slice().buffer, 'saved.mxtx');
      // Numbers above B-7 are named B-7, for the file's notes and for typed ones.
      return { ...shifted(song, 11), move: sonixNumberToGrid, retune: true };
    }
  } catch (e) {
    console.warn('[migration] saved module not readable, note names kept as saved', e);
    return null;
  }
  for (const data of [engine.digiBoosterProFileData, engine.faceTheMusicFileData, engine.libopenmptFileData, engine.uadeEditableFileData]) {
    if (!data) continue;
    const bytes = new Uint8Array(data).slice();
    try {
      if (isDigiBoosterProFormat(bytes)) {
        const song = parseDigiBoosterProFile(bytes, 'saved.dbm');
        return song && shifted(song, 12);
      }
      if (isFaceTheMusicFormat(bytes)) {
        const song = parseFaceTheMusicFile(bytes, 'saved.ftm');
        return song && shifted(song, 36);
      }
      if (isGlueMonFormat(bytes)) return shifted(parseGlueMonFile(bytes.buffer, 'saved.glue'), -GLUE_NOTE_SHIFT);
      if (isMcmdFormat(bytes)) return savedMcmd(bytes);
      if (isAProSysModule(bytes)) return savedPeriodNames((waveNames) => parseAProSysFile(bytes.slice().buffer, 'saved.aps', waveNames));
      if (isSynTrackerFormat(bytes)) return savedPeriodNames((waveNames) => parseSynTrackerFile(bytes.slice().buffer, 'saved.synmod', waveNames));
      if (detectManiacsOfNoise(bytes)) return savedNoteBytes(parseManiacsOfNoiseFile(bytes.slice().buffer, 'saved.mon', engine.fileSubsongs ?? undefined));
      if (isCustomMadeFormat(bytes.buffer)) return savedCustomMade(bytes);
      const voodoo = savedNoteBytes(parseVoodooSupremeSynthesizerFile(bytes.slice().buffer as ArrayBuffer, 'saved.vss'));
      if (voodoo) return voodoo;
      if (isPTMFormat(bytes.buffer)) return shifted(decodePTM(bytes.buffer, 'saved.ptm'), 12);
      if (isTCBTrackerFormat(bytes.buffer)) return shifted(decodeTCBTracker(bytes.buffer, 'saved.tcb'), 36);
    } catch (e) {
      console.warn('[migration] saved module not readable, note names kept as saved', e);
      return null;
    }
  }
  return null;
}

/**
 * Delta Music 2 grids saved before 2026-12-23 show the file's speed; a row lasts one tick more, which the grid shows now.
 * Told apart as the notes are: by the cells whose speed command stands in the module. Without one the grid is left alone.
 */
function migrateDm2Speeds(patterns: Pattern[], song: TrackerSong, baseline?: number[][] | null): void {
  let old = 0, named = 0;
  const speeds: Array<{ cell: TrackerCell; pattern: number; index: number }> = [];
  patterns.forEach((p, pi) => {
    let index = 0;
    p.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const at = index++;
      if (cell.effTyp !== 0x0f || cell.eff === 0) return;
      speeds.push({ cell, pattern: pi, index: at });
      const fresh = song.patterns[pi]?.channels[c]?.rows[r];
      if (fresh?.effTyp !== 0x0f || fresh.eff < 2) return; // file speeds 0 and 1 both showed as 1
      if (cell.eff === fresh.eff - 1) old++;
      else if (cell.eff === fresh.eff) named++;
    }));
  });
  if (old <= named) return;
  for (const { cell, pattern, index } of speeds) {
    const unedited = baseline?.[pattern]?.[index] === hashCell(cell);
    cell.eff = (cell.eff & 0x0f) + 1;
    if (unedited) baseline![pattern][index] = hashCell(cell);
  }
}

/** Mutates its arguments. `baseline` (hashes of the unedited cells) moves along, or every note would count as an edit. */
export function migrateModuleNoteNames(
  patterns: Pattern[], instruments: InstrumentConfig[], engine: ModuleNoteBytes, baseline?: number[][] | null,
): void {
  engine = withOwnModuleField(engine);
  const decoded = decodeSaved(engine, patterns);
  if (decoded) renameNotes(decoded, patterns, instruments, engine, baseline);
}

/** Fred Gray before 2026-12-24: the period's name for waves too. Apart from migrateModuleNoteNames because its decoder loads a wasm module first. */
export async function migrateFredGrayNoteNames(
  patterns: Pattern[], instruments: InstrumentConfig[], engine: ModuleNoteBytes, baseline?: number[][] | null,
): Promise<void> {
  engine = withOwnModuleField(engine);
  if (!engine.uadeEditableFileData) return;
  const bytes = new Uint8Array(engine.uadeEditableFileData).slice();
  const { isFredGrayFormat, parseFredGrayFile } = await import('@/lib/import/formats/FredGrayParser');
  if (!isFredGrayFormat(bytes.buffer)) return;
  try {
    const song = await parseFredGrayFile(bytes.slice().buffer, 'saved.gray');
    const old = await parseFredGrayFile(bytes.slice().buffer, 'saved.gray', false);
    if (song && old) renameNotes(periodNames(song, old), patterns, instruments, engine, baseline);
  } catch (e) {
    console.warn('[migration] saved module not readable, note names kept as saved', e);
  }
}

function renameNotes(
  decoded: SavedModule, patterns: Pattern[], instruments: InstrumentConfig[], engine: ModuleNoteBytes, baseline?: number[][] | null,
): void {
  const { song, oldNote, move } = decoded;
  if (engine.deltaMusic2FileData) {
    migrateDm2Speeds(patterns, song, baseline);
    // Instruments saved before the wave names carry no wave length, which a key needs to match the grid.
    for (const inst of instruments) {
      const fresh = song.instruments.find((i) => i.id === inst.id);
      // Saved before the table delay was read: the file's own.
      if (inst.deltaMusic2 && inst.deltaMusic2.tableDelay === undefined && fresh?.deltaMusic2?.tableDelay !== undefined && !inst.deltaMusic2.isSample) {
        inst.deltaMusic2.tableDelay = fresh.deltaMusic2.tableDelay;
      }
      // Saved with one wave only: the file's own.
      if (inst.deltaMusic2 && !inst.deltaMusic2.waves && fresh?.deltaMusic2?.waves) inst.deltaMusic2.waves = fresh.deltaMusic2.waves;
      if (inst.synthType !== 'DeltaMusic2Synth' || !inst.deltaMusic2 || inst.deltaMusic2.waveLength !== undefined || !fresh?.deltaMusic2?.waveLength) continue;
      inst.deltaMusic2.waveLength = fresh.deltaMusic2.waveLength;
      if (inst.metadata?.modPlayback && fresh.metadata?.modPlayback) inst.metadata.modPlayback = fresh.metadata.modPlayback;
    }
  }

  // Delta Music 1: as above, the wave length of instruments saved before the wave names.
  if (engine.deltaMusic1FileData) for (const inst of instruments) {
    const fresh = song.instruments.find((i) => i.id === inst.id);
    if (inst.synthType !== 'DeltaMusic1Synth' || !inst.deltaMusic1 || inst.deltaMusic1.waveLength !== undefined || !fresh?.deltaMusic1?.waveLength) continue;
    inst.deltaMusic1.waveLength = fresh.deltaMusic1.waveLength;
    if (inst.metadata?.modPlayback && fresh.metadata?.modPlayback) inst.metadata.modPlayback = fresh.metadata.modPlayback;
  }

  let old = 0, named = 0;
  patterns.forEach((p, pi) => p.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
    const was = oldNote(pi, c, r);
    if (was === 0 || was === noteAt(song, pi, c, r)) return; // the same name then and now tells nothing
    if (cell.note === was) old++;
    else if (cell.note === noteAt(song, pi, c, r)) named++;
  })));
  if (old <= named) return;

  // An instrument the user swapped for a synth plays the grid note itself: its notes keep their pitch.
  const fileType = new Map(song.instruments.map((i) => [i.id, i.synthType]));
  // playOnNuade turned the UADE instruments of its songs into samplers: not a swap by the user.
  const byNuade = (i: InstrumentConfig) => !!engine.nuadeFileData && i.synthType === 'Sampler' && UADE_SYNTHS.has(fileType.get(i.id) ?? '');
  const swapped = new Set(instruments.filter((i) => fileType.get(i.id) !== i.synthType && !byNuade(i)).map((i) => i.id));
  // shortcut: a cell without an instrument number takes the channel's last one in pattern order, not play order;
  // walk the song order when a swapped instrument is reported an octave off.
  const last: number[] = [];

  patterns.forEach((p, pi) => {
    let flat = 0;
    p.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const i = flat++;
      if (cell.instrument > 0) last[c] = cell.instrument;
      const unedited = baseline?.[pi]?.[i] === hashCell(cell);
      const kept = cell.note;
      const was = oldNote(pi, c, r);
      const fresh = noteAt(song, pi, c, r);
      if (was !== 0 && kept === was) cell.note = fresh;
      // MaxTrax: a key-off (no instrument) hid the note that starts on its row.
      else if (engine.maxTraxFileData && kept === 97 && !cell.instrument && isPitchedNote(fresh)) {
        const { note, instrument, volume } = song.patterns[pi].channels[c].rows[r];
        Object.assign(cell, { note, instrument, volume });
      }
      // A note the old code did not show. It showed its instrument, so a cell without it was cleared by the user.
      else if (was === 0 && kept === 0) {
        if (isPitchedNote(fresh) && cell.instrument > 0 && cell.instrument === song.patterns[pi].channels[c].rows[r].instrument) cell.note = fresh;
      }
      // 97 was also the old name of a pitched note; the module says which one it is (the branch above).
      else if ((kept > 0 || (kept < 0 && decoded.lowOctave)) && kept !== 97) cell.note = move(kept, cell, pi, c, r);
      for (const col of cell.extraNotes ?? []) {
        if (col.note && col.note !== 97 && !swapped.has(col.instrument || last[c])) col.note = move(col.note, col, pi, c, r);
      }
      if (unedited) baseline![pi][i] = hashCell(cell);
      if (swapped.has(last[c])) cell.note = kept;
    }));
  });

  // DBM and PTM samplers were built for ProTracker names and Amiga periods; the file's own are C-4 at the sample's rate.
  if (decoded.oldSamplers) for (const inst of instruments) {
    const mod = inst.metadata?.modPlayback;
    if (inst.synthType !== 'Sampler' || inst.sample?.baseNote !== 'C3' || !mod?.usePeriodPlayback) continue;
    inst.sample.baseNote = 'C4';
    mod.usePeriodPlayback = false;
  }

  if (decoded.retune) for (const inst of instruments) {
    const fresh = song.instruments.find((i) => i.id === inst.id)?.metadata?.modPlayback;
    if (inst.synthType === 'Sampler' && inst.metadata?.modPlayback && fresh) inst.metadata.modPlayback = fresh;
  }

  // Delta Music 2 waveforms were stored at a rate that fitted the old names.
  if (engine.deltaMusic2FileData) for (const inst of instruments) {
    const fresh = song.instruments.find((i) => i.id === inst.id)?.sample;
    if (fresh && inst.sample?.sampleRate === 2072) inst.sample = fresh;
  }
}
