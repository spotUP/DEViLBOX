
import { SpeechChipSynth } from '@engine/speech/SpeechChipSynth';
import { isQuestion, textToTokens } from '@engine/speech/Reciter';
import { SpeechSequencer, type SpeechFrame } from '@engine/speech/SpeechSequencer';
import { type SP0250Frame, samToSP0250 } from '@engine/speech/sp0250PhonemeMap';
import { phonemesToVLM5030Frames, samToVLM5030 } from '@engine/speech/vlm5030PhonemeMap';
import { closeScale, type SungToken } from '@engine/speech/sungSyllables';
import { loadVLM5030ROMs } from '@engine/mame/MAMEROMLoader';

/**
 * VLM5030 Parameter IDs (matching C++ enum)
 */
const VLM5030Param = {
  VOLUME: 0,
  VOWEL: 1,
  VOICED: 2,
  BRIGHTNESS: 3,
  STEREO_WIDTH: 4,
  FORMANT_SHIFT: 5,
} as const;

/**
 * Vowel presets
 */
export const VLM5030Preset = {
  AH: 0,       // /a/ (Track!)
  EE: 1,       // /e/ (Set!)
  IH: 2,       // /i/ (Ready!)
  OH: 3,       // /o/ (Go!)
  OO: 4,       // /u/ (Ooh)
  NN: 5,       // Nasal /n/
  SS: 6,       // Fricative /s/
  HH: 7,       // Breathy
} as const;

/** Energy index 15 is the chip's stop code: a frame that loud would end the speech. */
const playableEnergy = (index: number) => (index === 15 ? 14 : index);

/** Frames of a held vowel. shortcut: 24 seconds of 20 ms, make the chip loop its frames when a longer note is wanted. */
const SUNG_FRAMES = 1200;
/** What the chip needs for a frame: 160 samples at 8 kHz. */
const FRAME_MS = 20;

/**
 * Pitch index of a sung frame: period 61 at 8 kHz, C-3 within 5 cents (the nearest to middle C, 31, is 24 cents flat).
 * The chip takes a frame's pitch as middle C, so a sung note is sent an octave up.
 */
const SUNG_PITCH = 21, SUNG_OCTAVE = 12;

/**
 * VLM5030 Synthesizer - Sanyo VLM5030 LPC Speech (Konami arcade) (WASM)
 *
 * Based on MAME emulator by Tatsuyuki Satoh
 * Compiled to WebAssembly via Emscripten for 1:1 accuracy
 *
 * The VLM5030 is an LPC speech synthesis IC used in Konami arcade games:
 * - 10-pole lattice filter
 * - Frame interpolation (4 steps)
 * - Voiced/unvoiced/silent modes
 * - Used in Track & Field, Hyper Sports, Yie Ar Kung-Fu
 *
 * Now extends SpeechChipSynth for:
 * - Macro system (volume, arpeggio, pitch, panning)
 * - Tracker effects (0x00-0x0F and Exy)
 * - Velocity scaling
 * - Oscilloscope support
 */
export class VLM5030Synth extends SpeechChipSynth {
  readonly name = 'VLM5030Synth';

  protected readonly chipName = 'VLM5030';
  protected readonly workletFile = 'VLM5030.worklet.js';
  protected readonly processorName = 'vlm5030-processor';

  private _speechSequencer: SpeechSequencer<SP0250Frame> | null = null;
  private _phonemeSpeechActive = false;
  private _phonemeSpeechTimer: ReturnType<typeof setTimeout> | null = null;

  /** Counts utterances: one that was stopped while its phonemes were worked out never starts. */
  private _speechRun = 0;
  /** When the frames that were sent last run out. */
  private _runsUntil = 0;
  private _speechText = 'READY SET GO';

  private _vowelSequence: string[] = [];
  private _vowelIndex = 0;

  // ROM state
  private _romData: Uint8Array | null = null;
  private _romSentToWasm = false;
  private _currentRomSpeech = 0;  // 0 = TTS, 1+ = ROM word index + 1

  constructor() {
    super();
    this.initSynth();
  }

  protected async initialize(): Promise<void> {
    let romData: Uint8Array | null = null;
    try {
      romData = await loadVLM5030ROMs();
    } catch {
      // ROMs not available — will use preset mode
    }

    await super.initialize();

    if (romData) {
      this.loadROM(0, romData);
      // Update instrument store so UI shows "ROMS READY"
      this._updateRomStatus(true);
    } else {
      this._updateRomStatus(false);
    }
  }

