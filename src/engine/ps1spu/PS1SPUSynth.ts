import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';

/**
 * PS1SPUSynth - Sony PlayStation SPU, 24 voices of 4-bit ADPCM (WASM)
 * MAME's spu.cpp by pSXAuthor and R. Belmont; notes and waves: wasm/chip-players/mame-wasm/ps1spu/PS1SPUSynth.cpp.
 */
export class PS1SPUSynth extends MAMEBaseSynth {
  readonly name = 'PS1SPUSynth';
  protected readonly chipName = 'PS1SPU';
  protected readonly workletFile = 'PS1SPU.worklet.js';
  protected readonly processorName = 'ps1spu-processor';
  /** The chip code takes the bend in semitones. */
  protected override readonly bendScale = { rest: 0, perSemitone: 1 };

  constructor() {
    super();
    this.initSynth();
  }

  protected writeKeyOn(note: number, velocity: number, time?: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'noteOn', note, velocity: Math.floor(velocity * 127), time });
  }

  protected writeKeyOff(time?: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'noteOff', note: this.currentNote, time });
  }

  /** Param order of PS1SPUSynth.cpp */
  private static readonly PARAM_IDS: Record<string, number> = {
    volume: 0, wave: 1, transpose: 2, fineTune: 3, volumeLeft: 4,
    volumeRight: 5, attackMode: 6, attackRate: 7, decayRate: 8, sustainLevel: 9,
    sustainMode: 10, sustainDirection: 11, sustainRate: 12, releaseMode: 13, releaseRate: 14,
    noise: 15, noiseClock: 16, pitchModulation: 17, modulatorWave: 18, modulatorPitch: 19,
    modulatorLevel: 20, reverb: 21, reverbType: 22, reverbLeft: 23, reverbRight: 24,
  };

  setParam(param: string, value: number): void {
    if (!this._isReady) {
      this._pendingCalls.push({ method: 'setParam', args: [param, value] });
      return;
    }
    if (!this.workletNode || this._disposed) return;
    const paramId = PS1SPUSynth.PARAM_IDS[param];
    if (paramId !== undefined) {
      this.workletNode.port.postMessage({ type: 'setParameter', paramId, value });
    }
  }
}
