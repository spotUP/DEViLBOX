/**
 * V2M File Parser
 * 
 * Parses Farbrausch V2M music files and extracts:
 * - Note events
 * - Program changes
 * - Pitch bends
 * - Control changes
 * - Patch/instrument data
 * - Global effects
 * 
 * Events are decoded as the player does it (third-party/v2redux/src/v2seq.cpp, V2MPlayer::Tick): every byte column of
 * an event stream (note, velocity, program, both bend bytes, controller value) is a difference to the event before,
 * added in 8 bits.
 */

import type { V2InstrumentConfig, V2GlobalEffects } from '../../types/v2Instrument';
import { DEFAULT_V2_INSTRUMENT, DEFAULT_V2_GLOBALS } from '../../types/v2Instrument';

/** The V2 format version whose patch and globals layout the V2 plays. */
export const V2M_CURRENT_VERSION = 6;

// third-party/v2redux/src/v2load.h, kPatchParmVer: the format version that added each patch parameter. An older file lacks the byte.
const PATCH_PARAM_VERSION = [
  0, 2,
  0, 2, 0, 0, 0, 0,  0, 2, 0, 0, 0, 0,  0, 2, 0, 0, 0, 0,
  0, 0, 0,  0, 0, 0,  0, 3,
  0, 0, 0, 0,
  0, 0, 0, 0, 0, 0,  0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 5, 0,  0, 0, 0, 0, 0, 5, 0,
  0, 0, 6, 6, 6, 6, 0, 0, 0, 1,
  0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0,
  1, 1, 1, 1, 1, 1, 1, 1, 1,
  0,
];
// kPatchDefaults: what the loader plays for a parameter the file lacks
const PATCH_DEFAULTS = [
  64, 64,
  1, 0, 64, 64, 0, 127,  0, 0, 64, 64, 32, 127,  0, 0, 64, 64, 32, 127,
  1, 127, 0,  0, 64, 0,  0, 64,
  0, 32, 0, 64,
  0, 64, 127, 64, 80, 0,  0, 64, 127, 64, 80, 64,
  1, 1, 0, 64, 2, 0, 0,  1, 1, 0, 64, 2, 0, 127,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 32, 100, 64,
  64, 64, 32, 32, 0, 0, 64,
  0, 0, 1, 2, 90, 32, 20, 64, 64,
  1,
];
// kGlobalParmVer and kGlobalDefaults
const GLOBAL_PARAM_VERSION = [0, 0, 4, 0,  0, 0, 0, 0, 0, 0, 0,  0, 0,  1, 1, 1, 1, 1, 1, 1, 1, 1,  6];
const GLOBAL_DEFAULTS = [64, 64, 32, 127,  100, 80, 64, 64, 0, 0, 64,  0, 127,  0, 0, 1, 2, 90, 32, 20, 64, 64,  0];

const paramCount = (table: number[], version: number): number => table.filter((v) => v <= version).length;

/** The parameters of `raw` over the defaults, as the loader fills them in. */
const upgradeParams = (raw: Uint8Array, version: number, table: number[], defaults: number[]): number[] => {
  let at = 0;
  return defaults.map((d, i) => (table[i] <= version ? raw[at++] : d));
};

/** Global effect bytes of a file of format `version` in the present layout (v2load.cpp, v2loadCanonicalize). */
export function upgradeGlobals(raw: Uint8Array, version: number): Uint8Array {
  return Uint8Array.from(upgradeParams(raw, version, GLOBAL_PARAM_VERSION, GLOBAL_DEFAULTS));
}

/** Patch bytes of a file of format `version` in the present layout: parameters, modulation count, modulations (v2loadCanonicalize). */
export function upgradePatch(raw: Uint8Array, version: number): Uint8Array {
  const mods = raw.slice(paramCount(PATCH_PARAM_VERSION, version));
  for (let m = 0; m < mods[0]; m++) {
    // The loader moves a destination past every parameter added below it; its bound grows with the value
    const at = 3 + 3 * m;
    for (let k = 0; k <= mods[at]; k++) if (PATCH_PARAM_VERSION[k] > version) mods[at]++;
  }
  return Uint8Array.from([...upgradeParams(raw, version, PATCH_PARAM_VERSION, PATCH_DEFAULTS), ...mods.subarray(0, 1 + 3 * mods[0])]);
}

/**
 * V2M note event
 */
