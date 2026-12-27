/**
 * SoundControlExporter.ts — Export TrackerSong to Sound Control 3.x binary format.
 *
 * Produces a valid Sound Control 3.x module file (its notes name a sample; 4.0 needs an instruments section) with the following layout (big-endian):
 *
 *   Header (64 bytes):
 *     0x00   16 bytes   Song name (padded with zeroes)
 *     0x10   uint32 BE  tracksLen   — size of tracks section
 *     0x14   uint32 BE  samplesLen  — size of samples section
 *     0x18   uint32 BE  posListLen  — size of position list
 *     0x1C   uint32 BE  instrLen    — size of instruments section (0 for this exporter)
 *     0x20   uint16 BE  version (2 = SC 3.x)
 *     0x22   30 bytes   padding (zeroes to fill to offset 0x40)
 *
 *   Tracks section (at offset 0x40):
 *     256 × uint16 BE   Track offset table (relative to 0x40)
 *     Track data:        16-byte name + 4-byte events + 0xFF 0xFF end marker
 *
 *   Samples section:
 *     256 × uint32 BE   Sample offset table (relative to samples section start)
 *     Sample entries:    16-byte name + header (64 bytes) + PCM data
 *
 *   Position list:
 *     Each entry = 12 bytes: 6 channels × { uint8 trackNum, uint8 unused(0) }
 *
 * Detection requires:
 *   - tracksLen at offset 0x10 is even and < 0x8000
 *   - At (tracksLen + 64 - 2): uint16 = 0xFFFF
 *   - At (tracksLen + 64):     uint32 = 0x00000400
 *     → This means the first 4 bytes of the sample offset table must be 0x00000400 (1024),
 *       which is the offset from samplesBase to the first sample entry (256 × 4 = 1024 bytes).
 */

import type { TrackerSong } from '@/engine/TrackerReplayer';
import { editedCells } from '@/lib/song/gridBaseline';
import { exportLoopPoints } from './exportLoopPoints';
import { xmToSc3xNote } from '@/engine/uade/encoders/SoundControlEncoder';
import { soundControlStepMs } from '@/lib/import/formats/SoundControlParser';
import { isPitchedNote } from '@/lib/tracker/noteValue';
import { withInstrumentSlots } from './instrumentSlots';

// ── Binary write helpers ────────────────────────────────────────────────────

function writeU16BE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = (val >>> 8) & 0xFF;
  buf[off + 1] = val & 0xFF;
}

function writeU32BE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = (val >>> 24) & 0xFF;
  buf[off + 1] = (val >>> 16) & 0xFF;
  buf[off + 2] = (val >>> 8) & 0xFF;
  buf[off + 3] = val & 0xFF;
}

function writeStr(buf: Uint8Array, off: number, str: string, len: number): void {
  for (let i = 0; i < len; i++) {
    buf[off + i] = i < str.length ? str.charCodeAt(i) & 0xFF : 0;
  }
}

function writeS16BE(buf: Uint8Array, off: number, val: number): void {
  const v = val < 0 ? val + 65536 : val;
  writeU16BE(buf, off, v & 0xFFFF);
}

// ── Note encoding ───────────────────────────────────────────────────────────

// ── Sample extraction ───────────────────────────────────────────────────────

interface SCSampleExport {
  name: string;
  pcmSigned: Uint8Array;  // 8-bit signed PCM
  length: number;         // in bytes, as the player reads it and the loop points (nuade soundcontrol.c)
  loopStart: number;
  loopEnd: number;
  noteTranspose: number;
}

/**
 * Extract 8-bit signed PCM from a WAV audioBuffer stored in an instrument.
 */
function extractSample(
  inst: TrackerSong['instruments'][number],
): SCSampleExport | null {
  if (!inst?.sample?.audioBuffer) return null;

  const wavBuf = inst.sample.audioBuffer;
  if (wavBuf.byteLength < 44) return null;

  const wav = new DataView(wavBuf);
  const dataLen = wav.getUint32(40, true);
  const bitsPerSample = wav.getUint16(34, true);
  const frames = bitsPerSample === 16
    ? Math.floor(dataLen / 2)
    : dataLen;

  if (frames === 0) return null;

  const pcm = new Uint8Array(frames);
  if (bitsPerSample === 16) {
    for (let j = 0; j < frames; j++) {
      const s16 = wav.getInt16(44 + j * 2, true);
      pcm[j] = (s16 >> 8) & 0xFF;
    }
  } else {
    for (let j = 0; j < frames; j++) {
      pcm[j] = (wav.getUint8(44 + j) ^ 0x80) & 0xFF;
    }
  }

  const { loopStart: loopStartSamples, loopEnd: loopEndSamples } = exportLoopPoints(inst.sample, frames);

  return {
    name: inst.name ?? '',
    pcmSigned: pcm,
    length: frames,
    loopStart: loopStartSamples,
    loopEnd: loopEndSamples,
    noteTranspose: 0,
  };
}

