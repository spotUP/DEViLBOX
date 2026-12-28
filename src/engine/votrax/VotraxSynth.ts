
import { SpeechChipSynth } from '@engine/speech/SpeechChipSynth';
import { textToPhonemes, parsePhonemeString } from '@engine/speech/Reciter';
import { closeScale, STOP_MS, startsWithStop, type SungToken } from '@engine/speech/sungSyllables';
import { SpeechSequencer, type SpeechFrame } from '@engine/speech/SpeechSequencer';
import { type VotraxFrame, phonemesToVotraxFrames, samToVotrax } from '@engine/speech/votraxPhonemeMap';

/**
 * Votrax Parameter IDs (matching C++ enum)
 */
const VotraxParam = {
  VOLUME: 0,
  PHONEME: 1,
  INFLECTION: 2,
  F1_OVERRIDE: 3,
  F2_OVERRIDE: 4,
  F3_OVERRIDE: 5,
  STEREO_WIDTH: 6,
  CHIP_PITCH: 7,
  MASTER_CLOCK: 8,
  VOICE_PITCH: 9,
} as const;

// VotraxPhoneme is imported from votraxPhonemeMap to avoid circular dependencies
// Re-export for consumers that imported it from here
export { VotraxPhoneme } from '@engine/speech/votraxPhonemeMap';

/**
 * Votrax SC-01 Synthesizer - Formant Speech Synthesizer (WASM)
 *
 * Based on MAME emulator by Olivier Galibert
 * Compiled to WebAssembly via Emscripten for 1:1 accuracy
 *
 * The Votrax SC-01 is a formant speech synthesizer IC that generates
 * 64 phonemes through:
 * - Glottal pulse train (9-element waveform) for voiced sounds
 * - 15-bit LFSR white noise for unvoiced/fricative sounds
 * - 4 formant filters (F1-F4) using bilinear-transformed analog circuits
 * - Noise shaping filter
 * - Glottal closure amplitude modulation
 * - Parameter interpolation between phoneme transitions
 *
 * Features:
 * - 4-voice polyphony (extended from original single voice)
 * - 64 phonemes selectable in real-time
 * - MIDI pitch control with pitch bend
 * - Real-time formant override (F1, F2, F3)
 * - Master clock (size of the mouth) and voice pitch (size of the vocal folds): man, woman or child
 * - 2-bit inflection for subtle pitch variation
 * - Internal 40kHz processing rate (authentic)
 *
 * Now extends SpeechChipSynth for:
 * - Macro system (volume, arpeggio, pitch, panning)
 * - Tracker effects (0x00-0x0F and Exy)
 * - Velocity scaling
 * - Oscilloscope support
 */
export class VotraxSynth extends SpeechChipSynth {
  readonly name = 'VotraxSynth';

  // MAMEBaseSynth chip configuration
  protected readonly chipName = 'Votrax';
  protected readonly workletFile = 'Votrax.worklet.js';
  protected readonly processorName = 'votrax-processor';

