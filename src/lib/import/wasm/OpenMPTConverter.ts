/**
 * OpenMPTConverter — Convert OpenMPT WASM module data into TrackerSong
 *
 * Bridges the gap between the OpenMPT CSoundFile WASM module and DEViLBOX's
 * internal TrackerSong format. This replaces the TypeScript-based S3M/IT/XM/MOD
 * parsers with the reference OpenMPT implementation.
 */

import { PSA_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { moduleOPLInstrument } from '@/lib/import/formats/oplRegisters';
import { s3mAdlibInstrument } from '@/lib/import/formats/s3mAdlibInstrument';
import { extendedS3MToGrid } from '@/lib/import/formats/s3mExtendedEffect';
import { easyTraxLayout } from '@/lib/import/formats/easyTraxLayout';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, ChannelData, TrackerCell } from '@/types/tracker';
import type { InstrumentConfig, SampleConfig } from '@/types/instrument';
import { createWavFile, arrayBufferToBase64 } from '../InstrumentConverter';
import * as osl from './OpenMPTSoundlib';
import type { SaveFormat } from './OpenMPTSoundlib';
import { flowRules, rowToBcd } from '@/lib/tracker/flowRules';
import { remapPositionJumps } from '@/lib/import/formats/orderMarkers';

/** Map OpenMPT type string → TrackerFormat */
function mapFormat(type: string): TrackerFormat {
  switch (type.toUpperCase()) {
    case 'MOD': return 'MOD';
    case 'XM':  return 'XM';
    case 'IT':  return 'IT';
    case 'S3M': return 'S3M';
    // Amiga formats that DEViLBOX has native TrackerFormat entries for
    case 'OKT':  return 'OKT';
    case 'MED':  return 'MED';
    case 'DIGI': return 'DIGI';
    case 'DBM':  return 'DBM';
    case 'SFX':  return 'SFX';
    // All other PC/exotic formats → treat as IT-compatible for editing
    default:    return 'IT';
  }
}

/**
 * Map OpenMPT note value (1-120) to DEViLBOX note value (1-96, 97=keyoff).
 *
 * OpenMPT adds an internal offset when loading each format:
 *   MOD: period table lookup adds +36 vs ProTracker convention (PT C-1 = OPM 49)
 *   XM:  note byte + 12 (OpenMPT C-5 = 61 vs FT2/DEViLBOX C-4 = 49)
 *   S3M/IT: packed octave formula adds +12
 * We subtract the format-specific offset so notes display as they do in
 * the native tracker (e.g. PT Clone shows C-3, we show C-3).
 */
export function mapNote(openmptNote: number, format: TrackerFormat): number {
  if (openmptNote === 0) return 0;         // Empty
  if (openmptNote === 255) return 97;      // Note Off → XM note-off
  if (openmptNote === 254) return 97;      // Note Cut → treat as note-off
  if (openmptNote === 253) return 97;      // Fade → treat as note-off
  if (openmptNote >= 1 && openmptNote <= 120) {
    // MOD: OpenMPT adds +36 offset (PT C-1 → OPM 49, PT C-3 → OPM 73)
    // XM/S3M/IT: OpenMPT adds +12 offset (FT2 C-4 → OPM 61)
    const offset = format === 'MOD' ? 36 : 12;
    const adjusted = openmptNote - offset;
    return Math.max(1, Math.min(adjusted, 96));
  }
  return 0;
}

/**
 * DEViLBOX note -> OpenMPT note: the exact inverse of `mapNote`, by the
 * format the CELL was named in (its song's source format), not the format
 * being written. OpenMPT's note is format-free - 61 plays a sample at its
 * base speed in every format - so a MOD cell (ProTracker naming, 25 = C-2)
 * gains 36 and an XM/IT/S3M cell (FT2 naming, 49 = C-4) gains 12. Writing
 * the note unchanged, as the edit bridge and the exporter did, put MOD notes
 * three octaves and XM notes one octave low.
 */
