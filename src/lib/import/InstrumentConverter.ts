/**
 * Instrument Converter
 * Converts MOD/XM samples and Furnace instruments to DEViLBOX InstrumentConfig
 * Preserves original envelope data for future point-based editor
 */

import type {
  ParsedInstrument,
  ParsedSample,
  EnvelopePoints,
} from '../../types/tracker';
import type {
  InstrumentConfig,
  SampleConfig,
  InstrumentMetadata,
  SynthType,
  FurnaceConfig,
  FurnaceMacro,
} from '../../types/instrument';
import {
  convertEnvelopeToADSR,
  analyzeEnvelopeShape,
} from './EnvelopeConverter';

/**
 * Convert a parser's instrument list, each under its own slot number.
 *
 * Pattern cells name slots (a MOD cell says "sample 16"), and the MOD parser
 * skips empty slots, so the list's index is not the slot: in a song whose
 * samples 14, 15 and 17 are empty, the sixteenth entry is slot 19. Numbering
 * by index made channel 2 of micro15.mod play sample 19 (a tone) where the
 * song says 16 (the hi-hat). A parser that has no slot (id < 1) is numbered
 * after the last slot given out.
 */
export function convertParsedInstruments(
  parsed: readonly ParsedInstrument[],
  sourceFormat: 'MOD' | 'XM' | 'IT' | 'S3M' | 'FUR' | 'DMF' | 'XRNS',
): InstrumentConfig[] {
  const instruments: InstrumentConfig[] = [];
  let nextId = 1;
  for (const inst of parsed) {
    const id = inst.id >= 1 ? inst.id : nextId;
    const converted = convertToInstrument(inst, id, sourceFormat);
    instruments.push(...converted);
    nextId = Math.max(nextId, id + Math.max(1, converted.length));
  }
  return instruments;
}

/**
 * Convert parsed instrument to DEViLBOX instrument config
 * Handles both sample-based (MOD/XM) and synth-based (Furnace) instruments
 */