export interface V2MNoteEvent {
  time: number;      // Absolute time in ticks
  note: number;      // Note byte sent to the V2 (60 sounds at 130.8 Hz)
  velocity: number;  // 0 = note off
}

/**
 * V2M program change
 */
export interface V2MProgramChange {
  time: number;
  program: number;
}

/**
 * V2M pitch bend
 */
export interface V2MPitchBend {
  time: number;
  value: number;     // 0-16383, centre 8192; the V2 ignores it
}

/**
 * V2M control change
 */
export interface V2MControlChange {
  time: number;
  controller: number; // CC number as the player sends it (1-7)
  value: number;
}

/**
 * V2M channel data
 */
export interface V2MChannel {
  notes: V2MNoteEvent[];     // Every note event in file order, note offs included
  programChanges: V2MProgramChange[];
  pitchBends: V2MPitchBend[];
  /** The channel's bytes as stored, and where its pitch bends and controllers start in them. */
  bytes: Uint8Array;
  controllersAt: number;
  controlChanges: V2MControlChange[][];  // 7 CC types per channel
}

/**
 * Parsed V2M file
 */
export interface V2MFile {
  timediv: number;           // Ticks per beat
  maxTime: number;           // Song length in ticks
  channels: V2MChannel[];    // 16 MIDI channels
  channelsStart: number;     // Byte range of the channel data in the file
  channelsEnd: number;
  tempos: { time: number; usecPerBeat: number }[];
  version: number;           // V2 format version 0-6 of patches and globals, -1 when the loader would refuse the file
  patches: Uint8Array[];     // Raw patch data, in the layout of `version`
  globals: Uint8Array;       // Global effects data
  speechData?: Uint8Array;   // Optional speech synth data
}

/** Patches the program changes reach, counted as the loader does (v2load.cpp, countUsedPatches). */
function usedPatches(channels: V2MChannel[]): number {
  let used = 0;
  for (const { notes, programChanges } of channels) {
    if (!notes.length) continue;
    let program = 0, next = 0, noteTime = 0;
    for (const change of programChanges) {
      if (change.time > noteTime) used = Math.max(used, program + 1);
      program = change.program;
      while (next < notes.length && noteTime <= change.time) noteTime = notes[next++].time;
    }
    if (next < notes.length) used = Math.max(used, program + 1);
  }
  return used;
}

/** The newest format version whose sizes fit the globals and the used patches, or -1 (v2load.cpp, detectVersion). */
function detectVersion(used: number, globals: Uint8Array, patches: Uint8Array[]): number {
  if (!used || used > patches.length) return -1;
  for (let v = V2M_CURRENT_VERSION; v >= 0; v--) {
    const params = paramCount(PATCH_PARAM_VERSION, v);
    if (globals.length === paramCount(GLOBAL_PARAM_VERSION, v)
      && patches.slice(0, used - 1).every((p) => p.length === params + 1 + 3 * p[params])) return v;
  }
  return -1;
}

/**
 * Parse a V2M file buffer
 */
