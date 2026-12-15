/**
 * SF2Engine.ts
 *
 * Live-editing engine for SID Factory II songs.
 * Wraps C64SIDEngine (via websid backend) and provides:
 *   - Memory-mapped edits: translate sequence/instrument/order changes
 *     to direct C64 RAM writes so the driver plays them immediately
 *   - Flight recorder: capture SID registers ($D400-$D418) each frame
 *   - Sequence packing: convert SF2SeqEvent[] ↔ packed C64 memory format
 *
 * Architecture:
 *   Store edit → SF2Engine.writeXxx() → C64SIDEngine.writeRAM(addr, val)
 *   → websid WASM patches C64 memory → driver reads new data next frame
 *   → SID chip plays the change immediately
 */

import { C64SIDEngine, createC64SIDEngine } from '../C64SIDEngine';
import type {
  SF2MusicData,
  SF2DriverCommon,
  SF2Descriptor,
  SF2TableDef,
  SF2SeqEvent,
  SF2OrderEntry,
  SF2OrderList,
  SF2InstrumentData,
} from '@stores/useSF2Store';

// ── SID register snapshot (25 bytes per frame) ─────────────────────────

export interface SIDRegisterFrame {
  tick: number;
  regs: Uint8Array; // 25 bytes: $D400-$D418
}

// ── Flight Recorder ────────────────────────────────────────────────────

const FLIGHT_RECORDER_SIZE = 2048; // frames (~40 seconds at 50Hz PAL)

export class SF2FlightRecorder {
  private frames: SIDRegisterFrame[] = [];
  private tick = 0;

  /** Capture current SID register state */
  capture(engine: C64SIDEngine): void {
    const regs = engine.readRAMBlock(0xD400, 25);
    if (!regs) return;
    this.frames.push({ tick: this.tick++, regs: new Uint8Array(regs) });
    if (this.frames.length > FLIGHT_RECORDER_SIZE) {
      this.frames.shift();
    }
  }

  /** Get last N frames */
  getFrames(count?: number): SIDRegisterFrame[] {
    if (!count) return [...this.frames];
    return this.frames.slice(-count);
  }

  /** Get latest frame */
  getLatest(): SIDRegisterFrame | null {
    return this.frames.length > 0 ? this.frames[this.frames.length - 1] : null;
  }

  /** Clear all captured frames */
  clear(): void {
    this.frames = [];
    this.tick = 0;
  }

  get length(): number { return this.frames.length; }
}

// ── Sequence Packer ────────────────────────────────────────────────────

/**
 * Pack expanded SF2SeqEvent[] back into the compact C64 memory format.
 * Format per event: [command >= 0xC0?] [instrument >= 0xA0?] [duration >= 0x80?] <note 0x00-0x7F>
 * Terminated by 0x7F.
 */
export function packSequence(events: SF2SeqEvent[]): Uint8Array {
  const bytes: number[] = [];
  let i = 0;
  let lastDuration = -1;

  while (i < events.length) {
    const ev = events[i];

    // Skip orphan duration fill rows (shouldn't normally occur but be safe)
    if (ev.instrument === 0x80 && ev.command === 0x80 && (ev.note === 0 || ev.note === 0x7E)) {
      i++;
      continue;
    }

    // Count hold/rest rows following this event to determine duration
    let duration = 0;
    let j = i + 1;
    while (j < events.length && duration < 15) {
      const next = events[j];
      if (next.instrument !== 0x80 || next.command !== 0x80) break;
      if (ev.note !== 0x00) {
        if (next.note !== 0x7E) break;
      } else {
        if (next.note !== 0x00) break;
      }
      duration++;
      j++;
    }

    const isTie = ev.instrument === 0x90;

    // Command byte (1-based → 0xC0 + (cmd-1))
    if (ev.command > 0 && ev.command < 0x80) {
      bytes.push(0xC0 + (ev.command - 1));
    }

    // Instrument byte (1-based → 0xA0 + (inst-1)), skip ties
    if (ev.instrument > 0 && ev.instrument < 0x80) {
      bytes.push(0xA0 + (ev.instrument - 1));
    }

    // Duration byte — only emit when duration changes OR tie flag set
    // (matches original Pack() optimization: `if (lastDuration != duration || bTieNote)`)
    if (lastDuration !== duration || isTie) {
      bytes.push(0x80 | duration | (isTie ? 0x10 : 0x00));
      lastDuration = duration;
    }

    // Note byte (always present)
    bytes.push(ev.note & 0x7F);

    i = i + 1 + duration;
  }

  // End-of-sequence marker
  bytes.push(0x7F);

  return new Uint8Array(bytes);
}

// ── Order List Packer ──────────────────────────────────────────────────

