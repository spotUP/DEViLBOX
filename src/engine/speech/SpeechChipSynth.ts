/**
 * What singing means on every speech chip, in one place (the same rule as Sam and V2 Speech):
 *  - a key down in sing mode starts the words, or the next vowel of the sequence, at that note;
 *  - a key struck while the words run, or right after the last key up, carries the words on at its own pitch;
 *  - the newest key up ends the sound, and the next key after a gap starts the words again;
 *  - Stop is silent and leaves no timer behind.
 * With sing mode off a key speaks the words once, to their end.
 */
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';

/** How long the words wait after a key up for the next key, as in Sam. */
const CARRY_ON_MS = 80;

export abstract class SpeechChipSynth extends MAMEBaseSynth {
  protected _singMode = true;
  /** A sung vowel lasts as long as its key. The editor shows this switch on when nothing is stored. */
  protected _vowelLoopSingle = true;
  /** The key the voice sings, null when nothing is sung. */
  protected _sungKey: number | null = null;
  /** Next word of a stored phrase. */
  protected _phraseTimer: ReturnType<typeof setTimeout> | undefined;
  private _keyUpTimer: ReturnType<typeof setTimeout> | undefined;

  abstract get isSpeaking(): boolean;
  abstract stopSpeaking(): void;

  /** Call at every key down that speaks. True: words are being sung, so carry them on (`carryOnAt`). */
  protected speechKeyDown(note: number): boolean {
    clearTimeout(this._keyUpTimer);
    const running = this._singMode && this._sungKey !== null && this.isSpeaking;
    this._sungKey = this._singMode ? note : null;
    return running;
  }

  /** The running words take the pitch of a new key. Chips that speak through a held voice strike it again. */
  protected carryOnAt(note: number, velocity: number): void {
    this.post({ type: 'allNotesOff' });
    this.post({ type: 'noteOn', note, velocity: Math.floor(velocity * 127) });
  }

  protected override writeKeyOff(time: number | undefined, note: number): void {
    super.writeKeyOff(time, note);
    this.speechKeyUp(time, note);
  }

  protected speechKeyUp(time: number | undefined, note: number): void {
    if (note !== this._sungKey) return;
    const wait = time === undefined ? 0 : Math.max(0, time - getDevilboxAudioContext().currentTime) * 1000;
    clearTimeout(this._keyUpTimer);
    this._keyUpTimer = setTimeout(() => {
      this._sungKey = null;
      this.stopSpeaking();
    }, wait + CARRY_ON_MS);
  }

  private endSpeech(): void {
    clearTimeout(this._keyUpTimer);
    clearTimeout(this._phraseTimer);
    this._sungKey = null;
    this.stopSpeaking();
  }

  override releaseAll(): void {
    this.endSpeech();
    super.releaseAll();
  }

  override dispose(): void {
    this.endSpeech();
    super.dispose();
  }
}
