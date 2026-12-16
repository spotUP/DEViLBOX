/**
 * MaxTraxParser.ts — MaxTrax (MXTX) native import.
 *
 * MaxTrax is a MIDI-like event format (see maxtrax/maxtraxFormat.ts for the lossless codec).
 * UADE cannot play it (ret=-1).  Audio is handled by the MaxTraxEngine WASM replayer, which
 * is activated whenever maxTraxFileData is present (NativeEngineRouting entry, formats:null).
 * The parser decodes scores into a tracker-pattern view using the lossless bijection
 * (deriveGrid), so note durations and polyphony are preserved on display.
 * maxTraxFileData is deliberately NOT uadeEditableFileData — that field routes to UADE.
 *
 * Score events (6-byte CookedEvent): command 0x00-0x7F = MIDI note (data = velocity<<... | chan,
 * startTime/stopTime in ticks); 0x80 tempo, 0xA0 special, 0xB0 CC, 0xC0 prog, 0xE0 bend, 0xFF end.
 * startTime is a DELTA (max.asm:1343-1348); stopTime on a note is a DURATION (max.asm:1390-1391).
 */
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types';
import { parseMaxTrax, isMaxTraxFormat, decodeMaxTraxSamples, type MaxTraxData } from './maxtrax/maxtraxFormat';
import { deriveGrid, typeNoteAt, patchAtEvents, setNotePatch } from '@/lib/maxtrax/maxtraxGrid';
import type { MaxTraxGrid, GridNoteCell } from '@/lib/maxtrax/maxtraxGrid.types';
import { createSamplerInstrument } from './AmigaUtils';
import { songNameFromFilename } from '../songNameFromFilename';

const ROWS_PER_PATTERN = 64;

export { isMaxTraxFormat };

const MAXTRAX_TICKS_PER_ROW = 24;

/** The score the grid shows: the first one with real note events. */
function maxTraxDisplayScoreIndex(data: MaxTraxData): number {
  return Math.max(0, data.scores.findIndex((s) => s.events.some((e) => e.command >= 1 && e.command < 0x80)));
}

/**
 * Instrument ids of the bank: the bank's patches in file order become instruments 1..N (MAXTRAX-NEWSONG: ids were
 * patch + 1, so the blank's patches 6 and 11 listed as instruments 7 and 12). A patch outside the bank shows the
 * first instrument. `toPatch` is the inverse for a bank instrument, null for anything else (the engine instrument, 0).
 */
function maxTraxPatchIds(data: MaxTraxData) {
  const patches = decodeMaxTraxSamples(data).map((s) => s.number);
  return {
    toId: (patch: number) => patches.indexOf(patch) + 1 || 1,
    toPatch: (id: number) => (id >= 1 && id <= patches.length ? patches[id - 1] : null),
  };
}

/**
 * The grid cells a score shows, one per (column, absolute row): the first note-on of a row wins; a note-off
 * shows as key-off (97: TrackerCell 0=empty, 1-96=notes, 97=note off) only on a row no note-on took.
 */
function maxTraxDisplayCells(grid: MaxTraxGrid): { column: number; row: number; note: number; on: GridNoteCell | null }[] {
  const taken = new Map<string, { column: number; row: number; note: number; on: GridNoteCell | null }>();
  for (const c of grid.noteCells) {
    const k = `${c.column}:${c.row}`;
    if (taken.has(k)) continue;
    taken.set(k, { column: c.column, row: c.row, note: c.kind === 'noteOn' ? c.pitch : 97, on: c.kind === 'noteOn' ? c : null });
  }
  return [...taken.values()];
}

/**
 * The grid's note edits put into the score: every displayed cell whose note differs from what `original` (the
 * imported bytes) shows there is typed into `data` (the live model, which may hold MaxTrax view edits) with the
 * same typeNoteAt the MaxTrax view uses: a new pitch on a note-on, a one-row note on an empty cell. A cleared
 * note or a key-off has no single score event to become and is reported, not written.
 */