  private _speechSequencer: SpeechSequencer<VotraxFrame> | null = null;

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
      this._startSpeechAtNote(this._speechText, null, velocity);
    }
  }

  protected override writeKeyOff(time: number | undefined, note: number): void {
    // Spoken words run to their end; sung ones end with their key
    if (this._singMode) super.writeKeyOff(time, note);
  }

  // ===========================================================================
  // Votrax-Specific Methods
  // ===========================================================================

  /** Set output volume (0-1) */
  setVolume(value: number): void {
    this.sendMessage('setVolume', value);
  }

  /** Set phoneme (0-63). Use VotraxPhoneme constants. */
  setPhoneme(value: number): void {
    this.sendMessage('setPhoneme', value);
  }

  /** Set inflection (0-3) for subtle pitch variation */
  setInflection(value: number): void {
    this.setParameterById(VotraxParam.INFLECTION, value);
  }

  /** Override F1 formant (0-15, or -1 to use phoneme default) */
  setF1Override(value: number): void {
    this.setParameterById(VotraxParam.F1_OVERRIDE, value);
  }

  /** Override F2 formant (0-15, or -1 to use phoneme default) */
  setF2Override(value: number): void {
    this.setParameterById(VotraxParam.F2_OVERRIDE, value);
  }

  /** Override F3 formant (0-15, or -1 to use phoneme default) */
  setF3Override(value: number): void {
    this.setParameterById(VotraxParam.F3_OVERRIDE, value);
  }

  /** Write a phone code (0-63) directly */
  writePhone(phone: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'writePhone', value: phone });
  }

  /** Write inflection bits (0-3) directly */
  writeInflection(inflection: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'writeInflection', value: inflection });
  }

  /** Write a register value */
  writeRegister(offset: number, value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'writeRegister', offset, value });
  }

  // ===========================================================================
  // Text-to-Speech
  // ===========================================================================

  /** Speak English text using SAM's reciter and Votrax allophone mapping */
  speakText(text: string): void {
    if (!this._isReady || !this.workletNode) {
      this._pendingCalls.push({ method: 'speakText', args: [text] });
      return;
    }
    this._startSpeechAtNote(text, null, 0.8);
  }

  /** Start speech at a MIDI note, or with the chip's own pitch and inflection when note is null */
  private _startSpeechAtNote(text: string, note: number | null, velocity: number): void {
    const phonemeStr = textToPhonemes(text);
    this._speakTokens(phonemeStr ? parsePhonemeString(phonemeStr) : [], note, velocity);
  }

  /** `hold`: the last sound lasts until `closeSyllable`. */
  private _speakTokens(tokens: SungToken[], note: number | null, velocity: number, hold = false): void {
    if (!this._isReady || !this.workletNode || this._disposed) return;

    this.stopSpeaking();

    const frames = phonemesToVotraxFrames(tokens);
    if (frames.length === 0) return;

    const speechFrames: SpeechFrame<VotraxFrame>[] = frames.map(f => ({
      data: f,
      durationMs: f.durationMs,
    }));
    if (speechFrames.length === 0) return;
    if (hold && startsWithStop(tokens)) speechFrames[0].durationMs = STOP_MS;

    // Pre-set first phone before noteOn
    this.writePhone(speechFrames[0].data.phone);

    this.setParameterById(VotraxParam.CHIP_PITCH, note === null ? 1 : 0);
    this.workletNode.port.postMessage({
      type: 'noteOn',
      note: note ?? 60,
      velocity: Math.floor(velocity * 127),
    });

    this._speechSequencer = new SpeechSequencer<VotraxFrame>(
      (frame) => {
        this.writePhone(frame.phone);
        if (frame.inflection !== undefined) this.setInflection(frame.inflection);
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
    const after = phonemesToVotraxFrames([...held, ...close]).slice(phonemesToVotraxFrames(held).length);
    const scale = closeScale(after.reduce((ms, f) => ms + f.durationMs, 0));
    this._speechSequencer?.release(after.map((f) => ({ data: f, durationMs: f.durationMs * scale })));
  }

  /** Stop current text-to-speech playback */
  stopSpeaking(): void {
    if (this._speechSequencer) {
      this._speechSequencer.stop();
      this._speechSequencer = null;
    }
    if (this.workletNode && !this._disposed) { this.workletNode.port.postMessage({ type: 'allNotesOff' }); }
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

  /** Load a phoneme by program number (0-63) */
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
      volume: VotraxParam.VOLUME,
      phoneme: VotraxParam.PHONEME,
      inflection: VotraxParam.INFLECTION,
      f1_override: VotraxParam.F1_OVERRIDE,
      f2_override: VotraxParam.F2_OVERRIDE,
      f3_override: VotraxParam.F3_OVERRIDE,
      stereo_width: VotraxParam.STEREO_WIDTH,
      master_clock: VotraxParam.MASTER_CLOCK,
      voice_pitch: VotraxParam.VOICE_PITCH,
    };

    const paramId = paramMap[param];
    if (paramId !== undefined) {
      this.setParameterById(paramId, value);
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

    const frames = samToVotrax(code);
    if (!frames || frames.length === 0) return;

    this.stopSpeaking();

    const speechFrames: SpeechFrame<VotraxFrame>[] = frames.map(f => ({
      data: f,
      durationMs: f.durationMs,
    }));

    this.setParameterById(VotraxParam.CHIP_PITCH, 0);
    this.workletNode.port.postMessage({
      type: 'noteOn',
      note,
      velocity: Math.floor(velocity * 127),
    });

    this._speechSequencer = new SpeechSequencer<VotraxFrame>(
      (f) => this.writePhone(f.phone),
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

export default VotraxSynth;