export function parseV2M(data: ArrayBuffer): V2MFile {
  const view = new DataView(data);
  const bytes = new Uint8Array(data);
  let offset = 0;

  // Header
  const timediv = view.getUint32(offset, true);
  offset += 4;
  const maxTime = view.getUint32(offset, true);
  offset += 4;
  const gdnum = view.getUint32(offset, true);
  offset += 4;

  // Global events, 10 bytes each: 3 delta time, 4 microseconds per beat, then bar and beat layout
  const tempos: V2MFile['tempos'] = [];
  for (let i = 0, time = 0; i < gdnum; i++) {
    time += bytes[offset + i] + bytes[offset + gdnum + i] * 0x100 + bytes[offset + 2 * gdnum + i] * 0x10000;
    tempos.push({ time, usecPerBeat: view.getUint32(offset + 3 * gdnum + 4 * i, true) });
  }
  offset += gdnum * 10;
  const channelsStart = offset;

  // Parse 16 channels
  const channels: V2MChannel[] = [];
  
  for (let ch = 0; ch < 16; ch++) {
    const channelStart = offset;
    const notenum = view.getUint32(offset, true);
    offset += 4;

    const channel: V2MChannel = {
      notes: [],
      programChanges: [],
      bytes: bytes.subarray(0, 0),
      controllersAt: 0,
      pitchBends: [],
      controlChanges: [[], [], [], [], [], [], []],
    };

    if (notenum > 0) {
      // Note events - 5 bytes each (3 for delta time, 1 for note, 1 for velocity)
      const notePtr = offset;
      offset += 5 * notenum;

      // Parse notes
      let time = 0;
      let note = 0, velocity = 0;
      for (let i = 0; i < notenum; i++) {
        const dt = bytes[notePtr + i] + 
                   bytes[notePtr + notenum + i] * 0x100 + 
                   bytes[notePtr + 2 * notenum + i] * 0x10000;
        note = (note + bytes[notePtr + 3 * notenum + i]) & 0xff;
        velocity = (velocity + bytes[notePtr + 4 * notenum + i]) & 0xff;
        
        time += dt;
        
        channel.notes.push({ time, note, velocity });
      }

      // Program changes - 4 bytes each
      const pcnum = view.getUint32(offset, true);
      offset += 4;
      const pcPtr = offset;
      offset += 4 * pcnum;

      time = 0;
      let program = 0;
      for (let i = 0; i < pcnum; i++) {
        const dt = bytes[pcPtr + i] + 
                   bytes[pcPtr + pcnum + i] * 0x100 + 
                   bytes[pcPtr + 2 * pcnum + i] * 0x10000;
        const pgmDelta = bytes[pcPtr + 3 * pcnum + i];
        
        time += dt;
        program = (program + pgmDelta) & 0xff;
        
        channel.programChanges.push({ time, program });
      }

      // Pitch bends - 5 bytes each
      channel.controllersAt = offset - channelStart;
      const pbnum = view.getUint32(offset, true);
      offset += 4;
      const pbPtr = offset;
      offset += 5 * pbnum;

      time = 0;
      let bendLow = 0, bendHigh = 0;
      for (let i = 0; i < pbnum; i++) {
        const dt = bytes[pbPtr + i] + 
                   bytes[pbPtr + pbnum + i] * 0x100 + 
                   bytes[pbPtr + 2 * pbnum + i] * 0x10000;
        bendLow = (bendLow + bytes[pbPtr + 3 * pbnum + i]) & 0xff;
        bendHigh = (bendHigh + bytes[pbPtr + 4 * pbnum + i]) & 0xff;
        
        time += dt;
        channel.pitchBends.push({ time, value: bendLow + bendHigh * 0x80 });
      }

      // 7 control change types
      for (let cc = 0; cc < 7; cc++) {
        const ccnum = view.getUint32(offset, true);
        offset += 4;
        const ccPtr = offset;
        offset += 4 * ccnum;

        time = 0;
        let value = 0;
        for (let i = 0; i < ccnum; i++) {
          const dt = bytes[ccPtr + i] + 
                     bytes[ccPtr + ccnum + i] * 0x100 + 
                     bytes[ccPtr + 2 * ccnum + i] * 0x10000;
          value = (value + bytes[ccPtr + 3 * ccnum + i]) & 0xff;
          
          time += dt;
          channel.controlChanges[cc].push({ time, controller: cc + 1, value });
        }
      }
    }

    channel.bytes = bytes.slice(channelStart, offset);
    channels.push(channel);
  }

  const channelsEnd = offset;

  // Globals
  const globSize = view.getUint32(offset, true);
  offset += 4;
  const globals = bytes.slice(offset, offset + globSize);
  offset += globSize;

  // Patches
  const patchSize = view.getUint32(offset, true);
  offset += 4;
  
  const patches: Uint8Array[] = [];
  
  if (patchSize > 0) {
    // Patch offset table first
    const patchData = bytes.slice(offset, offset + patchSize);
    const patchView = new DataView(patchData.buffer, patchData.byteOffset);
    
    // Determine number of patches from first offset
    const firstOffset = patchView.getUint32(0, true);
    const numPatches = firstOffset / 4;
    
    // Read patch offsets
    const offsets: number[] = [];
    for (let i = 0; i < numPatches; i++) {
      offsets.push(patchView.getUint32(i * 4, true));
    }
    
    // Extract each patch
    for (let i = 0; i < numPatches; i++) {
      const start = offsets[i];
      const end = i < numPatches - 1 ? offsets[i + 1] : patchSize;
      patches.push(patchData.slice(start, end));
    }
    
    offset += patchSize;
  }

  // Optional speech data
  let speechData: Uint8Array | undefined;
  if (offset + 4 <= data.byteLength) {
    const spSize = view.getUint32(offset, true);
    offset += 4;
    if (spSize > 0 && spSize <= 8192 && offset + spSize <= data.byteLength) {
      speechData = bytes.slice(offset, offset + spSize);
    }
  }

  return {
    timediv,
    maxTime,
    channels,
    channelsStart,
    channelsEnd,
    tempos,
    version: detectVersion(usedPatches(channels), globals, patches),
    patches,
    globals,
    speechData,
  };
}

