import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';

/**
 * SCSP Parameter IDs (matching C++ enum)
 */
const SCSPParam = {
  MASTER_VOLUME: 0
} as const;

/**
 * SCSP Synthesizer - Sega Saturn YMF292-F Sound Processor (WASM)
 *
 * Based on MAME's SCSP emulator by ElSemi and R. Belmont
 * Compiled to WebAssembly via Emscripten for 1:1 accuracy
 *
 * The SCSP (Saturn Custom Sound Processor) is used in:
 * - Sega Saturn (1994)
 * - Sega ST-V arcade board
 * - Various Sega Model 2/3 arcade games
 *
 * Features:
 * - 32 programmable slots (voices)
 * - PCM playback (8-bit or 16-bit) from RAM
 * - FM synthesis using wavetable as carrier
 * - ADSR envelope (Attack, Decay1, Decay2, Release)
 * - Pitch LFO and Amplitude LFO
 * - On-board DSP for effects
 *
 * Now extends MAMEBaseSynth for:
 * - Macro system (volume, arpeggio, duty, pitch, panning)
 * - Tracker effects (0x00-0x0F and Exy)
 * - Velocity scaling
 * - FM operator control
 * - Oscilloscope support
 */
export class SCSPSynth extends MAMEBaseSynth {
  readonly name = 'SCSPSynth';

  // MAMEBaseSynth chip configuration
  protected readonly chipName = 'SCSP';
  protected readonly workletFile = 'SCSP.worklet.js';
  protected readonly processorName = 'scsp-processor';
  protected override readonly bendScale = { rest: 0, perSemitone: 4096 };

  // SCSP-specific state
  private currentSlot: number = 0;

  constructor() {
    super();
    this.initSynth();
  }

  // ===========================================================================
  // MAMEBaseSynth Abstract Method Implementations
  // ===========================================================================

  /**
   * Write key-on to SCSP
   */
  protected writeKeyOn(note: number, velocity: number, time?: number): void {
    if (!this.workletNode || this._disposed) return;

    this.workletNode.port.postMessage({
      type: 'noteOn',
      time,
      note,
      velocity: Math.floor(velocity * 127),
      slot: this.currentSlot,
    });
  }

  /**
   * Write key-off to SCSP
   */
  protected writeKeyOff(time?: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({
      type: 'noteOff',
      time,
      note: this.currentNote,
      slot: this.currentSlot,
    });
  }

  // ===========================================================================
  // FM Operator Control (SCSP supports basic FM)
  // ===========================================================================

  // ===========================================================================
  // SCSP-Specific Methods
  // ===========================================================================

  /**
   * Select which slot/voice to control
   */
  setSlot(slot: number): void {
    this.currentSlot = Math.max(0, Math.min(31, slot));
  }

  /**
   * Load sample data into SCSP RAM
   * @param offset Offset in RAM (0-524287)
   * @param data Sample data (Uint8Array)
   */
  loadSample(offset: number, data: Uint8Array): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({
      type: 'loadSample',
      offset,
      data: data.buffer,
      size: data.length
    }, [data.buffer.slice(0)]);
  }

  /**
   * Configure a slot for sample playback
   * @param format 0=PCM16, 1=PCM8
   */
  configureSlot(slot: number, sampleAddr: number, loopStart: number, loopEnd: number, loop: boolean, format?: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({
      type: 'configureSlot',
      slot,
      sampleAddr,
      loopStart,
      loopEnd,
      loop,
      format: format ?? 0
    });
  }

  // ===========================================================================
  // Parameter Interface
  // ===========================================================================

  private setParameterById(paramId: number, value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({
      type: 'setParameter',
      paramId,
      value
    });
  }

  setParam(param: string, value: number): void {
    if (!this._isReady) {
      this._pendingCalls.push({ method: 'setParam', args: [param, value] });
      return;
    }
    const paramMap: Record<string, number> = {
      'master_volume': SCSPParam.MASTER_VOLUME,
      'volume': SCSPParam.MASTER_VOLUME
    };

    const paramId = paramMap[param];
    if (paramId !== undefined) {
      this.setParameterById(paramId, value);
    }
  }

  setMasterVolume(val: number): void {
    this.setParameterById(SCSPParam.MASTER_VOLUME, val);
  }

  /** Feedback 0-7 of the held note */
  protected override setFMFeedback(feedback: number): void {
    this.post({ type: 'setFeedback', value: feedback });
  }
}

export default SCSPSynth;