export function mapNoteToOpenMPT(note: number, cellFormat: TrackerFormat | string | undefined): number {
  if (note === 0) return 0;
  if (note === 97) return 255;            // Note-off -> NOTE_KEYOFF
  if (note < 1 || note > 96) return 0;
  return Math.min(120, note + (String(cellFormat).toUpperCase() === 'MOD' ? 36 : 12));
}

/** Map OpenMPT volume command + value → DEViLBOX volume column byte */
function mapVolumeColumn(volcmd: number, vol: number): number {
  // OpenMPT VolumeCommand enum:
  // 0=NONE, 1=Volume(0x10-0x50), 2=Panning, 3=VolSlideUp, 4=VolSlideDown,
  // 5=FineVolSlideUp, 6=FineVolSlideDown, 7=VibSpeed, 8=VibDepth,
  // 9=PanSlideLeft, 10=PanSlideRight, 11=TonePorta, 12=Portamento
  switch (volcmd) {
    case 0: return 0; // None
    case 1: return 0x10 + Math.min(vol, 64); // Volume set (0x10-0x50)
    case 2: return 0xC0 + (vol >> 2); // Panning
    case 3: return 0x60 + vol; // Vol slide up
    case 4: return 0x70 + vol; // Vol slide down
    case 5: return 0x80 + vol; // Fine vol slide up
    case 6: return 0x90 + vol; // Fine vol slide down
    case 7: return 0xA0 + vol; // Vibrato speed
    case 8: return 0xB0 + vol; // Vibrato depth
    case 11: return 0xF0 + vol; // Tone portamento
    default: return 0;
  }
}

/**
 * Map OpenMPT internal EffectCommand → DEViLBOX/XM effect type + adjusted param.
 *
 * OpenMPT CMD_* enum: 0=None, 1=Arpeggio, 2=PortaUp, 3=PortaDown, 4=TonePorta,
 * 5=Vibrato, 6=TonePortaVol, 7=VibratoVol, 8=Tremolo, 9=Panning, 10=Offset,
 * 11=VolSlide, 12=PosJump, 13=Volume, 14=PatBreak, 15=Retrig, 16=Speed, 17=Tempo,
 * 18=Tremor, 19=ModCmdEx(Exx), 20=S3MCmdEx, 21-24=ChanVol/GlobalVol, 25=KeyOff...
 *
 * XM/DEViLBOX effTyp: 0=Arpeggio, 1=PortaUp, 2=PortaDown, 3=TonePorta, 4=Vibrato,
 * 5=TonePortaVol, 6=VibratoVol, 7=Tremolo, 8=Panning, 9=Offset, 10(A)=VolSlide,
 * 11(B)=PosJump, 12(C)=Volume, 13(D)=PatBreak, 14(E)=Extended, 15(F)=SetSpeed/Tempo,
 * 16(G)=GlobalVol, 17(H)=GlobalVolSlide, 20(K)=KeyOff+VolSlide, 21(L)=SetEnvPos,
 * 25(P)=PanSlide, 27(R)=MultiRetrig, 29(T)=Tremor, 33(X)=ExtraFinePorts
 */
