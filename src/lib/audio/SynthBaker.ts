/**
 * SynthBaker - Renders synth instruments to AudioBuffers
 *
 * Used for exporting synth instruments to sample-only formats like MOD and XM.
 * Also provides chord baking — rendering multiple notes into a single mixed sample.
 */

import { isWholeSongSynth } from '@engine/wholeSongSynths';
import * as Tone from 'tone';
import { InstrumentFactory } from '@engine/InstrumentFactory';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import type { InstrumentConfig } from '@typedefs/instrument';

/** Common interface for instruments returned by InstrumentFactory */
interface BakeableInstrument {
  connect?(destination: Tone.ToneAudioNode | AudioNode): void;
  triggerAttackRelease?(note: string, duration: number, time?: number): void;
  triggerAttack?(note: string, time?: number): void;
  triggerRelease?(note?: string, time?: number): void;
  dispose?(): void;
  output?: { context?: BaseAudioContext | { rawContext: unknown } };
}

export class SynthBaker {
  /**
   * Whether the instrument renders into Tone's current context — the only kind
   * the OfflineAudioContext below can capture.
   *
   * A synth with an engine of its own (a WASM worklet, a WAM, a native player)
   * keeps rendering through that engine, which lives in the real-time context.
   * Baking one captured silence, and played the note LIVE on the running
   * engine: the instrument classifier bakes every synth of a freshly loaded
   * song, so each Furnace instrument's C-4 went out on the song's own chip
   * mid-playback — a forced instrument, full volume and a note on top of the
   * song's, on every Furnace song, a few seconds after it started.
   */
  public static async canRenderOffline(config: InstrumentConfig): Promise<boolean> {
    // A whole-song engine's instruments (PSG play, TFM, ASAP, UADE...) are
    // mixer labels with no voice: the engine plays the file. Unregistered,
    // they read as "tone" below and fell through to a plain Tone.js Synth
    // ("Unknown synth type: PsgplaySynth", 2026-10-05).
    if (isWholeSongSynth(config.synthType)) return false;
    const desc = await SynthRegistry.ensure(config.synthType);
    return !desc || desc.category === 'tone';
  }

  /**
   * Bake a synth instrument to a sample (AudioBuffer)
   * Renders a single C-4 note for 2 seconds.
   */
  public static async bakeToSample(
    config: InstrumentConfig,
    duration: number = 2.0,
    note: string = 'C4'
  ): Promise<AudioBuffer> {
    if (!(await SynthBaker.canRenderOffline(config))) {
      throw new Error(`${config.synthType} plays through its own live engine and cannot be rendered offline`);
    }
    // 1. Create offline context
    const sampleRate = 44100;
    const offlineContext = new OfflineAudioContext(1, sampleRate * duration, sampleRate);
    
    // 2. Temporarily switch Tone to offline context
    const originalContext = Tone.getContext();
    const offlineToneContext = new Tone.Context(offlineContext);
    Tone.setContext(offlineToneContext);

    try {
      // 3. Create the real instrument instance in the offline context
      const instrument = InstrumentFactory.createInstrument(config) as BakeableInstrument;
      // A synth the registry does not list (StarTrekker AM, the Amiga replayer synths) is only known to render
      // offline once its output is seen to live there: the AM synth's output is on the live context, so its
      // classifier bake played instrument 1's C-4 out loud at every load of an Audio Sculpture song.
      const out = instrument.output?.context;
      const outCtx = out && 'rawContext' in out ? out.rawContext : out;
      if (outCtx && outCtx !== offlineContext && outCtx !== offlineToneContext.rawContext) {
        instrument.dispose?.();
        throw new Error(`${config.synthType} plays through its own live engine and cannot be rendered offline`);
      }

      // Connect to offline destination - must use raw Web Audio connection if node is not a Tone object
      if (instrument.connect) {
        instrument.connect(Tone.getContext().destination);
      }

      // Trigger note
      if (instrument.triggerAttackRelease) {
        instrument.triggerAttackRelease(note, duration * 0.8, 0);
      } else if (instrument.triggerAttack) {
        instrument.triggerAttack(note, 0);
        setTimeout(() => {
          if (instrument.triggerRelease) instrument.triggerRelease(note, duration * 0.8);
        }, duration * 800);
      }

      // 4. Render
      const renderedBuffer = await offlineContext.startRendering();

      // Cleanup instrument
      if (instrument.dispose) instrument.dispose();
      
      return renderedBuffer;
    } finally {
      // 5. Restore original context
      Tone.setContext(originalContext);
      // The offline wrapper's ticker (a Worker clock) holds the context alive until disposed.
      offlineToneContext.dispose();
    }
  }

  /**
   * Compute smart duration from instrument envelope config.
   * Uses attack + decay + 0.3s sustain + release, clamped to 0.5s–4s.
   */
  public static getSmartDuration(config: InstrumentConfig): number {
    const env = config.envelope;
    if (!env) return 2.0;
    const attackS = (env.attack ?? 10) / 1000;
    const decayS = (env.decay ?? 500) / 1000;
    const releaseS = (env.release ?? 100) / 1000;
    const total = attackS + decayS + 0.3 + releaseS;
    return Math.max(0.5, Math.min(4.0, total));
  }

  /**
   * Bake a chord — render multiple notes through the same instrument,
   * mix into a single AudioBuffer, and normalize.
   */
  public static async bakeChord(
    config: InstrumentConfig,
    notes: string[],
  ): Promise<AudioBuffer> {
    const duration = SynthBaker.getSmartDuration(config);

    // Render each note sequentially — bakeToSample switches Tone.js to an
    // OfflineAudioContext and back, so parallel calls would corrupt the context.
    const buffers: AudioBuffer[] = [];
    for (const note of notes) {
      buffers.push(await SynthBaker.bakeToSample(config, duration, note));
    }

    // Mix all buffers by summing sample-by-sample
    const sampleRate = buffers[0].sampleRate;
    const maxLength = Math.max(...buffers.map(b => b.length));
    const mixed = new Float32Array(maxLength);

    for (const buf of buffers) {
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        mixed[i] += data[i];
      }
    }

    // Normalize to prevent clipping
    let peak = 0;
    for (let i = 0; i < mixed.length; i++) {
      const abs = Math.abs(mixed[i]);
      if (abs > peak) peak = abs;
    }
    if (peak > 0) {
      const scale = 1.0 / peak;
      for (let i = 0; i < mixed.length; i++) {
        mixed[i] *= scale;
      }
    }

    // Create output AudioBuffer
    const output = new AudioBuffer({
      length: maxLength,
      numberOfChannels: 1,
      sampleRate,
    });
    output.copyToChannel(mixed, 0);
    return output;
  }
}
