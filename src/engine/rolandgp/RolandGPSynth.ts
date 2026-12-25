import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { loadRolandGPROMs } from '@engine/mame/MAMEROMLoader';

/**
 * RolandGPSynth - Roland TC6116 "GP" of the JV-80 / JV-880, 28 voices of ROM samples (WASM)
 * The chip is pcm.cpp of Nuked-SC55 by nukeykt (GPL-2.0-or-later); notes: wasm/chip-players/mame-wasm/rolandgp/RolandGPSynth.cpp.
 * Silent without the wave ROMs in public/roms/rolandgp/rolandgp.zip.
 */
export class RolandGPSynth extends MAMEBaseSynth {
  readonly name = 'RolandGPSynth';
  protected readonly chipName = 'RolandGP';
  protected readonly workletFile = 'RolandGP.worklet.js';
  protected readonly processorName = 'rolandgp-processor';
  /** The chip code takes the bend in semitones. */
  protected override readonly bendScale = { rest: 0, perSemitone: 1 };

  constructor() {
    super();
    this.initSynth();
  }

  protected override async initialize(): Promise<void> {
    try {
      const rom = await loadRolandGPROMs();
      await super.initialize();
      if (rom) {
        this.loadRom(rom);
      } else {
        console.warn('[RolandGP] ROM not found: the synth is silent until rolandgp.zip is loaded');
        this._updateRomStatus(false);
      }
    } catch (error) {
      console.error('[RolandGP] ROM loading failed:', error);
      this._updateRomStatus(false);
    }
  }

  /** Wave ROM A, or A and B one after the other, as they come out of the instrument. */
  loadRom(rom: Uint8Array): void {
    if (!this.workletNode || this._disposed) return;
    const data = rom.slice().buffer;
    this.workletNode.port.postMessage({ type: 'loadROM', data }, [data]);
    this.romLoaded = true;
    this._updateRomStatus(true);
  }

  protected writeKeyOn(note: number, velocity: number, time?: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'noteOn', note, velocity: Math.floor(velocity * 127), time });
  }

  protected writeKeyOff(time?: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'noteOff', note: this.currentNote, time });
  }

  /** Param order of RolandGPSynth.cpp */
  private static readonly PARAM_IDS: Record<string, number> = {
    volume: 0, bank: 1, startCoarse: 2, startFine: 3, loopCoarse: 4, loopFine: 5,
    endCoarse: 6, endFine: 7, loopMode: 8, reverse: 9, rootKey: 10, transpose: 11,
    fineTune: 12, attackSpeed: 13, attackCurve: 14, decaySpeed: 15, decayCurve: 16, sustainLevel: 17,
    releaseSpeed: 18, releaseCurve: 19, level2: 20, level2Speed: 21, level2Curve: 22, filterMode: 23,
    cutoffStart: 24, cutoff: 25, cutoffSpeed: 26, cutoffCurve: 27, resonance: 28, volumeLeft: 29,
    volumeRight: 30, reverbSend: 31, chorusSend: 32, reverbLevel: 33, reverbDecay: 34, reverbSize: 35,
    reverbDamping: 36, reverbInputDamping: 37, chorusLevel: 38, chorusRate: 39, chorusDepth: 40, chorusDelay: 41,
    chorusFeedback: 42, chorusInputDamping: 43, effectLink: 44,
  };

  setParam(param: string, value: number): void {
    if (!this._isReady) {
      this._pendingCalls.push({ method: 'setParam', args: [param, value] });
      return;
    }
    if (!this.workletNode || this._disposed) return;
    const paramId = RolandGPSynth.PARAM_IDS[param];
    if (paramId !== undefined) {
      this.workletNode.port.postMessage({ type: 'setParameter', paramId, value });
    }
  }
}