function mapEffect(cmd: number, param: number): { effTyp: number; eff: number } {
  switch (cmd) {
    case 0:  return { effTyp: 0, eff: 0 }; // CMD_NONE → empty
    case 1:  return { effTyp: 0, eff: param }; // CMD_ARPEGGIO → 0xy
    case 2:  return { effTyp: 1, eff: param }; // CMD_PORTAMENTOUP → 1xx
    case 3:  return { effTyp: 2, eff: param }; // CMD_PORTAMENTODOWN → 2xx
    case 4:  return { effTyp: 3, eff: param }; // CMD_TONEPORTAMENTO → 3xx
    case 5:  return { effTyp: 4, eff: param }; // CMD_VIBRATO → 4xy
    case 6:  return { effTyp: 5, eff: param }; // CMD_TONEPORTAVOL → 5xy
    case 7:  return { effTyp: 6, eff: param }; // CMD_VIBRATOVOL → 6xy
    case 8:  return { effTyp: 7, eff: param }; // CMD_TREMOLO → 7xy
    case 9:  return { effTyp: 8, eff: param }; // CMD_PANNING8 → 8xx
    case 10: return { effTyp: 9, eff: param }; // CMD_OFFSET → 9xx
    case 11: return { effTyp: 10, eff: param }; // CMD_VOLUMESLIDE → Axy
    case 12: return { effTyp: 11, eff: param }; // CMD_POSITIONJUMP → Bxx
    case 13: return { effTyp: 12, eff: param }; // CMD_VOLUME → Cxx
    case 14: return { effTyp: 13, eff: param }; // CMD_PATTERNBREAK → Dxx
    case 15: return { effTyp: 27, eff: param }; // CMD_RETRIG → Rxy (multi-retrig)
    case 16: return { effTyp: param >= 0x20 ? PSA_FX.speed : 15, eff: param }; // CMD_SPEED → Fxx; Fxx from 20h is a tempo
    case 17: return { effTyp: 15, eff: param }; // CMD_TEMPO → Fxx (tempo >= 0x20)
    case 18: return { effTyp: 29, eff: param }; // CMD_TREMOR → Txy
    case 19: return { effTyp: 14, eff: param }; // CMD_MODCMDEX → Exy (extended)
    case 20: { // CMD_S3MCMDEX → convert to XM extended (Exy)
      const extended = extendedS3MToGrid(param);
      return extended === null ? { effTyp: 0, eff: 0 } : { effTyp: 14, eff: extended };
    }
    case 21: return { effTyp: 0, eff: 0 }; // CMD_CHANNELVOLUME (no XM equiv)
    case 22: return { effTyp: 0, eff: 0 }; // CMD_CHANNELVOLSLIDE (no XM equiv)
    case 23: return { effTyp: 16, eff: param }; // CMD_GLOBALVOLUME → Gxx
    case 24: return { effTyp: 17, eff: param }; // CMD_GLOBALVOLSLIDE → Hxy
    case 25: return { effTyp: 20, eff: param }; // CMD_KEYOFF → Kxx
    case 26: return { effTyp: 4, eff: param }; // CMD_FINEVIBRATO → 4xy (approx)
    case 27: return { effTyp: 25, eff: param }; // CMD_PANBRELLO → Yxy → Pxy (approx)
    case 28: return { effTyp: 33, eff: param }; // CMD_XFINEPORTAUPDOWN → Xxx
    case 29: return { effTyp: 25, eff: param }; // CMD_PANNINGSLIDE → Pxy
    case 30: return { effTyp: 21, eff: param }; // CMD_SETENVPOSITION → Lxx
    case 31: return { effTyp: 0, eff: 0 }; // CMD_MIDI — handled separately in buildChannelData
    default: return { effTyp: 0, eff: 0 }; // Unknown → empty
  }
}

type DSPMacroMap = Map<number, { type: number; bufLen: number; feedback: number }>;

