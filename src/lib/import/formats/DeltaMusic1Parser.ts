/**
 * DeltaMusic1Parser.ts -- Delta Music 1.0 native parser
 *
 * Delta Music 1.0 is a 4-channel Amiga tracker using wavetable-based synthesis
 * and optional PCM sample playback. It stores 4 independent channel tracks, each
 * a sequence of [block_number, transpose] pairs. Blocks are 16-row x 4-byte
 * patterns (instrument, note, effect, effectArg). Instruments carry either a PCM
 * sample or a synth sound table (48-byte waveform sequence).
 *
 * Reference: NostalgicPlayer DeltaMusic10Worker.cs (authoritative loader/replayer)
 * Reference: NostalgicPlayer DeltaMusic10/Containers/ (data structures)
 * Reference: NostalgicPlayer DeltaMusic10/Tables.cs (period table)
 *
 * File layout (all offsets from file start):
 *   0x000        Magic: "ALL " (4 bytes)
 *   0x004        Track lengths: 4 x uint32 BE (bytes; divide by 2 -> entry count)
 *   0x014        Block section length: uint32 BE (bytes; divide by 64 -> block count)
 *   0x018        Instrument lengths: 20 x uint32 BE (bytes each)
 *   0x068        Track data: 4 x trackLength[i] bytes, each entry = [blockNum: uint8, transpose: int8]
 *   +            Block data: blockLength bytes, each block = 16 rows x 4 bytes
 *                  Row = [instrument: uint8, note: uint8, effect: uint8, effectArg: uint8]
 *   +            Instrument data: up to 20 instruments, variable size per slot
 *
 * Track jump: blockNumber=0xFF, transpose=-1 signals end-of-track / loop-back.
 *   The NEXT two bytes encode the new position:
 *   newPos = ((next.blockNumber << 8) | (byte)next.transpose) & 0x7FF
 *
 * Note mapping:
 *   DM1 note byte 0 = no note. Non-zero: note + channel.Transpose -> index into DM1 Periods.
 *   A sample's cell is named by the period it plays (DeltaMusic1Notes.ts, periodNotes naming):
 *   index 36 = 856 = C-1 = note 13. A synth instrument loops a 32-byte wave, so its cells carry
 *   the name of the pitch heard, dm1WaveShift semitones higher (index 36 = C-3). The table skips
 *   1016, so indices below 34 sit a semitone lower than a straight offset would name them.
 *
 * Instrument header sizes:
 *   isSample=true:  30 bytes (no 48-byte synth table)
 *   isSample=false: 78 bytes (30 fixed + 48 synth table)
 *
 * Default play speed: 6 (hardcoded in DeltaMusic10Worker.cs InitializeSound)
 * Default BPM: 125 (Amiga standard)
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell, InstrumentConfig, UADEChipRamInfo, DeltaMusic1Config } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { encodeDeltaMusic1Cell } from '@/engine/uade/encoders/DeltaMusic1Encoder';
import { createSamplerInstrument } from './AmigaUtils';
import { dm1IndexToNote, dm1WaveShift, noteToDM1Index, dm1EffectToGrid, gridEffectToDm1 } from './DeltaMusic1Notes';
import { isPitchedNote, noteValueName } from '@/lib/tracker/noteValue';

// -- Constants ---------------------------------------------------------------

/** PAL Amiga clock frequency (Hz) */
const PAL_CLOCK = 3546895;


/**
 * PAL sample rate at ProTracker C-3 (period 214) -- standard Amiga PCM rate.
 * Both PCM samples and wavetable synth instruments are stored at this rate.
 * Chrome's decodeAudioData requires ≥ 3000 Hz; C-1 rate (2072 Hz) is too low.
 * ToneEngine uses stored sampleRate to compute playbackRate, so the pitch math
 * is correct regardless of which rate is used to store the waveform.
 */
const PCM_BASE_RATE = Math.round(PAL_CLOCK / (2 * 214)); // 8287 Hz

// -- Utility -----------------------------------------------------------------

function u16BE(buf: Uint8Array, off: number): number {
  return (buf[off] << 8) | buf[off + 1];
}

function u32BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0;
}

function s8(v: number): number {
  return v < 128 ? v : v - 256;
}