export function convertToInstrument(
  parsed: ParsedInstrument,
  instrumentId: number,
  sourceFormat: 'MOD' | 'XM' | 'IT' | 'S3M' | 'FUR' | 'DMF' | 'XRNS'
): InstrumentConfig[] {
  const instruments: InstrumentConfig[] = [];

  // Debug: Log what we're converting
  console.log(`[InstrumentConverter] Converting instrument ${instrumentId}: "${parsed.name}" hasFurnace=${!!parsed.furnace} samples=${parsed.samples?.length || 0}`);

  // Check if this is a Furnace instrument (chip synth)
  if (parsed.furnace) {
    const synthType = parsed.furnace.synthType;

    // Sample-based Furnace instruments (Amiga, SNES, etc.) should use sample conversion
    // They need actual sample data, not FurnaceConfig
    const isSampleBased = synthType === 'Sampler' || synthType === 'Player';

    if (isSampleBased) {
      // Use standard sample conversion for sample-based Furnace instruments
      if (parsed.samples.length > 0) {
        for (let i = 0; i < parsed.samples.length; i++) {
          const sample = parsed.samples[i];
          const sampleInst = convertSampleToInstrument(
            sample,
            parsed,
            instrumentId + i,
            sourceFormat
          );
          instruments.push(sampleInst);
        }
      } else {
        // Sample-based instrument but no samples - treat as chip synth with macros instead
        // This can happen when Furnace files reference samples that aren't included
        console.log(`[InstrumentConverter] Sample-based Furnace instrument ${instrumentId} "${parsed.name}" has no samples, treating as chip synth`);
        const furnaceInst = convertFurnaceInstrument(parsed, instrumentId);
        instruments.push(furnaceInst);
      }
      return instruments;
    }

    // Chip synths (GB, NES, FM, etc.) use FurnaceConfig
    const furnaceInst = convertFurnaceInstrument(parsed, instrumentId);
    instruments.push(furnaceInst);

    // If the Furnace chip instrument also has samples (rare), add those too
    for (let i = 0; i < parsed.samples.length; i++) {
      const sample = parsed.samples[i];
      const sampleInst = convertSampleToInstrument(
        sample,
        parsed,
        instrumentId + i + 1, // Offset by 1 since the main synth takes instrumentId
        sourceFormat
      );
      instruments.push(sampleInst);
    }

    return instruments;
  }

  // Check if this is an XRNS demoscene synth (WaveSabre, Oidos, Tunefish)
  if (parsed.xrnsSynth) {
    const { synthType, pluginIdentifier, parameters, parameterChunk } = parsed.xrnsSynth;
    console.log(`[InstrumentConverter] Creating XRNS synth: ${synthType} for "${parsed.name}" hasChunk=${!!parameterChunk} chunkLen=${parameterChunk?.length ?? 0} params=${parameters.length}`);
    
    // Map XRNS synth type to DEViLBOX synth type
    let devilboxSynthType: SynthType;
    let instName = parsed.name;
    
    // WaveSabre synths - only Falcon and Slaughter have WASM support
    if (synthType === 'wavesabre-slaughter' || synthType === 'wavesabre-falcon') {
      devilboxSynthType = 'WaveSabreSynth';
    } else if (synthType === 'wavesabre-adultery') {
      devilboxSynthType = 'WaveSabreSynth';
    } else if (synthType === 'oidos') {
      devilboxSynthType = 'OidosSynth';
    } else if (synthType === 'tunefish') {
      devilboxSynthType = 'TunefishSynth';
    } else if (synthType === 'wavesabre-specimen') {
      // Specimen is WaveSabre's sampler - use our Sampler
      devilboxSynthType = 'Sampler';
    } else {
      devilboxSynthType = 'Sampler';
      if (pluginIdentifier) {
        instName = `${parsed.name} [${pluginIdentifier} - unsupported]`;
      }
    }
    
    const xrnsInst: InstrumentConfig = {
      id: instrumentId,
      name: instName,
      synthType: devilboxSynthType,
      type: 'synth',
      effects: [],
      volume: 0,
      pan: 0,
      // Store XRNS-specific data for the synth engine
      xrns: {
        synthType,
        pluginIdentifier,
        parameters,
        parameterChunk,
      },
    };
    
    instruments.push(xrnsInst);
    return instruments;
  }

  // Standard sample-based conversion for MOD/XM/IT/S3M
  // XM instruments can have multiple samples.
  // The primary instrument keeps the original slot ID (matches pattern references).
  // All sample configs are stored in metadata.multiSamples for note-to-sample lookup.
  for (let i = 0; i < parsed.samples.length; i++) {
    const sample = parsed.samples[i];
    const instrument = convertSampleToInstrument(
      sample,
      parsed,
      instrumentId, // All samples share the parent instrument ID
      sourceFormat
    );
    // Only push the first sample as the main instrument config.
    // Additional samples are stored in multiSamples on the first instrument.
    if (i === 0) {
      instruments.push(instrument);
    }
  }

  // For multi-sample instruments, build the multiSamples array on the primary instrument
  if (parsed.samples.length > 1 && instruments.length > 0) {
    const primary = instruments[0];
    if (primary.metadata) {
      primary.metadata.multiSamples = parsed.samples.map((sample) => {
        const { audioBuffer, blobUrl, loopStart: unrolledLoopStart, loopEnd: unrolledLoopEnd } = convertPCMToAudioBuffer(sample);
        const baseNote = calculateBaseNote(sample.relativeNote, sourceFormat);
        const detune = (sample.finetune * 100) / 128;
        const sampleRate = sample.sampleRate || 8363;
        return {
          sample: {
            audioBuffer,
            url: blobUrl,
            baseNote,
            detune,
            loop: sample.loopType !== 'none',
            loopStart: unrolledLoopStart,
            loopEnd: unrolledLoopEnd,
            sampleRate,
            reverse: false,
            playbackRate: 1.0,
          },
          finetune: sample.finetune,
          relativeNote: sample.relativeNote,
          defaultVolume: sample.volume,
          panning: sample.panning,
          name: sample.name,
        };
      });
    }
  }

  // If no instruments were created (e.g., XRNS Macro devices, empty instruments),
  // create a placeholder to maintain consistent instrument ID numbering.
  // Pattern data references instruments by index, so we need every slot filled.
  if (instruments.length === 0) {
    const isXRNS = sourceFormat as string === 'XRNS';
    const isMacro = parsed.name.toLowerCase().startsWith('macro');
    
    // For XRNS Macro devices, create a silent placeholder
    // For other formats, this shouldn't happen but handle gracefully
    console.log(`[InstrumentConverter] Creating placeholder for empty instrument ${instrumentId}: "${parsed.name}" (${isXRNS && isMacro ? 'XRNS Macro' : 'empty'})`);
    
    instruments.push({
      id: instrumentId,
      name: parsed.name,
      synthType: 'Sampler',  // Use Sampler so empty instruments round-trip without warnings
      type: 'sample',
      effects: [],
      volume: -60,  // Silent
      pan: 0,
    });
  }

  return instruments;
}

/**
 * Convert Furnace instrument to DEViLBOX InstrumentConfig
 * Preserves FM, macro, and wavetable data for chip-accurate playback
 */
