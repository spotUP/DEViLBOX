/**
 * MOD Export — converts a TrackerSong to ProTracker 31-sample .MOD ("M.K.").
 *
 * Produces a standard 1084-byte-header ProTracker module (20-byte title, 31×30-byte
 * sample headers, 1-byte songlength + 1-byte restart, 128-byte order table, "M.K." magic),
 * followed by 1024-byte patterns (64 rows × 4 channels × 4-byte cells) and concatenated
 * 8-bit signed PCM. It is the exact inverse of MODParser.parseMODFile:
 *   - a cell's own Amiga period while it still names its note (off-table and
 *     finetuned periods survive; an edited note's stale one does not), else the
 *     note's period in ProTracker naming
 *     (src/lib/amiga/periodNotes.ts: note 25 = C-2 = 428) - the naming every MOD path
 *     uses.
 *   - sample slots by instrument id (a song with empty slots keeps its gaps), with
 *     each sample's finetune and default volume.
 *   - an instrument with its own note offset or fixed period (MOD has neither) moves its cells and
 *     puts the rest in its finetune (moduleSlotPitch.ts).
 *   - MOD cell effTyp is the raw 0-F ProTracker effect nibble (MODParser assigns
 *     effTyp = rawEffect directly), so effTyp/eff round-trip verbatim.
 */

import type { TrackerSong } from '@engine/TrackerReplayer';
import type { InstrumentConfig, TrackerCell } from '@/types';
import { PT_FIRST_NOTE, PT_LAST_NOTE, cellPeriod, noteToPeriod } from '@/lib/amiga/periodNotes';
import { withPatternBreaks } from '@/lib/formats/patternBreakLength';
import { droppedRowsWarnings, leftOutInstrumentsWarning } from './moduleSampleInstruments';
import { isWavBuffer, parseWavToAudioBuffer } from '@utils/audio/wavParser';
import { bufferToAmigaPcm8 } from '@lib/audio/amigaPcm8';
import { originalSampleIfUnchanged } from '@lib/import/InstrumentConverter';
import { ownFramesWav } from '@lib/import/formats/AmigaUtils';
import { exportLoopPoints } from './exportLoopPoints';
import { instrumentUse, outsideModWarning, slotPitch } from './moduleSlotPitch';
import { buildPSKcChunk } from '@/lib/amiga/pskcColors';
import { modChannelsForTag, modTagForChannels, SOUNDTRACKER_15, SOUNDTRACKER_15_LENGTH_OFFSET } from '@lib/import/formats/MODParser';

export interface ModExportOptions {
  bakeSynths?: boolean;
  /** 4 (M.K.), 6 (6CHN) or 8 (8CHN) channels; by default a loaded MOD keeps its own width (1 to 32). */
  channelCount?: 4 | 6 | 8;
  /** Title (20 characters); defaults to the song's name. */
  moduleName?: string;
}

export interface ModExportResult {
  blob: Blob;
  filename: string;
  warnings: string[];
}

/**
 * The instrument's sample as 8-bit signed PCM (MOD sample format): the stored 16-bit WAV, or, when an edit
 * left only sample.url (Enhance All Samples: a 48 kHz WAV, audioBuffer cleared), that WAV resampled to
 * sample.sampleRate - the rate the MOD slot plays at, so pitch, length and loop frames stay as they are.
 */
export async function extractPCM8(inst: InstrumentConfig | undefined): Promise<Int8Array> {
  const stored = inst?.sample?.audioBuffer;
  if (stored && stored.byteLength >= 44) {
    const buf = ownFramesWav(stored, inst?.sample?.sampleRate);
    const view = new DataView(buf);
    const dataLen = view.getUint32(40, true);
    const frames = Math.floor(dataLen / 2);
    const out = new Int8Array(frames);
    for (let i = 0; i < frames; i++) out[i] = view.getInt16(44 + i * 2, true) >> 8;
    return out;
  }
  const url = inst?.sample?.url;
  if (!url) return new Int8Array(0);
  const data = await (await fetch(url)).arrayBuffer();
  if (!isWavBuffer(data)) return new Int8Array(0);
  const decoded = parseWavToAudioBuffer(data);
  const length = Math.round(decoded.duration * (inst.sample?.sampleRate || decoded.sampleRate));
  const pcm = bufferToAmigaPcm8(decoded, length);
  return new Int8Array(pcm.buffer, pcm.byteOffset, pcm.length);
}