/** Convert OpenMPT pattern data cell array to ChannelData */
function buildChannelData(
  channelIdx: number,
  rows: osl.PatternCell[][],
  numRows: number,
  format: TrackerFormat,
  dspMacroMap: DSPMacroMap = new Map(),
): ChannelData {
  const cells: TrackerCell[] = [];
  const dxxBcd = flowRules({ format }).dxxBcd;

  for (let r = 0; r < numRows; r++) {
    const cell = rows[r]?.[channelIdx];
    if (!cell) {
      cells.push({
        note: 0, instrument: 0, volume: 0,
        effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
      });
      continue;
    }

    let effTyp = 0, eff = 0, effTyp2 = 0, eff2 = 0;

    if (cell.command === 31) {
      // CMD_MIDI — look up in DSP macro map (Symphonie DSP echo events)
      const macroIdx = cell.param >= 0x80 ? cell.param - 0x80 : cell.param;
      const dsp = dspMacroMap.get(macroIdx);
      if (dsp) {
        // Col 1: 0x50 ('D') + bufLen — shows "Dxx" for buffer length
        // Col 2: 0x50+type ('C/E/L/X') + feedback — shows type letter + feedback
        effTyp  = osl.DSP_EFFECT_MARKER;            // always 0x50 → 'D'
        eff     = dsp.bufLen;
        effTyp2 = osl.DSP_EFFECT_MARKER + (dsp.type & 0x07); // 0x50+type → type letter
        eff2    = dsp.feedback;
      }
    } else {
      const fx = mapEffect(cell.command, cell.param);
      effTyp = fx.effTyp;
      // libopenmpt holds a decimal break row (ConvertModCommand / S3MConvert decode the file's BCD); the cell holds the typed byte
      eff    = fx.effTyp === 13 && dxxBcd ? rowToBcd(fx.eff) : fx.eff;
    }

    cells.push({
      note: mapNote(cell.note, format),
      instrument: cell.instrument,
      volume: mapVolumeColumn(cell.volcmd, cell.vol),
      effTyp,
      eff,
      effTyp2,
      eff2,
    });
  }

  return {
    id: `ch-${channelIdx}`,
    name: `Ch ${channelIdx + 1}`,
    rows: cells,
    muted: false,
    solo: false,
    collapsed: false,
    volume: 100,
    pan: 0,
    instrumentId: null,
    color: null,
  };
}

/**
 * Parse a tracker module using the OpenMPT WASM soundlib and return a TrackerSong.
 * Replaces the TypeScript S3M/IT/XM/MOD parsers with the reference C++ implementation.
 */
/**
 * The PCM, loop and tuning of OpenMPT sample `sampleIdx` (1-based) of the
 * module the soundlib holds, as the Sampler plays it (note preview, jam,
 * note entry). Undefined for an empty slot or a failed read.
 */
export async function readOpenMPTSampleConfig(sampleIdx: number): Promise<SampleConfig | undefined> {
  try {
    const smpInfo = await osl.getSampleInfo(sampleIdx);
    if (smpInfo && smpInfo.length > 0) {
      const { data } = await osl.getSampleData(sampleIdx);

      // Convert PCM to WAV-wrapped ArrayBuffer for decodeAudioData()
      let audioBuffer: ArrayBuffer;
      const c5Speed = smpInfo.c5Speed || 8363;
      const loopWav = smpInfo.hasLoop ? { start: smpInfo.loopStart, end: smpInfo.loopEnd } : undefined;
      if (data instanceof Int16Array && data.length > 0) {
        audioBuffer = createWavFile(data, c5Speed, loopWav);
      } else if (data instanceof Int8Array && data.length > 0) {
        // Upscale 8-bit → 16-bit
        const pcm16 = new Int16Array(data.length);
        for (let s = 0; s < data.length; s++) pcm16[s] = data[s] << 8;
        audioBuffer = createWavFile(pcm16, c5Speed, loopWav);
      } else {
        audioBuffer = new ArrayBuffer(0);
      }

      // Generate data URL from WAV for URL-based loading path
      const sampleUrl = audioBuffer.byteLength > 0
        ? `data:audio/wav;base64,${arrayBufferToBase64(audioBuffer)}`
        : '';

      // The sample plays at c5Speed on OpenMPT C-5 (note 61), which mapNote
      // shows as grid note 49 = C-4 = MIDI 60. c5Speed is GetSampleRate, which
      // already holds an XM/MOD sample's RelativeTone and FineTune: base C4,
      // no detune, or both count twice.
      return {
        audioBuffer,
        url: sampleUrl,
        baseNote: 'C4',
        detune: 0,
        loop: smpInfo.hasLoop,
        loopType: smpInfo.pingPongLoop ? 'pingpong' : (smpInfo.hasLoop ? 'forward' : 'off'),
        loopStart: smpInfo.loopStart,
        loopEnd: smpInfo.loopEnd,
        sustainLoop: smpInfo.hasSustainLoop,
        sustainLoopStart: smpInfo.sustainStart,
        sustainLoopEnd: smpInfo.sustainEnd,
        sampleRate: smpInfo.c5Speed || 8363,
        reverse: false,
        playbackRate: 1,
      };
    }
  } catch {
    // Sample extraction failed for this index
  }
  return undefined;
}