function convertFurnaceInstrument(
  parsed: ParsedInstrument,
  instrumentId: number
): InstrumentConfig {
  const furnaceData = parsed.furnace!;
  const synthType = furnaceData.synthType as SynthType;

  // Build FurnaceConfig from FurnaceInstrumentData
  const furnaceConfig: FurnaceConfig = {
    chipType: furnaceData.chipType,

    // Preserve the original Furnace instrument index (0-based in file)
    furnaceIndex: parsed.id - 1,  // parsed.id is 1-based, Furnace uses 0-based
    
    // Preserve raw binary data for upload to WASM
    rawBinaryData: parsed.rawBinaryData,

    // FM parameters (default to safe values if not present)
    algorithm: furnaceData.fm?.algorithm ?? 0,
    feedback: furnaceData.fm?.feedback ?? 0,
    fms: furnaceData.fm?.fms ?? 0,
    ams: furnaceData.fm?.ams ?? 0,
    fms2: furnaceData.fm?.fms2,
    ams2: furnaceData.fm?.ams2,
    ops: furnaceData.fm?.ops ?? 4,
    opllPreset: furnaceData.fm?.opllPreset ?? 0,
    block: furnaceData.fm?.block ?? 0,
    // LD feature (Furnace writes it with FM in a song's INS2): dropped, the .fur save left the block out.
    fixedDrums: furnaceData.fm?.fixedDrums,
    kickFreq: furnaceData.fm?.kickFreq,
    snareHatFreq: furnaceData.fm?.snareHatFreq,
    tomTopFreq: furnaceData.fm?.tomTopFreq,
    // Wave synth, X1-010 bank, SID3 and the NES DPCM map: the parser keeps them with the FM data on every chip.
    ws: furnaceData.fm?.ws as FurnaceConfig['ws'],
    x1BankSlot: furnaceData.fm?.x1BankSlot,
    sid3: furnaceData.fm?.sid3 as FurnaceConfig['sid3'],
    nes: furnaceData.fm?.nes as FurnaceConfig['nes'],

    // Operators (provide empty array if no FM)
    operators: furnaceData.fm?.operators?.map(op => ({
      enabled: op.enabled,
      mult: op.mult,
      tl: op.tl,
      ar: op.ar,
      dr: op.dr,
      d2r: op.d2r ?? 0,
      sl: op.sl,
      rr: op.rr,
      dt: op.dt,
      dt2: op.dt2 ?? 0,
      rs: op.rs ?? 0,
      am: op.am ?? false,
      ksr: op.ksr ?? false,
      ksl: op.ksl ?? 0,
      sus: op.sus ?? false,
      vib: op.vib ?? false,
      ws: op.ws ?? 0,
      ssg: op.ssg ?? 0,
      // OPZ / KVS fields: dropping kvs made the .fur export write KVS 0 (no volume scaling) for every operator
      dam: op.dam ?? 0,
      dvb: op.dvb ?? 0,
      egt: op.egt ?? false,
      kvs: op.kvs ?? 2,
    })) ?? [],

    // Convert macros from FurnaceMacroData to FurnaceMacro
    macros: furnaceData.macros.map(m => ({
      code: m.type,
      type: m.type,
      data: [...m.data],
      loop: m.loop,
      release: m.release,
      mode: m.mode ?? 0,
      delay: m.delay,
      speed: m.speed,
      open: m.open,
    } as FurnaceMacro)),

    // Per-operator macros
    opMacros: [],
    opMacroArrays: furnaceData.opMacroArrays?.map(opMacros =>
      opMacros.map(m => ({
        code: m.type,
        type: m.type,
        data: [...m.data],
        loop: m.loop,
        release: m.release,
        mode: m.mode ?? 0,
        delay: m.delay,
        speed: m.speed,
        open: m.open,
      } as FurnaceMacro))
    ),

    // Wavetables
    wavetables: furnaceData.wavetables.map(wt => ({
      id: wt.id,
      data: [...wt.data],
      len: wt.len,
      max: wt.max,
    })),
  };

  // Copy chip-specific data from parser output to FurnaceConfig
  // The parser stores these in chipConfig keyed by chip name
  if (furnaceData.chipConfig) {
    const cc = furnaceData.chipConfig;

    // Game Boy (DIV_INS_GB)
    if (cc.gb) {
      const gb = cc.gb as { envVol: number; envDir: number; envLen: number; soundLen: number;
        softEnv?: boolean; alwaysInit?: boolean; doubleWave?: boolean; hwSeqLen?: number;
        hwSeq?: Array<{ cmd: number; data: number }> };
      furnaceConfig.gb = {
        envVol: gb.envVol,
        envDir: gb.envDir,
        envLen: gb.envLen,
        soundLen: gb.soundLen,
        softEnv: gb.softEnv,
        alwaysInit: gb.alwaysInit,
        doubleWave: gb.doubleWave,
        hwSeqLen: gb.hwSeqLen,
        hwSeq: gb.hwSeq,
      };
    }

    // C64 SID (DIV_INS_C64)
    if (cc.c64) {
      const c64 = cc.c64 as { triOn: boolean; sawOn: boolean; pulseOn: boolean; noiseOn: boolean;
        toFilter: boolean; initFilter: boolean; dutyIsAbs: boolean;
        lp: boolean; bp: boolean; hp: boolean; ch3off: boolean;
        filterIsAbs: boolean; noTest: boolean; ringMod: boolean; oscSync: boolean;
        resetDuty: boolean; a: number; d: number; s: number; r: number;
        duty: number; cut: number; res: number };
      furnaceConfig.c64 = {
        triOn: c64.triOn,
        sawOn: c64.sawOn,
        pulseOn: c64.pulseOn,
        noiseOn: c64.noiseOn,
        a: c64.a,
        d: c64.d,
        s: c64.s,
        r: c64.r,
        duty: c64.duty,
        ringMod: c64.ringMod,
        oscSync: c64.oscSync,
        toFilter: c64.toFilter,
        initFilter: c64.initFilter,
        filterResonance: c64.res,
        filterCutoff: c64.cut,
        filterLP: c64.lp,
        filterBP: c64.bp,
        filterHP: c64.hp,
        filterCh3Off: c64.ch3off,
        dutyIsAbs: c64.dutyIsAbs,
        filterIsAbs: c64.filterIsAbs,
        noTest: c64.noTest,
        resetDuty: c64.resetDuty,
      };
    }

    // SNES (DIV_INS_SNES)
    if (cc.snes) {
      const snes = cc.snes as { a: number; d: number; s: number; r: number;
        useEnv: boolean; sus: number; gainMode: number; gain: number; d2: number };
      furnaceConfig.snes = {
        useEnv: snes.useEnv,
        gainMode: snes.gainMode,
        gain: snes.gain,
        a: snes.a,
        d: snes.d,
        s: snes.s,
        r: snes.r,
        d2: snes.d2,
        sus: snes.sus,
      };
    }

    // Namco 163 (DIV_INS_N163)
    if (cc.n163) {
      const n163 = cc.n163 as { wave: number; wavePos: number; waveLen: number; waveMode: number; perChanPos?: boolean; chPos?: number[]; chLen?: number[] };
      furnaceConfig.n163 = {
        wave: n163.wave,
        wavePos: n163.wavePos,
        waveLen: n163.waveLen,
        waveMode: n163.waveMode,
        perChPos: n163.perChanPos ?? false,
        chPos: n163.chPos,
        chLen: n163.chLen,
      };
    }

    // FDS (DIV_INS_FDS)
    if (cc.fds) {
      const fds = cc.fds as { modSpeed: number; modDepth: number;
        initModTableWithFirstWave: boolean; modTable: number[] };
      furnaceConfig.fds = {
        modSpeed: fds.modSpeed,
        modDepth: fds.modDepth,
        modTable: [...fds.modTable],
        initModTableWithFirstWave: fds.initModTableWithFirstWave,
      };
    }

    // ES5506
    if (cc.es5506) {
      const es = cc.es5506 as { filter: { mode: number; k1: number; k2: number }; envelope: { ecount: number; lVRamp: number; rVRamp: number; k1Ramp: number; k2Ramp: number; k1Slow: boolean; k2Slow: boolean } };
      furnaceConfig.es5506 = {
        filter: { mode: es.filter.mode, k1: es.filter.k1, k2: es.filter.k2 },
        envelope: { ...es.envelope },
      };
    }

    // MultiPCM
    if (cc.multipcm) {
      const mp = cc.multipcm as { ar: number; d1r: number; dl: number; d2r: number; rr: number; rc: number; lfo: number; vib: number; am: number; damp: boolean; pseudoReverb: boolean; lfoReset: boolean; levelDirect: boolean };
      furnaceConfig.multipcm = { ...mp };
    }

    // Sound Unit
    if (cc.soundUnit) {
      const su = cc.soundUnit as { switchRoles: boolean; hwSeqLen: number; hwSeq: Array<{ cmd: number; bound: number; val: number; speed: number }> };
      furnaceConfig.soundUnit = {
        switchRoles: su.switchRoles,
        hwSeqLen: su.hwSeqLen,
        hwSeq: su.hwSeq.map(e => ({ ...e })),
      };
    }

    // ESFM
    if (cc.esfm) {
      const esfm = cc.esfm as { noise: number; operators: Array<{ delay: number; outLvl: number; modIn: number; left: number; right: number; fixed: number; ct: number; dt: number }> };
      furnaceConfig.esfm = {
        noise: esfm.noise,
        operators: esfm.operators.map(op => ({
          ...({} as import('../../types/instrument').FurnaceOperatorConfig),
          enabled: true, mult: 0, tl: 0, ar: 0, dr: 0, d2r: 0, sl: 0, rr: 0, dt: op.dt,
          delay: op.delay, outLvl: op.outLvl, modIn: op.modIn,
          left: op.left !== 0, right: op.right !== 0,
          ct: op.ct, fixed: op.fixed !== 0, fixedFreq: 0,
        })),
      };
    }

    // PowerNoise
    if (cc.powerNoise) {
      const pn = cc.powerNoise as { octave: number };
      furnaceConfig.powerNoiseOctave = pn.octave;
    }

    // SID2
    if (cc.sid2) {
      const sid2 = cc.sid2 as { volume: number; mixMode: number; noiseMode: number };
      furnaceConfig.sid2 = { ...sid2 };
    }
  }

  // Amiga/sample config (initSample, noteMap, useSample, useWave)
  if (furnaceData.amiga) {
    const a = furnaceData.amiga;
    furnaceConfig.amiga = {
      initSample: a.initSample,
      useNoteMap: a.useNoteMap,
      useSample: a.useSample,
      useWave: a.useWave,
      waveLen: a.waveLen ?? 0,
      noteMap: a.noteMap?.map(nm => ({
        note: 0,
        sample: nm.map,
        frequency: nm.freq,
      })) ?? [],
    };
  }

  // Create the instrument config
  const instrument: InstrumentConfig = {
    id: instrumentId,
    name: parsed.name || '',
    type: 'synth' as const,
    synthType,
    envelope: {
      attack: 10,
      decay: 100,
      sustain: 80,
      release: 100,
    },
    effects: [],
    volume: 0, // Unity gain
    pan: 0,
    metadata: {
      importedFrom: 'FUR',
    },
    furnace: furnaceConfig,
    parameters: {},
  };

  const chipKeys = furnaceData.chipConfig ? Object.keys(furnaceData.chipConfig).join(',') : 'none';
  const macroSummary = furnaceData.macros.map(m => `${m.type}:${m.data?.length || 0}`).join(',') || 'none';
  console.log(`[InstrumentConverter] Furnace instrument ${instrumentId}: "${parsed.name}" type=${furnaceData.chipType} -> ${synthType}, macros=[${macroSummary}], wavetables=${furnaceData.wavetables.length}, chipData=${chipKeys}, rawBinaryData=${parsed.rawBinaryData?.length ?? 0} bytes`);

  return instrument;
}

