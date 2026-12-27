/**
 * SoundMonSynth.ts — SoundMon synth interface with automation param routing
 * Routes params via SoundMonEngine.setInstrumentParam() → WASM _sm_set_instrument_param()
 */
import { SoundMonEngine } from './SoundMonEngine';
import { releaseAfterAttack } from '@/engine/wasm/afterVoiceSetup';
import { noteToBpNote } from '@/lib/import/formats/SoundMonNotes';
import { noteToMidi } from '@/utils/audio-context';
import { keyboardModuleOnNuade } from '@/engine/nuade/nuadeKeyboard';
import { useFormatStore } from '@/stores/useFormatStore';
import { exportSongToSoundMon } from '@/lib/export/soundMonExport';
import { deepMerge } from '@/lib/migration';
import { DEFAULT_SOUNDMON } from '@/types/instrument/defaults';
import { applyPresetToPreview } from '../wholeSongKeyboard/presetBankParams';
import { followEdits } from '../wholeSongKeyboard/heldKeyEdits';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { getInstrumentStoreRefOrNull } from '@/stores/storeAccess';

/** Keyboard module built for a standalone instrument, cached per config object (an edit makes a new one). */
let standalone: { config: object; slot: number; bytes: Promise<ArrayBuffer> } | null = null;

export class SoundMonSynth {
  private engine: SoundMonEngine;
  readonly output: GainNode;
  readonly name = 'SoundMonSynth';
  /** 1-based slot of this instrument in the loaded module (the parser's id). */
  private _slot = 0;

  constructor(_audioContext?: AudioContext) {
    this.engine = SoundMonEngine.getInstance();
    this.output = this.engine.output;
  }

  async ready(): Promise<void> { return this.engine.ready(); }
  getEngine(): SoundMonEngine { return this.engine; }

  set(param: string, value: number): void {
    switch (param) {
      case 'volume':
        this.output.gain.value = Math.max(0, Math.min(1, value));
        // Also set instrument volume (0-64 range)
        this.engine.setInstrumentParam(this._slot - 1, 'volume', Math.round(value * 64));
        break;
      case 'lfoSpeed':
        this.engine.setInstrumentParam(this._slot - 1, 'lfoSpeed', Math.round(value * 255));
        break;
      case 'lfoDepth':
        this.engine.setInstrumentParam(this._slot - 1, 'lfoDepth', Math.round(value * 255));
        break;
      case 'lfoDelay':
        this.engine.setInstrumentParam(this._slot - 1, 'lfoDelay', Math.round(value * 255));
        break;
      case 'adsrSpeed':
        this.engine.setInstrumentParam(this._slot - 1, 'adsrSpeed', Math.round(value * 255));
        break;
      case 'adsrControl':
        this.engine.setInstrumentParam(this._slot - 1, 'adsrControl', Math.round(value * 255));
        break;
      case 'waveTable':
        this.engine.setInstrumentParam(this._slot - 1, 'waveTable', Math.round(value * 15));
        break;
      case 'egControl':
        this.engine.setInstrumentParam(this._slot - 1, 'egControl', Math.round(value * 255));
        break;
    }
  }

  async setInstrument(_data: unknown): Promise<void> {}

  /** Which instrument of the loaded module this voice plays (1-based). */
  setSlot(slot: number): void { this._slot = slot; }

  /** Bank preset keys: the store copy wins, so an editor write is heard on the next key. */
  private presetParams(instruments = getInstrumentStoreRefOrNull()?.getState().instruments): Record<string, unknown> | null {
    const inst = instruments?.find((i) => i.id === this._slot);
    if (!inst || inst.synthType !== 'SoundMonWasmSynth') return null;
    return (inst.parameters as Record<string, unknown> | undefined) ?? null;
  }

  /**
   * A typed key plays this instrument on the replayer's own preview voice
   * (soundmon.c sm_preview_note_on): the same note start, envelope, LFO, EG and
   * FX tables the song runs. A key is a MIDI note; the grid cell of that key is
   * note - 11 (xmConversions.noteToMidi), which the player holds as a note value.
   * A song on nuade is not in this replayer: the key runs on a keyboard copy of its module.
   */
  triggerAttack(note?: string | number, time?: number, _velocity?: number): void {
    if (this._slot < 1) return;
    const midi = typeof note === 'number' ? note : noteToMidi(note ?? 'C-4');
    const value = noteToBpNote(midi - 11);
    if (value === 0) return;
    this.stopFollowing?.();
    this.stopFollowing = undefined;
    const copy = keyboardModuleOnNuade('soundMonFileData');
    if (copy) this.engine.keyboardCopy(copy);
    const standaloneBytes = copy ? null : this.standaloneModule();
    if (!standaloneBytes) { this._attack = null; this.engine.previewNoteOn(this._slot, value, undefined, time); return; }
    // keyboardCopy needs the worklet, which a fresh engine is still starting
    const attack: Promise<void> = Promise.all([standaloneBytes, this.engine.ready()]).then(([bytes]) => {
      this.engine.keyboardCopy(bytes);
      // A bank preset (SoundMonWasmSynth) carries sm_set_instrument_param keys: put them on the copy's instrument.
      const send = (params: Record<string, unknown> | null) =>
        applyPresetToPreview({ previewSetInstrumentParam: (i, p, v) => this.engine.setInstrumentParam(i, p, v) }, this._slot - 1, params);
      const atStart = this.presetParams();
      send(atStart);
      this.engine.previewNoteOn(this._slot, value, undefined, time);
      if (atStart && this._attack === attack) this.stopFollowing = followEdits(atStart, (all) => this.presetParams(all), send);
    });
    this._attack = attack;
  }
  /** With no SoundMon song in this replayer: a one-instrument module of this voice's config, for the preview voice. */
  private standaloneModule(): Promise<ArrayBuffer> | null {
    if (useFormatStore.getState().soundMonFileData || this._slot > 15) return null;
    const inst = getInstrumentStoreRefOrNull()?.getState().instruments.find((i) => i.id === this._slot);
    if (!inst || (inst.synthType !== 'SoundMonSynth' && inst.synthType !== 'SoundMonWasmSynth')) return null;
    const config = inst.soundMon ?? DEFAULT_SOUNDMON;
    if (standalone?.config === config && standalone.slot === this._slot) return standalone.bytes;
    const instruments = new Array(this._slot);
    instruments[this._slot - 1] = { ...inst, soundMon: deepMerge(DEFAULT_SOUNDMON, config) };
    const { data } = exportSongToSoundMon({ instruments, patterns: [], songPositions: [] } as unknown as TrackerSong);
    standalone = { config, slot: this._slot, bytes: data.arrayBuffer() };
    return standalone.bytes;
  }

  /** The standalone key still on its way to the engine: its release must be sent after it, or the note hangs. */
  private _attack: Promise<void> | null = null;
  /** Ends the held key's following of the edits. */
  private stopFollowing: (() => void) | undefined;
  triggerRelease(_note?: string | number, time?: number): void {
    releaseAfterAttack(this._attack, () => { this.stopFollowing?.(); this.engine.previewNoteOff(time); });
  }
  dispose(): void { this.stopFollowing?.(); }
}
