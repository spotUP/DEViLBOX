/**
 * V2 Speech: the real V2 synth with its speech part (Ronan), one syllable a note.
 *
 * A V2 patch on MIDI channel 16 is the voice's tone and gives the pitch; Ronan is the vocal tract that
 * channel runs through (v2-synth-wasm/src/synth_core.cpp). Instruments saved before this carry no
 * `engine` in their settings and keep the SAM sound they were made with (V2SpeechSynth).
 */
import type { V2Config, V2SpeechConfig } from '@/types/instrument';
import { DEFAULT_V2_SPEECH } from '@/types/instrument/defaults';
import { DEFAULT_V2_INSTRUMENT, v2ConfigToBytes, v2ConfigToInstrument } from '@/types/v2Instrument';
import { afterVoiceSetup } from '@engine/wasm/afterVoiceSetup';
import { useSpeechActivityStore } from '@/stores/useSpeechActivityStore';
import { noteToMidi } from '@/utils/audio-context';
import { V2Synth } from './V2Synth';
import { V2SpeechSynth } from './V2SpeechSynth';
import { textToRonan, vowelsToRonan } from './ronanText';

/** The channel synth_core.cpp sends through Ronan. */
const SPEECH_CHANNEL = 15;
const CC_TEXT_AND_SPEED = 4;
const CC_VOICE_COLOUR = 5;

const midi7 = (value: number, low = 0): number => Math.max(low, Math.min(127, Math.round(value)));

export class V2RonanSynth extends V2Synth {
  public readonly name: string = 'V2RonanSynth';

  private _speech: V2SpeechConfig;
  private _key = -1;
  private _speaking = false;
  /** Counts the notes, so the end of an earlier note does not close the mouth of the one that sounds. */
  private _press = 0;

  constructor(config?: Partial<V2SpeechConfig>) {
    super(undefined, SPEECH_CHANNEL);
    this._speech = structuredClone({ ...DEFAULT_V2_SPEECH, ...config });
  }

  protected _onReady(): void {
    this._sendVoice();
  }

  private _cc(cc: number, value: number): void {
    this._worklet?.port.postMessage({ type: 'controlChange', channel: this._channel, cc, value });
  }

  /** The tone patch. Loading one clears the whole synth, so everything else is sent again after it. */
  private _sendVoice(): void {
    const patchData = v2ConfigToBytes(this._speech.voice ? v2ConfigToInstrument(this._speech.voice) : DEFAULT_V2_INSTRUMENT);
    this._worklet?.port.postMessage({ type: 'loadPatch', channel: this._channel, patchData });
    this._worklet?.port.postMessage({ type: 'programChange', channel: this._channel, program: this._channel });
    this._cc(7, 127);
    this._sendControls();
    this._sendText();
  }

  private _sendControls(): void {
    // Controller 4 counts texts up to 62; 64 is the fastest speech and 127 the slowest
    this._cc(CC_TEXT_AND_SPEED, midi7(this._speech.speed, 64));
    this._cc(CC_VOICE_COLOUR, midi7(this._speech.formantShift));
  }

  private _sendText(): void {
    const { text, singMode, vowelSequence } = this._speech;
    const lyrics = singMode && vowelSequence?.length ? vowelsToRonan(vowelSequence) : textToRonan(text, singMode);
    this._worklet?.port.postMessage({ type: 'setLyrics', text: lyrics });
    this._rewind();
  }

  /** The next note sings the first syllable of the chosen text. */
  private _rewind(): void {
    this._cc(CC_TEXT_AND_SPEED, Math.max(0, Math.min(62, Math.round(this._speech.textNumber ?? 0))));
  }

  public applyConfig(config: V2Config | Partial<V2SpeechConfig>): void {
    const before = this._speech;
    this._speech = structuredClone({ ...before, ...(config as Partial<V2SpeechConfig>) });
    if (!this._initialized) return;
    const changed = (...keys: (keyof V2SpeechConfig)[]): boolean =>
      keys.some((key) => JSON.stringify(before[key]) !== JSON.stringify(this._speech[key]));
    if (changed('voice')) {
      this._sendVoice();
      return;
    }
    if (changed('speed', 'formantShift')) this._sendControls();
    if (changed('text', 'singMode', 'vowelSequence', 'textNumber')) this._sendText();
  }

  protected _noteOn(channel: number, note: number, velocity: number, time?: number): void {
    // One mouth: the note before ends where this one starts
    if (this._key >= 0) super._noteOff(channel, this._key, time);
    this._key = note;
    this._press++;
    this._setSpeaking(true);
    super._noteOn(channel, note, velocity, time);
  }

  /** The end of triggerAttackRelease, sent ahead: the key stays down and the mouth moves until that time. */
  protected _noteOff(channel: number, note: number, time?: number): void {
    super._noteOff(channel, note, time);
    if (note !== this._key) return;
    const press = this._press;
    const wait = (time ?? 0) - (this._worklet?.context.currentTime ?? 0);
    setTimeout(() => {
      if (press !== this._press) return;
      this._key = -1;
      this._setSpeaking(false);
    }, Math.max(0, wait * 1000));
  }

  public releaseNote(note: string | number, time?: number): void {
    if (!this._initialized) {
      afterVoiceSetup(this._initPromise, () => this._initialized, () => this.releaseNote(note, time));
      return;
    }
    if ((typeof note === 'string' ? noteToMidi(note) : note) !== this._key) return;
    super._noteOff(this._channel, this._key, time);
    this._key = -1;
    this._setSpeaking(false);
  }

  /** A number alone is the time, as on the other speech synths: the one voice needs no note. */
  public triggerRelease(noteOrTime?: string | number, time?: number): void {
    if (!this._initialized) {
      afterVoiceSetup(this._initPromise, () => this._initialized, () => this.triggerRelease(noteOrTime, time));
      return;
    }
    if (typeof noteOrTime === 'string') this.releaseNote(noteOrTime, time);
    else if (this._key >= 0) this.releaseNote(this._key, noteOrTime);
  }

  /** Stop: silent at once, and the next play starts at the first syllable. */
  public releaseAll(): void {
    if (!this._initialized) {
      afterVoiceSetup(this._initPromise, () => this._initialized, () => this.releaseAll());
      return;
    }
    this._key = -1;
    this._setSpeaking(false);
    this._worklet?.port.postMessage({ type: 'allSoundOff', channel: this._channel });
    this._rewind();
  }

  private _setSpeaking(on: boolean): void {
    if (on === this._speaking) return;
    this._speaking = on;
    const activity = useSpeechActivityStore.getState();
    if (on) activity.speechStart();
    else activity.speechStop();
  }

  public dispose(): void {
    this._setSpeaking(false);
    super.dispose();
  }
}

/** The synth of a V2 Speech instrument: the V2's own voice, or SAM for one saved before that existed. */
export const createV2SpeechSynth = (config?: V2SpeechConfig): V2RonanSynth | V2SpeechSynth =>
  config?.engine === 'ronan' ? new V2RonanSynth(config) : new V2SpeechSynth(config);
