import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { getBuiltinWaveform, floatToUint8PCM } from './cmi-dsp-utils';
import { computedCmiWave } from './cmiComputedWaves';
import { CMI_LOOP_START_PARAM, CMI_WAVE_RAM_PARAM, CMI_WAVE_RAM_SELECT, cmiWaveFromText } from './cmiWaveMemory';

/**
 * CMI Parameter IDs — must match C++ enum in mame-wasm/cmi/CMISynth.cpp
 */
const CMIParam = {
  VOLUME: 0,
  FILTER_CUTOFF: 1,
  ENVELOPE_RATE: 2,
  WAVE_SELECT: 3,
  ATTACK_TIME: 4,
  RELEASE_TIME: 5,
  ENV_MODE: 6,
  FILTER_TRACK: 7,
} as const;

/** Controls the panel and the presets hold as 0-255, while the engine takes 0-1 (CMISynth.cpp setParameter clamps to 1). */
const UNIT_RANGE_PARAMS: ReadonlySet<number> = new Set([
  CMIParam.ENVELOPE_RATE, CMIParam.ATTACK_TIME, CMIParam.RELEASE_TIME, CMIParam.FILTER_TRACK,
]);

/**
 * CMISynth — Fairlight CMI IIx Channel Card (CMI01A) Emulation
 *
 * DSP extracted 1:1 from MAME's cmi01a.cpp with behavioral models of
 * the PIA6821 and PTM6840 peripherals for authentic hardware timing.
 *
 * Hardware architecture (per voice):
 * - 16KB wave RAM, 8-bit unsigned PCM (0x80 = center)
 * - Two cascaded SSM2045 2nd-order lowpass filters
 *   fc = 6410 * pow(1.02162, fval - 256) where fval = (octave << 5) + flt_latch
 * - Hardware envelope: 8-bit up/down counter with 6-bit divider chain
 * - PTM6840 timer drives envelope clock, PIA6821 mediates control signals
 *
 * Famous users: Peter Gabriel, Kate Bush, Herbie Hancock, Art of Noise
 */
export class CMISynth extends MAMEBaseSynth {
  readonly name = 'CMISynth';

  protected readonly chipName = 'CMI';
  protected readonly workletFile = 'CMI.worklet.js';
  protected readonly processorName = 'cmi-processor';
  protected override readonly bendScale = { rest: 0, perSemitone: 1 };

  /** Last polled voice status: [active, note, env, releasing] × 16 */
  private _voiceStatus: Int32Array = new Int32Array(64);
  private _voiceStatusCallbacks: Set<(status: Int32Array) => void> = new Set();
  private _voicePollTimer: ReturnType<typeof setInterval> | null = null;
  /** The wave saved with the instrument (drawn, from harmonics, or a loaded sample); it sounds while wave 8 is selected */
  private _storedWave: Uint8Array | null = null;
  private _storedLoopStart = 0;
  private _waveSelect = 1;

  constructor() {
    super();
    this.initSynth();
  }

  /** Subscribe to voice status updates. Returns unsubscribe function. */
  onVoiceStatus(cb: (status: Int32Array) => void): () => void {
    this._voiceStatusCallbacks.add(cb);
    // Start polling when first subscriber
    if (this._voiceStatusCallbacks.size === 1) this._startVoicePoll();
    return () => {
      this._voiceStatusCallbacks.delete(cb);
      if (this._voiceStatusCallbacks.size === 0) this._stopVoicePoll();
    };
  }

  get voiceStatus(): Int32Array { return this._voiceStatus; }

  private _startVoicePoll(): void {
    if (this._voicePollTimer) return;
    this._voicePollTimer = setInterval(() => {
      if (this.workletNode && this._isReady) {
        this.workletNode.port.postMessage({ type: 'getVoiceStatus' });
      }
    }, 50); // 20 fps
  }

  private _stopVoicePoll(): void {
    if (this._voicePollTimer) {
      clearInterval(this._voicePollTimer);
      this._voicePollTimer = null;
    }
  }

  protected override handleWorkletMessage(data: Record<string, unknown>): void {
    if (data.type === 'voiceStatus' && data.data instanceof ArrayBuffer) {
      this._voiceStatus = new Int32Array(data.data);
      for (const cb of this._voiceStatusCallbacks) cb(this._voiceStatus);
      return;
    }
    if (data.type === 'ready') {
      // Load default sawtooth waveform so the synth is playable immediately.
      // Before the queued parameters: a stored wave must not be overwritten by the sawtooth.
      this.loadSampleAll(floatToUint8PCM(getBuiltinWaveform(1)));
    }
    super.handleWorkletMessage(data);
    // After the queued parameters: selecting wave 8 leaves the sawtooth in wave RAM, the stored wave replaces it
    if (data.type === 'ready') this.loadStoredWave();
  }

