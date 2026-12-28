/**
 * What singing means on every speech chip, in one place (the same rule as Sam and V2 Speech):
 *  - a key down in sing mode starts the words, or the next vowel of the sequence, at that note;
 *  - a key struck while the words run, or right after the last key up, carries the words on at its own pitch;
 *  - the newest key up ends the sound, and the next key after a gap starts the words again;
 *  - Stop is silent and leaves no timer behind;
 *  - all of it happens at the time of the note. The tracker hands notes over up to a quarter of a second early, and
 *    the words are timed on this thread, so a key waits here and not in the worklet.
 * In syllable mode a key sings the next syllable of the words instead (sungSyllables.ts): the vowel lasts as long as
 * the key and the closing consonants follow the key up.
 * With sing mode off a key speaks the words once, to their end.
 */
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { SungLine, type SungToken } from './sungSyllables';

/** How long the words wait after a key up for the next key, as in Sam. */
const CARRY_ON_MS = 80;

export abstract class SpeechChipSynth extends MAMEBaseSynth {
  protected _singMode = true;
  /** One syllable a note. Off for instruments saved without the switch. */
  protected _syllableMode = false;
  private _line = new SungLine();
  /** The sound that is held now. */
  private _heldSound: SungToken[] = [];
  /** A sung vowel lasts as long as its key. The editor shows this switch on when nothing is stored. */
  protected _vowelLoopSingle = true;
  /** The key the voice sings, null when nothing is sung. */
  protected _sungKey: number | null = null;
  /** Next word of a stored phrase. */
  protected _phraseTimer: ReturnType<typeof setTimeout> | undefined;
  private _keyUpTimer: ReturnType<typeof setTimeout> | undefined;
  /** Keys handed over before their time, in the order they sound. */
  private _waiting: Array<{ time: number; run: () => void }> = [];
  private _waitTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();
    // Every chip has its own writeKeyOn, so the wait goes around it here
    const strike = this.writeKeyOn;
    this.writeKeyOn = (note, velocity, time) => {
      // A retrigger has no time of its own: it belongs to the newest note
      const at = time ?? this.noteStartAudioTime;
      this.atNoteTime(at, () => {
        // What the strike posts carries the time of its own note, not of a newer one handed over since
        const newest = this.noteStartAudioTime;
        this.noteStartAudioTime = at;
        try { strike.call(this, note, velocity, time); } finally { this.noteStartAudioTime = newest; }
      });
    };
  }

  abstract get isSpeaking(): boolean;
  abstract stopSpeaking(): void;

  /** Call at every key down that speaks. True: words are being sung, so carry them on (`carryOnAt`). */
  protected speechKeyDown(note: number): boolean {
    clearTimeout(this._keyUpTimer);
    const running = this._singMode && this._sungKey !== null && this.isSpeaking;
    this._sungKey = this._singMode ? note : null;
    return running;
  }

  /** The words that syllable mode sings; null where the chip has none (a vowel sequence, or no mode for it). */
  protected sungText(): string | null { return null; }

  protected get singsSyllables(): boolean {
    return this._singMode && this._syllableMode && this.sungText() !== null;
  }

  /** Says these sounds and holds the last one. `joined`: the voice still sounds from the last note. */
  protected saySyllable(_tokens: SungToken[], _note: number, _velocity: number, _joined: boolean): void {}

  /** Lets the held sound go: these sounds follow it, then silence. */
  protected closeSyllable(_held: SungToken[], _close: SungToken[]): void {}

  /** Call first at every key down. True: the key sings a syllable, so there is nothing more to do. */
  protected singSyllable(note: number, velocity: number): boolean {
    const strike = this.singsSyllables ? this._line.strike(this.sungText()!, this.noteStartAudioTime) : null;
    if (!strike) return false;
    const running = this.speechKeyDown(note);
    this._heldSound = strike.tokens.slice(-1);
    if (strike.carry && running) this.carryOnAt(note, velocity);
    else this.saySyllable(strike.tokens, note, velocity, strike.joined);
    return true;
  }

  /** The running words take the pitch of a new key. Chips that speak through a held voice strike it again. */
  protected carryOnAt(note: number, velocity: number): void {
    this.post({ type: 'allNotesOff' });
    this.post({ type: 'noteOn', note, velocity: Math.floor(velocity * 127) });
  }

  protected override writeKeyOff(time: number | undefined, note: number): void {
    // The closing consonants of a syllable come after the key up
    if (!this.singsSyllables) super.writeKeyOff(time, note);
    this.speechKeyUp(time, note);
  }

  protected speechKeyUp(time: number | undefined, note: number): void {
    this.atNoteTime(time ?? this.noteStartAudioTime, () => {
      if (note !== this._sungKey) return;
      clearTimeout(this._keyUpTimer);
      const close = this.singsSyllables ? this._line.release(time ?? this.noteStartAudioTime) : null;
      if (close) {
        this.closeSyllable(this._heldSound, close);
        this._sungKey = null;
        return;
      }
      this._keyUpTimer = setTimeout(() => {
        this._sungKey = null;
        this.stopSpeaking();
      }, CARRY_ON_MS);
    });
  }

  /** Runs a key at once when its time has come, else at its time, after the keys that come before it. */
  private atNoteTime(time: number, run: () => void): void {
    const after = this._waiting.findIndex((key) => key.time > time);
    this._waiting.splice(after < 0 ? this._waiting.length : after, 0, { time, run });
    this.runDueKeys();
  }

  private runDueKeys(): void {
    clearTimeout(this._waitTimer);
    const { currentTime } = getDevilboxAudioContext();
    while (this._waiting.length > 0 && this._waiting[0].time <= currentTime) this._waiting.shift()!.run();
    if (this._waiting.length > 0) {
      this._waitTimer = setTimeout(() => this.runDueKeys(), Math.max(1, (this._waiting[0].time - currentTime) * 1000));
    }
  }

  private endSpeech(): void {
    clearTimeout(this._waitTimer);
    this._waiting = [];
    clearTimeout(this._keyUpTimer);
    clearTimeout(this._phraseTimer);
    this._sungKey = null;
    this._line.rewind();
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