/**
 * Pack an SF2 order list into the compact C64 format.
 * Format: [transpose>=0x80]? <seqIdx>  ... terminated by 0xFE (no loop) or 0xFF <packedLoopOffset>
 *
 * Key detail from original: loop byte is the PACKED DATA OFFSET, not the entry index.
 * Also, transpose is always emitted at the loop target entry (even if unchanged).
 */
export function packOrderList(ol: { entries: SF2OrderEntry[]; loopIndex: number; hasLoop: boolean }): Uint8Array {
  const bytes: number[] = [];
  let prevTranspose = 0;
  let packedLoopOffset = 0;

  for (let i = 0; i < ol.entries.length; i++) {
    const entry = ol.entries[i];

    // At loop target, always emit transpose (and record offset)
    if (ol.hasLoop && i === ol.loopIndex) {
      packedLoopOffset = bytes.length;
      bytes.push(entry.transpose);
      prevTranspose = entry.transpose;
    } else if (entry.transpose >= 0x80 && entry.transpose !== prevTranspose) {
      bytes.push(entry.transpose);
      prevTranspose = entry.transpose;
    }
    bytes.push(entry.seqIdx & 0x7F);
  }

  if (ol.hasLoop) {
    bytes.push(0xFF);
    bytes.push(packedLoopOffset & 0xFF);
  } else {
    bytes.push(0xFE);
  }

  return new Uint8Array(bytes);
}

/**
 * Unpack a sequence from C64 memory into SF2SeqEvent[].
 * Mirrors the parser's readSequence but works on live C64 RAM.
 */
export function unpackSequence(mem: Uint8Array | ((addr: number) => number), startAddr: number): SF2SeqEvent[] {
  const read = typeof mem === 'function' ? mem : (addr: number) => mem[addr];
  const events: SF2SeqEvent[] = [];
  let i = startAddr;
  let duration = 0; // persists: the packer only writes a duration byte when it changes

  while (i < 0x10000 && events.length < 1024) {
    let value = read(i++);
    if (value === 0x7F) break;

    let eventCmd = 0;
    let eventInst = 0;

    // Command byte (>= 0xC0)
    if (value >= 0xC0) {
      eventCmd = (value & 0x3F) + 1;
      value = read(i++);
      if (value === 0x7F) break;
    }

    // Instrument byte (>= 0xA0, < 0xC0)
    if (value >= 0xA0 && value < 0xC0) {
      eventInst = (value & 0x1F) + 1;
      value = read(i++);
      if (value === 0x7F) break;
    }

    // Duration byte (>= 0x80, < 0xA0)
    let tieNote = false;
    if (value >= 0x80 && value < 0xA0) {
      duration = value & 0x0F;
      tieNote = (value & 0x10) !== 0;
      value = read(i++);
      if (value === 0x7F) break;
    }

    const note = value;
    events.push({
      note,
      instrument: tieNote ? 0x90 : eventInst,
      command: eventCmd,
    });

    // Fill duration rows: tie (0x7E) if note was non-zero, rest (0x00) if rest
    for (let d = 0; d < duration; d++) {
      events.push({
        note: note !== 0x00 ? 0x7E : 0x00,
        instrument: 0x80,
        command: 0x80,
      });
    }
  }

  return events;
}

// ── SF2 File Exporter ─────────────────────────────────────────────────

export interface SF2ExportOptions {
  rawFileData: Uint8Array;
  loadAddress: number;
  descriptor: SF2Descriptor;
  driverCommon: SF2DriverCommon;
  musicData: SF2MusicData;
  tableDefs: SF2TableDef[];
  instrumentDescriptions: string[];
  c64Memory: Uint8Array;
  sequences: Map<number, SF2SeqEvent[]>;
  orderLists: SF2OrderList[];
  instruments: SF2InstrumentData[];
}

/**
 * Export an SF2 file as a C64 PRG with embedded driver.
 *
 * Strategy: start from the original rawFileData (which preserves the driver binary
 * and all header blocks exactly), then patch the mutable music data regions in the
 * C64 memory image (sequences, order lists, instrument/table data) and rewrite
 * those regions back into the PRG.
 *
 * This preserves the driver binary, header structure, and any data we don't edit.
 */
export function exportSF2File(opts: SF2ExportOptions): Uint8Array {
  return writeSF2File(opts).data;
}

const sameEvents = (a: SF2SeqEvent[], b: SF2SeqEvent[]): boolean =>
  a.length === b.length && a.every((e, i) => e.note === b[i].note && e.instrument === b[i].instrument && e.command === b[i].command);

/**
 * Write only what was edited: a sequence whose events differ from the loaded file's, an order list whose packed
 * bytes differ, an instrument byte that differs. Everything else keeps the loaded bytes, so an unedited song comes
 * back byte-identical. A sequence or order list that packs past its slot (sequenceSize / orderListSize) is not
 * written - it would overrun its neighbour - and is reported in skipped.
 */