// ── Main exporter ───────────────────────────────────────────────────────────

const HEADER_SIZE = 64;         // 0x40
const TRACK_NAME_SIZE = 16;
const SAMPLE_HEADER_SIZE = 64;  // 0x40 (name + fields + padding before PCM)
const MAX_SAMPLES = 256;
const MAX_TRACKS = 256;
const NUM_CHANNELS = 6;

export async function exportSoundControl(
  song: TrackerSong,
): Promise<{ data: Blob; filename: string; warnings: string[] }> {
  song = withInstrumentSlots(song);
  const warnings: string[] = [];

  // The module as loaded with each edited note written into its 4-byte event (the layout's own cell writer, the one a live
  // chip-RAM edit uses). The from-scratch build below re-encodes every sample from its WAV and writes a header the player
  // does not accept for a module it read (sc_create fails on its output), so a song that has its module is never rebuilt.
  const loaded = song.soundControlFileData;
  const layout = song.uadePatternLayout;
  if (loaded && layout?.encodeCell && layout.getCellFileOffset) {
    let out: Uint8Array = new Uint8Array(loaded.slice(0));
    const grow: Array<{ pattern: number; row: number; channel: number; cell: TrackerSong['patterns'][number]['channels'][number]['rows'][number] }> = [];
    for (const { pattern, row, channel, cell } of editedCells(song.patterns)) {
      const at = layout.getCellFileOffset(pattern, row, channel);
      if (at < 0 || at + layout.bytesPerCell > out.length) {
        if ((cell.note ?? 0) > 0) grow.push({ pattern, row, channel, cell });
        continue;
      }
      // Byte 1 is the event's duration: the grid does not show it, so an edit keeps the module's own byte.
      const event = layout.encodeCell(cell, out.slice(at, at + layout.bytesPerCell));
      // A note byte of 0 is the player's wait marker: a note the format cannot hold is reported, never written as a wait.
      if ((cell.note ?? 0) > 0 && event[0] === 0) { warnings.push(`pattern ${pattern} voice ${channel + 1} row ${row}: note ${cell.note} is outside the format's range; not written`); continue; }
      out.set(event, at);
    }
    // Notes on rows that are ticks of a wait (G5): each split moves what follows, so the module is parsed again after every one.
    const { parseSoundControlFile } = await import('@/lib/import/formats/SoundControlParser');
    for (const g of grow) {
      const fresh = parseSoundControlFile(out, song.name || 'module')?.uadePatternLayout;
      const at = fresh?.getCellFileOffset?.(g.pattern, g.row, g.channel) ?? -1;
      // An earlier split of the same wait may have made this row a note row of its own: then it is an in-place edit.
      if (fresh && at >= 0) { out = out.slice(); out.set(fresh.encodeCell(g.cell, out.slice(at, at + fresh.bytesPerCell)), at); continue; }
      const next = fresh?.growCell?.(out, g.pattern, g.row, g.channel, g.cell);
      if (!next || typeof next === 'string') warnings.push(`pattern ${g.pattern} voice ${g.channel + 1} row ${g.row}: ${next ?? 'the module could not be read again'}; not written`);
      else out = next;
    }
    const name = (song.name || 'untitled').replace(/\s*\[Sound Control\]\s*/i, '').replace(/[^a-zA-Z0-9_.-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'untitled';
    return { data: new Blob([out.slice().buffer as ArrayBuffer], { type: 'application/octet-stream' }), filename: `${name}.sc`, warnings };
  }

  if (song.numChannels > NUM_CHANNELS) {
    warnings.push(
      `Sound Control supports 6 channels; ${song.numChannels - NUM_CHANNELS} channels will be dropped.`,
    );
  }

  // ── Collect samples ─────────────────────────────────────────────────────
  const sampleExports: (SCSampleExport | null)[] = [];
  for (let i = 0; i < Math.min(MAX_SAMPLES, song.instruments.length); i++) {
    sampleExports.push(extractSample(song.instruments[i]));
  }
  // The player only accepts a module whose sample 0 exists (its table entry 0x400 is the format's mark).
  sampleExports[0] ??= { name: '', pcmSigned: new Uint8Array(2), length: 2, loopStart: 0, loopEnd: 0, noteTranspose: 0 };

  if (song.instruments.length > MAX_SAMPLES) {
    warnings.push(
      `Sound Control supports max ${MAX_SAMPLES} samples; ${song.instruments.length - MAX_SAMPLES} instruments were dropped.`,
    );
  }

  // ── Timing ──────────────────────────────────────────────────────────────
  // The 3.x player steps a track every 30 ms, whatever the song's speed. A row that is not a whole number of steps starts
  // on the nearest one, so the song keeps its tempo.
  const rowMs = (Math.max(1, song.initialSpeed || 6) * 2500) / Math.max(1, song.initialBPM || 125);
  const stepOf = (row: number): number => Math.round((row * rowMs) / soundControlStepMs(0, false, 0));
  if (Math.abs(rowMs / soundControlStepMs(0, false, 0) - stepOf(1)) > 1e-6) {
    warnings.push(`A row lasts ${rowMs.toFixed(1)} ms and Sound Control steps every 30 ms; rows are moved to the nearest step.`);
  }

  // ── Build unique tracks ─────────────────────────────────────────────────
  // A track is a 16-byte name, 4-byte events { note or 0 = wait, steps, sample, volume } and the 0xFF 0xFF end marker (nuade
  // soundcontrol.c). Voices that play the same events share one track, as in modules the original editor wrote.
  interface TrackData {
    name: string;
    events: Uint8Array;
  }

  // The first event of the module is one row long: the grid takes the common length of all events as its row, so long
  // events are cut at whole rows too.
  const rowSteps = Math.max(1, stepOf(1));
  const longest = Math.floor(255 / rowSteps) * rowSteps || 255;
  let limit = rowSteps;
  const emitTo = (events: number[], note: number, steps: number, sample: number, volume: number): void => {
    for (let left = steps, head = true; left > 0; head = false) {
      const n = Math.min(limit, 255, left);
      limit = longest;
      if (head) events.push(note, n, sample, volume);
      else events.push(0, n, 0, 0);
      left -= n;
    }
  };

  // Track 0 is a silence as long as the longest pattern. The Amiga player has no "no track": it would read an offset of 0
  // as events, and a track that ends early ends the position for every voice.
  const silence: number[] = [];
  emitTo(silence, 0, Math.max(1, ...song.songPositions.map((p) => stepOf(song.patterns[p]?.length ?? 0))), 0, 0);
  const trackDataList: TrackData[] = [{ name: 'Empty', events: new Uint8Array([...silence, 0xFF, 0xFF]) }];
  // "patIdx:ch" to track index, and the events of a track to its index
  const trackMap = new Map<string, number>();
  const trackByEvents = new Map<string, number>();
  let droppedTracks = 0;
  let droppedCells = 0;

  for (const p of new Set(song.songPositions)) {
    const pat = song.patterns[p];
    if (!pat) continue;
    for (let ch = 0; ch < NUM_CHANNELS; ch++) {
      const key = `${p}:${ch}`;
      const channel = pat.channels[ch];
      const notes: Array<{ step: number; bytes: [number, number, number] }> = [];
      for (let row = 0; channel && row < pat.length; row++) {
        const cell = channel.rows[row];
        const note = cell?.note ?? 0;
        // An event is a note or a wait: a row without a pitched note has nowhere to keep its instrument, volume or note off.
        if (!cell || !isPitchedNote(note)) {
          if (cell && (note !== 0 || cell.instrument || cell.volume)) droppedCells++;
          continue;
        }
        const scNote = xmToSc3xNote(note);
        if (scNote === 0) {
          warnings.push(`row ${row} voice ${ch + 1}: note ${note} is outside the format's range (c_1..B-4)`);
          continue;
        }
        const step = stepOf(row);
        // Rows shorter than a step can meet on one: the later note is the one heard.
        if (notes.length > 0 && notes[notes.length - 1].step === step) { notes.pop(); droppedCells++; }
        // Instrument: XM is 1-based, SC is 0-based. Volume 0 is a silent note, which these modules use to end a sound.
        notes.push({ step, bytes: [scNote, cell.instrument > 0 ? (cell.instrument - 1) & 0xFF : 0, Math.min(64, cell.volume ?? 0)] });
      }
      // The first of voices 1-4 to end its track ends the position, so voice 1 always has one of the full length.
      if (notes.length === 0 && ch > 0) {
        trackMap.set(key, 0);
        continue;
      }

      const eventBytes: number[] = [];
      const end = Math.max(1, stepOf(pat.length));
      emitTo(eventBytes, 0, notes[0]?.step ?? end, 0, 0);
      notes.forEach(({ step, bytes: [note, sample, volume] }, i) => emitTo(eventBytes, note, (notes[i + 1]?.step ?? end) - step, sample, volume));
      eventBytes.push(0xFF, 0xFF);

      const same = eventBytes.join();
      let trackIdx = trackByEvents.get(same);
      if (trackIdx === undefined) {
        const used = 512 + trackDataList.reduce((sum, t) => sum + TRACK_NAME_SIZE + t.events.length, 0);
        if (trackDataList.length >= MAX_TRACKS || used + TRACK_NAME_SIZE + eventBytes.length >= 0x8000) {
          droppedTracks++;
          trackMap.set(key, 0);
          continue;
        }
        trackIdx = trackDataList.length;
        trackDataList.push({ name: `P${p}Ch${ch + 1}`, events: new Uint8Array(eventBytes) });
        trackByEvents.set(same, trackIdx);
      }
      trackMap.set(key, trackIdx);
    }
  }
  if (droppedTracks > 0) warnings.push(`A module holds 255 different tracks and 32 KB of them; ${droppedTracks} voice parts are left empty.`);
  if (droppedCells > 0) warnings.push(`${droppedCells} rows hold something other than a note of their own (instrument, volume, note off); not written.`);

  // ── Build track offset table and track data blob ───────────────────────
  // Offset table: 256 × uint16 (512 bytes)
  // Each offset is relative to tracksBase (0x40).
  // Offset 0 means "no track".
  const trackOffsetTableSize = 256 * 2; // 512 bytes
  let trackDataSize = 0;
  const trackAbsOffsets: number[] = [];

  for (let i = 0; i < trackDataList.length; i++) {
    trackAbsOffsets.push(trackOffsetTableSize + trackDataSize);
    trackDataSize += TRACK_NAME_SIZE + trackDataList[i].events.length;
  }

  const tracksLen = trackOffsetTableSize + trackDataSize;

  // Ensure tracksLen is even (required by detection)
  const tracksPadding = (tracksLen & 1) ? 1 : 0;
  const tracksLenPadded = tracksLen + tracksPadding;

  // The detection routine checks that the last 2 bytes of the tracks section are 0xFFFF.
  // The last track's end marker (0xFF 0xFF) satisfies this. But we need to verify
  // the end of the padded tracks section ends with 0xFFFF.
  // If tracksPadding=1, the pad byte sits after the last 0xFF 0xFF which would break detection.
  // So we must ensure tracks end properly. We'll add the pad byte before the end marker of
  // the last track if needed — actually simpler: just ensure total is even and the last
  // track ends with 0xFF 0xFF which it always does.
  // If padding needed, we add an extra 0xFF byte so the last 2 bytes are still 0xFF 0xFF.

  // ── Build sample offset table and sample data blob ─────────────────────
  // Sample offset table: 256 × uint32 (1024 bytes)
  // Each offset is relative to samplesBase.
  // The detection check requires the first entry (sample 0) offset = 0x00000400 = 1024,
  // which equals the offset table size itself. This works if sample 0 data starts
  // right after the offset table.
  const sampleOffsetTableSize = 256 * 4; // 1024 bytes

  let sampleDataSize = 0;
  const sampleEntries: Array<{
    headerAndPcm: Uint8Array;
    offset: number;
  }> = [];

  for (let i = 0; i < sampleExports.length; i++) {
    const s = sampleExports[i];
    if (!s) continue;

    const pcmLen = s.pcmSigned.length + (s.pcmSigned.length & 1); // the 68000 reads the next sample's header at an even address
    const entrySize = SAMPLE_HEADER_SIZE + pcmLen;
    const entry = new Uint8Array(entrySize);

    // Sample header (64 bytes):
    //   0x00  16 bytes  name
    //   0x10  uint16    length (in bytes)
    //   0x12  uint16    loopStart (in bytes)
    //   0x14  uint16    loopEnd (in bytes)
    //   0x16  20 bytes  skip
    //   0x2A  int16     noteTranspose
    //   0x2C  16 bytes  skip
    //   0x3C  uint32    totalLen (header + PCM = entrySize)
    writeStr(entry, 0x00, s.name, 16);
    writeU16BE(entry, 0x10, s.length);
    writeU16BE(entry, 0x12, s.loopStart);
    writeU16BE(entry, 0x14, s.loopEnd);
    writeS16BE(entry, 0x2A, s.noteTranspose);
    writeU32BE(entry, 0x3C, entrySize); // totalLen includes header

    // PCM data at offset 0x40
    entry.set(s.pcmSigned, SAMPLE_HEADER_SIZE);

    sampleEntries.push({
      headerAndPcm: entry,
      offset: sampleOffsetTableSize + sampleDataSize,
    });
    sampleDataSize += entrySize;
  }

  const samplesLen = sampleOffsetTableSize + sampleDataSize;

  // ── Build position list ────────────────────────────────────────────────
  // Each position entry = 12 bytes: 6 channels × { uint8 trackNum, uint8 0 }
  const songLen = Math.min(256, song.songPositions.length);
  if (songLen === 0) {
    warnings.push('Song has no order list entries.');
  }
  const posListLen = songLen * 12;

  // ── Calculate total file size ──────────────────────────────────────────
  const totalSize = HEADER_SIZE + tracksLenPadded + samplesLen + posListLen;
  const output = new Uint8Array(totalSize);

  // ── Write header ──────────────────────────────────────────────────────
  writeStr(output, 0x00, song.name || 'Untitled', 16);
  writeU32BE(output, 0x10, tracksLenPadded);
  writeU32BE(output, 0x14, samplesLen);
  writeU32BE(output, 0x18, posListLen);
  writeU32BE(output, 0x1C, 0); // instrLen = 0 (no instruments section)
  writeU16BE(output, 0x20, 2); // version = 2 (SC 3.x; nuade soundcontrol.c identify_module)
  // 0x22 - 0x3F: padding (already zero)

  // ── Write tracks section ──────────────────────────────────────────────
  const tracksBase = HEADER_SIZE; // 0x40

  // Track offset table: 256 × uint16
  // Only write offsets for tracks that are referenced
  for (let t = 0; t < MAX_TRACKS; t++) {
    if (t < trackDataList.length) {
      // Track t exists — write its offset
      writeU16BE(output, tracksBase + t * 2, trackAbsOffsets[t]);
    }
    // else: offset = 0 (no track)
  }

  // Write track data
  for (let t = 0; t < trackDataList.length; t++) {
    const absOff = tracksBase + trackAbsOffsets[t];
    // 16-byte track name
    writeStr(output, absOff, trackDataList[t].name, TRACK_NAME_SIZE);
    // Event data
    output.set(trackDataList[t].events, absOff + TRACK_NAME_SIZE);
  }

  // If padding needed, write 0xFF so detection still finds 0xFFFF at end
  if (tracksPadding > 0) {
    output[tracksBase + tracksLenPadded - 1] = 0xFF;
  }

  // ── Write samples section ─────────────────────────────────────────────
  const samplesBase = tracksBase + tracksLenPadded;

  // Sample offset table: 256 × uint32
  // Initialize all offsets to 0
  // Write offsets for samples that exist
  let sampleIdx = 0;
  for (let i = 0; i < sampleExports.length; i++) {
    const s = sampleExports[i];
    if (!s) continue;
    const entry = sampleEntries[sampleIdx];
    writeU32BE(output, samplesBase + i * 4, entry.offset);
    sampleIdx++;
  }

  // Write sample data
  for (const entry of sampleEntries) {
    output.set(entry.headerAndPcm, samplesBase + entry.offset);
  }

  // ── Write position list ───────────────────────────────────────────────
  const posListBase = samplesBase + samplesLen;

  for (let p = 0; p < songLen; p++) {
    const songPatIdx = song.songPositions[p] ?? 0;
    const base = posListBase + p * 12;

    for (let ch = 0; ch < NUM_CHANNELS; ch++) {
      const key = `${songPatIdx}:${ch}`;
      const trackIdx = trackMap.get(key) ?? 0;
      output[base + ch * 2] = trackIdx & 0xFF;
      output[base + ch * 2 + 1] = 0; // unused byte
    }
  }

  // ── Generate filename ─────────────────────────────────────────────────
  const baseName = (song.name || 'untitled')
    .replace(/\s*\[Sound Control\]\s*/i, '')
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    || 'untitled';
  const filename = `${baseName}.sc`;

  return {
    data: new Blob([output], { type: 'application/octet-stream' }),
    filename,
    warnings,
  };
}
