/**
 * MedleySynth.ts - the keyboard voice of a Medley (.mso) instrument.
 *
 * Medley songs play on nuade's medley player. A key starts the instrument on a second medley player
 * the nuade worklet holds on the song's module with every voice parked (nuade-wasm patch 0002,
 * nw_key_*): the replayer's own instrument command, note start, pitch pick, envelope and modulators
 * run, with no track stepping. One key at a time (voice 0).
 *
 * The key is mixed into NuadeEngine's own output. Song playback routes that output to the master only while it plays,
 * so the first MedleySynth holds it through engineKeyHold, which cuts the hold while the song routing is live (the
 * engine reaches the master once) and restores it on stop: keys sound in an empty song and in a stopped Medley song.
 */
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { NuadeEngine } from '@/engine/nuade/NuadeEngine';
import { holdEngineOutput, releaseEngineOutput } from '@/engine/wasm/engineKeyHold';
import { medleyInstrumentList, medleyTables, medleySoundingForGridNote } from '@/lib/import/formats/medleyGrid';
import { loadMedleyStandaloneModule, medleySongModule, MEDLEY_STANDALONE_FILE_NAME } from './medleyInstrumentEdit';

/** DEViLBOX grid note of a MIDI key: grid note 13 (C-1, period 856) is MIDI 24. */
const GRID_NOTE_OF_MIDI_0 = -11;

/** Shortest time between two restarts of a held key while its instrument is edited (a knob drag edits every frame). */
const EDIT_RESTART_MS = 100;

export class MedleySynth implements DevilboxSynth {
  readonly name: string = 'MedleySynth';
  readonly output: GainNode;

  private _disposed = false;
  protected instrumentNumber = 1;

  constructor() {
    this.output = getDevilboxAudioContext().createGain();
    holdEngineOutput(NuadeEngine.getInstance().output, this.output);
  }

  /** The instrument's number in the song's instrument table (the stream's Instrument command value). */
  setInstrumentNumber(n: number): void { this.instrumentNumber = n; }

  async ensureInitialized(): Promise<void> { await this.loadKeyModule(); }

  async setInstrument(_config?: unknown): Promise<void> { await this.loadKeyModule(); }

  /** The Medley song's module, or the standalone module when no Medley song is loaded (instrument made on its own). */
  protected async loadKeyModule(): Promise<ArrayBuffer | null> {
    const song = medleySongModule();
    const module = song ?? await loadMedleyStandaloneModule();
    if (!module) return null;
    const name = song ? useFormatStore.getState().nuadeFileName || 'song.mso' : MEDLEY_STANDALONE_FILE_NAME;
    await NuadeEngine.getInstance().keyLoad(module, 'medley', name);
    return module;
  }

  /** Starts the key on the loaded module (AProSysSynth has its own note numbers). */
  protected startKey(module: ArrayBuffer, midi: number): void {
    const buf = new Uint8Array(module);
    const tables = medleyTables(buf);
    if (!tables) return;
    const numbers = medleyInstrumentList(buf).map((i) => i.number);
    if (numbers.length === 0) return;
    // An instrument made outside the song can have a number the module does not hold: it plays the first one.
    const number = numbers.includes(this.instrumentNumber) ? this.instrumentNumber : numbers[0];
    const sounding = medleySoundingForGridNote(buf, tables, number, midi + GRID_NOTE_OF_MIDI_0);
    if (sounding !== null) NuadeEngine.getInstance().keyOn(number, sounding, this);
  }

  /**
   * Counts key presses. The key module loads asynchronously, so a release can arrive before its attack has posted
   * keyOn; the attack then checks the count and stays silent instead of starting a note nothing will release.
   */
  private _press = 0;
  private _released = true;
  /** The note of the latest press: the one voice sounds it, so the release of an earlier key of a chord is not its release. */
  private _note: string | number | undefined;
  private _releaseTimer: ReturnType<typeof setTimeout> | null = null;
  private _editTimer: ReturnType<typeof setTimeout> | null = null;
  /** NuadeEngine.keyModuleOpens when the held key started. */
  private _startedOnOpen = 0;

  /** Milliseconds from now until audio-clock time `time` (0 when absent or past). */
  private delayMs(time?: number): number {
    if (time === undefined) return 0;
    return Math.max(0, (time - getDevilboxAudioContext().currentTime) * 1000);
  }

  private clearReleaseTimer(): void {
    if (this._releaseTimer !== null) clearTimeout(this._releaseTimer);
    this._releaseTimer = null;
  }

  triggerAttack(note?: string | number, _time?: number, _velocity?: number): void {
    if (this._disposed) return;
    this.clearReleaseTimer();
    this._press++;
    this._released = false;
    this._note = note;
    this.startPress(false);
  }

  /** Starts the latest press on the key module; with `onlyIfReopened`, only when a module was opened since it started. */
  private startPress(onlyIfReopened: boolean): void {
    const press = this._press;
    const midi = typeof this._note === 'string' ? noteToMidi(this._note) : (this._note ?? 48);
    void this.loadKeyModule().then((module) => {
      if (!module || this._disposed || press !== this._press || this._released) return;
      const opens = NuadeEngine.getInstance().keyModuleOpens;
      if (onlyIfReopened && opens === this._startedOnOpen) return;
      this._startedOnOpen = opens;
      this.startKey(module, midi);
    });
  }

  /**
   * An instrument was edited: a held key starts again on the edited module. The replayers copy the instrument at the
   * note start, so a sounding note cannot take the edit where it stands.
   */
  refreshHeldKey(): void {
    if (this._disposed || this._released || this._editTimer !== null) return;
    this._editTimer = setTimeout(() => {
      this._editTimer = null;
      if (!this._disposed && !this._released) this.startPress(true);
    }, EDIT_RESTART_MS);
  }

  /** Releases at audio-clock `time` when given (triggerAttackRelease, MCP trigger_note duration), else now. */
  triggerRelease(note?: string | number, time?: number): void {
    if (this._disposed) return;
    if (typeof note === 'string' && typeof this._note === 'string' && note !== this._note) return;
    this.clearReleaseTimer();
    const press = this._press;
    const release = (): void => {
      this._releaseTimer = null;
      if (this._disposed || press !== this._press) return;
      this._released = true;
      NuadeEngine.getInstance().keyOff(this);
    };
    const ms = this.delayMs(time);
    if (ms > 0) this._releaseTimer = setTimeout(release, ms);
    else release();
  }

  releaseAll(): void { this.triggerRelease(); }

  set(param: string, value: number): void {
    if (param === 'volume') this.output.gain.value = Math.max(0, Math.min(1, value));
  }

  get(param: string): number | undefined {
    return param === 'volume' ? this.output.gain.value : undefined;
  }

  dispose(): void {
    this.clearReleaseTimer();
    if (this._editTimer !== null) clearTimeout(this._editTimer);
    if (!this._disposed && NuadeEngine.hasInstance()) NuadeEngine.getInstance().keyOff(this);
    this._disposed = true;
    if (NuadeEngine.hasInstance()) releaseEngineOutput(NuadeEngine.getInstance().output, this.output);
  }
}