export function writeSF2File(opts: SF2ExportOptions): { data: Uint8Array; skipped: string[] } {
  const {
    rawFileData, loadAddress, musicData, c64Memory,
    sequences, orderLists, tableDefs, instruments,
  } = opts;
  const skipped: string[] = [];

  // The loaded file's memory image: the reference every edit is diffed against.
  const orig = new Uint8Array(0x10000);
  orig.set(rawFileData.subarray(2, 2 + Math.min(rawFileData.length - 2, 0x10000 - loadAddress)), loadAddress);
  // Edited memory (table edits land here directly).
  const mem = new Uint8Array(c64Memory);

  for (const [seqIdx, events] of sequences) {
    if (seqIdx >= musicData.sequenceCount) continue;
    const seqAddr = mem[musicData.sequencePtrsLo + seqIdx] | (mem[musicData.sequencePtrsHi + seqIdx] << 8);
    if (seqAddr === 0) continue;
    if (sameEvents(unpackSequence(orig, seqAddr), events)) continue;
    const packed = packSequence(events);
    if (musicData.sequenceSize > 0 && packed.length > musicData.sequenceSize) { skipped.push(`sequence ${seqIdx}`); continue; }
    mem.set(packed, seqAddr);
  }

  for (let t = 0; t < orderLists.length && t < musicData.trackCount; t++) {
    const olAddr = mem[musicData.orderListPtrsLo + t] | (mem[musicData.orderListPtrsHi + t] << 8);
    if (olAddr === 0) continue;
    const packed = packOrderList(orderLists[t]);
    if (packed.every((b, i) => orig[olAddr + i] === b)) continue;
    if (musicData.orderListSize > 0 && packed.length > musicData.orderListSize) { skipped.push(`order list ${t + 1}`); continue; }
    mem.set(packed, olAddr);
  }

  // Instrument rows (table is column-major, as writeInstrumentByte addresses it); only bytes that differ from the loaded file.
  const instrTable = tableDefs.find(t => t.type === 0x80);
  if (instrTable) {
    for (let i = 0; i < instruments.length && i < instrTable.rowCount; i++) {
      const raw = instruments[i].rawBytes;
      for (let b = 0; b < Math.min(raw.length, instrTable.columnCount); b++) {
        const addr = instrTable.address + b * instrTable.rowCount + i;
        if (raw[b] !== orig[addr]) mem[addr] = raw[b];
      }
    }
  }

  // Rebuild the PRG: the 2-byte load address, then the memory region the file covered.
  const prg = new Uint8Array(rawFileData.length);
  prg[0] = loadAddress & 0xFF;
  prg[1] = (loadAddress >> 8) & 0xFF;
  prg.set(mem.subarray(loadAddress, loadAddress + rawFileData.length - 2), 2);
  return { data: prg, skipped };
}

// ── Play from position (F2 / Shift+F2 / Ctrl+F2) ───────────────────────

/** Per-track driver state poked after init; IDriverArchitecture::PlayMarkerInfo. */
export interface SF2PlaybackIndices {
  orderListIndex: number;
  currentSequence: number;
  currentTranspose: number;
  sequenceIndex: number;
  currentSequenceEventDuration: number;
  tickCounter: number;
  nextInstrument: number;
  sequenceInUse: boolean;
}

type ReadByte = (addr: number) => number;

function readPacked(read: ReadByte, addr: number, isEnd: (b: number) => boolean, extra = 0): number[] {
  const out: number[] = [];
  for (let a = addr; a < 0x10000 && out.length < 0x1000; a++) {
    const b = read(a);
    out.push(b);
    if (isEnd(b)) {
      for (let k = 1; k <= extra; k++) out.push(read(a + k));
      break;
    }
  }
  return out;
}

/**
 * Driver state for every track when playback starts at an absolute event position (row from song start).
 * Port of ComponentTrack::ComputePlaybackStateFromEventPosition (component_track.cpp:875) with
 * GetEventPosDetails, DataSourceOrderList::GetIndexInPackedData and
 * DataSourceSequence::GetEventPositionInPackedData, read from the packed data in C64 RAM.
 * Null when any track has no valid state (the original then skips the post-init and plays from the top).
 */