/**
 * How the edit bridge holds each module file libopenmpt plays from its own bytes, keyed by the
 * file's format (a pattern's sourceFormat, else the song's): the format whose note numbering the
 * cells use, and for a file libopenmpt loads but cannot write, the container an edited copy plays
 * from. IT is the nearest to both (thoughts/shared/research/imported-song-level-2026-12-23.md).
 */
const ADOPTED: Partial<Record<string, { format: SaveFormat; dxxBcd?: boolean; saveAs?: SaveFormat; dbmEffects?: boolean }>> = {
  MOD: { format: 'mod' }, XM: { format: 'xm' }, S3M: { format: 's3m' }, IT: { format: 'it' }, MPTM: { format: 'it' }, DIGI: { format: 'mod' },
  DBM: { format: 'it', dbmEffects: true },
  DigitalSymphony: { format: 'mod', dxxBcd: false, saveAs: 'it' },
  PTM: { format: 's3m' }, PT36: { format: 'mod' },
};

/**
 * The native MOD and XM parsers (PCTrackerParsers) leave playback to libopenmpt
 * through libopenmptFileData but never load that module into the soundlib, so
 * the edit bridge stayed off and no cell edit reached playback. Load it and
 * activate the bridge, as parseWithOpenMPT does for the formats it converts.
 */
export async function adoptOpenMPTModule(song: Pick<TrackerSong, 'format' | 'libopenmptFileData' | 'patterns'>): Promise<boolean> {
  const byFormat = ADOPTED[String(song.format)];
  const how = byFormat && (ADOPTED[String(song.patterns[0]?.importMetadata?.sourceFormat)] ?? byFormat);
  const bridge = await import('@engine/libopenmpt/OpenMPTEditBridge');
  if (!how || !song.libopenmptFileData || bridge.ownsSongData(song.libopenmptFileData)) return false;
  try {
    if (!(await osl.loadModule(song.libopenmptFileData.slice(0)))) return false;
  } catch (err) {
    console.warn('[OpenMPT WASM] Soundlib unavailable, pattern edits stay out of playback:', err);
    return false;
  }
  bridge.markLoaded(how.format, song.libopenmptFileData, song.patterns.map(p => p.id), how.dxxBcd, how);
  return bridge.isActive();
}

/**
 * A native parser that leaves the samples to libopenmpt (the song plays from
 * libopenmptFileData) emits Sampler instruments with no PCM, so nothing sounds
 * when they are played from the keyboard. Fill each from the OpenMPT sample of
 * the same number. Only when no instrument carries PCM: there the parser read
 * none, and instrument number = sample number (sample-based formats).
 */
export async function attachOpenMPTSamples(song: TrackerSong, foreign = false): Promise<void> {
  const hasPcm = (i: InstrumentConfig) => (i.sample?.audioBuffer?.byteLength ?? 0) > 0 || !!i.sample?.url;
  const samplers = song.instruments.filter(i => i.synthType === 'Sampler');
  if (!song.libopenmptFileData || samplers.length === 0 || samplers.some(hasPcm)) return;
  if (foreign) return isolated(() => attachSamples(song, samplers));
  return attachSamples(song, samplers);
}

/** attachOpenMPTSamples after its checks: loads the module and reads the samples. */
async function attachSamples(song: TrackerSong, samplers: InstrumentConfig[]): Promise<void> {
  if (!song.libopenmptFileData) return;
  // The song already plays from libopenmptFileData; a soundlib that will not load costs the preview PCM, never the import.
  try {
    if (!(await osl.loadModule(song.libopenmptFileData.slice(0)))) return;
  } catch (err) {
    console.warn('[OpenMPT WASM] Soundlib unavailable, instruments keep no preview PCM:', err);
    return;
  }
  // The soundlib now holds this module: the edit bridge must not keep a previous song's state.
  (await import('@engine/libopenmpt/OpenMPTEditBridge')).reset();
  for (const inst of samplers) {
    const sample = await readOpenMPTSampleConfig(await osl.getInstrumentSample(inst.id));
    if (sample) inst.sample = sample;
  }
}

