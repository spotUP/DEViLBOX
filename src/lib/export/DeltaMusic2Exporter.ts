/**
 * DeltaMusic2Exporter.ts — Export TrackerSong as Delta Music 2.0 (.dm2) format
 *
 * Produces a valid DM2 binary with the standard file layout:
 *   0x000 – 0x877  Player code (zeroed stub — UADE replayer handles playback)
 *   0x878 – 0x9A3  Internal channel structures (zeroed)
 *   0x9A4 – 0xAE1  Sound-effect channel structures (zeroed)
 *   0xAE2 – 0xB8B  Period table (85 × uint16 BE)
 *   0xB8C – 0xBC5  Internal global variables (zeroed except startSpeed at 0xBBB)
 *   0xBC6 – 0xBC9  ID: ".FNL"
 *   0xBCA – 0xFC9  Arpeggios (64 × 16 bytes = 1024 bytes)
 *   0xFCA – 0xFD9  Track loop positions + track lengths (4 × [loopPos u16, len u16])
 *   0xFDA –        Track 1..4 data (variable; 2-byte pairs = [block_num, transpose])
 *   +               Block data length (u32 BE) + block data (64 bytes/block)
 *   +               Instrument offset table (128 × u16 BE) + instrument data
 *   +               Waveform data length (u32 BE) + waveform data (256 bytes/waveform)
 *   +               64 unknown bytes
 *   +               8 sample offsets (u32 BE each) + sample PCM data
 */

import { deltaMusic2WaveNumber } from '@/engine/deltamusic2/deltaMusic2Params';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { dm2WaveShift, noteToDm2Byte } from '@/engine/uade/encoders/DeltaMusic2Encoder';
import { parseDeltaMusic2File } from '@/lib/import/formats/DeltaMusic2Parser';
import type { DeltaMusic2Config } from '@/types/instrument';
import { patchInstrumentHeaders, patchModuleByLayout, positionNoteTranspose } from './layoutPatch';
import { exportLoopPoints } from './exportLoopPoints';
import { withInstrumentSlots } from './instrumentSlots';

// ── Standard DM2 period table (85 entries, index 0 = no note) ────────────
const DM2_PERIODS: number[] = [
  0, 6848, 6464, 6096, 5760, 5424, 5120, 4832, 4560, 4304, 4064, 3840, 3616,
  3424, 3232, 3048, 2880, 2712, 2560, 2416, 2280, 2152, 2032, 1920, 1808,
  1712, 1616, 1524, 1440, 1356, 1280, 1208, 1140, 1076, 1016, 960, 904,
  856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 452, 428, 404,
  381, 360, 339, 320, 302, 285, 269, 254, 240, 226, 214, 202, 190, 180,
  170, 160, 151, 143, 135, 127, 120, 113, 113, 113, 113, 113, 113, 113,
  113, 113, 113, 113, 113, 113,
];

// ── Header offsets ───────────────────────────────────────────────────────
const PERIOD_TABLE_OFFSET = 0xAE2;
const START_SPEED_OFFSET  = 0xBBB;
const MAGIC_OFFSET        = 0xBC6;
const ARPEGGIO_OFFSET     = 0xBCA; // 64 tables × 16 signed bytes
const TRACK_HEADER_OFFSET = 0xFCA;
const TRACK_DATA_OFFSET   = 0xFDA;

const FIXED_HEADER_SIZE = TRACK_DATA_OFFSET; // 0xFDA = 4058 bytes

// ── Helpers ──────────────────────────────────────────────────────────────

function writeU16BE(view: DataView, off: number, val: number): void {
  view.setUint16(off, val & 0xFFFF, false);
}

function writeU32BE(view: DataView, off: number, val: number): void {
  view.setUint32(off, val >>> 0, false);
}

function writeS8(arr: Uint8Array, off: number, val: number): void {
  arr[off] = val & 0xFF;
}

/**
 * Extract 8-bit signed PCM from a WAV audioBuffer (16-bit LE PCM → 8-bit signed).
 * Returns null if the buffer doesn't look like a valid WAV.
 */