/**
 * Convert a single sample to Sampler instrument
 */
function convertSampleToInstrument(
  sample: ParsedSample,
  parentInstrument: ParsedInstrument,
  instrumentId: number,
  sourceFormat: 'MOD' | 'XM' | 'IT' | 'S3M' | 'FUR' | 'DMF' | 'XRNS'
): InstrumentConfig {
  // Convert sample PCM data to AudioBuffer and blob URL
  const { audioBuffer, blobUrl, loopStart: unrolledLoopStart, loopEnd: unrolledLoopEnd } = convertPCMToAudioBuffer(sample);

  // Debug logging for sample conversion
  const logRate = sample.sampleRate || 8363;
  console.log(`[InstrumentConverter] Inst ${instrumentId}: rate=${logRate} len=${sample.length} bits=${sample.bitDepth} loop=${sample.loopType} fine=${sample.finetune} vol=${sample.volume} name="${sample.name || parentInstrument.name}"`);

  // Calculate base note from relative note and finetune
  const baseNote = calculateBaseNote(sample.relativeNote, sourceFormat);

  // Convert detune from finetune (-128 to +127 → -100 to +100 cents)
  const detune = (sample.finetune * 100) / 128;

  // Convert volume envelope to ADSR
  // If no envelope, uses sustain=100 to let sample play fully (MOD samples)
  const envelope = convertEnvelopeToADSR(
    parentInstrument.volumeEnvelope
  );

  // Create sample config
  // IMPORTANT: loopStart/loopEnd are in sample units, not seconds
  // ToneEngine will convert using sampleRate
  // For ping-pong loops, convertPCMToAudioBuffer unrolls the data and returns
  // adjusted loop points that produce a forward loop equivalent.
  const sampleRate = sample.sampleRate || 8363; // Amiga C-2 rate
  const sampleConfig: SampleConfig = {
    audioBuffer,
    url: blobUrl,
    baseNote,
    detune,
    loop: sample.loopType !== 'none',
    loopStart: unrolledLoopStart,
    loopEnd: unrolledLoopEnd,
    sampleRate: sampleRate, // For converting loop points to seconds
    reverse: false,
    playbackRate: 1.0,
  };

  // Create metadata
  const metadata: InstrumentMetadata = {
    importedFrom: sourceFormat === 'FUR' || sourceFormat === 'DMF' ? 'FUR' : (sourceFormat === 'XRNS' ? 'XRNS' : sourceFormat),
    originalEnvelope: parentInstrument.volumeEnvelope,
    panningEnvelope: parentInstrument.panningEnvelope,
    autoVibrato: parentInstrument.autoVibrato,
    fadeout: parentInstrument.fadeout,
    sampleMap: parentInstrument.sampleMap,
    ...(sourceFormat === 'XM' && { xmBodyRead: true }),
    preservedSample: {
      audioBuffer: sampleConfig.audioBuffer!, // Non-null assertion: we just created this
      url: sampleConfig.url,
      baseNote: sampleConfig.baseNote,
      detune: sampleConfig.detune,
      loop: sampleConfig.loop,
      loopStart: sampleConfig.loopStart,
      loopEnd: sampleConfig.loopEnd,
      envelope,
    },
    // Add MOD/XM period-based playback metadata
    modPlayback: {
      usePeriodPlayback: true, // Use period-based playback for accuracy
      periodMultiplier: 3546895, // AMIGA_PALFREQUENCY_HALF (PAL Amiga)
      finetune: sample.finetune, // Store original finetune (-128 to +127 for XM)
      relativeNote: sample.relativeNote, // XM sample relative note (-96 to +95)
      defaultVolume: sample.volume, // Sample's default volume (0-64) for channel init
      fadeout: parentInstrument.fadeout, // XM fadeout speed (0-4095)
    },
  };

  // Create instrument
  const instrument: InstrumentConfig = {
    id: instrumentId,
    name: sample.name || parentInstrument.name || '',
    type: 'sample' as const,
    synthType: 'Sampler',
    sample: sampleConfig,
    envelope,
    effects: [],
    // Set to unity gain (0 dB) - volume is controlled via channel volume (velocity)
    // Sample's default volume is stored in metadata for TrackerReplayer to use
    // when initializing channel volume on note trigger
    volume: 0,
    pan: ((sample.panning - 128) / 127) * 100, // Convert 0-255 to -100 to +100
    metadata,
    // IMPORTANT: Tone.Sampler looks for sampleUrl in parameters
    parameters: {
      sampleUrl: blobUrl,
    },
  };

  return instrument;
}