  // ===========================================================================
  // ROM Loading
  // ===========================================================================

  loadROM(_bank: number, data: Uint8Array): void {
    this._romData = data;
    this._romSentToWasm = false;
    this.romLoaded = true;
    if (this._isReady) this._sendROMToWasm();
  }

  private _sendROMToWasm(): void {
    if (!this._romData || !this.workletNode || this._romSentToWasm) return;
    const buffer = this._romData.buffer.slice(this._romData.byteOffset, this._romData.byteOffset + this._romData.byteLength);
    this.workletNode.port.postMessage({ type: 'loadROM', romData: buffer }, [buffer]);
    this._romData = null;
    this._romSentToWasm = true;
  }

  protected override handleWorkletMessage(data: Record<string, unknown>): void {
    super.handleWorkletMessage(data);
    if (data.type === 'ready' && this.romLoaded && !this._romSentToWasm) this._sendROMToWasm();
  }

  speakWord(index: number, note = 60): void {
    if (!this._romSentToWasm || !this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'speakWord', wordIndex: index, note });
  }

  speakAtAddress(byteAddr: number): void {
    if (!this._romSentToWasm || !this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'speakAtAddress', byteAddr });
  }

  stopROMSpeaking(): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'stopSpeaking' });
  }

  /** Stored frames take their pitch from the speech note, so running words move without a restart. */
  protected override carryOnAt(note: number): void {
    this.post({ type: 'setSpeechNote', note: note + SUNG_OCTAVE });
  }

  /** Recorded words have their own melody, and a vowel sequence its own rule. */
  protected override sungText(): string | null {
    return this._romSentToWasm || this._currentRomSpeech > 0 || this._vowelSequence.length > 0 ? null : this._speechText;
  }

  protected writeKeyOn(note: number, velocity: number): void {
    if (!this.workletNode || this._disposed) return;

    // ROM speech: play selected ROM phrase/word
    if (this._romSentToWasm) {
      this._playRomSpeech(this._currentRomSpeech, this._singMode ? note : 60);
      return;
    }

    // ROM speech selected but not loaded yet — don't fall through to TTS
    if (this._currentRomSpeech > 0) return;

    // TTS speech
    if (this.singSyllable(note, velocity)) return;
    const running = this.speechKeyDown(note);
    if (this._singMode && this._vowelSequence.length > 0) {
      this._speakSingleVowel(note, velocity);
    } else if (this._singMode) {
      if (running) {
        this.carryOnAt(note);
      } else {
        this._startSpeechAtNote(this._speechText, note, velocity);
      }
    } else if (this._speechText && this._speechText.trim().length > 0) {
      this._startSpeechAtNote(this._speechText, 60, velocity);
    } else {
      this.workletNode.port.postMessage({
        type: 'noteOn',
        note,
        velocity: Math.floor(velocity * 127),
      });
    }
  }

  protected writePanning(pan: number): void {
    if (!this.workletNode || this._disposed) return;
    this.post({ type: 'setPanning', pan });
  }

  // ===========================================================================
  // VLM5030-Specific Methods
  // ===========================================================================

  setVolume(value: number): void {
    this.setParameterById(VLM5030Param.VOLUME, value);
  }

  setVowel(value: number): void {
    this.setParameterById(VLM5030Param.VOWEL, value);
  }

  setVoiced(voiced: boolean): void {
    this.setParameterById(VLM5030Param.VOICED, voiced ? 1.0 : 0.0);
  }

  setBrightness(value: number): void {
    this.setParameterById(VLM5030Param.BRIGHTNESS, value);
  }

  setFormantShift(value: number): void {
    this.setParameterById(VLM5030Param.FORMANT_SHIFT, value);
  }

  writeRegister(offset: number, value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'writeRegister', offset, value });
  }

  // ===========================================================================
  // Text-to-Speech
  // ===========================================================================

  speakText(text: string): void {
    if (!this._isReady || !this.workletNode) {
      this._pendingCalls.push({ method: 'speakText', args: [text] });
      return;
    }
    this._startSpeechAtNote(text, 60, 0.8);
  }

  private async _startSpeechAtNote(text: string, note: number, _velocity: number): Promise<void> {
    if (!this._isReady || !this.workletNode || this._disposed) return;

    this.stopSpeaking();
    const run = this._speechRun;

    const question = isQuestion(text);

    // Use eSpeak-NG for phoneme analysis (falls back to SAM)
    const tokens = await textToTokens(text);
    // Stop, a key up or a newer key came first
    if (run !== this._speechRun || !this.workletNode || this._disposed) return;
    if (tokens.length === 0) return;

    // Use VLM5030-specific phoneme map with per-phoneme K coefficients
    const vlmFrames = phonemesToVLM5030Frames(tokens, question);
    if (vlmFrames.length === 0) return;

    this._speakFrames(vlmFrames, note);
  }

  protected override saySyllable(tokens: SungToken[], note: number, _velocity: number, joined: boolean): void {
    const frames = phonemesToVLM5030Frames(tokens);
    if (frames.length === 0) return;
    // A vowel gets quieter at its end: what is held is its loudest part
    const vowel = samToVLM5030(tokens[tokens.length - 1].code);
    const last = frames[frames.length - 1];
    frames[frames.length - 1] = { ...last, energy: Math.max(last.energy, vowel?.energy ?? 0), durationMs: SUNG_FRAMES * 25 };
    this._speakOn(frames, note, joined);
  }

  protected override closeSyllable(held: SungToken[], close: SungToken[]): void {
    const vowel = phonemesToVLM5030Frames(held);
    const after = phonemesToVLM5030Frames([...held, ...close]).slice(vowel.length);
    const scale = closeScale(after.reduce((ms, f) => ms + f.durationMs, 0));
    // Nothing follows an open vowel: it fades from where it is
    this._speakOn(after.length > 0 ? after.map((f) => ({ ...f, durationMs: f.durationMs * scale })) : vowel.slice(-1).map((f) => ({ ...f, durationMs: 25 })), this._sungKey ?? 60, true);
  }

  /** While the voice still runs it takes the new frames without a stop, which would click. */
  private _speakOn(frames: ReturnType<typeof phonemesToVLM5030Frames>, note: number, joined: boolean): void {
    // The margin keeps clear of the end of the running frames: a voice that has stopped takes no new ones
    const onward = joined && Date.now() < this._runsUntil - 50;
    if (!onward) this.stopSpeaking();
    this._speakFrames(frames, note, onward);
  }

  private _speakFrames(vlmFrames: ReturnType<typeof phonemesToVLM5030Frames>, note: number, onward = false): void {
    if (!this.workletNode || vlmFrames.length === 0) return;
    const sungAt = this._sungKey === null ? undefined : SUNG_PITCH;

    // Pack into 12-byte WASM frames: [energyIdx, pitchIdx, k0..k9]
    // Each frame is ~25ms at 8kHz LPC rate (40 samples / 4 interp steps)
    const frameList: number[][] = [];
    for (const f of vlmFrames) {
      const count = Math.max(1, Math.round(f.durationMs / 25));
      const packed = [playableEnergy(f.energy), f.unvoiced ? 0 : sungAt ?? f.pitch, ...f.k];
      for (let i = 0; i < count; i++) {
        frameList.push(packed);
      }
    }
    // Silence frame at end
    frameList.push([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

    const numFrames = frameList.length;
    const data = new Uint8Array(numFrames * 12);
    for (let i = 0; i < numFrames; i++) {
      const f = frameList[i];
      for (let j = 0; j < 12; j++) {
        data[i * 12 + j] = f[j];
      }
    }

    const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    this.workletNode.port.postMessage(
      { type: 'loadFrameBuffer', frameData: buffer, numFrames },
      [buffer]
    );
    this.workletNode.port.postMessage({ type: onward ? 'setSpeechNote' : 'speakFrameBuffer', note: sungAt === undefined ? note : note + SUNG_OCTAVE });

    if (this._phonemeSpeechTimer !== null) clearTimeout(this._phonemeSpeechTimer);
    this._phonemeSpeechActive = true;
    this._runsUntil = Date.now() + numFrames * FRAME_MS;
    const totalMs = numFrames * 25 + 100;
    this._phonemeSpeechTimer = setTimeout(() => {
      this._phonemeSpeechTimer = null;
      this._phonemeSpeechActive = false;
    }, totalMs);
  }

  stopSpeaking(): void {
    this._speechRun++;
    if (this._speechSequencer) {
      this._speechSequencer.stop();
      this._speechSequencer = null;
    }
    this._phonemeSpeechActive = false;
    this._runsUntil = 0;
    if (this._phonemeSpeechTimer !== null) {
      clearTimeout(this._phonemeSpeechTimer);
      this._phonemeSpeechTimer = null;
    }
    if (this.workletNode && !this._disposed) {
      this.workletNode.port.postMessage({ type: 'stopSpeaking' });
    }
  }

  get isSpeaking(): boolean {
    return this._phonemeSpeechActive || (this._speechSequencer?.isSpeaking ?? false);
  }

  protected override processPendingCall(call: { method: string; args: unknown[] }): void {
    if (call.method === 'speakText') {
      this.speakText(call.args[0] as string);
    } else if (call.method === 'loadPreset') {
      this.loadPreset(call.args[0] as number);
    } else {
      super.processPendingCall(call);
    }
  }

  controlChange(cc: number, value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'controlChange', cc, value });
  }

  pitchBend(value: number): void {
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'pitchBend', value });
  }

  loadPreset(program: number): void {
    if (!this._isReady) {
      this._pendingCalls.push({ method: 'loadPreset', args: [program] });
      return;
    }
    if (!this.workletNode || this._disposed) return;
    this.workletNode.port.postMessage({ type: 'programChange', program });
  }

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
      volume: VLM5030Param.VOLUME,
      vowel: VLM5030Param.VOWEL,
      voiced: VLM5030Param.VOICED,
      brightness: VLM5030Param.BRIGHTNESS,
      stereo_width: VLM5030Param.STEREO_WIDTH,
      formant_shift: VLM5030Param.FORMANT_SHIFT,
    };

    const paramId = paramMap[param];
    if (paramId !== undefined) {
      this.setParameterById(paramId, value);
    }

    if (param === 'sing_mode') this._singMode = value >= 1;
    if (param === 'syllable_mode') this._syllableMode = value >= 1;
    if (param === 'vowelLoopSingle') this._vowelLoopSingle = value >= 1;
    if (param === 'romSpeech') {
      this._currentRomSpeech = Math.round(value);
    }
  }

  /** Play ROM speech — phrases (0..3) or individual words (4+) */
  private _playRomSpeech(selection: number, note: number): void {
    // selection is 1-based (0 = TTS), word index is 0-based
    this.speakWord(selection - 1, note);
  }

  setTextParam(key: string, value: string): void {
    if (key === 'speechText') this._speechText = value;
    if (key === 'vowelSequence') {
      this._vowelSequence = value ? value.split(',').filter(Boolean) : [];
      this._vowelIndex = 0;
    }
  }

  private _speakSingleVowel(note: number, _velocity: number): void {
    if (!this._isReady || !this.workletNode || this._disposed) return;

    const code = this._vowelSequence[this._vowelIndex % this._vowelSequence.length];
    this._vowelIndex++;

    // Use VLM5030 phoneme map for frame buffer playback
    const vlmFrame = samToVLM5030(code);
    if (vlmFrame) {
      this.stopSpeaking();
      const count = this._vowelLoopSingle ? SUNG_FRAMES : Math.max(1, Math.round(vlmFrame.durationMs / 25));
      const packed = [playableEnergy(vlmFrame.energy), vlmFrame.unvoiced ? 0 : SUNG_PITCH, ...vlmFrame.k];
      const numFrames = count + 1;
      const data = new Uint8Array(numFrames * 12);
      for (let i = 0; i < count; i++) {
        for (let j = 0; j < 12; j++) data[i * 12 + j] = packed[j];
      }
      // silence at end
      const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
      this.workletNode.port.postMessage({ type: 'loadFrameBuffer', frameData: buffer, numFrames }, [buffer]);
      this.workletNode.port.postMessage({ type: 'speakFrameBuffer', note: note + SUNG_OCTAVE });
      this._phonemeSpeechActive = true;
      this._phonemeSpeechTimer = setTimeout(() => {
        this._phonemeSpeechTimer = null; this._phonemeSpeechActive = false;
      }, numFrames * 25 + 100);
      return;
    }

    // Fallback: old preset switching
    const frame = samToSP0250(code);
    if (!frame) return;

    this.stopSpeaking();

    const speechFrames: SpeechFrame<SP0250Frame>[] = [{
      data: frame,
      durationMs: frame.durationMs,
    }];

    this.workletNode.port.postMessage({
      type: 'noteOn',
      note,
      velocity: Math.floor(_velocity * 127),
    });

    this._speechSequencer = new SpeechSequencer<SP0250Frame>(
      (f) => {
        this.setVowel(f.preset);
        this.setVoiced(f.voiced);
        this.setBrightness(f.brightness);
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
}

export default VLM5030Synth;