export function applyMaxTraxGridEdits(data: MaxTraxData, original: MaxTraxData, patterns: TrackerSong['patterns']): { data: MaxTraxData; warnings: string[] } {
  const scoreIndex = maxTraxDisplayScoreIndex(original);
  const originalScore = original.scores[scoreIndex] ?? { events: [] };
  const originalPatches = patchAtEvents(originalScore);
  const { toId, toPatch } = maxTraxPatchIds(original);
  const was = new Map(maxTraxDisplayCells(deriveGrid(originalScore, MAXTRAX_TICKS_PER_ROW)).map((c) =>
    [`${c.column}:${c.row}`, { note: c.note, instrument: c.on ? toId(originalPatches[c.on.eventIndex]) : 0 }]));
  const warnings: string[] = [];
  let score = data.scores[scoreIndex];
  if (!score) return { data, warnings };
  patterns.forEach((pat, p) => pat.channels.forEach((chn, column) => chn.rows.forEach((cell, r) => {
    const row = p * ROWS_PER_PATTERN + r;
    const note = cell?.note ?? 0;
    const instrument = cell?.instrument ?? 0;
    const prev = was.get(`${column}:${row}`);
    const noteEdited = note !== (prev?.note ?? 0);
    if (!noteEdited && (instrument === 0 || instrument === (prev?.instrument ?? 0))) return;
    if (noteEdited) {
      const next = note >= 1 && note <= 96 ? typeNoteAt(score!, deriveGrid(score!, MAXTRAX_TICKS_PER_ROW), column, row, note) : null;
      if (!next) { warnings.push(`MaxTrax: the edit at pattern ${p}, voice ${column + 1}, row ${r} has no score event to become and was not exported`); return; }
      score = next;
    }
    // The cell's instrument is the patch its note plays: a bank instrument becomes a program change (patch = id - 1).
    const patch = toPatch(instrument);
    const on = patch === null ? undefined : deriveGrid(score!, MAXTRAX_TICKS_PER_ROW).noteCells.find((c) => c.kind === 'noteOn' && c.column === column && c.row === row);
    if (on) score = setNotePatch(score!, on.eventIndex, patch!);
  })));
  if (score === data.scores[scoreIndex]) return { data, warnings };
  return { data: { ...data, scores: data.scores.map((s, i) => (i === scoreIndex ? score! : s)) }, warnings };
}