/**
 * The import's lossless sample while `inst` still plays those bytes. Import gives the instrument the data url
 * built here from the parsed PCM; a sample edit or Enhance writes a new url, and from then on the instrument's
 * sample is the song's, not the import's. An instrument with no sample url (a synth voice) keeps the original.
 */
export function originalSampleIfUnchanged(
  original: ParsedSample | undefined,
  inst: InstrumentConfig | undefined,
): ParsedSample | undefined {
  if (!original) return undefined;
  const url = inst?.sample?.url;
  return !url || url === convertPCMToAudioBuffer(original).blobUrl ? original : undefined;
}

/**
 * Convert PCM data to AudioBuffer and data URL
 * XM/MOD samples are signed 8/16-bit, AudioBuffer uses Float32
 *
 * IMPORTANT: We use base64 data URLs instead of blob URLs because:
 * - Blob URLs don't survive page refreshes (they're session-specific)
 * - Data URLs embed the audio data directly, surviving serialization
 * - This allows samples to persist across browser sessions
 */
function convertPCMToAudioBuffer(sample: ParsedSample): { audioBuffer: ArrayBuffer; blobUrl: string; loopStart: number; loopEnd: number } {
  const sampleRate = sample.sampleRate || 8363; // Default to Amiga C-2 rate
  // Guard against zero-length samples (empty Furnace sample slots):
  // decodeAudioData() rejects WAV files with 0 data bytes, so use at least 1 sample of silence
  const length = Math.max(1, sample.length);

  // CRITICAL FIX: Don't use OfflineAudioContext - browsers clamp sample rate to 44100 Hz minimum
  // Instead, create WAV file directly with correct sample rate header
  // The browser will properly decode and resample when loading the WAV

  // Convert PCM to 16-bit signed samples for WAV file
  const samples16bit = new Int16Array(length);

  if (sample.bitDepth === 8) {
    // Check if already normalized (Float32Array from MOD parser)
    const pcmData = sample.pcmData instanceof Float32Array
      ? new Float32Array(sample.pcmData)
      : new Int8Array(sample.pcmData);

    for (let i = 0; i < length; i++) {
      // Convert to 16-bit range
      if (pcmData instanceof Float32Array) {
        // Already normalized -1 to 1
        samples16bit[i] = Math.round(pcmData[i] * 32767);
      } else {
        // 8-bit signed: -128 to +127 → scale to 16-bit
        samples16bit[i] = pcmData[i] * 256;
      }
    }
  } else if (sample.bitDepth === 16) {
    // 16-bit signed PCM: copy directly
    const pcmData = new Int16Array(sample.pcmData);
    for (let i = 0; i < length; i++) {
      samples16bit[i] = pcmData[i];
    }
  }

  // Ping-pong loop unrolling: Web Audio only supports forward loops,
  // so we unroll bidirectional loops by appending the reversed loop interior.
  // Original ping-pong cycle: loopStart→loopEnd-1→loopStart (2*len - 2 samples)
  // Unrolled: loopStart→loopEnd-1→(reversed interior)→loopStart+1 as forward loop
  let finalSamples = samples16bit;
  let finalLoopStart = sample.loopStart;
  let finalLoopLength = sample.loopLength;

  if (sample.loopType === 'pingpong' && sample.loopLength > 2) {
    const ls = sample.loopStart;
    const ll = sample.loopLength;
    const le = ls + ll; // loop end (exclusive)
    const reverseLen = ll - 2; // interior samples to reverse (exclude endpoints)
    const newLength = Math.max(length, le) + reverseLen;

    finalSamples = new Int16Array(newLength);
    // Copy original data up to loop end
    for (let i = 0; i < Math.min(le, length); i++) {
      finalSamples[i] = samples16bit[i];
    }
    // Append reversed loop interior: samples[loopEnd-2] through samples[loopStart+1]
    for (let i = 0; i < reverseLen; i++) {
      finalSamples[le + i] = samples16bit[le - 2 - i];
    }

    finalLoopLength = ll + reverseLen; // = 2*ll - 2
  }

  // Create WAV file directly with proper sample rate header
  const loopInfo = sample.loopType !== 'none' ? {
    start: finalLoopStart,
    end: finalLoopStart + finalLoopLength,
  } : undefined;

  const wavArrayBuffer = createWavFile(finalSamples, sampleRate, loopInfo);

  // Convert to base64 data URL (survives page refresh unlike blob URLs)
  const base64 = arrayBufferToBase64(wavArrayBuffer);
  const dataUrl = `data:audio/wav;base64,${base64}`;

  const loopEnd = finalLoopStart + finalLoopLength;
  console.log(`[InstrumentConverter] convertPCMToAudioBuffer: loopStart=${finalLoopStart} loopEnd=${loopEnd} length=${finalSamples.length}`);
  return {
    // Return WAV buffer (not raw PCM) so ToneEngine.decodeAudioData can decode it
    audioBuffer: wavArrayBuffer,
    blobUrl: dataUrl,
    loopStart: finalLoopStart,
    loopEnd: loopEnd,
  };
}