/**
 * Parse the raw patch bytes of a file of format `version` to V2InstrumentConfig
 */
export function patchBytesToConfig(raw: Uint8Array, version: number): V2InstrumentConfig {
  // Start with defaults
  const config: V2InstrumentConfig = structuredClone(DEFAULT_V2_INSTRUMENT);
  
  if (version < 0 || raw.length <= paramCount(PATCH_PARAM_VERSION, version)) {
    console.warn('[V2M] Patch of an unknown layout:', raw.length, 'bytes');
    return config;
  }
  const patchData = upgradePatch(raw, version);

  let i = 0;

  // Voice
  config.voice.panning = patchData[i++];
  config.voice.transpose = patchData[i++];

  // Osc 1
  config.osc1.mode = numberToOscMode(patchData[i++]);
  config.osc1.ringmod = patchData[i++] !== 0;
  config.osc1.transpose = patchData[i++];
  config.osc1.detune = patchData[i++];
  config.osc1.color = patchData[i++];
  config.osc1.volume = patchData[i++];

  // Osc 2
  config.osc2.mode = numberToOscMode(patchData[i++]);
  config.osc2.ringmod = patchData[i++] !== 0;
  config.osc2.transpose = patchData[i++];
  config.osc2.detune = patchData[i++];
  config.osc2.color = patchData[i++];
  config.osc2.volume = patchData[i++];

  // Osc 3
  config.osc3.mode = numberToOscMode(patchData[i++]);
  config.osc3.ringmod = patchData[i++] !== 0;
  config.osc3.transpose = patchData[i++];
  config.osc3.detune = patchData[i++];
  config.osc3.color = patchData[i++];
  config.osc3.volume = patchData[i++];

  // Filter 1
  config.filter1.mode = numberToFilterMode(patchData[i++]);
  config.filter1.cutoff = patchData[i++];
  config.filter1.resonance = patchData[i++];

  // Filter 2
  config.filter2.mode = numberToFilterMode(patchData[i++]);
  config.filter2.cutoff = patchData[i++];
  config.filter2.resonance = patchData[i++];

  // Routing
  config.filterRouting = numberToFilterRouting(patchData[i++]);
  config.filterBalance = patchData[i++];

  // Voice distortion
  config.voiceDistortion.mode = numberToDistMode(patchData[i++]);
  config.voiceDistortion.inGain = patchData[i++];
  config.voiceDistortion.param1 = patchData[i++];
  config.voiceDistortion.param2 = patchData[i++];

  // Amp envelope
  config.ampEnvelope.attack = patchData[i++];
  config.ampEnvelope.decay = patchData[i++];
  config.ampEnvelope.sustain = patchData[i++];
  config.ampEnvelope.sustainTime = patchData[i++];
  config.ampEnvelope.release = patchData[i++];
  config.ampEnvelope.amplify = patchData[i++];

  // Mod envelope
  config.modEnvelope.attack = patchData[i++];
  config.modEnvelope.decay = patchData[i++];
  config.modEnvelope.sustain = patchData[i++];
  config.modEnvelope.sustainTime = patchData[i++];
  config.modEnvelope.release = patchData[i++];
  config.modEnvelope.amplify = patchData[i++];

  // LFO 1
  config.lfo1.mode = numberToLFOMode(patchData[i++]);
  config.lfo1.keySync = patchData[i++] !== 0;
  config.lfo1.envMode = patchData[i++] !== 0;
  config.lfo1.rate = patchData[i++];
  config.lfo1.phase = patchData[i++];
  config.lfo1.polarity = numberToLFOPolarity(patchData[i++]);
  config.lfo1.amplify = patchData[i++];

  // LFO 2
  config.lfo2.mode = numberToLFOMode(patchData[i++]);
  config.lfo2.keySync = patchData[i++] !== 0;
  config.lfo2.envMode = patchData[i++] !== 0;
  config.lfo2.rate = patchData[i++];
  config.lfo2.phase = patchData[i++];
  config.lfo2.polarity = numberToLFOPolarity(patchData[i++]);
  config.lfo2.amplify = patchData[i++];

  // Globals
  config.voice.keySync = numberToKeySync(patchData[i++]);
  config.voice.channelVolume = patchData[i++];
  config.voice.auxARecv = patchData[i++];
  config.voice.auxBRecv = patchData[i++];
  config.voice.auxASend = patchData[i++];
  config.voice.auxBSend = patchData[i++];
  config.voice.reverb = patchData[i++];
  config.voice.delay = patchData[i++];
  config.voice.fxRoute = patchData[i++] !== 0 ? 'chorusThenDist' : 'distThenChorus';
  config.voice.boost = patchData[i++];

  // Channel distortion
  config.channelDistortion.mode = numberToDistMode(patchData[i++]);
  config.channelDistortion.inGain = patchData[i++];
  config.channelDistortion.param1 = patchData[i++];
  config.channelDistortion.param2 = patchData[i++];

  // Chorus/Flanger
  config.chorusFlanger.amount = patchData[i++];
  config.chorusFlanger.feedback = patchData[i++];
  config.chorusFlanger.delayL = patchData[i++];
  config.chorusFlanger.delayR = patchData[i++];
  config.chorusFlanger.modRate = patchData[i++];
  config.chorusFlanger.modDepth = patchData[i++];
  config.chorusFlanger.modPhase = patchData[i++];

  // Compressor
  config.compressor.mode = numberToCompMode(patchData[i++]);
  config.compressor.stereoLink = patchData[i++] !== 0;
  config.compressor.autoGain = patchData[i++] !== 0;
  config.compressor.lookahead = patchData[i++];
  config.compressor.threshold = patchData[i++];
  config.compressor.ratio = patchData[i++];
  config.compressor.attack = patchData[i++];
  config.compressor.release = patchData[i++];
  config.compressor.outGain = patchData[i++];

  // Max poly
  config.voice.maxPoly = patchData[i++];

  // Modulation matrix
  if (i < patchData.length) {
    const modCount = patchData[i++];
    config.modMatrix = [];
    for (let m = 0; m < modCount && i + 2 < patchData.length; m++) {
      config.modMatrix.push({
        source: numberToModSource(patchData[i++]),
        amount: patchData[i++],
        dest: patchData[i++],
      });
    }
  }

  return config;
}

