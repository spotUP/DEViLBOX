import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';

/**
 * FZSynth - Casio FZ-1 16-bit PCM Sampler (WASM)
 * 8-voice sample playback with fractional pitch, loop modes, reverse playback.
 * Extracted from MAME's fz_pcm emulator by Devin Acker.
 */
export class FZSynth extends MAMEBaseSynth {
  readonly name = 'FZSynth';
  protected readonly chipName = 'FZ';
  protected readonly workletFile = 'FZ.worklet.js';
  protected readonly processorName = 'fz-processor';
  protected override readonly bendScale = { rest: 0, perSemitone: 4096 };

  constructor() {
    super();
    this.initSynth();
  }

  /**
   * Loads one sine cycle of 100 samples as the sample of wave 0. The chip plays a sample at one step per output frame on
   * C-4, so this sine sounds at 480 Hz there (48000 Hz output), about ten semitones high. Songs saved before the chip had
   * a Wave control play it, so it stays; the built-in waves 1 and up are made in FZSynth.cpp and are in tune.
   */
  protected async initialize(): Promise<void> {
    await super.initialize();

    try {
      // The FZ-1 uses 16-bit signed PCM (little-endian)
      const sampleRate = 44100;
      const frequency = 440;
      const numSamples = Math.round(sampleRate / frequency); // ~100 samples per cycle
      const pcmBuffer = new ArrayBuffer(numSamples * 2); // 2 bytes per 16-bit sample
      const pcmData = new Int16Array(pcmBuffer);

      for (let i = 0; i < numSamples; i++) {
        pcmData[i] = Math.round(Math.sin((2 * Math.PI * i) / numSamples) * 32767);
      }

      // Load into all 8 voices
      this.workletNode!.port.postMessage(
        { type: 'loadSample', data: pcmBuffer },
        [pcmBuffer]
      );

      this.romLoaded = true;
      this._updateRomStatus(true);
      console.log('[FZ] Default sine wave sample loaded:', numSamples, 'samples');
    } catch (error) {
      console.error('[FZ] Failed to load default sample:', error);
    }
  }

  protected writeKeyOn(note: number, velocity: number, time?: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'noteOn', note, velocity: Math.floor(velocity * 127), time });
  }

  protected writeKeyOff(time?: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'noteOff', note: this.currentNote, time });
  }

  private static readonly PARAM_IDS: Record<string, number> = {
    volume: 0, filter_cutoff: 1, attack: 2, release: 3, loop_mode: 4, wave: 5,
  };

  setParam(param: string, value: number): void {
    if (!this._isReady) {
      this._pendingCalls.push({ method: 'setParam', args: [param, value] });
      return;
    }
    if (!this.workletNode || this._disposed) return;
    const paramId = FZSynth.PARAM_IDS[param];
    if (paramId !== undefined) {
      this.workletNode.port.postMessage({ type: 'setParameter', paramId, value });
    }
  }
}