/**
 * Create a WAV file directly from 16-bit samples
 * This bypasses OfflineAudioContext which has sample rate limitations
 */
export function createWavFile(samples: Int16Array, sampleRate: number, loopInfo?: { start: number; end: number }): ArrayBuffer {
  const numberOfChannels = 1;
  const dataLength = samples.length * 2; // 16-bit = 2 bytes per sample

  // Calculate total size (header + data + optional SMPL chunk)
  const smplChunkSize = loopInfo ? 68 : 0;
  const totalSize = 44 + dataLength + smplChunkSize;
  const buffer = new ArrayBuffer(totalSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, string: string) => {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  };

  // Write RIFF header
  writeString(0, 'RIFF');
  view.setUint32(4, totalSize - 8, true);
  writeString(8, 'WAVE');

  // Write fmt chunk
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numberOfChannels, true);
  view.setUint32(24, sampleRate, true); // CRITICAL: Use the original sample rate (8363 Hz for MOD)
  view.setUint32(28, sampleRate * numberOfChannels * 2, true); // byte rate
  view.setUint16(32, numberOfChannels * 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample

  // Write data chunk
  writeString(36, 'data');
  view.setUint32(40, dataLength, true);

  // Write PCM samples
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(offset, samples[i], true);
    offset += 2;
  }

  // Write SMPL chunk if loop points provided
  if (loopInfo) {
    writeString(offset, 'smpl');
    view.setUint32(offset + 4, 60, true);
    view.setUint32(offset + 8, 0, true); // Manufacturer
    view.setUint32(offset + 12, 0, true); // Product
    view.setUint32(offset + 16, Math.floor(1000000000 / sampleRate), true); // Sample period
    view.setUint32(offset + 20, 60, true); // MIDI unity note
    view.setUint32(offset + 24, 0, true); // MIDI pitch fraction
    view.setUint32(offset + 28, 0, true); // SMPTE format
    view.setUint32(offset + 32, 0, true); // SMPTE offset
    view.setUint32(offset + 36, 1, true); // Number of loops
    view.setUint32(offset + 40, 0, true); // Sampler data
    view.setUint32(offset + 44, 0, true); // Cue point ID
    view.setUint32(offset + 48, 0, true); // Loop type (forward)
    view.setUint32(offset + 52, loopInfo.start, true); // Loop start
    view.setUint32(offset + 56, loopInfo.end - 1, true); // Loop end
    view.setUint32(offset + 60, 0, true); // Fraction
    view.setUint32(offset + 64, 0, true); // Play count
  }

  return buffer;
}