/**
 * A load of another song's module (a DJ deck parse) runs isolated: the tracker
 * song's module and edit-bridge state are saved and put back around it. Only
 * this soundlib section holds the bridge queue, never the rest of a deck parse
 * (a slow UADE scan), so tracker edits are not held up by it.
 */
async function isolated<T>(run: () => Promise<T>): Promise<T> {
  const { isolateForeignLoad } = await import('@engine/libopenmpt/OpenMPTEditBridge');
  return isolateForeignLoad(run);
}

/** `foreign`: the song is not the tracker's (a DJ deck parse); see isolated. */
export async function parseWithOpenMPT(
  buffer: ArrayBuffer,
  filename: string,
  foreign = false,
): Promise<TrackerSong> {
  if (foreign) return isolated(() => parseLoaded(buffer, filename));
  return parseLoaded(buffer, filename);
}

/** parseWithOpenMPT's body: loads the module into the soundlib and converts it. */
async function parseLoaded(buffer: ArrayBuffer, filename: string): Promise<TrackerSong> {
  const loaded = await osl.loadModule(buffer);
  if (!loaded) {
    throw new Error(`OpenMPT: Failed to load ${filename}`);
  }

  try {
    const info = await osl.getModuleInfo();
    const format = mapFormat(info.type);

    // Read DSP macro config for Symphonie Pro modules
    const isSymmod = info.type === 'SymMOD' || filename.toLowerCase().endsWith('.symmod');
    const dspMacroMap: DSPMacroMap = new Map();
    if (isSymmod) {
      for (let i = 0; i < 128; i++) {
        const str = await osl.getMidiMacroString(i);
        if (!str) continue;
        const dsp = osl.parseSymphonieDSPMacro(str);
        if (dsp) dspMacroMap.set(i, dsp);
      }
    }

    // Get order list
    const orderList = await osl.getOrderList();
    // Filter out invalid patterns (0xFE = skip, 0xFF = end); Bxx targets move with the dropped slots below.
    const validOrders: number[] = [];
    const slotToPosition: number[] = [];
    for (const p of orderList) {
      slotToPosition.push(validOrders.length);
      if (p < 254) validOrders.push(p);
    }

    // Get all patterns
    const patterns: Pattern[] = [];
    const numPatterns = info.numPatterns;
    const numChannels = info.numChannels;

    for (let p = 0; p < numPatterns; p++) {
      const numRows = await osl.getPatternNumRows(p);
      if (numRows === 0) {
        // Empty/invalid pattern — create placeholder
        patterns.push({
          id: `pat-${p}`,
          name: `Pattern ${p}`,
          length: 64,
          channels: Array.from({ length: numChannels }, (_, c) => ({
            id: `ch-${c}`,
            name: `Ch ${c + 1}`,
            rows: Array.from({ length: 64 }, () => ({
              note: 0, instrument: 0, volume: 0,
              effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
            })),
            muted: false, solo: false, collapsed: false,
            volume: 100, pan: 0, instrumentId: null, color: null,
          })),
        });
        continue;
      }

      const cellData = await osl.getPatternData(p);
      const channels: ChannelData[] = [];
      for (let c = 0; c < numChannels; c++) {
        channels.push(buildChannelData(c, cellData, numRows, format, dspMacroMap));
      }

      patterns.push({
        id: `pat-${p}`,
        name: `Pattern ${p}`,
        length: numRows,
        channels,
      });
    }

    // Get instrument names and sample data → build InstrumentConfig with PCM
    const instrumentNames = await osl.getInstrumentNames();
    const sampleNames = await osl.getSampleNames();
    const instruments: InstrumentConfig[] = [];

    // For formats with instruments (IT/XM/MPTM), use instrument layer
    // For formats without (MOD/S3M), samples ARE the instruments
    const hasInstruments = instrumentNames.length > 0 && info.numInstruments > 0;
    const count = hasInstruments ? instrumentNames.length : sampleNames.length;

    for (let i = 0; i < count; i++) {
      const name = hasInstruments
        ? (instrumentNames[i] || '')
        : (sampleNames[i] || '');

      // An AdLib instrument has no sample; the soundlib reports a silent one of 4 frames.
      const adlib = format === 'S3M' ? s3mAdlibInstrument(new Uint8Array(buffer), i + 1, name) : null;
      if (adlib) { instruments.push(adlib); continue; }

      // XM/IT instrument n is not sample n: read the sample its keyboard plays on C-4.
      const sampleIdx = await osl.getInstrumentSample(i + 1);
      const smpInfo = sampleIdx > 0 ? await osl.getSampleInfo(sampleIdx).catch(() => undefined) : undefined;
      if (smpInfo?.adlib) {
        instruments.push(moduleOPLInstrument(i + 1, name, Uint8Array.from(smpInfo.adlib), smpInfo.c5Speed));
        continue;
      }
      const sampleConfig = await readOpenMPTSampleConfig(sampleIdx);
      // The file's default volume (soundlib 0-256) and finetune (MOD nibble x16 in the soundlib): the MOD writer saves them.
      const defaultVolume = smpInfo ? Math.min(64, Math.round(smpInfo.defaultVol / 4)) : 64;
      const finetune = smpInfo && format === 'MOD' ? smpInfo.fineTune >> 4 : 0;

      instruments.push({
        id: i + 1,
        name,
        synthType: 'Sampler',
        type: 'sample',
        volume: 0, // 0 dB
        pan: 0,
        muted: false,
        solo: false,
        effects: [],
        sample: sampleConfig,
        modPlayback: {
          usePeriodPlayback: format === 'MOD',
          periodMultiplier: 3546895,
          finetune: 0,
          relativeNote: 0,
        },
        metadata: {
          modPlayback: {
            usePeriodPlayback: format === 'MOD',
            periodMultiplier: 3546895,
            finetune,
            defaultVolume,
          },
        },
      } as InstrumentConfig);
    }

    remapPositionJumps(patterns, { orders: validOrders, slotToPosition });

    // The song's format rides on its first pattern (TrackerSong.format is not
    // kept by the stores): playback, saves and exports read it from there.
    if (patterns.length > 0) {
      patterns[0].importMetadata = { ...patterns[0].importMetadata, sourceFormat: format } as typeof patterns[0]['importMetadata'];
    }
    const song: TrackerSong = {
      name: info.title || filename.replace(/\.[^.]+$/, ''),
      format,
      patterns,
      instruments,
      songPositions: validOrders,
      songLength: validOrders.length,
      restartPosition: 0,
      numChannels,
      initialSpeed: info.initialSpeed || 6,
      initialBPM: info.initialBPM || 125,
      linearPeriods: info.linearSlides,
      // Note offset is now baked into mapNote() per format — no display offset needed
      noteDisplayOffset: 0,
      // Store original file data for export fallback (return original binary)
      libopenmptFileData: buffer.slice(0),
    };

    // Activate the edit bridge so pattern edits sync to the soundlib
    const saveFormatMap: Record<string, 'mod' | 'xm' | 'it' | 's3m'> = {
      MOD: 'mod', XM: 'xm', IT: 'it', S3M: 's3m', MPTM: 'it',
    };
    const bridge = await import('@engine/libopenmpt/OpenMPTEditBridge');
    // EasyTrax: the .etx bytes are the carrier (edits patch them, easyTraxLayout); the IT edit bridge would save over them as IT.
    const etx = easyTraxLayout(buffer);
    if (etx) {
      song.uadePatternLayout = etx;
      bridge.reset();
    } else {
      bridge.markLoaded(saveFormatMap[format] || 'it', song.libopenmptFileData, song.patterns.map(p => p.id), flowRules({ format }).dxxBcd);
    }

    return song;
  } finally {
    // Don't destroy — keep loaded for sample access, editing, and saving
  }
}
