/**
 * FurnaceDispatchSynth - DevilboxSynth wrapper for Furnace chip dispatch
 *
 * Provides a standard synth interface (triggerAttack/triggerRelease) backed by
 * the native Furnace dispatch WASM engine. Supports 57+ platforms.
 */

import { withSsgDefaultMacros, placeUserSample, placeUserSampleKit, isOpnbChipType, opnbVoiceKindOfChannel } from './opnbVoices';
import { placeOwnWaves } from './ownWaves';
import { livePreviewChannel } from './chipChannel';
import { chipKeyPlatform } from './chipKey';
import { maxVolumeOfChannel, volumeOfLevel } from './channelVolume';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import {
  FurnaceDispatchEngine,
  FurnaceDispatchPlatform,
  SampleDepth,
  DivCmd,
  dispatchNoteOfMidi,
  type OscDataCallback
} from './FurnaceDispatchEngine';
import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { encodeFurnaceInstrument, isFmInstrumentConfig, DIV_INS_AY, DIV_INS_ADPCMA, DIV_INS_ADPCMB } from '@lib/export/FurnaceInstrumentEncoder';
import type { FurnaceConfig } from '@typedefs/instrument';
import { FurnaceChipType } from '@engine/chips/FurnaceChipEngine';
import { getToneEngine } from '@engine/ToneEngine';
import { fitFmToChip, ownVoiceInsType } from './fmInstrument';
import { FM_DETUNE_NONE, fmMaxTotalLevel, fmOperatorKnob, getChipParameterRanges, type FmKnobField } from '@lib/furnace/fmOperatorModel';
import { chipChannelMutes, chipChannelFor, LIVE_VOICE_BASE_CHANNEL, type LiveChannelSource } from './chipChannel';
import { alikeChannels, holdLive, letLiveGo, liveChannelFor, liveHolder } from './liveVoices';

// DivInstrumentType constants (matching FurnaceInstrumentEncoder)
const DIV_INS_FM = 1;
const DIV_INS_OPM = 33;
const DIV_INS_OPL = 14;

const DIV_INS_OPZ = 19;
const DIV_INS_ESFM = 55;

/**
 * The Furnace instrument type (DIV_INS_*) of the tone and wavetable chips. `chipType` holds a DEViLBOX chip id or a
 * Furnace type, and the two number ranges overlap: a PC Engine preset (4) went up as a sample instrument and was
 * silent, a WonderSwan one (19) counted as OPZ and was never uploaded. The chip that plays the instrument decides.
 */
const PLATFORM_TO_INS_TYPE: Readonly<Record<number, number>> = {
  [FurnaceDispatchPlatform.GB]: 2,
  [FurnaceDispatchPlatform.PCE]: 5,
  [FurnaceDispatchPlatform.TIA]: 8,
  [FurnaceDispatchPlatform.SAA1099]: 9,
  [FurnaceDispatchPlatform.VIC20]: 10,
  [FurnaceDispatchPlatform.VRC6]: 12,
  [FurnaceDispatchPlatform.FDS]: 15,
  [FurnaceDispatchPlatform.VBOY]: 16,
  [FurnaceDispatchPlatform.N163]: 17,
  [FurnaceDispatchPlatform.SCC]: 18,
  [FurnaceDispatchPlatform.SWAN]: 22,
  [FurnaceDispatchPlatform.VERA]: 24,
  [FurnaceDispatchPlatform.NAMCO]: 31,
  [FurnaceDispatchPlatform.NES]: 34,
  [FurnaceDispatchPlatform.MMC5]: 34,
  [FurnaceDispatchPlatform.SMS]: 0,
  [FurnaceDispatchPlatform.PET]: 11,
  [FurnaceDispatchPlatform.PCSPKR]: 21,
  [FurnaceDispatchPlatform.SFX_BEEPER]: 21,
  [FurnaceDispatchPlatform.LYNX]: 23,
  [FurnaceDispatchPlatform.MSM5232]: 43,
  [FurnaceDispatchPlatform.T6W28]: 44,
  [FurnaceDispatchPlatform.SID3]: 66,
};

/** The chips that play wavetables (the sample chips here do so for an instrument with `amiga.useWave`). */
const WAVE_PLATFORMS: ReadonlySet<number> = new Set([
  FurnaceDispatchPlatform.GB, FurnaceDispatchPlatform.PCE, FurnaceDispatchPlatform.SCC, FurnaceDispatchPlatform.SCC_PLUS,
  FurnaceDispatchPlatform.VBOY, FurnaceDispatchPlatform.SWAN, FurnaceDispatchPlatform.N163, FurnaceDispatchPlatform.FDS,
  FurnaceDispatchPlatform.NAMCO, FurnaceDispatchPlatform.NAMCO_15XX, FurnaceDispatchPlatform.NAMCO_CUS30,
  FurnaceDispatchPlatform.BUBSYS_WSG, FurnaceDispatchPlatform.X1_010, FurnaceDispatchPlatform.SOUND_UNIT,
  FurnaceDispatchPlatform.AMIGA, FurnaceDispatchPlatform.GBA_DMA, FurnaceDispatchPlatform.SNES,
  FurnaceDispatchPlatform.SID3,
]);

/**
 * Map FurnaceDispatchPlatform → correct chipType for instrument encoding.
 * This ensures that when a generic config (e.g. DEFAULT_FURNACE with chipType=1)
 * is uploaded to a specific chip, the instrument type matches what the chip expects.
 * Without this, a 4-op OPN2 instrument could be uploaded to a 2-op OPL chip,
 * causing silence or wrong register writes.
 */
const PLATFORM_TO_CHIPTYPE: Record<number, number> = Object.fromEntries([
  // OPN family → chipType 0
  [FurnaceDispatchPlatform.GENESIS, 0],
  [FurnaceDispatchPlatform.YM2612, 0],
  [FurnaceDispatchPlatform.YM2612_EXT, 0],
  [FurnaceDispatchPlatform.YM2612_DUALPCM, 0],
  [FurnaceDispatchPlatform.YM2612_DUALPCM_EXT, 0],
  [FurnaceDispatchPlatform.YM2612_CSM, 0],
  [FurnaceDispatchPlatform.YM2203, 0],
  [FurnaceDispatchPlatform.YM2203_EXT, 0],
  [FurnaceDispatchPlatform.YM2203_CSM, 0],
  [FurnaceDispatchPlatform.YM2608, 0],
  [FurnaceDispatchPlatform.YM2608_EXT, 0],
  [FurnaceDispatchPlatform.YM2608_CSM, 0],
  [FurnaceDispatchPlatform.YM2610_FULL, 0],
  [FurnaceDispatchPlatform.YM2610_FULL_EXT, 0],
  [FurnaceDispatchPlatform.YM2610_CSM, 0],
  [FurnaceDispatchPlatform.YM2610B, 0],
  [FurnaceDispatchPlatform.YM2610B_EXT, 0],
  [FurnaceDispatchPlatform.YM2610B_CSM, 0],
  // OPM → chipType 1
  [FurnaceDispatchPlatform.YM2151, 1],
  [FurnaceDispatchPlatform.ARCADE, 1], // FurnaceOPM's platform; without it every OPM patch was skipped as non-FM
  // OPL family → chipType 2
  [FurnaceDispatchPlatform.OPL, 2],
  [FurnaceDispatchPlatform.OPL2, 2],
  [FurnaceDispatchPlatform.OPL3, 2],
  [FurnaceDispatchPlatform.OPL_DRUMS, 2],
  [FurnaceDispatchPlatform.OPL2_DRUMS, 2],
  [FurnaceDispatchPlatform.OPL3_DRUMS, 2],
  [FurnaceDispatchPlatform.OPL4, 2],
  [FurnaceDispatchPlatform.OPL4_DRUMS, 2],
  [FurnaceDispatchPlatform.Y8950, 2],
  [FurnaceDispatchPlatform.Y8950_DRUMS, 2],
  // OPLL → chipType 11
  [FurnaceDispatchPlatform.OPLL, 11],
  [FurnaceDispatchPlatform.OPLL_DRUMS, 11],
  [FurnaceDispatchPlatform.VRC7, 11],
  // OPZ → chipType 22
  [FurnaceDispatchPlatform.TX81Z, 22],
  // ESFM → chipType 49
  [FurnaceDispatchPlatform.ESFM, 49],
]);