export function computeSF2PlaybackIndices(read: ReadByte, music: SF2MusicData, eventPos: number): SF2PlaybackIndices[] | null {
  const seqBytes = (seq: number): number[] => {
    const addr = read(music.sequencePtrsLo + seq) | (read(music.sequencePtrsHi + seq) << 8);
    return readPacked(read, addr, (b) => b === 0x7F);
  };
  const result: SF2PlaybackIndices[] = [];

  for (let t = 0; t < music.trackCount; t++) {
    const olAddr = read(music.orderListPtrsLo + t) | (read(music.orderListPtrsHi + t) << 8);
    const ol = readPacked(read, olAddr, (b) => b >= 0xFE, 1);

    // Unpacked entries: sequence per order index, and the packed-data offset of each sequence byte
    const entrySeq: number[] = [];
    const entryAt: number[] = [];
    let loopOffset = -1;
    for (let i = 0; i < ol.length; i++) {
      if (ol[i] >= 0xFE) { if (ol[i] === 0xFF) loopOffset = ol[i + 1]; break; }
      if (ol[i] < 0x80) { entrySeq.push(ol[i]); entryAt.push(i); }
    }
    const lengths = entrySeq.map((seq) => unpackSequence(read, read(music.sequencePtrsLo + seq) | (read(music.sequencePtrsHi + seq) << 8)).length);

    // GetEventPosDetails: wrap positions past the end into the loop, then find order index + row
    let pos = eventPos;
    const maxPos = lengths.reduce((a, b) => a + b, 0);
    if (pos >= maxPos && maxPos > 0) {
      const loopEntry = entryAt.findIndex((at) => at >= loopOffset);
      const loopPos = loopEntry < 0 ? 0 : lengths.slice(0, loopEntry).reduce((a, b) => a + b, 0);
      const loopSize = maxPos - loopPos;
      if (loopSize > 0) pos -= Math.floor((pos - loopPos) / loopSize) * loopSize;
    }
    let orderIdx = -1;
    let row = 0;
    for (let i = 0, start = 0; i < lengths.length; start += lengths[i], i++) {
      if (pos >= start && pos < start + lengths[i]) { orderIdx = i; row = pos - start; break; }
    }
    if (orderIdx < 0) return null;

    // GetIndexInPackedData: next order-list read offset (loop target when the next byte is the loop mark)
    let transpose = 0;
    for (let i = 0; i < entryAt[orderIdx]; i++) if (ol[i] >= 0x80) transpose = (((ol[i] & 0x7F) - 0x20) & 0xFF);
    const at = entryAt[orderIdx];
    const orderListIndex = ol[at + 1] === 0xFF ? ol[at + 2] : at + 1;
    const sequence = entrySeq[orderIdx];

    // GetEventPositionInPackedData
    const data = seqBytes(sequence);
    let ep = 0;
    let index = 0;
    let duration = 0;
    let instrument = 0;
    let found: SF2PlaybackIndices | null = null;
    while (index < data.length) {
      if (ep >= row) {
        found = {
          orderListIndex, currentSequence: sequence, currentTranspose: transpose,
          sequenceIndex: index, currentSequenceEventDuration: duration, tickCounter: ep - row,
          nextInstrument: instrument, sequenceInUse: data[index] !== 0x7F,
        };
        break;
      }
      while (index < data.length && data[index] >= 0x80) {
        if (data[index] < 0xA0) duration = data[index] & 0x0F;
        else if (data[index] < 0xC0) instrument = data[index];
        index++;
      }
      ep += duration + 1;
      index++;
    }
    if (!found) return null;

    // No instrument yet in this sequence: the last one set in an earlier order-list sequence
    for (let i = orderIdx - 1; i >= 0 && found.nextInstrument === 0; i--) {
      const prev = seqBytes(entrySeq[i]);
      for (let k = prev.length - 1; k >= 0; k--) {
        if ((prev[k] & 0xE0) === 0xA0) { found.nextInstrument = prev[k]; break; }
      }
    }
    result.push(found);
  }
  return result;
}

/** Event position the next SF2Engine.play() starts from (consumed once); null plays from the top. */
let pendingPlayFromEventPos: number | null = null;
export function queueSF2PlayFrom(eventPos: number | null): void {
  pendingPlayFromEventPos = eventPos;
}

// ── SF2 Engine ─────────────────────────────────────────────────────────

export class SF2Engine {
  private sidEngine: C64SIDEngine;
  private descriptor: SF2Descriptor | null = null;
  private driverCommonData: SF2DriverCommon | null = null;
  private musicData: SF2MusicData | null = null;
  private tableDefs: SF2TableDef[] = [];
  private loadAddr = 0;
  private initialized = false;
  readonly flightRecorder = new SF2FlightRecorder();

  // rAF-based flight recorder capture
  private captureRAFId = 0;
  private positionPollId = 0;
  private capturing = false;
  private unsubscribeSidModel: (() => void) | null = null;

  constructor(sidData: Uint8Array) {
    this.sidEngine = createC64SIDEngine(sidData);
  }