function writeStr(buf: Uint8Array, off: number, str: string, len: number): void {
  for (let i = 0; i < len; i++) buf[off + i] = i < str.length ? str.charCodeAt(i) & 0xFF : 0;
}
function writeU16BE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = (val >> 8) & 0xFF;
  buf[off + 1] = val & 0xFF;
}

export async function exportSongToMOD(
  song: TrackerSong,
  options?: ModExportOptions,
): Promise<ModExportResult> {
  const warnings: string[] = [];
  const title = options?.moduleName ?? song.name ?? 'untitled';
  const importMetadata = song.patterns[0]?.importMetadata;
  // A module read from a MOD keeps its own width (1CHN ... 32CH); a song from elsewhere gets one every MOD tracker reads.
  const ownWidth = importMetadata?.sourceFormat === 'MOD' && modChannelsForTag(importMetadata.modData?.moduleType ?? '') === song.numChannels;
  const NUM_CHANNELS = options?.channelCount ?? (ownWidth || [6, 8].includes(song.numChannels) ? song.numChannels : 4);
  if (!ownWidth && ![4, 6, 8].includes(NUM_CHANNELS)) throw new Error(`MOD supports 4, 6 or 8 channels (got ${NUM_CHANNELS})`);

  // Automation curves become effect commands (MOD has no automation).
  // A pattern shorter than 64 rows ends on a pattern break (D00) on its last row; MODParser reads it back.
  let patterns = withPatternBreaks(song, warnings).patterns;
  const { useAutomationStore } = await import('@stores/useAutomationStore');
  const { bakeLanesForExport } = await import('./AutomationBaker');
  const baked = bakeLanesForExport(patterns, useAutomationStore.getState().curves, 'MOD');
  patterns = baked.patterns;
  warnings.push(...baked.warnings);
  const ROWS = 64;
  const MAX_SAMPLES = 31;

  // ── Samples: extract 8-bit signed PCM + header fields per instrument slot ────
  interface SampleSlot { name: string; pcm: Int8Array; finetune: number; volume: number; loopStart: number; loopLen: number; }
  const slots: SampleSlot[] = [];
  // Only an instrument with a note offset or fixed period of its own: every other cell keeps the period it has.
  const pitches = new Map(song.instruments
    .filter((i) => i.metadata?.modPlayback?.usePeriodPlayback && (i.metadata.modPlayback.relativeNote || i.metadata.modPlayback.fixedPeriod))
    .map((i) => {
      // Cells here are ProTracker-named, so note 25 is OpenMPT's 61 whatever the song came from.
      const { rateAt61, shift, fixedNote } = slotPitch(i, 'MOD', song.format, 'mod', 0);
      const semitones = 12 * Math.log2(rateAt61 * (i.sample?.sampleRate || 8363) / 8287);
      return [i.id, { shift, fixedNote: fixedNote === undefined ? undefined : 25, finetune: Math.round(semitones * 8) }];
    }));
  const leftOut: InstrumentConfig[] = [];
  for (let i = 0; i < MAX_SAMPLES; i++) {
    // Slot i+1 is the instrument with that id - not the i-th in the list.
    const inst = song.instruments.find((x) => x.id === i + 1);
    // The sample as the import kept it (8-bit, lossless) wins over a decode of the WAV, until it is edited or enhanced.
    const original = originalSampleIfUnchanged(importMetadata?.originalSamples?.[i + 1], inst);
    if (original && original.bitDepth === 8 && original.pcmData.byteLength > 0) {
      const pcm = new Int8Array(original.pcmData);
      const even = (pcm.length & 1) ? (() => { const p = new Int8Array(pcm.length + 1); p.set(pcm); return p; })() : pcm;
      slots.push({
        // The instrument's name is the song's name: a rename (or a cleared name) is what is saved.
        name: ((inst ? inst.name : original.name) ?? '').slice(0, 22),
        pcm: even,
        finetune: original.finetune,
        volume: original.volume,
        loopStart: original.loopType === 'none' ? 0 : original.loopStart,
        loopLen: original.loopType === 'none' ? 0 : original.loopLength,
      });
      continue;
    }
    const pcm = await extractPCM8(inst);
    // This writer writes any instrument with PCM; one with none is left out (an empty slot).
    if (inst && pcm.length === 0 && options?.bakeSynths && inst.type !== 'sample') leftOut.push(inst);
    // MOD sample data is word-aligned; pad odd-length PCM by one byte.
    const evenPcm = (pcm.length & 1) ? (() => { const p = new Int8Array(pcm.length + 1); p.set(pcm); return p; })() : pcm;
    const { loopStart: loopStartBytes, loopEnd: loopEndBytes } = exportLoopPoints(inst?.sample, pcm.length);
    const loopLenBytes = loopEndBytes > loopStartBytes ? loopEndBytes - loopStartBytes : 0;
    // MOD volume is 0-64; instrument volume is dB. Default to full for real samples.
    let vol = 64;
    const defaultVolume = inst?.metadata?.modPlayback?.defaultVolume;
    if (typeof defaultVolume === 'number') {
      vol = Math.max(0, Math.min(64, Math.round(defaultVolume)));
    } else if (inst?.volume !== undefined) {
      vol = inst.volume <= -60 ? 0 : Math.round(Math.min(64, Math.max(0, ((inst.volume + 60) / 60) * 64)));
    }
    slots.push({
      name: (inst?.name ?? '').slice(0, 22),
      pcm: evenPcm,
      finetune: pitches.get(i + 1)?.finetune ?? inst?.metadata?.modPlayback?.finetune ?? 0,
      // An empty slot keeps the volume the file gave it (a sample-less slot with volume 64 is real).
      volume: evenPcm.length > 0 ? vol : (importMetadata?.modData?.emptySlotVolumes?.[i + 1] ?? 0),
      loopStart: loopStartBytes,
      loopLen: loopLenBytes,
    });
  }
  const leftOutNotice = leftOutInstrumentsWarning(leftOut, 'mod');
  if (leftOutNotice) warnings.push(leftOutNotice);

  // ── Order table + pattern count ─────────────────────────────────────────────
  const order = song.songPositions.slice(0, 128).map((p) => p & 0xFF);
  const songLength = order.length;
  let maxOrder = 0;
  for (const p of order) if (p > maxOrder) maxOrder = p;
  const numPatterns = Math.max(song.patterns.length, maxOrder + 1);
  if (song.songPositions.length > 128) warnings.push(`Song has ${song.songPositions.length} positions; truncated to 128.`);
  warnings.push(...droppedRowsWarnings(patterns, 'mod'));
  if (song.numChannels > NUM_CHANNELS) warnings.push(`Exported as ${NUM_CHANNELS}-channel MOD; extra channels were dropped.`);

  // ── Size + allocate ─────────────────────────────────────────────────────────
  // A name the import trimmed (space padding, control bytes, bytes after the NUL) is written as the file had it while unchanged.
  const modData = importMetadata?.sourceFormat === 'MOD' ? importMetadata.modData : undefined;
  // A song libopenmpt opened (M&K!, FA08 ...) has no MOD import metadata: its file's header holds the same fields.
  // Only a MOD's own bytes: a DigiBooster Pro, Digital Symphony or Impulse Tracker file has something else at these offsets.
  const bytes = !modData?.rawSampleNames && song.libopenmptFileData && song.libopenmptFileData.byteLength >= 1084 ? new Uint8Array(song.libopenmptFileData) : undefined;
  const bytesTag = bytes ? String.fromCharCode(...bytes.subarray(1080, 1084)) : '';
  const file = modChannelsForTag(bytesTag) !== undefined || /^(\dCHN|\d\dC[HN]|TDZ\d|N\.T\.|NSMS|LARD|PATT)$/.test(bytesTag) ? bytes : undefined;
  const fileStr = (off: number, len: number) => (file ? String.fromCharCode(...file.subarray(off, off + len)) : undefined);
  const fileTag = fileStr(1080, 4);
  // The file's own tag while its width is the export's (M&K! 4, FA08 8 ...).
  const tagAsRead = modData?.moduleType?.length === 4 ? modData.moduleType
    : fileTag && modChannelsForTag(fileTag) === NUM_CHANNELS ? fileTag : undefined;
  // Digital Tracker (FA04/FA06/FA08) puts 4 more header bytes after the tag; pattern data starts at 1088.
  const extraHeader = tagAsRead && /^FA0[468]$/.test(tagAsRead) ? 4 : 0;
  const HEADER = 1084 + extraHeader;
  const patternBytes = numPatterns * ROWS * NUM_CHANNELS * 4;
  const pcmBytes = slots.reduce((s, sl) => s + sl.pcm.length, 0);
  // ProTracker 2.3FC by PSK: instrument colours go in a trailing PSKc chunk; no colour, no chunk.
  const pskc = buildPSKcChunk((n) => song.instruments.find((x) => x.id === n)?.color, modData?.pskcWords);
  const output = new Uint8Array(HEADER + patternBytes + pcmBytes + (pskc?.length ?? 0));
  const tagExtra = modData?.rawTagExtra;
  if (extraHeader && tagExtra?.length === 4) for (let i = 0; i < 4; i++) output[1084 + i] = tagExtra.charCodeAt(i) & 0xFF;
  else if (extraHeader && file) output.set(file.subarray(1084, 1088), 1084);

  // ── Header ──────────────────────────────────────────────────────────────────
  // Importers drop control bytes and padding differently (MODParser trims, libopenmpt maps them): compare printable text only.
  // MODParser cuts at the first NUL; libopenmpt turns NULs and control bytes into spaces and high bytes into U+FFFD.
  const printable = (s: string) => s.split('\0')[0].replace(/[\x00-\x1f]/g, '').trim();
  const spaced = (s: string) => s.replace(/[^\x20-\x7e]/g, ' ').trim();
  const asRead = (raw: string | undefined, now: string) =>
    (raw !== undefined && (printable(now) === printable(raw) || spaced(now) === spaced(raw)) ? raw : now);
  writeStr(output, 0, asRead(modData?.rawTitle ?? fileStr(0, 20), title.slice(0, 20)), 20);
  for (let i = 0; i < MAX_SAMPLES; i++) {
    const base = 20 + i * 30;
    const s = slots[i];
    writeStr(output, base, asRead(modData?.rawSampleNames?.[i] ?? fileStr(20 + i * 30, 22), s.name), 22);
    writeU16BE(output, base + 22, Math.floor(s.pcm.length / 2)); // length in words
    output[base + 24] = s.finetune & 0x0F;
    output[base + 25] = s.volume & 0xFF;
    writeU16BE(output, base + 26, Math.floor(s.loopStart / 2));
    writeU16BE(output, base + 28, s.loopLen > 0 ? Math.floor(s.loopLen / 2) : 1); // 1 = no loop
  }
  output[950] = songLength & 0xFF;
  // Restart position and tag as the MOD import read them (FLT4, a restart of 13, ...); 127 / M.K. otherwise.
  output[951] = modData ? modData.restartPosition & 0xFF : file ? file[951] : 127;
  const keepTag = !!tagAsRead && song.numChannels === NUM_CHANNELS;
  // FLT8 orders count 4-channel half patterns (MODParser halves them). Entries past the song length are the file's.
  const orderScale = keepTag && tagAsRead === 'FLT8' ? 2 : 1;
  const tail = modData?.patternOrderTable ?? [];
  for (let i = 0; i < 128; i++) output[952 + i] = ((i < order.length ? order[i] : tail[i] ?? 0) * orderScale) & 0xFF;
  writeStr(output, 1080, keepTag ? tagAsRead! : modTagForChannels(NUM_CHANNELS), 4);

  // ── Patterns: 4-byte ProTracker cells (sample split across byte0/byte2) ──────
  let pos = HEADER;
  const { starts } = instrumentUse(patterns, song.songPositions, 'MOD');
  let outsideMod = 0;
  for (let p = 0; p < numPatterns; p++) {
    const pat = patterns[p];
    const running = starts.get(p) ?? [];
    // FLT8 writes each pattern as two 4-channel halves: channels 1-4, then 5-8.
    for (const [chFrom, chTo] of orderScale === 2 ? [[0, 4], [4, 8]] : [[0, NUM_CHANNELS]]) for (let row = 0; row < ROWS; row++) {
      for (let ch = chFrom; ch < chTo; ch++) {
        const cell: TrackerCell | undefined = pat?.channels[ch]?.rows[row];
        if (cell?.instrument) running[ch] = cell.instrument;
        const pitch = pitches.get(running[ch]);
        let period = cellPeriod(cell);
        // Not `period > 0`: a wave named by its heard pitch may lie above the period table and still move into it.
        if (pitch && cell && cell.note >= 1 && cell.note <= 96) {
          const note = (pitch.fixedNote ?? cell.note) + pitch.shift;
          if (note < PT_FIRST_NOTE || note > PT_LAST_NOTE) outsideMod++;
          period = noteToPeriod(Math.max(1, Math.min(72, note)));
        }
        // The cell holds all 8 instrument bits (FLT8 files set the top ones); write them back as read.
        const sample = (cell?.instrument ?? 0) & 0xFF;
        let effect = (cell?.effTyp ?? 0) & 0x0F;
        let param = (cell?.eff ?? 0) & 0xFF;
        if (cell && (cell.effTyp ?? 0) > 0x0F) {
          warnings.push(`Effect ${cell.effTyp} has no MOD equivalent (row ${row}, channel ${ch + 1}); dropped.`);
          effect = 0; param = 0;
        }
        // MOD has no volume column: a set-volume (0x10-0x50) becomes Cxx when
        // the effect column is free; a note-off becomes C00.
        const vol = cell?.volume ?? 0;
        if (effect === 0 && param === 0) {
          if (cell?.note === 97) { effect = 0x0C; param = 0; }
          else if (vol >= 0x10 && vol <= 0x50) { effect = 0x0C; param = vol - 0x10; }
        }
        output[pos] = (sample & 0xF0) | ((period >> 8) & 0x0F);
        output[pos + 1] = period & 0xFF;
        output[pos + 2] = ((sample & 0x0F) << 4) | effect;
        output[pos + 3] = param;
        pos += 4;
      }
    }
  }

  if (outsideMod > 0) warnings.push(outsideModWarning(outsideMod));

  // ── Sample PCM (8-bit signed) ───────────────────────────────────────────────
  for (const s of slots) {
    if (s.pcm.length > 0) {
      output.set(new Uint8Array(s.pcm.buffer, s.pcm.byteOffset, s.pcm.length), pos);
      pos += s.pcm.length;
    }
  }
  if (pskc) output.set(pskc, pos);

  let written: Uint8Array = output;
  if (modData?.moduleType === SOUNDTRACKER_15) {
    if (NUM_CHANNELS === 4 && !pskc && slots.slice(15).every((s) => s.pcm.length === 0 && !s.name)) {
      // A Soundtracker module goes back as one: without the 16 empty sample headers and the tag.
      written = new Uint8Array(output.length - 484);
      written.set(output.subarray(0, SOUNDTRACKER_15_LENGTH_OFFSET));
      written.set(output.subarray(950, 1080), SOUNDTRACKER_15_LENGTH_OFFSET);
      written.set(output.subarray(1084), 600);
    } else {
      warnings.push('This song no longer fits a 15-sample Soundtracker module: it was saved as a 31-sample ProTracker module.');
    }
  }
  // A cut-off file is saved as it was: the zeros the import put in for its missing end stay out while nothing is there.
  const missing = modData?.missingBytes ?? 0;
  if (missing > 0 && !pskc && written.subarray(-missing).every((v) => v === 0)) written = written.subarray(0, -missing);

  const baseName = title.replace(/[^a-zA-Z0-9_\-. ]/g, '').slice(0, 40) || 'untitled';
  return {
    blob: new Blob([written as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }),
    filename: `${baseName}.mod`,
    warnings,
  };
}