// -- Format Identification ---------------------------------------------------

/**
 * Returns true if buffer appears to be a Delta Music 1.0 module.
 *
 * Detection algorithm (from DeltaMusic10Worker.cs Identify()):
 *   1. File length >= 104 bytes
 *   2. First 4 bytes = "ALL " (0x41 0x4C 0x4C 0x20)
 *   3. Sum of all 25 length fields (4 track + 1 block + 20 instrument lengths)
 *      plus 104 (header size) must not exceed the total file length
 */
export function isDeltaMusic1Format(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 104) return false;
  const bytes = new Uint8Array(buffer);

  // Check magic "ALL "
  if (bytes[0] !== 0x41 || bytes[1] !== 0x4c || bytes[2] !== 0x4c || bytes[3] !== 0x20) {
    return false;
  }

  // Validate total length against actual file size
  let totalLength = 104;
  for (let i = 0; i < 25; i++) {
    totalLength += u32BE(bytes, 4 + i * 4);
    if (totalLength > buffer.byteLength) return false;
  }

  return true;
}

// -- Internal data types -----------------------------------------------------

interface DM1TrackEntry {
  blockNumber: number;  // 0-based block index; 0xFF = jump/end marker
  transpose: number;    // signed transpose applied to all notes in this block
}

interface DM1BlockLine {
  instrument: number;  // 0-based instrument index (meaningful only when note != 0)
  note: number;        // raw note index; 0 = no note, 1+ = index into DM1_PERIODS
  effect: number;      // effect type (0x00-0x1E, see Effect.cs)
  effectArg: number;   // effect argument byte
}

interface DM1Instrument {
  number: number;
  attackStep: number;
  attackDelay: number;
  decayStep: number;
  decayDelay: number;
  sustain: number;
  releaseStep: number;
  releaseDelay: number;
  volume: number;         // 0-64 Amiga volume
  vibratoWait: number;
  vibratoStep: number;
  vibratoLength: number;
  bendRate: number;       // signed
  portamento: number;
  isSample: boolean;
  tableDelay: number;
  arpeggio: number[];     // 8 bytes
  sampleLength: number;   // in bytes
  repeatStart: number;    // in bytes
  repeatLength: number;   // in words
  table: number[] | null; // 48-byte synth waveform sequence table; null when isSample
  sampleData: Int8Array | null;
}

// -- Config helpers ----------------------------------------------------------

/**
 * Build a DeltaMusic1Config from a parsed DM1Instrument.
 * All fields are taken directly from the instrument header; no conversion needed.
 */
function buildDM1Config(inst: DM1Instrument): DeltaMusic1Config {
  return {
    volume:        inst.volume,
    attackStep:    inst.attackStep,
    attackDelay:   inst.attackDelay,
    decayStep:     inst.decayStep,
    decayDelay:    inst.decayDelay,
    sustain:       inst.sustain,
    releaseStep:   inst.releaseStep,
    releaseDelay:  inst.releaseDelay,
    vibratoWait:   inst.vibratoWait,
    vibratoStep:   inst.vibratoStep,
    vibratoLength: inst.vibratoLength,
    bendRate:      inst.bendRate,
    portamento:    inst.portamento,
    tableDelay:    inst.tableDelay,
    arpeggio:      [...inst.arpeggio],
    isSample:      inst.isSample,
    table:         inst.table ? [...inst.table] : null,
    sampleData:    inst.sampleData ? Array.from(inst.sampleData) : undefined,
    ...(inst.isSample ? {} : { waveLength: inst.sampleLength }), // bytes: the player loops this much of the pool
  };
}


// -- Main Parser -------------------------------------------------------------

/**
 * Parse a Delta Music 1.0 module and return a TrackerSong.
 * Throws if the format check fails or the file is critically malformed.
 */
export async function parseDeltaMusic1File(buffer: ArrayBuffer, filename: string): Promise<TrackerSong> {
  return readDeltaMusic1(buffer, filename);
}

