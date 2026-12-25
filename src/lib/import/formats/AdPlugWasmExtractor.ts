/**
 * AdPlugWasmExtractor.ts — Extract editable pattern/instrument data from AdPlug WASM
 *
 * Supports two extraction modes:
 *   1. Native extraction — for formats with grid-based pattern data (CmodPlayer,
 *      ChscPlayer, Cs3mPlayer, CpisPlayer, CldsPlayer, CxadbmfPlayer)
 *   2. OPL capture — for all other formats (MIDI, raw, event-based). Plays the
 *      song tick-by-tick, intercepts OPL register writes, and reconstructs
 *      patterns from detected note-on/note-off events.
 *
 * Total: 33 of 36 AdLib formats are extractable and editable.
 */

import { applyOPLRegisters, makeOPLInstrument } from './oplRegisters';
import { fileSubsongsField } from '../fileSubsongs';
import { ADPLUG_FX } from './adplugEffectGlyphs';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell, ChannelData } from '@/types';
import type { InstrumentConfig } from '@/types/instrument';
import { cmodLayout } from './cmodGrid';
import { d00Layout } from './d00Grid';

// ── Helpers ───────────────────────────────────────────────────────────────────

function emptyCell(): TrackerCell {
  return { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
}

function emptyPattern(id: string, name: string, numCh: number, rows: number): Pattern {
  return {
    id, name, length: rows,
    channels: Array.from({ length: numCh }, (_, i): ChannelData => ({
      id: `ch${i}`, name: `CH ${i + 1}`, muted: false, solo: false,
      collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
      rows: Array.from({ length: rows }, emptyCell),
    })),
  };
}

// ── CmodPlayer note → MIDI note mapping ───────────────────────────────────────
// CmodPlayer uses note values 1-127 where:
//   note = octave * 12 + semitone
// Our TrackerCell uses XM-style: 1-96 (C-0 to B-7), 97 = note off
function cmodNoteToXM(cmodNote: number): number {
  if (cmodNote === 0) return 0;
  if (cmodNote >= 127) return 97; // note off
  // CmodPlayer: note 1 = C-0... but most formats start at higher octaves
  // The raw value maps directly: octave * 12 + semitone
  // XM note 1 = C-0, 13 = C-1, 25 = C-2, etc.
  return Math.max(1, Math.min(96, cmodNote));
}

// ── CmodPlayer command → grid effect ─────────────────────────────────────────
// Every loader (a2m, amd, cff, dfm, dtm, fmc, mad, mtr, sa2 .cpp) renumbers its file's commands to the numbers of
// CmodPlayer::update() in adplug-2.4/src/protrack.cpp; the line numbers below are the cases there.
export interface CmodUnits {
  /** CamdLoader sets flags = Decimal (amd.cpp:171): a value is param1 * 10 + param2 (protrack.cpp:252). */
  decimal: boolean;
  /** The tempo is beats per minute (tempo / 2.5 ticks per second, protrack.cpp:538), as in F20 and up. */
  tempoIsBpm: boolean;
}

/**
 * SA2, SAT and CFF keep CmodPlayer::getrefresh. A2M (a2m.cpp:305) and AMD (amd.cpp:221) return the tempo as ticks per
 * second, and the other loaders a rate the tempo command does not change.
 */
export function cmodUnits(type: string): CmodUnits {
  return { decimal: type.startsWith('AMUSIC'), tempoIsBpm: type.startsWith('Surprise!') || type.startsWith('BoomTracker') };
}

/** a2m_wasm.cpp cmdToXm is the C++ twin (.a2m only: hexadecimal, tempo in ticks per second); change both. */
export function cmodCmdToXM(cmd: number, param: number, units: CmodUnits): [number, number] {
  const hi = param >> 4, lo = param & 0x0f;
  const info = units.decimal ? hi * 10 + lo : param; // protrack.cpp:252-255
  const own = (id: number): [number, number] => [id, param];
  switch (cmd) {
    case 0: return [0, param]; // protrack.cpp:119 arpeggio
    case 1: case 2: case 3: return [cmd, info]; // protrack.cpp:132 slide up, slide down, tone portamento
    case 4: case 5: case 6: return [cmd, param]; // protrack.cpp:135/276 vibrato, tone portamento / vibrato with a volume slide
    case 7: return units.tempoIsBpm && info >= 0x20 ? [15, info] : own(ADPLUG_FX.tempo); // protrack.cpp:283 tempo = info
    case 8: return [20, 0]; // protrack.cpp:285 key off at once, whatever the parameter
    case 9: return own(ADPLUG_FX.operatorLevel); // protrack.cpp:287
    case 10: case 16: case 26: return [10, param]; // protrack.cpp:141 volume slide, up when the high digit is set
    case 11: return [11, info]; // protrack.cpp:295 position jump
    case 12: case 17: return [12, info]; // protrack.cpp:302 set volume
    case 13: return [13, info]; // protrack.cpp:312 pattern break to the plain row (flowRules: Dxx of AdPlug songs is not BCD)
    case 14: // protrack.cpp:150/320 extended command, info1 = the sub-command
      if (hi === 3 && lo < 15) return [14, 0x90 | (lo + 1)]; // retrigger every info2 + 1 ticks
      if (hi === 4) return [14, 0xa0 | lo]; // volume up once
      if (hi === 5) return [14, 0xb0 | lo]; // volume down once
      if (hi === 6) return [14, 0x10 | lo]; // slide up once
      if (hi === 7) return [14, 0x20 | lo]; // slide down once
      if (hi === 8) return [14, 0xe0 | lo]; // pattern delay in rows
      return own(ADPLUG_FX.extended);
    case 15: // protrack.cpp:364 speed up to 0x1F, tempo from 0x32, 0 ends the song
      return (info > 0 && info <= 0x1f) || (units.tempoIsBpm && info >= 0x32) ? [15, info] : own(ADPLUG_FX.speedOrTempo);
    case 18: return info > 0 && info <= 31 ? [15, info] : own(ADPLUG_FX.amusicTempo); // protrack.cpp:386
    case 19: return info <= 0x1f ? [15, info || 1] : own(ADPLUG_FX.longSpeed); // protrack.cpp:393 speed 0 is played as 1
    case 20: return own(ADPLUG_FX.volumeSlide); // protrack.cpp:164
    case 21: return own(ADPLUG_FX.modulatorVolume); // protrack.cpp:397
    case 22: return own(ADPLUG_FX.carrierVolume); // protrack.cpp:405
    case 23: return info <= 0x0f ? [14, 0x10 | info] : own(ADPLUG_FX.slideUpOnce); // protrack.cpp:413
    case 24: return info <= 0x0f ? [14, 0x20 | info] : own(ADPLUG_FX.slideDownOnce); // protrack.cpp:418
    case 25: return own(ADPLUG_FX.waveform); // protrack.cpp:423
    case 27: return own(ADPLUG_FX.chipDepth); // protrack.cpp:430
    case 28: return own(ADPLUG_FX.countedSlide); // protrack.cpp:178
    case 29: return own(ADPLUG_FX.tickDelay); // protrack.cpp:442
    default: return own(ADPLUG_FX.ignored); // no case in update()
  }
}

// ── WASM Module Interface ─────────────────────────────────────────────────────
interface AdPlugWasmModule {
  _adplug_init(sampleRate: number): number;
  _adplug_shutdown(): void;
  _adplug_add_companion(dataPtr: number, length: number, namePtr: number): void;
  _adplug_load(dataPtr: number, length: number, filenamePtr: number): number;
  _adplug_get_patterns(): number;
  _adplug_get_orders(): number;
  _adplug_get_rows(): number;
  _adplug_get_channels(): number;
  _adplug_get_speed(): number;
  _adplug_is_cmod_player(): number;
  _adplug_get_bpm_value(): number;
  _adplug_get_restart_pos(): number;
  _adplug_get_order_entry(idx: number): number;
  _adplug_get_note(pattern: number, row: number, channel: number): number;
  _adplug_get_instrument_regs(index: number, outPtr: number): number;
  _adplug_get_title(): number;
  _adplug_get_type(): number;
  _adplug_get_num_instruments(): number;
  _adplug_get_instrument_name(index: number): number;
  _adplug_get_player_type(): number;
  _adplug_get_refresh_rate(): number;
  _adplug_capture_song(): number;
  _adplug_rewind(subsong: number): void;
  _adplug_get_subsongs(): number;
  _adplug_get_subsong(): number;
  _adplug_capture_get_num_events(): number;
  _adplug_capture_get_num_instruments(): number;
  _adplug_capture_get_total_ticks(): number;
  _adplug_capture_get_refresh_rate(): number;
  _adplug_capture_get_ticks_per_row(): number;
  _malloc(size: number): number;
  _free(ptr: number): void;
  HEAPU8: Uint8Array;
  UTF8ToString(ptr: number): string;
}

let wasmModule: AdPlugWasmModule | null = null;
let wasmLoading: Promise<AdPlugWasmModule> | null = null;

/** Force reload the WASM module on next extract (e.g. after WASM rebuild) */
export function invalidateAdPlugModule() {
  if (wasmModule) {
    try { wasmModule._adplug_shutdown(); } catch { /* ignore */ }
  }
  wasmModule = null;
  wasmLoading = null;
}

async function getModule(): Promise<AdPlugWasmModule> {
  if (wasmModule) return wasmModule;
  if (wasmLoading) return wasmLoading;

  wasmLoading = (async () => {
    // Load via script tag (browser) — the worklet already uses this pattern
    const cb = `?v=${Date.now()}`;
    const response = await fetch(`/adplug/AdPlugPlayer.js${cb}`);
    const jsText = await response.text();
    // eslint-disable-next-line no-new-func
    const factory = new Function(jsText + '; return createAdPlugPlayer;')() as
      (opts?: Record<string, unknown>) => Promise<AdPlugWasmModule>;
    const m = await factory({
      locateFile: (f: string) => `/adplug/${f}${cb}`,
    });
    m._adplug_init(48000);
    wasmModule = m;
    return m;
  })();
  return wasmLoading;
}

// ── Main Extraction Function ──────────────────────────────────────────────────

/** Companion file to load alongside the main music file */
export interface CompanionFile {
  name: string;
  data: ArrayBuffer;
}

/**
 * Try to extract editable pattern data from an AdPlug-supported file.
 * Returns null if the format is not a CmodPlayer-based tracker (stream-only formats).
 * Pass companions for formats that need them (SCI needs patch.003, SNG needs .ins).
 */
export async function extractAdPlugPatterns(
  buffer: ArrayBuffer,
  filename: string,
  companions?: CompanionFile[],
  /** 0-based subsong to build the grid of (a live subsong switch); absent = the one the load chose. */
  subsong?: number,
  /** The grid effect of a CmodPlayer command; the migration of old projects passes the mapping they were saved with. */
  mapCommand: typeof cmodCmdToXM = cmodCmdToXM,
  /** Fill the instrument in on rows that store none, as the grid did before 2026-12-25 (the same migration). */
  carryInstruments = false,
): Promise<TrackerSong | null> {
  const M = await getModule();
  const data = new Uint8Array(buffer);

  // Load companion files first (before adplug_load)
  if (companions) {
    for (const comp of companions) {
      const compData = new Uint8Array(comp.data);
      const compPtr = M._malloc(compData.length);
      M.HEAPU8.set(compData, compPtr);
      const compNameBytes = new TextEncoder().encode(comp.name);
      const compNamePtr = M._malloc(compNameBytes.length + 1);
      M.HEAPU8.set(compNameBytes, compNamePtr);
      M.HEAPU8[compNamePtr + compNameBytes.length] = 0;
      M._adplug_add_companion(compPtr, compData.length, compNamePtr);
      M._free(compPtr);
      M._free(compNamePtr);
    }
  }

  // Allocate and copy file data
  const dataPtr = M._malloc(data.length);
  M.HEAPU8.set(data, dataPtr);

  // Allocate filename string
  const fnameBytes = new TextEncoder().encode(filename);
  const fnamePtr = M._malloc(fnameBytes.length + 1);
  M.HEAPU8.set(fnameBytes, fnamePtr);
  M.HEAPU8[fnamePtr + fnameBytes.length] = 0;

  const loaded = M._adplug_load(dataPtr, data.length, fnamePtr);
  M._free(dataPtr);
  M._free(fnamePtr);

  if (loaded !== 0) return null;

  try {
    // A subsong switch reopens the file at the tune: the capture follows the subsong rewind picks.
    const subsongCount = M._adplug_get_subsongs();
    if (subsong !== undefined && subsong >= 0 && subsong < subsongCount) M._adplug_rewind(subsong);
    const tunes = { count: subsongCount, current: M._adplug_get_subsong(), fileName: filename };
    let numPatterns = M._adplug_get_patterns();
    let numOrders = M._adplug_get_orders();
    let numChannels = M._adplug_get_channels();
    const numRows = M._adplug_get_rows();
    let rawSpeed = M._adplug_get_speed();
    let rawBpm = M._adplug_get_bpm_value();
    const restartPos = M._adplug_get_restart_pos();
    const title = M.UTF8ToString(M._adplug_get_title());
    const type = M.UTF8ToString(M._adplug_get_type());
    const playerRefresh = M._adplug_get_refresh_rate();
    const isCmodFormat = M._adplug_is_cmod_player() !== 0;
    let usedCapture = false;

    console.log(`[AdPlug] WASM returned: type="${type}" pat=${numPatterns} ord=${numOrders} ch=${numChannels} rows=${numRows} speed=${rawSpeed} bpm=${rawBpm}`);

    // If native extraction yields no patterns, try OPL capture
    if (numPatterns === 0 || numOrders === 0 || numChannels === 0) {
      console.log(`[AdPlug] No native patterns — running OPL capture scan...`);
      const capturedEvents = M._adplug_capture_song();
      console.log(`[AdPlug] OPL capture: ${capturedEvents} events`);
      if (!capturedEvents || capturedEvents === 0) return null;

      // Re-query structural data (now populated from capture)
      numPatterns = M._adplug_get_patterns();
      numOrders = M._adplug_get_orders();
      numChannels = M._adplug_get_channels();
      usedCapture = true;

      console.log(`[AdPlug] After capture: pat=${numPatterns} ord=${numOrders} ch=${numChannels}`);
      if (numPatterns === 0 || numOrders === 0 || numChannels === 0) return null;
    }

    // Safety: if native extraction returned patterns but they're mostly empty,
    // force OPL capture. This catches buggy native extractors (e.g. D00 packed v4)
    // where patterns exist but cells are empty.
    if (!usedCapture && numPatterns > 0 && numChannels > 0) {
      let sampleNotes = 0;
      // Every pattern: a song may keep its first ones empty and never play them.
      for (let p = 0; p < numPatterns; p++)
        for (let r = 0; r < numRows; r++)
          for (let c = 0; c < numChannels; c++) {
            const pk = M._adplug_get_note(p, r, c);
            if (pk && (pk & 0xFF) > 0 && (pk & 0xFF) < 127) sampleNotes++;
          }
      if (sampleNotes < 5 && sampleNotes < numPatterns * numRows * 0.02) { // at least 2% density
        console.log(`[AdPlug] Native extraction nearly empty (${sampleNotes} notes in ${numPatterns} patterns) — forcing OPL capture`);
        const capturedEvents = M._adplug_capture_song();
        if (capturedEvents > 0) {
          numPatterns = M._adplug_get_patterns();
          numOrders = M._adplug_get_orders();
          numChannels = M._adplug_get_channels();
          usedCapture = true;
          console.log(`[AdPlug] Capture fallback: ${capturedEvents} events → pat=${numPatterns} ord=${numOrders} ch=${numChannels}`);
        }
      }
    }
    if (numChannels > 24 || numRows > 256) return null;

    // ── Compute BPM and speed from refresh rate ──
    // The tracker equation: tickRate = BPM * 2 / 5, rowRate = tickRate / speed
    // For OPL formats, the refresh rate IS the tick rate.
    // For capture: each row = ticksPerRow OPL ticks.
    // For native: use the player's speed, derive BPM from refresh.
    let finalSpeed: number;
    let finalBpm: number;

    const refresh = usedCapture
      ? M._adplug_capture_get_refresh_rate()
      : playerRefresh;

    if (usedCapture) {
      // Use the WASM-computed ticksPerRow from actual note spacing analysis.
      // speed = ticksPerRow, BPM = refresh * 5/2 gives natural tracker values:
      //   70Hz, tpr=6 → BPM=175, speed=6, rowRate=11.67/sec
      //   50Hz, tpr=5 → BPM=125, speed=5, rowRate=10.0/sec
      const ticksPerRow = Math.max(1, M._adplug_capture_get_ticks_per_row());
      finalSpeed = Math.min(31, ticksPerRow);
      finalBpm = Math.round(refresh * 5 / 2);
    } else {
      // Native format — use player speed if valid, compute BPM from refresh
      finalSpeed = (rawSpeed > 0 && rawSpeed <= 31) ? rawSpeed : 6;
      if (rawBpm > 0 && rawBpm <= 300) {
        // Player reports a valid BPM — use it
        finalBpm = rawBpm;
      } else if (refresh > 0) {
        // BPM = refresh * 5 / 2 (simplified from rowRate * speed * 5 / 2)
        finalBpm = Math.round(refresh * 5 / 2);
      } else {
        finalBpm = 125;
      }
    }

    // Clamp to tracker-friendly range, adjusting speed to compensate
    if (finalBpm > 300) {
      const factor = Math.ceil(finalBpm / 150);
      finalSpeed = Math.min(31, finalSpeed * factor);
      finalBpm = Math.round(finalBpm / factor);
    }
    if (finalBpm < 32) {
      finalBpm = 125;
      finalSpeed = 6;
    }
    finalBpm = Math.max(32, Math.min(300, finalBpm));
    finalSpeed = Math.max(1, Math.min(31, finalSpeed));

    const tprForLog = usedCapture ? M._adplug_capture_get_ticks_per_row() : 'N/A';
    console.log(`[AdPlug] Timing: refresh=${refresh}Hz usedCapture=${usedCapture} ticksPerRow=${tprForLog} → BPM=${finalBpm} speed=${finalSpeed} rowRate=${(finalBpm * 2 / (5 * finalSpeed)).toFixed(1)}/sec`);

    // ── Extract order list ──
    // Stop at first out-of-range or sentinel entry (0xFFFF = end, >= numPatterns = padding)
    const songPositions: number[] = [];
    for (let i = 0; i < numOrders; i++) {
      const entry = M._adplug_get_order_entry(i);
      if (entry === 0xFFFF || entry >= numPatterns) break;
      songPositions.push(entry);
    }
    if (songPositions.length === 0) return null;

    // ── Extract instruments ──
    // Extract all instruments but track which have non-zero register data
    const numInst = M._adplug_get_num_instruments();
    const instruments: InstrumentConfig[] = [];
    const regsPtr = M._malloc(11);

    for (let i = 0; i < Math.max(numInst, 1); i++) {
      const instName = numInst > 0 ? M.UTF8ToString(M._adplug_get_instrument_name(i)) : '';
      const inst = makeOPLInstrument(i + 1, instName.trim() || '');

      if (M._adplug_get_instrument_regs(i, regsPtr)) {
        const regs = new Uint8Array(11);
        let sum = 0;
        for (let j = 0; j < 11; j++) { regs[j] = M.HEAPU8[regsPtr + j]; sum += regs[j]; }
        if (sum > 0) applyOPLRegisters(inst, regs);
      }
      instruments.push(inst);
    }
    M._free(regsPtr);

    // ── Extract patterns ──
    // Track the last active instrument per channel across the song (in playback order).
    // Many AdLib formats (HSC, CmodPlayer) set the instrument once and it persists
    // until changed. XM requires an explicit instrument on each note, so we fill
    // it in from the tracked state.
    const patterns: Pattern[] = [];
    let totalNotes = 0;
    const channelInst = new Uint8Array(numChannels);
    // HSC initializes each channel with instrument=channel_index (hsc.cpp line 253)
    const isHSC = type.toLowerCase().includes('hsc');
    if (isHSC) {
      for (let c = 0; c < numChannels; c++) {
        channelInst[c] = Math.min(c + 1, instruments.length); // 1-based
      }
    }

    // First pass: iterate patterns in song order to track instrument state,
    // then store per-cell. We need this because pattern N might be played
    // multiple times with different instrument state depending on song position.
    // For simplicity, do a single sequential pass over song positions.
    const patternInstruments = new Map<number, Uint8Array[]>(); // pattern → [row][channel] instrument

    for (let sp = 0; sp < songPositions.length; sp++) {
      const p = songPositions[sp];
      if (p >= numPatterns) continue;

      // Initialize per-row instrument tracking for this pattern visit
      if (!patternInstruments.has(p)) {
        patternInstruments.set(p, []);
      }
      const instRows = patternInstruments.get(p)!;

      for (let r = 0; r < numRows; r++) {
        if (!instRows[r]) instRows[r] = new Uint8Array(numChannels);
        for (let c = 0; c < numChannels; c++) {
          const packed = M._adplug_get_note(p, r, c);
          if (packed === 0) continue;

          const cmodInst = (packed >> 8) & 0xFF;
          if (cmodInst > 0) {
            channelInst[c] = cmodInst;
          }
          instRows[r][c] = channelInst[c];
        }
      }
    }

    const units = cmodUnits(type), isD00 = type.startsWith('EdLib packed'), storesCells = !usedCapture && (isCmodFormat || isD00);
    // Second pass: build the actual Pattern objects
    for (let p = 0; p < numPatterns; p++) {
      const pat = emptyPattern(`p${p}`, `Pattern ${p}`, numChannels, numRows);
      const instRows = patternInstruments.get(p);

      for (let r = 0; r < numRows; r++) {
        for (let c = 0; c < numChannels; c++) {
          const packed = M._adplug_get_note(p, r, c);
          if (packed === 0) continue;

          const cmodNote = packed & 0xFF;
          const cmodInst = (packed >> 8) & 0xFF;
          const cmodCmd = (packed >> 16) & 0xFF;
          const cmodParam = (packed >> 24) & 0xFF;

          const cell = pat.channels[c].rows[r];
          cell.note = cmodNoteToXM(cmodNote);

          // Use explicit instrument if present, otherwise the tracked state. Not where edits go into the file: there a cell
          // shows what its row stores, else the shown number would be written or go stale once an earlier one is edited.
          if (cmodInst > 0) {
            cell.instrument = cmodInst;
          } else if ((carryInstruments || !storesCells) && instRows && instRows[r]) {
            cell.instrument = instRows[r][c] || 0;
          }

          // CmodPlayer formats use the player's command numbers (0 with a parameter is an arpeggio). HSC, S3M, LDS and
          // other formats already emit XM-compatible or OPL-native effect codes (0x30+) from C++.
          if (isCmodFormat) {
            [cell.effTyp, cell.eff] = mapCommand(cmodCmd, cmodParam, units);
          } else if (cmodCmd > 0) {
            cell.effTyp = cmodCmd;
            cell.eff = cmodParam;
          }

          if (cell.note > 0 && cell.note < 97) totalNotes++;
        }
      }

      patterns.push(pat);
    }

    console.log(`[AdPlug] Extraction complete: ${totalNotes} notes in ${patterns.length} patterns, ${numChannels} channels, ${songPositions.length} orders`);

    // If we got no actual notes, this format isn't useful for editing
    if (totalNotes === 0) return null;

    const songName = title || filename.replace(/\.[^.]+$/, '');
    const adplugFileData = buffer.slice(0);

    return {
      name: `${songName} [${type}]`,
      format: 'AdPlug' as TrackerFormat,
      patterns,
      instruments,
      songPositions,
      songLength: songPositions.length,
      restartPosition: restartPos,
      numChannels,
      initialSpeed: finalSpeed,
      initialBPM: finalBpm,
      adplugFileData,
      adplugFileName: filename,
      // The instrument file (SCI patch.003, SNG .ins): play and the DOS export need it after the import.
      uadeCompanionFiles: companions?.length ? new Map(companions.map((c) => [c.name, c.data])) : undefined,
      adplugTicksPerRow: usedCapture ? Math.max(1, M._adplug_capture_get_ticks_per_row()) : undefined,
      ...fileSubsongsField(tunes),
      // Where the cells lie in the file, so edits reach the player and the saved file.
      uadePatternLayout: isCmodFormat && !usedCapture
        ? cmodLayout(new Uint8Array(adplugFileData), patterns, { note: cmodNoteToXM, effect: (c, v) => mapCommand(c, v, units) }, songPositions)
        : isD00 && !usedCapture
          ? d00Layout(new Uint8Array(adplugFileData), patterns, instruments.length, songPositions, subsong ?? 0)
          : undefined,
    };
  } finally {
    M._adplug_shutdown();
    M._adplug_init(48000);
  }
}