function extractPCMFromWav(audioBuffer: ArrayBuffer): Int8Array | null {
  if (audioBuffer.byteLength < 44) return null;
  const wav = new DataView(audioBuffer);
  // Find data chunk size at offset 40 (standard WAV)
  const dataLen = wav.getUint32(40, true);
  const frames = Math.floor(dataLen / 2);
  const pcm = new Int8Array(frames);
  for (let j = 0; j < frames; j++) {
    const s16 = wav.getInt16(44 + j * 2, true);
    pcm[j] = s16 >> 8; // 16-bit → 8-bit signed
  }
  return pcm;
}

// ── Block deduplication ─────────────────────────────────────────────────

interface DM2Block {
  data: Uint8Array; // 64 bytes = 16 rows × 4 bytes
}

/**
 * Collect every distinct XM arpeggio nibble-pair (effTyp 0, eff != 0) used in the
 * song and assign each a DM2 arpeggio-table index (0..63). The parser resolves DM2
 * arpeggio effect 0x08 by reading table[1]/table[2] as the two semitone offsets and
 * emitting eff = (table[1] << 4) | table[2]; storing arp[1]=x, arp[2]=y therefore
 * round-trips the exact eff value. DM2 has 64 arpeggio tables — extra distinct arps
 * beyond 64 cannot be represented and are dropped (documented residual).
 */
function buildArpeggioMap(song: TrackerSong): Map<number, number> {
  const map = new Map<number, number>();
  for (const pattern of song.patterns) {
    if (!pattern) continue;
    for (const ch of pattern.channels) {
      for (const cell of ch.rows) {
        if (!cell) continue;
        const vol = cell.volume ?? 0;
        if (vol >= 0x10 && vol <= 0x50) continue; // volume cell, not arpeggio
        if ((cell.effTyp ?? 0) === 0 && (cell.eff ?? 0) !== 0) {
          const eff = cell.eff & 0xFF;
          if (!map.has(eff) && map.size < 64) map.set(eff, map.size);
        }
      }
    }
  }
  return map;
}

/** Serialize one channel of a pattern (16 rows) into a 64-byte DM2 block. */
function buildBlock(
  song: TrackerSong,
  patternIndex: number,
  channel: number,
  arpMap: Map<number, number>,
): Uint8Array {
  const block = new Uint8Array(64);
  const pattern = song.patterns[patternIndex];
  if (!pattern) return block;

  const ch = pattern.channels[channel];
  if (!ch) return block;

  for (let row = 0; row < 16; row++) {
    const cell = ch.rows[row];
    if (!cell) continue;

    const off = row * 4;
    const note = cell.note ?? 0;

    // Byte 0: note (period table index, 0 = no note). A note without a number plays instrument 1 (byte 1 = 0).
    const instr = cell.instrument ?? 0;
    block[off] = noteToDm2Byte(note, dm2WaveShift(song.instruments[Math.max(1, instr) - 1]?.deltaMusic2));

    // Byte 1: instrument (1-based → 0-based)
    block[off + 1] = instr > 0 ? (instr - 1) & 0xFF : 0;

    // Bytes 2-3: effect + param (reverse XM → DM2 mapping)
    const effTyp = cell.effTyp ?? 0;
    const eff = cell.eff ?? 0;
    const vol = cell.volume ?? 0;

    let dm2Eff = 0;
    let dm2Param = 0;

    // Volume column → DM2 effect 0x06
    if (vol >= 0x10 && vol <= 0x50) {
      const xmVol = vol - 0x10; // 0-64
      dm2Eff = 0x06;
      dm2Param = Math.round(xmVol / 64 * 63) & 0x3F;
    } else {
      switch (effTyp) {
        case 0x0F: // Set speed → DM2 0x01
          dm2Eff = 0x01;
          dm2Param = Math.max(0, Math.min(15, eff - 1)); // the player's row lasts speed + 1 ticks
          break;
        case 0x01: // Portamento up → DM2 0x03
          dm2Eff = 0x03;
          dm2Param = eff;
          break;
        case 0x02: // Portamento down → DM2 0x04
          dm2Eff = 0x04;
          dm2Param = eff;
          break;
        case 0x03: // Tone portamento → DM2 0x05
          dm2Eff = 0x05;
          dm2Param = eff;
          break;
        case 0x10: // Global volume → DM2 0x07
          dm2Eff = 0x07;
          dm2Param = Math.round(Math.min(64, eff) / 64 * 63) & 0x3F;
          break;
        case 0x00: // Arpeggio → DM2 0x08 (param = assigned arpeggio-table index)
          if (eff !== 0) {
            const arpIdx = arpMap.get(eff & 0xFF);
            if (arpIdx !== undefined) {
              dm2Eff = 0x08;
              dm2Param = arpIdx & 0x3F;
            }
          }
          break;
      }
    }

    block[off + 2] = dm2Eff & 0xFF;
    block[off + 3] = dm2Param & 0xFF;
  }

  return block;
}