/** parseDeltaMusic1File without the promise, for the saved-song migration. */
export function readDeltaMusic1(buffer: ArrayBuffer, filename: string): TrackerSong {
  if (!isDeltaMusic1Format(buffer)) {
    throw new Error(`[DeltaMusic1Parser] Not a Delta Music 1.0 file: ${filename}`);
  }

  const bytes = new Uint8Array(buffer);

  // -- Read length table (25 x uint32 BE at offset 4) ----------------------
  // Header: [4..19] track lengths, [20..23] block length, [24..99] instrument lengths
  // Total header: 4 + 16 + 4 + 80 = 104 bytes
  const trackLengths: number[] = [];
  for (let i = 0; i < 4; i++) {
    trackLengths.push(u32BE(bytes, 4 + i * 4));
  }
  const blockSectionLength = u32BE(bytes, 20);
  const instrumentLengths: number[] = [];
  for (let i = 0; i < 20; i++) {
    instrumentLengths.push(u32BE(bytes, 24 + i * 4));
  }

  let off = 104;
  // -- Read tracks (4 channels) --------------------------------------------
  // Each track is trackLength[ch] bytes; each entry = 2 bytes [blockNum: uint8, transpose: int8].
  const tracks: DM1TrackEntry[][] = [];
  for (let ch = 0; ch < 4; ch++) {
    const entryCount = trackLengths[ch] / 2;
    const entries: DM1TrackEntry[] = [];
    for (let j = 0; j < entryCount; j++) {
      entries.push({
        blockNumber: bytes[off],
        transpose:   s8(bytes[off + 1]),
      });
      off += 2;
    }
    tracks.push(entries);
  }

  // -- Read blocks ---------------------------------------------------------
  // Each block = 64 bytes = 16 rows x 4 bytes.
  // Row layout: [instrument: uint8, note: uint8, effect: uint8, effectArg: uint8]
  const blockDataFileOffset = off;  // capture for getCellFileOffset
  const numBlocks = Math.floor(blockSectionLength / 64);
  const blocks: DM1BlockLine[][] = [];
  for (let b = 0; b < numBlocks; b++) {
    const rows: DM1BlockLine[] = [];
    for (let row = 0; row < 16; row++) {
      rows.push({
        instrument: bytes[off],
        note:        bytes[off + 1],
        effect:      bytes[off + 2],
        effectArg:   bytes[off + 3],
      });
      off += 4;
    }
    blocks.push(rows);
  }
  // -- Read instruments (up to 20) -----------------------------------------
  //
  // Instrument header layout (DeltaMusic10Worker.cs Load(), ~lines 155-195):
  //   byte  attackStep    (0)
  //   byte  attackDelay   (1)
  //   byte  decayStep     (2)
  //   byte  decayDelay    (3)
  //   uint16 BE sustain   (4-5)
  //   byte  releaseStep   (6)
  //   byte  releaseDelay  (7)
  //   byte  volume        (8)    0-64 Amiga scale
  //   byte  vibratoWait   (9)
  //   byte  vibratoStep   (10)
  //   byte  vibratoLength (11)
  //   int8  bendRate      (12)
  //   byte  portamento    (13)
  //   byte  isSample      (14)   0 = synth, non-zero = PCM sample
  //   byte  tableDelay    (15)
  //   byte[8] arpeggio    (16-23)
  //   uint16 BE sampleLength  (24-25)  in bytes
  //   uint16 BE repeatStart   (26-27)  in bytes
  //   uint16 BE repeatLength  (28-29)  in words
  //   [byte[48] table -- only when !isSample] (30-77)
  //   sampleData[instrumentLength - headerSize]
  //
  // Header size: isSample=true -> 30 bytes, isSample=false -> 78 bytes.

  // File-relative offset at start of instrument data section (for chip RAM sections).
  const instrumentTableOffset = off;

  const instruments: DM1Instrument[] = [];
  // File-relative offset for each instrument slot (for uadeChipRam.instrBase).
  // Slots with instLen=0 get offset -1 (no data).
  const instrumentFileOffsets: number[] = [];

  for (let i = 0; i < 20; i++) {
    const instLen = instrumentLengths[i];
    if (instLen === 0) {
      instrumentFileOffsets.push(-1);
      instruments.push({
        number: i,
        attackStep: 0, attackDelay: 0, decayStep: 0, decayDelay: 0,
        sustain: 0, releaseStep: 0, releaseDelay: 0, volume: 0,
        vibratoWait: 0, vibratoStep: 0, vibratoLength: 0,
        bendRate: 0, portamento: 0, isSample: false, tableDelay: 0,
        arpeggio: new Array(8).fill(0),
        sampleLength: 0, repeatStart: 0, repeatLength: 0,
        table: null, sampleData: null,
      });
      continue;
    }
    // Record this instrument's file offset before advancing.
    instrumentFileOffsets.push(off);

    const base = off;
    const attackStep    = bytes[base + 0];
    const attackDelay   = bytes[base + 1];
    const decayStep     = bytes[base + 2];
    const decayDelay    = bytes[base + 3];
    const sustain       = u16BE(bytes, base + 4);
    const releaseStep   = bytes[base + 6];
    const releaseDelay  = bytes[base + 7];
    const volume        = bytes[base + 8];
    const vibratoWait   = bytes[base + 9];
    const vibratoStep   = bytes[base + 10];
    const vibratoLength = bytes[base + 11];
    const bendRate      = s8(bytes[base + 12]);
    const portamento    = bytes[base + 13];
    const isSample      = bytes[base + 14] !== 0;
    const tableDelay    = bytes[base + 15];

    const arpeggio: number[] = [];
    for (let a2 = 0; a2 < 8; a2++) {
      arpeggio.push(bytes[base + 16 + a2]);
    }

    const sampleLength  = u16BE(bytes, base + 24);
    const repeatStart   = u16BE(bytes, base + 26);
    const repeatLength  = u16BE(bytes, base + 28);

    let table: number[] | null = null;
    let headerSize: number;

    if (!isSample) {
      // Synth instruments carry a 48-byte sound table after the fixed header
      table = [];
      for (let t = 0; t < 48; t++) {
        table.push(bytes[base + 30 + t]);
      }
      headerSize = 78;
    } else {
      headerSize = 30;
    }
    // Sample data follows the header; length = instrumentLength - headerSize
    const sampleDataLength = instLen - headerSize;
    let sampleData: Int8Array | null = null;
    if (sampleDataLength > 0 && base + headerSize + sampleDataLength <= bytes.length) {
      sampleData = new Int8Array(
        bytes.buffer,
        bytes.byteOffset + base + headerSize,
        sampleDataLength
      );
    }

    instruments.push({
      number: i,
      attackStep, attackDelay, decayStep, decayDelay,
      sustain, releaseStep, releaseDelay, volume,
      vibratoWait, vibratoStep, vibratoLength,
      bendRate, portamento, isSample, tableDelay,
      arpeggio, sampleLength, repeatStart, repeatLength,
      table, sampleData,
    });

    off += instLen;
  }
  // -- Build InstrumentConfig[] --------------------------------------------
  // DM1 instrument slots are 0-based in pattern data; DEViLBOX uses 1-based IDs.
  // Delta Music 1.0 loads at chip RAM address 0x000000, so instrBase = file offset.
  const trackerInstruments: InstrumentConfig[] = [];

  for (let i = 0; i < 20; i++) {
    const inst = instruments[i];
    const id = i + 1;
    const instrFileOffset = instrumentFileOffsets[i]; // -1 when slot is empty

    // Build chip RAM info when we have a valid file offset for this slot.
    const chipRam: UADEChipRamInfo | undefined = instrFileOffset >= 0
      ? {
          moduleBase: 0,
          moduleSize: buffer.byteLength,
          instrBase: instrFileOffset, // DM1 loads at address 0, so chip addr = file offset
          instrSize: instrumentLengths[i],
          sections: {
            instrumentTable: instrumentTableOffset,
          },
        }
      : undefined;

    if (inst.sampleLength === 0 || inst.sampleData === null) {
      // Empty slot: produce a placeholder instrument
      trackerInstruments.push({
        id,
        name: '',
        type: 'synth' as const,
        synthType: 'Synth' as const,
        effects: [],
        volume: -6,
        pan: 0,
      } as InstrumentConfig);
      continue;
    }
    if (inst.isSample) {
      // PCM sample instrument.
      // Units of the original replayer (uade players/DeltaMusic1.3): the length is halved for AUDxLEN (0x35c) and the
      // repeat start is added to the sample's address (0x1ea), so both are bytes; the repeat length goes to AUDxLEN
      // as it is (0x1e2), so it is words, and 1 is no loop.
      // sampleData contains the raw PCM bytes (instrumentLength - 30 bytes).
      const pcmLen = inst.sampleData.length;
      const pcmUint8 = new Uint8Array(pcmLen);
      for (let j = 0; j < pcmLen; j++) {
        pcmUint8[j] = inst.sampleData[j] & 0xff;
      }

      const hasLoop = inst.repeatLength > 1;
      const loopStart = hasLoop ? inst.repeatStart : 0;
      const loopEnd   = hasLoop ? inst.repeatStart + inst.repeatLength * 2 : 0;

      const samplerInst = createSamplerInstrument(id, '', pcmUint8, inst.volume, PCM_BASE_RATE, loopStart, loopEnd);
      // PCM slots also carry uadeChipRam so the editor can export the module.
      if (chipRam) samplerInst.uadeChipRam = chipRam;
      trackerInstruments.push(samplerInst);

    } else if (inst.table !== null) {
      // Synth (wavetable) instrument.
      // Extract first valid waveform segment for pattern display only.
      // Audio is handled by UADE (uadeEditableFileData injected in routing layer),
      // so the exact waveform content doesn't affect playback quality.
      let waveOffset = 0;
      for (let t = 0; t < 48; t++) {
        const entry = inst.table[t];
        if (entry === 0xff) break;
        if (entry < 0x80) { waveOffset = entry * 32; break; }
      }
      const waveLen = Math.min(32, inst.sampleData.length - waveOffset);
      if (waveLen <= 0) {
        trackerInstruments.push({
          id,
          name: '',
          type: 'synth' as const,
          synthType: 'DeltaMusic1Synth' as const,
          effects: [],
          volume: -6,
          pan: 0,
          deltaMusic1: buildDM1Config(inst),
          ...(chipRam ? { uadeChipRam: chipRam } : {}),
        } as InstrumentConfig);
        continue;
      }

      const pcmUint8 = new Uint8Array(waveLen);
      for (let j = 0; j < waveLen; j++) {
        pcmUint8[j] = inst.sampleData[waveOffset + j] & 0xff;
      }

      // Store at PCM_BASE_RATE (8287 Hz) — Chrome requires ≥ 3000 Hz for decodeAudioData.
      // This waveform is used only for the instrument editor display; actual audio comes
      // from UADE via uadeEditableFileData injected by the routing layer.
      const synthInst = {
        ...createSamplerInstrument(id, '', pcmUint8, inst.volume, PCM_BASE_RATE, 0, waveLen),
        type: 'synth' as const,
        synthType: 'DeltaMusic1Synth' as const,
      } as InstrumentConfig;
      synthInst.deltaMusic1 = buildDM1Config(inst);
      // Played as a sampler, the wave takes the period below its notes' names.
      const wave = dm1WaveShift(synthInst.deltaMusic1);
      if (wave !== 0 && synthInst.metadata?.modPlayback) synthInst.metadata.modPlayback.relativeNote = -wave;
      if (chipRam) synthInst.uadeChipRam = chipRam;
      trackerInstruments.push(synthInst);

    } else {
      trackerInstruments.push({
        id,
        name: '',
        type: 'synth' as const,
        synthType: 'DeltaMusic1Synth' as const,
        effects: [],
        volume: -6,
        pan: 0,
        deltaMusic1: buildDM1Config(inst),
        ...(chipRam ? { uadeChipRam: chipRam } : {}),
      } as InstrumentConfig);
    }
  }
  // -- Build patterns -------------------------------------------------------
  //
  // DM1 plays all 4 channels independently, each with its own track pointer.
  // We zip the 4 channels into TrackerSong patterns (one per track position),
  // using loop wrapping for channels shorter than the longest.
  //
  // Track jump encoding (from CalculateFrequency in DeltaMusic10Worker.cs):
  //   entry.blockNumber == 0xFF && entry.transpose == -1 -> jump marker
  //   next entry: newPos = ((next.blockNumber << 8) | (byte)next.transpose) & 0x7FF
  //
  // First pass: resolve each channel's effective entry list and loop point.
  const effectiveEntries: DM1TrackEntry[][] = [];
  const loopPositions: number[] = [];

  for (let ch = 0; ch < 4; ch++) {
    const raw = tracks[ch];
    const resolved: DM1TrackEntry[] = [];
    let loopPos = 0;

    for (let j = 0; j < raw.length; j++) {
      const entry = raw[j];
      // Jump marker: blockNumber=0xFF and transpose byte=0xFF (signed -1)
      if (entry.blockNumber === 0xff && entry.transpose === -1) {
        // Next entry encodes the loop-back position
        if (j + 1 < raw.length) {
          const next = raw[j + 1];
          const jumpTarget = ((next.blockNumber << 8) | (next.transpose & 0xff)) & 0x7ff;
          loopPos = Math.min(jumpTarget, resolved.length > 0 ? resolved.length - 1 : 0);
        }
        break;
      }
      resolved.push(entry);
    }

    effectiveEntries.push(resolved);
    loopPositions.push(loopPos);
  }
  // A cell without an instrument plays the first one, as the stored 0 does.
  const waveOf = (instrument: number | undefined): number => {
    const inst = instruments[Math.max(1, instrument ?? 0) - 1];
    return inst ? dm1WaveShift({ isSample: inst.isSample, waveLength: inst.sampleLength }) : 0;
  };
  const maxTrackLen = Math.max(...effectiveEntries.map(t => t.length), 1);
  const trackerPatterns: Pattern[] = [];

  for (let pos = 0; pos < maxTrackLen; pos++) {
    const channelRows: TrackerCell[][] = [[], [], [], []];

    for (let ch = 0; ch < 4; ch++) {
      const chEntries = effectiveEntries[ch];
      const tLen = chEntries.length;

      if (tLen === 0) {
        for (let row = 0; row < 16; row++) {
          channelRows[ch].push({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
        }
        continue;
      }

      // Loop wrapping for channels shorter than maxTrackLen
      let trackPos = pos;
      if (trackPos >= tLen) {
        const loopStart = loopPositions[ch] < tLen ? loopPositions[ch] : 0;
        const loopSpan = tLen - loopStart;
        trackPos = loopSpan > 0
          ? loopStart + ((pos - loopStart) % loopSpan)
          : tLen - 1;
      }

      const entry = chEntries[trackPos];
      const blockIdx = entry.blockNumber;
      const block = blockIdx < blocks.length ? blocks[blockIdx] : null;
      for (let row = 0; row < 16; row++) {
        if (!block) {
          channelRows[ch].push({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
          continue;
        }

        const line = block[row];

        // The grid shows the typed DM1 note index; the player adds the channel transpose as a byte at play time
        // (the layout's playTranspose reports it).
        // Instrument is 0-based in DM1, 1-based in DEViLBOX; only set on a note trigger
        const instrId = (line.note !== 0 && line.instrument < 20) ? line.instrument + 1 : 0;
        const xmNote = dm1IndexToNote(line.note, waveOf(instrId));

        // -- Effect mapping (DM1 Effect enum -> XM effects) ----------------
        //   0x00 None
        //   0x01 SetSpeed       -> XM Fxx (set speed)
        //   0x02 SlideUp        -> XM 1xx (portamento up, period-based)
        //   0x03 SlideDown      -> XM 2xx (portamento down, period-based)
        //   0x04 SetFilter      -> no XM equivalent (Amiga LED filter toggle)
        //   0x05 SetVibratoWait -> no XM equivalent
        //   0x06 SetVibratoStep -> no XM equivalent
        //   0x07 SetVibratoLength -> no XM equivalent
        //   0x08 SetBendRate    -> no XM equivalent
        //   0x09 SetPortamento  -> XM 3xx (tone portamento to target note)
        //   0x0A SetVolume      -> XM Cxx (set channel volume, 0-64)
        //   0x0B-0x1E: set arpeggio/ADSR params -> no standard XM equivalent
        const { effTyp, eff } = dm1EffectToGrid(line.effect, line.effectArg);
        const effTyp2 = 0;
        const eff2 = 0;
        channelRows[ch].push({
          note: xmNote,
          instrument: instrId,
          volume: 0,
          effTyp,
          eff,
          effTyp2,
          eff2,
        });
      }
    }
    trackerPatterns.push({
      id: `pattern-${pos}`,
      name: `Position ${pos}`,
      length: 16,
      channels: channelRows.map((rows, ch) => ({
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        // Amiga hard stereo panning: LRRL
        pan: (ch === 0 || ch === 3) ? -50 : 50,
        instrumentId: null,
        color: null,
        rows,
      })),
      importMetadata: {
        sourceFormat: 'DM1',
        sourceFile: filename,
        importedAt: new Date().toISOString(),
        originalChannelCount: 4,
        originalPatternCount: numBlocks,
        originalInstrumentCount: instruments.filter(inst => inst.sampleLength > 0).length,
      },
    });
  }
  // Fallback: ensure at least one pattern exists
  if (trackerPatterns.length === 0) {
    trackerPatterns.push({
      id: 'pattern-0',
      name: 'Pattern 0',
      length: 16,
      channels: Array.from({ length: 4 }, (_, ch) => ({
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        pan: (ch === 0 || ch === 3) ? -50 : 50,
        instrumentId: null,
        color: null,
        rows: Array.from({ length: 16 }, () => ({
          note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
        })),
      })),
      importMetadata: {
        sourceFormat: 'DM1',
        sourceFile: filename,
        importedAt: new Date().toISOString(),
        originalChannelCount: 4,
        originalPatternCount: 0,
        originalInstrumentCount: 0,
      },
    });
  }
  const moduleName = filename.replace(/.[^/.]+$/, '');

  // The note byte an instrument plays a grid note with; 0 when its table has none.
  const byteFor = (note: number, instrument: number | undefined): number => {
    const wave = waveOf(instrument);
    const idx = noteToDM1Index(note, wave);
    return dm1IndexToNote(idx, wave) === note ? idx : 0;
  };

  // Build uadePatternLayout with getCellFileOffset for track/block indirection
  const uadePatternLayout: UADEPatternLayout = {
    formatId: 'deltaMusic1',
    patternDataFileOffset: blockDataFileOffset,
    bytesPerCell: 4,
    rowsPerPattern: 16,
    numChannels: 4,
    numPatterns: numBlocks,
    moduleSize: buffer.byteLength,
    encodeCell: (cell, stored) => encodeDeltaMusic1Cell(cell, stored, waveOf(cell.instrument)),
    decodeCell: (raw: Uint8Array): TrackerCell => {
      // byte[0] = instrument (0-based), byte[1] = note index, byte[2] = effect, byte[3] = effectArg
      const instrRaw = raw[0];
      const noteRaw  = raw[1];
      const dm1Eff   = raw[2];
      const dm1Arg   = raw[3];

      const instrument = instrRaw > 0 ? instrRaw + 1 : 0; // 0-based → 1-based
      // Named like the grid (DeltaMusic1Notes, without the track transpose,
      // which lives in the track, not the cell). Several bytes share a name
      // (71..83 all play 113), so the exact byte rides in the `period`
      // carrier, which encodeDeltaMusic1Cell writes back verbatim.
      const note = dm1IndexToNote(noteRaw, waveOf(instrument));

      // Store the DM1 effect command + argument VERBATIM (native raw codes), exactly as
      // encodeDeltaMusic1Cell writes them back (out[2]=effTyp, out[3]=eff). DM1's effect set
      // is format-specific and several commands (e.g. 0x06, 0x17) have no XM equivalent, so a
      // lossy DM1→XM remap here could not be inverted by the encoder and dropped those cells
      // on write-back. This codec is played by the dedicated DeltaMusic1Engine (raw file
      // bytes), not DEViLBOX's XM effect engine, so raw native codes are the correct
      // representation — this makes decode↔encode a byte-exact inverse (Tomy Tracker model).
      return { note, instrument, volume: 0, effTyp: dm1Eff, eff: dm1Arg, effTyp2: 0, eff2: 0, period: noteRaw };
    },
    // Instrument and effect edits over a stored line: the instrument byte (note rows only) and the effect pair, like a note edit.
    effectPatches: (pattern, row, channel, cell) => {
      const entry = trackEntryAt(pattern, channel);
      const line = entry && entry.blockNumber < blocks.length ? blocks[entry.blockNumber][row] : undefined;
      const patches: Array<[number, number]> = [];
      if (!entry || !line) return { patches, noteUnchanged: false };
      const at = blockDataFileOffset + entry.blockNumber * 64 + row * 4;
      const want = cell.instrument ?? 0;
      // Waves and samples name the same bytes differently: refuse a note its instrument cannot play.
      const note = cell.note ?? 0;
      if (isPitchedNote(note) && note !== dm1IndexToNote(line.note, waveOf(want)) && !byteFor(note, want)) {
        return { patches, noteUnchanged: false, refusal: `the Delta Music 1 player has no ${noteValueName(note)} for this instrument` };
      }
      const cur = line.note !== 0 && line.instrument < 20 ? line.instrument + 1 : 0;
      if (line.note !== 0 && want > 0 && want !== cur) patches.push([at, want - 1]);
      const g = dm1EffectToGrid(line.effect, line.effectArg);
      if ((cell.effTyp ?? 0) !== g.effTyp || (cell.eff ?? 0) !== g.eff) {
        const native = gridEffectToDm1(cell.effTyp ?? 0, cell.eff ?? 0);
        if (native) patches.push([at + 2, native[0]], [at + 3, native[1]]);
      }
      return { patches, noteUnchanged: false };
    },
    encodeOverStored: true,
    // A grid pattern is a song position; each channel plays a shared block, transposed by its track entry.
    propagateSharedCells: true,
    // Effects show XM-mapped and are not written back over a module cell (encoder), so they stay with the position.
    positionBoundFields: () => ['volume', 'effTyp', 'eff', 'effTyp2', 'eff2'],
    // The grid names the typed note byte; the player plays Periods[(note byte + transpose) & 0xff]. The table is
    // not one semitone per index (it skips 1016), so the stored byte rides exact in the `period` carrier. Null for a
    // note the instrument cannot play (A-0 of a sample, A-2 of a wave).
    storeNote: (_pattern, _row, _channel, gridNote, instrument): Partial<TrackerCell> | null => {
      const idx = byteFor(gridNote, instrument);
      return idx ? { period: idx } : null;
    },
    playedNote: (_pattern, _row, _channel, stored, instrument): number | null =>
      stored.period ? dm1IndexToNote(stored.period, waveOf(instrument)) || null : null,
    // The track entry's transpose the player adds to the note byte, in period-table index steps (not semitones);
    // never applied to the grid.
    playTranspose: (pattern: number, _row: number, channel: number): number => trackEntryAt(pattern, channel)?.transpose ?? 0,
    getCellFileOffset: (pattern: number, row: number, channel: number): number => {
      const entry = trackEntryAt(pattern, channel);
      if (!entry || entry.blockNumber >= numBlocks) return -1;
      // Each block = 64 bytes = 16 rows x 4 bytes
      return blockDataFileOffset + entry.blockNumber * 64 + row * 4;
    },
  };

  // The track entry a channel plays at a song position (loop wrapping as in the pattern build).
  function trackEntryAt(pattern: number, channel: number): DM1TrackEntry | undefined {
    const chEntries = effectiveEntries[channel];
    if (!chEntries || chEntries.length === 0) return undefined;
    let trackPos = pattern;
    const tLen = chEntries.length;
    if (trackPos >= tLen) {
      const loopStart = loopPositions[channel] < tLen ? loopPositions[channel] : 0;
      const loopSpan = tLen - loopStart;
      trackPos = loopSpan > 0
        ? loopStart + ((pattern - loopStart) % loopSpan)
        : tLen - 1;
    }
    return chEntries[trackPos];
  }

  return {
    name: moduleName,
    format: 'MOD' as TrackerFormat,
    patterns: trackerPatterns,
    instruments: trackerInstruments,
    songPositions: trackerPatterns.map((_, i) => i),
    songLength: trackerPatterns.length,
    restartPosition: 0,
    numChannels: 4,
    initialSpeed: 6,
    initialBPM: 125,
    linearPeriods: false,
    deltaMusic1FileData: buffer.slice(0) as ArrayBuffer,
    uadePatternLayout,
  };
}