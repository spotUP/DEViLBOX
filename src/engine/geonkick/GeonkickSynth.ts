/**
 * GeonkickSynth — DevilboxSynth wrapper around its own GeonkickEngine.
 *
 * Geonkick is built with -DGEONKICK_SINGLE: one engine holds one kick, so every
 * instrument has an engine to itself. The registry sets `sharedInstance`, so all
 * channels that play the instrument use the one synth.
 */

import { noteToMidi } from '@/utils/audio-context';
import type { DevilboxSynth } from '@typedefs/synth';
import type { GeonkickConfig } from '@/types/instrument/exotic';
import { GeonkickEngine } from './GeonkickEngine';
import { applyGeonkickPreset } from './GeonkickPresetLoader';

export class GeonkickSynth implements DevilboxSynth {
  readonly name = 'Geonkick';
  readonly output: AudioNode;

  private engine: GeonkickEngine;
  private _disposed = false;

  constructor(config?: GeonkickConfig, instrumentId?: number) {
    this.engine = new GeonkickEngine(instrumentId);
    this.output = this.engine.output;

    if (config?.preset) {
      // Apply once the engine's worklet has booted; ignore failures
      // because the worklet may still be initialising during early calls.
      this.engine.ready().then(() => {
        if (this._disposed) return;
        try {
          applyGeonkickPreset(this.engine, config.preset!);
        } catch (err) {
          console.warn('[GeonkickSynth] preset apply failed:', err);
        }
      }).catch(() => { /* engine init failed; nothing to apply */ });
    }
  }

  triggerAttack(note: string | number, time?: number, velocity = 0.8): void {
    if (this._disposed) return;
    const midi = noteToMidi(note);
    const vel127 = Math.round(Math.max(0, Math.min(1, velocity)) * 127);
    this.engine.triggerNote(midi, vel127, time);
  }

  triggerRelease(note?: string | number, time?: number): void {
    if (this._disposed) return;
    if (note === undefined) this.engine.releaseAllNotes(time);
    else this.engine.releaseNote(noteToMidi(note), time);
  }

  triggerAttackRelease(
    note: string | number,
    _duration: number,
    time?: number,
    velocity = 0.8,
  ): void {
    // Geonkick kicks are one-shots — release is a no-op for most presets,
    // so we just trigger the attack and let the kick decay naturally.
    this.triggerAttack(note, time, velocity);
  }

  set(param: string, value: number): void {
    if (this._disposed) return;
    const eng = this.engine;
    switch (param) {
      case 'length': eng.setLength(value); break;
      case 'amplitude': eng.setKickAmplitude(value); break;
      case 'limiter': eng.setLimiter(value); break;
      case 'filterCutoff': eng.setFilterCutoff(value); break;
      case 'filterQ': eng.setFilterFactor(value); break;
      case 'distDrive': eng.setDistortionDrive(value); break;
      case 'distVolume': eng.setDistortionVolume(value); break;
      case 'osc0Freq': eng.setOscillatorFrequency(0, value); break;
      case 'osc0Amp': eng.setOscillatorAmplitude(0, value); break;
      case 'osc1Freq': eng.setOscillatorFrequency(1, value); break;
      case 'osc1Amp': eng.setOscillatorAmplitude(1, value); break;
      case 'osc2Freq': eng.setOscillatorFrequency(2, value); break;
      case 'osc2Amp': eng.setOscillatorAmplitude(2, value); break;
    }
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this.engine.dispose();
  }
}