function emptyCell() {
  return { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
}

export function parseMaxTraxFile(buffer: ArrayBuffer, filename: string): TrackerSong {
  const bytes = new Uint8Array(buffer);
  if (!isMaxTraxFormat(bytes)) throw new Error('Not a MaxTrax (MXTX) file');
  const data = parseMaxTrax(bytes);

  const baseName = songNameFromFilename(filename);

  const scoreIndex = maxTraxDisplayScoreIndex(data);
  const score = data.scores[scoreIndex] ?? { events: [] };

  // Derive the display grid from the lossless bijection. startTime values are DELTAS;
  // deriveGrid accumulates them into absolute ticks and assigns voice columns for polyphony.
  const grid = deriveGrid(score, MAXTRAX_TICKS_PER_ROW);
  const numChannels = Math.max(1, grid.columns.length);
  const numPatterns = Math.max(1, Math.ceil(grid.rowCount / ROWS_PER_PATTERN));

  // Build empty patterns.
  const patterns = Array.from({ length: numPatterns }, (_, p) => ({
    id: `pattern-${p}`,
    name: `Score part ${p}`,
    length: ROWS_PER_PATTERN,
    channels: Array.from({ length: numChannels }, (_, ch) => ({
      id: `channel-${ch}`,
      name: `Voice ${ch + 1}`,
      muted: false, solo: false, collapsed: false,
      volume: 100, pan: ch % 2 === 0 ? -50 : 50,
      instrumentId: null, color: null,
      rows: Array.from({ length: ROWS_PER_PATTERN }, emptyCell),
    })),
    // MOD (Amiga period) note math — without this, playback falls back to 'XM'
    // which treats note > 96 as key-off and silences most MaxTrax MIDI notes.
    importMetadata: {
      sourceFormat: 'MOD' as const, sourceFile: filename,
      importedAt: new Date().toISOString(),
      originalChannelCount: numChannels, originalPatternCount: numPatterns,
      originalInstrumentCount: 0,
    },
  }));

  // Real instruments from the sample bank. Each MaxTrax sample becomes a Sampler
  // with its first-octave PCM. Built BEFORE placing notes so cells map to valid IDs.
  const samples = decodeMaxTraxSamples(data);
  const instruments: InstrumentConfig[] = [];
  for (const [i, smp] of samples.entries()) {
    const id = i + 1; // maxTraxPatchIds: bank order, not patch number
    const loopStart = smp.attackLen;
    const loopEnd = smp.sustainLen > 0 ? smp.attackLen + smp.sustainLen : 0;
    instruments.push(createSamplerInstrument(
      id, '', smp.pcm,
      Math.min(64, Math.max(1, smp.volume >> 2)), // MaxTrax vol 0-256ish → 0-64
      8287, // nominal Amiga C-3 rate; MaxTrax repitches per note
      loopStart, loopEnd,
    ));
  }
  // Fallback so the bank is never empty.
  if (instruments.length === 0) {
    instruments.push({ id: 1, name: '', type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 0, pan: 0 } as InstrumentConfig);
  }

  // MaxTraxSynth control instrument — gives NativeEngineRouting a handle to wire the WASM engine. It takes the highest
  // free id in the store's 1-128 range: the store renumbers anything above 128 to the lowest free id, which is patch
  // 0's id (1), so a note typed with it came back as another instrument.
  let engineId = 128;
  while (instruments.some((i) => i.id === engineId)) engineId--;
  instruments.push({ id: engineId, name: 'MaxTrax Engine', type: 'synth' as const, synthType: 'MaxTraxSynth' as const, effects: [], volume: 0, pan: 0 } as InstrumentConfig);
  const patchToId = maxTraxPatchIds(data).toId;
  const patchAtEvent = patchAtEvents(score);

  for (const c of maxTraxDisplayCells(grid)) {
    const cell = patterns[Math.floor(c.row / ROWS_PER_PATTERN)]?.channels[c.column]?.rows[c.row % ROWS_PER_PATTERN];
    if (!cell) continue;
    cell.note = c.note;
    if (c.on) {
      cell.instrument = patchToId(patchAtEvent[c.on.eventIndex]);
      cell.volume = c.on.velocity;
    }
  }

  const song = {
    name: `${baseName} [MaxTrax]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: Array.from({ length: numPatterns }, (_, i) => i),
    songLength: numPatterns,
    restartPosition: 0,
    numChannels,
    // 192 ticks per beat (max.asm SetTempo: TickUnit = tempo * 192 / (60 * vblank rate)), so a 24-tick row lasts
    // 7500 / tempo ms = 3 tracker ticks at BPM = tempo.
    initialSpeed: MAXTRAX_TICKS_PER_ROW / 8,
    initialBPM: data.tempo || 125,
    linearPeriods: false,
    // Raw bytes for lossless export (dispatched on MXTX magic in nativeExportRouter)
    // and for the WASM replayer (MaxTraxEngine) which drives all audio.
    // Deliberately NOT uadeEditableFileData: MaxTraxEngine is the playback authority
    // here, so the raw bytes must not be claimed by the UADE path.
    maxTraxFileData: buffer.slice(0) as ArrayBuffer,
    maxTraxFileName: filename,
  } as TrackerSong;

  // Attach the parsed MaxTraxData so applyEditorMode can persist it as the edit authority.
  (song as unknown as { maxTraxData: typeof data }).maxTraxData = data;

  return song;
}