/**
 * Parse the raw global effects bytes of a file of format `version` to V2GlobalEffects
 */
export function globalBytesToEffects(raw: Uint8Array, version: number): V2GlobalEffects {
  const effects: V2GlobalEffects = structuredClone(DEFAULT_V2_GLOBALS);
  
  if (version < 0) {
    console.warn('[V2M] Globals of an unknown layout:', raw.length, 'bytes');
    return effects;
  }
  const globData = upgradeGlobals(raw, version);

  let i = 0;

  effects.reverbTime = globData[i++];
  effects.reverbHighCut = globData[i++];
  effects.reverbLowCut = globData[i++];
  effects.reverbVolume = globData[i++];

  effects.delayVolume = globData[i++];
  effects.delayFeedback = globData[i++];
  effects.delayL = globData[i++];
  effects.delayR = globData[i++];
  effects.delayModRate = globData[i++];
  effects.delayModDepth = globData[i++];
  effects.delayModPhase = globData[i++];

  effects.lowCut = globData[i++];
  effects.highCut = globData[i++];

  effects.sumCompressor.mode = numberToCompMode(globData[i++]);
  effects.sumCompressor.stereoLink = globData[i++] !== 0;
  effects.sumCompressor.autoGain = globData[i++] !== 0;
  effects.sumCompressor.lookahead = globData[i++];
  effects.sumCompressor.threshold = globData[i++];
  effects.sumCompressor.ratio = globData[i++];
  effects.sumCompressor.attack = globData[i++];
  effects.sumCompressor.release = globData[i++];
  effects.sumCompressor.outGain = globData[i++];

  return effects;
}

// Helper conversion functions
import type { V2OscMode, V2FilterMode, V2FilterRouting, V2DistMode, V2LFOMode, V2LFOPolarity, V2KeySync, V2ModSource } from '../../types/v2Instrument';