/** Check if two 64-byte blocks are identical. */
function blocksEqual(a: Uint8Array, b: Uint8Array): boolean {
  for (let i = 0; i < 64; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** The fields the instrument panel edits, at their offsets in the 88-byte instrument header (deltamusic2.c load). */
function writeInstrumentFields(header: Uint8Array, dm2: DeltaMusic2Config): void {
  dm2.volTable?.slice(0, 5).forEach((e, v) => header.set([e.speed, e.level, e.sustain], 6 + v * 3));
  dm2.vibTable?.slice(0, 5).forEach((e, v) => header.set([e.speed, e.delay, e.sustain], 21 + v * 3));
  header.set([(dm2.pitchBend ?? 0) >> 8, dm2.pitchBend ?? 0], 36);
  if (!dm2.isSample && dm2.tableDelay !== undefined) header[39] = dm2.tableDelay;
  if (dm2.table) header.set(dm2.table.slice(0, 48), 40);
}

/** A wave drawn in the editor as the file's 256 bytes; null while the wave is the song's own. */
function drawnWaveBytes(dm2: DeltaMusic2Config | undefined): Uint8Array | null {
  if (!dm2?.waveDrawn || dm2.isSample || !dm2.waveformPCM) return null;
  const wave = new Uint8Array(256);
  wave.set(dm2.waveformPCM.slice(0, 256).map((v) => v & 0xFF));
  return wave;
}

/** The loaded module `bytes` with the instrument edits written in. */
function patchInstruments(bytes: Uint8Array, source: Uint8Array, song: TrackerSong, warnings: string[]): Uint8Array {
  const loaded = parseDeltaMusic2File(source, '')?.instruments ?? [];
  const edited = song.instruments.filter((i) => i.deltaMusic2).sort((a, b) => a.id - b.id);
  const { lost, split } = patchInstrumentHeaders(bytes, source, edited, loaded, 88, (header, { deltaMusic2: dm2 }) => {
    if (!dm2 || (header[38] === 0xFF) !== dm2.isSample) return false;
    writeInstrumentFields(header, dm2);
    return true;
  });
  if (lost.length) warnings.push(`Instrument(s) ${lost.join(', ')} have no place in the module and were not written.`);

  const instrumentData = loaded[0]?.uadeChipRam?.sections.instrumentTable;
  if (instrumentData === undefined) return bytes;
  // The word before the instrument data is its size; the wave list follows: its length in bytes, then 256 bytes a wave.
  const view = new DataView(source.buffer, source.byteOffset, source.byteLength);
  const size = view.getUint16(instrumentData - 2);
  const waves = instrumentData + size + 4;
  const waveCount = view.getUint32(waves - 4) >> 8;
  for (const { id, deltaMusic2: dm2 } of edited) {
    const wave = drawnWaveBytes(dm2);
    if (!wave || lost.includes(id)) continue;
    const number = deltaMusic2WaveNumber(dm2!);
    if (number < waveCount) bytes.set(wave, waves + number * 256);
    else warnings.push(`Instrument ${id}: the module has no wave ${number}, its drawing was not written.`);
  }
  if (!split.length) return bytes;

  // Instruments may share one header (anthrox_intro.dm2: 1 and 2). One edited apart gets its own at the end of the instrument data.
  const end = instrumentData + size, added = split.length * 88;
  const grown = new Uint8Array(bytes.length + added);
  grown.set(bytes.subarray(0, end));
  split.forEach(({ header }, n) => grown.set(header, end + n * 88));
  grown.set(bytes.subarray(end), end + added);
  // The 127 offsets of instruments 2-128, then the size; an unused slot holds the size too.
  const out = new DataView(grown.buffer), offsets = instrumentData - 256;
  for (let at = offsets; at < instrumentData; at += 2) if (out.getUint16(at) === size) out.setUint16(at, size + added);
  split.forEach(({ id }, n) => out.setUint16(offsets + (id - 2) * 2, size + n * 88));
  return grown;
}

// ── Main Export ──────────────────────────────────────────────────────────

export async function exportDeltaMusic2(
  song: TrackerSong,
): Promise<{ data: Blob; filename: string; warnings: string[] }> {
  song = withInstrumentSlots(song);
  const warnings: string[] = [];
  const baseName = (song.name || 'untitled').replace(/[^a-zA-Z0-9_\- ]/g, '_');

  // A loaded DM2 module: its bytes with the grid edits written into the shared blocks and the instrument edits into its headers and waves (byte-exact when unedited).
  const layout = song.uadePatternLayout;
  if (song.deltaMusic2FileData && layout?.formatId === 'deltaMusic2') {
    const source = new Uint8Array(song.deltaMusic2FileData);
    const { bytes: withCells, unplaced } = patchModuleByLayout(source, layout, song.patterns);
    if (unplaced.length) warnings.push(`${unplaced.length} edited note(s) have no place in the module and were not written.`);
    const bytes = patchInstruments(withCells, source, song, warnings);
    return { data: new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: 'application/octet-stream' }), filename: `${baseName}.dm2`, warnings };
  }

  const nChannels = 4;
  const numPatterns = song.patterns.length;
  const songLen = Math.min(256, song.songPositions.length || numPatterns);

  // ── Build unique blocks and track entries ──────────────────────────────
  // Each song position maps to one TrackerSong pattern (which has 4 channels).
  // Each channel at each position references a DM2 "block" (16 rows × 4 bytes).
  // We deduplicate identical blocks.
  const uniqueBlocks: DM2Block[] = [];
  // trackEntries[ch] = array of { blockNumber, transpose } for each song position
  const trackEntries: Array<Array<{ blockNumber: number; transpose: number }>> = [
    [], [], [], [],
  ];

  // Assign DM2 arpeggio-table indices for every distinct XM arpeggio used, so the
  // parser can reconstruct the exact eff value on reload (arp tables written below).
  const arpMap = buildArpeggioMap(song);

  for (let pos = 0; pos < songLen; pos++) {
    const patIdx = song.songPositions[pos] ?? pos;

    for (let ch = 0; ch < nChannels; ch++) {
      const blockData = buildBlock(song, patIdx, ch, arpMap);

      // Find existing identical block
      let blockNum = -1;
      for (let b = 0; b < uniqueBlocks.length; b++) {
        if (blocksEqual(uniqueBlocks[b].data, blockData)) {
          blockNum = b;
          break;
        }
      }

      if (blockNum < 0) {
        blockNum = uniqueBlocks.length;
        uniqueBlocks.push({ data: blockData });
      }

      if (blockNum > 255) {
        warnings.push(`Block count exceeds 255; channel ${ch + 1} position ${pos} may be incorrect.`);
        blockNum = 255;
      }

      // The block holds the typed note; the track entry transpose lives in the layout (playTranspose).
      trackEntries[ch].push({ blockNumber: blockNum, transpose: positionNoteTranspose(song.uadePatternLayout, 'deltaMusic2', patIdx, ch, 16) });
    }
  }

  // ── Build instrument data ─────────────────────────────────────────────
  const maxInstruments = Math.min(128, song.instruments.length);

  // Collect PCM sample data grouped by sample slot (up to 8 slots)
  interface SampleSlot {
    pcm: Int8Array;
  }
  const sampleSlots: (SampleSlot | null)[] = new Array(8).fill(null);
  let nextSampleSlot = 0;

  // Build per-instrument 88-byte headers
  const instrumentHeaders: Uint8Array[] = [];
  const instrSampleSlotMap: number[] = []; // instrument index → sample slot

  for (let i = 0; i < maxInstruments; i++) {
    const inst = song.instruments[i];
    const header = new Uint8Array(88);
    const hv = new DataView(header.buffer);

    const dm2 = inst?.deltaMusic2;

    // Determine if this is a sample instrument
    const hasSample = inst?.sample?.audioBuffer && inst.sample.audioBuffer.byteLength > 44;
    const isSample = dm2?.isSample ?? !!hasSample;

    let sampleSlotIdx = 0;
    let sampleLenWords = 0;
    let repeatStartBytes = 0;
    let repeatLenWords = 0;

    if (isSample && hasSample) {
      // Extract PCM from WAV
      const pcm = extractPCMFromWav(inst.sample!.audioBuffer!);
      // Two samples in one slot make the player refuse the module (a length past the sample data): the whole song is silent.
      if (nextSampleSlot >= 8) {
        warnings.push(`Instrument ${i + 1} was left empty: a Delta Music 2 module holds 8 samples.`);
      } else if (pcm && pcm.length > 0) {
        sampleSlotIdx = nextSampleSlot++;
        sampleSlots[sampleSlotIdx] = { pcm };

        sampleLenWords = Math.floor(pcm.length / 2);

        // Loop points
        const { loopStart, loopEnd } = exportLoopPoints(inst.sample, pcm.length);
        if (loopEnd > loopStart) {
          repeatStartBytes = loopStart;
          repeatLenWords = Math.floor((loopEnd - loopStart) / 2);
        }
      }
    } else if (!isSample && dm2) {
      // Synth instrument: the bytes of the wave its player loops, a whole 256-byte waveform when unknown
      sampleLenWords = (dm2.waveLength ?? 256) >> 1;
    }

    instrSampleSlotMap.push(sampleSlotIdx);

    // Bytes 0-1: sampleLength in words
    hv.setUint16(0, sampleLenWords, false);
    // Bytes 2-3: repeatStart in bytes (raw)
    hv.setUint16(2, repeatStartBytes, false);
    // Bytes 4-5: repeatLength in words
    hv.setUint16(4, repeatLenWords, false);

    if (dm2) writeInstrumentFields(header, dm2);
    // Without a config: full level at once (volume table: speed 64, level 64), then held. A table of zeros is silence.
    else header.set([64, 64], 6);

    // isSample flag: byte at offset 38 (0xFF = sample, 0x00 = synth)
    header[38] = isSample ? 0xFF : 0x00;

    // Byte at offset 39: the sample number (low 3 bits); of a synth the table delay, written above
    if (isSample) header[39] = sampleSlotIdx & 0x07;

    // Waveform sequence table: 0xFF (loop-back / empty) where the instrument has none
    for (let t = dm2?.table?.length ?? 0; t < 48; t++) header[40 + t] = 0xFF;

    instrumentHeaders.push(header);
  }

  if (maxInstruments === 0) {
    warnings.push('No instruments found; output may not play correctly.');
  }

  // ── Build waveform data ───────────────────────────────────────────────
  // For synth instruments we need waveform data. Extract from sample audioBuffers
  // of synth-type instruments (stored at SYNTH_BASE_RATE = 2072 Hz).
  const waveforms: Uint8Array[] = [];
  // Collect unique waveform indices from all instrument tables
  const waveformMap = new Map<number, Uint8Array>(); // waveform index → 256-byte data

  // A wave drawn in the editor replaces the song's own, for every instrument that shares it.
  for (const { deltaMusic2: dm2 } of song.instruments.slice(0, maxInstruments)) {
    const wave = drawnWaveBytes(dm2);
    if (wave) waveformMap.set(deltaMusic2WaveNumber(dm2!), wave);
  }
  // Then the waves of the song the instrument comes from.
  for (const { deltaMusic2: dm2 } of song.instruments.slice(0, maxInstruments)) {
    for (const [n, wave] of Object.entries(dm2?.waves ?? {})) if (!waveformMap.has(Number(n))) waveformMap.set(Number(n), Uint8Array.from(wave));
  }

  for (let i = 0; i < maxInstruments; i++) {
    const inst = song.instruments[i];
    const dm2 = inst?.deltaMusic2;
    if (!dm2 || dm2.isSample) continue;

    // A number without a wave of a song gets the one wave the instrument has: its sample data or its config's waveform PCM
    if (inst?.sample?.audioBuffer || dm2.waveformPCM) {
      const pcm = inst?.sample?.audioBuffer ? extractPCMFromWav(inst.sample.audioBuffer) : Int8Array.from(dm2.waveformPCM!);
      if (pcm) {
        // The table lists waveform indices; the first non-0xFF entry is the initial waveform
        for (let t = 0; t < 48; t++) {
          const wIdx = dm2.table[t];
          if (wIdx === 0xFF) break; // loop-back marker
          if (!waveformMap.has(wIdx)) {
            // Use the PCM data as the waveform (truncated/padded to 256 bytes)
            const wave = new Uint8Array(256);
            for (let j = 0; j < 256; j++) {
              wave[j] = j < pcm.length ? (pcm[j] & 0xFF) : 0;
            }
            waveformMap.set(wIdx, wave);
          }
        }
      }
    }
  }

  // Sort waveforms by index, fill gaps with empty waveforms
  if (waveformMap.size > 0) {
    const maxWaveIdx = Math.max(...waveformMap.keys());
    for (let w = 0; w <= maxWaveIdx; w++) {
      waveforms.push(waveformMap.get(w) ?? new Uint8Array(256));
    }
  }

  // ── Calculate sizes ───────────────────────────────────────────────────

  // Track data: 4 channels × songLen entries × 2 bytes each
  const trackDataSize = nChannels * songLen * 2;

  // Block data: numBlocks × 64 bytes
  const blockDataSize = uniqueBlocks.length * 64;

  // Instrument offset table: 128 × uint16 = 256 bytes
  const instrOffsetTableSize = 256;

  // Instrument data: maxInstruments × 88 bytes
  const instrDataSize = maxInstruments * 88;

  // Waveform data: numWaveforms × 256 bytes
  const waveformDataSize = waveforms.length * 256;

  // 64 unknown bytes
  const unknownBytes = 64;

  // Sample offset table: 8 × uint32 = 32 bytes
  const sampleOffsetTableSize = 32;

  // Sample PCM data
  let totalSamplePCMSize = 0;
  const samplePCMOffsets: number[] = new Array(8).fill(0);
  for (let s = 0; s < 8; s++) {
    samplePCMOffsets[s] = totalSamplePCMSize;
    if (sampleSlots[s]) {
      totalSamplePCMSize += sampleSlots[s]!.pcm.length;
    }
  }

  const totalSize =
    FIXED_HEADER_SIZE +
    trackDataSize +
    4 + blockDataSize +         // u32 blockDataLen + block data
    instrOffsetTableSize +
    instrDataSize +
    4 + waveformDataSize +      // u32 waveformDataLen + waveform data
    unknownBytes +
    sampleOffsetTableSize +
    totalSamplePCMSize;

  // ── Write output ──────────────────────────────────────────────────────

  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  // ── Fixed header region (0x000 – 0xFD9) ──────────────────────────────

  // Period table at 0xAE2 (85 × uint16 BE)
  for (let i = 0; i < 85; i++) {
    writeU16BE(view, PERIOD_TABLE_OFFSET + i * 2, DM2_PERIODS[i]);
  }

  // Start speed at 0xBBB
  const speed = Math.max(0, Math.min(15, (song.initialSpeed ?? 4) - 1)); // the player's row lasts speed + 1 ticks
  output[START_SPEED_OFFSET] = speed & 0xFF;

  // ".FNL" magic at 0xBC6
  output[MAGIC_OFFSET]     = 0x2E; // '.'
  output[MAGIC_OFFSET + 1] = 0x46; // 'F'
  output[MAGIC_OFFSET + 2] = 0x4E; // 'N'
  output[MAGIC_OFFSET + 3] = 0x4C; // 'L'

  // Arpeggios at 0xBCA (64 × 16 signed bytes). Reconstruct each assigned table so the
  // parser recovers the exact XM arpeggio nibble-pair: it reads table[1]=x, table[2]=y
  // and emits eff = (x << 4) | y. Store x/y from the eff key at those offsets.
  for (const [eff, idx] of arpMap) {
    const x = (eff >> 4) & 0x0F;
    const y = eff & 0x0F;
    output[ARPEGGIO_OFFSET + idx * 16 + 1] = x;
    output[ARPEGGIO_OFFSET + idx * 16 + 2] = y;
  }

  // Track header at 0xFCA: 4 × [loopPos u16, trackByteLen u16]
  // Rebuilt tracks are the song positions unrolled, so every channel loops to the restart
  // position; the file stores it in bytes (2 per entry, deltamusic2.c next_block).
  const loopEntry = Math.min(Math.max(0, song.restartPosition ?? 0), Math.max(0, songLen - 1));
  for (let ch = 0; ch < 4; ch++) {
    const entryCount = trackEntries[ch].length;
    writeU16BE(view, TRACK_HEADER_OFFSET + ch * 4, loopEntry * 2);
    writeU16BE(view, TRACK_HEADER_OFFSET + ch * 4 + 2, entryCount * 2); // byte length
  }

  // ── Track data at 0xFDA ───────────────────────────────────────────────

  let off = TRACK_DATA_OFFSET;
  for (let ch = 0; ch < 4; ch++) {
    for (const entry of trackEntries[ch]) {
      output[off]     = entry.blockNumber & 0xFF;
      writeS8(output, off + 1, entry.transpose);
      off += 2;
    }
  }

  // ── Block data length + block data ────────────────────────────────────

  writeU32BE(view, off, blockDataSize);
  off += 4;

  for (const block of uniqueBlocks) {
    output.set(block.data, off);
    off += 64;
  }

  // ── Instrument offset table (128 × uint16 BE) ────────────────────────
  // offsets[0] is implicit 0 (not stored); offsets[1..127] stored.
  // Last entry = breakOffset = total instrument data size.
  const breakOffset = maxInstruments * 88;

  for (let i = 1; i <= 127; i++) {
    if (i < maxInstruments) {
      writeU16BE(view, off + (i - 1) * 2, i * 88);
    } else {
      // All remaining point to breakOffset
      writeU16BE(view, off + (i - 1) * 2, breakOffset);
    }
  }
  // The parser reads the break marker from the 128th u16 slot (byte 254) — the
  // stop condition is `instrumentOffsets[i] === breakOffset`. Without this the
  // slot stays 0, the parser matches instrumentOffsets[0] (implicit 0) on the
  // first iteration and parses ZERO instruments, dropping every cell's
  // instrument on reload. Write breakOffset into the terminating slot.
  writeU16BE(view, off + 254, breakOffset);
  off += 256;

  // ── Instrument data ───────────────────────────────────────────────────

  for (let i = 0; i < maxInstruments; i++) {
    output.set(instrumentHeaders[i], off);
    off += 88;
  }

  // ── Waveform data length + waveform data ──────────────────────────────

  writeU32BE(view, off, waveformDataSize);
  off += 4;

  for (const wave of waveforms) {
    output.set(wave, off);
    off += 256;
  }

  // ── 64 unknown bytes (zeroed) ─────────────────────────────────────────
  off += 64;

  // ── 8 sample offsets (uint32 BE each) ─────────────────────────────────

  for (let s = 0; s < 8; s++) {
    writeU32BE(view, off + s * 4, samplePCMOffsets[s]);
  }
  off += 32;

  // ── Sample PCM data ───────────────────────────────────────────────────

  for (let s = 0; s < 8; s++) {
    const slot = sampleSlots[s];
    if (slot) {
      for (let j = 0; j < slot.pcm.length; j++) {
        output[off + j] = slot.pcm[j] & 0xFF;
      }
      off += slot.pcm.length;
    }
  }

  // ── Return result ─────────────────────────────────────────────────────

  return {
    data: new Blob([output], { type: 'application/octet-stream' }),
    filename: `${baseName}.dm2`,
    warnings,
  };
}
