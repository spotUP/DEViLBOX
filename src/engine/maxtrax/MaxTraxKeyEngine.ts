/**
 * Keyboard voice for MaxTrax instruments. The player has no note-on, so a key plays a copy of the open song that holds
 * one note, in a second player: the song's own engine is not touched. The copy is made from the edited song at every key,
 * so an instrument edit is heard on the next one.
 */
import { keyOnWholeSongPlayer, silentKeyNotice } from '../wholeSongKeyboard';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import {
  decodeMaxTraxSamples, maxTraxHighestNote, maxTraxKeyModule, parseMaxTrax, MAXTRAX_KEY_UP, MAXTRAX_KEY_UP_INDEX, type MaxTraxData,
} from '@/lib/import/formats/maxtrax/maxtraxFormat';
import { noteValueToMidi, pitchName } from '@/lib/tracker/noteValue';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';
import { MaxTraxEngine } from './MaxTraxEngine';

/** The open song with the user's edits, or as the file holds it. */
const openSong = (): MaxTraxData | null => {
  const store = getFormatStoreRefOrNull()?.getState() as { maxTraxData?: MaxTraxData | null; maxTraxFileData?: ArrayBuffer | null } | undefined;
  return store?.maxTraxData ?? (store?.maxTraxFileData ? parseMaxTrax(store.maxTraxFileData) : null);
};

/** The player masks a program number with 63. */
const LAST_PATCH = 63;

export class MaxTraxKeyEngine extends MaxTraxEngine implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  private static keyInstance: MaxTraxKeyEngine | null = null;
  /** Counts keys and releases that follow one: a newer key ends the wait of an older one. */
  private key = 0;
  private attack: Promise<void> | null = null;
  /** A stopped player has freed its score: a release must not write to it. */
  private loaded = false;

  static override getInstance(): MaxTraxKeyEngine {
    const held = MaxTraxKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (MaxTraxKeyEngine.keyInstance = new MaxTraxKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!MaxTraxKeyEngine.keyInstance && !MaxTraxKeyEngine.keyInstance._disposed;
  }

  noteOn(instrument: number, xmNote: number, velocity: number): void {
    const key = ++this.key;
    this.attack = null;
    const data = openSong();
    const sample = data ? decodeMaxTraxSamples(data)[instrument] : undefined;
    const midi = noteValueToMidi(xmNote);
    if (!data || !sample || sample.number > LAST_PATCH || midi === null) {
      this.stop();
      keyOnWholeSongPlayer('MaxTrax');
      return;
    }
    const highest = maxTraxHighestNote(sample.tune);
    if (midi > highest) {
      this.stop();
      silentKeyNotice(`MaxTrax range ${instrument}`, `MaxTrax instrument ${instrument + 1} has only the notes C-0 to ${pitchName(highest - 11)}, so this key has no sound. Play in a lower or higher octave.`);
      return;
    }
    const buffer = maxTraxKeyModule(data, sample.number, midi);
    this.attack = this.ready().then(() => {
      if (key !== this.key || this._disposed) return;
      this.attack = null;
      this.output.gain.value = velocity / 64; // the player reads a note's velocity only when the song's flag says so
      this.stop(); // frees the player's memory of the key before
      this.loaded = true;
      this.workletNode?.port.postMessage({ type: 'load', buffer, score: 0 });
    }).catch((err) => console.error('[MaxTraxKeyEngine] the key has no sound:', err));
  }

  noteOff(): void {
    const key = this.key;
    releaseAfterAttack(this.attack, () => { if (key === this.key && this.loaded) this.projectEventToWorklet(0, MAXTRAX_KEY_UP_INDEX, MAXTRAX_KEY_UP); });
  }

  override stop(): void {
    this.loaded = false;
    super.stop();
  }

  override dispose(): void {
    super.dispose();
    if (MaxTraxKeyEngine.keyInstance === this) MaxTraxKeyEngine.keyInstance = null;
  }
}