function numberToOscMode(n: number): V2OscMode {
  const modes: V2OscMode[] = ['off', 'saw', 'pulse', 'sin', 'noise', 'fm', 'auxA', 'auxB'];
  return modes[n] ?? 'off';
}

function numberToFilterMode(n: number): V2FilterMode {
  const modes: V2FilterMode[] = ['off', 'low', 'band', 'high', 'notch', 'all', 'moogL', 'moogH'];
  return modes[n] ?? 'off';
}

function numberToFilterRouting(n: number): V2FilterRouting {
  const modes: V2FilterRouting[] = ['single', 'serial', 'parallel'];
  return modes[n] ?? 'single';
}

function numberToDistMode(n: number): V2DistMode {
  const modes: V2DistMode[] = ['off', 'overdrive', 'clip', 'bitcrush', 'decimate', 'lpf', 'bpf', 'hpf', 'notch', 'allpass', 'moogL'];
  return modes[n] ?? 'off';
}

function numberToLFOMode(n: number): V2LFOMode {
  const modes: V2LFOMode[] = ['saw', 'tri', 'pulse', 'sin', 'sampleHold'];
  return modes[n] ?? 'tri';
}

function numberToLFOPolarity(n: number): V2LFOPolarity {
  const modes: V2LFOPolarity[] = ['positive', 'negative', 'bipolar'];
  return modes[n] ?? 'positive';
}

function numberToKeySync(n: number): V2KeySync {
  const modes: V2KeySync[] = ['none', 'osc', 'full'];
  return modes[n] ?? 'none';
}

function numberToCompMode(n: number): 'off' | 'peak' | 'rms' {
  const modes: ('off' | 'peak' | 'rms')[] = ['off', 'peak', 'rms'];
  return modes[n] ?? 'off';
}

function numberToModSource(n: number): V2ModSource {
  const sources: V2ModSource[] = [
    'velocity', 'modulation', 'breath',
    'ctl3', 'ctl4', 'ctl5', 'ctl6', 'volume',
    'ampEG', 'eg2', 'lfo1', 'lfo2', 'note'
  ];
  return sources[n] ?? 'velocity';
}

/** Song length in seconds over the file's tempo changes; the player starts at 120 BPM. */
export function getV2MDuration(v2m: V2MFile): number {
  let seconds = 0, from = 0, usec = 500000;
  for (const t of [...v2m.tempos, { time: v2m.maxTime, usecPerBeat: 0 }]) {
    const to = Math.min(t.time, v2m.maxTime);
    seconds += ((to - from) / v2m.timediv) * (usec / 1e6);
    from = to;
    usec = t.usecPerBeat;
  }
  return seconds;
}

/** The program a note at `time` plays: the player sends one program change per tick, before that tick's notes. */
export function programAt(channel: V2MChannel, time: number): number {
  let program = 0;
  for (const pc of channel.programChanges) {
    if (pc.time > time) break;
    program = pc.program;
    if (pc.time === time) break;
  }
  return program;
}

/** A note, the event that ends it, and the grid place it is shown at. */
export interface V2MSpan { on: V2MNoteEvent; off?: V2MNoteEvent; row: number; col: number }

/**
 * The notes of a channel. A note off ends the first sounding note of its pitch. Each note holds its note column until the
 * row it ends in, so a column never carries two sounding notes.
 */
export function v2mSpans(channel: V2MChannel, ticksPerRow: number): V2MSpan[] {
  const spans: V2MSpan[] = [];
  for (const e of channel.notes) {
    if (e.velocity > 0) {
      spans.push({ on: e, row: Math.floor(e.time / ticksPerRow), col: 0 });
    } else {
      const span = spans.find((s) => !s.off && s.on.note === e.note);
      if (span) span.off = e;
    }
  }
  const last: V2MSpan[] = []; // the latest note of each column
  for (const span of spans) {
    const free = last.findIndex((s) => s.row < span.row && s.off && s.off.time <= span.on.time);
    span.col = free < 0 ? last.length : free;
    last[span.col] = span;
  }
  return spans;
}

/**
 * Get number of active channels (channels with note data)
 */
export function getV2MActiveChannels(v2m: V2MFile): number[] {
  return v2m.channels
    .map((ch, i) => ({ ch, i }))
    .filter(({ ch }) => ch.notes.length > 0)
    .map(({ i }) => i);
}