/**
 * Convert ArrayBuffer to base64 string
 */
export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * The Tone note a sample sounds at its own rate.
 * MOD: Amiga C-2 = period 428 = grid 25 = C3 (MIDI 48), as pt2_replayer.c plays it.
 * XM / IT / S3M: grid 49 = C-4 (MIDI 60) = OpenMPT C-5 plays the sample at its own
 * rate (c5speed / XM 8363 Hz). FT2 adds the relative note to the played note
 * (TrackerReplayer triggerNote), so the sample's own rate sits relativeNote
 * semitones BELOW C-4.
 * shortcut: finetune is left out (base is a whole semitone); a cents field on the
 * sample would carry it.
 * FUR / DMF / XRNS keep the MOD base: their sample pitch is not measured here.
 */
function calculateBaseNote(relativeNote: number, sourceFormat: string): string {
  const pcNaming = sourceFormat === 'XM' || sourceFormat === 'IT' || sourceFormat === 'S3M';
  const baseNoteNum = pcNaming ? 60 - relativeNote : 48 + relativeNote;

  // Convert MIDI note number to note name (Tone.js format: "C3", not "C-2")
  const octave = Math.floor(baseNoteNum / 12) - 1;
  const noteIndex = ((baseNoteNum % 12) + 12) % 12;
  const notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  return `${notes[noteIndex]}${octave}`; // No dash, Tone.js format
}