/** Channel names for each platform */
const PLATFORM_CHANNELS: Record<number, string[]> = {
  [FurnaceDispatchPlatform.GB]: ['PU1', 'PU2', 'WAV', 'NOI'],
  [FurnaceDispatchPlatform.NES]: ['PU1', 'PU2', 'TRI', 'NOI', 'DPCM'],
  [FurnaceDispatchPlatform.SMS]: ['SQ1', 'SQ2', 'SQ3', 'NOI'],
  [FurnaceDispatchPlatform.AY]: ['A', 'B', 'C'],
  [FurnaceDispatchPlatform.AY8930]: ['A', 'B', 'C'],
  [FurnaceDispatchPlatform.PCE]: ['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6'],
  [FurnaceDispatchPlatform.SNES]: ['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6', 'CH7', 'CH8'],
  [FurnaceDispatchPlatform.VRC6]: ['PU1', 'PU2', 'SAW'],
  [FurnaceDispatchPlatform.FDS]: ['FDS'],
  [FurnaceDispatchPlatform.MMC5]: ['PU1', 'PU2', 'PCM'],
  [FurnaceDispatchPlatform.N163]: ['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6', 'CH7', 'CH8'],
  [FurnaceDispatchPlatform.C64_6581]: ['V1', 'V2', 'V3'],
  [FurnaceDispatchPlatform.C64_8580]: ['V1', 'V2', 'V3'],
  [FurnaceDispatchPlatform.SID3]: ['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'WAV'],
  [FurnaceDispatchPlatform.VIC20]: ['BASS', 'ALT', 'SOP', 'NOI'],
  [FurnaceDispatchPlatform.SAA1099]: ['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6'],
  [FurnaceDispatchPlatform.TIA]: ['AUD0', 'AUD1'],
  [FurnaceDispatchPlatform.POKEY]: ['CH1', 'CH2', 'CH3', 'CH4'],
  [FurnaceDispatchPlatform.LYNX]: ['CH1', 'CH2', 'CH3', 'CH4'],
  [FurnaceDispatchPlatform.SWAN]: ['CH1', 'CH2', 'CH3', 'CH4'],
  [FurnaceDispatchPlatform.VERA]: ['PU1', 'PU2', 'PU3', 'PU4', 'PU5', 'PU6', 'PU7', 'PU8', 'PU9', 'PU10', 'PU11', 'PU12', 'PU13', 'PU14', 'PU15', 'PU16', 'PCM'],
  [FurnaceDispatchPlatform.SCC]: ['CH1', 'CH2', 'CH3', 'CH4', 'CH5'],
  [FurnaceDispatchPlatform.VBOY]: ['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6'],
  [FurnaceDispatchPlatform.AMIGA]: ['CH1', 'CH2', 'CH3', 'CH4'],
  [FurnaceDispatchPlatform.PET]: ['CH'],
  [FurnaceDispatchPlatform.PCSPKR]: ['SPK'],
  [FurnaceDispatchPlatform.SFX_BEEPER]: ['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6'],
  [FurnaceDispatchPlatform.PONG]: ['CH'],
  [FurnaceDispatchPlatform.TED]: ['SQ1', 'SQ2'],
  [FurnaceDispatchPlatform.POKEMINI]: ['CH'],
  [FurnaceDispatchPlatform.PV1000]: ['CH1', 'CH2', 'CH3'],
  [FurnaceDispatchPlatform.SOUND_UNIT]: ['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6', 'CH7', 'CH8'],
  [FurnaceDispatchPlatform.NAMCO]: ['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6', 'CH7', 'CH8'],
  [FurnaceDispatchPlatform.QSOUND]: ['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6', 'CH7', 'CH8', 'CH9', 'CH10', 'CH11', 'CH12', 'CH13', 'CH14', 'CH15', 'CH16'],
  [FurnaceDispatchPlatform.DAVE]: ['CH1', 'CH2', 'CH3', 'NOI'],
};

/** Its volume is an output level of four steps, not an envelope. */
const GB_WAVE_CHANNEL = 2;

export interface FurnaceDispatchSynthOptions {
  /** The instrument came from a loaded module — see `moduleIns2Of`. */
  fromModule?: boolean;
}

export class FurnaceDispatchSynth implements DevilboxSynth {
  readonly name = 'FurnaceDispatchSynth';
  readonly output: GainNode;

  private engine: FurnaceDispatchEngine;
  private _disposed = false;
  /** Exposed as public for test runner init-state detection (matches _isReady pattern) */
  public _isReady = false;
  private _isReadyPromise!: Promise<void>;
  private _resolveReady!: () => void;
  private _initFailed = false; // Track if initialization failed (e.g., suspended AudioContext on page reload)
  private _pendingUploadConfig: { config: Record<string, unknown>, name: string } | null = null; // Stored for re-upload after retry init
  private currentChannel = 0;
  private platformType: number;
  /** Which chip notes go to: the platform type (first chip) or a later same-type chip's key (chipKey.ts). */
  private chipKey: number;
  /** Furnace chipType of the uploaded instrument; picks OPNB SSG channels for the tone-mode reset. */
  private previewChipType: number | undefined;
  /** Start level of the Game Boy's hardware envelope, when the uploaded instrument uses it. */
  private gbEnvelopeStart: number | undefined;
  /** midiNote -> chip channel; `liveChip` = the chip a live note is held on (liveVoices.ts), unset for a song's note. */
  private activeNotes: Map<number, { chan: number; key: number; liveChip?: number }> = new Map();
  /** Set while the next notes are live ones: their chip, and their home channel with its equals. */
  private live: { chip: number; channels: number[] } | undefined;
  // Volume normalization is handled per-chip by the worklet's POST_AMP table
  // (matching upstream Furnace 1:1). No JS-side offset on the shared gain node.
  private furnaceInstrumentIndex = 0; // Which Furnace instrument slot this synth uses
  private _nativeGain: GainNode | null = null; // Shared native GainNode for audio routing
  private _instrumentUploadPromise: Promise<void> | null = null; // Pending instrument upload

  /**
   * The instrument came from a loaded module (it carries the module's INS2).
   * The module's sequencer then owns the dispatch's instrument table and its
   * channels' state, so this synth must not seed them with a default patch.
   */
  private readonly fromModule: boolean;

  constructor(platformType: number = FurnaceDispatchPlatform.GB, opts: FurnaceDispatchSynthOptions = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.platformType = platformType;
    this.chipKey = platformType;
    this.fromModule = opts.fromModule ?? false;
    this.engine = FurnaceDispatchEngine.getInstance();
    this._isReadyPromise = new Promise((resolve) => { this._resolveReady = resolve; });
    this.initialize();
  }

  /**
   * Returns a promise that resolves when the synth is fully initialized and ready to play.
   */
  get ready(): Promise<void> {
    return this._isReadyPromise;
  }

  public async ensureInitialized(): Promise<void> {
    await this._isReadyPromise;

    // If initialization failed previously (e.g., AudioContext was suspended on page reload),
    // retry now that the caller presumably has a running AudioContext (user gesture).
    if (this._initFailed && !this._isReady && !this._disposed) {
      console.log('[FurnaceDispatchSynth] Retrying initialization after previous failure, platform:', this.platformType);
      this._initFailed = false;
      // Create a fresh promise for the retry
      this._isReadyPromise = new Promise((resolve) => { this._resolveReady = resolve; });
      this.initialize();
      await this._isReadyPromise;

      // If retry succeeded and we have pending instrument data, re-upload it
      if (this._isReady && this._pendingUploadConfig) {
        const { config, name } = this._pendingUploadConfig;
        this._pendingUploadConfig = null;
        console.log('[FurnaceDispatchSynth] Re-uploading instrument after successful retry init');
        const uploadPromise = this.uploadInstrumentFromConfig(config, name).catch(err => {
          console.error('[FurnaceDispatchSynth] Re-upload failed:', err);
        });
        this._instrumentUploadPromise = uploadPromise as Promise<void>;
      }
    }

    // Also wait for any pending instrument upload to complete
    if (this._instrumentUploadPromise) {
      await this._instrumentUploadPromise;
    }
  }

  /**
   * Set which Furnace instrument index this synth uses (0-255).
   */
  public setFurnaceInstrumentIndex(index: number): void {
    this.furnaceInstrumentIndex = index;
  }

  /**
   * Upload Furnace instrument from config by encoding to FINS format
   * @param config - FurnaceConfig to encode
   * @param name - Instrument name
   */
  public async uploadInstrumentFromConfig(config: Record<string, unknown>, name: string): Promise<void> {
    // Store config for re-upload if init needs to be retried (e.g., page reload with suspended AudioContext)
    this._pendingUploadConfig = { config, name };

    await this._isReadyPromise; // Wait for chip init, but NOT for previous upload (avoid circular wait)

    // If init failed, don't try to upload — ensureInitialized() will retry and re-upload
    if (!this._isReady) {
      console.warn(`[FurnaceDispatchSynth] Skipping upload for "${name}" — init not ready (will retry on ensureInitialized)`);
      return;
    }

    console.log(`[FurnaceDispatchSynth] Encoding and uploading instrument ${this.furnaceInstrumentIndex} "${name}" to platform ${this.platformType}`);

    // What a replaced song list places again is this patch, not the one before it.
    if (this._userSampleUpload) this._userSampleUpload = { config, name };

    const configFurnace = config as unknown as FurnaceConfig;
    // Same rule as a live note's channel (chipChannel.ts): the named preview channel, else the kind's first.
    const preview = livePreviewChannel(configFurnace);
    if (preview !== undefined) {
      // Same clamp as chipChannelFor: a preview channel past the chip's last channel plays on channel 0.
      const count = this.engine.getChannelCount(this.chipKey);
      const home = count > 0 && preview >= count ? 0 : preview;
      if (this.live) this.setLiveHome(home);
      else this.currentChannel = home;
    }
    this.previewChipType = configFurnace.chipType;

    // If we have rawBinaryData from a .fur file, use it directly.
    // This is the native INS2 format that the WASM dispatch already knows how to parse.
    // It contains the correct macros for ALL platforms (Lynx duty, GB envelope, etc.)
    // and bypasses our TS encoder which may have bugs or skip non-FM platforms.
    const rawData = (configFurnace as unknown as Record<string, unknown>).rawBinaryData as Uint8Array | undefined;
    if (rawData && rawData.length > 4 &&
        rawData[0] === 0x49 && rawData[1] === 0x4E && rawData[2] === 0x53 && rawData[3] === 0x32) { // "INS2"
      console.log(`[FurnaceDispatchSynth] Using rawBinaryData INS2 (${rawData.length} bytes) for instrument ${this.furnaceInstrumentIndex}`);
      this.engine.loadIns2(this.furnaceInstrumentIndex, rawData);

      this._pendingUploadConfig = null;

      // A song's instrument stops at the upload: which instrument each channel
      // plays is the song sequencer's business, and it sends its own
      // INSTRUMENT on each channel's first note. Forcing this one onto every
      // channel of the platform reached the song's chip (the worklet routes a
      // platform with no chip of its own to the chip standing in for it), so a
      // synth that came up mid-song swapped every channel's instrument under
      // the sequencer, which believed the channel still held its own.
      if (this.fromModule) return;

      for (const key of this.chipKeys()) {
        const numCh = this.engine.getChannelCount(key) || 3;
        for (let ch = 0; ch < numCh; ch++) this.engine.setInstrument(ch, this.furnaceInstrumentIndex, key, true);
      }
      return;
    }

    // Skip FM instrument upload for non-FM platforms (sample/wavetable/PSG chips).
    // This only applies when we DON'T have rawBinaryData (user-created instruments).
    // initPlatform already sets up the correct instrument (sample, wavetable, etc.).
    // Uploading an FM instrument would overwrite it, causing silence.
    const correctChipType = PLATFORM_TO_CHIPTYPE[this.platformType];
    // An instrument with sample settings keeps its type: on these chips type 4 means "plays a sample".
    const ownInsType = configFurnace.amiga ? undefined : PLATFORM_TO_INS_TYPE[this.platformType];
    // Gate on the instrument type, not on operators: every PSG config built on DEFAULT_FURNACE carries
    // operators, so the old test skipped every AY/PSG upload and editor edits never reached the chip.
    if (correctChipType === undefined && ownInsType === undefined && isFmInstrumentConfig(configFurnace)) {
      console.log(`[FurnaceDispatchSynth] Skipping FM instrument upload for non-FM platform ${this.platformType}`);
      this._pendingUploadConfig = null;
      return;
    }

    // Inject chip-required macros that the platform needs to produce sound.
    // Some platforms (e.g., Lynx) need a duty macro to oscillate — without it,
    // the LFSR feedback register stays 0 and no waveform is generated.
    // Spread-copy first: the config may be a frozen immer proxy from the store,
    // and we need to mutate chipType/ops/algorithm below for platform correction.
    // Reshape for the platform's FM family (chip id, 2-op for OPL/OPLL); see fmInstrument.ts.
    let source = configFurnace;
    if ((configFurnace.divInsType === DIV_INS_ADPCMA || configFurnace.divInsType === DIV_INS_ADPCMB) && configFurnace.userSample) {
      // Join the user's sample to the module list and point the instrument at it.
      const placed = placeUserSample(this.engine.getModuleSamples(), configFurnace.userSample);
      this.engine.setModuleSamples(placed.list, true);
      this.placeAgainWhenSongSamplesChange(config, name);
      for (const key of this.chipKeys()) this.engine.uploadModuleSamplesToPlatform(key, true);
      const amiga = configFurnace.amiga ?? { initSample: -1, useNoteMap: false, useSample: true, useWave: false, waveLen: 32, noteMap: [] };
      source = { ...configFurnace, amiga: { ...amiga, initSample: placed.index, useSample: true } };
    } else if (configFurnace.userSamples?.length && configFurnace.amiga) {
      // Note-map drum kit: place every kit sample, point initSample and the note map at module indices.
      const kit = placeUserSampleKit(this.engine.getModuleSamples(), configFurnace.userSamples, configFurnace.amiga);
      this.engine.setModuleSamples(kit.list, true);
      this.placeAgainWhenSongSamplesChange(config, name);
      for (const key of this.chipKeys()) this.engine.uploadModuleSamplesToPlatform(key, true);
      source = { ...configFurnace, amiga: kit.amiga };
    }
    // A song's own instruments name waves of the song's list, which is already on the chip.
    if (source.wavetables?.length && !this.fromModule && WAVE_PLATFORMS.has(this.platformType)) {
      const own = placeOwnWaves(this.engine.getModuleWavetables(), source, this.furnaceInstrumentIndex);
      this.engine.setModuleWavetables(own.list, true);
      this.placeAgainWhenSongSamplesChange(config, name);
      for (const key of this.chipKeys()) this.engine.uploadModuleWavetablesToPlatform(key, true);
      source = own.config;
    }
    const fitted = fitFmToChip(this.injectChipRequiredMacros(source), correctChipType);
    const { gb } = source;
    this.gbEnvelopeStart = this.platformType === FurnaceDispatchPlatform.GB && gb && !gb.softEnv ? gb.envVol : undefined;
    const enriched = ownInsType === undefined ? fitted : { ...fitted, divInsType: ownVoiceInsType(fitted.divInsType, ownInsType) };

    // Encode from config using our encoder
    // The raw binary data from .fur files is in INS2 format, but the WASM expects
    // the 0xF0 0xB1 format with proper offsets. Our encoder handles this conversion.
    const { updateFurnaceInstrument } = await import('@lib/export/FurnaceInstrumentEncoder');
    const binaryData = updateFurnaceInstrument(enriched as unknown as import('@typedefs/instrument').FurnaceConfig, name, this.furnaceInstrumentIndex);
    console.log(`[FurnaceDispatchSynth] Encoded ${binaryData.length} bytes for instrument ${this.furnaceInstrumentIndex}`);
    this.engine.uploadFurnaceInstrument(this.furnaceInstrumentIndex, binaryData, this.platformType);

    // Clear pending config — upload succeeded
    this._pendingUploadConfig = null;

    // Force insChanged on all channels so the new instrument data (waveform,
    // ADSR, filter, etc.) gets applied on the next note-on. Without this,
    // the Furnace dispatch sees the same instrument index and skips copying
    // the updated params to channel state — making all presets sound identical.
    for (const key of this.chipKeys()) {
      const numCh = this.engine.getChannelCount(key) || 3;
      for (let ch = 0; ch < numCh; ch++) this.engine.setInstrument(ch, this.furnaceInstrumentIndex, key, true);
    }
  }

  /**
   * Set the pending instrument upload promise so ensureInitialized() can wait for it.
   */
  public setInstrumentUploadPromise(promise: Promise<void>): void {
    this._instrumentUploadPromise = promise;
  }

  /**
   * Upload Furnace instrument binary data to the engine (legacy)
   * @param rawData - Raw binary instrument data from .fur file
   * @deprecated Use uploadInstrumentFromConfig instead
   */
  public async uploadInstrumentData(rawData: Uint8Array): Promise<void> {
    if (!rawData || rawData.length === 0) {
      console.warn(`[FurnaceDispatchSynth] No instrument data to upload for index ${this.furnaceInstrumentIndex}`);
      return;
    }
    await this.ensureInitialized();
    console.log(`[FurnaceDispatchSynth] Uploading instrument ${this.furnaceInstrumentIndex} (${rawData.length} bytes) to platform ${this.platformType}`);
    this.engine.uploadFurnaceInstrument(this.furnaceInstrumentIndex, rawData, this.platformType);
  }

  /**
   * No-op on FurnaceDispatchSynth: volume normalization lives in the worklet's
   * POST_AMP table (per-chip, matches upstream). Applying a per-instrument
   * offset to the shared gain node caused "last writer wins" + POST_AMP
   * double-compensation, producing up to +37 dB of spurious gain.
   */
  public setVolumeOffset(_db: number): void { /* intentionally ignored */ }

  /** Recreate this synth's chip after something else destroyed it; ready again once the worklet confirms. */
  private restoreChip(): void {
    this._isReady = false;
    this._isReadyPromise = new Promise((resolve) => { this._resolveReady = resolve; });
    this.chipKey = this.platformType;
    void (async () => {
      const rate = this.engine.getNativeCtx()?.sampleRate;
      await this.engine.createChip(this.platformType, rate);
      await this.engine.waitForChipCreated(this.platformType);
      if (this._disposed) return;
      if (this.fromModule) for (const key of this.chipKeys()) this.uploadSongMemory(key);
      else this.setupDefaultInstrument();
      this._isReady = true;
      this._resolveReady();
    })();
  }

  private async initialize(): Promise<void> {
    try {
      const nativeCtx = getDevilboxAudioContext();

      await this.engine.init(nativeCtx as unknown as Record<string, unknown>);
      if (this._disposed) return;

      // Create the chip and wait for worklet to confirm creation
      const engineSampleRate = this.engine.getNativeCtx()?.sampleRate ?? nativeCtx.sampleRate;
      await this.engine.createChip(this.platformType, engineSampleRate);
      await this.engine.waitForChipCreated(this.platformType);

      // Worklet → sharedGain → synthBus is routed ONCE by ToneEngine.routeNativeEngineOutput
      // (deduped per engineKey). `this.output` is kept as a silent stub so the DevilboxSynth
      // shape stays consistent with other synths — but it is intentionally NOT fed from
      // sharedGain. Connecting sharedGain → this.output per synth duplicated the signal
      // N times (once per instrument), causing multi-chip .fur songs to clip ~NxPOST_AMP.
      // Per-channel effects use the worklet's isolation slots, not per-instrument chains.
      //
      // NOTE: `_volumeOffsetDb` from the registry is designed for per-instrument synths
      // that each own their audio output. It MUST NOT be applied to sharedGain — that
      // node is shared across every instrument on this engine, so "last writer wins"
      // produces nondeterministic gain, and the worklet's per-chip POST_AMP already
      // handles loudness normalization (matching upstream Furnace 1:1). Stacking both
      // caused +7 dB residual clipping on Genesis and +37 dB MMC5 catastrophes.
      const sharedGain = this.engine.getOrCreateSharedGain();
      if (sharedGain) {
        this._nativeGain = sharedGain;
      }

      // Set up a default instrument for this platform — but only for an
      // instrument made in DEViLBOX. The default patch goes into instrument
      // slot 0 of the dispatch's single, shared table and is put on every
      // channel of the platform; for a song's instrument that slot holds the
      // song's own instrument 0, which the song had already uploaded, and
      // those channels are the song's. One synth per song instrument, each
      // finishing init after the upload, left every part on instrument 0
      // playing a stock electric piano — out of tune against the rest.
      if (this.fromModule) for (const key of this.chipKeys()) this.uploadSongMemory(key);
      else this.setupDefaultInstrument();

      // Ensure chip engine audio is routed through master effects chain
      try { getToneEngine().routeNativeEngineOutput(this); } catch { /* ToneEngine not ready yet */ }

      this._isReady = true;
      this._resolveReady();

      // Wire oscilloscope data to the store
      const oscStore = useOscilloscopeStore.getState();
      const channelNames = this.getChannelNames();
      oscStore.setChipInfo(channelNames.length, this.platformType, channelNames);

      this.engine.onOscData((channels, frame, sampleRate) => {
        // Empty array is the engine's signal that the worklet sequencer
        // stopped and the scope should go flat — use clear() so the
        // `isActive` flag drops along with the data.
        if (channels.length === 0) {
          useOscilloscopeStore.getState().clear();
        } else {
          useOscilloscopeStore.getState().updateChannelData(channels, frame, sampleRate);
        }
      });

      console.log('[FurnaceDispatchSynth] Ready, platform:', this.platformType);
    } catch (err) {
      console.error('[FurnaceDispatchSynth] Init failed:', err);
      // Mark as failed so ensureInitialized() can retry when AudioContext is running
      this._initFailed = true;
      // Resolve the promise even on failure to prevent ensureInitialized() from hanging forever
      this._resolveReady();
    }
  }

  private setupDefaultInstrument(): void {
    for (const key of this.chipKeys()) this.setupDefaultInstrumentOn(key);
  }

  /** The song's wavetables and samples on one chip: keys need them before the first Play. */
  private uploadSongMemory(key: number): void {
    this.engine.uploadModuleWavetablesToPlatform(key);
    this.engine.uploadModuleSamplesToPlatform(key);
  }

  /** The default setup on one chip (`key`): the channel commands go to that chip, the platform picks the patch. */
  private setupDefaultInstrumentOn(key: number): void {
    const P = FurnaceDispatchPlatform;
    const pt = this.platformType;
    const numCh = this.engine.getChannelCount(key) || 4;

    // Upload module-level wavetables/samples from .fur file (if available)
    // These overwrite any test data loaded below, so upload FIRST to let
    // platform-specific setup below still work (e.g., WAVE command dispatch)
    const hasModuleWaves = this.engine.getModuleWavetables() !== null;
    const hasModuleSamples = this.engine.getModuleSamples() !== null;
    this.uploadSongMemory(key);

    // Helper: dispatch with platformType
    const disp = (cmd: number, ch: number, v1 = 0, v2 = 0) => this.engine.dispatch(cmd, ch, v1, v2, key);
    const setIns = (ch: number, ins: number) => this.engine.setInstrument(ch, ins, key);
    const setVol = (ch: number, vol: number) => this.engine.setVolume(ch, vol, key);

    // Platform-specific setup
    switch (pt) {
      case P.GB:
        this.setupDefaultGBInstrument(key);
        break;

      // === FM chips need a playable default instrument ===
      // Without explicit FM operator data, the WASM default instrument has AR=0
      // (no attack envelope) → silence. Upload a basic electric piano patch.
      case P.GENESIS:
      case P.GENESIS_EXT:
      case P.YM2203:
      case P.YM2203_EXT:
      case P.YM2608:
      case P.YM2608_EXT:
      case P.YM2610:
      case P.YM2610_EXT:
      case P.YM2610B:
      case P.YM2610B_EXT:
        this.setupDefaultFMInstrument(DIV_INS_FM, key);
        break;
      case P.ARCADE:
        this.setupDefaultFMInstrument(DIV_INS_OPM, key);
        break;
      case P.OPL:
      case P.OPL2:
      case P.OPL3:
      case P.OPL2_DRUMS:
      case P.OPL3_DRUMS:
      case P.Y8950:
      case P.Y8950_DRUMS:
      case P.OPL4:
      case P.OPL4_DRUMS:
        this.setupDefaultFMInstrument(DIV_INS_OPL, key);
        break;
      case P.OPLL:
      case P.OPLL_DRUMS:
      case P.VRC7:
        this.setupDefaultOPLLInstrument(key);
        break;
      case P.OPZ:
        this.setupDefaultFMInstrument(DIV_INS_OPZ, key);
        break;
      case P.ESFM:
        this.setupDefaultFMInstrument(DIV_INS_ESFM, key);
        break;

      // === C64 SID needs waveform in instrument ===
      case P.C64_6581:
      case P.C64_8580:
        this.setupDefaultC64Instrument(key);
        break;

      // === AY needs mixer register (reg 7) set to enable tone output ===
      // Without STD_NOISE_MODE, psgMode=0 → reg 7 = 0xFF → all outputs disabled
      case P.AY:
      case P.AY8930:
        for (let ch = 0; ch < numCh; ch++) {
          // STD_NOISE_MODE with value 0 → psgMode=(0+1)&3=1 (tone on, noise off)
          disp(DivCmd.STD_NOISE_MODE, ch, 0, 0);
        }
        break;

      // === SAA1099 needs psgMode set for tone enable ===
      // Register 0x14 (tone enable) uses bit 0 of psgMode per channel
      case P.SAA1099:
        for (let ch = 0; ch < numCh; ch++) {
          // STD_NOISE_MODE with value 1 → psgMode=(1&1)|((1&16)>>3)=1 (tone on)
          disp(DivCmd.STD_NOISE_MODE, ch, 1, 0);
        }
        break;

      // === Wavetable chips ===
      // Skip test wavetable when module data was already uploaded above
      case P.PCE:
        if (!hasModuleWaves) this.setupDefaultWavetable(32, 31);
        for (let ch = 0; ch < numCh; ch++) disp(DivCmd.WAVE, ch, 0, 0);
        break;
      case P.SCC:
      case P.SCC_PLUS:
        if (!hasModuleWaves) this.setupDefaultWavetable(32, 255);
        for (let ch = 0; ch < numCh; ch++) disp(DivCmd.WAVE, ch, 0, 0);
        break;
      case P.VBOY:
        if (!hasModuleWaves) this.setupDefaultWavetable(32, 63);
        for (let ch = 0; ch < numCh; ch++) disp(DivCmd.WAVE, ch, 0, 0);
        break;
      case P.NAMCO:
      case P.NAMCO_15XX:
      case P.NAMCO_CUS30:
      case P.BUBSYS_WSG:
        if (!hasModuleWaves) this.setupDefaultWavetable(32, 15);
        for (let ch = 0; ch < numCh; ch++) disp(DivCmd.WAVE, ch, 0, 0);
        break;
      case P.SWAN:
        if (!hasModuleWaves) this.setupDefaultWavetable(32, 15);
        for (let ch = 0; ch < numCh; ch++) disp(DivCmd.WAVE, ch, 0, 0);
        break;
      case P.FDS:
        if (!hasModuleWaves) this.setupDefaultWavetable(64, 63);
        disp(DivCmd.WAVE, 0, 0, 0);
        break;
      case P.N163:
        if (!hasModuleWaves) this.setupDefaultWavetable(32, 15);
        for (let ch = 0; ch < numCh; ch++) disp(DivCmd.WAVE, ch, 0, 0);
        break;
      case P.X1_010:
      case P.SOUND_UNIT:
        if (!hasModuleWaves) this.setupDefaultWavetable(32, 255);
        for (let ch = 0; ch < numCh; ch++) disp(DivCmd.WAVE, ch, 0, 0);
        break;

      // === Sample-based chips (signed 8-bit PCM) ===
      // Skip test samples when module data was already uploaded above
      case P.AMIGA:
      case P.SEGAPCM:
      case P.SEGAPCM_COMPAT:
      case P.K007232:
      case P.K053260:
      case P.GBA_DMA:
      case P.GBA_MINMOD:
      case P.NDS:
      case P.YMZ280B:
      case P.QSOUND:
      case P.MULTIPCM:
        if (!hasModuleSamples) { this.loadTestSample8bit(); this.uploadSampleInstrument(); this.engine.renderSamples(key); }
        for (let ch = 0; ch < numCh; ch++) { setIns(ch, 0); setVol(ch, maxVolumeOfChannel(pt, ch)); }
        break;
      // === RF5C68 and GA20: standard signed 8-bit (WASM renderSamples converts) ===
      case P.RF5C68:
      case P.GA20:
        if (!hasModuleSamples) { this.loadTestSample8bit(); this.uploadSampleInstrument(); this.engine.renderSamples(key); }
        for (let ch = 0; ch < numCh; ch++) { setIns(ch, 0); setVol(ch, maxVolumeOfChannel(pt, ch)); }
        break;
      // === VOX ADPCM chips ===
      case P.MSM6258:
      case P.MSM6295:
        if (!hasModuleSamples) { this.loadTestSampleVOX(); this.uploadSampleInstrument(); this.engine.renderSamples(key); }
        for (let ch = 0; ch < numCh; ch++) { setIns(ch, 0); setVol(ch, maxVolumeOfChannel(pt, ch)); }
        break;
      case P.ES5506:
      case P.C140:
      case P.C219:
      case P.PCM_DAC:
        if (!hasModuleSamples) { this.loadTestSample16bit(); this.uploadSampleInstrument(); this.engine.renderSamples(key); }
        for (let ch = 0; ch < numCh; ch++) { setIns(ch, 0); setVol(ch, maxVolumeOfChannel(pt, ch)); }
        break;
      case P.SNES:
        if (!hasModuleSamples) { this.loadTestSampleBRR(); this.uploadSampleInstrument(); this.engine.renderSamples(key); }
        for (let ch = 0; ch < numCh; ch++) { setIns(ch, 0); setVol(ch, maxVolumeOfChannel(pt, ch)); }
        break;

      // === Atari Lynx Mikey: needs non-zero FEEDBACK (duty) to oscillate ===
      // The Mikey LFSR audio engine uses FEEDBACK register to select XOR tap.
      // With duty=0 → feedback=0 → mTapSelector=0 → shift register fills with 1s →
      // constant DC output → silence. Uploading a DIV_INS_MIKEY instrument with a
      // duty macro of 1 causes the FEEDBACK register to be written on the first tick,
      // giving mTapSelector=1 → alternating ±output → audible square wave.
      case P.LYNX:
        this.setupDefaultLynxInstrument(key);
        break;

      // === Commander X16 VERA PSG: needs waveform set (default is 0 after reset) ===
      // VERA PSG has 4 waveforms: 0=pulse, 1=sawtooth, 2=triangle, 3=noise
      // Without an explicit WAVE command, the waveform register is 0 (pulse) which
      // should work, but we need to ensure the duty cycle is also set.
      // VERA dispatch uses STD_NOISE_MODE for panning/enable and WAVE for waveform.
      case P.VERA:
        for (let ch = 0; ch < Math.min(numCh, 16); ch++) {
          disp(DivCmd.WAVE, ch, 0, 0); // Pulse waveform
        }
        break;
    }

    // For non-sample chips, set instrument and volume normally
    const sampleBasedChips: number[] = [
      P.AMIGA, P.SEGAPCM, P.SEGAPCM_COMPAT, P.RF5C68, P.K007232, P.K053260,
      P.GA20, P.GBA_DMA, P.GBA_MINMOD, P.NDS, P.MSM6295, P.YMZ280B,
      P.QSOUND, P.MULTIPCM, P.MSM6258, P.ES5506, P.C140, P.C219, P.PCM_DAC, P.SNES
    ];
    if (!sampleBasedChips.includes(pt)) {
      for (let ch = 0; ch < numCh; ch++) { setIns(ch, 0); setVol(ch, maxVolumeOfChannel(pt, ch)); }
    }
  }

  private setupDefaultGBInstrument(key: number): void {
    const pt = this.platformType;
    const data = new Uint8Array([
      15, 0, 2, 0, 0, 1, 0, 0, // envVol, envDir, envLen, soundLen, softEnv, alwaysInit, doubleWave, hwSeqLen
    ]);
    this.engine.setGBInstrument(0, data, pt);

    for (let ch = 0; ch < 4; ch++) {
      this.engine.setInstrument(ch, 0, key);
      this.engine.setVolume(ch, 15, key);
    }

    // Default wavetable for channel 2 (WAV) — skip if module wavetables were already uploaded
    if (!this.engine.getModuleWavetables()) {
      const waveLen = 32;
      const waveMax = 15;
      const waveData = new Uint8Array(8 + waveLen * 4);
      const view = new DataView(waveData.buffer);
      view.setInt32(0, waveLen, true);
      view.setInt32(4, waveMax, true);
      for (let i = 0; i < waveLen; i++) {
        const val = i < waveLen / 2
          ? Math.round((i / (waveLen / 2)) * waveMax)
          : Math.round(((waveLen - i) / (waveLen / 2)) * waveMax);
        view.setInt32(8 + i * 4, val, true);
      }
      this.engine.setWavetable(0, waveData, pt);
    }
  }

  /**
   * Set up a default C64 SID instrument with pulse waveform.
   * C64 SID requires waveform bits set in the instrument — without them,
   * the voice control register has no waveform and produces silence.
   */
  private setupDefaultC64Instrument(key: number): void {
    const pt = this.platformType;
    const numCh = this.engine.getChannelCount(key) || 3;

    // Build a minimal C64 instrument: pulse wave, fast ADSR, 50% duty
    const config: FurnaceConfig = {
      chipType: 3, // DIV_INS_C64
      algorithm: 0, feedback: 0, fms: 0, ams: 0, fms2: 0, ams2: 0,
      ops: 0, opllPreset: 0, fixedDrums: false,
      operators: [],
      macros: [
        // Volume macro: full volume (15)
        { code: 0, type: 0, data: [15], loop: -1, release: -1, mode: 0 },
      ],
      opMacros: [],
      wavetables: [],
      c64: {
        triOn: false,
        sawOn: false,
        pulseOn: true,   // Pulse waveform — required for sound!
        noiseOn: false,
        a: 0,  // Instant attack
        d: 0,  // No decay
        s: 15, // Max sustain
        r: 1,  // Short release
        duty: 2048, // 50% duty cycle
        ringMod: false,
        oscSync: false,
      },
    };

    const binaryData = encodeFurnaceInstrument(config, 'Default C64');
    this.engine.uploadFurnaceInstrument(0, binaryData, pt);

    for (let ch = 0; ch < numCh; ch++) {
      this.engine.setInstrument(ch, 0, key);
      this.engine.setVolume(ch, 15, key);
    }
  }

  /**
   * Inject chip-required defaults into a user-supplied config before encoding.
   * Some chips need specific macros or instrument fields to produce any sound:
   * - Lynx: duty macro (code=2) with value [1] for LFSR feedback
   * - VERA: wave macro (code=3) with value [0] for pulse waveform
   * - C64: c64 block with waveform, ADSR, and duty settings
   */
  private injectChipRequiredMacros(config: FurnaceConfig): FurnaceConfig {
    const P = FurnaceDispatchPlatform;
    const pt = this.platformType;
    const macros = [...(config.macros || [])];
    let modified = false;
    let result = config;

    if (config.divInsType === DIV_INS_AY && PLATFORM_TO_CHIPTYPE[pt] !== undefined) {
      // A Neo Geo SSG voice is silent without a volume macro and a tone bit.
      const ssg = withSsgDefaultMacros(macros);
      if (ssg.added) { macros.splice(0, macros.length, ...(ssg.macros as typeof macros)); modified = true; }
    } else if (pt === P.LYNX) {
      // Lynx needs duty macro to set LFSR feedback register
      if (!macros.some(m => (m.code ?? m.type) === 2)) {
        macros.push({ code: 2, type: 0, data: [1], loop: -1, release: -1, mode: 0 });
        modified = true;
      }
    } else if (pt === P.VERA) {
      // VERA PSG needs wave macro for waveform selection
      if (!macros.some(m => (m.code ?? m.type) === 3)) {
        macros.push({ code: 3, type: 0, data: [0], loop: -1, release: -1, mode: 0 });
        modified = true;
      }
    } else if (pt === P.C64_6581 || pt === P.C64_8580) {
      // C64 SID needs c64 block with waveform bits set — without them, the voice
      // control register has waveform=0 and produces silence.
      if (!config.c64) {
        result = { ...config, c64: {
          triOn: false, sawOn: false, pulseOn: true, noiseOn: false,
          a: 0, d: 0, s: 15, r: 1, duty: 2048,
          ringMod: false, oscSync: false,
        }};
        modified = true;
      }
    }

    return modified ? { ...result, macros } : result;
  }

  /**
   * Set up a default Atari Lynx Mikey instrument with duty=1.
   *
   * The Mikey LFSR generates audio via an LFSR shift register. The FEEDBACK register
   * (set by DivInstrumentMikey::duty) controls which bit is XOR'd back as input.
   * With duty=0 (the default): feedback=0 → mTapSelector=0 → xorGate always 0 →
   * shift register fills with 1s → constant positive DC → silence.
   * With duty=1: feedback=1 → mTapSelector=1 → alternating parity → ±output → square wave.
   *
   * The FEEDBACK register is only written when std.duty.had=true (macro change).
   * We upload a DIV_INS_MIKEY instrument with a one-shot duty macro (value=1) so
   * FEEDBACK is written on the first tick after note-on, enabling LFSR oscillation.
   */
  private setupDefaultLynxInstrument(key: number): void {
    const pt = this.platformType;
    const numCh = this.engine.getChannelCount(key) || 4;

    const config: FurnaceConfig = {
      chipType: FurnaceChipType.LYNX, // 25 — falls through to type=25 in binary; getIns() ignores type
      algorithm: 0, feedback: 0, fms: 0, ams: 0, fms2: 0, ams2: 0,
      ops: 0, opllPreset: 0, fixedDrums: false,
      operators: [],
      macros: [
        // code=2 → dutyMacro slot → MikeyDuty(1).feedback=1 → mTapSelector=1 → LFSR oscillates
        { code: 2, type: 0, data: [1], loop: -1, release: -1, mode: 0 },
      ],
      opMacros: [],
      wavetables: [],
    };

    const binaryData = encodeFurnaceInstrument(config, 'Default Lynx');
    this.engine.uploadFurnaceInstrument(0, binaryData, pt);

    for (let ch = 0; ch < numCh; ch++) {
      this.engine.setInstrument(ch, 0, key);
      this.engine.setVolume(ch, maxVolumeOfChannel(pt, ch), key);
    }
  }

  /**
   * Set up a default FM instrument (OPN2/OPM/OPL/OPZ/ESFM).
   * Without this, the WASM default has AR=0 → envelope never opens → silence.
   */
  private setupDefaultFMInstrument(insType: number, key: number): void {
    const pt = this.platformType;
    const numCh = this.engine.getChannelCount(key) || 6;

    // Basic electric piano: algorithm 4 (parallel carriers), moderate feedback
    const config: FurnaceConfig = {
      chipType: insType === DIV_INS_OPM ? 1 : insType === DIV_INS_OPL ? 2 : insType === DIV_INS_OPZ ? 22 : insType === DIV_INS_ESFM ? 49 : 0,
      algorithm: insType === DIV_INS_OPL ? 0 : 4,
      feedback: 4,
      fms: 0, ams: 0, fms2: 0, ams2: 0,
      ops: insType === DIV_INS_OPL ? 2 : 4,
      opllPreset: 0, fixedDrums: false,
      operators: insType === DIV_INS_OPL ? [
        // 2-op OPL: modulator + carrier
        { enabled: true, mult: 2, tl: 30, ar: 15, dr: 4, d2r: 0, sl: 4, rr: 8, dt: 0, am: false },
        { enabled: true, mult: 1, tl: 0, ar: 15, dr: 6, d2r: 0, sl: 2, rr: 8, dt: 0, am: false },
      ] : [
        // 4-op FM: two modulators + two carriers
        { enabled: true, mult: 2, tl: 40, ar: 31, dr: 8, d2r: 2, sl: 4, rr: 6, dt: FM_DETUNE_NONE, am: false },
        { enabled: true, mult: 1, tl: 50, ar: 28, dr: 6, d2r: 2, sl: 4, rr: 6, dt: FM_DETUNE_NONE, am: false },
        { enabled: true, mult: 1, tl: 0, ar: 31, dr: 10, d2r: 4, sl: 2, rr: 6, dt: FM_DETUNE_NONE, am: false },
        { enabled: true, mult: 1, tl: 0, ar: 31, dr: 8, d2r: 3, sl: 3, rr: 5, dt: FM_DETUNE_NONE, am: false },
      ],
      macros: [],
      opMacros: Array.from({ length: insType === DIV_INS_OPL ? 2 : 4 }, () => ({})),
      wavetables: [],
    };

    const binaryData = encodeFurnaceInstrument(config, 'Default FM');
    this.engine.uploadFurnaceInstrument(0, binaryData, pt);

    for (let ch = 0; ch < numCh; ch++) {
      this.engine.setInstrument(ch, 0, key);
      this.engine.setVolume(ch, maxVolumeOfChannel(pt, ch), key);
    }
  }

  /**
   * Set up a default OPLL/VRC7 instrument using built-in preset 1 (violin).
   * OPLL is 2-op and has 15 built-in ROM patches. Using a preset is more
   * reliable than custom patch data which requires specific register format.
   */
  private setupDefaultOPLLInstrument(key: number): void {
    const pt = this.platformType;
    const numCh = this.engine.getChannelCount(key) || 9;

    const config: FurnaceConfig = {
      chipType: 11, // OPLL
      algorithm: 0, feedback: 0, fms: 0, ams: 0, fms2: 0, ams2: 0,
      ops: 2, opllPreset: 1, fixedDrums: false, // Preset 1 = violin
      operators: [
        // Modulator
        { enabled: true, mult: 1, tl: 20, ar: 15, dr: 5, d2r: 0, sl: 2, rr: 7, dt: 0, am: false },
        // Carrier
        { enabled: true, mult: 1, tl: 0, ar: 15, dr: 7, d2r: 0, sl: 3, rr: 7, dt: 0, am: false },
      ],
      macros: [],
      opMacros: [{}, {}],
      wavetables: [],
    };

    const binaryData = encodeFurnaceInstrument(config, 'Default OPLL');
    this.engine.uploadFurnaceInstrument(0, binaryData, pt);

    for (let ch = 0; ch < numCh; ch++) {
      this.engine.setInstrument(ch, 0, key);
      this.engine.setVolume(ch, maxVolumeOfChannel(pt, ch), key);
    }
  }

  /**
   * Set up a default wavetable (sawtooth) for wavetable-based chips.
   * @param waveLen - Number of samples (typically 32 or 64)
   * @param waveMax - Maximum value (depends on chip bit depth)
   */
  private setupDefaultWavetable(waveLen: number, waveMax: number): void {
    const waveData = new Uint8Array(8 + waveLen * 4);
    const view = new DataView(waveData.buffer);
    view.setInt32(0, waveLen, true);
    view.setInt32(4, waveMax, true);
    // Sawtooth wave: ramps from 0 to waveMax
    for (let i = 0; i < waveLen; i++) {
      const val = Math.round((i / (waveLen - 1)) * waveMax);
      view.setInt32(8 + i * 4, val, true);
    }
    this.engine.setWavetable(0, waveData, this.platformType);
  }

  /**
   * Build a sample binary header (32 bytes) for the WASM dispatch engine.
   */
  private buildSampleHeader(
    sampleCount: number,
    depth: number,
    centerRate: number = 8363,
    loopStart: number = 0,
    loopEnd?: number,
    loop: boolean = true
  ): DataView {
    const header = new DataView(new ArrayBuffer(32));
    header.setUint32(0, sampleCount, true);   // samples
    header.setInt32(4, loopStart, true);       // loopStart
    header.setInt32(8, loopEnd ?? sampleCount, true); // loopEnd
    header.setUint8(12, depth);                // depth
    header.setUint8(13, loop ? 0 : 0);        // loopMode: forward
    header.setUint8(14, 0);                    // brrEmphasis
    header.setUint8(15, 0);                    // dither
    header.setUint32(16, centerRate, true);    // centerRate
    header.setUint8(22, loop ? 1 : 0);        // loop flag
    return header;
  }

  /**
   * Upload a sample-pointing Amiga instrument to slot 0.
   * This ensures the chip's dispatch uses `amiga.useSample=true` when playing notes.
   * Without this, the default FM/PSG instrument (uploaded by the user config or
   * setupDefaultInstrument) doesn't reference any sample → silence on sample chips.
   *
   * Binary format: [type(1), initSample(2), flags(1), waveLen(1)]
   */
  private uploadSampleInstrument(): void {
    const data = new Uint8Array(5);
    data[0] = 4; // DIV_INS_AMIGA
    data[1] = 0; data[2] = 0; // initSample = 0 (little-endian short)
    data[3] = 0x02; // flags: bit1 = useSample
    data[4] = 0;    // waveLen = 0
    this.engine.setAmigaInstrument(0, data, this.platformType);
  }

  /**
   * Generate a test 8-bit signed PCM square wave sample and upload it.
   * Used for Amiga, SEGAPCM, RF5C68, QSound, and other 8-bit sample chips.
   */
  private loadTestSample8bit(): void {
    const sampleLen = 32;
    const headerSize = 32;
    const data = new Uint8Array(headerSize + sampleLen);
    const header = this.buildSampleHeader(sampleLen, 8, 8363);
    // Copy header
    new Uint8Array(data.buffer, 0, headerSize).set(new Uint8Array(header.buffer));
    // Square wave: first half positive, second half negative
    for (let i = 0; i < sampleLen; i++) {
      data[headerSize + i] = i < sampleLen / 2 ? 0x7F : 0x80; // 127, -128 signed
    }
    this.engine.setSample(0, data, this.platformType);
  }

  /**
   * Generate a test 16-bit signed PCM square wave sample and upload it.
   * Used for ES5506, C140, C219, MultiPCM, and other 16-bit sample chips.
   */
  private loadTestSample16bit(): void {
    const sampleLen = 32;
    const headerSize = 32;
    const dataBytes = sampleLen * 2;
    const data = new Uint8Array(headerSize + dataBytes);
    const header = this.buildSampleHeader(sampleLen, 16, 8363);
    new Uint8Array(data.buffer, 0, headerSize).set(new Uint8Array(header.buffer));
    // Square wave in 16-bit
    const view = new DataView(data.buffer);
    for (let i = 0; i < sampleLen; i++) {
      const val = i < sampleLen / 2 ? 32767 : -32768;
      view.setInt16(headerSize + i * 2, val, true);
    }
    this.engine.setSample(0, data, this.platformType);
  }

  /**
   * Generate a test BRR (Bit Rate Reduction) sample for SNES.
   * BRR format: 9 bytes per 16 samples (1 header + 8 data bytes).
   * Simple square wave encoded in BRR format.
   */
  private loadTestSampleBRR(): void {
    const sampleLen = 32; // 32 samples = 2 BRR blocks
    const brrBlockSize = 9; // 9 bytes per 16 samples
    const numBlocks = Math.ceil(sampleLen / 16);
    const brrSize = numBlocks * brrBlockSize;
    const headerSize = 32;
    const data = new Uint8Array(headerSize + brrSize);
    const header = this.buildSampleHeader(sampleLen, 9 /* DIV_SAMPLE_DEPTH_BRR */, 8363);
    new Uint8Array(data.buffer, 0, headerSize).set(new Uint8Array(header.buffer));
    // BRR encoding: header byte sets range/filter/loop/end flags
    // Use range=10 to avoid clipping (range=12 at ±7/8 = near full-scale 16-bit)
    for (let b = 0; b < numBlocks; b++) {
      const offset = headerSize + b * brrBlockSize;
      // Header: range=10 (bits 4-7), filter=0 (bits 2-3), loop=1 (bit 1), end=last block (bit 0)
      const isLast = b === numBlocks - 1;
      data[offset] = (10 << 4) | (0 << 2) | (1 << 1) | (isLast ? 1 : 0);
      // 8 data bytes, each has two 4-bit nibbles (high=sample N, low=sample N+1)
      // For a square wave: first 8 samples positive (+7), next 8 negative (-8)
      for (let i = 0; i < 8; i++) {
        const sampleIdx = b * 16 + i * 2;
        const hi = sampleIdx < 16 ? 0x07 : 0x08; // +7 or -8 (4-bit signed)
        const lo = (sampleIdx + 1) < 16 ? 0x07 : 0x08;
        data[offset + 1 + i] = ((hi & 0x0F) << 4) | (lo & 0x0F);
      }
    }
    this.engine.setSample(0, data, this.platformType);
  }

  /**
   * Generate a test VOX ADPCM sample for MSM6258.
   * VOX format: 4 bits per sample (2 samples per byte).
   */
  private loadTestSampleVOX(): void {
    const sampleLen = 32; // 32 samples
    const bytesNeeded = (sampleLen + 1) / 2; // 16 bytes (2 samples per byte)
    const headerSize = 32;
    const data = new Uint8Array(headerSize + bytesNeeded);
    const header = this.buildSampleHeader(sampleLen, SampleDepth.DEPTH_VOX, 8363);
    new Uint8Array(data.buffer, 0, headerSize).set(new Uint8Array(header.buffer));

    // VOX ADPCM: Each byte contains 2 nibbles (high nibble = sample N, low nibble = sample N+1)
    // Simple square wave: first 16 samples high (0xF), next 16 samples low (0x0)
    for (let i = 0; i < bytesNeeded; i++) {
      const sampleIdx = i * 2;
      const hi = sampleIdx < sampleLen / 2 ? 0xF : 0x0;
      const lo = (sampleIdx + 1) < sampleLen / 2 ? 0xF : 0x0;
      data[headerSize + i] = (hi << 4) | lo;
    }
    this.engine.setSample(0, data, this.platformType);
  }

  /**
   * Get channel names for the current platform.
   */
  getChannelNames(): string[] {
    const known = PLATFORM_CHANNELS[this.platformType];
    if (known) return known;
    // Generate fallback channel names from engine channel count
    const numCh = this.engine.getChannelCount(this.platformType) || 1;
    return Array.from({ length: numCh }, (_, i) => `CH${i + 1}`);
  }

  /**
   * Get the number of channels.
   */
  getNumChannels(): number {
    return this.engine.getChannelCount(this.platformType);
  }

  /**
   * Subscribe to oscilloscope data updates.
   */
  onOscData(callback: OscDataCallback): () => void {
    return this.engine.onOscData(callback);
  }

  /**
   * Get latest oscilloscope data.
   */
  getOscData(): (Int16Array | null)[] {
    return this.engine.getOscData();
  }

  triggerAttack(note: string | number, _time?: number, velocity: number = 1): void {
    if (this._disposed) return;
    if (!this._isReady) {
      // DO NOT DROP THE NOTE. A synth is built lazily, the moment the song
      // first reaches its instrument, and `initialize()` is async — so the
      // note that CAUSED the synth to exist used to arrive a moment too early
      // and was thrown away with a warning. Measured 2026-09-24: one lost note
      // per instrument on the ramp-in of every Furnace and DefleMask song,
      // roughly 200 ms apart, with `ready` resolving in the same millisecond
      // the note was refused.
      //
      // Held instead, and fired when the chip is ready. The original `_time`
      // is kept so the note lands where the scheduler meant it to; a note
      // whose moment has already passed is played immediately rather than
      // silently or late-and-wrong.
      void this._isReadyPromise.then(() => {
        if (this._disposed || !this._isReady) return;
        this.triggerAttack(note, _time, velocity);
      });
      return;
    }

    // A song start destroys every chip the song does not use (startWithCoordinator),
    // a keyboard synth's own chip included. Bring it back; the note waits for it above.
    if (!this.engine.playsPlatform(this.chipKey)) {
      this.restoreChip();
      this.triggerAttack(note, _time, velocity);
      return;
    }

    const midiNote = typeof note === 'string'
      ? noteToMidi(note)
      : (note > 127
        ? Math.round(12 * Math.log2(note / 440) + 69)
        : note);

    // Chosen again here: another instrument may have taken the channel while this note waited for its chip.
    if (this.live) this.currentChannel = liveChannelFor(this.live.chip, this.live.channels, this);
    const chan = this.currentChannel;

    const pt = this.platformType;
    // Set the instrument for this channel BEFORE playing the note.
    // Use force=true so insChanged is always set — the instrument data
    // in slot 0 may have been replaced by a preset load, and without
    // forcing, the dispatch skips copying params when the index matches.
    if ((window as any).FURNACE_DEBUG) console.log(`[FurnaceDispatchSynth] triggerAttack: note=${midiNote} chan=${chan} inst=${this.furnaceInstrumentIndex} platform=${pt} time=${_time?.toFixed(4)}`);
    // Furnace keeps a PSG channel's tone/noise mode until a wave macro changes it (ay.cpp), and a
    // chip's keyboard synths share its channels: after a noise instrument, a tone instrument with no wave
    // macro played noise. Reset to tone first; an instrument's own wave macro still sets it on the next tick.
    const toneMode = this.psgToneModeValue(pt, chan);
    if (toneMode !== undefined) this.engine.dispatch(DivCmd.STD_NOISE_MODE, chan, toneMode, 0, this.chipKey, _time);
    this.engine.setInstrument(chan, this.furnaceInstrumentIndex, this.chipKey, true, _time);

    // Set volume based on velocity
    // The Game Boy takes the volume command as the start level of its hardware envelope, in place of the instrument's own.
    const vol = this.gbEnvelopeStart !== undefined && chan !== GB_WAVE_CHANNEL
      ? Math.round(velocity * this.gbEnvelopeStart)
      : volumeOfLevel(chipKeyPlatform(this.chipKey), chan, velocity);
    this.engine.setVolume(chan, vol, this.chipKey, _time);

    this.engine.noteOn(chan, dispatchNoteOfMidi(midiNote), this.chipKey, _time);

    // Track active note. The NOTE_ON replaced whatever the channel played, so drop that note's entry: a later
    // release of the old note must not send a NOTE_OFF that cuts this one.
    for (const [n, c] of this.activeNotes) if (c.chan === chan && c.key === this.chipKey) this.activeNotes.delete(n);
    this.activeNotes.set(midiNote, { chan, key: this.chipKey, liveChip: this.live?.chip });
    if (this.live) holdLive(this.live.chip, chan, this);
  }

  /** STD_NOISE_MODE value that selects tone-only on a PSG channel, or undefined when the channel has no PSG mode. */
  private psgToneModeValue(pt: number, chan: number): number | undefined {
    // Both cores store value + 1, bit 0 = tone, bit 1 = noise (ay.cpp, ay8930.cpp): 0 is tone, 1 is noise.
    if (pt === FurnaceDispatchPlatform.AY || pt === FurnaceDispatchPlatform.AY8930) return 0;
    const ct = this.previewChipType;
    if (ct !== undefined && isOpnbChipType(ct) && opnbVoiceKindOfChannel(ct, chan).id === 'ssg') return 0;
    return undefined;
  }

  triggerAttackRelease(
    note: string | number,
    duration: number,
    time?: number,
    velocity: number = 1,
  ): void {
    this.triggerAttack(note, time, velocity);
    // The worklet applies the timed note-off at its exact sample position.
    const ctx = this.engine.getNativeCtx();
    if (ctx) {
      this.triggerRelease(note, (time ?? ctx.currentTime) + duration);
    }
  }

  triggerRelease(note?: string | number, time?: number): void {
    if (this._disposed) return;
    if (!this._isReady) {
      // triggerAttack holds an early note until the chip is ready; its release waits behind it, or the note hangs.
      void this._isReadyPromise.then(() => { if (this._isReady) this.triggerRelease(note, time); });
      return;
    }

    if (note !== undefined) {
      // Release a specific note
      const midiNote = typeof note === 'string'
        ? noteToMidi(note)
        : (note > 127
          ? Math.round(12 * Math.log2(note / 440) + 69)
          : note);

      const held = this.activeNotes.get(midiNote);
      if (held !== undefined) {
        this.letGo(held, time);
        this.activeNotes.delete(midiNote);
      }
    } else {
      // Release all active notes
      for (const [, held] of this.activeNotes) {
        this.letGo(held, time);
      }
      this.activeNotes.clear();
    }
  }

  /** End one held note, unless another instrument's live note has taken its channel since. */
  private letGo(held: { chan: number; key: number; liveChip?: number }, time?: number): void {
    if (held.liveChip !== undefined) {
      const holder = liveHolder(held.liveChip, held.chan);
      if (holder && holder !== this) return;
      letLiveGo(held.liveChip, held.chan, this);
    }
    this.engine.noteOff(held.chan, held.key, time);
  }

  releaseAll(): void {
    // Release tracked notes
    this.triggerRelease();

    // SAFETY NET: Brute-force noteOff on ALL chip channels.
    // If activeNotes tracking is out of sync (e.g., notes triggered via
    // tracker replayer with channel routing), some notes may not be tracked.
    // Send noteOff to every channel to guarantee silence.
    if (this._isReady && !this._disposed) {
      const spans = this.engine.chipSpansOf(this.platformType);
      for (const { key, numChannels } of spans.length > 0 ? spans : [{ key: this.platformType, numChannels: 3 }]) {
        for (let ch = 0; ch < numChannels; ch++) this.engine.noteOff(ch, key);
      }
    }
  }

  /**
   * Mute this chip's channels for the song's channel mutes.
   *
   * The chip's audio goes to the synth bus, not through the channel strips, so
   * a channel-strip mute never reaches it; the replayer's skipped note-ons only
   * stop NEW notes. The chip's own per-channel mute silences a note that is
   * already sounding and keeps its state, so unmuting brings it back.
   */
  applySongChannelMutes(songChannelMutes: readonly boolean[]): void {
    const spans = this.engine.chipSpansOf(this.platformType);
    if (spans.length > 1) {
      // Several chips of this type: each takes its own slice of the song's channels.
      for (const { key, offset, numChannels } of spans) {
        chipChannelMutes(songChannelMutes.slice(offset, offset + numChannels), numChannels)
          .forEach((muted, chan) => this.engine.mute(chan, muted, key));
      }
      return;
    }
    const mutes = chipChannelMutes(songChannelMutes, this.getNumChannels() || 3);
    mutes.forEach((muted, chan) => this.engine.mute(chan, muted, this.platformType));
  }

  /**
   * Set which channel to play notes on.
   */
  setChannel(chan: number): void {
    if ((window as any).FURNACE_DEBUG) console.log(`[FurnaceDispatchSynth] setChannel: ${chan} (platform ${this.platformType})`);
    this.currentChannel = chan;
  }

  /**
   * The chip key of every chip this synth plays on: each chip of its platform
   * (a song with two AY-3-8910 has two), or the platform itself before any runs.
   * Per-chip state (instrument set on a channel, default setup) goes to each.
   */
  private _userSampleUpload: { config: Record<string, unknown>; name: string } | null = null;
  private _offSamplesReplaced: (() => void) | null = null;

  /**
   * This instrument's uploaded blob names its user samples by module-list index. When the song's
   * samples replace the list (song load, session restore, sample edit) the upload runs again,
   * so the samples are back in the list and the blob names their new indices.
   */
  private placeAgainWhenSongSamplesChange(config: Record<string, unknown>, name: string): void {
    this._userSampleUpload = { config, name };
    this._offSamplesReplaced ??= this.engine.onModuleSamplesReplaced(() => {
      const upload = this._userSampleUpload;
      if (!upload || this._disposed) return;
      this._instrumentUploadPromise = this.uploadInstrumentFromConfig(upload.config, upload.name).catch(err => {
        console.error('[FurnaceDispatchSynth] User sample re-upload failed:', err);
      });
    });
  }

  private chipKeys(): number[] {
    const spans = this.engine.chipSpansOf(this.platformType);
    return spans.length > 0 ? spans.map((s) => s.key) : [this.platformType];
  }

  /**
   * Play the next notes for a tracker channel (or a live voice slot, 100 and up).
   * A song channel inside a chip of this type plays on that chip's own channel,
   * so a song with two AY-3-8910 sends channels 3-5 to the second AY; any other
   * channel maps onto the first chip as chipChannelFor does. A live note whose channel another
   * instrument holds takes a free channel of the same kind (liveVoices.ts). Returns the chip channel.
   */
  setSongChannel(channelIndex: number, furnace?: LiveChannelSource): number {
    // A module instrument plays on the chip that plays it in its song (a Neo Geo song's FM and SSG
    // instruments on its YM2610), not on a chip of its synth's own type: that chip's post-amp and the
    // song's mix of it (setMixVolumes) then set its level, so the keyboard sounds as the song does.
    const song = furnace?.previewPlatform;
    const pt = song !== undefined && this.engine.hasChip(song) ? song : this.platformType;
    const span = channelIndex < LIVE_VOICE_BASE_CHANNEL
      ? this.engine.chipSpansOf(pt).find((s) => channelIndex >= s.offset && channelIndex < s.offset + s.numChannels)
      : undefined;
    this.chipKey = span?.key ?? pt;
    const chan = span ? channelIndex - span.offset : chipChannelFor(channelIndex, this.engine.getChannelCount(pt) || 3, furnace);
    this.live = undefined;
    if (channelIndex >= LIVE_VOICE_BASE_CHANNEL) this.setLiveHome(chan);
    else this.setChannel(chan);
    return this.currentChannel;
  }

  /** Live notes start from this channel of the chip that sounds them (a stand-in chip has its own layout). */
  private setLiveHome(home: number): void {
    const chip = this.engine.chipSpansOf(chipKeyPlatform(this.chipKey))[0]?.key ?? this.chipKey;
    const platform = chipKeyPlatform(chip);
    this.live = { chip, channels: alikeChannels(platform, home, this.engine.getChannelCount(platform)) };
    this.setChannel(liveChannelFor(chip, this.live.channels, this));
  }

  /**
   * Send a raw dispatch command.
   */
  sendCommand(cmd: number, chan: number, val1: number = 0, val2: number = 0, time?: number): void {
    if (!this._isReady || this._disposed) return;
    this.engine.dispatch(cmd, chan, val1, val2, this.chipKey, time);
  }

  applyEffect(effect: number, param: number, chan?: number): void {
    if (!this._isReady || this._disposed) return;
    this.engine.applyEffect(chan ?? this.currentChannel, effect, param, this.chipKey);
  }

  /** Volume maximum of one chip channel (what a VOLUME command accepts). */
  chipVolumeMax(chan: number): number {
    return maxVolumeOfChannel(this.platformType, chan);
  }

  /** The volume command one chip channel gets for a 0-1 level (the scale triggerAttack uses). */
  chipVolumeOfLevel(chan: number, level: number): number {
    return volumeOfLevel(this.platformType, chan, level);
  }

  /**
   * A 0-1 volume level as a volume command on a chip channel, in the chip's own volume range
   * (the scale triggerAttack uses). Goes through the effect router, as the cell's set-volume effect does.
   */
  applyVolumeLevel(level: number, chan?: number): void {
    const target = chan ?? this.currentChannel;
    this.applyEffect(0x0C, this.chipVolumeOfLevel(target, level), chan);
  }

  applyPlatformEffect(effect: number, param: number, chan?: number): void {
    if (!this._isReady || this._disposed) return;
    this.engine.applyPlatformEffect(chan ?? this.currentChannel, effect, param, this.chipKey);
  }

  /**
   * Reset effect memory (call on song stop/restart).
   */
  resetEffectMemory(): void {
    this.engine.resetEffectMemory();
  }

  /**
   * Set a Game Boy instrument.
   */
  setGBInstrument(insIndex: number, insData: Uint8Array): void {
    this.engine.setGBInstrument(insIndex, insData, this.platformType);
  }

  setWavetable(waveIndex: number, waveData: Uint8Array): void {
    this.engine.setWavetable(waveIndex, waveData, this.platformType);
  }

  renderSamples(): void {
    this.engine.renderSamples(this.platformType);
  }

  /**
   * Set parameter by name (compatibility with other synths).
   */
  setParam(param: string, value: number): void {
    // Map param names to dispatch commands
    switch (param) {
      case 'volume':
        this.engine.setVolume(this.currentChannel, value, this.chipKey);
        break;
      case 'channel':
        this.currentChannel = value;
        break;
    }
  }

  set(param: string, value: number): void {
    const ch = this.currentChannel;
    const pt = this.chipKey;   // routing only: every use below is a dispatch target
    const chipType = PLATFORM_TO_CHIPTYPE[this.platformType] ?? 0;

    // FM operator params: fmOp0TL, fmOp1AR, fmOp2DR, etc.
    const opMatch = param.match(/^fmOp(\d+)(TL|AR|DR|SL|RR|DT|MULT)$/);
    if (opMatch) {
      const op = parseInt(opMatch[1]);
      const opParam = opMatch[2];
      const cmdMap: Record<string, number> = {
        'TL': DivCmd.FM_TL, 'AR': DivCmd.FM_AR, 'DR': DivCmd.FM_DR,
        'SL': DivCmd.FM_SL, 'RR': DivCmd.FM_RR, 'DT': DivCmd.FM_DT,
        'MULT': DivCmd.FM_MULT,
      };
      const cmd = cmdMap[opParam];
      if (cmd !== undefined) {
        // The chip masks a value above the field's range, so it wraps round to 0: the rule takes the range of this chip.
        const knob = fmOperatorKnob(chipType, op, opParam.toLowerCase() as FmKnobField);
        if (!knob) return; // this chip has no such setting
        this.engine.dispatch(cmd, ch, op, knob.command(value), pt);
      }
      return;
    }

    switch (param) {
      // ── Universal ──
      case 'volume':
        this.output.gain.setValueAtTime(value, this.output.context.currentTime);
        this.engine.dispatch(DivCmd.VOLUME, ch, Math.round(value * 127), 0, pt);
        break;
      case 'panning':
        this.engine.dispatch(DivCmd.PANNING, ch, Math.round((value * 2 - 1) * 127), 0, pt);
        break;

      // ── FM Global ──
      case 'fmFB':
        this.engine.dispatch(DivCmd.FM_FB, ch, Math.round(value * 7), 0, pt);
        break;
      case 'fmALG':
        this.engine.dispatch(DivCmd.FM_ALG, ch, Math.round(value * 7), 0, pt);
        break;

      // ── FM Operator shortcuts (op0 = carrier) ──
      case 'fmTL':
        this.engine.dispatch(DivCmd.FM_TL, ch, 0, Math.round((1 - value) * fmMaxTotalLevel(getChipParameterRanges(chipType), 1)), pt);
        break;

      // ── C64/SID ──
      case 'cutoff':
        this.engine.dispatch(DivCmd.C64_CUTOFF, ch, Math.round(value * 2047), 0, pt);
        break;
      case 'resonance':
        this.engine.dispatch(DivCmd.C64_RESONANCE, ch, Math.round(value * 15), 0, pt);
        break;
      case 'filterMode':
        // 0=off, 1=LP, 2=BP, 4=HP (bit flags)
        this.engine.dispatch(DivCmd.C64_FILTER_MODE, ch, Math.round(value * 7), 0, pt);
        break;
      case 'fineDuty':
        this.engine.dispatch(DivCmd.C64_FINE_DUTY, ch, Math.round(value * 4095), 0, pt);
        break;

      // ── PSG / Waveform ──
      case 'duty':
        // The pulse channels of these two take their duty from the noise mode command; WAVE does nothing there
        this.engine.dispatch(
          pt === FurnaceDispatchPlatform.NES || (pt === FurnaceDispatchPlatform.GB && ch !== 2) ? DivCmd.STD_NOISE_MODE : DivCmd.WAVE,
          ch, Math.round(value * 3), 0, pt);
        break;
      case 'noiseFreq':
        this.engine.dispatch(DivCmd.STD_NOISE_FREQ, ch, Math.round(value * 31), 0, pt);
        break;
      case 'noiseMode':
        this.engine.dispatch(DivCmd.STD_NOISE_MODE, ch, Math.round(value), 0, pt);
        break;

      // ── Game Boy ──
      case 'gbSweepTime':
        this.engine.dispatch(DivCmd.GB_SWEEP_TIME, ch, Math.round(value * 7), 0, pt);
        break;
      case 'gbSweepDir':
        this.engine.dispatch(DivCmd.GB_SWEEP_DIR, ch, value >= 0.5 ? 1 : 0, 0, pt);
        break;

      // ── AY/YM ──
      case 'ayNoiseMaskAnd':
        this.engine.dispatch(DivCmd.AY_NOISE_MASK_AND, ch, Math.round(value * 255), 0, pt);
        break;
      case 'ayNoiseMaskOr':
        this.engine.dispatch(DivCmd.AY_NOISE_MASK_OR, ch, Math.round(value * 255), 0, pt);
        break;
    }
  }

  get(param: string): number | undefined {
    switch (param) {
      case 'volume': return this.output.gain.value;
      default: return undefined;
    }
  }

  dispose(): void {
    this._disposed = true;
    this._offSamplesReplaced?.();
    this._offSamplesReplaced = null;
    for (const { chan, liveChip } of this.activeNotes.values()) if (liveChip !== undefined) letLiveGo(liveChip, chan, this);
    this.activeNotes.clear();

    // The _nativeGain is the engine's shared gain node — don't fully disconnect it
    // here as other synths may still be using it. Only remove the tap to this.output.
    if (this._nativeGain) {
      try { this._nativeGain.disconnect(this.output); } catch { /* already disconnected */ }
    }
    this._nativeGain = null;

    // Don't dispose the engine singleton — other synths may use it
    this.output.disconnect();
  }
}