  private loadStoredWave(): void {
    if (this._storedWave && this._waveSelect === CMI_WAVE_RAM_SELECT) this.loadSampleAll(this._storedWave, this._storedLoopStart);
  }

  /** The stored wave arrives as text, with the instrument (at creation) and on every edit of the panel. */
  setTextParam(key: string, value: string): void {
    if (key !== CMI_WAVE_RAM_PARAM) return;
    this._storedWave = cmiWaveFromText(value);
    this.loadStoredWave();
  }

  override applyStoredParameters(params: Record<string, unknown> | undefined): void {
    super.applyStoredParameters(params);
    const loop = params?.[CMI_LOOP_START_PARAM];
    if (typeof loop === 'number') this._storedLoopStart = loop;
    const wave = params?.[CMI_WAVE_RAM_PARAM];
    if (typeof wave === 'string') this.setTextParam(CMI_WAVE_RAM_PARAM, wave);
  }

  // ===========================================================================
  // MAMEBaseSynth Abstract Method Implementations
  // ===========================================================================

  protected writeKeyOn(note: number, velocity: number, time?: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({
      type: 'noteOn',
      time,
      note,
      velocity: Math.floor(velocity * 127),
    });
  }

  /** One key's level, so the other channels' notes keep theirs. */
  setKeyLevel(midi: number, level: number, time: number): void {
    this.writeKeyLevel(midi, level, time);
  }

  // ===========================================================================
  // CMI-Specific Methods
  // ===========================================================================

  /**
   * Load 8-bit unsigned PCM sample data into a specific voice's wave RAM.
   * @param voiceIndex Voice index (0-15, CMI01A has up to 16 polyphonic voices)
   * @param data 8-bit PCM sample data (unsigned, 0x80 = center)
   */
  loadVoiceSample(voiceIndex: number, data: Uint8Array): void {
    if (!this.workletNode || this._disposed) return;
    const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    this.workletNode.port.postMessage({
      type: 'loadSample',
      voice: Math.max(0, Math.min(15, voiceIndex)),
      data: buf,
    }, [buf]);
  }

  /**
   * Load 8-bit unsigned PCM sample into ALL voices' wave RAM.
   * @param loopStart The sample repeats from here to its end; the part before plays once
   */
  loadSampleAll(data: Uint8Array, loopStart = 0): void {
    if (!this.workletNode || this._disposed) return;
    const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    this.workletNode.port.postMessage({
      type: 'loadSample',
      voice: -1,
      data: buf,
      loopStart,
    }, [buf]);
  }

  writeRegister(offset: number, value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'writeRegister', offset, value });
  }

  // ===========================================================================
  // Parameter Interface
  // ===========================================================================

  private setParameterById(paramId: number, value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'setParameter', paramId, value });
  }

  setParam(param: string, value: number): void {
    // Kept before the engine is ready too: the stored wave is loaded by these when it is
    if (param === 'wave_select') this._waveSelect = Math.round(value);
    if (param === CMI_LOOP_START_PARAM) this._storedLoopStart = Math.max(0, Math.round(value));
    if (!this._isReady) {
      this._pendingCalls.push({ method: 'setParam', args: [param, value] });
      return;
    }
    const paramMap: Record<string, number> = {
      'volume': CMIParam.VOLUME,
      'filter_cutoff': CMIParam.FILTER_CUTOFF,
      'cutoff': CMIParam.FILTER_CUTOFF,
      'envelope_rate': CMIParam.ENVELOPE_RATE,
      'wave_select': CMIParam.WAVE_SELECT,
      'attack': CMIParam.ATTACK_TIME,
      'attack_time': CMIParam.ATTACK_TIME,
      'release': CMIParam.RELEASE_TIME,
      'release_time': CMIParam.RELEASE_TIME,
      'env_mode': CMIParam.ENV_MODE,
      'filter_track': CMIParam.FILTER_TRACK,
    };

    // Wave 9 and up fills the whole wave RAM. The number is all a preset or a saved instrument carries, and it
    // comes through here on every path. Wave 8 first: the engine then drops a one-cycle wave it had selected.
    const computed = param === 'wave_select' ? computedCmiWave(Math.round(value)) : null;
    if (computed) {
      this.setParameterById(CMIParam.WAVE_SELECT, 8);
      this.loadSampleAll(floatToUint8PCM(computed.data), computed.loopStart);
      return;
    }

    const paramId = paramMap[param];
    if (paramId !== undefined) {
      this.setParameterById(paramId, UNIT_RANGE_PARAMS.has(paramId) ? value / 255 : value);
    }
    if (param === 'wave_select' || param === CMI_LOOP_START_PARAM) this.loadStoredWave();
  }

  setMasterVolume(val: number): void {
    this.setParameterById(CMIParam.VOLUME, Math.round(val * 255));
  }

  override dispose(): void {
    this._stopVoicePoll();
    this._voiceStatusCallbacks.clear();
    super.dispose();
  }
}

export { CMIParam };

export default CMISynth;
