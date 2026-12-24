/**
 * SynTrackerSynth.ts - the keyboard voice of a SynTracker synth slot: wave, envelope, filter, vibrato and morph run in
 * the player. See NuadeSongKeySynth (nuade-wasm patch 0010).
 *
 * The editor changes the instruments' synTracker configs in the store, not the module bytes. Every key therefore writes
 * the configs into a copy of the module, and the key player opens that copy only when its bytes changed. An edit is
 * heard on the next key; a held key keeps its sound, because opening a module restarts the key player.
 */
import type { InstrumentConfig, SynTrackerConfig } from '@/types/instrument';
import { getInstrumentStoreRef } from '@/stores/storeAccess';
import { NuadeEngine } from '@/engine/nuade/NuadeEngine';
import { NuadeSongKeySynth, type NuadeKeyFormat } from '@/engine/nuade/NuadeSongKeySynth';
import { NUM_SYNTHS, decodeSynTrackerSynth, isSynTrackerFormat, synTrackerWaveShift, writeSynTrackerSynths } from '@/lib/import/formats/SynTrackerParser';

/** The player's period table starts an octave below MIDI 0 (period 854 = MIDI 24 is its entry 36); a wave sounds above that name. */
const PERIOD_INDEX_OF_MIDI_0 = 12 - synTrackerWaveShift(1);

/** The last edited copy: the engine skips a module it has already opened by buffer identity. */
let lastEdited: ArrayBuffer | null = null;

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** The level a held key ends on: the envelope phases go up, down, up, down (syntracker.c envelope_volume). */
const sustainLevel = (synth: SynTrackerConfig): number =>
  synth.envelope.reduce((level, { duration, amount }, i) => Math.min(63, Math.max(0, level + (i % 2 ? -1 : 1) * duration * amount)), 0);

export class SynTrackerSynth extends NuadeSongKeySynth {
  override readonly name: string = 'SynTrackerSynth';
  protected readonly format: NuadeKeyFormat = {
    playerId: 'syntracker', fileName: 'song.synmod', isModule: (b) => isSynTrackerFormat(b),
    standaloneUrl: '/data/songs/syntracker/storm.synmod',
  };

  private ownConfig(): InstrumentConfig | undefined {
    return (getInstrumentStoreRef().getState() as { instruments: InstrumentConfig[] }).instruments.find((i) => i.id === this.instrumentNumber);
  }

  /**
   * The 0-based synth slot the key plays: the instrument's own when it is one of the song's synths, else the first slot
   * that holds a note (a module keeps blank blocks for its unused slots, and a percussive slot is a click of one tick).
   */
  private slot(module: Uint8Array): number {
    const own = this.instrumentNumber - 1;
    if (this.ownConfig()?.synTracker && decodeSynTrackerSynth(module, own)) return own;
    return Array.from({ length: NUM_SYNTHS }, (_, i) => i).findIndex((i) => {
      const synth = decodeSynTrackerSynth(module, i);
      return !!synth && synth.wave.some((v) => v !== 0) && sustainLevel(synth) > 0;
    });
  }

  protected override keyBytes(module: ArrayBuffer): ArrayBuffer {
    const original = new Uint8Array(module);
    const instruments = (getInstrumentStoreRef().getState() as { instruments: InstrumentConfig[] }).instruments;
    const own = this.ownConfig();
    const slot = this.slot(original);
    const edited = original.slice();
    // This instrument last: outside the song it takes over a slot that another instrument can own.
    writeSynTrackerSynths(original, edited, instruments.filter((i) => i.id !== slot + 1));
    if (own) writeSynTrackerSynths(original, edited, [{ ...own, id: slot + 1 }]);
    if (sameBytes(edited, original)) return module;
    if (!lastEdited || !sameBytes(edited, new Uint8Array(lastEdited))) lastEdited = edited.buffer;
    return lastEdited;
  }

  protected override startKey(module: ArrayBuffer, midi: number): void {
    const slot = this.slot(new Uint8Array(module));
    const index = midi + PERIOD_INDEX_OF_MIDI_0;
    // Below the table the player has no note.
    if (slot >= 0 && index >= 0) NuadeEngine.getInstance().keyOn(slot, index, this);
  }
}