  /** Configure the driver memory layout (call after parsing) */
  setDriverInfo(opts: {
    descriptor: SF2Descriptor;
    driverCommon: SF2DriverCommon;
    musicData: SF2MusicData;
    tableDefs: SF2TableDef[];
    loadAddress: number;
  }): void {
    this.descriptor = opts.descriptor;
    this.driverCommonData = opts.driverCommon;
    this.musicData = opts.musicData;
    this.tableDefs = opts.tableDefs;
    this.loadAddr = opts.loadAddress;
  }

  /** Initialize the underlying SID engine */
  async init(audioContext: AudioContext, destination?: AudioNode): Promise<void> {
    // The SF2 toolbar model is what SID Settings 'auto' plays (dynamic import: the store imports this file).
    const { useSF2Store } = await import('@stores/useSF2Store');
    this.sidEngine.setAutoChipModel(useSF2Store.getState().sidModel);
    await this.sidEngine.init(audioContext, destination);
    this.unsubscribeSidModel?.();
    this.unsubscribeSidModel = useSF2Store.subscribe((state, prev) => {
      if (state.sidModel !== prev.sidModel) this.sidEngine.setAutoChipModel(state.sidModel);
    });
    this.initialized = true;

    // Verify websid memory access
    if (!this.sidEngine.hasWriteAccess()) {
      console.warn('[SF2Engine] Backend does not support memory writes — live editing disabled');
    }
  }

  /** Start playback */
  async play(): Promise<void> {
    if (!this.initialized) throw new Error('SF2Engine not initialized');
    const from = pendingPlayFromEventPos;
    pendingPlayFromEventPos = null;
    await this.sidEngine.play(from === null ? undefined : () => this.postInitSetPlaybackIndices(from));
    this.startCapture();
  }

  /** DriverArchitectureSidFactory2::PostInitSetPlaybackIndices (driver_architecture_sidfactory2.cpp:29). */
  private postInitSetPlaybackIndices(eventPos: number): void {
    const dc = this.driverCommonData;
    const music = this.musicData;
    if (!dc || !music) return;
    const info = computeSF2PlaybackIndices((a) => this.readRAM(a) ?? 0, music, eventPos);
    if (!info) return;
    info.forEach((p, i) => {
      this.writeRAM(dc.orderListIndexAddress + i, p.orderListIndex);
      this.writeRAM(dc.sequenceIndexAddress + i, p.sequenceIndex);
      this.writeRAM(dc.tickCounterAddress + i, p.tickCounter);
      this.writeRAM(dc.currentSequenceAddress + i, p.currentSequence);
      this.writeRAM(dc.currentTransposeAddress + i, p.currentTranspose);
      this.writeRAM(dc.currentSeqEventDurationAddress + i, p.currentSequenceEventDuration);
      this.writeRAM(dc.sequenceInUseAddress + i, p.sequenceInUse ? 1 : 0);
      if (p.nextInstrument >= 0x80) this.writeRAM(dc.nextInstrumentAddress + i, p.nextInstrument);
    });
  }

  /** Stop playback */
  stop(): void {
    this.stopCapture();
    this.sidEngine.stop();
  }

  /** Pause */
  pause(): void {
    this.sidEngine.pause();
  }

  /** Resume */
  resume(): void {
    this.sidEngine.resume();
  }

  /** Check if playing */
  isPlaying(): boolean {
    return this.sidEngine.isPlaying();
  }

  // ── C64 Memory Access ──────────────────────────────────────────────────

  /** Read a byte from emulated C64 RAM */
  readRAM(address: number): number | null {
    return this.sidEngine.readRAM(address);
  }

  /** Write a byte to emulated C64 RAM (live patching) */
  writeRAM(address: number, value: number): boolean {
    return this.sidEngine.writeRAM(address, value);
  }

  /** Read a block of bytes */
  readRAMBlock(address: number, length: number): Uint8Array | null {
    return this.sidEngine.readRAMBlock(address, length);
  }

  /** Write a block of bytes */
  writeRAMBlock(address: number, data: Uint8Array): boolean {
    return this.sidEngine.writeRAMBlock(address, data);
  }

  /** Check if live editing is available */
  get canEdit(): boolean {
    return this.initialized && this.sidEngine.hasWriteAccess();
  }

  // ── High-Level Edit Operations ─────────────────────────────────────────

  /**
   * Write an instrument byte to C64 RAM.
   * Looks up the instrument table address from tableDefs.
   */
  writeInstrumentByte(instIdx: number, byteOffset: number, value: number): boolean {
    const instTable = this.tableDefs.find(t => t.type === 0x80);
    if (!instTable || !this.canEdit) return false;

    // Instrument table is column-major: each column is contiguous in memory
    // addr + (column * rowCount) + instIdx
    const addr = instTable.address + (byteOffset * instTable.rowCount) + instIdx;
    return this.writeRAM(addr, value);
  }

