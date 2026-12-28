
import { SpeechChipSynth } from '@engine/speech/SpeechChipSynth';
import { textToPhonemes, parsePhonemeString } from '@engine/speech/Reciter';
import { closeScale, type SungToken } from '@engine/speech/sungSyllables';
import { SpeechSequencer, type SpeechFrame } from '@engine/speech/SpeechSequencer';
import { type MEA8000Frame, SPOKEN_NOTE, phonemesToMEA8000Frames, samToMEA8000 } from '@engine/speech/mea8000PhonemeMap';

/**
 * MEA8000 Parameter IDs (matching C++ enum)
 */
const MEA8000Param = {
  VOLUME: 0,
  NOISE_MODE: 1,
  F1_INDEX: 2,
  F2_INDEX: 3,
  F3_INDEX: 4,
  BW_INDEX: 5,
  AMPLITUDE: 6,
  STEREO_WIDTH: 7,
  INTERP_TIME: 8,
  BANDWIDTHS: 9,
} as const;

/**
 * Vowel presets
 */
export const MEA8000Preset = {
  AH: 0,   // "father"
  EE: 1,   // "meet"
  IH: 2,   // "bit"
  OH: 3,   // "boat"
  OO: 4,   // "boot"
  AE: 5,   // "bat"
  UH: 6,   // "but"
  ER: 7,   // "bird"
} as const;

/**
 * Bandwidth settings
 */
export const MEA8000Bandwidth = {
  WIDE: 0,     // 726 Hz
  MEDIUM: 1,   // 309 Hz
  NARROW: 2,   // 125 Hz
  VERY_NARROW: 3, // 50 Hz
} as const;

/**
 * MEA8000 (Philips/Signetics) - 4-Formant Speech Synthesizer (WASM)
 *
 * Based on MAME emulator by Antoine Mine
 * Compiled to WebAssembly via Emscripten for 1:1 accuracy
 *
 * The MEA 8000 is a vocoder-style speech synthesis chip that generates
 * sound by passing an excitation signal (sawtooth or noise) through
 * a cascade of 4 second-order digital filters with programmable
 * frequency and bandwidth.
 *
 * Features:
 * - 4-voice polyphony (4 independent MEA8000 engines)
 * - 4 cascade formant filters (F1-F4)
 * - Sawtooth or noise excitation
 * - 8 vowel presets (AH, EE, IH, OH, OO, AE, UH, ER)
 * - Real-time F1/F2/F3 control with smooth interpolation
 * - 4 bandwidth settings (wide to very narrow)
 * - Internal 8kHz processing rate (authentic)
 *
 * Used in: Thomson MO5/TO7, Amstrad CPC, Oric (French speech extensions)
 *
 * Now extends SpeechChipSynth for:
 * - Macro system (volume, arpeggio, pitch, panning)
 * - Tracker effects (0x00-0x0F and Exy)
 * - Velocity scaling
 * - Oscilloscope support
 */
export class MEA8000Synth extends SpeechChipSynth {
  readonly name = 'MEA8000Synth';

  // MAMEBaseSynth chip configuration
  protected readonly chipName = 'MEA8000';
  protected readonly workletFile = 'MEA8000.worklet.js';
  protected readonly processorName = 'mea8000-processor';

  private _speechSequencer: SpeechSequencer<MEA8000Frame> | null = null;

  // Speech mode state
  private _speechText = 'HELLO WORLD';

  // Vowel sequence state
  private _vowelSequence: string[] = [];
  private _vowelIndex = 0;

  constructor() {
    super();
    this.initSynth();
  }

  // ===========================================================================
  // MAMEBaseSynth Abstract Method Implementations
  // ===========================================================================

  protected override sungText(): string | null {
    return this._vowelSequence.length > 0 ? null : this._speechText;
  }

  protected writeKeyOn(note: number, velocity: number): void {
    if (!this.workletNode || this._disposed) return;

    if (this.singSyllable(note, velocity)) return;
    const running = this.speechKeyDown(note);
    if (this._singMode && this._vowelSequence.length > 0) {
      this._speakSingleVowel(note, velocity);
    } else if (this._singMode) {
      if (running) {
        this.carryOnAt(note, velocity);
      } else {
        this._startSpeechAtNote(this._speechText, note, velocity);
      }
    } else {
      this._startSpeechAtNote(this._speechText, SPOKEN_NOTE, velocity);
    }
  }