/**
 * Analyze sample and suggest synth configuration for transformation
 * Used when user wants to replace sample with synth
 */
export interface SampleAnalysis {
  dominantFrequency: number | null; // Hz (null if noise/percussion)
  harmonicContent: 'rich' | 'pure' | 'noise';
  envelopeShape: 'pluck' | 'pad' | 'percussive' | 'sustained' | 'unknown';
  hasLoop: boolean;
  isPitched: boolean;
  bandwidth: number; // Spectral bandwidth in Hz
}

export function analyzeSample(
  sample: ParsedSample,
  envelope?: EnvelopePoints
): SampleAnalysis {
  // Analyze envelope
  const envelopeAnalysis = analyzeEnvelopeShape(envelope);

  // Basic analysis (full FFT analysis would be complex)
  // For now, use heuristics
  const hasLoop = sample.loopType !== 'none';
  const isPitched = sample.relativeNote !== 0 || hasLoop;

  // Heuristic: short samples without loops are likely percussive
  const isPercussive =
    sample.length < 8000 && !hasLoop && envelopeAnalysis.type === 'percussive';

  return {
    dominantFrequency: isPitched ? 440 : null, // Would need FFT for real value
    harmonicContent: isPercussive ? 'noise' : isPitched ? 'rich' : 'pure',
    envelopeShape: envelopeAnalysis.type,
    hasLoop,
    isPitched,
    bandwidth: 1000, // Placeholder
  };
}

/**
 * Suggest synth configuration based on sample analysis
 * Used for intelligent sample-to-synth transformation
 */
export function suggestSynthConfig(
  targetSynthType: SynthType,
  analysis: SampleAnalysis
): Record<string, unknown> {
  switch (targetSynthType) {
    case 'TB303':
      return {
        oscillator: {
          type: analysis.harmonicContent === 'rich' ? 'sawtooth' : 'square',
        },
        filter: {
          cutoff: analysis.dominantFrequency || 440 < 200 ? 500 : 1000,
          resonance: 70,
        },
        filterEnvelope: {
          envMod: 60,
          decay: analysis.envelopeShape === 'pluck' ? 200 : 500,
        },
        accent: {
          amount: 70,
        },
        slide: {
          time: 60,
          mode: 'exponential' as const,
        },
      };

    case 'PolySynth':
      return {
        voiceCount: 8,
        voiceType: 'Synth' as const,
        stealMode: 'oldest' as const,
        oscillator: {
          type: 'sawtooth' as const,
          detune: 0,
          octave: 0,
        },
        envelope: {
          attack: analysis.envelopeShape === 'pad' ? 200 : 50,
          decay: 500,
          sustain: analysis.hasLoop ? 50 : 0,
          release: 100,
        },
        portamento: 0,
      };

    case 'Wavetable':
      return {
        wavetableId: 'basic-saw',
        morphPosition: 0,
        morphModSource: 'none' as const,
        morphModAmount: 50,
        morphLFORate: 2,
        unison: {
          voices: analysis.harmonicContent === 'rich' ? 3 : 1,
          detune: 10,
          stereoSpread: 50,
        },
        envelope: {
          attack: 10,
          decay: 500,
          sustain: 0,
          release: 100,
        },
        filter: {
          type: 'lowpass' as const,
          cutoff: 8000,
          resonance: 20,
          envelopeAmount: 0,
        },
        filterEnvelope: {
          attack: 10,
          decay: 500,
          sustain: 0,
          release: 100,
        },
      };

    case 'ChipSynth':
      return {
        channel: 'pulse1' as const,
        pulse: {
          duty: 50 as const,
        },
        bitDepth: 8,
        sampleRate: 22050,
        envelope: {
          attack: 5,
          decay: analysis.envelopeShape === 'percussive' ? 100 : 300,
          sustain: 0,
          release: 50,
        },
        vibrato: {
          speed: 6,
          depth: 0,
          delay: 200,
        },
        arpeggio: {
          enabled: false,
          speed: 15,
          pattern: [0, 4, 7],
        },
      };

    default:
      // Default synth config
      return {
        oscillator: {
          type: 'sawtooth' as const,
          detune: 0,
          octave: 0,
        },
        envelope: {
          attack: 50,
          decay: 500,
          sustain: 0,
          release: 100,
        },
      };
  }
}