  /**
   * Write a command table byte to C64 RAM.
   */
  writeCommandByte(cmdIdx: number, byteOffset: number, value: number): boolean {
    const cmdTable = this.tableDefs.find(t => t.type === 0x81);
    if (!cmdTable || !this.canEdit) return false;

    const addr = cmdTable.address + (byteOffset * cmdTable.rowCount) + cmdIdx;
    return this.writeRAM(addr, value);
  }

  /**
   * Write to a generic driver table.
   */
  writeTableByte(tableId: number, row: number, col: number, value: number): boolean {
    const table = this.tableDefs.find(t => t.id === tableId);
    if (!table || !this.canEdit) return false;

    // Column-major layout (default for SF2 driver tables)
    const addr = table.address + (col * table.rowCount) + row;
    return this.writeRAM(addr, value);
  }

  /**
   * Write a packed sequence to C64 RAM.
   * The sequence is packed from events and written starting at the sequence's
   * memory address (looked up from sequence pointer tables).
   *
   * IMPORTANT: The packed size must not exceed the original allocation.
   * If it does, this returns false (no write).
   */
  writeSequence(seqIdx: number, events: SF2SeqEvent[]): boolean {
    if (!this.musicData || !this.canEdit) return false;

    // Get sequence address from pointer tables
    const loAddr = this.musicData.sequencePtrsLo + seqIdx;
    const hiAddr = this.musicData.sequencePtrsHi + seqIdx;
    const lo = this.readRAM(loAddr);
    const hi = this.readRAM(hiAddr);
    if (lo === null || hi === null) return false;
    const seqAddr = lo | (hi << 8);
    if (seqAddr === 0) return false;

    // Calculate max available space (distance to next sequence or end)
    const maxSize = this.getSequenceMaxSize(seqIdx);
    const packed = packSequence(events);
    if (packed.length > maxSize) {
      console.warn(`[SF2Engine] Packed sequence ${seqIdx} (${packed.length}B) exceeds available space (${maxSize}B)`);
      return false;
    }

    return this.writeRAMBlock(seqAddr, packed);
  }

  /**
   * Write an order list entry (sequence index + transposition).
   */
  writeOrderEntry(track: number, pos: number, entry: SF2OrderEntry): boolean {
    if (!this.musicData || !this.canEdit) return false;

    // Order list base addresses per track
    const olPtrLo = this.readRAM(this.musicData.orderListPtrsLo + track);
    const olPtrHi = this.readRAM(this.musicData.orderListPtrsHi + track);
    if (olPtrLo === null || olPtrHi === null) return false;
    const olAddr = olPtrLo | (olPtrHi << 8);

    // Each entry in the order list: [transpose_byte] [sequence_index]
    // But in SF2 format, transposition bytes are >= 0x80 and precede the seqIdx
    // This is a simplified write — for full implementation, we need to handle
    // the variable-length order list encoding properly
    // For now, write the raw bytes at the computed position
    let writePos = olAddr;
    for (let i = 0; i < pos; i++) {
      const b = this.readRAM(writePos);
      if (b === null) return false;
      if (b >= 0x80 && b < 0xFE) {
        writePos++; // skip transposition byte
      }
      writePos++; // skip sequence index byte
    }

    // Write transposition if non-zero
    if (entry.transpose >= 0x80) {
      this.writeRAM(writePos++, entry.transpose);
    }
    return this.writeRAM(writePos, entry.seqIdx);
  }

  // ── Note Trigger (live preview) ────────────────────────────────────────

  /**
   * Play a test note by poking the driver's note trigger addresses.
   * Mirrors SF2 native editor's screen_edit.cpp note input mechanism.
   *
   * @param track Which track/channel (0-based)
   * @param note Note value (SF2 note encoding, e.g., 0x30 = C-4)
   * @param instrument Instrument index (0-based)
   * @param command Optional command index (0-based, -1 for no command)
   */
  playTestNote(track: number, note: number, instrument: number, command = -1): boolean {
    const dc = this.driverCommonData;
    if (!dc || !this.musicData || !this.canEdit) return false;

    const trackCount = this.musicData.trackCount;
    const syncValue = dc.noteEventTriggerSyncValue;

    // Hold tempo counter away from updating sequences
    this.writeRAM(dc.tempoCounterAddress, 0x0F);

    for (let i = 0; i < trackCount; i++) {
      if (i === track) {
        // Target track: set note + instrument + optional command
        this.writeRAM(dc.nextNoteAddress + i, note & 0xFF);
        this.writeRAM(dc.nextInstrumentAddress + i, (instrument & 0x7F) | 0x80);
        if (command >= 0) {
          this.writeRAM(dc.nextCommandAddress + i, (command & 0x7F) | 0x80);
        }
        this.writeRAM(dc.nextNoteIsTiedAddress + i, 0); // not tied
        this.writeRAM(dc.triggerSyncAddress + i, syncValue);
      } else {
        // Other tracks: silence (tied rest)
        this.writeRAM(dc.nextNoteAddress + i, 0);
        this.writeRAM(dc.nextNoteIsTiedAddress + i, 1);
        this.writeRAM(dc.triggerSyncAddress + i, syncValue);
      }
    }

    return true;
  }