  protected override writeKeyOff(time: number | undefined, note: number): void {
    // Spoken words run to their end; sung ones end with their key
    if (this._singMode) super.writeKeyOff(time, note);
  }

  /** One speech frame. The amplitude goes first: the chip takes it up with the formants. */
  private writeFrame(frame: MEA8000Frame): void {
    this.setParameterById(MEA8000Param.AMPLITUDE, frame.ampl);
    this.setFormants(frame.f1, frame.f2, frame.f3);
    this.setNoiseMode(frame.noise);
    this.setParameterById(MEA8000Param.BANDWIDTHS, frame.bw);
  }

  // ===========================================================================
  // MEA8000-Specific Methods
  // ===========================================================================

  /** Set output volume (0-1) */
  setVolume(value: number): void {
    this.sendMessage('setVolume', value);
  }

  /** Set formant frequencies by table indices.
   * f1: 0-31 (150-1047 Hz), f2: 0-31 (440-3400 Hz), f3: 0-7 (1179-3400 Hz) */
  setFormants(f1: number, f2: number, f3: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'setFormants', f1, f2, f3 });
  }

  /** Set noise mode (true=noise excitation, false=sawtooth voiced) */
  setNoiseMode(noise: boolean): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'setNoiseMode', value: noise });
  }

  /** Set filter bandwidth (0-3, use MEA8000Bandwidth constants) */
  setBandwidth(bwIndex: number): void {
    this.setParameterById(MEA8000Param.BW_INDEX, bwIndex);
  }

  /** Set interpolation time multiplier (0.1-10.0) */
  setInterpTime(value: number): void {
    this.setParameterById(MEA8000Param.INTERP_TIME, value);
  }

  /** Write a register value (0=F1, 1=F2, 2=F3, 3=BW) */
  writeRegister(offset: number, value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'writeRegister', offset, value });
  }

  // ===========================================================================
  // Text-to-Speech
  // ===========================================================================

  /** Speak English text using SAM's reciter and MEA8000 formant mapping */
  speakText(text: string): void {
    if (!this._isReady || !this.workletNode) {
      this._pendingCalls.push({ method: 'speakText', args: [text] });
      return;
    }
    this._startSpeechAtNote(text, SPOKEN_NOTE, 0.8);
  }

  /** Start speech at a specific MIDI note (avoids triggerAttack recursion) */
  private _startSpeechAtNote(text: string, note: number, velocity: number): void {
    const phonemeStr = textToPhonemes(text);
    this._speakTokens(phonemeStr ? parsePhonemeString(phonemeStr) : [], note, velocity);
  }

  /** `hold`: the last sound lasts until `closeSyllable`. */
  private _speakTokens(tokens: SungToken[], note: number, velocity: number, hold = false): void {
    if (!this._isReady || !this.workletNode || this._disposed) return;

    this.stopSpeaking();

    const frames = phonemesToMEA8000Frames(tokens);
    if (frames.length === 0) return;

    // Keep all frames including noise (fricatives/stops are essential for intelligibility)
    const speechFrames: SpeechFrame<MEA8000Frame>[] = frames
      .map(f => ({ data: f, durationMs: f.durationMs }));
    if (speechFrames.length === 0) return;

    // Pre-set first frame before noteOn
    const first = speechFrames[0].data;
    this.writeFrame(first);

    // Start voice directly (not via triggerAttack to avoid recursion)
    this.workletNode.port.postMessage({
      type: 'noteOn',
      note,
      velocity: Math.floor(velocity * 127),
    });

    this._speechSequencer = new SpeechSequencer<MEA8000Frame>(
      (frame) => {
        this.writeFrame(frame);
      },
      () => {
        this._speechSequencer = null;
        if (this.workletNode && !this._disposed) {
          this.workletNode.port.postMessage({ type: 'allNotesOff' });
        }
      }
    );
    this._speechSequencer.speak(speechFrames, false, hold);
  }

  protected override saySyllable(tokens: SungToken[], note: number, velocity: number): void {
    this._speakTokens(tokens, note, velocity, true);
  }

  protected override closeSyllable(held: SungToken[], close: SungToken[]): void {
    const after = phonemesToMEA8000Frames([...held, ...close]).slice(phonemesToMEA8000Frames(held).length);
    const scale = closeScale(after.reduce((ms, f) => ms + f.durationMs, 0));
    this._speechSequencer?.release(after.map((f) => ({ data: f, durationMs: f.durationMs * scale })));
  }

  /** Stop current text-to-speech playback */
  stopSpeaking(): void {
    if (this._speechSequencer) {
      this._speechSequencer.stop();
      this._speechSequencer = null;
    }
    if (this.workletNode && !this._disposed) {
      this.workletNode.port.postMessage({ type: 'allNotesOff' });
    }
  }

  /** Whether text-to-speech is currently playing */
  get isSpeaking(): boolean {
    return this._speechSequencer?.isSpeaking ?? false;
  }

  // ===========================================================================
  // Pending Call Handling
  // ===========================================================================

  protected override processPendingCall(call: { method: string; args: unknown[] }): void {
    if (call.method === 'speakText') {
      this.speakText(call.args[0] as string);
    } else if (call.method === 'loadPreset') {
      this.loadPreset(call.args[0] as number);
    } else {
      super.processPendingCall(call);
    }
  }

  // ===========================================================================
  // MIDI CC and pitch bend
  // ===========================================================================

  controlChange(cc: number, value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'controlChange', cc, value });
  }

  pitchBend(value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'pitchBend', value });
  }

  /** Load a vowel preset (0-7). Use MEA8000Preset constants. */
  loadPreset(program: number): void {
    if (!this._isReady) {
      this._pendingCalls.push({ method: 'loadPreset', args: [program] });
      return;
    }
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'programChange', program });
  }

  // ===========================================================================
  // Parameter Interface
  // ===========================================================================

  private setParameterById(paramId: number, value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'setParameter', paramId, value });
  }

  setParam(param: string, value: number): void {
    if (!this._isReady) {
      this._pendingCalls.push({ method: 'setParam', args: [param, value] });
      return;
    }
    const paramMap: Record<string, number> = {
      volume: MEA8000Param.VOLUME,
      noise_mode: MEA8000Param.NOISE_MODE,
      f1_index: MEA8000Param.F1_INDEX,
      f2_index: MEA8000Param.F2_INDEX,
      f3_index: MEA8000Param.F3_INDEX,
      bw_index: MEA8000Param.BW_INDEX,
      amplitude: MEA8000Param.AMPLITUDE,
      stereo_width: MEA8000Param.STEREO_WIDTH,
      interp_time: MEA8000Param.INTERP_TIME,
    };

    const paramId = paramMap[param];
    if (paramId !== undefined) {
      // The knob is 0..1; the chip takes a step 0..15 of its amplitude table
      this.setParameterById(paramId, param === 'amplitude' ? Math.round(value * 15) : value);
    }

    if (param === 'sing_mode') this._singMode = value >= 1;
    if (param === 'syllable_mode') this._syllableMode = value >= 1;
    if (param === 'vowelLoopSingle') this._vowelLoopSingle = value >= 1;
  }

  setTextParam(key: string, value: string): void {
    if (key === 'speechText') this._speechText = value;
    if (key === 'vowelSequence') {
      this._vowelSequence = value ? value.split(',').filter(Boolean) : [];
      this._vowelIndex = 0;
    }
  }

  /** Play a single vowel from the sequence at the given MIDI note */
  private _speakSingleVowel(note: number, velocity: number): void {
    if (!this._isReady || !this.workletNode || this._disposed) return;

    const code = this._vowelSequence[this._vowelIndex % this._vowelSequence.length];
    this._vowelIndex++;

    const frame = samToMEA8000(code);
    if (!frame) return;

    this.stopSpeaking();

    const speechFrames: SpeechFrame<MEA8000Frame>[] = [{
      data: frame,
      durationMs: frame.durationMs,
    }];

    this.workletNode.port.postMessage({
      type: 'noteOn',
      note,
      velocity: Math.floor(velocity * 127),
    });

    this._speechSequencer = new SpeechSequencer<MEA8000Frame>(
      (f) => {
        this.writeFrame(f);
      },
      () => {
        if (!this._vowelLoopSingle) {
          this._speechSequencer = null;
          if (this.workletNode && !this._disposed) { this.workletNode.port.postMessage({ type: 'allNotesOff' }); }
        }
      }
    );
    this._speechSequencer.speak(speechFrames, this._vowelLoopSingle);
  }

  private sendMessage(type: string, value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type, value });
  }
}

export default MEA8000Synth;
