/**
 * OpenMPTEditBridge — PRIMARY edit path for libopenmpt formats (MOD/XM/IT/S3M).
 *
 * The OpenMPT soundlib (CSoundFile WASM) is the canonical document model: edits
 * flow into it directly, then a debounced hot-reload re-serializes the module
 * and feeds it to LibopenmptEngine for playback.
 *
 * Flow:
 *   User edit → TrackerStore (UI) + OpenMPTSoundlib (WASM CSoundFile)
 *               → debounced hot-reload (150ms) → LibopenmptEngine.hotReload(buf)
 *   On play  → flush() drains any pending hot-reload synchronously
 *
 * The soundlib stays loaded after import (parseWithOpenMPT doesn't destroy it).
 * Loaded via markLoaded() at the end of parseWithOpenMPT.
 */

import { PSA_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import type { TrackerCell } from '@/types/tracker';
import type { InstrumentConfig, SampleConfig } from '@typedefs/instrument';
import type { SampleEdit } from '@/lib/song/sampleEdit';
import type { SaveFormat } from '@lib/import/wasm/OpenMPTSoundlib';
import { mapNoteToOpenMPT } from '@lib/import/wasm/OpenMPTConverter';
import { bcdToRow } from '@/lib/tracker/flowRules';
import { foldEffectColumnsForXM } from '@/lib/tracker/volumeColumn';
import { writesAsModuleSample } from '@/lib/export/moduleSampleInstruments';
import { patchXmInstruments, xmVoiceLevel, type XMInstrumentPatch } from '@/lib/import/formats/xmInstrumentBody';
import { ownFramesWav } from '@/lib/import/formats/AmigaUtils';
import { capInstrumentName } from '@/lib/formats/songCapabilities';
import { noteToMidi, xmNoteToToneJS } from '@/lib/xmConversions';
import { getNormalizedVolume, instrumentOffsetDb } from '@engine/factories/volumeNormalization';

let _dirty = false;
let _loaded = false;
let _format: SaveFormat = 'mod';
/**
 * The loaded MOD was turned into an XM in memory (changeModTypeToXm) to hold a 16-bit sample at an
 * enhanced rate: a MOD stores no rate. The song stays a MOD (_format, getFormat); only the bytes the
 * player gets and the module's own save/restore are XM, which keeps that sample.
 */
let _playXm = false;
/**
 * The container that keeps an edited module nearest its file, when that is not the cells' format:
 * libopenmpt writes neither DBM nor Digital Symphony (adoptOpenMPTModule).
 */
let _saveAs: SaveFormat = 'mod';
/** The loaded module came from a .dbm: its cells carry DigiBooster commands (dbmEffectToOpenMPT). */
let _dbmEffects = false;
/** The format the soundlib module is saved in to play or restore it: everything it holds survives. */
const liveFormat = (): SaveFormat => (_playXm ? 'xm' : _saveAs);
/** The bytes the player gets: a MOD turned XM keeps the MOD's channel panning (osl_save_xm_mod_panned). */
const savePlayable = (osl: Soundlib): Promise<ArrayBuffer | null> => (_playXm ? osl.saveXmModPanned() : osl.saveModule(_saveAs).then(withInstrumentEdits));
/** The loaded song's Dxx cells are BCD (flowRules); libopenmpt holds the decimal row. */
let _dxxBcd = true;
let _hotReloadTimer: ReturnType<typeof setTimeout> | null = null;
const HOT_RELOAD_DEBOUNCE_MS = 150;
/** True once any edit reached the module; cleared only when a new module is adopted. */
let _edited = false;
/**
 * The song buffers this module stands for: the bytes it was imported from or
 * built as, and every serialization of it. A song carrying one of them is this
 * module's song, so reloading it must keep the bridge (and its edits) active.
 */
let _owned = new WeakSet<ArrayBuffer>();
/** Store pattern id held in each module pattern slot; null until known. */
let _slotIds: string[] | null = null;
/** Module order slot per song position while the module's list keeps order markers (positionToSlot). */
let _positionSlots: { slots: number[]; count: number } | null = null;
/**
 * Sample slots this bridge filled from an editor Sampler instrument (never an
 * imported sample), keyed by instrument id, with the sample source written
 * (the WAV bytes or the saved URL, see samplerSource).
 */
let _samplerSlots = new Map<number, ArrayBuffer | string>();
/**
 * The sample source and volume last looked at per instrument id, so an
 * unchanged instrument costs no module call and a volume change rewrites it.
 */
let _samplerSeen = new Map<number, { source: ArrayBuffer | string; volume: number | undefined }>();
/**
 * The sample instruments as the editor holds them now. The soundlib has no call that sets an envelope, a
 * sample map or a vibrato, so withInstrumentEdits writes them into every .xm it serializes.
 */
let _bodies = new Map<number, InstrumentConfig>();
/** The module has the pre-amp of builtSongSamplePreAmp. shortcut: false for a reopened XM that DEViLBOX built, whose added samples then play up to 10 dB over the key; read the pre-amp from the module if that matters. */
let _holdsHeadroom = false;
/**
 * What is missing of a rendered take's level (SampleConfig.songLevel) once its sample is at full scale, per instrument
 * id: songVolumeGain gives it to the instrument's isolation slot.
 */
let _levelRest = new Map<number, number>();
/** The .xm block of an .xi instrument per config: a pattern edit must not encode its samples again. */
const _xiBlocks = new WeakMap<InstrumentConfig, Uint8Array>();
/** Every module write runs on this chain, so a structural change and the cell edits after it land in order. */
let _queue: Promise<unknown> = Promise.resolve();
/** Module facts the sample slot allocator reads at once (sampleSlots): store and module can differ. */
let _moduleHasInstruments = false;
/** Instrument ids that held audio when the module was adopted: a store delete does not clear them. */
let _heldAtLoad = new Set<number>();
let _moduleScan: Promise<void> = Promise.resolve();

function enqueue<T>(op: () => Promise<T>): Promise<T> {
  const run = _queue.then(op, op);
  _queue = run.catch(() => undefined);
  return run;
}

/**
 * Queue a module write at once, with the soundlib import inside the op: an
 * await before enqueue let a flush or play issued right after the edit run
 * ahead of the write and play the unedited bytes.
 */
function queueWrite<T>(op: (osl: Soundlib) => Promise<T>): Promise<T> {
  return enqueue(async () => op(await import('@lib/import/wasm/OpenMPTSoundlib')));
}

/**
 * True once an edit the playing modules cannot take in place is pending: a
 * channel-count change or sample data (a playing channel points into the old
 * sample buffer, so freeing it in place is a use-after-free). Only then does
 * the hot-reload rebuild the player; otherwise every edit was already written
 * into the live modules and the reload only refreshes the stored song bytes.
 */
let _needsRebuild = false;

/** Inside isolateForeignLoad: markLoaded and reset belong to another song's parse and change nothing. */
let _foreignLoads = 0;

/**
 * Run work that loads another song's module into the one shared soundlib (a DJ
 * deck parse: parseWithOpenMPT, attachOpenMPTSamples) without touching the
 * tracker song's bridge. The bridge state belongs to the tracker song only:
 * markLoaded and reset do nothing inside, and the tracker module is saved
 * before and loaded back after. It holds the bridge queue, so a tracker edit
 * made meanwhile waits and lands in the tracker module. `run` must not wait on
 * queued bridge work (sync*, serialize, createModuleForSong): it would never start.
 */
export function isolateForeignLoad<T>(run: () => Promise<T>): Promise<T> {
  return enqueue(async () => {
    const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
    const saved = _loaded ? await osl.saveModule(liveFormat()) : null;
    _foreignLoads++;
    try {
      return await run();
    } finally {
      _foreignLoads--;
      // A module that cannot be restored is gone: the bridge must not claim it.
      if (_loaded && !(saved && await osl.loadModule(saved).catch(() => false))) reset();
      else if (_loaded && _playXm) await osl.changeModTypeToXm(); // the XM file drops the MOD's channel panning
    }
  });
}

/** applyEdits opcodes; the worklet's EDIT_OP_ARGS holds the argument counts. */
const OP_CELL = 1;
const OP_ORDER = 2;
const OP_NUM_ORDERS = 3;
const OP_RESIZE_PATTERN = 4;
const OP_ADD_PATTERN = 5;

/** Send ops to the playing modules at once (in place, no rebuild). */
async function postOps(ops: number[]): Promise<void> {
  if (ops.length === 0) return;
  const { LibopenmptEngine } = await import('@engine/libopenmpt/LibopenmptEngine');
  if (LibopenmptEngine.hasInstance()) LibopenmptEngine.getInstance().applyEdits(Int32Array.from(ops));
}

/** Deliver serialized bytes: a rebuild only when an edit needed one, else just refresh the stored bytes. */
function deliver(engine: { hotReload(d: ArrayBuffer): void; updateBuffer(d: ArrayBuffer): void }, data: ArrayBuffer): void {
  if (_needsRebuild) engine.hotReload(data);
  else engine.updateBuffer(data);
  _needsRebuild = false;
}

/**
 * The serialized .xm with the editor's envelopes, sample maps, vibrato and fadeout, and with the whole
 * instrument of every loaded .xi (the soundlib cannot hold one). The same buffer when nothing differs.
 */
async function withInstrumentEdits(data: ArrayBuffer | null): Promise<ArrayBuffer | null> {
  if (!data || _playXm || _saveAs !== 'xm' || _bodies.size === 0) return data;
  const patches: XMInstrumentPatch[] = [];
  for (const inst of _bodies.values()) {
    const meta = inst.metadata;
    if (!meta) continue;
    if (meta.importedFrom === 'XI') {
      let block = _xiBlocks.get(inst);
      if (!block) {
        try {
          const [{ toXMInstrument }, { writeXMInstrument }] = await Promise.all([import('@lib/export/XIExporter'), import('@lib/export/XMExporter')]);
          block = writeXMInstrument(await toXMInstrument(inst, samplerSampleGain(inst, _holdsHeadroom)));
          _xiBlocks.set(inst, block);
        } catch (err) {
          console.warn(`[OpenMPTEditBridge] Instrument ${inst.id} is not in the song:`, err);
          continue;
        }
      }
      patches.push({ id: inst.id, block });
    } else if (meta.importedFrom !== 'XM' || meta.xmBodyRead) {
      patches.push({ id: inst.id, body: {
        volumeEnvelope: meta.originalEnvelope, panningEnvelope: meta.panningEnvelope,
        autoVibrato: meta.autoVibrato, fadeout: meta.fadeout,
        // The bridge writes one sample for an instrument of its own: a clone's map would point past it.
        sampleMap: _samplerSlots.has(inst.id) ? undefined : meta.sampleMap,
      } });
    }
  }
  return patchXmInstruments(data, patches);
}

/** True when the song plays envelope and note map edits: no module of this bridge is loaded, or it is saved as .xm. */
export const playsInstrumentEdits = (): boolean => !_loaded || (_saveAs === 'xm' && !_playXm);

const isSampler = (inst: InstrumentConfig): boolean => inst.synthType === 'Sampler' || inst.synthType === 'Player';

/** An edit between two configs of one instrument that only withInstrumentEdits brings to the player. */
function bodyEdited(a: InstrumentConfig, b: InstrumentConfig): boolean {
  const x = a.metadata, y = b.metadata;
  return x?.importedFrom !== y?.importedFrom
    || x?.originalEnvelope !== y?.originalEnvelope || x?.panningEnvelope !== y?.panningEnvelope
    || x?.autoVibrato !== y?.autoVibrato || x?.fadeout !== y?.fadeout || x?.sampleMap !== y?.sampleMap
    || (y?.importedFrom === 'XI' && (a.sample !== b.sample || a.volume !== b.volume || a.pan !== b.pan
      || a.name !== b.name || x?.multiSamples !== y?.multiSamples));
}

/**
 * Note the instruments the store holds now; an envelope, map or .xi change goes to the player with the next
 * hot-reload. `prev` is the store before: an instrument not seen yet is compared with it, and only while it is
 * the same instrument (they share a sample or playback record), not one of the song that was open before.
 */
function trackInstrumentEdits(instruments: readonly InstrumentConfig[], prev: readonly InstrumentConfig[]): void {
  let edited = false;
  for (const inst of instruments) {
    if (!isSampler(inst)) continue;
    let before = _bodies.get(inst.id);
    if (before === inst) continue;
    _bodies.set(inst.id, inst);
    if (!before) {
      const old = prev.find((p) => p.id === inst.id);
      const same = old && ((!!old.sample && old.sample === inst.sample) || (!!old.metadata?.modPlayback && old.metadata.modPlayback === inst.metadata?.modPlayback));
      before = same ? old : undefined;
    }
    if (before ? bodyEdited(before, inst) : inst.metadata?.importedFrom === 'XI') edited = true;
  }
  // An .xi removed from its slot must also leave the song.
  for (const id of [..._bodies.keys()]) {
    if (instruments.some((i) => i.id === id && isSampler(i))) continue;
    if (_bodies.get(id)?.metadata?.importedFrom === 'XI') edited = true;
    _bodies.delete(id);
  }
  if (!edited || _playXm || _saveAs !== 'xm') return;
  _needsRebuild = true;
  markEdited();
}

/** Take the instruments of a stored song whose module bytes are `data`: edits the bytes lack reach the player. */
export async function adoptInstrumentEdits(instruments: readonly InstrumentConfig[], data: ArrayBuffer): Promise<void> {
  if (!_loaded) return;
  for (const inst of instruments) if (isSampler(inst)) _bodies.set(inst.id, inst);
  if (await withInstrumentEdits(data) === data) return;
  _needsRebuild = true;
  markEdited();
}

/** Debounced hot-reload: serialize the soundlib and send to LibopenmptEngine. */
function scheduleHotReload(): void {
  if (_hotReloadTimer) clearTimeout(_hotReloadTimer);
  _hotReloadTimer = setTimeout(async () => {
    _hotReloadTimer = null;
    if (!_loaded || !_dirty) return;
    try {
      const { LibopenmptEngine } = await import('@engine/libopenmpt/LibopenmptEngine');
      if (!LibopenmptEngine.hasInstance()) return;
      const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
      const data = await enqueue(() => savePlayable(osl));
      if (data) {
        deliver(LibopenmptEngine.getInstance(), data);
        _dirty = false;
      }
    } catch {
      // Serialization or engine not available
    }
  }, HOT_RELOAD_DEBOUNCE_MS);
}

/** Map DEViLBOX volume byte → OpenMPT volcmd + vol */
function mapVolumeToOpenMPT(vol: number): { volcmd: number; volval: number } {
  if (vol === 0) return { volcmd: 0, volval: 0 };
  if (vol >= 0x10 && vol <= 0x50) return { volcmd: 1, volval: vol - 0x10 };
  if (vol >= 0x60 && vol <= 0x6F) return { volcmd: 3, volval: vol - 0x60 };
  if (vol >= 0x70 && vol <= 0x7F) return { volcmd: 4, volval: vol - 0x70 };
  if (vol >= 0x80 && vol <= 0x8F) return { volcmd: 5, volval: vol - 0x80 };
  if (vol >= 0x90 && vol <= 0x9F) return { volcmd: 6, volval: vol - 0x90 };
  if (vol >= 0xA0 && vol <= 0xAF) return { volcmd: 7, volval: vol - 0xA0 };
  if (vol >= 0xB0 && vol <= 0xBF) return { volcmd: 8, volval: vol - 0xB0 };
  if (vol >= 0xC0 && vol <= 0xCF) return { volcmd: 2, volval: (vol - 0xC0) << 2 };
  if (vol >= 0xF0 && vol <= 0xFF) return { volcmd: 11, volval: vol - 0xF0 };
  return { volcmd: 0, volval: 0 };
}

/** Map DEViLBOX/XM effTyp → OpenMPT CMD_* */
function mapEffectToOpenMPT(effTyp: number, eff: number): { cmd: number; param: number } {
  switch (effTyp) {
    case 0:  return eff === 0 ? { cmd: 0, param: 0 } : { cmd: 1, param: eff };
    case 1:  return { cmd: 2, param: eff };
    case 2:  return { cmd: 3, param: eff };
    case 3:  return { cmd: 4, param: eff };
    case 4:  return { cmd: 5, param: eff };
    case 5:  return { cmd: 6, param: eff };
    case 6:  return { cmd: 7, param: eff };
    case 7:  return { cmd: 8, param: eff };
    case 8:  return { cmd: 9, param: eff };
    case 9:  return { cmd: 10, param: eff };
    case 10: return { cmd: 11, param: eff };
    case 11: return { cmd: 12, param: eff };
    case 12: return { cmd: 13, param: eff };
    case 13: return { cmd: 14, param: _dxxBcd ? bcdToRow(eff) : eff };
    case 14: return { cmd: 19, param: eff };
    case PSA_FX.speed: return { cmd: 16, param: eff }; // CMD_SPEED of 20h and above
    case 15: return eff < 0x20 ? { cmd: 16, param: eff } : { cmd: 17, param: eff };
    case 16: return { cmd: 23, param: eff };
    case 17: return { cmd: 24, param: eff };
    case 20: return { cmd: 25, param: eff };
    case 21: return { cmd: 30, param: eff };
    case 25: return { cmd: 29, param: eff };
    case 27: return { cmd: 15, param: eff };
    case 29: return { cmd: 18, param: eff };
    case 33: return { cmd: 28, param: eff };
    default: return { cmd: 0, param: 0 };
  }
}

/**
 * A DigiBoosterProParser grid cell's command as Load_dbm.cpp ConvertDBMEffect reads it, so a
 * rewritten cell plays as the file's own. Commands with no XM number are 0x40 + the DBM command.
 */
function dbmEffectToOpenMPT(effTyp: number, eff: number): { cmd: number; param: number } {
  const up = eff & 0xF0, low = eff & 0x0F;
  switch (effTyp) {
    case 0x05: case 0x06: case 0x0A: // the up nibble wins, unless either nibble makes it a fine slide
      return mapEffectToOpenMPT(effTyp, up !== 0 && up !== 0xF0 && low !== 0x0F ? up : eff);
    case 0x0E:
      if (up === 0x30) return { cmd: 20, param: 0x9F }; // play backwards
      if (up === 0x40) return { cmd: 20, param: 0xC0 }; // channel sound off
      if (up === 0x50 && low <= 1) return { cmd: 21, param: low === 0 ? 0 : 0x40 }; // channel on / off
      if (up === 0x70) return { cmd: 20, param: 0xA0 | low }; // coarse offset
      break;
    case 0x10: return { cmd: 23, param: Math.min(eff, 128) };
    case 0x5F: return { cmd: 43, param: eff }; // echo switch
    case 0x60: case 0x61: case 0x62: case 0x63: // echo delay, feedback, mix, cross: fixed MIDI macros
      return { cmd: 31, param: 128 + (effTyp - 0x60) * 32 + (eff >> 3) };
  }
  return mapEffectToOpenMPT(effTyp, eff);
}

type Soundlib = typeof import('@lib/import/wasm/OpenMPTSoundlib');

/** Write one TrackerCell into the soundlib pattern, in the bridge's current format. */
async function writeCell(
  osl: Soundlib,
  patternIndex: number,
  rowIndex: number,
  channelIndex: number,
  cell: TrackerCell,
  ops: number[] | null,
): Promise<void> {
  const note = mapNoteToOpenMPT(cell.note, _format);
  let volume = cell.volume;

  let command: number;
  let param: number;

  if (cell.effTyp === osl.DSP_EFFECT_MARKER) {
    // Symphonie DSP effect — encode as MIDI macro (CMD_MIDI = 31)
    // effTyp2 = 0x50+type, eff = bufLen, eff2 = feedback
    const type     = (cell.effTyp2 - osl.DSP_EFFECT_MARKER) & 0x07;
    const bufLen   = cell.eff    & 0x7F;
    const feedback = cell.eff2   & 0x7F;
    const slot = await allocateDSPMacro(osl, type, bufLen, feedback);
    _needsRebuild = true; // the macro table is not an in-place op
    command = slot >= 0 ? 31 : 0;
    param   = slot >= 0 ? (0x80 | slot) : 0;
  } else {
    // An XM cell holds one command plus the volume column, so effect columns
    // 2-8 are folded into those two slots rather than silently ignored.
    const folded = foldEffectColumnsForXM(cell.volume, [
      { effTyp: cell.effTyp, eff: cell.eff },
      { effTyp: cell.effTyp2, eff: cell.eff2 },
      { effTyp: cell.effTyp3 ?? 0, eff: cell.eff3 ?? 0 },
      { effTyp: cell.effTyp4 ?? 0, eff: cell.eff4 ?? 0 },
      { effTyp: cell.effTyp5 ?? 0, eff: cell.eff5 ?? 0 },
      { effTyp: cell.effTyp6 ?? 0, eff: cell.eff6 ?? 0 },
      { effTyp: cell.effTyp7 ?? 0, eff: cell.eff7 ?? 0 },
      { effTyp: cell.effTyp8 ?? 0, eff: cell.eff8 ?? 0 },
    ]);
    volume = folded.volume;
    // The editor's Bxx counts song positions, the module's counts order slots ("+++"/"---" markers included).
    const eff = folded.command.effTyp === POSITION_JUMP ? Math.min(positionToSlot(folded.command.eff), 0xFF) : folded.command.eff;
    const fx = (_dbmEffects ? dbmEffectToOpenMPT : mapEffectToOpenMPT)(folded.command.effTyp, eff);
    command = fx.cmd;
    param   = fx.param;
  }
  const { volcmd, volval } = mapVolumeToOpenMPT(volume);

  await writeModuleCell(osl, patternIndex, rowIndex, channelIndex,
    { note, instrument: cell.instrument, volcmd, vol: volval, command, param }, ops);
}

/** Write one module cell into the soundlib and record the same write as an in-place op. */
async function writeModuleCell(
  osl: Soundlib,
  patternIndex: number,
  rowIndex: number,
  channelIndex: number,
  c: { note: number; instrument: number; volcmd: number; vol: number; command: number; param: number },
  ops: number[] | null,
): Promise<void> {
  await osl.setPatternCell(patternIndex, rowIndex, channelIndex, c);
  ops?.push(OP_CELL, patternIndex, rowIndex, channelIndex, c.note, c.instrument, c.volcmd, c.vol, c.command, c.param);
}

/** Write every cell of one pattern into the soundlib. */
async function writePatternCells(
  osl: Soundlib,
  patternIndex: number,
  channels: { rows: TrackerCell[] }[],
  ops: number[] | null,
): Promise<void> {
  for (let ch = 0; ch < channels.length; ch++) {
    const rows = channels[ch].rows;
    for (let row = 0; row < rows.length; row++) {
      await writeCell(osl, patternIndex, row, ch, rows[row], ops);
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Mark the bridge as active on a module that now holds the song: after a
 * parseWithOpenMPT import or after building one. `source` is the song buffer
 * the module stands for, `patternIds` the store pattern in each module slot.
 * `file`: how a module libopenmpt loads but cannot write back is kept (see _saveAs, _dbmEffects).
 */
export function markLoaded(format: SaveFormat, source?: ArrayBuffer, patternIds?: string[], dxxBcd = format !== 'it', file: { saveAs?: SaveFormat; dbmEffects?: boolean } = {}): void {
  if (_foreignLoads > 0) return;
  _loaded = true;
  _dirty = false;
  _needsRebuild = false;
  _edited = false;
  _format = format;
  _saveAs = file.saveAs ?? format;
  _dbmEffects = file.dbmEffects ?? false;
  _playXm = false;
  _dxxBcd = dxxBcd;
  _owned = new WeakSet<ArrayBuffer>();
  if (source) _owned.add(source);
  _slotIds = patternIds ? [...patternIds] : null;
  _positionSlots = null; // read by scanModule
  _samplerSlots = new Map();
  _samplerSeen = new Map();
  _bodies = new Map();
  _levelRest = new Map();
  _holdsHeadroom = false;
  scanModule();
}

/** Read the module facts behind moduleHasInstruments / moduleKeepsSample, queued after the current op. */
function scanModule(): void {
  _moduleHasInstruments = false;
  _heldAtLoad = new Set();
  _moduleScan = enqueue(async () => {
    const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
    const info = await osl.getModuleInfo();
    const held = new Set<number>();
    for (let i = 1; i <= (info.numInstruments || info.numSamples); i++) if (await osl.instrumentHasAudio(i)) held.add(i);
    _moduleHasInstruments = info.numInstruments > 0;
    _heldAtLoad = held;
    _positionSlots = readPositionSlots(await readOrders(osl));
  }).catch(() => undefined);
}

/** Resolves once the module facts of the last markLoaded are read. */
export function moduleScanned(): Promise<void> {
  return _moduleScan;
}

/** Whether the loaded module keeps its samples inside XM/IT instruments (an instrument id is no sample number). */
export function moduleHasInstruments(): boolean {
  return _loaded && _moduleHasInstruments;
}

/** Whether module instrument `id` still holds audio the bridge did not write, so a new sample would be skipped there. */
export function moduleKeepsSample(id: number): boolean {
  return _loaded && _heldAtLoad.has(id) && !_samplerSlots.has(id);
}

/**
 * Empty the module's sample for instrument `id` after its delete, so the slot takes the next sample.
 * The slot counts as free at once (moduleKeepsSample); the module clear runs on the queue, before
 * any later write to the slot. In a module with XM/IT instruments only one the bridge added is
 * removed: a loaded one holds envelopes and samples an undo could not bring back.
 */
export function clearSampleSlot(id: number): void {
  if (!_loaded || (_moduleHasInstruments && !_samplerSlots.has(id))) return;
  _heldAtLoad.delete(id);
  _samplerSlots.delete(id);
  _samplerSeen.delete(id);
  _levelRest.delete(id);
  void queueWrite(async (osl) => {
    if (!(await osl.instrumentHasAudio(id))) return;
    if (await osl.clearInstrument(id)) { _needsRebuild = true; markEdited(); }
  }).catch(() => undefined);
}

/** Whether `data` is a buffer this module stands for (see markLoaded). */
export function ownsSongData(data: ArrayBuffer | undefined | null): boolean {
  return _loaded && !!data && _owned.has(data);
}

/** Whether any edit reached the module since it was adopted. */
export function hasEdits(): boolean {
  return _edited;
}

/** Whether the soundlib module is loaded and the bridge is active. */
export function isActive(): boolean {
  return _loaded;
}

/** Whether edits have been made since the last serialization. */
export function isDirty(): boolean {
  return _dirty;
}

/** An edit reached the module: hot-reload it, and play it (not the import bytes) from now on. */
function markEdited(): void {
  // A MOD turned XM plays each sample as one copy per channel pan, so an edit in place would name the wrong copy.
  if (_playXm) _needsRebuild = true;
  _dirty = true;
  _edited = true;
  scheduleHotReload();
}

/** Mark the bridge as dirty (forces re-serialization on next play). */
export function markDirty(): void {
  _dirty = true;
}

/** Get the current format for serialization. */
export function getFormat(): SaveFormat {
  return _format;
}

/**
 * Find or allocate a MIDI macro slot for a Symphonie DSP echo event.
 * Returns the slot index (0-127), or -1 if all slots are full.
 */
async function allocateDSPMacro(
  osl: typeof import('@lib/import/wasm/OpenMPTSoundlib'),
  type: number,
  bufLen: number,
  feedback: number,
): Promise<number> {
  const target = osl.buildSymphonieDSPMacro(type, bufLen, feedback).toUpperCase();
  let firstFree = -1;
  for (let i = 0; i < 128; i++) {
    const str = await osl.getMidiMacroString(i);
    if (str.toUpperCase() === target) return i;
    if (firstFree === -1 && (!str || str === '')) firstFree = i;
  }
  if (firstFree !== -1) {
    await osl.setMidiMacroString(firstFree, target);
    return firstFree;
  }
  return -1;
}

/**
 * Forward a cell edit to the OpenMPT soundlib WASM module.
 * Called from useTrackerStore.setCell() after the store mutation.
 */
export async function syncCellEdit(
  patternIndex: number,
  channelIndex: number,
  rowIndex: number,
  _cellUpdate: Partial<TrackerCell>,
  fullCell: TrackerCell,
): Promise<void> {
  if (!_loaded) return;
  const done = queueWrite(async (osl) => {
    const ops: number[] = [];
    await writeCell(osl, patternIndex, rowIndex, channelIndex, fullCell, ops);
    await postOps(ops);
  });
  markEdited();
  await done;
}

/**
 * Forward a cell clear to the OpenMPT soundlib WASM module.
 */
export async function syncCellClear(
  patternIndex: number,
  channelIndex: number,
  rowIndex: number,
): Promise<void> {
  if (!_loaded) return;
  const done = queueWrite(async (osl) => {
    const ops: number[] = [];
    await writeModuleCell(osl, patternIndex, rowIndex, channelIndex,
      { note: 0, instrument: 0, volcmd: 0, vol: 0, command: 0, param: 0 }, ops);
    await postOps(ops);
  });
  markEdited();
  await done;
}

/**
 * Sync an entire pattern from the TrackerStore to the OpenMPT soundlib.
 * Used after bulk operations (clearChannel, clearPattern, transpose, etc.)
 * that modify many cells at once.
 */
export async function syncFullPattern(
  patternIndex: number,
  channels: { rows: TrackerCell[] }[],
): Promise<void> {
  if (!_loaded) return;
  const done = queueWrite(async (osl) => {
    const ops: number[] = [];
    await writePatternCells(osl, patternIndex, channels, ops);
    await postOps(ops);
  });
  markEdited();
  await done;
}

/** The song shape the module must match. */
export interface SongStructure {
  numChannels: number;
  patterns: { id?: string; length: number; channels: { rows: TrackerCell[] }[] }[];
  songPositions: number[];
  /** The song's instruments; createModuleForSong writes the Sampler ones' samples. */
  instruments?: readonly InstrumentConfig[];
}

/**
 * Give the module the song's channel count, pattern slots, pattern lengths and
 * order list. Returns the pattern indices whose cells the module no longer
 * holds: new slots, resized patterns, slots now holding another store pattern,
 * and every pattern when the channel count changed. `changed` also covers
 * order list and slot count edits, which leave every cell in place.
 */
async function shapeModule(osl: Soundlib, song: SongStructure, ops: number[] | null): Promise<{ stale: number[]; changed: boolean }> {
  const stale = new Set<number>();
  let changed = false;
  const numCh = song.numChannels || song.patterns[0]?.channels.length || 4;
  if ((await osl.getNumChannels()) !== numCh) {
    await osl.setNumChannels(numCh);
    _needsRebuild = true; // masks, slots and scopes are sized to the channel count
    song.patterns.forEach((_, i) => stale.add(i));
  }
  const numPat = Math.max(song.patterns.length, 1);
  if ((await osl.getNumPatterns()) > numPat) {
    await osl.setNumPatterns(numPat);
    changed = true;
  }
  for (let i = 0; i < song.patterns.length; i++) {
    const rows = song.patterns[i].length;
    const have = await osl.getPatternNumRows(i);
    if (have === 0) {
      const added = await osl.addPattern(rows);
      if (added !== i) _needsRebuild = true; // the live modules would append at another slot
      ops?.push(OP_ADD_PATTERN, rows);
      stale.add(i);
    } else if (have !== rows) {
      await osl.resizePattern(i, rows);
      ops?.push(OP_RESIZE_PATTERN, i, rows);
      stale.add(i);
    }
    const id = song.patterns[i].id;
    if (_slotIds && id !== undefined && _slotIds[i] !== id) stale.add(i);
  }
  // The importers drop the "+++" skip and "---" end markers from the positions; the module keeps them, so its order
  // list is unchanged while the positions equal its playable entries.
  const orders = await readOrders(osl);
  if (sameOrders(song.songPositions, orders)) {
    _positionSlots = readPositionSlots(orders);
    return { stale: [...stale], changed: changed || stale.size > 0 };
  }
  // The list below becomes the positions, one slot each: every module Bxx counting marker slots moves, so all
  // patterns take the store's cells again (their Bxx count positions).
  if (_positionSlots) song.patterns.forEach((_, i) => stale.add(i));
  _positionSlots = null;
  for (let i = 0; i < song.songPositions.length; i++) {
    if ((await osl.getOrderPattern(i)) !== song.songPositions[i]) {
      await osl.setOrderPattern(i, song.songPositions[i]);
      ops?.push(OP_ORDER, i, song.songPositions[i]);
      changed = true;
    }
  }
  if ((await osl.getNumOrders()) !== song.songPositions.length) {
    await osl.setNumOrders(song.songPositions.length);
    ops?.push(OP_NUM_ORDERS, song.songPositions.length);
    changed = true;
  }
  return { stale: [...stale], changed: changed || stale.size > 0 };
}

/** Soundlib order markers (PATTERNINDEX): "+++" skip and "---" end. */
const ORDER_SKIP = 0xFFFE;
const ORDER_END = 0xFFFF;
/** Position jump in the XM numbering the cells use. */
const POSITION_JUMP = 0x0B;

async function readOrders(osl: Soundlib): Promise<number[]> {
  const orders: number[] = [];
  for (let i = 0, n = await osl.getNumOrders(); i < n; i++) orders.push(await osl.getOrderPattern(i));
  return orders;
}

/** The module's order slots that hold a pattern, plus the slot count; null when every slot does. */
function readPositionSlots(orders: readonly number[]): { slots: number[]; count: number } | null {
  const slots = orders.flatMap((p, i) => (p === ORDER_SKIP || p === ORDER_END ? [] : [i]));
  return slots.length === orders.length ? null : { slots, count: orders.length };
}

/**
 * Song position -> module order slot. The importers drop the order markers from the positions (and remap Bxx with
 * them, orderMarkers.ts); the module keeps them until an order edit rewrites its list. Past the last position the
 * offset continues behind the module's last slot.
 */
export function positionToSlot(position: number): number {
  const map = _positionSlots;
  if (!map) return position;
  return position < map.slots.length ? map.slots[position] : map.count + position - map.slots.length;
}

/** Module order slot -> song position; a marker slot gives the next position, the inverse of positionToSlot. */
export function slotToPosition(slot: number): number {
  const map = _positionSlots;
  if (!map) return slot;
  if (slot >= map.count) return map.slots.length + slot - map.count;
  const next = map.slots.findIndex(s => s >= slot);
  return next < 0 ? map.slots.length : next;
}

/**
 * Whether the song's positions are the module's order list read as an importer reads it: markers dropped
 * (OpenMPTConverter), or skips dropped and cut at the first end (S3MParser's readOrderList).
 */
function sameOrders(positions: readonly number[], orders: readonly number[]): boolean {
  const end = orders.indexOf(ORDER_END);
  const reads = [orders, end < 0 ? orders : orders.slice(0, end)].map(o => o.filter(p => p !== ORDER_SKIP && p !== ORDER_END));
  return reads.some(r => r.length === positions.length && r.every((p, i) => p === positions[i]));
}

function patternIdsOf(song: SongStructure): string[] | null {
  return song.patterns.every(p => p.id !== undefined) ? song.patterns.map(p => p.id as string) : null;
}

/**
 * Bring the module's structure to the song after the store added, removed,
 * cloned, reordered or resized patterns, changed the channel count or edited
 * the order list, then rewrite the cells of every pattern that changed and
 * hot-reload. Returns whether the module changed.
 */
export async function syncSongStructure(song: SongStructure): Promise<boolean> {
  if (!_loaded) return false;
  // A song sharing no pattern with the module is another song being loaded
  // (the store takes its patterns before the replayer releases this module).
  if (_slotIds && song.patterns.length > 0 && !song.patterns.some(p => p.id !== undefined && _slotIds!.includes(p.id))) return false;
  return queueWrite(async (osl) => {
    const ops: number[] = [];
    const { stale, changed: shaped } = await shapeModule(osl, song, ops);
    for (const p of stale) await writePatternCells(osl, p, song.patterns[p].channels, ops);
    _slotIds = patternIdsOf(song);
    // A channel-count change rebuilds the player; the ops would hit the old layout.
    if (!_needsRebuild) await postOps(ops);
    // Marked inside the op, so a flush queued after it sees the edit.
    if (shaped) markEdited();
    return shaped;
  });
}

/**
 * Longest name the soundlib holds in memory. Not the format's limit: the file writer cuts to that, and a loaded name
 * one byte over it (IT holds 26, the writer keeps 25) must compare equal to itself.
 */
const SOUNDLIB_NAME_LENGTH = 31;

/**
 * Write the editor's instrument names into the module before it is saved. A name the module already shows is left
 * as loaded, so a song with no rename stays unedited. Returns whether a name changed.
 */
export async function syncInstrumentNames(instruments: readonly Pick<InstrumentConfig, 'id' | 'name'>[]): Promise<boolean> {
  if (!_loaded) return false;
  return queueWrite(async (osl) => {
    let changed = false;
    for (const { id, name } of instruments) {
      // U+FFFD is a byte an older import could not read, kept in a restored session: the module has the real one.
      if (name?.includes('\uFFFD')) continue;
      if (await osl.setInstrumentName(id, capInstrumentName(name ?? '', SOUNDLIB_NAME_LENGTH))) changed = true;
    }
    if (changed) markEdited();
    return changed;
  });
}

/**
 * Build the soundlib module for a song that was never imported (a fresh song
 * or one made in the editor), and activate the bridge on it. Called at play
 * time, so a concurrent import cannot be clobbered by an async init.
 *
 * The module gets the song's channel count, pattern lengths, order list AND
 * every cell. libopenmpt plays every command (Bxx, Dxx, Fxx, E6x, EEx, sample
 * effects) from this module while the hybrid route plays the synth notes, so
 * a module without the cells plays none of the song's commands.
 *
 * Returns the serialized XM, or null when creation failed or `cancelled()`
 * turned true while it was being built.
 */
/**
 * The sample pre-amp at which libopenmpt plays a sample at volume 64 at the
 * sample's own level (measured: 48, the soundlib default and OpenMPT's level
 * for an imported XM, plays it at 0.187 of it; the mixer gain is linear in
 * the pre-amp). OpenMPT's NormalSamplePreAmp for MixLevels::Compatible.
 */
const UNITY_SAMPLE_PREAMP = 256;

/**
 * The sample pre-amp of a module DEViLBOX builds from its own song. On a key a
 * Sampler plays through ToneEngine at getNormalizedVolume: its volume (at most
 * 0 dB) plus the Sampler's normalization offset. The pattern plays the same
 * note through libopenmpt, which ignores the instrument volume, so at the
 * default pre-amp the pattern sounded 12.5 dB under the key (reported
 * 2026-10-21: "very silent"). This pre-amp carries the offset, the headroom a
 * Sampler at full volume needs over its sample; samplerSampleGain carries the
 * volume in the sample itself, so a pattern note at volume 64 plays at the
 * key's level. The XM keeps the pre-amp in its SPA. chunk, so the saved song
 * plays the same. A song read from a module file keeps the soundlib's default
 * instead (isFromFile): its cells mix as many channels as the file did, at the
 * file's volumes, and at this pre-amp they clipped (2026-12-23, an 18-channel
 * .dbm peaked at 14 times full scale).
 */
export function builtSongSamplePreAmp(): number {
  return Math.round(UNITY_SAMPLE_PREAMP * Math.pow(10, instrumentOffsetDb('Sampler') / 20));
}

/** The song's patterns were read from a module file, not written in DEViLBOX. */
const isFromFile = (song: ModuleSong): boolean => song.patterns.some((p) => !!p.importMetadata?.sourceFile);

/**
 * The gain a Sampler's PCM is written at in the play-time module: its key level
 * (getNormalizedVolume) relative to the headroom builtSongSamplePreAmp holds.
 * XM samples have no volume that multiplies the volume column, so the level
 * lives in the PCM. At most 1, where the sample is written as it is. A module
 * that came from a file holds no such headroom, so nothing is taken off for it.
 */
export function samplerSampleGain(inst: Pick<InstrumentConfig, 'synthType' | 'volume'>, holdsHeadroom = true): number {
  const db = getNormalizedVolume(inst.synthType, inst.volume) - (holdsHeadroom ? instrumentOffsetDb('Sampler') : 0);
  return Math.min(1, Math.pow(10, db / 20));
}

/** A song to build a module from: its shape plus the tempo the module starts at. */
export interface ModuleSong extends SongStructure {
  initialSpeed: number;
  /** XM stores whole BPM; a fractional tempo is rounded. */
  initialBPM: number;
  patterns: (SongStructure['patterns'][number] & { importMetadata?: { sourceFile?: string } })[];
}

/**
 * Build a module from the song in the shared soundlib and return its XM bytes.
 * `foreign`: the song is not the tracker's (a DJ deck play). The build then
 * runs in the same queued op as a save of the tracker module and its bridge
 * state, and both are put back after, so the tracker song keeps its module and
 * edits. It cannot go through isolateForeignLoad: that holds the queue this
 * build waits on.
 */
export async function createModuleForSong(
  song: ModuleSong,
  cancelled: () => boolean,
  foreign = false,
): Promise<ArrayBuffer | null> {
  const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
  if (!foreign) return enqueue(() => buildModule(osl, song, cancelled));
  return enqueue(async () => {
    const saved = _loaded ? await osl.saveModule(liveFormat()) : null;
    const state = { _loaded, _dirty, _edited, _needsRebuild, _format, _saveAs, _dbmEffects, _playXm, _dxxBcd, _owned, _slotIds, _samplerSlots, _samplerSeen, _bodies, _levelRest, _holdsHeadroom };
    try {
      return await buildModule(osl, song, cancelled);
    } finally {
      ({ _loaded, _dirty, _edited, _needsRebuild, _format, _saveAs, _dbmEffects, _playXm, _dxxBcd, _owned, _slotIds, _samplerSlots, _samplerSeen, _bodies, _levelRest, _holdsHeadroom } = state);
      // A module that cannot be restored is gone: the bridge must not claim it.
      if (_loaded && !(saved && await osl.loadModule(saved).catch(() => false))) reset();
      else if (_loaded && _playXm) await osl.changeModTypeToXm(); // the XM file drops the MOD's channel panning
    }
  });
}

/** The module build of createModuleForSong; runs inside enqueue. */
async function buildModule(
  osl: Soundlib,
  song: ModuleSong,
  cancelled: () => boolean,
): Promise<ArrayBuffer | null> {
  await osl.destroyModule();
  const numPat = song.patterns.length || 1;
  if (!(await osl.createNewModule(1 /* XM */, song.numChannels || 4, numPat))) return null;
  markLoaded('xm');
  _holdsHeadroom = !isFromFile(song);
  if (_holdsHeadroom) await osl.setSamplePreAmp(builtSongSamplePreAmp());
  // libopenmpt sequences the song from this module, so it starts at the
  // song's tempo, not the XM default of 125 BPM / speed 6.
  await osl.setInitialSpeed(song.initialSpeed);
  await osl.setInitialTempo(Math.round(song.initialBPM));
  // createNewModule makes 64-row patterns and order [0, 1, 2, ...]; the song's
  // lengths (an 8-row song would play 56 rows of silence) and order list
  // ([0, 1, 0, 2]) differ, so the module takes the song's shape first.
  await shapeModule(osl, song, null);
  for (let p = 0; p < song.patterns.length; p++) {
    await writePatternCells(osl, p, song.patterns[p].channels, null);
  }
  _slotIds = patternIdsOf(song);
  for (const inst of song.instruments ?? []) await writeSamplerInstrument(osl, inst);
  for (const inst of song.instruments ?? []) if (isSampler(inst)) _bodies.set(inst.id, inst);
  if (cancelled()) return null;
  const data = await withInstrumentEdits(await osl.saveModule('xm'));
  if (data) _owned.add(data);
  return data;
}

/** The smallest song createModuleForSong builds: one empty 64-row pattern. */
const WARM_UP_SONG: ModuleSong = {
  numChannels: 4,
  patterns: [{ length: 64, channels: [] }],
  songPositions: [0],
  initialSpeed: 6,
  initialBPM: 125,
};

/**
 * Run one throw-away module build, so the first play() after a page load does
 * not pay the soundlib's one-time cost of its first build. Every play() of a
 * song without module data builds its module (createModuleForSong); the first
 * build after a load held the main thread ~60-80 ms inside createNewModule
 * (profiled 2026-10-23), a later one does not. That task sat between Play and
 * row 1, so the first notes of the first play stuttered on every synth. The
 * warm-up leaves no module and an inactive bridge, as before it ran; it does
 * nothing while the bridge holds a song's module.
 */
export async function warmModuleBuild(): Promise<void> {
  if (_loaded) return;
  const data = await createModuleForSong(WARM_UP_SONG, () => false);
  if (!data) return;
  const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
  await enqueue(async () => {
    // A build or an import after the warm-up replaced _owned (markLoaded): its
    // module stays.
    if (!_owned.has(data)) return;
    reset();
    await osl.destroyModule();
  });
}

/**
 * The c5Speed at which libopenmpt plays a Sampler's WAV at the pitch ToneEngine
 * gives it. ToneEngine plays the WAV at its own rate on `baseNote` (C4 when
 * unset) and scales by the note distance; libopenmpt plays c5Speed on OpenMPT
 * note 61. The cell reaching note 61 comes from mapNoteToOpenMPT and its
 * ToneEngine name from xmNoteToToneJS, so the two routes agree by construction.
 */
export function samplerC5Speed(wavRate: number, baseNote: string | undefined, cellFormat: SaveFormat): number {
  const cellAt61 = 61 - (mapNoteToOpenMPT(1, cellFormat) - 1);
  const semitones = noteToMidi(xmNoteToToneJS(cellAt61)) - noteToMidi(baseNote || 'C4');
  return Math.round(wavRate * Math.pow(2, semitones / 12));
}

/**
 * Write a Sampler instrument's WAV into the current module's sample for its id
 * (ensureInstrument, which adds the instrument when the module has none there),
 * at the pitch ToneEngine gives it (samplerC5Speed). Shared by the play-time module and the
 * exporter so both carry the same sample; `gain` scales the PCM (the play-time
 * module passes samplerSampleGain). `rateAt61` is the playback rate the exporter
 * worked out for note 61 (its cells are named by the song's format, not the
 * target's). Returns whether the slot was written.
 */
export async function writeSamplerSlot(osl: Soundlib, inst: InstrumentConfig, cellFormat: SaveFormat, gain = 1, rateAt61?: number): Promise<boolean> {
  if (!writesAsModuleSample(inst)) return false;
  const sample = inst.sample;
  if (!sample || !samplerSource(sample)) return false;
  const bytes = await samplerWavBytes(sample);
  if (!bytes) return false;
  const wav = await samplerPcm(bytes);
  if (!wav || wav.pcm.length === 0) return false;
  const slot = await osl.ensureInstrument(inst.id);
  if (!slot) return false;
  const pcm = Int16Array.from(wav.pcm, (x) => Math.max(-32768, Math.min(32767, Math.round(x * gain * 32767))));
  const c5Speed = rateAt61 === undefined ? samplerC5Speed(wav.sampleRate, sample.baseNote, cellFormat) : Math.round(wav.sampleRate * rateAt61);
  if (!(await osl.setSampleData(slot, pcm, c5Speed, false))) return false;
  // The loop is written after the data: replacing the data leaves the old loop flags on the new length.
  const type = sample.loop ? (sample.loopType === 'pingpong' ? 'pingpong' : 'forward') : 'off';
  await osl.setSampleLoop(slot, sample.loopStart || 0, sample.loopEnd || 0, type);
  return true;
}

/**
 * What a Sampler instrument's sample data comes from: the WAV bytes the editor
 * decoded, or the URL the sample was saved with. A restored song carries only
 * the URL (snapshotSong drops the bytes), so the URL is the persisted truth and
 * the bytes a cache of it. Null when the instrument has neither.
 */
function samplerSource(sample: SampleConfig): ArrayBuffer | string | null {
  if (sample.audioBuffer && sample.audioBuffer.byteLength > 0) return sample.audioBuffer;
  return sample.url ? sample.url : null;
}

/**
 * The mono PCM of a Sampler sample's bytes. A WAV is read as it is; any other
 * file the keyboard plays (an MP3, OGG or FLAC dropped on the app) is decoded by
 * ToneEngine's decoder, the one the keyboard plays it through, at that decoder's
 * rate. Null when neither can read the bytes.
 */
async function samplerPcm(bytes: Uint8Array): Promise<{ pcm: Float32Array; sampleRate: number } | null> {
  const { decodeWavBytes } = await import('@/bridge/analysis/SampleSpectrum');
  const wav = decodeWavBytes(bytes);
  if (wav) return wav;
  try {
    const { getToneEngine } = await import('@engine/ToneEngine');
    const buffer = await getToneEngine().decodeAudioData(bytes);
    const pcm = new Float32Array(buffer.length);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const channel = buffer.getChannelData(c);
      for (let i = 0; i < pcm.length; i++) pcm[i] += channel[i] / buffer.numberOfChannels;
    }
    return { pcm, sampleRate: buffer.sampleRate };
  } catch {
    return null;
  }
}

/** A sample's own mono PCM and rate; null when its bytes cannot be read. */
export async function samplerSamplePcm(sample: SampleConfig): Promise<{ pcm: Float32Array; sampleRate: number } | null> {
  const bytes = await samplerWavBytes(sample);
  return bytes ? samplerPcm(bytes) : null;
}

/** The WAV bytes of a Sampler sample (its own frames only), read from the URL when the bytes are not in memory. */
async function samplerWavBytes(sample: SampleConfig): Promise<Uint8Array | null> {
  const source = samplerSource(sample);
  if (source === null) return null;
  if (typeof source !== 'string') return new Uint8Array(ownFramesWav(source, sample.sampleRate));
  try {
    const response = await fetch(source);
    return response.ok ? new Uint8Array(ownFramesWav(await response.arrayBuffer(), sample.sampleRate)) : null;
  } catch {
    return null;
  }
}

/**
 * writeSamplerSlot for the play-time module, which leaves a slot holding an
 * imported sample alone and remembers which slots it filled. Runs inside enqueue.
 * Returns whether the module changed.
 */
async function writeSamplerInstrument(osl: Soundlib, inst: InstrumentConfig): Promise<boolean> {
  if (!writesAsModuleSample(inst)) return false;
  const source = inst.sample ? samplerSource(inst.sample) : null;
  if (source === null) return false;
  _samplerSeen.set(inst.id, { source, volume: inst.volume });
  if (!_samplerSlots.has(inst.id) && await osl.instrumentHasAudio(inst.id)) return false;
  await readyModForSample(osl, inst.sample!);
  const take = await takeGain(osl, inst.id, inst.sample!, Math.pow(10, inst.volume / 20));
  if (!(await writeSamplerSlot(osl, inst, _format, take?.gain ?? samplerSampleGain(inst, _holdsHeadroom)))) return false;
  _samplerSlots.set(inst.id, source);
  setLevelRest(inst.id, take?.rest ?? 1);
  return true;
}

/** Load_mod.cpp: the sample pre-amp of a MOD, 256 / channels within 32 to 128. */
const modVoiceLevel = (channels: number): number => Math.min(128, Math.max(32, Math.floor(256 / channels))) / 256;

/**
 * A rendered take plays in the pattern as loud as on the key: the gain over its sample data that makes up for the
 * module's mixer and the slot's own volume, as far as 16 bits hold it, and the rest. Null for any other sample, and
 * for a module whose mix level is not known (S3M, IT): those play at the level of the file's samples.
 */
async function takeGain(osl: Soundlib, instrumentId: number, sample: SampleConfig, volume = 1): Promise<{ gain: number; rest: number } | null> {
  if (sample.songLevel === undefined || (_saveAs !== 'mod' && _saveAs !== 'xm')) return null;
  const slot = await osl.ensureInstrument(instrumentId);
  const saved = _saveAs === 'xm' ? await osl.saveModule('xm') : null;
  const mixer = _saveAs === 'mod' ? modVoiceLevel(await osl.getNumChannels()) : saved && xmVoiceLevel(saved);
  const wav = await samplerSamplePcm(sample);
  if (!slot || !mixer || !wav) return null;
  const { defaultVol, globalVol } = await osl.getSampleInfo(slot);
  const wanted = (sample.songLevel * volume) / (mixer * (defaultVol / 256) * (globalVol / 64));
  if (!(wanted > 0) || !Number.isFinite(wanted)) return null;
  const gain = Math.min(wanted, 1 / wav.pcm.reduce((peak, v) => Math.max(peak, Math.abs(v)), 1e-4));
  return { gain, rest: wanted / gain };
}

/** The gain an instrument's isolation slot adds for a rendered take louder than one full-scale sample of the module. */
export const levelRest = (instrumentId: number): number => _levelRest.get(instrumentId) ?? 1;

function setLevelRest(instrumentId: number, rest: number): void {
  if (rest === levelRest(instrumentId)) return;
  if (rest === 1) _levelRest.delete(instrumentId);
  else _levelRest.set(instrumentId, rest);
  void import('@engine/instrumentSongVolume')
    .then((m) => m.moveLevelRest(instrumentId))
    .catch((error) => console.warn('[OpenMPTEditBridge] Take level not moved:', error));
}

/** The highest rate a MOD's finetune reaches from its 8287 Hz, and the lowest: -8 to +7 eighths of a semitone. */
const modHoldsRate = (rate: number): boolean => {
  const eighths = 96 * Math.log2(rate / 8287);
  return eighths > -8.5 && eighths < 7.5;
};
const MOD_SAMPLE_BYTES = 0xffff * 2;

/**
 * Make a loaded MOD take a sample of the editor. Its empty slots often have the default volume 0, which no soundlib
 * call sets, so the volume is written in the saved file and read back. And it holds a sample's finetune only, no rate
 * (syncSampleEdit): a sample at another rate or too long for it is played from the module turned XM.
 */
async function readyModForSample(osl: Soundlib, sample: SampleConfig): Promise<void> {
  if (_saveAs !== 'mod' || _playXm) return;
  await openSilentModSlots(osl);
  const wav = await samplerSamplePcm(sample);
  if (!wav || (modHoldsRate(samplerC5Speed(wav.sampleRate, sample.baseNote, _format)) && wav.pcm.length <= MOD_SAMPLE_BYTES)) return;
  _playXm = await osl.changeModTypeToXm();
}

/** Give every empty sample slot at volume 0 the volume 64. The slots hold two silent frames while the file is read back: a MOD with empty slots at 64 reads as another tracker's. */
async function openSilentModSlots(osl: Soundlib): Promise<void> {
  const { numSamples } = await osl.getModuleInfo();
  const slots: number[] = [];
  for (let i = 1; i <= numSamples; i++) {
    const { length, defaultVol } = await osl.getSampleInfo(i);
    if (length === 0 && defaultVol === 0) slots.push(i);
  }
  if (slots.length === 0) return;
  const names = await osl.getSampleNames();
  for (const slot of slots) await osl.setSampleData(slot, new Int8Array(2), 8287, false);
  const file = await osl.saveModule('mod');
  const opened = file?.slice(0) ?? null;
  if (opened) for (const slot of slots) new Uint8Array(opened)[MOD_SAMPLE_HEADERS + (slot - 1) * 30 + 25] = 64;
  if (!opened || !(await osl.loadModule(opened).catch(() => false))) {
    if (!file || !(await osl.loadModule(file).catch(() => false))) { clearState(); return; }
  }
  for (const slot of slots) {
    await osl.clearInstrument(slot);
    if (names[slot - 1]) { await osl.ensureInstrument(slot); await osl.setInstrumentName(slot, names[slot - 1]); }
  }
}
/** The 31 sample headers of a MOD follow its 20-byte title. */
const MOD_SAMPLE_HEADERS = 20;

/**
 * Give the module the samples of Sampler instruments added or reloaded in the
 * editor after it was built: libopenmpt plays Sampler notes (ToneEngine leaves
 * them to it), so an instrument missing from the module is silent in the song.
 * Instruments whose sample source is unchanged since the last call cost nothing.
 * Returns whether the module changed (then it hot-reloads).
 */
export async function syncSamplerInstruments(instruments: readonly InstrumentConfig[], prev: readonly InstrumentConfig[] = []): Promise<boolean> {
  if (!_loaded) return false;
  trackInstrumentEdits(instruments, prev);
  const pending = instruments.filter((inst) =>
    (inst.synthType === 'Sampler' || inst.synthType === 'Player')
    && !!inst.sample && samplerSource(inst.sample) !== null
    && !sameSeen(_samplerSeen.get(inst.id), samplerSource(inst.sample), inst.volume));
  if (pending.length === 0) return false;
  return queueWrite(async (osl) => {
    let any = false;
    for (const inst of pending) if (await writeSamplerInstrument(osl, inst)) any = true;
    if (any) { _needsRebuild = true; markEdited(); }
    return any;
  });
}

/** The play-time module sounds this Sampler from a slot the bridge wrote, at the instrument's volume. */
export function bridgePlaysSampler(instrumentId: number): boolean {
  return _samplerSlots.has(instrumentId) || (_saveAs === 'xm' && !_playXm && _bodies.get(instrumentId)?.metadata?.importedFrom === 'XI');
}

function sameSeen(seen: { source: ArrayBuffer | string; volume: number | undefined } | undefined,
  source: ArrayBuffer | string | null, volume: number | undefined): boolean {
  return !!seen && seen.source === source && seen.volume === volume;
}


/**
 * A stored song (.dbx, session) holds the module bytes it was imported from and its edited samples in
 * the instruments. A sample enhanced at another rate (Enhance All Samples: 16-bit at 48 kHz, sampleRate
 * kept at the MOD rate) is sent to the adopted module again, so a reload plays the enhanced data.
 * shortcut: an edit that kept the original rate is not detected here; upgrade with a stored edit mark.
 */
export async function syncEnhancedSamples(instruments: readonly InstrumentConfig[]): Promise<void> {
  if (!_loaded) return;
  for (const inst of instruments) {
    const sample = inst.sample;
    if (!sample?.url) continue;
    const bytes = await samplerWavBytes(sample);
    const isWav = bytes && bytes.length >= 28 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF';
    const rate = isWav ? new DataView(bytes.buffer, bytes.byteOffset).getUint32(24, true) : 0;
    if (rate && rate !== (sample.sampleRate || 8363)) await syncSampleEdit(inst.id, sample, { loop: false, data: true });
  }
}
/**
 * Forward a sample edit (loop moved, data replaced) to the OpenMPT soundlib, then hot-reload the
 * player: it holds its own copy of the module, so the instrument store's edit reaches it only here.
 * The sample is the one the importer read for the instrument (getInstrumentSample): in an XM / IT
 * with instruments its number is not the instrument id, which is another instrument's sample there.
 */
export async function syncSampleEdit(instrumentId: number, sample: SampleConfig, edit: SampleEdit): Promise<void> {
  if (!_loaded) return;
  if (_samplerSlots.has(instrumentId)) {
    // A slot this bridge filled from a Sampler: write it the same way again, at the Sampler's pitch.
    const config = { id: instrumentId, synthType: 'Sampler', sample, volume: _samplerSeen.get(instrumentId)?.volume } as InstrumentConfig;
    return queueWrite(async (osl) => {
      if (await writeSamplerInstrument(osl, config)) { _needsRebuild = true; markEdited(); }
    });
  }
  // Marked before the write: a flush now must not return early on a clean bridge.
  _dirty = true;
  _needsRebuild = true;
  return queueWrite(async (osl) => {
    if (edit.data && sample.songLevel !== undefined) await readyModForSample(osl, sample);
    const slot = await osl.getInstrumentSample(instrumentId);
    if (!slot) return;
    // Loop frames are at sample.sampleRate (the rate the original plays at its pitch, see
    // sampleLoopView); the edited WAV may run at another rate (persistSampleBuffer writes the
    // processor's rate and keeps sampleRate and the loop), so `scale` maps them onto the new PCM.
    let scale = 1;
    const bytes = edit.data ? await samplerWavBytes(sample) : null;
    const wav = bytes ? await samplerPcm(bytes) : null;
    if (wav && wav.pcm.length > 0) {
      const origRate = sample.sampleRate || 8363;
      const take = await takeGain(osl, instrumentId, sample);
      setLevelRest(instrumentId, take?.rest ?? 1);
      const level = 32767 * (take?.gain ?? 1);
      let pcm: Int16Array = Int16Array.from(wav.pcm, (x) => Math.max(-32768, Math.min(32767, Math.round(x * level))));
      let c5 = wav.sampleRate;
      // A MOD stores finetune only, no rate, so SaveMod drops the rate the WAV needs (the player would
      // play it octaves low). The module becomes an XM in memory instead, which keeps the 16-bit data
      // at its own rate and every sample at its MOD pitch; the song stays a MOD for its exports.
      if (_saveAs === 'mod' && wav.sampleRate !== origRate && !_playXm) _playXm = await osl.changeModTypeToXm();
      if (_saveAs === 'mod' && wav.sampleRate !== origRate && !_playXm) {
        // A soundlib without the type change: resample to the original rate, the pitch the MOD holds.
        const { resample } = await import('@lib/export/neogeo/neoGeoCompose');
        pcm = resample(pcm, wav.sampleRate, origRate);
        c5 = origRate;
      }
      scale = c5 / origRate;
      await osl.setSampleData(slot, pcm, c5, false);
    }
    // The loop is written after the data: replacing the data leaves the old loop flags on the new length.
    const type = sample.loop ? (sample.loopType === 'pingpong' ? 'pingpong' : 'forward') : 'off';
    await osl.setSampleLoop(slot, (sample.loopStart || 0) * scale, (sample.loopEnd || 0) * scale, type);
    _dirty = true;
    scheduleHotReload();
  });
}

/**
 * Serialize the current soundlib state to a binary module buffer.
 * Used to reload into LibopenmptEngine after edits.
 * Clears the dirty flag on success.
 */
export async function serialize(): Promise<ArrayBuffer | null> {
  if (!_loaded) return null;

  // Cancel any pending debounced hot-reload — the caller is taking ownership
  // of the serialized buffer (typically the play() path doing a fresh loadTune).
  if (_hotReloadTimer) {
    clearTimeout(_hotReloadTimer);
    _hotReloadTimer = null;
  }

  const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
  const result = await enqueue(() => savePlayable(osl));
  if (result) {
    _dirty = false;
    _owned.add(result);
  }
  return result;
}

/**
 * Flush any pending hot-reload immediately.
 * Cancels the debounce timer and forces a serialization + LibopenmptEngine.hotReload
 * if the bridge is dirty. Call this from the play() path so the engine never plays
 * a stale buffer because edits were still queued.
 */
export async function flush(): Promise<void> {
  if (_hotReloadTimer) {
    clearTimeout(_hotReloadTimer);
    _hotReloadTimer = null;
  }
  if (!_loaded) return;
  try {
    const { LibopenmptEngine } = await import('@engine/libopenmpt/LibopenmptEngine');
    if (!LibopenmptEngine.hasInstance()) return;
    // Dirtiness is read in the queue, after every write queued before this flush.
    const data = await queueWrite((osl) => _loaded && _dirty ? savePlayable(osl) : Promise.resolve(null));
    if (data) {
      deliver(LibopenmptEngine.getInstance(), data);
      _dirty = false;
    }
  } catch {
    // Serialization or engine not available
  }
}

/**
 * Release the bridge unless its module holds the song `data` stands for (the
 * same song reloading keeps it, and its edits). Run before a song reaches the
 * store: pattern ids are no song identity (every OpenMPT import names its
 * patterns pat-0, pat-1, ...), so a held module took the next song's
 * structure sync and was reshaped to it (row 1191).
 */
export function releaseUnlessOwns(data: ArrayBuffer | undefined | null): void {
  // The tracker's own song change, so also inside isolateForeignLoad (a DJ deck parsing beside it): reset()'s
  // guard there is for the deck parse's resets. Skipped, the bridge kept song A while song B reached the store.
  if (!ownsSongData(data)) clearState();
}

/** Reset the bridge state (on song unload / new import). */
export function reset(): void {
  if (_foreignLoads > 0) return;
  clearState();
}

function clearState(): void {
  if (_hotReloadTimer) {
    clearTimeout(_hotReloadTimer);
    _hotReloadTimer = null;
  }
  _loaded = false;
  _dirty = false;
  _needsRebuild = false;
  _edited = false;
  _format = 'mod';
  _saveAs = 'mod';
  _dbmEffects = false;
  _playXm = false;
  _dxxBcd = true;
  _owned = new WeakSet<ArrayBuffer>();
  _slotIds = null;
  _positionSlots = null;
  _samplerSlots = new Map();
  _samplerSeen = new Map();
  _bodies = new Map();
  _levelRest = new Map();
  _holdsHeadroom = false;
  _moduleHasInstruments = false;
  _heldAtLoad = new Set();
}