  /**
   * Release a test note (set note to 0 = rest).
   */
  releaseTestNote(_track: number): boolean {
    const dc = this.driverCommonData;
    if (!dc || !this.musicData || !this.canEdit) return false;

    const trackCount = this.musicData.trackCount;
    const syncValue = dc.noteEventTriggerSyncValue;

    for (let i = 0; i < trackCount; i++) {
      this.writeRAM(dc.nextNoteAddress + i, 0);
      this.writeRAM(dc.nextNoteIsTiedAddress + i, 1);
      this.writeRAM(dc.triggerSyncAddress + i, syncValue);
    }

    return true;
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  /** Get max bytes available for a sequence (distance to next sequence) */
  private getSequenceMaxSize(seqIdx: number): number {
    if (!this.musicData) return 256;

    const getSeqAddr = (idx: number): number => {
      const lo = this.readRAM(this.musicData!.sequencePtrsLo + idx);
      const hi = this.readRAM(this.musicData!.sequencePtrsHi + idx);
      if (lo === null || hi === null) return 0;
      return lo | (hi << 8);
    };

    const thisAddr = getSeqAddr(seqIdx);
    if (thisAddr === 0) return 256;

    // Find next higher sequence address
    let nextAddr = 0xFFFF;
    for (let i = 0; i < this.musicData.sequenceCount; i++) {
      if (i === seqIdx) continue;
      const addr = getSeqAddr(i);
      if (addr > thisAddr && addr < nextAddr) {
        nextAddr = addr;
      }
    }

    return nextAddr === 0xFFFF ? 256 : nextAddr - thisAddr;
  }

  // ── SID Register Reading ──────────────────────────────────────────────

  /** Read all 25 SID registers ($D400-$D418) */
  readSIDRegisters(): Uint8Array | null {
    return this.readRAMBlock(0xD400, 25);
  }

  /** Read SID voice registers for a specific voice (0-2) */
  readSIDVoice(voice: number): {
    freqLo: number; freqHi: number;
    pwLo: number; pwHi: number;
    control: number;
    ad: number; sr: number;
  } | null {
    const base = 0xD400 + voice * 7;
    const regs = this.readRAMBlock(base, 7);
    if (!regs) return null;
    return {
      freqLo: regs[0], freqHi: regs[1],
      pwLo: regs[2], pwHi: regs[3],
      control: regs[4],
      ad: regs[5], sr: regs[6],
    };
  }

  // ── Flight Recorder Capture ───────────────────────────────────────────

  /** Start capturing SID registers each animation frame */
  private startCapture(): void {
    if (this.capturing) return;
    this.capturing = true;

    // Import FormatPlaybackState for pattern follow
    let setRow: ((row: number) => void) | null = null;
    let setPlaying: ((playing: boolean) => void) | null = null;
    let setRowDuration: ((ms: number) => void) | null = null;
    let sf2StoreReady = false;
    let sf2SetPlaying: ((p: boolean) => void) | null = null;
    let sf2UpdatePos: ((pos: { row: number; songPos: number }) => void) | null = null;

    import('@/engine/FormatPlaybackState').then(mod => {
      setRow = mod.setFormatPlaybackRow;
      setPlaying = mod.setFormatPlaybackPlaying;
      setRowDuration = mod.setFormatPlaybackRowDuration;
      setPlaying!(true);
    });
    import('@stores/useSF2Store').then(mod => {
      const store = mod.useSF2Store.getState();
      sf2SetPlaying = store.setPlaying;
      sf2UpdatePos = store.updatePlaybackPos;
      sf2StoreReady = true;
      sf2SetPlaying!(true);
    });

    // Flight recorder: capture SID registers at display rate (rAF)
    const captureTick = () => {
      if (!this.capturing) return;
      this.flightRecorder.capture(this.sidEngine);
      this.captureRAFId = requestAnimationFrame(captureTick);
    };
    this.captureRAFId = requestAnimationFrame(captureTick);

    // Position detection — hook into onaudioprocess (audio-clock driven).
    //
    // GT Ultra has perfect scroll because position comes from AudioWorklet
    // process() — fired by the audio clock, zero JS timer jitter. SF2 uses
    // ScriptProcessorNode instead of AudioWorklet, but onaudioprocess is
    // equally audio-clock-driven. We wrap it to read position immediately
    // after each buffer fill, just like GT Ultra's worklet posts position
    // after each process() call.
    //
    // This is called from startCapture() which runs AFTER await play(),
    // so _producerNode is guaranteed to exist.
    let lastSeqRow = -1;
    let lastOrderIdx = -1;
    let lastDuration = -1;
    const PAL_TICK_MS = 20; // PAL frame: 50Hz = 20ms per tick

    const checkPosition = () => {
      if (!this.capturing || !setRow || !this.driverCommonData) return;

      const dc = this.driverCommonData;

      // Read current event duration (ticks per row) from driver
      const eventDuration = this.readRAM(dc.currentSeqEventDurationAddress) ?? 0;
      if (setRowDuration && eventDuration > 0 && eventDuration !== lastDuration) {
        lastDuration = eventDuration;
        setRowDuration(eventDuration * PAL_TICK_MS);
      }

      const seqRow = this.readRAM(dc.sequenceIndexAddress) ?? 0;
      const orderIdx = this.readRAM(dc.orderListIndexAddress) ?? 0;
      const rowChanged = seqRow !== lastSeqRow;
      const orderChanged = orderIdx !== lastOrderIdx;

      if (rowChanged) {
        lastSeqRow = seqRow;
        setRow(seqRow);
      }
      if (sf2StoreReady && (rowChanged || orderChanged)) {
        lastOrderIdx = orderIdx;
        sf2UpdatePos!({ row: seqRow, songPos: orderIdx });
      }
      lastOrderIdx = orderIdx;
    };

    // Hook onaudioprocess — fires at audio clock rate (~43Hz with 1024 buffer)
    this.sidEngine.setAfterProcessCallback(checkPosition);

    // Safety: if onaudioprocess hook fails, fall back to setInterval
    let callbackFired = false;
    const origCheck = checkPosition;
    const monitoredCheck = () => {
      callbackFired = true;
      origCheck();
    };
    this.sidEngine.setAfterProcessCallback(monitoredCheck);
    setTimeout(() => {
      if (!callbackFired && this.capturing) {
        console.warn('[SF2] onaudioprocess callback NOT firing — falling back to setInterval');
        this.positionPollId = window.setInterval(checkPosition, 16);
      } else {
        // Re-install without monitor wrapper
        this.sidEngine.setAfterProcessCallback(checkPosition);
      }
    }, 500);
  }

  /** Stop capturing */
  private stopCapture(): void {
    this.capturing = false;
    if (this.captureRAFId) {
      cancelAnimationFrame(this.captureRAFId);
      this.captureRAFId = 0;
    }
    if (this.positionPollId) {
      clearInterval(this.positionPollId);
      this.positionPollId = 0;
    }
    this.sidEngine.removeAfterProcessCallback();
    // Clear playback state
    import('@/engine/FormatPlaybackState').then(mod => {
      mod.setFormatPlaybackPlaying(false);
    });
    import('@stores/useSF2Store').then(mod => {
      mod.useSF2Store.getState().setPlaying(false);
    });
  }

  // ── Accessors ─────────────────────────────────────────────────────────

  get engine(): C64SIDEngine { return this.sidEngine; }
  get driverName(): string { return this.descriptor?.driverName ?? 'Unknown'; }
  get driverVersion(): string {
    if (!this.descriptor) return '?';
    return `v${this.descriptor.versionMajor}.${String(this.descriptor.versionMinor).padStart(2, '0')}`;
  }
  get trackCount(): number { return this.musicData?.trackCount ?? 3; }
  get tables(): SF2TableDef[] { return this.tableDefs; }
  get driverCommon(): SF2DriverCommon | null { return this.driverCommonData; }
  get loadAddress(): number { return this.loadAddr; }

  /** Connect audio output to a new destination */
  connectTo(destination: AudioNode): void {
    this.sidEngine.connectTo(destination);
  }

  /** Get the output gain node for mixer routing */
  getOutputNode(): GainNode | null {
    return this.sidEngine.getOutputNode();
  }

  /** Set master volume */
  setMasterVolume(volume: number): void {
    this.sidEngine.setMasterVolume(volume);
  }

  /** Set voice mute mask */
  setMuteMask(mask: number): void {
    this.sidEngine.setMuteMask(mask);
  }

  /** Dispose and cleanup */
  dispose(): void {
    this.unsubscribeSidModel?.();
    this.unsubscribeSidModel = null;
    this.stopCapture();
    this.flightRecorder.clear();
    this.sidEngine.dispose();
    this.initialized = false;
  }
}

/** Factory function */
export function createSF2Engine(sidData: Uint8Array): SF2Engine {
  return new SF2Engine(sidData);
}
